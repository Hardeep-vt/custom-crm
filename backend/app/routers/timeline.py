from collections import Counter
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import (
    Activity,
    Company,
    CompanyNote,
    Contact,
    ContactCompanyHistory,
    ContactNote,
    CustomerFeedback,
    Deal,
    DealStageHistory,
    Task,
    User,
)
from app.schemas import (
    CustomerFeedbackCreate,
    CustomerFeedbackRead,
    ResponsePatternRead,
    TimelineEventRead,
    TimelineResponseRead,
    TimelineSummaryRead,
)
from app.security import current_user

router = APIRouter(tags=["timeline"])


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def get_active_company_or_404(db: Session, company_id: UUID) -> Company:
    company = db.scalar(
        select(Company).where(Company.id == company_id, Company.archived_at.is_(None))
    )
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    return company


def get_active_contact_or_404(db: Session, contact_id: UUID) -> Contact:
    contact = db.scalar(
        select(Contact).where(Contact.id == contact_id, Contact.archived_at.is_(None))
    )
    if contact is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    return contact


def get_active_deal_or_404(db: Session, deal_id: UUID) -> Deal:
    deal = db.scalar(select(Deal).where(Deal.id == deal_id, Deal.archived_at.is_(None)))
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found")
    return deal


def activity_to_event(activity: Activity, user: User) -> TimelineEventRead:
    contact_name = (
        f"{activity.contact.first_name} {activity.contact.last_name}"
        if activity.contact
        else None
    )
    summary_parts = [p for p in (activity.outcome, activity.details) if p]
    summary = summary_parts[0] if summary_parts else None
    return TimelineEventRead(
        id=f"activity:{activity.id}",
        source_id=activity.id,
        kind=activity.activity_type,  # type: ignore[arg-type]
        title=activity.title,
        summary=summary,
        details=activity.details,
        outcome=activity.outcome,
        next_steps=activity.next_steps,
        direction=activity.direction,
        duration_minutes=activity.duration_minutes,
        occurred_at=ensure_utc(activity.occurred_at),
        actor_id=activity.created_by_id,
        actor_name=activity.created_by.name,
        company_id=activity.company_id,
        company_name=activity.company.name if activity.company else None,
        contact_id=activity.contact_id,
        contact_name=contact_name,
        deal_id=activity.deal_id,
        deal_name=activity.deal.name if activity.deal else None,
        can_edit=user.role == "lead" or activity.created_by_id == user.id,
    )


def build_summary(events: list[TimelineEventRead]) -> TimelineSummaryRead:
    ordered = sorted(events, key=lambda item: item.occurred_at)
    meetings = sum(1 for item in ordered if item.kind == "meeting")
    calls = sum(1 for item in ordered if item.kind == "call")
    emails = sum(1 for item in ordered if item.kind == "email")
    deals = sum(1 for item in ordered if item.kind in {"deal_created", "deal_stage"})
    tasks = sum(1 for item in ordered if item.kind == "task")
    notes = sum(
        1 for item in ordered if item.kind in {"note", "company_note", "contact_note", "feedback"}
    )
    now = datetime.now(UTC)
    interaction_kinds = {"meeting", "call", "email", "note", "deal_stage", "deal_created"}
    past_interactions = [
        item
        for item in ordered
        if item.occurred_at <= now and item.kind in interaction_kinds
    ]
    upcoming_events = [
        item
        for item in ordered
        if item.occurred_at > now and (item.kind in interaction_kinds or item.kind == "task")
    ]
    latest = past_interactions[-1] if past_interactions else None
    next_upcoming = upcoming_events[0] if upcoming_events else None
    return TimelineSummaryRead(
        total_events=len(ordered),
        meetings_count=meetings,
        calls_count=calls,
        emails_count=emails,
        deals_count=deals,
        tasks_count=tasks,
        notes_count=notes,
        last_interaction_at=latest.occurred_at if latest else None,
        last_interaction_title=latest.title if latest else None,
        last_interaction_kind=latest.kind if latest else None,
        next_upcoming_at=next_upcoming.occurred_at if next_upcoming else None,
        next_upcoming_title=next_upcoming.title if next_upcoming else None,
        next_upcoming_kind=next_upcoming.kind if next_upcoming else None,
    )


def deal_events(db: Session, deals: list[Deal]) -> list[TimelineEventRead]:
    events: list[TimelineEventRead] = []
    if not deals:
        return events
    deal_ids = [d.id for d in deals]
    histories = list(
        db.scalars(
            select(DealStageHistory)
            .where(DealStageHistory.deal_id.in_(deal_ids))
            .order_by(DealStageHistory.changed_at, DealStageHistory.id)
        )
    )
    histories_by_deal: dict[UUID, list[DealStageHistory]] = {}
    for history in histories:
        histories_by_deal.setdefault(history.deal_id, []).append(history)

    for deal in deals:
        deal_histories = histories_by_deal.get(deal.id, [])
        opening_stage = (
            deal.initial_stage
            or (deal_histories[0].previous_stage if deal_histories else deal.stage)
        )
        opening_owner = deal.initial_owner or deal.owner
        amount_label = f" · ${deal.amount:,.0f}" if deal.amount is not None else ""
        events.append(
            TimelineEventRead(
                id=f"deal_created:{deal.id}",
                source_id=deal.id,
                kind="deal_created",
                title=f"Deal opened: {deal.name}",
                summary=f"{deal.pipeline.name} ({opening_stage.name}){amount_label}",
                details=(
                    f"Deal '{deal.name}' opened in pipeline '{deal.pipeline.name}' "
                    f"at stage '{opening_stage.name}' by {opening_owner.name}{amount_label}."
                ),
                occurred_at=ensure_utc(deal.created_at),
                actor_id=opening_owner.id,
                actor_name=opening_owner.name,
                company_id=deal.company_id,
                company_name=deal.company.name,
                contact_id=deal.primary_contact_id,
                contact_name=(
                    f"{deal.primary_contact.first_name} {deal.primary_contact.last_name}"
                    if deal.primary_contact
                    else None
                ),
                deal_id=deal.id,
                deal_name=deal.name,
            )
        )
    deals_by_id = {d.id: d for d in deals}
    for item in histories:
        deal = deals_by_id[item.deal_id]
        events.append(
            TimelineEventRead(
                id=f"deal_stage:{item.id}",
                source_id=item.id,
                kind="deal_stage",
                title=f"{deal.name}: {item.previous_stage.name} → {item.new_stage.name}",
                summary=f"Stage moved from {item.previous_stage.name} to {item.new_stage.name}",
                details=(
                    f"Deal '{deal.name}' moved from {item.previous_stage.name} "
                    f"to {item.new_stage.name} by {item.changed_by.name}."
                ),
                occurred_at=ensure_utc(item.changed_at),
                actor_id=item.changed_by_id,
                actor_name=item.changed_by.name,
                company_id=deal.company_id,
                company_name=deal.company.name,
                deal_id=deal.id,
                deal_name=deal.name,
            )
        )
    return events


def task_events(tasks: list[Task], users_by_id: dict[UUID, User]) -> list[TimelineEventRead]:
    events: list[TimelineEventRead] = []
    for task in tasks:
        assignee = users_by_id.get(task.assignee_id)
        events.append(
            TimelineEventRead(
                id=f"task:{task.id}",
                source_id=task.id,
                kind="task",
                title=f"Task ({task.status}): {task.title}",
                summary=task.description or f"Due {ensure_utc(task.due_at).strftime('%b %d, %Y')}",
                details=task.description,
                outcome="Completed" if task.status == "done" else "Scheduled / Open",
                occurred_at=ensure_utc(task.completed_at or task.due_at),
                actor_id=task.assignee_id,
                actor_name=assignee.name if assignee else None,
                company_id=task.company_id,
                contact_id=task.contact_id,
                deal_id=task.deal_id,
            )
        )
    return events


@router.get("/api/companies/{company_id}/timeline", response_model=TimelineResponseRead)
def get_company_timeline(
    company_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> TimelineResponseRead:
    company = get_active_company_or_404(db, company_id)
    events: list[TimelineEventRead] = []

    activities = list(
        db.scalars(select(Activity).where(Activity.company_id == company_id))
    )
    events.extend(activity_to_event(item, user) for item in activities)

    deals = list(
        db.scalars(
            select(Deal).where(Deal.company_id == company_id, Deal.archived_at.is_(None))
        )
    )
    events.extend(deal_events(db, deals))

    tasks = list(db.scalars(select(Task).where(Task.company_id == company_id)))
    users_by_id = {u.id: u for u in db.scalars(select(User))}
    events.extend(task_events(tasks, users_by_id))

    notes = list(
        db.scalars(select(CompanyNote).where(CompanyNote.company_id == company_id))
    )
    for note in notes:
        events.append(
            TimelineEventRead(
                id=f"company_note:{note.id}",
                source_id=note.id,
                kind="company_note",
                title=f"Context note by {note.author.name}",
                summary=note.body[:140] + ("…" if len(note.body) > 140 else ""),
                details=note.body,
                occurred_at=ensure_utc(note.created_at),
                actor_id=note.author_id,
                actor_name=note.author.name,
                company_id=company.id,
                company_name=company.name,
            )
        )

    affiliations = list(
        db.scalars(
            select(ContactCompanyHistory).where(
                ContactCompanyHistory.company_id == company_id
            )
        )
    )
    contacts_by_id = {
        c.id: c
        for c in db.scalars(select(Contact).where(Contact.archived_at.is_(None)))
    }
    for aff in affiliations:
        contact = contacts_by_id.get(aff.contact_id)
        if not contact:
            continue
        full_name = f"{contact.first_name} {contact.last_name}"
        events.append(
            TimelineEventRead(
                id=f"contact_move:{aff.id}",
                source_id=aff.id,
                kind="contact_move",
                title=f"{full_name} joined {company.name}",
                summary=contact.position or contact.role or "Contact affiliated with account",
                details=f"{full_name} associated with {company.name}.",
                occurred_at=ensure_utc(aff.started_at),
                company_id=company.id,
                company_name=company.name,
                contact_id=contact.id,
                contact_name=full_name,
            )
        )

    feedback_items = list(
        db.scalars(
            select(CustomerFeedback).where(CustomerFeedback.company_id == company_id)
        )
    )
    for fb in feedback_items:
        rating_text = f" ({fb.rating}/5)" if fb.rating is not None else ""
        events.append(
            TimelineEventRead(
                id=f"feedback:{fb.id}",
                source_id=fb.id,
                kind="feedback",
                title=f"Customer feedback · {fb.source}{rating_text}",
                summary=fb.text[:140] + ("…" if len(fb.text) > 140 else ""),
                details=fb.text,
                outcome=fb.source,
                occurred_at=ensure_utc(fb.received_at),
                actor_id=fb.logged_by,
                actor_name=fb.logger.name,
                company_id=company.id,
                company_name=company.name,
            )
        )

    ordered = sorted(events, key=lambda item: item.occurred_at)
    return TimelineResponseRead(summary=build_summary(ordered), events=ordered)


@router.get("/api/contacts/{contact_id}/timeline", response_model=TimelineResponseRead)
def get_contact_timeline(
    contact_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> TimelineResponseRead:
    contact = get_active_contact_or_404(db, contact_id)
    events: list[TimelineEventRead] = []

    activities = list(
        db.scalars(select(Activity).where(Activity.contact_id == contact_id))
    )
    events.extend(activity_to_event(item, user) for item in activities)

    deals = list(
        db.scalars(
            select(Deal).where(
                Deal.primary_contact_id == contact_id, Deal.archived_at.is_(None)
            )
        )
    )
    events.extend(deal_events(db, deals))

    tasks = list(db.scalars(select(Task).where(Task.contact_id == contact_id)))
    users_by_id = {u.id: u for u in db.scalars(select(User))}
    events.extend(task_events(tasks, users_by_id))

    notes = list(
        db.scalars(select(ContactNote).where(ContactNote.contact_id == contact_id))
    )
    for note in notes:
        events.append(
            TimelineEventRead(
                id=f"contact_note:{note.id}",
                source_id=note.id,
                kind="contact_note",
                title=f"Contact note by {note.author.name}",
                summary=note.body[:140] + ("…" if len(note.body) > 140 else ""),
                details=note.body,
                occurred_at=ensure_utc(note.created_at),
                actor_id=note.author_id,
                actor_name=note.author.name,
                company_id=contact.company_id,
                contact_id=contact.id,
                contact_name=f"{contact.first_name} {contact.last_name}",
            )
        )

    affiliations = list(
        db.scalars(
            select(ContactCompanyHistory).where(
                ContactCompanyHistory.contact_id == contact_id
            )
        )
    )
    for aff in affiliations:
        events.append(
            TimelineEventRead(
                id=f"contact_move:{aff.id}",
                source_id=aff.id,
                kind="contact_move",
                title=f"Joined {aff.company.name}",
                summary="Company affiliation recorded",
                details=f"Affiliation with {aff.company.name} started.",
                occurred_at=ensure_utc(aff.started_at),
                company_id=aff.company_id,
                company_name=aff.company.name,
                contact_id=contact.id,
                contact_name=f"{contact.first_name} {contact.last_name}",
            )
        )

    ordered = sorted(events, key=lambda item: item.occurred_at)
    return TimelineResponseRead(summary=build_summary(ordered), events=ordered)


@router.get("/api/deals/{deal_id}/timeline", response_model=TimelineResponseRead)
def get_deal_timeline(
    deal_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> TimelineResponseRead:
    deal = get_active_deal_or_404(db, deal_id)
    events: list[TimelineEventRead] = []

    activities = list(db.scalars(select(Activity).where(Activity.deal_id == deal_id)))
    events.extend(activity_to_event(item, user) for item in activities)
    events.extend(deal_events(db, [deal]))

    tasks = list(db.scalars(select(Task).where(Task.deal_id == deal_id)))
    users_by_id = {u.id: u for u in db.scalars(select(User))}
    events.extend(task_events(tasks, users_by_id))

    ordered = sorted(events, key=lambda item: item.occurred_at)
    return TimelineResponseRead(summary=build_summary(ordered), events=ordered)


@router.get(
    "/api/companies/{company_id}/feedback",
    response_model=list[CustomerFeedbackRead],
)
def list_company_feedback(
    company_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[CustomerFeedback]:
    get_active_company_or_404(db, company_id)
    return list(
        db.scalars(
            select(CustomerFeedback)
            .where(CustomerFeedback.company_id == company_id)
            .order_by(CustomerFeedback.received_at.desc(), CustomerFeedback.created_at.desc())
        )
    )


@router.post(
    "/api/companies/{company_id}/feedback",
    response_model=CustomerFeedbackRead,
    status_code=status.HTTP_201_CREATED,
)
def create_company_feedback(
    company_id: UUID,
    payload: CustomerFeedbackCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> CustomerFeedback:
    get_active_company_or_404(db, company_id)
    if payload.contact_id is not None:
        contact = db.scalar(
            select(Contact).where(
                Contact.id == payload.contact_id,
                Contact.company_id == company_id,
                Contact.archived_at.is_(None),
            )
        )
        if contact is None:
            raise HTTPException(status_code=422, detail="Contact must be active at this company")
    feedback = CustomerFeedback(
        company_id=company_id,
        contact_id=payload.contact_id,
        logged_by=user.id,
        rating=payload.rating,
        text=payload.text,
        source=payload.source,
        received_at=payload.received_at or datetime.now(UTC),
    )
    db.add(feedback)
    db.commit()
    db.refresh(feedback)
    return feedback


@router.delete(
    "/api/companies/{company_id}/feedback/{feedback_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_company_feedback(
    company_id: UUID,
    feedback_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    get_active_company_or_404(db, company_id)
    feedback = db.scalar(
        select(CustomerFeedback).where(
            CustomerFeedback.id == feedback_id,
            CustomerFeedback.company_id == company_id,
        )
    )
    if feedback is None:
        raise HTTPException(status_code=404, detail="Feedback not found")
    if not (user.role == "lead" or feedback.logged_by == user.id):
        raise HTTPException(status_code=403, detail="You cannot delete this feedback")
    db.delete(feedback)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/api/contacts/{contact_id}/response-patterns",
    response_model=ResponsePatternRead,
)
def get_contact_response_patterns(
    contact_id: UUID,
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> ResponsePatternRead:
    get_active_contact_or_404(db, contact_id)
    activities = list(
        db.scalars(
            select(Activity)
            .where(Activity.contact_id == contact_id)
            .order_by(Activity.occurred_at.asc())
        )
    )
    emails = [a for a in activities if a.activity_type == "email"]
    emails_sent = sum(1 for a in emails if a.direction != "inbound")
    emails_received = sum(1 for a in emails if a.direction == "inbound")
    calls_count = sum(1 for a in activities if a.activity_type == "call")
    meetings_count = sum(1 for a in activities if a.activity_type == "meeting")

    now = datetime.now(UTC)
    past = [a for a in activities if ensure_utc(a.occurred_at) <= now]
    last_interaction_at = ensure_utc(past[-1].occurred_at) if past else None
    past_emails = [a for a in emails if ensure_utc(a.occurred_at) <= now]
    last_email = past_emails[-1] if past_emails else None
    last_email_at = ensure_utc(last_email.occurred_at) if last_email else None
    days_since_last_email = (
        max(0, (now - last_email_at).days) if last_email_at is not None else None
    )

    turnarounds: list[float] = []
    last_outbound_at: datetime | None = None
    for item in past_emails:
        ts = ensure_utc(item.occurred_at)
        if item.direction == "inbound" and last_outbound_at is not None:
            turnarounds.append((ts - last_outbound_at).total_seconds() / 3600.0)
            last_outbound_at = None
        elif item.direction != "inbound":
            last_outbound_at = ts

    avg_response_hours = (
        round(sum(turnarounds) / len(turnarounds), 1) if turnarounds else None
    )
    channel_counts = Counter(
        a.activity_type for a in activities if a.activity_type in {"meeting", "call", "email"}
    )
    preferred_channel = channel_counts.most_common(1)[0][0] if channel_counts else None

    if last_email is None:
        status_label = "No email history"
    elif days_since_last_email is not None and days_since_last_email > 10:
        status_label = f"Follow-up due ({days_since_last_email}d since last email)"
    elif last_email.direction != "inbound":
        status_label = "Awaiting reply"
    else:
        status_label = "Responsive"

    return ResponsePatternRead(
        contact_id=contact_id,
        total_interactions=len(activities),
        emails_sent=emails_sent,
        emails_received=emails_received,
        calls_count=calls_count,
        meetings_count=meetings_count,
        last_interaction_at=last_interaction_at,
        last_email_at=last_email_at,
        days_since_last_email=days_since_last_email,
        avg_response_hours=avg_response_hours,
        preferred_channel=preferred_channel,
        status_label=status_label,
    )
