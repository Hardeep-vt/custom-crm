import json
from decimal import ROUND_HALF_UP, Context, Decimal, localcontext
from hashlib import sha256

from app.quote_charge_schemas import (
    AppliedCharge,
    ChargeRecord,
    PricedItem,
    QuoteCurrency,
    QuotePriceItem,
    QuotePricing,
)

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
MAX_QUOTE_TOTAL = Decimal("999999999999999999.99")  # Matches Numeric(20, 2).
CALCULATION_CONTEXT = Context(prec=40, rounding=ROUND_HALF_UP)


class QuoteCalculationError(ValueError):
    pass


def cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def price_line(item: QuotePriceItem) -> PricedItem:
    return PricedItem(**item.model_dump(), amount=cents(item.quantity * item.unit_price))


def apply_charge(charge: ChargeRecord, percentage_base: Decimal) -> AppliedCharge:
    base = percentage_base if charge.method == "percentage" else None
    value = cents(base * charge.value / 100) if base is not None else cents(charge.value)
    return AppliedCharge(
        **charge.model_dump(),
        base=base,
        amount=-value if charge.kind == "discount" else value,
    )


def price_quote(
    currency: QuoteCurrency,
    lines: list[QuotePriceItem],
    charges: list[ChargeRecord],
    tax_rate: Decimal,
) -> QuotePricing:
    """Round each line and charge, then apply tax to the discounted subtotal plus fees."""
    with localcontext(CALCULATION_CONTEXT):
        items = [price_line(line) for line in lines]
        subtotal = sum((item.amount for item in items), ZERO)
        discounts = [
            apply_charge(charge, subtotal) for charge in charges if charge.kind == "discount"
        ]
        discount_total = sum((-charge.amount for charge in discounts), ZERO)
        if discount_total > subtotal:
            raise QuoteCalculationError("Discounts cannot exceed the quote subtotal.")

        discounted_subtotal = subtotal - discount_total
        fees = [
            apply_charge(charge, discounted_subtotal)
            for charge in charges
            if charge.kind != "discount"
        ]
        fee_total = sum((charge.amount for charge in fees), ZERO)
        taxable_amount = discounted_subtotal + fee_total
        tax_amount = cents(taxable_amount * tax_rate / 100)
        total = taxable_amount + tax_amount
        if subtotal > MAX_QUOTE_TOTAL or total > MAX_QUOTE_TOTAL:
            raise QuoteCalculationError("The pricing exceeds the maximum quote amount.")

        return QuotePricing(
            currency=currency,
            line_items=items,
            charges=discounts + fees,
            subtotal=subtotal,
            discount_total=discount_total,
            discounted_subtotal=discounted_subtotal,
            fee_total=fee_total,
            taxable_amount=taxable_amount,
            tax_rate=tax_rate,
            tax_amount=tax_amount,
            total=total,
        )


def pricing_revision(pricing: QuotePricing) -> str:
    """Compare complete previews without distinguishing equivalent decimal strings."""

    def encode(value: object) -> str:
        if isinstance(value, Decimal):
            if not value:
                return "0"
            representation = format(value, "f")
            return (
                representation.rstrip("0").rstrip(".") if "." in representation else representation
            )
        return str(value)

    serialized = json.dumps(pricing.model_dump(), default=encode, sort_keys=True)
    return sha256(serialized.encode()).hexdigest()
