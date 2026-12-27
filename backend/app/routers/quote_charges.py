from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_charge_schemas import ChargeInput, ChargeRecord, QuoteCurrency
from app.quote_terms_schemas import Activation
from app.security import current_user, require_lead
from app.services.quote_charges import CHARGES, available_charges, charge_record, list_charges
from app.services.quote_terms import find_setting

router = APIRouter(prefix="/api/quote-charges", tags=["quote-charges"])
Db = Annotated[Session, Depends(get_db)]
MANAGERS = [Depends(require_lead)]


@router.get("/options", dependencies=[Depends(current_user)])
def charge_options(db: Db, currency: QuoteCurrency = "USD") -> list[ChargeRecord]:
    return available_charges(db, currency)


@router.get("", dependencies=MANAGERS)
def get_charges(db: Db) -> list[ChargeRecord]:
    return list_charges(db)


@router.post("", status_code=201, dependencies=MANAGERS)
def create_charge(payload: ChargeInput, db: Db) -> ChargeRecord:
    record = QuoteSetting(
        feature=CHARGES,
        key=str(uuid4()),
        data={**payload.model_dump(mode="json"), "active": True},
    )
    db.add(record)
    db.commit()
    return charge_record(record)


@router.put("/{charge_id}", dependencies=MANAGERS)
def update_charge(charge_id: UUID, payload: ChargeInput, db: Db) -> ChargeRecord:
    record = find_setting(db, CHARGES, charge_id, lock=True)
    record.data = {**payload.model_dump(mode="json"), "active": record.data.get("active", True)}
    db.commit()
    return charge_record(record)


@router.put("/{charge_id}/active", dependencies=MANAGERS)
def activate_charge(charge_id: UUID, payload: Activation, db: Db) -> ChargeRecord:
    record = find_setting(db, CHARGES, charge_id, lock=True)
    record.data = {**record.data, "active": payload.active}
    db.commit()
    return charge_record(record)
