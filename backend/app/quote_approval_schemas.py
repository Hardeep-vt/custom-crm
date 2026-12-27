from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

ApprovalDecision = Literal["approved", "rejected"]
ApprovalStatus = Literal["pending", "approved", "rejected"]


class ApprovalPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    required: StrictBool


class ApprovalRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    note: str = Field("", max_length=2000)

    @field_validator("note")
    @classmethod
    def validate_note(cls, value: str) -> str:
        if any(ord(character) < 32 and character not in "\r\n\t" for character in value):
            raise ValueError("Enter a plain-text approval note.")
        return value


class ApprovalReview(ApprovalRequest):
    decision: ApprovalDecision

    @model_validator(mode="after")
    def require_rejection_reason(self):
        if self.decision == "rejected" and not self.note:
            raise ValueError("Enter a reason for rejecting the quote.")
        return self


class ApprovalRecord(BaseModel):
    id: UUID
    attempt: int
    status: ApprovalStatus
    requester_name: str
    request_note: str
    requested_at: datetime
    reviewer_name: str | None
    review_note: str
    reviewed_at: datetime | None


class QuoteApprovals(BaseModel):
    items: list[ApprovalRecord]
    can_request: bool
    can_review: bool
    can_issue_without_approval: bool


class PendingApprovalItem(BaseModel):
    quote_id: UUID
    title: str
    number: str | None
    requester_name: str
    requested_at: datetime


class PendingApprovals(BaseModel):
    items: list[PendingApprovalItem]
    has_more: bool
