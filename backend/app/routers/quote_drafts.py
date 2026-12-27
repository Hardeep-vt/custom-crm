from datetime import UTC, date, datetime
from typing import Annotated, get_args
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Company, Contact, Deal, User
from app.models.quote_draft import QuoteDraft, QuoteVersion
from app.quote_charge_schemas import QuotePricing, QuotePricingInput
from app.quote_note_schemas import CustomerQuoteDocument
from app.quote_template_schemas import (
    QuoteDraftInput,
    QuoteDraftRead,
    QuoteKind,
    QuoteListItem,
    QuoteListRead,
    QuoteStatus,
)
from app.routers.deals import active_company, active_deal, validate_primary_contact
from app.security import current_user
from app.services.quote_approvals import latest_approval, requires_quote_approval
from app.services.quote_bank_accounts import masked_account, snapshot_bank_account
from app.services.quote_calculation import pricing_revision
from app.services.quote_charges import calculate_pricing
from app.services.quote_documents import render_quotation_pdf
from app.services.quote_extra_fields import snapshot_extra_fields
from app.services.quote_notes import customer_quote_notes, resolve_notes
from app.services.quote_print import load_print_settings, render_quote_preview
from app.services.quote_series import allocate_quote_number
from app.services.quote_templates import resolve_template, stored_template
from app.services.quote_terms import agreement_snapshot, resolve_terms

router = APIRouter(prefix="/api/quote-drafts", tags=["quote-drafts"])
Db = Annotated[Session, Depends(get_db)]
Current = Annotated[User, Depends(current_user)]
QUOTE_STATUSES = get_args(QuoteStatus)
PRICING_REVISION_HEADER = "X-Quote-Pricing-Revision"


def issued_version(db: Session, draft: QuoteDraft) -> QuoteVersion:
    version = db.scalar(
        select(QuoteVersion).where(
            QuoteVersion.quote_id == draft.id,
            QuoteVersion.revision == 1,
        )
    )
    if version is None:
        raise HTTPException(404, "Issued quote version not found.")
    return version


def can_issue_quote(draft: QuoteDraft, today: date) -> bool:
    return draft.status == "draft" and draft.quote_date <= today <= draft.expiry_date


def can_mark_quote_sent(draft: QuoteDraft, today: date) -> bool:
    return draft.status == "issued" and draft.expiry_date >= today


def read_draft(
    db: Session,
    draft: QuoteDraft,
    company: Company,
    user: User,
    *,
    revision: QuoteVersion | None = None,
) -> QuoteDraftRead:
    version = revision or (issued_version(db, draft) if draft.status != "draft" else None)
    snapshot = revision.snapshot if revision else {}
    details = version.snapshot["details"] if version else draft.details
    template = details.get("template") or {}
    agreement = details.get("agreement")
    pricing = details.get("pricing")
    today = datetime.now(UTC).date()
    deal = db.get(Deal, draft.deal_id) if draft.deal_id else None
    contact = db.get(Contact, draft.contact_id) if draft.contact_id else None
    approval = None if revision else latest_approval(db, draft.id)
    approval_required = revision is None and requires_quote_approval(db, draft, user, approval)
    quote_date = (
        date.fromisoformat(snapshot["quote_date"]) if "quote_date" in snapshot else draft.quote_date
    )
    expiry_date = (
        date.fromisoformat(snapshot["expiry_date"])
        if "expiry_date" in snapshot
        else draft.expiry_date
    )
    return QuoteDraftRead(
        id=draft.id,
        title=snapshot.get("title", draft.title),
        company_id=company.id,
        company_name=snapshot.get("company_name", company.name),
        owner_name=db.get(User, draft.owner_id).name,
        kind=draft.details["kind"],
        quote_date=quote_date,
        expiry_date=expiry_date,
        created_at=revision.created_at if revision else draft.created_at,
        issued_at=version.created_at if version else None,
        sent_at=None if revision else draft.details.get("sent_at"),
        responded_at=None if revision else draft.details.get("responded_at"),
        is_expired=expiry_date < today,
        can_issue=revision is None
        and can_issue_quote(draft, today)
        and (not approval_required or (approval is not None and approval.status == "approved")),
        approval_required=approval_required,
        approval_status=approval.status if approval else None,
        can_mark_sent=revision is None and can_mark_quote_sent(draft, today),
        template_name=template.get("name"),
        status="issued" if revision else draft.status,
        number=snapshot.get("number", draft.number),
        deal_id=deal.id if deal else None,
        deal_name=deal.name if deal else None,
        contact_id=contact.id if contact else None,
        contact_name=f"{contact.first_name} {contact.last_name}" if contact else None,
        currency=pricing["currency"] if pricing else snapshot.get("currency", draft.currency),
        total=pricing["total"] if pricing else snapshot.get("total", draft.total),
        terms=details.get("terms", []),
        notes=details.get("notes", []),
        agreement=agreement,
        pricing=pricing,
        bank_account=masked_account(details.get("bank_account")),
        extra_fields=details.get("extra_fields", []),
        source_number=(details.get("import_source") or {}).get("source_number") or None,
        imported_terms=details.get("imported_terms", ""),
    )


@router.get("")
def list_quotes(
    db: Db,
    user: Current,
    q: Annotated[str | None, Query(max_length=200)] = None,
    status: QuoteStatus | None = None,
    offset: Annotated[int, Query(ge=0, le=2_147_483_647)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> QuoteListRead:
    issued = (
        select(QuoteVersion.id)
        .where(QuoteVersion.quote_id == QuoteDraft.id, QuoteVersion.revision == 1)
        .exists()
    )
    query = (
        select(
            QuoteDraft.id,
            QuoteDraft.number,
            QuoteDraft.title,
            Company.name.label("company_name"),
            User.name.label("owner_name"),
            QuoteDraft.status,
            QuoteDraft.quote_date,
            QuoteDraft.expiry_date,
            QuoteDraft.total,
            QuoteDraft.currency,
        )
        .join(Company, QuoteDraft.company_id == Company.id)
        .join(User, QuoteDraft.owner_id == User.id)
        .where(
            QuoteDraft.status.in_(QUOTE_STATUSES),
            QuoteDraft.details["kind"].as_string().is_not(None),
            or_(QuoteDraft.status == "draft", issued),
        )
    )
    if user.role != "lead":
        query = query.where(QuoteDraft.owner_id == user.id)
    if status:
        query = query.where(QuoteDraft.status == status)
    if q and (term := q.strip()):
        query = query.where(
            or_(
                QuoteDraft.number.icontains(term, autoescape=True),
                QuoteDraft.title.icontains(term, autoescape=True),
                Company.name.icontains(term, autoescape=True),
            )
        )

    total = db.scalar(query.with_only_columns(func.count(), maintain_column_froms=True)) or 0
    rows = db.execute(
        query.order_by(QuoteDraft.created_at.desc(), QuoteDraft.id.desc())
        .offset(offset)
        .limit(limit)
    ).mappings()
    return QuoteListRead(
        items=[QuoteListItem.model_validate(row) for row in rows],
        total=total,
        offset=offset,
        limit=limit,
    )


@router.post("/pricing-preview")
def pricing_preview(
    payload: QuotePricingInput,
    db: Db,
    _user: Current,
    response: Response,
    kind: QuoteKind | None = None,
) -> QuotePricing:
    pricing = calculate_pricing(db, payload, kind)
    response.headers[PRICING_REVISION_HEADER] = pricing_revision(pricing)
    return pricing


@router.post("", status_code=201)
def create_quote_draft(payload: QuoteDraftInput, db: Db, user: Current) -> QuoteDraftRead:
    company = active_company(db, payload.company_id)
    validate_primary_contact(db, payload.contact_id, company.id)
    if payload.deal_id and active_deal(db, payload.deal_id).company_id != company.id:
        raise HTTPException(422, "The deal must belong to the selected company.")
    template = resolve_template(db, payload.kind, payload.template_id)
    pricing = calculate_pricing(db, payload, payload.kind)
    if payload.pricing_revision and payload.pricing_revision != pricing_revision(pricing):
        raise HTTPException(412, "Pricing changed. Review the latest total and save again.")
    snapshot = (
        {"id": str(template.id), **stored_template(template).model_dump(mode="json")}
        if template
        else None
    )
    draft = QuoteDraft(
        company_id=company.id,
        contact_id=payload.contact_id,
        deal_id=payload.deal_id,
        owner_id=user.id,
        title=payload.title,
        quote_date=payload.quote_date,
        expiry_date=payload.expiry_date,
        currency=pricing.currency,
        subtotal=pricing.subtotal,
        total=pricing.total,
        details={
            "kind": payload.kind,
            "template": snapshot,
            "terms": resolve_terms(db, payload.term_ids),
            "notes": resolve_notes(db, payload.note_ids),
            "extra_fields": snapshot_extra_fields(db, payload.extra_field_values),
            "pricing": pricing.model_dump(mode="json"),
            "bank_account": snapshot_bank_account(db, payload.bank_account_id, pricing.currency),
            "agreement": agreement_snapshot(
                db,
                payload.agreement_version_id,
                company.id,
                payload.quote_date,
            ),
        },
    )
    draft.number = allocate_quote_number(db)
    db.add(draft)
    db.flush()
    # Build the response before committing so a failed read leaves no saved draft.
    result = read_draft(db, draft, company, user)
    db.commit()
    return result


def lock_quote(db: Session, *conditions) -> QuoteDraft | None:
    if db.get_bind().dialect.name == "sqlite":
        # SQLite has no row-level FOR UPDATE. Start its write transaction before reading.
        db.execute(update(QuoteDraft).where(*conditions).values(updated_at=QuoteDraft.updated_at))
    return db.scalar(select(QuoteDraft).where(*conditions).with_for_update())


def find_quote(draft_id: UUID, db: Session, user: User, *, lock: bool = False) -> QuoteDraft:
    conditions = [QuoteDraft.id == draft_id]
    if user.role != "lead":
        conditions.append(QuoteDraft.owner_id == user.id)
    draft = (
        lock_quote(db, *conditions) if lock else db.scalar(select(QuoteDraft).where(*conditions))
    )
    if not draft or draft.status not in QUOTE_STATUSES or ("kind" not in draft.details):
        raise HTTPException(404, "Quote draft not found.")
    return draft


@router.get("/{draft_id}")
def get_quote_draft(draft_id: UUID, db: Db, user: Current) -> QuoteDraftRead:
    draft = find_quote(draft_id, db, user)
    return read_draft(db, draft, db.get(Company, draft.company_id), user)


@router.get("/{draft_id}/versions/{revision}")
def get_quote_version(draft_id: UUID, revision: int, db: Db, user: Current) -> QuoteDraftRead:
    draft = find_quote(draft_id, db, user)
    version = db.scalar(
        select(QuoteVersion).where(
            QuoteVersion.quote_id == draft.id, QuoteVersion.revision == revision
        )
    )
    if version is None:
        raise HTTPException(404, "Quote version not found.")
    return read_draft(db, draft, db.get(Company, draft.company_id), user, revision=version)


@router.get("/{draft_id}/customer-notes.pdf")
def download_customer_notes(draft_id: UUID, db: Db, user: Current) -> Response:
    draft = find_quote(draft_id, db, user)
    if draft.status == "draft":
        raise HTTPException(409, "Issue the quote before downloading its customer notes.")
    snapshot = issued_version(db, draft).snapshot
    company = db.get(Company, draft.company_id)
    document = CustomerQuoteDocument(
        number=snapshot["number"],
        title=snapshot["title"],
        quote_date=snapshot["quote_date"],
        customer_name=snapshot.get("company_name", company.name),
        notes=customer_quote_notes(db, snapshot["details"].get("notes", [])),
    )
    return Response(
        render_quote_preview(load_print_settings(db), customer_document=document),
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="quote-notes.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{draft_id}/quotation.pdf")
def download_quotation(draft_id: UUID, db: Db, user: Current) -> Response:
    draft = find_quote(draft_id, db, user)
    if draft.status == "draft":
        raise HTTPException(409, "Issue the quote before downloading its PDF.")
    snapshot = issued_version(db, draft).snapshot
    company = db.get(Company, draft.company_id)
    return Response(
        render_quotation_pdf(db, snapshot, company),
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="quotation.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/{draft_id}/issue")
def issue_quote(draft_id: UUID, db: Db, user: Current) -> QuoteDraftRead:
    draft = find_quote(draft_id, db, user, lock=True)
    company = db.get(Company, draft.company_id)
    if draft.status != "draft":
        return read_draft(db, draft, company, user)
    today = datetime.now(UTC).date()
    if not can_issue_quote(draft, today):
        raise HTTPException(409, "A quote can be issued between its quote and expiry dates.")
    approval = latest_approval(db, draft.id)
    if requires_quote_approval(db, draft, user, approval):
        if approval is None:
            raise HTTPException(409, "Request and receive approval before issuing this quote.")
        if approval.status != "approved":
            raise HTTPException(409, "This quote must be approved before it can be issued.")
    if draft.number is None:
        draft.number = allocate_quote_number(db)
    draft.status = "issued"
    db.add(
        QuoteVersion(
            quote_id=draft.id,
            revision=1,
            snapshot={
                "number": draft.number,
                "title": draft.title,
                "company_id": str(draft.company_id),
                "company_name": company.name,
                "deal_id": str(draft.deal_id) if draft.deal_id else None,
                "quote_date": draft.quote_date.isoformat(),
                "expiry_date": draft.expiry_date.isoformat(),
                "currency": draft.currency,
                "total": str(draft.total),
                "details": draft.details,
            },
        )
    )
    db.commit()
    return read_draft(db, draft, company, user)


@router.post("/{draft_id}/mark-sent")
def mark_quote_sent(draft_id: UUID, db: Db, user: Current) -> QuoteDraftRead:
    draft = find_quote(draft_id, db, user, lock=True)
    if draft.status == "sent":
        return read_draft(db, draft, db.get(Company, draft.company_id), user)
    now = datetime.now(UTC)
    if not can_mark_quote_sent(draft, now.date()):
        raise HTTPException(409, "Only an unexpired issued quote can be marked as sent.")
    draft.status = "sent"
    draft.details = {**draft.details, "sent_at": now.isoformat()}
    db.commit()
    return read_draft(db, draft, db.get(Company, draft.company_id), user)


@router.post("/{draft_id}/mark-responded")
def mark_quote_responded(draft_id: UUID, db: Db, user: Current) -> QuoteDraftRead:
    draft = find_quote(draft_id, db, user, lock=True)
    if draft.status != "responded":
        if draft.status != "sent":
            raise HTTPException(409, "Mark the quote as sent before recording a response.")
        draft.status = "responded"
        draft.details = {**draft.details, "responded_at": datetime.now(UTC).isoformat()}
        db.commit()
    return read_draft(db, draft, db.get(Company, draft.company_id), user)
