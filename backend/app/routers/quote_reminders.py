from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_reminder_schemas import (
    QuoteReminderSettings,
    ReminderHistoryEntry,
    ReminderSettingsRead,
)
from app.security import require_lead
from app.services.quote_reminders import (
    HISTORY_FEATURE,
    email_configured,
    load_reminder_settings,
    run_quote_reminders,
    save_reminder_settings,
)

router = APIRouter(
    prefix="/api/quote-reminders",
    tags=["quote-reminders"],
    dependencies=[Depends(require_lead)],
)
Db = Annotated[Session, Depends(get_db)]


@router.get("")
def read_reminders(db: Db) -> ReminderSettingsRead:
    return ReminderSettingsRead(
        settings=load_reminder_settings(db),
        email_provider_configured=email_configured(get_settings()),
    )


@router.put("")
def save_reminders(policy: QuoteReminderSettings, db: Db) -> ReminderSettingsRead:
    save_reminder_settings(db, policy)
    return ReminderSettingsRead(
        settings=policy, email_provider_configured=email_configured(get_settings())
    )


@router.get("/history")
def reminder_history(
    db: Db,
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> list[ReminderHistoryEntry]:
    entries = db.scalars(
        select(QuoteSetting)
        .where(QuoteSetting.feature == HISTORY_FEATURE)
        .order_by(QuoteSetting.created_at.desc(), QuoteSetting.id)
        .offset(offset)
        .limit(limit)
    )
    return [
        ReminderHistoryEntry(
            id=entry.id,
            created_at=entry.created_at,
            **{
                name: entry.data[name]
                for name in ReminderHistoryEntry.model_fields
                if name not in {"id", "created_at"}
            },
        )
        for entry in entries
    ]


@router.post("/run")
def run_reminders_now(db: Db) -> dict[str, int]:
    created, sent = run_quote_reminders(db, datetime.now(UTC))
    return {"quote_reminder_created": created, "quote_reminder_email_sent": sent}
