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
    warnings: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ContactListRead(BaseModel):
    items: list[ContactRead]
    total: int
    offset: int
    limit: int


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
