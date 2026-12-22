from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Activity, Company, Contact, ContactCompanyHistory, Deal, User
from app.schemas import ActivityCreate, ActivityKind, ActivityRead, ActivityUpdate
from app.security import current_user

router = APIRouter(prefix="/api/activities", tags=["activities"])


def get_active_record(db: Session, model, record_id: UUID, label: str):
    record = db.get(model, record_id)
    if record is None or getattr(record, "archived_at", None) is not None:
        raise HTTPException(status_code=422, detail=f"{label} must be active")
    return record


def resolve_links(
    db: Session,
    company_id: UUID | None,
    contact_id: UUID | None,
    deal_id: UUID | None,
) -> tuple[UUID | None, UUID | None, UUID | None]:
    company = get_active_record(db, Company, company_id, "Company") if company_id else None
    contact = get_active_record(db, Contact, contact_id, "Contact") if contact_id else None
    deal = get_active_record(db, Deal, deal_id, "Deal") if deal_id else None

    if company is not None and deal is not None and deal.company_id != company.id:
        raise HTTPException(
            status_code=422,
            detail="Deal does not belong to the selected company",
        )

    resolved_company_id = company.id if company else None
    if resolved_company_id is None and deal is not None:
        resolved_company_id = deal.company_id
    if resolved_company_id is None and contact is not None:
        resolved_company_id = contact.company_id

    if contact is not None and resolved_company_id is not None:
        currently_at_company = contact.company_id == resolved_company_id
        formerly_at_company = (
            db.scalar(
                select(ContactCompanyHistory.id)
                .where(
                    ContactCompanyHistory.contact_id == contact.id,
                    ContactCompanyHistory.company_id == resolved_company_id,
                )
                .limit(1)
            )
            is not None
        )
        if not currently_at_company and not formerly_at_company:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Contact does not belong to the selected deal's company"
                    if deal is not None and company is None
                    else "Contact does not belong to the selected company"
                ),
            )

    if resolved_company_id is None and contact is None and deal is None:
        raise HTTPException(
            status_code=422,
            detail="Link the activity to a company, contact, or deal",
        )
    return (
        resolved_company_id,
        contact.id if contact else None,
        deal.id if deal else None,
    )


def get_activity_or_404(db: Session, activity_id: UUID) -> Activity:
    activity = db.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status_code=404, detail="Activity not found")
    return activity


def can_manage_activity(user: User, activity: Activity) -> bool:
    return user.role == "lead" or activity.created_by_id == user.id


@router.get("", response_model=list[ActivityRead])
def list_activities(
    company_id: UUID | None = None,
    contact_id: UUID | None = None,
    deal_id: UUID | None = None,
    activity_type: ActivityKind | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[Activity]:
    query = select(Activity).order_by(Activity.occurred_at.desc(), Activity.created_at.desc())
    if company_id is not None:
        query = query.where(Activity.company_id == company_id)
    if contact_id is not None:
        query = query.where(Activity.contact_id == contact_id)
    if deal_id is not None:
        query = query.where(Activity.deal_id == deal_id)
    if activity_type is not None:
        query = query.where(Activity.activity_type == activity_type)
    return list(db.scalars(query.limit(limit)))


@router.post("", response_model=ActivityRead, status_code=status.HTTP_201_CREATED)
def create_activity(
    payload: ActivityCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Activity:
    company_id, contact_id, deal_id = resolve_links(
        db, payload.company_id, payload.contact_id, payload.deal_id
    )
    data = payload.model_dump(exclude={"company_id", "contact_id", "deal_id"})
    activity = Activity(
        **data,
        company_id=company_id,
        contact_id=contact_id,
        deal_id=deal_id,
        created_by_id=user.id,
    )
    db.add(activity)
    db.commit()
    db.refresh(activity)
    return activity


@router.get("/{activity_id}", response_model=ActivityRead)
def read_activity(
    activity_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> Activity:
    return get_activity_or_404(db, activity_id)


@router.patch("/{activity_id}", response_model=ActivityRead)
def update_activity(
    activity_id: UUID,
    payload: ActivityUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Activity:
    activity = get_activity_or_404(db, activity_id)
    if not can_manage_activity(user, activity):
        raise HTTPException(status_code=403, detail="You cannot edit this activity")

    values = payload.model_dump(exclude_unset=True)
    if not values:
        raise HTTPException(status_code=422, detail="Provide at least one field to update")
    for required in ("activity_type", "title", "occurred_at"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} cannot be empty")

    next_company_id = values.get("company_id", activity.company_id)
    next_contact_id = values.get("contact_id", activity.contact_id)
    next_deal_id = values.get("deal_id", activity.deal_id)
    company_id, contact_id, deal_id = resolve_links(
        db, next_company_id, next_contact_id, next_deal_id
    )
    for key, value in values.items():
        if key not in {"company_id", "contact_id", "deal_id"}:
            setattr(activity, key, value)
    activity.company_id = company_id
    activity.contact_id = contact_id
    activity.deal_id = deal_id
    db.commit()
    db.refresh(activity)
    return activity


@router.delete("/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity(
    activity_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    activity = get_activity_or_404(db, activity_id)
    if not can_manage_activity(user, activity):
        raise HTTPException(status_code=403, detail="You cannot delete this activity")
    db.delete(activity)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
