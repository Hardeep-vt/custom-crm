from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.models.quote_setting import QuoteSetting
from app.quote_catalogue_schemas import (
    CatalogueItem,
    CatalogueItemInput,
    CatalogueKind,
    CataloguePage,
)
from app.quote_charge_schemas import QuoteCurrency
from app.quote_terms_schemas import Activation
from app.security import current_user, require_lead
from app.services.quote_catalogue import FEATURE, catalogue_item, catalogue_key, save_catalogue_item
from app.services.quote_terms import find_setting

router = APIRouter(prefix="/api/quote-catalogue", tags=["quote-catalogue"])
Db = Annotated[Session, Depends(get_db)]
Current = Annotated[User, Depends(current_user)]
MANAGERS = [Depends(require_lead)]


@router.get("")
def list_catalogue(
    db: Db,
    user: Current,
    q: Annotated[str | None, Query(max_length=200)] = None,
    kind: CatalogueKind | None = None,
    currency: QuoteCurrency | None = None,
    active: bool | None = None,
    offset: Annotated[int, Query(ge=0, le=2_147_483_647)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> CataloguePage:
    data = QuoteSetting.data
    query = select(QuoteSetting).where(QuoteSetting.feature == FEATURE)
    if user.role != "lead":
        query = query.where(data["active"].as_boolean().is_(True))
    if active is not None:
        query = query.where(data["active"].as_boolean().is_(active))
    if kind:
        query = query.where(data["kind"].as_string() == kind)
    if currency:
        query = query.where(data["currency"].as_string() == currency)
    if q and (term := q.strip()):
        query = query.where(
            or_(
                data["name"].as_string().icontains(term, autoescape=True),
                data["sku"].as_string().icontains(term, autoescape=True),
                data["description"].as_string().icontains(term, autoescape=True),
            )
        )
    total = db.scalar(query.with_only_columns(func.count(), maintain_column_froms=True)) or 0
    rows = db.scalars(
        query.order_by(func.lower(data["name"].as_string()), QuoteSetting.id)
        .offset(offset)
        .limit(limit)
    )
    return CataloguePage(items=[catalogue_item(row) for row in rows], total=total)


@router.post("", status_code=201, dependencies=MANAGERS)
def create_item(payload: CatalogueItemInput, db: Db) -> CatalogueItem:
    item_id = uuid4()
    record = QuoteSetting(
        id=item_id,
        feature=FEATURE,
        key=catalogue_key(item_id, payload.sku),
        data={**payload.model_dump(mode="json"), "active": True},
    )
    db.add(record)
    return save_catalogue_item(db, record)


@router.put("/{item_id}", dependencies=MANAGERS)
def update_item(item_id: UUID, payload: CatalogueItemInput, db: Db) -> CatalogueItem:
    record = find_setting(db, FEATURE, item_id, lock=True)
    record.key = catalogue_key(item_id, payload.sku)
    record.data = {**payload.model_dump(mode="json"), "active": record.data["active"]}
    return save_catalogue_item(db, record)


@router.put("/{item_id}/active", dependencies=MANAGERS)
def activate_item(item_id: UUID, payload: Activation, db: Db) -> CatalogueItem:
    record = find_setting(db, FEATURE, item_id, lock=True)
    record.data = {**record.data, "active": payload.active}
    db.commit()
    return catalogue_item(record)
