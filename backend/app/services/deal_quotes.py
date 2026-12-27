from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Deal, QuoteApproval, QuoteDraft, User
from app.models.quote_draft import QuoteEvent, QuotePortalLink, QuoteVersion
from app.schemas import DealQuoteRead


def related_quotes(db: Session, deal: Deal, user: User) -> list[DealQuoteRead]:
    approval = (
        select(QuoteApproval.status)
        .where(QuoteApproval.quote_id == QuoteDraft.id)
        .order_by(QuoteApproval.attempt.desc())
        .limit(1)
        .scalar_subquery()
    )
    decision = (
        select(QuoteEvent.kind)
        .join(QuotePortalLink, QuoteEvent.portal_link_id == QuotePortalLink.id)
        .where(
            QuotePortalLink.version_id == QuoteVersion.id,
            QuoteEvent.quote_id == QuoteDraft.id,
            QuoteEvent.kind.in_(("accepted", "rejected")),
        )
        .order_by(QuoteEvent.created_at.desc(), QuoteEvent.id.desc())
        .limit(1)
        .scalar_subquery()
    )
    revoked_link = (
        select(QuotePortalLink.id)
        .where(QuotePortalLink.version_id == QuoteVersion.id, QuotePortalLink.revoked.is_(True))
        .exists()
    )
    unrevoked_link = (
        select(QuotePortalLink.id)
        .where(QuotePortalLink.version_id == QuoteVersion.id, QuotePortalLink.revoked.is_(False))
        .exists()
    )
    query = (
        select(QuoteDraft, QuoteVersion, approval, decision, revoked_link & ~unrevoked_link)
        .outerjoin(QuoteVersion, QuoteVersion.quote_id == QuoteDraft.id)
        .where(
            QuoteDraft.deal_id == deal.id,
            QuoteDraft.company_id == deal.company_id,
            QuoteDraft.details["kind"].as_string().is_not(None),
            QuoteDraft.status.in_(("draft", "issued", "sent", "responded")),
            or_(QuoteDraft.status == "draft", QuoteVersion.id.is_not(None)),
        )
    )
    if user.role != "lead":
        query = query.where(QuoteDraft.owner_id == user.id)

    results = []
    latest_revisions = {}
    rows = db.execute(query.order_by(QuoteDraft.id, QuoteVersion.revision.desc())).all()
    for quote, version, approval_status, customer_decision, revoked in rows:
        if quote.status == "draft" and quote.id not in latest_revisions:
            draft_status = {"pending": "awaiting_approval", "rejected": "approval_rejected"}.get(
                approval_status, "draft"
            )
            results.append(
                DealQuoteRead(
                    id=quote.id,
                    revision=None,
                    number=quote.number,
                    title=quote.title,
                    status=draft_status,
                    total=quote.total,
                    currency=quote.currency,
                    created_at=quote.created_at,
                )
            )
        if version is None:
            continue
        snapshot = version.snapshot
        pricing = (snapshot.get("details") or {}).get("pricing") or {}
        latest = latest_revisions.setdefault(quote.id, version.revision)
        status = (
            quote.status if version.revision == latest and quote.status != "draft" else "issued"
        )
        if customer_decision:
            status = customer_decision
        elif revoked:
            status = "revoked"
        results.append(
            DealQuoteRead(
                id=quote.id,
                revision=version.revision,
                number=snapshot.get("number", quote.number),
                title=snapshot.get("title", quote.title),
                status=status,
                total=pricing.get("total", snapshot.get("total", quote.total)),
                currency=pricing.get("currency", snapshot.get("currency", quote.currency)),
                created_at=version.created_at,
            )
        )
    return sorted(
        results, key=lambda item: (item.created_at, item.id, item.revision or 0), reverse=True
    )
