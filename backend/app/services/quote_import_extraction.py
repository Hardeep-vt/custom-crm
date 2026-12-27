import csv
import re
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO, StringIO
from pathlib import PurePath
from struct import error as StructError
from zipfile import BadZipFile, ZipFile

import xlrd
from defusedxml.common import DefusedXmlException
from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from app.quote_import_schemas import MAX_IMPORT_ROWS, ImportItem, ImportRow

MAX_COLUMNS = 60
MAX_CELL_LENGTH = 3000
MAX_PDF_PAGES = 25
MAX_UNPACKED_BYTES = 25 * 1024 * 1024
MAX_TEXT = 120_000

COLUMNS = {
    "source_number": (
        "source_number",
        "number",
        "quote_number",
        "quotation_number",
        "quote_no",
        "reference",
    ),
    "company_name": (
        "company_name",
        "company",
        "customer",
        "customer_name",
        "client",
        "prepared_for",
    ),
    "title": ("title", "quote_title", "quotation_title", "subject"),
    "kind": ("kind", "quote_type", "quotation_type"),
    "quote_date": ("quote_date", "quotation_date", "date", "issued_on"),
    "expiry_date": ("expiry_date", "valid_through", "valid_until", "expires", "expiry"),
    "currency": ("currency", "currency_code"),
    "subtotal": ("subtotal", "sub_total"),
    "discount": ("discount", "discount_total", "discounts"),
    "fees": ("fees", "fee_total", "charges"),
    "tax": ("tax", "tax_amount", "taxes"),
    "total": ("total", "grand_total", "quote_total", "total_amount"),
    "terms": ("terms", "terms_and_conditions", "payment_terms"),
    "description": ("description", "item_description"),
    "quantity": ("quantity", "qty"),
    "unit_price": ("unit_price", "rate"),
}
HEADERS = {alias: key for key, aliases in COLUMNS.items() for alias in aliases}
CORE_COLUMNS = {"title", "source_number", "company_name", "quote_date", "total"}


class ImportFileError(ValueError):
    def __init__(self, message: str, status_code: int = 422):
        super().__init__(message)
        self.status_code = status_code


def header_key(value: str) -> str | None:
    return HEADERS.get(re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_"))


def cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value).strip()


def as_date(value: str) -> str:
    # Numeric day/month formats are ambiguous. Keep them visible for correction.
    for pattern in ("%Y-%m-%d", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(value, pattern).date().isoformat()
        except ValueError:
            continue
    return value


def from_cells(rows, warnings: list[str], *, sheet_name: str = "") -> list[ImportRow]:
    mapping = None
    result = []
    for index, raw in enumerate(rows, 1):
        if index > MAX_IMPORT_ROWS + 1:
            raise ImportFileError(f"Use at most {MAX_IMPORT_ROWS} data rows in one upload.")
        raw = list(raw)
        while raw and raw[-1] in (None, ""):
            raw.pop()
        if len(raw) > MAX_COLUMNS:
            raise ImportFileError(f"Use at most {MAX_COLUMNS} columns.")
        cells = [cell_text(value) for value in raw]
        if not any(cells):
            continue
        if any(len(value) > MAX_CELL_LENGTH for value in cells):
            raise ImportFileError(f"Row {index} contains a value longer than 3,000 characters.")
        if mapping is None:
            mapping = [header_key(value) for value in cells]
            keys = [key for key in mapping if key]
            if not CORE_COLUMNS.intersection(keys):
                raise ImportFileError(
                    "Use a header row with quotation columns such as Title or Total."
                )
            if len(keys) != len(set(keys)):
                raise ImportFileError(
                    "The header has more than one column for the same quote field."
                )
            ignored = [header for header, key in zip(cells, mapping) if header and not key]
            if ignored:
                warnings.append("Unrecognized columns were skipped: " + ", ".join(ignored)[:300])
            continue
        values = {key: value for key, value in zip(mapping, cells) if key and value}
        if not values:
            warnings.append(f"Row {index} contained no recognized quotation values.")
            continue
        item = {key: values.pop(key, "") for key in ("description", "quantity", "unit_price")}
        for key in ("quote_date", "expiry_date"):
            if key in values:
                values[key] = as_date(values[key])
        result.append(
            ImportRow(row=index, **values, items=[ImportItem(**item)] if any(item.values()) else [])
        )
    if not result:
        raise ImportFileError(
            "The file has no quotation rows." + (f" Worksheet: {sheet_name}." if sheet_name else "")
        )
    return result


def spreadsheet_rows(content: bytes, extension: str, warnings: list[str]) -> list[ImportRow]:
    if extension == ".csv":
        text = content.decode("utf-8-sig")
        if any(ord(char) < 32 and char not in "\r\n\t" for char in text):
            raise ImportFileError("Upload a UTF-8 CSV text file.")
        header = next((line for line in text.splitlines() if line.strip()), "")
        try:
            delimiter = csv.Sniffer().sniff(header, delimiters=",;\t").delimiter
        except csv.Error:
            delimiter = ","
        return from_cells(
            csv.reader(StringIO(text, newline=""), delimiter=delimiter, strict=True), warnings
        )

    if extension == ".xls":
        if not content.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
            raise ImportFileError("The file is not an Excel .xls workbook.")
        book = xlrd.open_workbook(file_contents=content, on_demand=True)
        try:
            sheet = next(
                (
                    item
                    for index in range(book.nsheets)
                    if (item := book.sheet_by_index(index)).visibility == 0
                ),
                None,
            )
            if sheet is None:
                raise ImportFileError("The workbook has no visible data worksheet.")
            if book.nsheets > 1:
                warnings.append(f"Only the first visible worksheet was read: {sheet.name}.")
            warnings.append("Review any values calculated by the original workbook.")

            def legacy_rows():
                for index in range(sheet.nrows):
                    yield [
                        xlrd.xldate_as_datetime(cell.value, book.datemode)
                        if cell.ctype == xlrd.XL_CELL_DATE
                        else None
                        if cell.ctype in (xlrd.XL_CELL_ERROR, xlrd.XL_CELL_BOOLEAN)
                        else cell.value
                        for cell in sheet.row(index)
                    ]

            return from_cells(legacy_rows(), warnings, sheet_name=sheet.name)
        finally:
            book.release_resources()

    with ZipFile(BytesIO(content)) as archive:
        names = archive.namelist()
        if "[Content_Types].xml" not in names or "xl/workbook.xml" not in names:
            raise ImportFileError("The file is not an Excel .xlsx workbook.")
        if (
            len(names) > 1000
            or sum(item.file_size for item in archive.infolist()) > MAX_UNPACKED_BYTES
        ):
            raise ImportFileError("The Excel workbook is too large when unpacked.", 413)
        if any(name.lower().endswith("vbaproject.bin") for name in names):
            raise ImportFileError("Save the Excel workbook without macros before uploading it.")
    book = load_workbook(BytesIO(content), read_only=True, keep_links=False, data_only=False)
    try:
        sheet = next((sheet for sheet in book.worksheets if sheet.sheet_state == "visible"), None)
        if sheet is None:
            raise ImportFileError("The workbook has no visible data worksheet.")
        if len(book.sheetnames) > 1:
            warnings.append(f"Only the first visible worksheet was read: {sheet.title}.")

        def workbook_rows():
            formula_seen = False
            if sheet.max_row and sheet.max_row > MAX_IMPORT_ROWS + 1:
                raise ImportFileError(f"Use at most {MAX_IMPORT_ROWS} data rows in one upload.")
            if sheet.max_column and sheet.max_column > MAX_COLUMNS:
                raise ImportFileError(f"Use at most {MAX_COLUMNS} columns.")
            for row in sheet.iter_rows(max_col=MAX_COLUMNS + 1):
                if not formula_seen and any(cell.data_type == "f" for cell in row):
                    formula_seen = True
                    warnings.append(
                        "Formula cells were left blank. Enter their values during review."
                    )
                yield [None if cell.data_type in ("f", "e") else cell.value for cell in row]

        return from_cells(workbook_rows(), warnings, sheet_name=sheet.title)
    finally:
        book.close()


PDF_LABEL = re.compile(r"^([^:\n]{1,35}):\s*(.+)$")
PDF_METADATA_SEPARATOR = re.compile(
    r"\s+\|\s+(?=(?:quote number|quote date|valid through|expiry date):)", re.I
)
PDF_AMOUNT_LINE = re.compile(
    r"^(sub ?total|grand total|total|tax(?:es)?|fees|discounts?)\s+(.+)$", re.I
)
AMOUNT = re.compile(
    r"(?:(?P<currency>[A-Z]{3})[ \t]+|[$€£₹]\s*)?"
    r"(?P<amount>-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)"
)
PDF_MONEY = {"subtotal", "total", "tax", "fees", "discount"}
PDF_ITEM_HEADER = ("qty", "unit price", "amount")


def pdf_line_items(lines: list[str], currency: str) -> list[ImportItem]:
    headings = [
        index
        for index in range(len(lines) - 3)
        if lines[index].lower() in {"product", "service", "product or service", "description"}
        and tuple(line.lower() for line in lines[index + 1 : index + 4]) == PDF_ITEM_HEADER
    ]
    if len(headings) != 1:
        return []
    start = headings[0] + 4
    end = next(
        (
            index
            for index in range(start, len(lines))
            if header_key(lines[index]) in PDF_MONEY or PDF_AMOUNT_LINE.fullmatch(lines[index])
        ),
        len(lines),
    )
    cells = lines[start:end]
    if not cells or len(cells) % 4 or len(cells) // 4 > 100:
        return []
    items = []
    for description, quantity, unit_price, amount in zip(
        cells[::4], cells[1::4], cells[2::4], cells[3::4], strict=True
    ):
        unit = AMOUNT.fullmatch(unit_price)
        total = AMOUNT.fullmatch(amount)
        if (
            len(description) > 200
            or not re.fullmatch(r"\d{1,6}(?:\.\d{1,3})?", quantity)
            or not unit
            or not total
            or not currency
            or unit["currency"] != currency
            or total["currency"] != currency
            or len(unit["amount"]) > 16
            or len(total["amount"]) > 24
        ):
            return []
        price = unit["amount"].replace(",", "")
        if Decimal(price) < 0 or (Decimal(quantity) * Decimal(price)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        ) != Decimal(total["amount"].replace(",", "")):
            return []
        items.append(ImportItem(description=description, quantity=quantity, unit_price=price))
    return items


def pdf_row(content: bytes) -> tuple[list[ImportRow], list[str], str]:
    if not content.startswith(b"%PDF-"):
        raise ImportFileError("The file is not a PDF.")
    reader = PdfReader(
        BytesIO(content), root_object_recovery_limit=1000, xref_stream_maximum_entries=100_000
    )
    if reader.is_encrypted:
        raise ImportFileError("Upload a PDF without password protection.")
    if len(reader.pages) > MAX_PDF_PAGES:
        raise ImportFileError(f"Use a PDF with at most {MAX_PDF_PAGES} pages.")
    pages = []
    text_length = 0
    for page in reader.pages:
        text = page.extract_text() or ""
        text_length += len(text)
        if text_length > MAX_TEXT:
            raise ImportFileError("The PDF contains too much text to review.")
        pages.append(text)
    text = "".join(char for char in "\n".join(pages) if char.isprintable() or char in "\n\r\t")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        raise ImportFileError(
            "No selectable text was found. Upload a text-based PDF, Excel or CSV file."
        )
    warnings = [
        "PDF extraction uses labels. Compare the preview with the original "
        "and enter any missing line items or terms."
    ]
    fields: dict[str, set[str]] = {}
    labeled_lines = [segment for line in lines for segment in PDF_METADATA_SEPARATOR.split(line)]
    for index, line in enumerate(labeled_lines):
        match = PDF_LABEL.fullmatch(line) or PDF_AMOUNT_LINE.fullmatch(line)
        key = header_key(match[1]) if match else header_key(line)
        if not key or key not in ImportRow.model_fields or key in {"row", "company_id", "items"}:
            continue
        value = (
            match[2]
            if match
            else (labeled_lines[index + 1] if index + 1 < len(labeled_lines) else "")
        )
        if (
            not match
            and key not in PDF_MONEY
            and line.lower() not in {"customer", "client", "prepared for"}
        ):
            continue
        if key in PDF_MONEY:
            money = AMOUNT.fullmatch(value)
            if not money:
                continue
            value = money["amount"].replace(",", "")
            if key == "discount":
                value = value.lstrip("-")
            if money["currency"]:
                fields.setdefault("currency", set()).add(money["currency"])
        if key in {"quote_date", "expiry_date"}:
            value = as_date(value)
        if value and len(value) <= MAX_CELL_LENGTH:
            fields.setdefault(key, set()).add(value)
    if len(fields.get("source_number", ())) > 1:
        raise ImportFileError(
            "The PDF contains multiple quotation numbers. Upload one quotation per PDF."
        )
    if "title" not in fields and "source_number" in fields:
        heading = next((line for line in lines if line.lower().startswith("quote number:")), "")
        if heading and (index := lines.index(heading)) > 0 and len(lines[index - 1]) <= 200:
            fields["title"] = {lines[index - 1]}
            warnings.append("The PDF title was inferred from the line above the quote number.")
    values = {}
    for key, candidates in fields.items():
        if len(candidates) == 1:
            values[key] = next(iter(candidates))
        else:
            warnings.append(f"The PDF contains conflicting values for {key.replace('_', ' ')}.")
    if not values:
        warnings.append(
            "No labeled quotation fields were detected. Use the excerpt to fill the record."
        )
    items = pdf_line_items(lines, values.get("currency", ""))
    return [ImportRow(row=1, **values, items=items)], warnings, text[:8000]


def extract_quotations(
    filename: str, content: bytes
) -> tuple[list[ImportRow], list[str], str | None]:
    extension = PurePath(filename).suffix.lower()
    if extension not in {".csv", ".xlsx", ".xls", ".pdf"}:
        raise ImportFileError("Choose a PDF, Excel (.xlsx or .xls), or CSV file.", 415)
    if not content:
        raise ImportFileError("The file is empty.")
    try:
        if extension == ".pdf":
            return pdf_row(content)
        warnings: list[str] = []
        return spreadsheet_rows(content, extension, warnings), warnings, None
    except ImportFileError:
        raise
    except UnicodeDecodeError as exc:
        raise ImportFileError("Save the CSV file as UTF-8 before uploading it.") from exc
    except (
        BadZipFile,
        InvalidFileException,
        PyPdfError,
        xlrd.XLRDError,
        DefusedXmlException,
        csv.Error,
        KeyError,
        RuntimeError,
        ValueError,
        OSError,
        EOFError,
        TypeError,
        IndexError,
        OverflowError,
        SyntaxError,
        StructError,
        AssertionError,
    ) as exc:
        raise ImportFileError(f"The {extension[1:].upper()} file could not be read.") from exc
