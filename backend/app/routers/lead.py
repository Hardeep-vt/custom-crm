from collections import defaultdict
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Activity, Company, Contact, Deal, PipelineStage, Task, User
from app.schemas import (
    LeadAttentionDeal,
    LeadAttentionTask,
    LeadOverviewRead,
    LeadRepSummary,
    LeadStageSummary,
)
from app.security import require_lead
from app.services.notifications import ensure_utc

router = APIRouter(prefix="/api/lead", tags=["lead"])


@router.get("/overview", response_model=LeadOverviewRead)
def lead_overview(
    db: Session = Depends(get_db),
    _lead: User = Depends(require_lead),
) -> LeadOverviewRead:
    now = datetime.now(UTC)
    seven_days_ago = now - timedelta(days=7)

    users = list(
        db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.name, User.email))
    )
    users_by_id = {u.id: u for u in users}
    companies = list(db.scalars(select(Company).where(Company.archived_at.is_(None))))
    contacts = list(db.scalars(select(Contact).where(Contact.archived_at.is_(None))))
    deals = list(
        db.scalars(
            select(Deal)
            .join(Company, Deal.company_id == Company.id)
            .where(Deal.archived_at.is_(None), Company.archived_at.is_(None))
        )
    )
    tasks = list(db.scalars(select(Task)))
    recent_activities = list(
        db.scalars(select(Activity).where(Activity.occurred_at >= seven_days_ago))
    )
    all_stages = list(db.scalars(select(PipelineStage).order_by(PipelineStage.sort_order)))

    open_deals = [d for d in deals if not d.stage.is_won and not d.stage.is_lost]
    won_deals = [d for d in deals if d.stage.is_won]
    lost_deals = [d for d in deals if d.stage.is_lost]
    open_tasks = [t for t in tasks if t.status == "open"]
    overdue_tasks = [t for t in open_tasks if ensure_utc(t.due_at) < now]

    open_pipeline_amount = sum((d.amount or Decimal("0") for d in open_deals), Decimal("0"))
    won_amount = sum((d.amount or Decimal("0") for d in won_deals), Decimal("0"))

    stage_buckets: dict[str, LeadStageSummary] = {}
    for stage in all_stages:
        if stage.name not in stage_buckets:
            stage_buckets[stage.name] = LeadStageSummary(
                stage_name=stage.name,
                is_won=stage.is_won,
                is_lost=stage.is_lost,
                deals_count=0,
                total_amount=Decimal("0"),
            )
    for deal in deals:
        bucket = stage_buckets.setdefault(
            deal.stage.name,
            LeadStageSummary(
                stage_name=deal.stage.name,
                is_won=deal.stage.is_won,
                is_lost=deal.stage.is_lost,
                deals_count=0,
                total_amount=Decimal("0"),
            ),
        )
        bucket.deals_count += 1
        bucket.total_amount += deal.amount or Decimal("0")

    companies_by_owner: dict[UUID, int] = defaultdict(int)
    for company in companies:
        companies_by_owner[company.owner_id] += 1

    open_deals_by_owner: dict[UUID, list[Deal]] = defaultdict(list)
    won_deals_by_owner: dict[UUID, list[Deal]] = defaultdict(list)
    for deal in open_deals:
        open_deals_by_owner[deal.owner_id].append(deal)
    for deal in won_deals:
        won_deals_by_owner[deal.owner_id].append(deal)

    open_tasks_by_owner: dict[UUID, int] = defaultdict(int)
    overdue_tasks_by_owner: dict[UUID, int] = defaultdict(int)
    for task in open_tasks:
        open_tasks_by_owner[task.assignee_id] += 1
        if ensure_utc(task.due_at) < now:
            overdue_tasks_by_owner[task.assignee_id] += 1

    activities_by_owner: dict[UUID, int] = defaultdict(int)
    for act in recent_activities:
        activities_by_owner[act.created_by_id] += 1

    reps = [
        LeadRepSummary(
            user_id=u.id,
            name=u.name,
            email=u.email,
            role=u.role,
            team=u.team,
            companies_count=companies_by_owner[u.id],
            open_deals_count=len(open_deals_by_owner[u.id]),
            open_pipeline_amount=sum(
                (d.amount or Decimal("0") for d in open_deals_by_owner[u.id]),
                Decimal("0"),
            ),
            won_deals_count=len(won_deals_by_owner[u.id]),
            won_amount=sum(
                (d.amount or Decimal("0") for d in won_deals_by_owner[u.id]),
                Decimal("0"),
            ),
            open_tasks_count=open_tasks_by_owner[u.id],
            overdue_tasks_count=overdue_tasks_by_owner[u.id],
            activities_last_7d=activities_by_owner[u.id],
        )
        for u in users
    ]

    attention_tasks = [
        LeadAttentionTask(
            id=t.id,
            title=t.title,
            assignee_name=users_by_id[t.assignee_id].name if t.assignee_id in users_by_id else "—",
            due_at=ensure_utc(t.due_at),
            company_id=t.company_id,
            deal_id=t.deal_id,
        )
        for t in sorted(overdue_tasks, key=lambda item: ensure_utc(item.due_at))[:10]
    ]

    recent_open_deals = [
        LeadAttentionDeal(
            id=d.id,
            name=d.name,
            company_id=d.company_id,
            company_name=d.company.name,
            owner_name=d.owner.name,
            stage_name=d.stage.name,
            amount=d.amount,
            expected_close_date=d.expected_close_date,
        )
        for d in sorted(open_deals, key=lambda item: ensure_utc(item.updated_at), reverse=True)[:10]
    ]

    return LeadOverviewRead(
        total_companies=len(companies),
        total_contacts=len(contacts),
        open_deals_count=len(open_deals),
        open_pipeline_amount=open_pipeline_amount,
        won_deals_count=len(won_deals),
        won_amount=won_amount,
        lost_deals_count=len(lost_deals),
        open_tasks_count=len(open_tasks),
        overdue_tasks_count=len(overdue_tasks),
        activities_last_7d=len(recent_activities),
        stages=list(stage_buckets.values()),
        reps=reps,
        overdue_tasks=attention_tasks,
        recent_open_deals=recent_open_deals,
    )
