from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import QuoteDraft, User
from app.models.quote_approval import QuoteApproval
from app.models.quote_setting import QuoteSetting
from app.quote_approval_schemas import ApprovalPolicy, ApprovalRecord

POLICY_FEATURE = "approval_policy"
POLICY_KEY = "default"


def can_issue_without_approval(draft: QuoteDraft, user: User) -> bool:
    """Team leads have direct issue authority on quotes they own."""
    return user.role == "lead" and draft.owner_id == user.id


def requires_quote_approval(
    db: Session, draft: QuoteDraft, user: User, current: QuoteApproval | None
) -> bool:
    return (
        draft.status == "draft"
        and not can_issue_without_approval(draft, user)
        and (current is not None or approval_policy(db).required)
    )


def approval_policy(db: Session) -> ApprovalPolicy:
    data = db.scalar(
        select(QuoteSetting.data).where(
            QuoteSetting.feature == POLICY_FEATURE, QuoteSetting.key == POLICY_KEY
        )
    )
    return (
        ApprovalPolicy.model_validate(data) if data is not None else ApprovalPolicy(required=False)
    )


def approval_history(quote_id: UUID):
    return (
        select(QuoteApproval)
        .where(QuoteApproval.quote_id == quote_id)
        .order_by(QuoteApproval.attempt.desc())
    )


def latest_approval(db: Session, quote_id: UUID) -> QuoteApproval | None:
    return db.scalar(approval_history(quote_id).limit(1))


def approval_record(item: QuoteApproval) -> ApprovalRecord:
    return ApprovalRecord(
        id=item.id,
        attempt=item.attempt,
        status=item.status,
        requester_name=item.requester.name,
        request_note=item.request_note,
        requested_at=item.created_at,
        reviewer_name=item.reviewer.name if item.reviewer else None,
        review_note=item.review_note,
        reviewed_at=item.reviewed_at,
    )
