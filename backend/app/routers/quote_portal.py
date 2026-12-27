import re
from dataclasses import dataclass
from datetime import UTC, date, datetime
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Company, User
from app.models.quote_draft import QuoteDraft, QuoteEvent, QuotePortalLink, QuoteVersion
from app.quote_note_schemas import CustomerQuoteNote
from app.quote_portal_schemas import (
    CustomerCharge,
    CustomerDecision,
    CustomerPricing,
    CustomerQuote,
    NewPortalLink,
    PortalCommentInput,
    PortalDecision,
    PortalDecisionInput,
    PortalEventKind,
    PortalLinkInput,
    PortalLinkRead,
    PortalManagement,
    PortalQuoteIndex,
)
from app.routers.quote_drafts import find_quote, issued_version, lock_quote
from app.security import current_user
from app.services.quote_documents import quotation_document, render_quotation_pdf

Db = Annotated[Session, Depends(get_db)]
Staff = Annotated[User, Depends(current_user)]
Bearer = Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))]
SHAREABLE = ("issued", "sent", "responded")
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
PRIVATE_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
}


def prevent_caching(response: Response) -> None:
    response.headers.update(PRIVATE_HEADERS)


router = APIRouter(
    prefix="/api/quote-portal",
    tags=["quote-portal-management"],
    dependencies=[Depends(prevent_caching)],
)
public = APIRouter(
    prefix="/api/customer-quotation",
    tags=["customer-quotation"],
    dependencies=[Depends(prevent_caching)],
)


def utc_today() -> date:
    return datetime.now(UTC).date()


def portal_decision(db: Session, version_id: UUID) -> PortalDecision | None:
    result = db.scalar(
        select(QuoteEvent.kind)
        .join(QuotePortalLink, QuoteEvent.portal_link_id == QuotePortalLink.id)
        .where(
            QuotePortalLink.version_id == version_id, QuoteEvent.kind.in_(("accepted", "rejected"))
        )
    )
    return cast(PortalDecision | None, result)


@router.get("/quotes")
def portal_quotes(db: Db, user: Staff, offset: Annotated[int, Query(ge=0)] = 0) -> PortalQuoteIndex:
    page_size = 30
    query = (
        select(QuoteDraft)
        .join(QuoteVersion, QuoteVersion.quote_id == QuoteDraft.id)
        .where(
            QuoteVersion.revision == 1,
            QuoteDraft.status.in_(SHAREABLE),
            QuoteDraft.number.is_not(None),
            QuoteDraft.details["kind"].as_string().is_not(None),
        )
    )
    if user.role != "lead":
        query = query.where(QuoteDraft.owner_id == user.id)
    quotes = list(
        db.scalars(
            query.order_by(QuoteDraft.created_at.desc(), QuoteDraft.id)
            .offset(offset)
            .limit(page_size + 1)
        )
    )
    return PortalQuoteIndex(quotes=quotes[:page_size], has_more=len(quotes) > page_size)


def portal_version(db: Session, quote_id: UUID, user: User, *, lock: bool = False) -> QuoteVersion:
    quote = find_quote(quote_id, db, user, lock=lock)
    if quote.status not in SHAREABLE:
        raise HTTPException(409, "Issue the quote before sharing it.")
    return issued_version(db, quote)


@router.get("/quotes/{quote_id}/links")
def manage_links(quote_id: UUID, db: Db, user: Staff) -> PortalManagement:
    version = portal_version(db, quote_id, user)
    links = list(
        db.scalars(
            select(QuotePortalLink)
            .where(QuotePortalLink.version_id == version.id)
            .order_by(QuotePortalLink.created_at.desc(), QuotePortalLink.id)
        )
    )
    events = list(
        db.scalars(
            select(QuoteEvent)
            .join(QuotePortalLink, QuoteEvent.portal_link_id == QuotePortalLink.id)
            .where(QuotePortalLink.version_id == version.id)
            .order_by(QuoteEvent.created_at.desc(), QuoteEvent.id)
            .limit(50)
        )
    )
    return PortalManagement(links=links, events=events, decision=portal_decision(db, version.id))


@router.post("/quotes/{quote_id}/links", status_code=201)
def create_link(quote_id: UUID, payload: PortalLinkInput, db: Db, user: Staff) -> NewPortalLink:
    version = portal_version(db, quote_id, user, lock=True)
    quote_expiry = date.fromisoformat(version.snapshot["expiry_date"])
    expires_on = payload.expires_on or quote_expiry
    today = utc_today()
    if quote_expiry < today:
        raise HTTPException(409, "This quotation has expired.")
    if not today <= expires_on <= quote_expiry:
        raise HTTPException(422, "Link expiry must be between today (UTC) and the quote expiry.")
    token = token_urlsafe(32)
    link = QuotePortalLink(
        version_id=version.id,
        token_digest=sha256(token.encode()).hexdigest(),
        expires_on=expires_on,
    )
    db.add(link)
    db.flush()
    result = NewPortalLink(token=token, **PortalLinkRead.model_validate(link).model_dump())
    db.commit()
    return result


@router.post("/quotes/{quote_id}/links/{link_id}/revoke")
def revoke_link(quote_id: UUID, link_id: UUID, db: Db, user: Staff) -> PortalLinkRead:
    version = portal_version(db, quote_id, user, lock=True)
    link = db.get(QuotePortalLink, link_id)
    if link is None or link.version_id != version.id:
        raise HTTPException(404, "Quotation link not found.")
    link.revoked = True
    result = PortalLinkRead.model_validate(link)
    db.commit()
    return result


@dataclass(frozen=True)
class PortalAccess:
    quote: QuoteDraft
    version: QuoteVersion
    link: QuotePortalLink


def unavailable_link() -> HTTPException:
    return HTTPException(404, "This quotation link is unavailable.", headers=PRIVATE_HEADERS)


def customer_access(db: Db, credentials: Bearer) -> PortalAccess:
    token = credentials.credentials if credentials else ""
    if not TOKEN_PATTERN.fullmatch(token):
        raise unavailable_link()
    found = db.execute(
        select(QuotePortalLink.id, QuoteVersion.quote_id)
        .join(QuoteVersion, QuotePortalLink.version_id == QuoteVersion.id)
        .where(
            QuotePortalLink.token_digest == sha256(token.encode()).hexdigest(),
            QuotePortalLink.revoked.is_(False),
            QuotePortalLink.expires_on >= utc_today(),
        )
    ).one_or_none()
    if found is None:
        raise unavailable_link()
    link_id, quote_id = found
    # Serialize customer events and revocations for the quote, including across different links.
    quote = lock_quote(db, QuoteDraft.id == quote_id, QuoteDraft.status.in_(SHAREABLE))
    link = db.get(QuotePortalLink, link_id)
    version = db.get(QuoteVersion, link.version_id) if link else None
    today = utc_today()
    if (
        not quote
        or not link
        or link.revoked
        or link.expires_on < today
        or not version
        or date.fromisoformat(version.snapshot["expiry_date"]) < today
    ):
        raise unavailable_link()
    return PortalAccess(quote=quote, version=version, link=link)


Access = Annotated[PortalAccess, Depends(customer_access)]


def record_event(
    db: Session, access: PortalAccess, kind: PortalEventKind, detail: str = ""
) -> None:
    db.add(
        QuoteEvent(
            quote_id=access.quote.id, portal_link_id=access.link.id, kind=kind, detail=detail
        )
    )


@public.post("/view")
def view_quote(db: Db, access: Access) -> CustomerQuote:
    company = db.get(Company, access.quote.company_id)
    settings, document = quotation_document(db, access.version.snapshot, company)
    pricing = document.pricing
    terms = document.terms
    if settings.show_terms and settings.terms:
        terms = [CustomerQuoteNote(title="Terms and conditions", content=settings.terms), *terms]
    result = CustomerQuote(
        number=document.number,
        title=document.title,
        customer_name=document.customer_name,
        quote_date=document.quote_date,
        expiry_date=access.version.snapshot["expiry_date"],
        pricing=CustomerPricing(
            currency=pricing.currency,
            line_items=pricing.line_items,
            charges=[
                CustomerCharge(name=charge.name, amount=charge.amount) for charge in pricing.charges
            ],
            subtotal=pricing.subtotal,
            tax_rate=pricing.tax_rate,
            tax_amount=pricing.tax_amount,
            total=pricing.total,
        )
        if pricing
        else None,
        terms=terms,
        notes=document.notes,
        decision=portal_decision(db, access.version.id),
    )
    if not access.link.viewed:
        access.link.viewed = True
        record_event(db, access, "viewed")
    db.commit()
    return result


@public.get("/quotation.pdf")
def download_quote(db: Db, access: Access) -> Response:
    pdf = render_quotation_pdf(
        db, access.version.snapshot, db.get(Company, access.quote.company_id)
    )
    record_event(db, access, "downloaded")
    db.commit()
    return Response(
        pdf,
        media_type="application/pdf",
        headers={**PRIVATE_HEADERS, "Content-Disposition": 'attachment; filename="quotation.pdf"'},
    )


@public.post("/decision")
def decide_quote(payload: PortalDecisionInput, db: Db, access: Access) -> CustomerDecision:
    decision = portal_decision(db, access.version.id)
    if decision and decision != payload.decision:
        raise HTTPException(409, "A decision has already been recorded.", headers=PRIVATE_HEADERS)
    if not decision:
        record_event(db, access, payload.decision)
        quote = access.quote
        quote.status = "responded"
        quote.details = {**quote.details, "responded_at": datetime.now(UTC).isoformat()}
    db.commit()
    return CustomerDecision(decision=payload.decision)


@public.post("/comments", status_code=204)
def comment_on_quote(payload: PortalCommentInput, db: Db, access: Access) -> Response:
    record_event(db, access, "commented", payload.comment)
    db.commit()
    return Response(status_code=204, headers=PRIVATE_HEADERS)
