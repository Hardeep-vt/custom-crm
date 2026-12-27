from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import QuoteApproval, QuoteDraft, QuoteSetting, User
from app.quote_approval_schemas import (
    ApprovalPolicy,
    ApprovalRecord,
    ApprovalRequest,
    ApprovalReview,
    PendingApprovalItem,
    PendingApprovals,
    QuoteApprovals,
)
from app.routers.quote_drafts import find_quote
from app.security import current_user, require_lead
from app.services.quote_approvals import (
    POLICY_FEATURE,
    POLICY_KEY,
    approval_history,
    approval_policy,
    approval_record,
    can_issue_without_approval,
    latest_approval,
)

router = APIRouter(tags=["quote-approvals"])
Db = Annotated[Session, Depends(get_db)]
Current = Annotated[User, Depends(current_user)]
Lead = Annotated[User, Depends(require_lead)]
POLICY = "/api/quote-settings/approvals"
REQUESTS = "/api/quote-drafts/{draft_id}/approvals"


def can_request(draft: QuoteDraft, user: User, current: QuoteApproval | None) -> bool:
    return (
        draft.status == "draft"
        and draft.expiry_date >= datetime.now(UTC).date()
        and draft.owner_id == user.id
        and not can_issue_without_approval(draft, user)
        and (current is None or current.status == "rejected")
    )


def can_review(draft: QuoteDraft, user: User, current: QuoteApproval | None) -> bool:
    return (
        draft.status == "draft"
        and user.role == "lead"
        and current is not None
        and current.status == "pending"
        and user.id not in (draft.owner_id, current.requester_id)
    )


@router.get(POLICY, dependencies=[Depends(require_lead)])
def get_policy(db: Db) -> ApprovalPolicy:
    return approval_policy(db)


@router.put(POLICY, dependencies=[Depends(require_lead)])
def update_policy(policy: ApprovalPolicy, db: Db) -> ApprovalPolicy:
    data = policy.model_dump(mode="json")
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    db.execute(
        insert(QuoteSetting)
        .values(feature=POLICY_FEATURE, key=POLICY_KEY, data=data)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": data, "updated_at": func.now()},
        )
    )
    db.commit()
    return policy


@router.get("/api/quote-approvals/pending", dependencies=[Depends(require_lead)])
def pending_approvals(
    db: Db, offset: Annotated[int, Query(ge=0, le=2_147_483_647)] = 0
) -> PendingApprovals:
    page_size = 25
    rows = (
        db.execute(
            select(
                QuoteDraft.id.label("quote_id"),
                QuoteDraft.title,
                QuoteDraft.number,
                User.name.label("requester_name"),
                QuoteApproval.created_at.label("requested_at"),
            )
            .join(QuoteApproval, QuoteApproval.quote_id == QuoteDraft.id)
            .join(User, QuoteApproval.requester_id == User.id)
            .where(QuoteApproval.status == "pending", QuoteDraft.status == "draft")
            .order_by(QuoteApproval.created_at, QuoteApproval.id)
            .offset(offset)
            .limit(page_size + 1)
        )
        .mappings()
        .all()
    )
    return PendingApprovals(
        items=[PendingApprovalItem.model_validate(row) for row in rows[:page_size]],
        has_more=len(rows) > page_size,
    )


@router.get(REQUESTS)
def get_approvals(draft_id: UUID, db: Db, user: Current) -> QuoteApprovals:
    draft = find_quote(draft_id, db, user)
    records = list(db.scalars(approval_history(draft.id)))
    current = records[0] if records else None
    return QuoteApprovals(
        items=[approval_record(item) for item in records],
        can_request=can_request(draft, user, current),
        can_review=can_review(draft, user, current),
        can_issue_without_approval=draft.status == "draft"
        and can_issue_without_approval(draft, user),
    )


@router.post(REQUESTS, status_code=201)
def request_approval(
    draft_id: UUID, payload: ApprovalRequest, db: Db, user: Current
) -> ApprovalRecord:
    draft = find_quote(draft_id, db, user, lock=True)
    if draft.owner_id != user.id:
        raise HTTPException(403, "The quote owner can request approval.")
    if can_issue_without_approval(draft, user):
        raise HTTPException(
            403, "Your role allows you to issue this quote without an approval request."
        )
    current = latest_approval(db, draft.id)
    if not can_request(draft, user, current):
        raise HTTPException(
            409, "This quote cannot be submitted for approval in its current state."
        )
    item = QuoteApproval(
        quote_id=draft.id,
        attempt=current.attempt + 1 if current else 1,
        requester_id=user.id,
        request_note=payload.note,
    )
    db.add(item)
    db.commit()
    return approval_record(item)


@router.post(REQUESTS + "/{approval_id}/decision")
def review_approval(
    draft_id: UUID,
    approval_id: UUID,
    payload: ApprovalReview,
    db: Db,
    user: Lead,
) -> ApprovalRecord:
    draft = find_quote(draft_id, db, user, lock=True)
    current = latest_approval(db, draft.id)
    if user.id == draft.owner_id or (current and user.id == current.requester_id):
        raise HTTPException(403, "A different team lead must review this quote.")
    if current is None or current.id != approval_id or not can_review(draft, user, current):
        raise HTTPException(409, "This approval request is no longer awaiting review.")
    current.status = payload.decision
    current.reviewer_id = user.id
    current.review_note = payload.note
    current.reviewed_at = datetime.now(UTC)
    db.commit()
    db.refresh(current)
    return approval_record(current)
