from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Company, CompanyNote, Contact, ContactCompanyHistory, Deal, Task, User
from app.permissions import can_edit, can_manage_note
from app.schemas import (
    CompanyCreate,
    CompanyListRead,
    CompanyNoteCreate,
    CompanyNoteRead,
    CompanyNoteUpdate,
    CompanyRead,
    CompanyReassignRequest,
    CompanyReassignResult,
    CompanyUpdate,
    ContactRead,
)
from app.security import current_user, require_lead
from app.services.notifications import create_notification_if_new

router = APIRouter(prefix="/api/companies", tags=["companies"])


def get_active_company(db: Session, company_id: UUID) -> Company:
    company = db.scalar(
        select(Company).where(Company.id == company_id, Company.archived_at.is_(None))
    )
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    return company


def get_active_owner(db: Session, owner_id: UUID) -> User:
    owner = db.scalar(select(User).where(User.id == owner_id, User.is_active.is_(True)))
    if owner is None:
        raise HTTPException(status_code=422, detail="Owner must be an active user")
    return owner


@router.get("/{company_id}/former-contacts", response_model=list[ContactRead])
def list_former_contacts(
    company_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[Contact]:
    get_active_company(db, company_id)
    former_ids = select(ContactCompanyHistory.contact_id).where(
        ContactCompanyHistory.company_id == company_id,
        ContactCompanyHistory.ended_at.is_not(None),
    )
    return list(
        db.scalars(
            select(Contact)
            .where(
                Contact.id.in_(former_ids),
                Contact.archived_at.is_(None),
                or_(Contact.company_id.is_(None), Contact.company_id != company_id),
            )
            .order_by(func.lower(Contact.last_name), func.lower(Contact.first_name))
        )
    )


def normalize_company_values(values: dict) -> dict:
    for field in ("website", "linkedin_url"):
        value = values.get(field)
        if value is not None:
            values[field] = str(value)
    return values


@router.post("", response_model=CompanyRead, status_code=status.HTTP_201_CREATED)  # Create and assign company
def create_company(
    payload: CompanyCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Company:
    """Create a company; reps own it by default and only leads may assign another owner."""
    owner_id = payload.owner_id or user.id
    if owner_id != user.id and user.role != "lead":
        raise HTTPException(status_code=403, detail="Only a lead may assign another owner")
    owner = get_active_owner(db, owner_id)  # Verify the owner is active
    values = payload.model_dump(exclude={"owner_id"})  # Convert input to a dict
    company = Company(
        **normalize_company_values(values),
        owner_id=owner.id,
    )
    db.add(company)
    db.commit()
    db.refresh(company)
    return company


@router.get("", response_model=CompanyListRead)  # List companies
def list_companies(
    q: str | None = Query(default=None, max_length=200),
    owner_id: UUID | None = None,
    industry: str | None = Query(default=None, max_length=120),
    city: str | None = Query(default=None, max_length=120),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> CompanyListRead:
    """List all active companies with optional filters and bounded pagination."""
    filters = [Company.archived_at.is_(None)]
    if q and q.strip():
        search = f"%{q.strip()}%"
        filters.append(Company.name.ilike(search))
    if owner_id:
        filters.append(Company.owner_id == owner_id)
    if industry and industry.strip():
        filters.append(Company.industry.ilike(industry.strip()))
    if city and city.strip():
        filters.append(Company.city.ilike(city.strip()))

    total = db.scalar(select(func.count()).select_from(Company).where(*filters)) or 0
    items = list(
        db.scalars(
            select(Company)
            .where(*filters)
            .order_by(func.lower(Company.name), Company.id)
            .offset(offset)
            .limit(limit)
        )
    )
    return CompanyListRead(items=items, total=total, offset=offset, limit=limit)


@router.get("/{company_id}", response_model=CompanyRead)
def read_company(
    company_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> Company:
    """Read any active company; reps have workspace-wide read access."""
    return get_active_company(db, company_id)


@router.patch("/{company_id}", response_model=CompanyRead)  # Update company
def update_company(
    company_id: UUID,
    payload: CompanyUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Company:
    """Update an owned company or any company as a lead."""
    company = get_active_company(db, company_id)
    if not can_edit(user, company):
        raise HTTPException(status_code=403, detail="You cannot edit this company")

    values = payload.model_dump(exclude_unset=True)
    if not values:
        raise HTTPException(status_code=422, detail="Provide at least one field to update")  # Require update fields
    if "owner_id" in values:
        owner_id = values.pop("owner_id")
        if owner_id is None:
            raise HTTPException(status_code=422, detail="Company owner cannot be empty")
        if user.role != "lead":
            raise HTTPException(status_code=403, detail="Only a lead may reassign a company")
        get_active_owner(db, owner_id)
        company.owner_id = owner_id

    if "name" in values and values["name"] is None:
        raise HTTPException(status_code=422, detail="Company name cannot be empty")

    for key, value in normalize_company_values(values).items():
        setattr(company, key, value)
    db.commit()
    db.refresh(company)
    return company


@router.delete("/{company_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_company(
    company_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    """Soft-archive an owned company or any company as a lead."""
    company = get_active_company(db, company_id)
    if not can_edit(user, company):
        raise HTTPException(status_code=403, detail="You cannot archive this company")
    company.archived_at = datetime.now(UTC)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{company_id}/notes", response_model=list[CompanyNoteRead])
def list_company_notes(
    company_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[CompanyNote]:
    """List dated company context notes visible to all active workspace users."""
    get_active_company(db, company_id)
    return list(
        db.scalars(
            select(CompanyNote)
            .where(CompanyNote.company_id == company_id)
            .order_by(CompanyNote.created_at.desc(), CompanyNote.id)
        )
    )


@router.post(
    "/{company_id}/notes",
    response_model=CompanyNoteRead,
    status_code=status.HTTP_201_CREATED,
)
def create_company_note(
    company_id: UUID,
    payload: CompanyNoteCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> CompanyNote:
    """Allow any authenticated rep or lead to add context to any active company."""
    get_active_company(db, company_id)
    note = CompanyNote(company_id=company_id, author_id=user.id, body=payload.body)
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.patch("/{company_id}/notes/{note_id}", response_model=CompanyNoteRead)  # Update company note
def update_company_note(
    company_id: UUID,
    note_id: UUID,
    payload: CompanyNoteUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> CompanyNote:
    """Only the note author or a lead may edit a context note."""
    get_active_company(db, company_id)
    note = db.scalar(
        select(CompanyNote).where(
            CompanyNote.id == note_id,
            CompanyNote.company_id == company_id,
        )
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Company context note not found")
    if not can_manage_note(user, note):
        raise HTTPException(status_code=403, detail="Only the author or a lead may edit this note")
    note.body = payload.body
    db.commit()
    db.refresh(note)
    return note


@router.delete("/{company_id}/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_company_note(
    company_id: UUID,
    note_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    """Only the note author or a lead may remove a context note."""
    get_active_company(db, company_id)
    note = db.scalar(
        select(CompanyNote).where(
            CompanyNote.id == note_id,
            CompanyNote.company_id == company_id,
        )
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Company context note not found")
    if not can_manage_note(user, note):
        raise HTTPException(status_code=403, detail="Only the author or a lead may delete this note")
    db.delete(note)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{company_id}/reassign", response_model=CompanyReassignResult)
def reassign_company(
    company_id: UUID,
    payload: CompanyReassignRequest,
    db: Session = Depends(get_db),
    lead: User = Depends(require_lead),
) -> CompanyReassignResult:
    """Reassign a company and optionally cascade to open deals, contacts, and open tasks."""
    company = get_active_company(db, company_id)
    new_owner = get_active_owner(db, payload.new_owner_id)

    company.owner_id = new_owner.id
    moved_deals_count = 0
    moved_contacts_count = 0
    moved_tasks_count = 0

    if payload.move_open_deals:
        company_deals = list(
            db.scalars(
                select(Deal).where(
                    Deal.company_id == company.id,
                    Deal.archived_at.is_(None),
                )
            )
        )
        for deal in company_deals:
            # Closed deals keep their original owner for credit and stats (A16).
            if not deal.stage.is_won and not deal.stage.is_lost and deal.owner_id != new_owner.id:
                deal.owner_id = new_owner.id
                moved_deals_count += 1

    if payload.move_contacts:
        contacts = list(
            db.scalars(
                select(Contact).where(
                    Contact.company_id == company.id,
                    Contact.archived_at.is_(None),
                )
            )
        )
        for contact in contacts:
            if contact.owner_id != new_owner.id:
                contact.owner_id = new_owner.id
                moved_contacts_count += 1

    if payload.move_open_tasks:
        open_tasks = list(
            db.scalars(
                select(Task).where(
                    Task.company_id == company.id,
                    Task.status == "open",
                )
            )
        )
        for task in open_tasks:
            if task.assignee_id != new_owner.id:
                task.assignee_id = new_owner.id
                moved_tasks_count += 1

    if new_owner.id != lead.id:
        create_notification_if_new(
            db,
            user_id=new_owner.id,
            kind="reassignment",
            title=f"Account assigned to you: {company.name}",
            body=(
                f"{lead.name} reassigned {company.name} to you"
                f" ({moved_deals_count} open deals, {moved_contacts_count} contacts, "
                f"{moved_tasks_count} open tasks)."
            ),
            link_url=f"/companies/{company.id}",
            company_id=company.id,
        )

    db.commit()
    db.refresh(company)
    return CompanyReassignResult(
        company=CompanyRead.model_validate(company),
        moved_deals_count=moved_deals_count,
        moved_contacts_count=moved_contacts_count,
        moved_tasks_count=moved_tasks_count,
    )
