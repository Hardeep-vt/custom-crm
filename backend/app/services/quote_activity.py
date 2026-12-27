from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import QuoteApproval, QuoteDraft, QuoteSetting, User
from app.models.quote_draft import QuoteEvent
from app.quote_activity_schemas import QuoteActivityItem, QuoteActivityPage
from app.quote_email_schemas import QuoteRecipient
from app.services.quote_email import deliveries, receipt

RECIPIENTS_FEATURE = "quote_recipients"
PAGE_SIZE = 25


def recipients_record(db: Session, quote_id: UUID) -> QuoteSetting | None:
    return db.scalar(
        select(QuoteSetting).where(
            QuoteSetting.feature == RECIPIENTS_FEATURE, QuoteSetting.key == str(quote_id)
        )
    )


def saved_recipients(record: QuoteSetting | None) -> list[QuoteRecipient]:
    return (
        [QuoteRecipient.model_validate(value) for value in record.data["items"]] if record else []
    )


def record_activity(
    db: Session, quote: QuoteDraft, actor: User, kind: str, detail: str
) -> QuoteEvent:
    item = QuoteEvent(quote_id=quote.id, actor_id=actor.id, kind=kind, detail=detail)
    db.add(item)
    return item


def quote_activity(
    db: Session, quote: QuoteDraft, issued_at: datetime | None, offset: int
) -> QuoteActivityPage:
    size = offset + PAGE_SIZE + 1
    owner = db.get(User, quote.owner_id)
    items = [
        QuoteActivityItem(
            id="created",
            kind="created",
            occurred_at=quote.created_at,
            actor_name=owner.name if owner else None,
        )
    ]
    if issued_at:
        items.append(QuoteActivityItem(id="issued", kind="issued", occurred_at=issued_at))
    if value := quote.details.get("sent_at"):
        items.append(QuoteActivityItem(id="sent", kind="sent", occurred_at=value))
    if value := quote.details.get("responded_at"):
        items.append(QuoteActivityItem(id="responded", kind="responded", occurred_at=value))

    events = db.execute(
        select(QuoteEvent, User.name)
        .outerjoin(User, QuoteEvent.actor_id == User.id)
        .where(QuoteEvent.quote_id == quote.id)
        .order_by(QuoteEvent.created_at.desc(), QuoteEvent.id.desc())
        .limit(size)
    )
    for event, actor in events:
        items.append(
            QuoteActivityItem(
                id=str(event.id),
                kind=event.kind,
                occurred_at=event.created_at,
                actor_name=actor
                if event.actor_id
                else "Customer"
                if event.portal_link_id
                else None,
                detail=event.detail or None,
            )
        )

    approvals = select(QuoteApproval).where(QuoteApproval.quote_id == quote.id)
    for item in db.scalars(
        approvals.order_by(QuoteApproval.created_at.desc(), QuoteApproval.id.desc()).limit(size)
    ):
        items.append(
            QuoteActivityItem(
                id=f"request-{item.id}",
                kind="approval_requested",
                occurred_at=item.created_at,
                actor_name=item.requester.name,
                detail=item.request_note or None,
            )
        )
    reviews = approvals.where(QuoteApproval.reviewed_at.is_not(None)).order_by(
        QuoteApproval.reviewed_at.desc(), QuoteApproval.id.desc()
    )
    for item in db.scalars(reviews.limit(size)):
        items.append(
            QuoteActivityItem(
                id=f"review-{item.id}",
                kind=f"approval_{item.status}",
                occurred_at=item.reviewed_at,
                actor_name=item.reviewer.name if item.reviewer else None,
                detail=item.review_note or None,
            )
        )

    email_rows = db.scalars(
        deliveries(quote.id)
        .order_by(QuoteSetting.created_at.desc(), QuoteSetting.key.desc())
        .limit(size)
    ).all()
    sender_ids = {UUID(record.data["sender_id"]) for record in email_rows}
    senders = (
        {
            user_id: name
            for user_id, name in db.execute(
                select(User.id, User.name).where(User.id.in_(sender_ids))
            )
        }
        if sender_ids
        else {}
    )
    for record in email_rows:
        delivery = receipt(record)
        items.append(
            QuoteActivityItem(
                id=f"email-{delivery.request_id}",
                kind=f"email_{delivery.status}",
                occurred_at=delivery.attempted_at,
                actor_name=senders.get(UUID(record.data["sender_id"])),
                detail=delivery.recipient,
            )
        )

    items.sort(key=lambda item: (item.occurred_at, item.id), reverse=True)
    return QuoteActivityPage(items=items[offset : offset + PAGE_SIZE], has_more=len(items) >= size)
