import secrets
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import Notification, User
from app.schemas import NotificationListRead, NotificationRead, ReminderJobRunRead
from app.security import bearer_scheme, current_user
from app.services.notifications import run_scheduled_reminders

router = APIRouter(tags=["notifications"])


@router.get("/api/notifications", response_model=NotificationListRead)
def list_notifications(
    unread_only: bool = False,
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> NotificationListRead:
    unread_count = (
        db.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == user.id, Notification.is_read.is_(False))
        )
        or 0
    )
    query = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        query = query.where(Notification.is_read.is_(False))
    items = list(
        db.scalars(
            query.order_by(Notification.is_read.asc(), Notification.created_at.desc()).limit(limit)
        )
    )
    return NotificationListRead(items=items, unread_count=unread_count)


@router.patch(
    "/api/notifications/{notification_id}/read",
    response_model=NotificationRead,
)
def mark_notification_read(
    notification_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Notification:
    notification = db.get(Notification, notification_id)
    if notification is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    if notification.user_id != user.id:
        raise HTTPException(status_code=403, detail="You cannot modify this notification")
    if not notification.is_read:
        notification.is_read = True
        notification.read_at = datetime.now(UTC)
        db.commit()
        db.refresh(notification)
    return notification


@router.post("/api/notifications/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, int]:
    now = datetime.now(UTC)
    unread = list(
        db.scalars(
            select(Notification).where(
                Notification.user_id == user.id,
                Notification.is_read.is_(False),
            )
        )
    )
    for item in unread:
        item.is_read = True
        item.read_at = now
    db.commit()
    return {"marked_read": len(unread)}


@router.post("/api/jobs/run-reminders", response_model=ReminderJobRunRead)
def trigger_reminder_jobs(
    x_cron_secret: str | None = Header(default=None, alias="X-Cron-Secret"),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> ReminderJobRunRead:
    """Run scheduled reminder checks; authorized by cron secret or a signed-in lead."""
    settings = get_settings()
    if (
        settings.cron_secret
        and x_cron_secret
        and secrets.compare_digest(x_cron_secret, settings.cron_secret)
    ):
        result = run_scheduled_reminders(db)
        return ReminderJobRunRead(**result)

    if credentials is not None:
        user = current_user(credentials=credentials, db=db)
        if user.role != "lead":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Lead role or valid cron secret required",
            )
        result = run_scheduled_reminders(db)
        return ReminderJobRunRead(**result)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Cron secret or lead authentication required",
    )
