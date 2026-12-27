from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_extra_field_schemas import ExtraFieldDefinition, ExtraFieldInput
from app.security import current_user, require_lead
from app.services.quote_extra_fields import EXTRA_FIELDS, extra_field_definition, list_extra_fields
from app.services.quote_terms import find_setting

router = APIRouter(prefix="/api/quote-extra-fields", tags=["quote-extra-fields"])
Db = Annotated[Session, Depends(get_db)]
MANAGERS = [Depends(require_lead)]


@router.get("/options", dependencies=[Depends(current_user)])
def get_active_extra_fields(db: Db) -> list[ExtraFieldDefinition]:
    return list_extra_fields(db, active_only=True)


@router.get("", dependencies=MANAGERS)
def get_extra_fields(db: Db) -> list[ExtraFieldDefinition]:
    return list_extra_fields(db)


@router.post("", status_code=201, dependencies=MANAGERS)
def create_extra_field(payload: ExtraFieldInput, db: Db) -> ExtraFieldDefinition:
    record = QuoteSetting(
        feature=EXTRA_FIELDS, key=str(uuid4()), data=payload.model_dump(mode="json")
    )
    db.add(record)
    db.commit()
    return extra_field_definition(record)


@router.put("/{field_id}", dependencies=MANAGERS)
def update_extra_field(field_id: UUID, payload: ExtraFieldInput, db: Db) -> ExtraFieldDefinition:
    record = find_setting(db, EXTRA_FIELDS, field_id, lock=True)
    record.data = payload.model_dump(mode="json")
    db.commit()
    return extra_field_definition(record)
