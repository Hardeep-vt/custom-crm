from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select

from app.models import QuoteSetting
from app.quote_email_schemas import QuoteEmailReceipt

FEATURE = "quote_email_delivery"
SEND_WINDOW = timedelta(minutes=2)


def deliveries(quote_id: UUID):
    return select(QuoteSetting).where(
        QuoteSetting.feature == FEATURE, QuoteSetting.data["quote_id"].as_string() == str(quote_id)
    )


def receipt(record: QuoteSetting) -> QuoteEmailReceipt:
    status = record.data["status"]
    if status == "sending" and record.created_at <= datetime.now(UTC) - SEND_WINDOW:
        status = "uncertain"
    return QuoteEmailReceipt(
        request_id=UUID(record.key),
        recipient=record.data["recipient"],
        status=status,
        attempted_at=record.created_at,
    )
