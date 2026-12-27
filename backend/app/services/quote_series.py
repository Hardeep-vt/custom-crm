from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models.quote_draft import QuoteDraft, QuoteSeriesCounter
from app.models.quote_setting import QuoteSetting
from app.quote_series_schemas import (
    MAX_SEQUENCE_NUMBER,
    QuoteSeriesConfiguration,
    QuoteSeriesSettings,
)

FEATURE = "document_series"
KEY = "default"


def series_query():
    return select(QuoteSetting).where(QuoteSetting.feature == FEATURE, QuoteSetting.key == KEY)


def lock_series(db: Session) -> QuoteSetting:
    # Insert first so the same lock protects allocation and settings updates from first use.
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    db.execute(
        insert(QuoteSetting)
        .values(feature=FEATURE, key=KEY, data=QuoteSeriesSettings().model_dump(mode="json"))
        .on_conflict_do_nothing(index_elements=[QuoteSetting.feature, QuoteSetting.key])
    )
    return db.scalars(series_query().with_for_update()).one()


def series_settings(db: Session) -> QuoteSeriesSettings:
    record = db.scalar(series_query())
    return QuoteSeriesSettings.model_validate(record.data) if record else QuoteSeriesSettings()


def counter_period(settings: QuoteSeriesSettings) -> str:
    return str(datetime.now(UTC).year) if settings.year_based else ""


def next_available(
    db: Session, settings: QuoteSeriesSettings, period: str, counter: QuoteSeriesCounter | None
) -> tuple[int, str] | None:
    sequence = max(settings.starting_number, counter.next_number if counter else 1)
    while sequence <= MAX_SEQUENCE_NUMBER:
        number = settings.render_number(period, sequence)
        # A different format or prefix may previously have generated the same string.
        if db.scalar(select(QuoteDraft.id).where(QuoteDraft.number == number)) is None:
            return sequence, number
        sequence += settings.increment
    return None


def preview_series(db: Session, settings: QuoteSeriesSettings) -> QuoteSeriesConfiguration:
    period = counter_period(settings)
    counter = db.get(QuoteSeriesCounter, (settings.prefix, period))
    available = next_available(db, settings, period, counter)
    return QuoteSeriesConfiguration(
        settings=settings, next_quote_number=available[1] if available else None
    )


def allocate_quote_number(db: Session) -> str:
    record = lock_series(db)
    settings = QuoteSeriesSettings.model_validate(record.data)
    period = counter_period(settings)
    counter = db.get(QuoteSeriesCounter, (settings.prefix, period))
    available = next_available(db, settings, period, counter)
    if available is None:
        raise HTTPException(409, "The quote number sequence is exhausted.")
    sequence, number = available
    if counter is None:
        counter = QuoteSeriesCounter(prefix=settings.prefix, period=period)
        db.add(counter)
    counter.next_number = sequence + settings.increment
    return number
