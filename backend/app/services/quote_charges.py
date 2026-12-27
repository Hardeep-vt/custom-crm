from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_charge_schemas import (
    ChargeRecord,
    QuoteCurrency,
    QuotePricing,
    QuotePricingInput,
)
from app.services.quote_calculation import QuoteCalculationError, price_quote
from app.services.quote_catalogue import resolve_catalogue_lines

CHARGES = "charges"


def charge_record(record: QuoteSetting) -> ChargeRecord:
    data = record.data
    legacy_kinds = {"Shipping": "shipping", "Handling": "handling", "Discount": "discount"}
    return ChargeRecord(
        id=record.id,
        name=data["name"],
        kind=data.get("kind", legacy_kinds.get(data.get("type"), "service")),
        method=data["method"].lower(),
        value=data["value"],
        currency=data.get("currency", "USD"),
        mandatory=data.get("mandatory", False),
        active=data.get("active", True),
    )


def list_charges(db: Session) -> list[ChargeRecord]:
    query = (
        select(QuoteSetting)
        .where(QuoteSetting.feature == CHARGES)
        .order_by(
            func.lower(QuoteSetting.data["name"].as_string()),
            QuoteSetting.id,
        )
    )
    return [charge_record(record) for record in db.scalars(query)]


def available_charges(db: Session, currency: QuoteCurrency) -> list[ChargeRecord]:
    return [
        charge
        for charge in list_charges(db)
        if charge.active and (charge.method == "percentage" or charge.currency == currency)
    ]


def calculate_pricing(
    db: Session, payload: QuotePricingInput, kind: str | None = None
) -> QuotePricing:
    """Resolve current settings before applying the quote calculation rules."""
    available = available_charges(db, payload.currency)
    eligible_ids = {charge.id for charge in available}
    selected = set(payload.charge_ids)
    if selected - eligible_ids:
        raise HTTPException(422, "Select active charges available in the quote currency.")
    charges = [charge for charge in available if charge.mandatory or charge.id in selected]
    lines = resolve_catalogue_lines(db, payload.line_items, payload.currency, kind)
    try:
        return price_quote(payload.currency, lines, charges, payload.tax_rate)
    except QuoteCalculationError as exc:
        raise HTTPException(422, str(exc)) from exc
