from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=1, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=320, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["rep", "lead"]
    team: Literal["sales", "presentation"]


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    email: str = Field(min_length=3, max_length=320, pattern=EMAIL_PATTERN)
    role: Literal["rep", "lead"]
    team: Literal["sales", "presentation"]
    is_active: bool


class CompanyOwnerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    email: str


class CompanyFields(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    industry: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=120)
    employee_count: int | None = Field(default=None, ge=0)
    # Company revenue and all CRM monetary values are represented in USD.
    annual_revenue: Decimal | None = Field(default=None, ge=0, max_digits=16, decimal_places=2)
    timezone: str | None = Field(default=None, max_length=64)
    website: HttpUrl | None = None
    linkedin_url: HttpUrl | None = None
    expected_team_size: int | None = Field(default=None, ge=0)
    customer_since: date | None = None

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Company name must not be blank")
        return value

    @field_validator("industry", "city", mode="before")
    @classmethod
    def blank_optional_text_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("website", "linkedin_url", mode="before")
    @classmethod
    def blank_optional_url_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("timezone")
    @classmethod
    def validate_iana_timezone(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip()
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Timezone must be a valid IANA timezone") from exc
        return value


class CompanyCreate(CompanyFields):
    owner_id: UUID | None = None


class CompanyUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    owner_id: UUID | None = None
    industry: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=120)
    employee_count: int | None = Field(default=None, ge=0)
    annual_revenue: Decimal | None = Field(default=None, ge=0, max_digits=16, decimal_places=2)
    timezone: str | None = Field(default=None, max_length=64)
    website: HttpUrl | None = None
    linkedin_url: HttpUrl | None = None
    expected_team_size: int | None = Field(default=None, ge=0)
    customer_since: date | None = None

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("Company name must not be blank")
        return value

    @field_validator("industry", "city", mode="before")
    @classmethod
    def blank_optional_text_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("website", "linkedin_url", mode="before")
    @classmethod
    def blank_optional_url_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("timezone")
    @classmethod
    def validate_iana_timezone(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip()
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Timezone must be a valid IANA timezone") from exc
        return value


class CompanyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    owner_id: UUID
    owner: CompanyOwnerRead
    industry: str | None
    city: str | None
    employee_count: int | None
    annual_revenue: Decimal | None
    timezone: str | None
    website: str | None
    linkedin_url: str | None
    expected_team_size: int | None
    customer_since: date | None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CompanyListRead(BaseModel):
    items: list[CompanyRead]
    total: int
    offset: int
    limit: int


class CompanyNoteCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body")
    @classmethod
    def note_body_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Context note must not be blank")
        return value


class CompanyNoteUpdate(CompanyNoteCreate):
    pass


class CompanyNoteAuthorRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class CompanyNoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID
    author_id: UUID
    author: CompanyNoteAuthorRead
    body: str
    created_at: datetime
    updated_at: datetime


class CustomerFeedbackCreate(BaseModel):
    contact_id: UUID | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    text: str = Field(min_length=1, max_length=10000)
    source: str = Field(min_length=1, max_length=120)
    received_at: datetime | None = None

    @field_validator("text", "source")
    @classmethod
    def feedback_text_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Feedback text and source must not be blank")
        return value


class CustomerFeedbackContactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    first_name: str
    last_name: str


class CustomerFeedbackLoggerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class CustomerFeedbackRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID
    contact_id: UUID | None
    contact: CustomerFeedbackContactRead | None
    rating: int | None
    text: str
    source: str
    received_at: datetime
    logged_by: UUID
    logger: CustomerFeedbackLoggerRead
    created_at: datetime


class ContactCompanyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class ContactCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=120)
    last_name: str = Field(min_length=1, max_length=120)
    email: str | None = Field(default=None, max_length=320, pattern=EMAIL_PATTERN)
    phone: str | None = Field(default=None, max_length=64)
    position: str | None = Field(default=None, max_length=160)
    role: Literal["Decision maker", "Influencer", "User", "Other"] | None = None
    company_id: UUID | None = None

    @field_validator("first_name", "last_name")
    @classmethod
    def contact_name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Contact name must not be blank")
        return value

    @field_validator("email", "phone", "position", mode="before")
    @classmethod
    def blank_contact_text_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value


class ContactUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=120)
    last_name: str | None = Field(default=None, min_length=1, max_length=120)
    email: str | None = Field(default=None, max_length=320, pattern=EMAIL_PATTERN)
    phone: str | None = Field(default=None, max_length=64)
    position: str | None = Field(default=None, max_length=160)
    role: Literal["Decision maker", "Influencer", "User", "Other"] | None = None
    company_id: UUID | None = None

    @field_validator("first_name", "last_name")
    @classmethod
    def optional_contact_name_not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Contact name must not be blank")
        return value

    @field_validator("email", "phone", "position", mode="before")
    @classmethod
    def blank_optional_contact_text_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value


class ContactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    first_name: str
    last_name: str
    email: str | None
    phone: str | None
    position: str | None
    role: str | None
    owner_id: UUID
    company_id: UUID | None
    company: ContactCompanyRead | None
    followup_snoozed_until: datetime | None = None
    warnings: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ContactListRead(BaseModel):
    items: list[ContactRead]
    total: int
    offset: int
    limit: int


class PipelineStageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    sort_order: int
    is_won: bool
    is_lost: bool


class PipelineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    stages: list[PipelineStageRead]


class DealPipelineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class DealCompanyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class DealOwnerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class DealContactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    first_name: str
    last_name: str


class DealFields(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    pipeline_id: UUID
    stage_id: UUID
    company_id: UUID
    owner_id: UUID | None = None
    primary_contact_id: UUID | None = None
    expected_close_date: date | None = None
    priority: Literal["low", "medium", "high"] = "medium"
    amount: Decimal | None = Field(default=None, ge=0, max_digits=16, decimal_places=2)

    @field_validator("name")
    @classmethod
    def deal_name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Deal name must not be blank")
        return value


class DealCreate(DealFields):
    pass


class DealUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    pipeline_id: UUID | None = None
    stage_id: UUID | None = None
    company_id: UUID | None = None
    owner_id: UUID | None = None
    primary_contact_id: UUID | None = None
    expected_close_date: date | None = None
    priority: Literal["low", "medium", "high"] | None = None
    amount: Decimal | None = Field(default=None, ge=0, max_digits=16, decimal_places=2)

    @field_validator("name")
    @classmethod
    def optional_deal_name_not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Deal name must not be blank")
        return value


class DealRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    pipeline_id: UUID
    pipeline: DealPipelineRead
    stage_id: UUID
    stage: PipelineStageRead
    company_id: UUID
    company: DealCompanyRead
    owner_id: UUID
    owner: DealOwnerRead
    primary_contact_id: UUID | None
    primary_contact: DealContactRead | None
    expected_close_date: date | None
    priority: str
    amount: Decimal | None
    created_at: datetime
    updated_at: datetime


class DealQuoteRead(BaseModel):
    id: UUID
    revision: int | None
    number: str | None
    title: str
    status: Literal[
        "draft",
        "awaiting_approval",
        "approval_rejected",
        "issued",
        "sent",
        "responded",
        "accepted",
        "rejected",
        "revoked",
    ]
    total: Decimal
    currency: str
    created_at: datetime


class DealDetailRead(DealRead):
    quotes: list[DealQuoteRead]


class DealListRead(BaseModel):
    items: list[DealRead]
    total: int
    offset: int
    limit: int


class DealStageHistoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    deal_id: UUID
    previous_stage_id: UUID
    previous_stage: PipelineStageRead
    new_stage_id: UUID
    new_stage: PipelineStageRead
    changed_by_id: UUID
    changed_by: DealOwnerRead
    changed_at: datetime


class ContactMoveRequest(BaseModel):
    new_company_id: UUID | None


class ContactCompanyHistoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    contact_id: UUID
    company_id: UUID
    company: ContactCompanyRead
    started_at: datetime
    ended_at: datetime | None


class ContactNoteCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body")
    @classmethod
    def note_body_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Contact note must not be blank")
        return value


class ContactNoteUpdate(ContactNoteCreate):
    pass


class ContactNoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    contact_id: UUID
    author_id: UUID
    author: CompanyNoteAuthorRead
    body: str
    created_at: datetime
    updated_at: datetime


ActivityKind = Literal["meeting", "call", "email", "note"]
ActivityDirection = Literal["outbound", "inbound"]


class ActivityCreate(BaseModel):
    activity_type: ActivityKind
    title: str = Field(min_length=1, max_length=200)
    details: str | None = Field(default=None, max_length=10000)
    outcome: str | None = Field(default=None, max_length=200)
    next_steps: str | None = Field(default=None, max_length=5000)
    direction: ActivityDirection | None = None
    duration_minutes: int | None = Field(default=None, ge=0, le=1440)
    occurred_at: datetime
    company_id: UUID | None = None
    contact_id: UUID | None = None
    deal_id: UUID | None = None

    @field_validator("title")
    @classmethod
    def activity_title_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Activity title must not be blank")
        return value

    @field_validator("details", "outcome", "next_steps", mode="before")
    @classmethod
    def blank_activity_text_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("occurred_at")
    @classmethod
    def activity_occurred_at_has_tz(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("Activity timestamp must include a timezone")
        return value


class ActivityUpdate(BaseModel):
    activity_type: ActivityKind | None = None
    title: str | None = Field(default=None, min_length=1, max_length=200)
    details: str | None = Field(default=None, max_length=10000)
    outcome: str | None = Field(default=None, max_length=200)
    next_steps: str | None = Field(default=None, max_length=5000)
    direction: ActivityDirection | None = None
    duration_minutes: int | None = Field(default=None, ge=0, le=1440)
    occurred_at: datetime | None = None
    company_id: UUID | None = None
    contact_id: UUID | None = None
    deal_id: UUID | None = None

    @field_validator("title")
    @classmethod
    def optional_activity_title_not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Activity title must not be blank")
        return value

    @field_validator("details", "outcome", "next_steps", mode="before")
    @classmethod
    def blank_optional_activity_text_is_null(cls, value: str | None) -> str | None:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("occurred_at")
    @classmethod
    def optional_activity_occurred_at_has_tz(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("Activity timestamp must include a timezone")
        return value


class ActivityDealRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class ActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    activity_type: ActivityKind
    title: str
    details: str | None
    outcome: str | None
    next_steps: str | None
    direction: ActivityDirection | None
    duration_minutes: int | None
    occurred_at: datetime
    company_id: UUID | None
    company: DealCompanyRead | None
    contact_id: UUID | None
    contact: DealContactRead | None
    deal_id: UUID | None
    deal: ActivityDealRead | None
    created_by_id: UUID
    created_by: CompanyNoteAuthorRead
    created_at: datetime
    updated_at: datetime


TimelineKind = Literal[
    "meeting",
    "call",
    "email",
    "note",
    "deal_created",
    "deal_stage",
    "task",
    "contact_move",
    "company_note",
    "contact_note",
    "feedback",
]


class TimelineEventRead(BaseModel):
    id: str
    source_id: UUID
    kind: TimelineKind
    title: str
    summary: str | None = None
    details: str | None = None
    outcome: str | None = None
    next_steps: str | None = None
    direction: str | None = None
    duration_minutes: int | None = None
    occurred_at: datetime
    actor_id: UUID | None = None
    actor_name: str | None = None
    company_id: UUID | None = None
    company_name: str | None = None
    contact_id: UUID | None = None
    contact_name: str | None = None
    deal_id: UUID | None = None
    deal_name: str | None = None
    can_edit: bool = False


class TimelineSummaryRead(BaseModel):
    total_events: int
    meetings_count: int
    calls_count: int
    emails_count: int
    deals_count: int
    tasks_count: int
    notes_count: int
    last_interaction_at: datetime | None = None
    last_interaction_title: str | None = None
    last_interaction_kind: str | None = None
    next_upcoming_at: datetime | None = None
    next_upcoming_title: str | None = None
    next_upcoming_kind: str | None = None


class TimelineResponseRead(BaseModel):
    summary: TimelineSummaryRead
    events: list[TimelineEventRead]


class ResponsePatternRead(BaseModel):
    contact_id: UUID
    total_interactions: int
    emails_sent: int
    emails_received: int
    calls_count: int
    meetings_count: int
    last_interaction_at: datetime | None = None
    last_email_at: datetime | None = None
    days_since_last_email: int | None = None
    avg_response_hours: float | None = None
    preferred_channel: str | None = None
    status_label: str


class ContactSnoozeRequest(BaseModel):
    days: int = Field(default=7, ge=0, le=90)


class NotificationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    kind: str
    title: str
    body: str | None
    link_url: str | None
    is_read: bool
    read_at: datetime | None
    company_id: UUID | None
    contact_id: UUID | None
    deal_id: UUID | None
    task_id: UUID | None
    created_at: datetime


class NotificationListRead(BaseModel):
    items: list[NotificationRead]
    unread_count: int


class ReminderJobRunRead(BaseModel):
    task_deadline_created: int
    task_overdue_created: int
    email_followup_created: int
    quote_reminder_created: int = 0
    quote_reminder_email_sent: int = 0
    total_created: int


class DealCommentAuthorRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    role: str


class DealCommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body")
    @classmethod
    def deal_comment_body_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Comment must not be blank")
        return value


class DealCommentUpdate(DealCommentCreate):
    pass


class DealCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    deal_id: UUID
    author_id: UUID
    author: DealCommentAuthorRead
    body: str
    created_at: datetime
    updated_at: datetime


class CompanyReassignRequest(BaseModel):
    new_owner_id: UUID
    move_open_deals: bool = True
    move_contacts: bool = True
    move_open_tasks: bool = True


class CompanyReassignResult(BaseModel):
    company: CompanyRead
    moved_deals_count: int
    moved_contacts_count: int
    moved_tasks_count: int


class DealReassignRequest(BaseModel):
    new_owner_id: UUID
    move_open_tasks: bool = False


class DealReassignResult(BaseModel):
    deal: DealRead
    moved_tasks_count: int


class LeadStageSummary(BaseModel):
    stage_name: str
    is_won: bool
    is_lost: bool
    deals_count: int
    total_amount: Decimal


class LeadRepSummary(BaseModel):
    user_id: UUID
    name: str
    email: str
    role: str
    team: str
    companies_count: int
    open_deals_count: int
    open_pipeline_amount: Decimal
    won_deals_count: int
    won_amount: Decimal
    open_tasks_count: int
    overdue_tasks_count: int
    activities_last_7d: int


class LeadAttentionDeal(BaseModel):
    id: UUID
    name: str
    company_id: UUID
    company_name: str
    owner_name: str
    stage_name: str
    amount: Decimal | None
    expected_close_date: date | None


class LeadAttentionTask(BaseModel):
    id: UUID
    title: str
    assignee_name: str
    due_at: datetime
    company_id: UUID | None
    deal_id: UUID | None


class LeadOverviewRead(BaseModel):
    total_companies: int
    total_contacts: int
    open_deals_count: int
    open_pipeline_amount: Decimal
    won_deals_count: int
    won_amount: Decimal
    lost_deals_count: int
    open_tasks_count: int
    overdue_tasks_count: int
    activities_last_7d: int
    stages: list[LeadStageSummary]
    reps: list[LeadRepSummary]
    overdue_tasks: list[LeadAttentionTask]
    recent_open_deals: list[LeadAttentionDeal]
