from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Company, Contact, Deal, DealStageHistory, Pipeline, PipelineStage, User
from app.permissions import can_edit
from app.schemas import (
    DealCreate,
    DealListRead,
    DealRead,
    DealStageHistoryRead,
    DealUpdate,
    PipelineRead,
)
from app.security import current_user

router = APIRouter(tags=["deals"])


def active_deal(db: Session, deal_id: UUID) -> Deal:
    deal = db.scalar(select(Deal).where(Deal.id == deal_id, Deal.archived_at.is_(None)))
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found")
    return deal


def active_company(db: Session, company_id: UUID) -> Company:
    company = db.scalar(
        select(Company).where(Company.id == company_id, Company.archived_at.is_(None))
    )
    if company is None:
        raise HTTPException(status_code=422, detail="Company must be active")
    return company


def active_owner(db: Session, owner_id: UUID) -> User:
    owner = db.scalar(select(User).where(User.id == owner_id, User.is_active.is_(True)))
    if owner is None:
        raise HTTPException(status_code=422, detail="Deal owner must be an active user")
    return owner


def validate_primary_contact(
    db: Session,
    contact_id: UUID | None,
    company_id: UUID,
) -> None:
    if contact_id is None:
        return
    contact = db.scalar(
        select(Contact).where(Contact.id == contact_id, Contact.archived_at.is_(None))
    )
    if contact is None:
        raise HTTPException(status_code=422, detail="Primary contact must be active")
    if contact.company_id != company_id:
        raise HTTPException(
            status_code=422,
            detail="Primary contact must belong to the selected company",
        )


def validate_stage(db: Session, pipeline_id: UUID, stage_id: UUID) -> PipelineStage:
    stage = db.scalar(
        select(PipelineStage).where(
            PipelineStage.id == stage_id,
            PipelineStage.pipeline_id == pipeline_id,
        )
    )
    if stage is None:
        raise HTTPException(status_code=422, detail="Stage must belong to the selected pipeline")
    return stage


@router.get("/api/pipelines", response_model=list[PipelineRead])
def list_pipelines(
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[Pipeline]:
    return list(db.scalars(select(Pipeline).order_by(func.lower(Pipeline.name), Pipeline.id)))


@router.get("/api/deals", response_model=DealListRead)
def list_deals(
    q: str | None = Query(default=None, max_length=200),
    pipeline_id: UUID | None = None,
    stage_id: UUID | None = None,
    owner_id: UUID | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> DealListRead:
    filters = [Deal.archived_at.is_(None), Company.archived_at.is_(None)]
    if q and q.strip():
        search = f"%{q.strip()}%"
        filters.append(or_(Deal.name.ilike(search), Company.name.ilike(search)))
    if pipeline_id:
        filters.append(Deal.pipeline_id == pipeline_id)
    if stage_id:
        filters.append(Deal.stage_id == stage_id)
    if owner_id:
        filters.append(Deal.owner_id == owner_id)

    query = select(Deal).join(Company, Deal.company_id == Company.id).where(*filters)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    items = list(
        db.scalars(
            query.order_by(Deal.expected_close_date.asc().nullslast(), func.lower(Deal.name))
            .offset(offset)
            .limit(limit)
        )
    )
    return DealListRead(items=items, total=total, offset=offset, limit=limit)


@router.post("/api/deals", response_model=DealRead, status_code=status.HTTP_201_CREATED)
def create_deal(
    payload: DealCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Deal:
    active_company(db, payload.company_id)
    pipeline = db.get(Pipeline, payload.pipeline_id)
    if pipeline is None:
        raise HTTPException(status_code=422, detail="Pipeline not found")
    validate_stage(db, payload.pipeline_id, payload.stage_id)
    owner_id = payload.owner_id or user.id
    if owner_id != user.id and user.role != "lead":
        raise HTTPException(status_code=403, detail="Only a lead may assign another deal owner")
    active_owner(db, owner_id)
    validate_primary_contact(db, payload.primary_contact_id, payload.company_id)

    values = payload.model_dump(exclude={"owner_id"})
    deal = Deal(**values, owner_id=owner_id)
    db.add(deal)
    db.commit()
    db.refresh(deal)
    return deal


@router.get("/api/deals/{deal_id}", response_model=DealRead)
def read_deal(
    deal_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> Deal:
    return active_deal(db, deal_id)


@router.patch("/api/deals/{deal_id}", response_model=DealRead)
def update_deal(
    deal_id: UUID,
    payload: DealUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Deal:
    deal = active_deal(db, deal_id)
    if not can_edit(user, deal):
        raise HTTPException(status_code=403, detail="You cannot edit this deal")

    values = payload.model_dump(exclude_unset=True)
    if not values:
        raise HTTPException(status_code=422, detail="Provide at least one field to update")
    for required in ("name", "priority"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} cannot be empty")
    for required in ("pipeline_id", "stage_id", "company_id"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} cannot be empty")

    next_pipeline_id = values.get("pipeline_id", deal.pipeline_id)
    next_stage_id = values.get("stage_id", deal.stage_id)
    if "pipeline_id" in values and db.get(Pipeline, next_pipeline_id) is None:
        raise HTTPException(status_code=422, detail="Pipeline not found")
    validate_stage(db, next_pipeline_id, next_stage_id)
    next_company_id = values.get("company_id", deal.company_id)
    if "company_id" in values:
        active_company(db, next_company_id)
    if "owner_id" in values:
        owner_id = values["owner_id"]
        if owner_id is None:
            raise HTTPException(status_code=422, detail="Deal owner cannot be empty")
        if owner_id != user.id and user.role != "lead":
            raise HTTPException(status_code=403, detail="Only a lead may reassign a deal")
        active_owner(db, owner_id)
    next_contact_id = values.get("primary_contact_id", deal.primary_contact_id)
    validate_primary_contact(db, next_contact_id, next_company_id)

    previous_stage_id = deal.stage_id
    stage_changed = "stage_id" in values and values["stage_id"] != previous_stage_id

    for key, value in values.items():
        setattr(deal, key, value)
    if stage_changed:
        db.add(
            DealStageHistory(
                deal_id=deal.id,
                previous_stage_id=previous_stage_id,
                new_stage_id=values["stage_id"],
                changed_by_id=user.id,
            )
        )
    db.commit()
    db.refresh(deal)
    return deal


@router.patch("/api/deals/{deal_id}/stage", response_model=DealRead)
def move_deal_stage(
    deal_id: UUID,
    payload: dict[str, UUID],
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Deal:
    deal = active_deal(db, deal_id)
    if not can_edit(user, deal):
        raise HTTPException(status_code=403, detail="You cannot move this deal")
    stage_id = payload.get("stage_id")
    if stage_id is None:
        raise HTTPException(status_code=422, detail="stage_id is required")
    validate_stage(db, deal.pipeline_id, stage_id)
    if stage_id != deal.stage_id:
        previous_stage_id = deal.stage_id
        deal.stage_id = stage_id
        db.add(
            DealStageHistory(
                deal_id=deal.id,
                previous_stage_id=previous_stage_id,
                new_stage_id=stage_id,
                changed_by_id=user.id,
            )
        )
        db.commit()
        db.refresh(deal)
    return deal


@router.get(
    "/api/deals/{deal_id}/stage-history",
    response_model=list[DealStageHistoryRead],
)
def deal_stage_history(
    deal_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[DealStageHistory]:
    active_deal(db, deal_id)
    return list(
        db.scalars(
            select(DealStageHistory)
            .where(DealStageHistory.deal_id == deal_id)
            .order_by(DealStageHistory.changed_at, DealStageHistory.id)
        )
    )


@router.delete("/api/deals/{deal_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_deal(
    deal_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    deal = active_deal(db, deal_id)
    if not can_edit(user, deal):
        raise HTTPException(status_code=403, detail="You cannot archive this deal")
    deal.archived_at = datetime.now(UTC)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
