from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Contact, QuoteSetting, User
from app.quote_activity_schemas import (
    QuoteActivityItem,
    QuoteActivityNote,
    QuoteActivityPage,
    QuoteRecipientInput,
)
from app.quote_email_schemas import QuoteRecipient, valid_quote_email
from app.routers.quote_drafts import find_quote, issued_version
from app.security import current_user
from app.services.quote_activity import (
    RECIPIENTS_FEATURE,
    quote_activity,
    recipients_record,
    record_activity,
    saved_recipients,
)

router = APIRouter(prefix="/api/quote-drafts", tags=["quote-activity"])
Db = Annotated[Session, Depends(get_db)]
Current = Annotated[User, Depends(current_user)]


@router.get("/{draft_id}/activity")
def list_quote_activity(
    draft_id: UUID,
    db: Db,
    user: Current,
    response: Response,
    offset: Annotated[int, Query(ge=0, le=5000)] = 0,
) -> QuoteActivityPage:
    quote = find_quote(draft_id, db, user)
    version = issued_version(db, quote) if quote.status != "draft" else None
    response.headers["Cache-Control"] = "no-store"
    result = quote_activity(db, quote, version.created_at if version else None, offset)
    if offset >= 5000:
        result.has_more = False
    return result


@router.post("/{draft_id}/activity/notes", status_code=201)
def add_activity_note(
    draft_id: UUID, payload: QuoteActivityNote, db: Db, user: Current
) -> QuoteActivityItem:
    quote = find_quote(draft_id, db, user)
    item = record_activity(db, quote, user, "staff_note", payload.note)
    db.commit()
    return QuoteActivityItem(
        id=str(item.id),
        kind=item.kind,
        occurred_at=item.created_at,
        actor_name=user.name,
        detail=item.detail,
    )


@router.get("/{draft_id}/recipients")
def list_quote_recipients(
    draft_id: UUID, db: Db, user: Current, response: Response
) -> list[QuoteRecipient]:
    quote = find_quote(draft_id, db, user)
    response.headers["Cache-Control"] = "no-store"
    return saved_recipients(recipients_record(db, quote.id))


@router.post("/{draft_id}/recipients", status_code=201)
def add_quote_recipient(
    draft_id: UUID, payload: QuoteRecipientInput, db: Db, user: Current
) -> QuoteRecipient:
    quote = find_quote(draft_id, db, user, lock=True)
    name, email = payload.name, payload.email
    if payload.contact_id:
        contact = db.get(Contact, payload.contact_id)
        if (
            not contact
            or contact.archived_at
            or contact.company_id != quote.company_id
            or not contact.email
        ):
            raise HTTPException(422, "Choose an active contact with an email for this company.")
        try:
            email = valid_quote_email(contact.email.strip())
        except ValueError as exc:
            raise HTTPException(422, "This contact does not have a valid email address.") from exc
        name = f"{contact.first_name} {contact.last_name}"
    if email is None:
        raise HTTPException(422, "Enter an email address.")
    record = recipients_record(db, quote.id)
    existing = saved_recipients(record)
    if len(existing) >= 50:
        raise HTTPException(409, "A quote can have up to 50 saved recipients.")
    if any(item.email.casefold() == email.casefold() for item in existing):
        raise HTTPException(409, "This email is already saved for the quote.")
    recipient = QuoteRecipient(id=uuid4(), name=name, email=email, contact_id=payload.contact_id)
    if record is None:
        record = QuoteSetting(feature=RECIPIENTS_FEATURE, key=str(quote.id), data={})
        db.add(record)
    record.data = {"items": [item.model_dump(mode="json") for item in [*existing, recipient]]}
    record_activity(db, quote, user, "recipient_added", recipient.email)
    db.commit()
    return recipient


@router.delete("/{draft_id}/recipients/{recipient_id}", status_code=204)
def remove_quote_recipient(draft_id: UUID, recipient_id: UUID, db: Db, user: Current) -> Response:
    quote = find_quote(draft_id, db, user, lock=True)
    record = recipients_record(db, quote.id)
    existing = saved_recipients(record)
    recipient = next((item for item in existing if item.id == recipient_id), None)
    if record is None or recipient is None:
        raise HTTPException(404, "Saved recipient not found.")
    record.data = {
        "items": [item.model_dump(mode="json") for item in existing if item.id != recipient_id]
    }
    record_activity(db, quote, user, "recipient_removed", recipient.email)
    db.commit()
    return Response(status_code=204)
