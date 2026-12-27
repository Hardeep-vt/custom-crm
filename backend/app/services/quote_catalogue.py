from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_catalogue_schemas import CatalogueItem
from app.quote_charge_schemas import CatalogueQuoteItem, QuoteCurrency, QuotePriceItem

FEATURE = "catalogue"


def catalogue_item(record: QuoteSetting) -> CatalogueItem:
    return CatalogueItem(id=record.id, **record.data)


def save_catalogue_item(db: Session, record: QuoteSetting) -> CatalogueItem:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "This catalogue SKU is already in use.") from exc
    return catalogue_item(record)


def catalogue_key(item_id: UUID, sku: str | None) -> str:
    return f"sku:{sku}" if sku else str(item_id)


def resolve_catalogue_lines(
    db: Session,
    lines: list[QuotePriceItem | CatalogueQuoteItem],
    currency: QuoteCurrency,
    kind: str | None,
) -> list[QuotePriceItem]:
    selected = {line.catalogue_item_id for line in lines if isinstance(line, CatalogueQuoteItem)}
    if not selected:
        return list(lines)
    records = {
        record.id: catalogue_item(record)
        for record in db.scalars(
            select(QuoteSetting)
            .where(QuoteSetting.feature == FEATURE, QuoteSetting.id.in_(selected))
            .order_by(QuoteSetting.id)
            .with_for_update(read=True)
        )
    }
    resolved = []
    for line in lines:
        if not isinstance(line, CatalogueQuoteItem):
            resolved.append(line)
            continue
        item = records.get(line.catalogue_item_id)
        if item is None or not item.active:
            raise HTTPException(422, "Choose an active catalogue item.")
        if item.currency != currency:
            raise HTTPException(
                422, f"{item.name} uses {item.currency}. Choose an item in {currency}."
            )
        if kind in ("product", "service") and item.kind != kind:
            raise HTTPException(422, f"{item.name} does not match this quotation type.")
        if line.unit_price != item.unit_price or line.description != item.name:
            raise HTTPException(
                409, f"{item.name} changed in the catalogue. Remove it and select it again."
            )
        resolved.append(
            QuotePriceItem(
                description=item.name, unit_price=item.unit_price, quantity=line.quantity
            )
        )
    return resolved
