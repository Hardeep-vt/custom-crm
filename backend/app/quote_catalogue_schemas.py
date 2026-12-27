from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.quote_charge_schemas import Money, PricingInput, QuoteCurrency

CatalogueKind = Literal["product", "service"]


class CatalogueItemInput(PricingInput):
    name: str = Field(min_length=1, max_length=200)
    kind: CatalogueKind
    sku: str | None = Field(None, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
    description: str = Field("", max_length=1000)
    unit: str = Field("", max_length=40)
    currency: QuoteCurrency = "USD"
    unit_price: Money

    @field_validator("sku", mode="before")
    @classmethod
    def empty_sku(cls, value):
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("sku")
    @classmethod
    def normalize_sku(cls, value: str | None) -> str | None:
        return value.upper() if value else None


class CatalogueItem(CatalogueItemInput):
    id: UUID
    active: bool


class CataloguePage(PricingInput):
    items: list[CatalogueItem]
    total: int
