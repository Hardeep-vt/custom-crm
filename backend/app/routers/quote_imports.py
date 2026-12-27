from dataclasses import dataclass
from hashlib import sha256
from pathlib import PureWindowsPath
from typing import Annotated
from urllib.parse import unquote
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import QuoteDraft, QuoteSetting, User
from app.quote_import_schemas import (
    MAX_IMPORT_BYTES,
    ImportBatch,
    ImportConfirmation,
    ImportedQuote,
    ImportHistory,
    ImportIssue,
    ImportRow,
    ImportSelection,
)
from app.security import require_lead
from app.services.quote_import_extraction import ImportFileError, extract_quotations
from app.services.quote_imports import (
    FEATURE,
    import_batch,
    import_summary,
    match_company_names,
    review_rows,
)
from app.services.quote_series import allocate_quote_number, lock_series

router = APIRouter(prefix="/api/quote-imports", tags=["quote-imports"])
Db = Annotated[Session, Depends(get_db)]
Lead = Annotated[User, Depends(require_lead)]


@dataclass
class Upload:
    filename: str
    content: bytes
    error: ImportFileError | None = None


async def read_upload(request: Request, _user: Lead) -> Upload:
    name = PureWindowsPath(unquote(request.headers.get("X-Filename", ""))).name
    name = "".join(character for character in name if character.isprintable()).strip()
    if not name:
        return Upload("Unnamed upload", b"", ImportFileError("Choose a file to upload."))
    if len(name) > 255:
        return Upload(name[:255], b"", ImportFileError("Use a filename of up to 255 characters."))
    length = request.headers.get("content-length", "")
    too_large = ImportFileError("The file exceeds the 5 MiB upload limit.", 413)
    if length.isdecimal() and (len(length) > 10 or int(length) > MAX_IMPORT_BYTES):
        return Upload(name, b"", too_large)
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_IMPORT_BYTES:
            return Upload(name, b"", too_large)
        data.extend(chunk)
    return Upload(name, bytes(data))


def owner_imports(user: User):
    return select(QuoteSetting).where(
        QuoteSetting.feature == FEATURE, QuoteSetting.data["owner_id"].as_string() == str(user.id)
    )


def get_batch(db: Session, user: User, batch_id: UUID, *, lock: bool = False) -> QuoteSetting:
    query = owner_imports(user).where(QuoteSetting.id == batch_id)
    record = db.scalar(
        query.with_for_update().execution_options(populate_existing=True) if lock else query
    )
    if record is None:
        raise HTTPException(404, "Import not found.")
    return record


def check_selection(batch: QuoteSetting, rows: list[ImportRow]) -> None:
    if batch.data["status"] != "review":
        raise HTTPException(409, "This import is no longer awaiting review.")
    available = {row["row"] for row in batch.data["rows"]}
    selected = {row.row for row in rows}
    if len(selected) != len(rows) or selected - available:
        raise HTTPException(422, "Select distinct rows from this upload.")


@router.get("")
def list_imports(db: Db, user: Lead, offset: Annotated[int, Query(ge=0)] = 0) -> ImportHistory:
    page_size = 20
    records = list(
        db.scalars(
            owner_imports(user)
            .order_by(QuoteSetting.created_at.desc(), QuoteSetting.id)
            .offset(offset)
            .limit(page_size + 1)
        )
    )
    return ImportHistory(
        batches=[import_summary(row) for row in records[:page_size]],
        has_more=len(records) > page_size,
    )


@router.post("", status_code=201)
def upload_file(upload: Annotated[Upload, Depends(read_upload)], db: Db, user: Lead) -> ImportBatch:
    data = {"filename": upload.filename, "owner_id": str(user.id)}
    record = QuoteSetting(feature=FEATURE, key=str(uuid4()), data=data)
    db.add(record)
    try:
        if upload.error:
            raise upload.error
        rows, warnings, excerpt = extract_quotations(upload.filename, upload.content)
    except ImportFileError as exc:
        record.data = {**data, "status": "failed", "error": str(exc)}
        db.commit()
        raise HTTPException(exc.status_code, str(exc)) from exc

    digest = sha256(upload.content).hexdigest()
    imported_before = db.scalar(
        select(QuoteSetting.id)
        .where(
            QuoteSetting.feature == FEATURE,
            QuoteSetting.data["file_digest"].as_string() == digest,
            QuoteSetting.data["status"].as_string() == "imported",
        )
        .limit(1)
    )
    if imported_before:
        warnings.append("This exact file has previously been imported. Review any matching quotes.")
    match_company_names(db, rows)
    _, issues = review_rows(db, rows)
    record.data = {
        **data,
        "file_digest": digest,
        "status": "review",
        "row_count": len(rows),
        "rows": [row.model_dump(mode="json") for row in rows],
        "warnings": warnings,
        "text_excerpt": excerpt,
    }
    db.commit()
    return import_batch(record, issues)


@router.get("/{batch_id}")
def read_import(batch_id: UUID, db: Db, user: Lead) -> ImportBatch:
    batch = get_batch(db, user, batch_id)
    issues = []
    if batch.data["status"] == "review":
        _, issues = review_rows(db, [ImportRow.model_validate(row) for row in batch.data["rows"]])
    return import_batch(batch, issues)


@router.post("/{batch_id}/review")
def review_import(
    batch_id: UUID, selection: ImportSelection, db: Db, user: Lead
) -> list[ImportIssue]:
    check_selection(get_batch(db, user, batch_id), selection.rows)
    _, issues = review_rows(db, selection.rows)
    return issues


@router.post("/{batch_id}/confirm")
def confirm_import(
    batch_id: UUID, selection: ImportConfirmation, db: Db, user: Lead
) -> ImportBatch:
    if not selection.confirmed:
        raise HTTPException(422, "Confirm that the selected quotations have been reviewed.")
    get_batch(db, user, batch_id)
    # Quote creation uses this same lock, so duplicate checks and number allocation agree.
    lock_series(db)
    batch = get_batch(db, user, batch_id, lock=True)
    if batch.data["status"] == "imported":
        return import_batch(batch)
    check_selection(batch, selection.rows)
    checked, issues = review_rows(db, selection.rows)
    if issues:
        raise HTTPException(422, [issue.model_dump(mode="json") for issue in issues])
    quotes = []
    for entry in checked:
        row = entry.row
        draft = QuoteDraft(
            company_id=entry.company_id,
            owner_id=user.id,
            title=row.title,
            number=allocate_quote_number(db),
            quote_date=entry.quote_date,
            expiry_date=entry.expiry_date,
            currency=entry.pricing.currency,
            subtotal=entry.pricing.subtotal,
            total=entry.pricing.total,
            details={
                "kind": entry.kind,
                "pricing": entry.pricing.model_dump(mode="json"),
                "extra_fields": entry.extra_fields,
                "imported_terms": row.terms,
                "import_source": {
                    "batch_id": str(batch.id),
                    "row": row.row,
                    "source_number": row.source_number,
                    "reference_key": row.source_number.lower(),
                },
            },
        )
        db.add(draft)
        db.flush()
        quotes.append(
            ImportedQuote(
                id=draft.id, number=draft.number, title=draft.title, source_number=row.source_number
            ).model_dump(mode="json")
        )
    batch.data = {
        **{key: value for key, value in batch.data.items() if key not in {"rows", "text_excerpt"}},
        "status": "imported",
        "quotes": quotes,
    }
    db.commit()
    return import_batch(batch)
