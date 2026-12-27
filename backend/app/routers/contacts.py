from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Company, Contact, ContactCompanyHistory, ContactNote, User
from app.permissions import can_edit, can_manage_note
from app.schemas import (
    ContactCompanyHistoryRead,
    ContactCreate,
    ContactListRead,
    ContactMoveRequest,
    ContactNoteCreate,
    ContactNoteRead,
    ContactNoteUpdate,
    ContactRead,
    ContactSnoozeRequest,
    ContactUpdate,
)
from app.security import current_user

router = APIRouter(prefix="/api/contacts", tags=["contacts"])


def get_active_contact(db: Session, contact_id: UUID) -> Contact:
    contact = db.scalar(select(Contact).where(Contact.id == contact_id, Contact.archived_at.is_(None)))
    if contact is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    return contact


def get_active_company(db: Session, company_id: UUID) -> Company:
    company = db.scalar(select(Company).where(Company.id == company_id, Company.archived_at.is_(None)))
    if company is None:
        raise HTTPException(status_code=422, detail="Company must be active")
    return company


def duplicate_email_warnings(db: Session, email: str | None, *, excluding: UUID | None = None) -> list[str]:
    if not email:
        return []
    filters = [Contact.email.is_not(None), func.lower(Contact.email) == email.lower(), Contact.archived_at.is_(None)]
    if excluding is not None:
        filters.append(Contact.id != excluding)
    if db.scalar(select(Contact.id).where(*filters).limit(1)) is not None:
        return ["Another active contact already uses this email address."]
    return []


def move_affiliation(db: Session, contact: Contact, new_company_id: UUID | None) -> None:
    if new_company_id == contact.company_id:
        return
    if new_company_id is not None:
        get_active_company(db, new_company_id)

    moved_at = datetime.now(UTC)
    current_history = db.scalar(
        select(ContactCompanyHistory)
        .where(ContactCompanyHistory.contact_id == contact.id, ContactCompanyHistory.ended_at.is_(None))
        .order_by(ContactCompanyHistory.started_at.desc())
        .limit(1)
    )
    if current_history is not None:
        current_history.ended_at = moved_at
    elif contact.company_id is not None:
        db.add(
            ContactCompanyHistory(
                contact_id=contact.id,
                company_id=contact.company_id,
                started_at=contact.created_at,
                ended_at=moved_at,
            )
        )

    contact.company_id = new_company_id
    contact.company = db.get(Company, new_company_id) if new_company_id is not None else None
    if new_company_id is not None:
        db.add(
            ContactCompanyHistory(
                contact_id=contact.id,
                company_id=new_company_id,
                started_at=moved_at,
            )
        )


@router.post("", response_model=ContactRead, status_code=status.HTTP_201_CREATED)
def create_contact(
    payload: ContactCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> ContactRead:
    if payload.company_id is not None:
        get_active_company(db, payload.company_id)
    warnings = duplicate_email_warnings(db, payload.email)
    contact = Contact(**payload.model_dump(), owner_id=user.id)
    db.add(contact)
    db.flush()
    if contact.company_id is not None:
        db.add(
            ContactCompanyHistory(
                contact_id=contact.id,
                company_id=contact.company_id,
                started_at=contact.created_at,
            )
        )
    db.commit()
    db.refresh(contact)
    return ContactRead.model_validate(contact).model_copy(update={"warnings": warnings})


@router.get("", response_model=ContactListRead)
def list_contacts(
    q: str | None = Query(default=None, max_length=320),
    owner_id: UUID | None = None,
    company_id: UUID | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> ContactListRead:
    filters = [Contact.archived_at.is_(None), Company.archived_at.is_(None)]
    if q and q.strip():
        search = f"%{q.strip()}%"
        filters.append(
            or_(
                Contact.first_name.ilike(search),
                Contact.last_name.ilike(search),
                (Contact.first_name + " " + Contact.last_name).ilike(search),
                Contact.email.ilike(search),
            )
        )
    if owner_id:
        filters.append(Contact.owner_id == owner_id)
    if company_id:
        filters.append(Contact.company_id == company_id)

    query = select(Contact).outerjoin(Company, Contact.company_id == Company.id).where(
        *filters,
        or_(Contact.company_id.is_(None), Company.archived_at.is_(None)),
    )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    items = list(
        db.scalars(
            query.order_by(func.lower(Contact.last_name), func.lower(Contact.first_name), Contact.id)
            .offset(offset)
            .limit(limit)
        )
    )
    return ContactListRead(items=items, total=total, offset=offset, limit=limit)


@router.get("/{contact_id}", response_model=ContactRead)
def read_contact(
    contact_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> ContactRead:
    return get_active_contact(db, contact_id)


@router.get("/{contact_id}/history", response_model=list[ContactCompanyHistoryRead])
def contact_history(
    contact_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[ContactCompanyHistory]:
    get_active_contact(db, contact_id)
    return list(
        db.scalars(
            select(ContactCompanyHistory)
            .where(ContactCompanyHistory.contact_id == contact_id)
            .order_by(ContactCompanyHistory.started_at.desc(), ContactCompanyHistory.id)
        )
    )


@router.post("/{contact_id}/move", response_model=ContactRead)  # Move contact to another company
def move_contact(
    contact_id: UUID,
    payload: ContactMoveRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> ContactRead:
    contact = get_active_contact(db, contact_id)
    if not can_edit(user, contact):
        raise HTTPException(status_code=403, detail="You cannot move this contact")
    if payload.new_company_id == contact.company_id:
        raise HTTPException(status_code=422, detail="Choose a different company")
    move_affiliation(db, contact, payload.new_company_id)
    db.commit()
    db.refresh(contact)
    return ContactRead.model_validate(contact)


@router.post("/{contact_id}/snooze-followup", response_model=ContactRead)
def snooze_contact_followup(
    contact_id: UUID,
    payload: ContactSnoozeRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> ContactRead:
    """Snooze (or clear when days=0) the 10-day email follow-up reminder for a contact."""
    contact = get_active_contact(db, contact_id)
    if not can_edit(user, contact):
        raise HTTPException(status_code=403, detail="You cannot snooze reminders for this contact")
    contact.followup_snoozed_until = (
        datetime.now(UTC) + timedelta(days=payload.days) if payload.days > 0 else None
    )
    db.commit()
    db.refresh(contact)
    return ContactRead.model_validate(contact)


@router.patch("/{contact_id}", response_model=ContactRead)
def update_contact(
    contact_id: UUID,
    payload: ContactUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> ContactRead:
    contact = get_active_contact(db, contact_id)
    if not can_edit(user, contact):
        raise HTTPException(status_code=403, detail="You cannot edit this contact")
    values = payload.model_dump(exclude_unset=True)
    if not values:
        raise HTTPException(status_code=422, detail="Provide at least one field to update")
    if any(key in values and values[key] is None for key in ("first_name", "last_name")):
        raise HTTPException(status_code=422, detail="Contact name cannot be empty")
    company_change = values.pop("company_id") if "company_id" in values else None
    company_was_changed = "company_id" in payload.model_fields_set and company_change != contact.company_id
    if company_was_changed:
        move_affiliation(db, contact, company_change)
    warnings = duplicate_email_warnings(db, values.get("email", contact.email), excluding=contact.id)
    for key, value in values.items():
        setattr(contact, key, value)
    db.commit()
    db.refresh(contact)
    return ContactRead.model_validate(contact).model_copy(update={"warnings": warnings})


@router.delete("/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_contact(
    contact_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    contact = get_active_contact(db, contact_id)
    if not can_edit(user, contact):
        raise HTTPException(status_code=403, detail="You cannot archive this contact")
    contact.archived_at = datetime.now(UTC)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{contact_id}/notes", response_model=list[ContactNoteRead])
def list_contact_notes(
    contact_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[ContactNote]:
    get_active_contact(db, contact_id)
    return list(
        db.scalars(
            select(ContactNote)
            .where(ContactNote.contact_id == contact_id)
            .order_by(ContactNote.created_at.desc(), ContactNote.id)
        )
    )


@router.post(
    "/{contact_id}/notes", response_model=ContactNoteRead, status_code=status.HTTP_201_CREATED
)
def create_contact_note(
    contact_id: UUID,
    payload: ContactNoteCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> ContactNote:
    get_active_contact(db, contact_id)
    note = ContactNote(contact_id=contact_id, author_id=user.id, body=payload.body)
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


def get_contact_note(db: Session, contact_id: UUID, note_id: UUID) -> ContactNote:
    get_active_contact(db, contact_id)
    note = db.scalar(
        select(ContactNote).where(ContactNote.id == note_id, ContactNote.contact_id == contact_id)
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Contact note not found")
    return note


@router.patch("/{contact_id}/notes/{note_id}", response_model=ContactNoteRead)
def update_contact_note(
    contact_id: UUID,
    note_id: UUID,
    payload: ContactNoteUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> ContactNote:
    note = get_contact_note(db, contact_id, note_id)
    if not can_manage_note(user, note):
        raise HTTPException(status_code=403, detail="Only the author or a lead may edit this note")
    note.body = payload.body
    db.commit()
    db.refresh(note)
    return note


@router.delete("/{contact_id}/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact_note(
    contact_id: UUID,
    note_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    note = get_contact_note(db, contact_id, note_id)
    if not can_manage_note(user, note):
        raise HTTPException(
            status_code=403, detail="Only the author or a lead may delete this note"
        )
    db.delete(note)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
