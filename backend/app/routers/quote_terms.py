from datetime import date
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_terms_schemas import (
    Activation,
    AgreementInput,
    AgreementOption,
    AgreementRecord,
    QuoteTermsOptions,
    TermsInput,
    TermsOption,
    TermsRecord,
)
from app.routers.deals import active_company
from app.security import current_user, require_lead
from app.services.quote_terms import (
    AGREEMENTS,
    TERMS,
    TERMS_DEFAULT,
    agreement_rows,
    available_on,
    default_terms,
    find_setting,
    terms_rows,
    terms_snapshot,
)

router = APIRouter(prefix="/api/quote-terms", tags=["quote-terms"])
Db = Annotated[Session, Depends(get_db)]
MANAGERS = [Depends(require_lead)]


def read_terms(record: QuoteSetting, default: QuoteSetting | None) -> TermsRecord:
    return TermsRecord(
        **terms_snapshot(record).model_dump(),
        active=record.data.get("active", True),
        is_default=bool(default and default.data["id"] == str(record.id)),
    )


@router.get("/options", dependencies=[Depends(current_user)])
def quote_terms_options(company_id: UUID, quote_date: date, db: Db) -> QuoteTermsOptions:
    active_company(db, company_id)
    default = default_terms(db)
    agreements: dict[str, AgreementOption] = {}
    for record in agreement_rows(db, company_id):
        data = record.data
        if not available_on(data, quote_date):
            continue
        agreement_id = data["agreement_id"]
        previous = agreements.get(agreement_id)
        if previous is None or data["version"] > previous.version:
            agreements[agreement_id] = AgreementOption(
                id=record.id,
                name=data["name"],
                version=data["version"],
                effective_date=data["effective_date"],
                expiry_date=data["expiry_date"],
            )
    return QuoteTermsOptions(
        terms=[
            TermsOption(
                id=item.id,
                name=item.data["name"],
                is_default=bool(default and default.data["id"] == str(item.id)),
            )
            for item in terms_rows(db, active_only=True)
        ],
        agreements=sorted(agreements.values(), key=lambda item: item.name.casefold()),
    )


@router.get("", dependencies=MANAGERS)
def list_terms(db: Db) -> list[TermsRecord]:
    default = default_terms(db)
    return [read_terms(record, default) for record in terms_rows(db)]


@router.post("", status_code=201, dependencies=MANAGERS)
def create_terms(payload: TermsInput, db: Db) -> TermsRecord:
    record = QuoteSetting(
        feature=TERMS,
        key=str(uuid4()),
        data={**payload.model_dump(), "active": True},
    )
    db.add(record)
    db.commit()
    return read_terms(record, default_terms(db))


@router.put("/sets/{terms_id}", dependencies=MANAGERS)
def edit_terms(terms_id: UUID, payload: TermsInput, db: Db) -> TermsRecord:
    record = find_setting(db, TERMS, terms_id, lock=True)
    record.data = {**payload.model_dump(), "active": record.data.get("active", True)}
    db.commit()
    return read_terms(record, default_terms(db))


@router.put("/sets/{terms_id}/active", dependencies=MANAGERS)
def set_terms_active(terms_id: UUID, payload: Activation, db: Db) -> TermsRecord:
    record = find_setting(db, TERMS, terms_id, lock=True)
    default = default_terms(db, lock=True)
    if not payload.active and default and default.data["id"] == str(record.id):
        default.data = {"id": None}
    record.data = {**record.data, "active": payload.active}
    db.commit()
    return read_terms(record, default)


@router.put("/sets/{terms_id}/default", dependencies=MANAGERS)
def set_terms_default(terms_id: UUID, db: Db) -> TermsRecord:
    record = find_setting(db, TERMS, terms_id, lock=True)
    if not record.data.get("active", True):
        raise HTTPException(409, "Activate these terms before selecting them as the default.")
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    data = {"id": str(record.id)}
    db.execute(
        insert(QuoteSetting)
        .values(feature=TERMS_DEFAULT, key="default", data=data)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": data, "updated_at": func.now()},
        )
    )
    db.commit()
    return read_terms(record, default_terms(db))


@router.get("/agreements", dependencies=MANAGERS)
def list_agreements(company_id: UUID, db: Db) -> list[AgreementRecord]:
    active_company(db, company_id)
    return [AgreementRecord(id=item.id, **item.data) for item in agreement_rows(db, company_id)]


def save_agreement(
    db: Session,
    payload: AgreementInput,
    company_id: UUID,
    agreement_id: UUID,
    version: int,
) -> AgreementRecord:
    record_id = agreement_id if version == 1 else uuid4()
    record = QuoteSetting(
        id=record_id,
        feature=AGREEMENTS,
        key=str(record_id),
        data={
            **payload.model_dump(mode="json"),
            "company_id": str(company_id),
            "agreement_id": str(agreement_id),
            "version": version,
            "active": True,
        },
    )
    db.add(record)
    db.commit()
    return AgreementRecord(id=record.id, **record.data)


@router.post("/agreements", status_code=201, dependencies=MANAGERS)
def create_agreement(company_id: UUID, payload: AgreementInput, db: Db) -> AgreementRecord:
    active_company(db, company_id)
    return save_agreement(db, payload, company_id, uuid4(), 1)


@router.post("/agreements/{agreement_id}/versions", status_code=201, dependencies=MANAGERS)
def add_agreement_version(
    agreement_id: UUID,
    payload: AgreementInput,
    db: Db,
) -> AgreementRecord:
    existing = find_setting(db, AGREEMENTS, agreement_id)
    root_id = UUID(existing.data["agreement_id"])
    root = find_setting(db, AGREEMENTS, root_id, lock=True)
    company_id = UUID(root.data["company_id"])
    active_company(db, company_id)
    version = db.scalar(
        select(func.max(QuoteSetting.data["version"].as_integer())).where(
            QuoteSetting.feature == AGREEMENTS,
            QuoteSetting.data["agreement_id"].as_string() == str(root_id),
        )
    )
    return save_agreement(db, payload, company_id, root_id, version + 1)


@router.put("/agreements/{version_id}/active", dependencies=MANAGERS)
def set_agreement_active(version_id: UUID, payload: Activation, db: Db) -> AgreementRecord:
    record = find_setting(db, AGREEMENTS, version_id, lock=True)
    record.data = {**record.data, "active": payload.active}
    db.commit()
    return AgreementRecord(id=record.id, **record.data)
