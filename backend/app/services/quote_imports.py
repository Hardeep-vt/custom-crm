import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Company, QuoteDraft, QuoteSetting
from app.quote_charge_schemas import AppliedCharge, QuotePriceItem, QuotePricing
from app.quote_import_schemas import ImportBatch, ImportIssue, ImportRow, ImportSummary
from app.services.quote_calculation import MAX_QUOTE_TOTAL, ZERO, cents, price_line
from app.services.quote_extra_fields import snapshot_extra_fields

FEATURE = "quotation_import"
KINDS = {
    "mixed": "mixed",
    "products and services": "mixed",
    "product and service": "mixed",
    "product": "product",
    "products": "product",
    "service": "service",
    "services": "service",
}
AMOUNT = re.compile(r"(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?")


@dataclass
class CheckedQuote:
    row: ImportRow
    company_id: UUID
    kind: str
    quote_date: date
    expiry_date: date
    pricing: QuotePricing
    extra_fields: list[dict]


def import_summary(record: QuoteSetting) -> ImportSummary:
    return ImportSummary(
        id=record.id,
        filename=record.data["filename"],
        status=record.data["status"],
        created_at=record.created_at,
        updated_at=record.updated_at,
        row_count=record.data.get("row_count", 0),
        imported_count=len(record.data.get("quotes", [])),
        error=record.data.get("error"),
    )


def import_batch(record: QuoteSetting, issues: list[ImportIssue] | None = None) -> ImportBatch:
    return ImportBatch(
        **import_summary(record).model_dump(),
        rows=record.data.get("rows", []),
        warnings=record.data.get("warnings", []),
        quotes=record.data.get("quotes", []),
        text_excerpt=record.data.get("text_excerpt"),
        issues=issues or [],
    )


def match_company_names(db: Session, rows: list[ImportRow]) -> None:
    names = {row.company_name.lower() for row in rows if row.company_name}
    if not names:
        return
    matches: dict[str, list[Company]] = {}
    for company in db.scalars(
        select(Company).where(Company.archived_at.is_(None), func.lower(Company.name).in_(names))
    ):
        matches.setdefault(company.name.lower(), []).append(company)
    for row in rows:
        candidates = matches.get(row.company_name.lower(), [])
        if len(candidates) == 1:
            row.company_id = candidates[0].id


def money(value: str, label: str, *, optional: bool = False) -> Decimal:
    if not value and optional:
        return ZERO
    if len(value) > 30 or not AMOUNT.fullmatch(value):
        raise ValueError(f"Enter {label} as a nonnegative amount with up to two decimal places.")
    amount = Decimal(value.replace(",", ""))
    if amount > MAX_QUOTE_TOTAL:
        raise ValueError(f"The {label} exceeds the maximum quote amount.")
    return cents(amount)


def iso_date(value: str, label: str) -> date:
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() == value:
            return parsed
    except ValueError:
        pass
    raise ValueError(f"Enter a valid {label} in YYYY-MM-DD format.")


def imported_pricing(row: ImportRow) -> QuotePricing:
    currency = row.currency.upper()
    if not re.fullmatch("[A-Z]{3}", currency):
        raise ValueError("Enter a three-letter currency code.")
    total = money(row.total, "total")
    discount = money(row.discount, "discount", optional=True)
    fees = money(row.fees, "fees", optional=True)
    tax = money(row.tax, "tax", optional=True)
    items = []
    for index, value in enumerate(row.items, 1):
        try:
            item = QuotePriceItem(
                description=value.description, quantity=value.quantity, unit_price=value.unit_price
            )
        except ValidationError as exc:
            raise ValueError(f"Line item {index}: {exc.errors()[0]['msg']}.") from exc
        items.append(price_line(item))
    item_subtotal = sum((item.amount for item in items), ZERO)
    if row.subtotal:
        subtotal = money(row.subtotal, "subtotal")
    else:
        subtotal = item_subtotal if items else total + discount - fees - tax
    if items and item_subtotal != subtotal:
        raise ValueError("The line item amounts do not add up to the subtotal.")
    if (
        discount > subtotal
        or subtotal > MAX_QUOTE_TOTAL
        or subtotal - discount + fees + tax != total
    ):
        raise ValueError(
            "Check the pricing. Subtotal minus discount plus fees and tax must equal total."
        )
    taxable_amount = subtotal - discount + fees
    if tax and not taxable_amount:
        raise ValueError("Tax requires a positive taxable amount.")
    charges = []
    if discount:
        charges.append(
            AppliedCharge(
                id=uuid4(),
                name="Imported discount",
                kind="discount",
                method="fixed",
                value=discount,
                currency=currency,
                active=True,
                amount=-discount,
            )
        )
    if fees:
        charges.append(
            AppliedCharge(
                id=uuid4(),
                name="Imported fees",
                kind="service",
                method="fixed",
                value=fees,
                currency=currency,
                active=True,
                amount=fees,
            )
        )
    return QuotePricing(
        currency=currency,
        line_items=items,
        charges=charges,
        subtotal=subtotal,
        discount_total=discount,
        discounted_subtotal=subtotal - discount,
        fee_total=fees,
        taxable_amount=taxable_amount,
        tax_rate=cents(tax * 100 / taxable_amount) if taxable_amount else ZERO,
        tax_amount=tax,
        total=total,
    )


def duplicate(db: Session, quote: CheckedQuote) -> bool:
    row = quote.row
    matching_record = (
        (func.lower(QuoteDraft.title) == row.title.lower())
        & (QuoteDraft.quote_date == quote.quote_date)
        & (QuoteDraft.currency == quote.pricing.currency)
        & (QuoteDraft.total == quote.pricing.total)
    )
    if row.source_number:
        ref = row.source_number.lower()
        imported_reference = QuoteDraft.details["import_source"]["reference_key"].as_string()
        matching_record = or_(
            matching_record & or_(imported_reference.is_(None), imported_reference == ""),
            func.lower(QuoteDraft.number) == ref,
            imported_reference == ref,
        )
    return (
        db.scalar(
            select(QuoteDraft.id)
            .where(QuoteDraft.company_id == quote.company_id, matching_record)
            .limit(1)
        )
        is not None
    )


def review_rows(db: Session, rows: list[ImportRow]) -> tuple[list[CheckedQuote], list[ImportIssue]]:
    checked = []
    issues = []
    references: set[tuple[UUID, str]] = set()
    signatures: dict[tuple[UUID, str, date, str, Decimal], set[str]] = {}
    for row in rows:
        try:
            if not row.title or len(row.title) > 200:
                raise ValueError("Enter a quote title of up to 200 characters.")
            if len(row.source_number) > 120:
                raise ValueError("Use at most 120 characters for the source quote number.")
            company = db.get(Company, row.company_id) if row.company_id else None
            if company is None or company.archived_at is not None:
                raise ValueError("Select an active CRM company.")
            kind = KINDS.get(row.kind.lower())
            if not kind:
                raise ValueError("Choose a quotation type.")
            quote_date = iso_date(row.quote_date, "quote date")
            expiry_date = iso_date(row.expiry_date, "expiry date")
            if expiry_date < quote_date:
                raise ValueError("Expiry cannot be before the quote date.")
            pricing = imported_pricing(row)
            extra_fields = snapshot_extra_fields(db, row.extra_field_values)
            result = CheckedQuote(
                row, company.id, kind, quote_date, expiry_date, pricing, extra_fields
            )
        except (ValueError, HTTPException) as exc:
            issues.append(
                ImportIssue(
                    row=row.row, message=str(exc.detail if isinstance(exc, HTTPException) else exc)
                )
            )
            continue
        ref = (company.id, row.source_number.lower())
        signature = (company.id, row.title.lower(), quote_date, pricing.currency, pricing.total)
        matching_refs = signatures.get(signature, set())
        if ref in references or (matching_refs and (not ref[1] or "" in matching_refs)):
            issues.append(
                ImportIssue(
                    row=row.row, message="This matches another selected row.", duplicate=True
                )
            )
            continue
        if duplicate(db, result):
            issues.append(
                ImportIssue(
                    row=row.row,
                    message="A matching quote already exists for this company.",
                    duplicate=True,
                )
            )
            continue
        if row.source_number:
            references.add(ref)
        signatures.setdefault(signature, set()).add(ref[1])
        checked.append(result)
    return checked, issues
