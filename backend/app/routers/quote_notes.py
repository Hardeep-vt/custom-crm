from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_note_schemas import NoteInput, NoteOption, NoteStatus, NoteVisibility, SavedNote
from app.quote_terms_schemas import Activation
from app.security import current_user, require_lead
from app.services.quote_notes import DEFAULT, NOTES, default_note, note_rows, note_snapshot
from app.services.quote_terms import find_setting

router = APIRouter(prefix="/api/quote-notes", tags=["quote-notes"])
Db = Annotated[Session, Depends(get_db)]
MANAGERS = [Depends(require_lead)]


def is_default(record: QuoteSetting, default: QuoteSetting | None) -> bool:
    return bool(default and default.data["id"] == str(record.id))


def read_note(record: QuoteSetting, default: QuoteSetting | None) -> SavedNote:
    return SavedNote(
        **note_snapshot(record).model_dump(),
        active=record.data.get("active", True),
        is_default=is_default(record, default),
    )


@router.get("/options", dependencies=[Depends(current_user)])
def note_options(db: Db) -> list[NoteOption]:
    default = default_note(db)
    return [
        NoteOption(
            id=note.id,
            title=note.title,
            visibility=note.visibility,
            is_default=is_default(record, default),
        )
        for record in note_rows(db, status="active")
        for note in [note_snapshot(record)]
    ]


@router.get("", dependencies=MANAGERS)
def list_notes(
    db: Db,
    q: str = Query("", max_length=160),
    visibility: NoteVisibility | None = None,
    status: NoteStatus | None = None,
) -> list[SavedNote]:
    default = default_note(db)
    return [
        read_note(record, default)
        for record in note_rows(
            db,
            search=q,
            visibility=visibility,
            status=status,
        )
    ]


@router.post("", status_code=201, dependencies=MANAGERS)
def create_note(payload: NoteInput, db: Db) -> SavedNote:
    record = QuoteSetting(
        feature=NOTES,
        key=str(uuid4()),
        data={**payload.model_dump(), "active": True},
    )
    db.add(record)
    db.commit()
    return read_note(record, default_note(db))


@router.put("/{note_id}", dependencies=MANAGERS)
def edit_note(note_id: UUID, payload: NoteInput, db: Db) -> SavedNote:
    record = find_setting(db, NOTES, note_id, lock=True)
    record.data = {**payload.model_dump(), "active": record.data.get("active", True)}
    db.commit()
    return read_note(record, default_note(db))


@router.put("/{note_id}/active", dependencies=MANAGERS)
def set_note_active(note_id: UUID, payload: Activation, db: Db) -> SavedNote:
    record = find_setting(db, NOTES, note_id, lock=True)
    default = default_note(db, lock=True)
    if not payload.active and default and is_default(record, default):
        default.data = {"id": None}
    record.data = {**record.data, "active": payload.active}
    db.commit()
    return read_note(record, default)


@router.put("/{note_id}/default", dependencies=MANAGERS)
def set_note_default(note_id: UUID, db: Db) -> SavedNote:
    record = find_setting(db, NOTES, note_id, lock=True)
    if not record.data.get("active", True):
        raise HTTPException(409, "Activate this note before setting it as the default.")
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    data = {"id": str(record.id)}
    db.execute(
        insert(QuoteSetting)
        .values(feature=DEFAULT, key="default", data=data)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": data, "updated_at": func.now()},
        )
    )
    db.commit()
    return read_note(record, default_note(db))
