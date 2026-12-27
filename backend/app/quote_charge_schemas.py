from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

ChargeKind = Literal["shipping", "handling", "service", "discount"]
ChargeMethod = Literal["fixed", "percentage"]
QuoteCurrency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
Money = Annotated[Decimal, Field(ge=0, le=999_999_999, decimal_places=2, allow_inf_nan=False)]
Rate = Annotated[Decimal, Field(ge=0, le=100, decimal_places=2, allow_inf_nan=False)]


class PricingInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class ChargeFields(PricingInput):
    name: str = Field(min_length=1, max_length=160)
    kind: ChargeKind
    method: ChargeMethod
    value: Money
    currency: QuoteCurrency = "USD"
    mandatory: bool = False


class ChargeInput(ChargeFields):
    @model_validator(mode="after")
    def validate_charge_value(self):
        if self.value == 0:
            raise ValueError("Enter a charge value greater than zero.")
        if self.method == "percentage" and self.value > 100:
            raise ValueError("A percentage cannot exceed 100%.")
        return self


class ChargeRecord(ChargeFields):
    id: UUID
    active: bool


class QuotePriceItem(PricingInput):
    description: str = Field(min_length=1, max_length=200)
    quantity: Annotated[Decimal, Field(gt=0, le=999_999, decimal_places=3, allow_inf_nan=False)]
    unit_price: Money


class CatalogueQuoteItem(QuotePriceItem):
    catalogue_item_id: UUID


class QuotePricingInput(PricingInput):
    currency: QuoteCurrency = "USD"
    line_items: list[QuotePriceItem | CatalogueQuoteItem] = Field(
        default_factory=list, max_length=100
    )
    charge_ids: list[UUID] = Field(default_factory=list, max_length=100)
    tax_rate: Rate = Decimal(0)


class PricedItem(QuotePriceItem):
    amount: Decimal


class AppliedCharge(ChargeRecord):
    base: Decimal | None = None
    amount: Decimal


class QuotePricing(BaseModel):
    currency: QuoteCurrency
    line_items: list[PricedItem]
    charges: list[AppliedCharge]
    subtotal: Decimal
    discount_total: Decimal
    discounted_subtotal: Decimal
    fee_total: Decimal
    taxable_amount: Decimal
    tax_rate: Decimal
    tax_amount: Decimal
    total: Decimal
