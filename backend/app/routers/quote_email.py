import re
from datetime import UTC, datetime
from hashlib import sha256
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import Company, Contact, QuoteDraft, QuoteSetting, User
from app.quote_email_schemas import QuoteEmailOptions, QuoteEmailReceipt, SendQuoteEmail
from app.routers.quote_drafts import find_quote, issued_version
from app.security import current_user
from app.services.quote_activity import recipients_record, saved_recipients
from app.services.quote_documents import render_quotation_pdf
from app.services.quote_email import FEATURE, SEND_WINDOW, deliveries, receipt
from app.services.quote_reminders import email_configured, send_email

router = APIRouter(prefix="/api/quote-drafts", tags=["quote-email"])
Db = Annotated[Session, Depends(get_db)]
Current = Annotated[User, Depends(current_user)]


def can_send_quote(quote: QuoteDraft) -> bool:
    return (
        quote.status in {"issued", "sent", "responded"}
        and quote.expiry_date >= datetime.now(UTC).date()
    )


@router.get("/{draft_id}/email")
def quote_email_options(
    draft_id: UUID, db: Db, user: Current, response: Response
) -> QuoteEmailOptions:
    quote = find_quote(draft_id, db, user)
    contact = db.get(Contact, quote.contact_id) if quote.contact_id else None
    default_recipient = (
        contact.email
        if contact and contact.archived_at is None and contact.company_id == quote.company_id
        else None
    )
    recent = db.scalar(
        deliveries(quote.id)
        .order_by(QuoteSetting.created_at.desc(), QuoteSetting.id.desc())
        .limit(1)
    )
    response.headers["Cache-Control"] = "no-store"
    return QuoteEmailOptions(
        configured=email_configured(get_settings()),
        can_send=can_send_quote(quote),
        recipient=default_recipient or "",
        subject=f"Quotation {quote.number or ''}".strip(),
        message=f"Please find quotation {quote.number or 'for your review'} attached.",
        latest=receipt(recent) if recent else None,
        recipients=saved_recipients(recipients_record(db, quote.id)),
    )


@router.post("/{draft_id}/email")
def email_quotation(
    draft_id: UUID, payload: SendQuoteEmail, db: Db, user: Current, response: Response
) -> QuoteEmailReceipt:
    quote = find_quote(draft_id, db, user, lock=True)
    response.headers["Cache-Control"] = "no-store"
    fingerprint = sha256(payload.model_dump_json(exclude={"request_id"}).encode()).hexdigest()
    delivery = db.scalar(
        select(QuoteSetting).where(
            QuoteSetting.feature == FEATURE, QuoteSetting.key == str(payload.request_id)
        )
    )
    if delivery:
        if (
            delivery.data["quote_id"] != str(quote.id)
            or delivery.data["fingerprint"] != fingerprint
        ):
            raise HTTPException(409, "This delivery request was already used.")
        return receipt(delivery)

    if not can_send_quote(quote):
        raise HTTPException(409, "Issue the quote and email it before its expiry date.")
    settings = get_settings()
    if not email_configured(settings):
        raise HTTPException(503, "Quotation email delivery is not configured.")
    recent = db.scalar(
        deliveries(quote.id)
        .where(
            QuoteSetting.data["status"].as_string() == "sending",
            QuoteSetting.created_at > datetime.now(UTC) - SEND_WINDOW,
        )
        .limit(1)
    )
    if recent:
        raise HTTPException(409, "An email is already being sent for this quote.")

    snapshot = issued_version(db, quote).snapshot
    pdf = render_quotation_pdf(db, snapshot, db.get(Company, quote.company_id))
    filename = "quotation-" + re.sub(r"[^A-Za-z0-9._-]", "-", snapshot["number"]) + ".pdf"
    delivery = QuoteSetting(
        feature=FEATURE,
        key=str(payload.request_id),
        data={
            "quote_id": str(quote.id),
            "sender_id": str(user.id),
            "recipient": payload.recipient,
            "subject": payload.subject,
            "fingerprint": fingerprint,
            "status": "sending",
        },
    )
    db.add(delivery)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "This delivery request was already used.") from exc

    status = send_email(
        settings, payload.recipient, payload.subject, payload.message, pdf=pdf, filename=filename
    )
    db.expire_all()
    quote = find_quote(draft_id, db, user, lock=True)
    delivery.data = {**delivery.data, "status": status}
    if status == "sent" and quote.status == "issued":
        quote.status = "sent"
        quote.details = {**quote.details, "sent_at": datetime.now(UTC).isoformat()}
    db.commit()
    return receipt(delivery)
