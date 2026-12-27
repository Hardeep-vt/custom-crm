from base64 import b64decode, b64encode
from binascii import Error as Base64Error
from datetime import UTC, datetime
from html import escape
from io import BytesIO
from typing import Iterable

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from PIL import Image, ImageOps
from pydantic import ValidationError
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape, letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Image as PDFImage
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_note_schemas import CustomerQuoteDocument
from app.quote_print_schemas import (
    MAX_LOGO_BYTES,
    MAX_LOGO_DATA_URL_LENGTH,
    QuoteBranding,
    QuotePrintSettings,
)
from app.quote_template_schemas import ItemLayout, QuoteKind

LOGO_FORMATS = {"data:image/png;base64": "PNG", "data:image/jpeg;base64": "JPEG"}
MAX_REQUEST_BYTES = MAX_LOGO_DATA_URL_LENGTH + 24 * 1024


async def read_branding_payload[Settings: QuoteBranding](
    request: Request,
    schema: type[Settings],
) -> Settings:
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_REQUEST_BYTES:
            raise HTTPException(413, "Settings exceed the maximum upload size.")
        raw.extend(chunk)
    try:
        settings = schema.model_validate_json(raw)
    except ValidationError as error:
        raise RequestValidationError(
            error.errors(include_input=False, include_context=False)
        ) from error
    return settings.model_copy(update={"logo": normalize_logo(settings.logo)})


def load_print_settings(db: Session) -> QuotePrintSettings:
    stored = db.scalar(
        select(QuoteSetting.data).where(
            QuoteSetting.feature == "print",
            QuoteSetting.key == "default",
        )
    )
    if stored is None:
        return QuotePrintSettings()
    values = {key: value for key, value in stored.items() if key in QuotePrintSettings.model_fields}
    if "orientation" not in values and stored.get("layout") in {"Portrait", "Landscape"}:
        values["orientation"] = stored["layout"]
    if not (values.get("logo") or "").startswith("data:image/png;base64,"):
        values["logo"] = None
    return QuotePrintSettings.model_validate(values)


def normalize_logo(logo: str | None) -> str | None:
    if logo is None:
        return None
    prefix, _, encoded = logo.partition(",")
    if prefix not in LOGO_FORMATS:
        raise HTTPException(422, "Choose a PNG or JPEG logo.")
    try:
        content = b64decode(encoded, validate=True)
        if len(content) > MAX_LOGO_BYTES:
            raise HTTPException(413, "The logo cannot exceed 2 MB.")
        with Image.open(BytesIO(content), formats=[LOGO_FORMATS[prefix]]) as image:
            if image.width * image.height > 4_000_000:
                raise HTTPException(422, "The logo cannot exceed 4 megapixels.")
            if getattr(image, "is_animated", False):
                raise HTTPException(422, "Choose a static logo image.")
            image.verify()
        with Image.open(BytesIO(content), formats=[LOGO_FORMATS[prefix]]) as image:
            cleaned = ImageOps.exif_transpose(image).convert("RGBA")
            cleaned.thumbnail((800, 320), Image.Resampling.LANCZOS)
            # Copy only the decoded pixels so no original image metadata is retained.
            output = BytesIO()
            clean_pixels = Image.frombytes("RGBA", cleaned.size, cleaned.tobytes())
            clean_pixels.save(output, format="PNG")
    except (Base64Error, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        raise HTTPException(422, "The logo must be a valid PNG or JPEG image.") from error
    return "data:image/png;base64," + b64encode(output.getvalue()).decode("ascii")


def render_quote_preview(
    settings: QuotePrintSettings,
    *,
    kind: QuoteKind | None = None,
    layout: ItemLayout = "detailed",
    customer_document: CustomerQuoteDocument | None = None,
) -> bytes:
    output = BytesIO()
    page_size = A4 if settings.page_size == "A4" else letter
    if settings.orientation == "Landscape":
        page_size = landscape(page_size)
    compact = settings.orientation == "Landscape"
    row_padding = 4 if compact else 7
    quotation = bool(customer_document and customer_document.quotation)
    pricing = customer_document.pricing if quotation else None
    document_label = (
        "Quotation" if quotation else "Quote notes" if customer_document else "Sample quotation"
    )
    ink = colors.HexColor("#152620")
    muted = colors.HexColor("#52645d")
    accent = colors.HexColor("#28634b")
    line = colors.HexColor("#dbe5df")
    tint = colors.HexColor("#eef5f0")
    body = ParagraphStyle("Body", fontName="Helvetica", fontSize=10, leading=15, textColor=ink)
    small = ParagraphStyle("Small", parent=body, fontSize=9, leading=13, textColor=muted)
    label = ParagraphStyle("Label", parent=body, fontName="Helvetica-Bold", textColor=accent)
    title = ParagraphStyle("Title", parent=label, fontSize=25, leading=30, textColor=ink)
    right = ParagraphStyle("Right", parent=body, alignment=TA_RIGHT)
    right_bold = ParagraphStyle("RightBold", parent=right, fontName="Helvetica-Bold")

    def paragraph(text: str, style: ParagraphStyle = body) -> Paragraph:
        safe_text = escape(text.replace("\r\n", "\n").replace("\r", "\n"))
        return Paragraph(safe_text.replace("\n", "<br/>"), style)

    footer = paragraph(settings.footer, small) if settings.footer else None
    footer_height = footer.wrap(page_size[0] - 80, page_size[1])[1] if footer else 0
    footer_rule_y = 41 + footer_height if footer else 31
    doc = SimpleDocTemplate(
        output,
        pagesize=page_size,
        leftMargin=40,
        rightMargin=40,
        topMargin=36,
        bottomMargin=footer_rule_y + 11,
        title=document_label,
        pageCompression=0,
    )

    def section(heading: str, content: str) -> Iterable:
        return [Spacer(1, 9 if compact else 12), paragraph(heading, label), paragraph(content)]

    def table(rows: list, widths: list, commands: list, *, repeat_rows: int = 0) -> Table:
        result = Table(rows, colWidths=widths, repeatRows=repeat_rows)
        result.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), row_padding),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), row_padding),
                    *commands,
                ]
            )
        )
        return result

    story = []
    if settings.logo:
        image = PDFImage(BytesIO(b64decode(settings.logo.split(",", 1)[1])))
        scale = min(110 / image.imageWidth, (38 if compact else 46) / image.imageHeight, 1)
        image.drawWidth = image.imageWidth * scale
        image.drawHeight = image.imageHeight * scale
        image.hAlign = "LEFT"
        story.extend([image, Spacer(1, 10)])
    story.extend(
        [
            paragraph(document_label.upper(), label),
            paragraph(customer_document.title if customer_document else "Quotation", title),
        ]
    )
    if settings.header:
        story.append(paragraph(settings.header, small))
    metadata = []
    if settings.show_quote_number:
        metadata.append(
            f"Quote number: {customer_document.number if customer_document else 'QT-0001'}"
        )
    if settings.show_quote_date:
        quote_date = customer_document.quote_date if customer_document else datetime.now(UTC)
        metadata.append(f"Quote date: {quote_date:%d %b %Y}")
    if quotation and customer_document.expiry_date:
        metadata.append(f"Valid through: {customer_document.expiry_date:%d %b %Y}")
    if metadata:
        story.extend([Spacer(1, 6), paragraph("  |  ".join(metadata), small)])

    contacts = []
    if settings.show_company and (not customer_document or settings.company_name):
        contacts.append(
            [
                paragraph(settings.company_name or "Your company", label),
                paragraph(
                    settings.company_address
                    or ("" if customer_document else "123 Business Avenue\nSample City, 10001")
                ),
            ]
        )
    if settings.show_customer:
        contacts.append(
            [
                paragraph("Customer", label),
                paragraph(
                    customer_document.customer_name
                    if customer_document
                    else "Example Customer\n123 Market Street\nSample City, 10002"
                ),
            ]
        )
    if contacts:
        story.extend(
            [
                Spacer(1, 14),
                table(
                    [contacts],
                    [doc.width / len(contacts)] * len(contacts),
                    [("BACKGROUND", (0, 0), (-1, -1), tint), ("LEFTPADDING", (0, 0), (-1, -1), 10)],
                ),
            ]
        )

    if settings.show_items and (not customer_document or (pricing and pricing.line_items)):
        item_label, item_names = {
            None: ("Product or service", ("Implementation service", "Support package")),
            "product": ("Product", ("Office chair", "Adjustable footrest")),
            "service": ("Service", ("Implementation service", "Support package")),
            "mixed": ("Product or service", ("Office chair", "Installation service")),
        }[kind]
        if pricing:
            item_rows = [
                (item_label, "Qty", "Unit price", "Amount"),
                *[
                    (
                        item.description,
                        format(item.quantity, "f"),
                        f"{pricing.currency} {item.unit_price:,.2f}",
                        f"{pricing.currency} {item.amount:,.2f}",
                    )
                    for item in pricing.line_items
                ],
            ]
        else:
            item_rows = [
                (item_label, "Qty", "Unit price", "Amount"),
                (item_names[0], "2", "$450.00", "$900.00"),
                (item_names[1], "1", "$150.00", "$150.00"),
            ]
        columns = (0, 3) if layout == "simple" else (0, 1, 2, 3)
        widths = (0.72, 0.28) if layout == "simple" else (0.49, 0.11, 0.20, 0.20)
        story.extend(
            [
                Spacer(1, 16),
                table(
                    [
                        [
                            paragraph(item_rows[0][column], label if column == 0 else right_bold)
                            for column in columns
                        ],
                        *[
                            [
                                paragraph(row[column], body if column == 0 else right)
                                for column in columns
                            ]
                            for row in item_rows[1:]
                        ],
                    ],
                    [doc.width * fraction for fraction in widths],
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), tint),
                        ("LINEBELOW", (0, 0), (-1, -1), 0.5, line),
                    ],
                    repeat_rows=1,
                ),
            ]
        )

    totals = [
        (settings.show_subtotal, "Subtotal", "$1,050.00"),
        (settings.show_discounts, "Discounts", "-$50.00"),
        (settings.show_taxes, "Taxes", "$80.00"),
        (settings.show_grand_total, "Grand total", "$1,080.00"),
    ]
    if pricing:
        totals = [
            (settings.show_subtotal, "Subtotal", f"{pricing.currency} {pricing.subtotal:,.2f}"),
            *(
                (
                    charge.kind != "discount" or settings.show_discounts,
                    charge.name,
                    f"{pricing.currency} {charge.amount:,.2f}",
                )
                for charge in pricing.charges
            ),
            (settings.show_taxes, "Tax", f"{pricing.currency} {pricing.tax_amount:,.2f}"),
            (settings.show_grand_total, "Grand total", f"{pricing.currency} {pricing.total:,.2f}"),
        ]
    total_rows = [
        [paragraph(name, label if name == "Grand total" else body), paragraph(amount, right_bold)]
        for visible, name, amount in totals
        if visible and (not customer_document or pricing)
    ]
    if total_rows:
        commands = (
            [("LINEABOVE", (0, -1), (-1, -1), 0.7, line)] if settings.show_grand_total else []
        )
        totals_table = table(total_rows, [115, 97], commands)
        totals_table.hAlign = "RIGHT"
        story.extend([Spacer(1, 12), totals_table])
    if settings.show_bank_details and not customer_document:
        story.extend(
            section("Bank details", settings.bank_details or "Sample payment instructions")
        )
    if settings.show_bank_details and quotation and customer_document.bank_account:
        account = customer_document.bank_account
        entries = [
            ("Account holder", account.holder),
            ("Bank", account.bank),
            ("Account number", account.account_number),
            ("IFSC", account.ifsc),
            ("SWIFT", account.swift),
            ("Branch", account.branch),
            ("Currency", account.currency),
        ]
        story.extend(
            section(
                "Bank details", "\n".join(f"{label}: {value}" for label, value in entries if value)
            )
        )
    if settings.show_terms and not customer_document:
        story.extend(
            section(
                "Terms and conditions", settings.terms or "This sample quote is valid for 30 days."
            )
        )
    if customer_document:
        if quotation and settings.show_terms:
            if settings.terms:
                story.extend(section("Terms and conditions", settings.terms))
            for term in customer_document.terms:
                story.extend(section(term.title, term.content))
        if not quotation and not customer_document.notes:
            story.extend([Spacer(1, 12), paragraph("No customer-facing notes.", small)])
        for note in customer_document.notes:
            story.extend(section(note.title, note.content))

    def draw_footer(canvas, document):
        canvas.setStrokeColor(line)
        canvas.line(40, footer_rule_y, page_size[0] - 40, footer_rule_y)
        if footer:
            footer.drawOn(canvas, 40, 36)
        canvas.setFillColor(muted)
        canvas.setFont("Helvetica", 8)
        canvas.drawRightString(page_size[0] - 40, 19, f"Page {document.page}")

    doc.build(story, onFirstPage=draw_footer, onLaterPages=draw_footer)
    return output.getvalue()
