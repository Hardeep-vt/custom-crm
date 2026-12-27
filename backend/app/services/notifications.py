from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Activity, Contact, Deal, Notification, PipelineStage, Task, User
from app.services.quote_reminders import run_quote_reminders


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def create_notification_if_new(
    db: Session,
    *,
    user_id: UUID,
    kind: str,
    title: str,
    body: str | None = None,
    link_url: str | None = None,
    dedupe_key: str | None = None,
    company_id: UUID | None = None,
    contact_id: UUID | None = None,
    deal_id: UUID | None = None,
    task_id: UUID | None = None,
) -> Notification | None:
    """Create a notification unless the same (user_id, dedupe_key) already exists."""
    if dedupe_key is not None:
        existing = db.scalar(
            select(Notification.id).where(
                Notification.user_id == user_id,
                Notification.dedupe_key == dedupe_key,
            )
        )
        if existing is not None:
            return None

    notification = Notification(
        user_id=user_id,
        kind=kind,
        title=title,
        body=body,
        link_url=link_url,
        dedupe_key=dedupe_key,
        company_id=company_id,
        contact_id=contact_id,
        deal_id=deal_id,
        task_id=task_id,
    )
    db.add(notification)
    return notification


def notify_presentation_team(
    db: Session,
    *,
    deal: Deal,
    stage: PipelineStage,
    actor: User,
) -> int:
    """Alert all active presentation-team users when a deal enters a Presentation stage."""
    if "presentation" not in stage.name.lower():
        return 0
    recipients = list(
        db.scalars(
            select(User).where(
                User.team == "presentation",
                User.is_active.is_(True),
            )
        )
    )
    created = 0
    for recipient in recipients:
        item = create_notification_if_new(
            db,
            user_id=recipient.id,
            kind="presentation_alert",
            title=f"Presentation stage: {deal.name}",
            body=f"{actor.name} moved {deal.name} ({deal.company.name}) to {stage.name}.",
            link_url=f"/deals/{deal.id}",
            dedupe_key=f"presentation:{deal.id}:{stage.id}:{recipient.id}",
            company_id=deal.company_id,
            deal_id=deal.id,
        )
        if item is not None:
            created += 1
    return created


def run_scheduled_reminders(db: Session, *, now: datetime | None = None) -> dict[str, int]:
    """Generate task deadline/overdue notifications and 10-day email follow-up reminders."""
    current = ensure_utc(now) if now is not None else datetime.now(UTC)
    task_deadline_count = 0
    task_overdue_count = 0
    email_followup_count = 0

    open_tasks = list(
        db.scalars(
            select(Task)
            .join(User, Task.assignee_id == User.id)
            .where(Task.status == "open", User.is_active.is_(True))
        )
    )
    window_end = current + timedelta(hours=24)
    for task in open_tasks:
        due = ensure_utc(task.due_at)
        if due <= current:
            created = create_notification_if_new(
                db,
                user_id=task.assignee_id,
                kind="task_overdue",
                title=f"Task overdue: {task.title}",
                body=f"This task was due on {due.strftime('%b %d, %Y %H:%M UTC')}.",
                link_url="/tasks",
                dedupe_key=f"task_overdue:{task.id}:{due.isoformat()}",
                company_id=task.company_id,
                contact_id=task.contact_id,
                deal_id=task.deal_id,
                task_id=task.id,
            )
            if created is not None:
                task_overdue_count += 1
        elif due <= window_end:
            created = create_notification_if_new(
                db,
                user_id=task.assignee_id,
                kind="task_deadline",
                title=f"Due within 24h: {task.title}",
                body=f"Upcoming deadline on {due.strftime('%b %d, %Y %H:%M UTC')}.",
                link_url="/tasks",
                dedupe_key=f"task_due_24h:{task.id}:{due.isoformat()}",
                company_id=task.company_id,
                contact_id=task.contact_id,
                deal_id=task.deal_id,
                task_id=task.id,
            )
            if created is not None:
                task_deadline_count += 1

    # 10-day email follow-up rule per active contact (A5)
    ten_days_ago = current - timedelta(days=10)
    contacts = list(
        db.scalars(
            select(Contact)
            .join(User, Contact.owner_id == User.id)
            .where(Contact.archived_at.is_(None), User.is_active.is_(True))
        )
    )
    for contact in contacts:
        if (
            contact.followup_snoozed_until is not None
            and ensure_utc(contact.followup_snoozed_until) > current
        ):
            continue

        latest_email = db.scalar(
            select(Activity)
            .where(
                Activity.contact_id == contact.id,
                Activity.activity_type == "email",
                Activity.occurred_at <= current,
            )
            .order_by(Activity.occurred_at.desc(), Activity.created_at.desc())
            .limit(1)
        )
        if latest_email is None or ensure_utc(latest_email.occurred_at) >= ten_days_ago:
            continue

        contact_deals = list(
            db.scalars(
                select(Deal).where(
                    Deal.primary_contact_id == contact.id,
                    Deal.archived_at.is_(None),
                )
            )
        )
        if contact_deals and all(d.stage.is_won or d.stage.is_lost for d in contact_deals):
            continue

        days_old = (current - ensure_utc(latest_email.occurred_at)).days
        full_name = f"{contact.first_name} {contact.last_name}"
        created = create_notification_if_new(
            db,
            user_id=contact.owner_id,
            kind="email_followup_10d",
            title=f"10-day follow-up needed: {full_name}",
            body=(
                f"Latest logged email ('{latest_email.title}') was {days_old} days ago. "
                "Follow up or snooze this reminder."
            ),
            link_url=f"/contacts/{contact.id}",
            dedupe_key=f"email_10d:{contact.id}:{latest_email.id}",
            company_id=contact.company_id,
            contact_id=contact.id,
        )
        if created is not None:
            email_followup_count += 1

    db.commit()
    quote_created, quote_email_sent = run_quote_reminders(db, current)
    return {
        "task_deadline_created": task_deadline_count,
        "task_overdue_created": task_overdue_count,
        "email_followup_created": email_followup_count,
        "quote_reminder_created": quote_created,
        "quote_reminder_email_sent": quote_email_sent,
        "total_created": task_deadline_count
        + task_overdue_count
        + email_followup_count
        + quote_created,
    }
