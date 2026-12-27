from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import case, func, select, true
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_note_schemas import CustomerQuoteNote, NoteSnapshot, NoteStatus, NoteVisibility
from app.services.quote_terms import find_setting

NOTES = "notes"
DEFAULT = "notes_default"


def default_note(db: Session, *, lock: bool = False) -> QuoteSetting | None:
    query = select(QuoteSetting).where(
        QuoteSetting.feature == DEFAULT, QuoteSetting.key == "default"
    )
    return db.scalar(query.with_for_update() if lock else query)


def note_snapshot(record: QuoteSetting) -> NoteSnapshot:
    data = record.data
    return NoteSnapshot(
        id=record.id,
        title=data.get("title", data.get("name")),
        content=data.get("content", data.get("body")),
        visibility="customer" if data.get("visibility") in {"Customer", "customer"} else "internal",
    )


def note_rows(
    db: Session,
    *,
    search: str = "",
    visibility: NoteVisibility | None = None,
    status: NoteStatus | None = None,
) -> list[QuoteSetting]:
    data = QuoteSetting.data
    title = func.coalesce(data["title"].as_string(), data["name"].as_string())
    content = func.coalesce(data["content"].as_string(), data["body"].as_string())
    query = select(QuoteSetting).where(QuoteSetting.feature == NOTES)
    if search.strip():
        query = query.where(
            title.icontains(search.strip(), autoescape=True)
            | content.icontains(search.strip(), autoescape=True)
        )
    if visibility:
        audience = case(
            (data["visibility"].as_string().in_(["customer", "Customer"]), "customer"),
            else_="internal",
        )
        query = query.where(audience == visibility)
    if status:
        query = query.where(
            func.coalesce(data["active"].as_boolean(), true()).is_(status == "active")
        )
    return list(db.scalars(query.order_by(func.lower(title), QuoteSetting.id)))


def resolve_notes(db: Session, selected: list[UUID] | None) -> list[dict]:
    if selected is None:
        default = default_note(db)
        selected = [UUID(default.data["id"])] if default and default.data["id"] else []
    snapshots = []
    for key in dict.fromkeys(selected):
        record = find_setting(db, NOTES, key)
        if not record.data.get("active", True):
            raise HTTPException(422, "Choose active saved notes.")
        snapshots.append(note_snapshot(record).model_dump(mode="json"))
    return snapshots


def customer_quote_notes(db: Session, notes: list[dict]) -> list[CustomerQuoteNote]:
    """Require customer visibility at selection time and at export time."""
    candidates = {UUID(note["id"]): note for note in notes if note.get("visibility") == "customer"}
    if not candidates:
        return []
    allowed = set(
        db.scalars(
            select(QuoteSetting.id).where(
                QuoteSetting.feature == NOTES,
                QuoteSetting.id.in_(candidates),
                QuoteSetting.data["visibility"].as_string().in_(["customer", "Customer"]),
            )
        )
    )
    return [
        CustomerQuoteNote(title=note["title"], content=note["content"])
        for key, note in candidates.items()
        if key in allowed
    ]
