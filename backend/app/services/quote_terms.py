from datetime import date
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select, true
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_terms_schemas import TERM_FIELDS, AgreementRecord, TermsSnapshot

TERMS = "terms"
TERMS_DEFAULT = "terms_default"
AGREEMENTS = "company_msa"


def find_setting(db: Session, feature: str, key: UUID, *, lock: bool = False) -> QuoteSetting:
    query = select(QuoteSetting).where(QuoteSetting.feature == feature, QuoteSetting.id == key)
    record = db.scalar(query.with_for_update() if lock else query)
    if record is None:
        raise HTTPException(404, "Setting not found.")
    return record


def default_terms(db: Session, *, lock: bool = False) -> QuoteSetting | None:
    query = select(QuoteSetting).where(
        QuoteSetting.feature == TERMS_DEFAULT,
        QuoteSetting.key == "default",
    )
    return db.scalar(query.with_for_update() if lock else query)


def terms_snapshot(record: QuoteSetting) -> TermsSnapshot:
    return TermsSnapshot(
        id=record.id,
        name=record.data["name"],
        **{field: record.data.get(field, "") for field in TERM_FIELDS},
    )


def terms_rows(db: Session, *, active_only: bool = False) -> list[QuoteSetting]:
    query = select(QuoteSetting).where(QuoteSetting.feature == TERMS)
    if active_only:
        query = query.where(
            func.coalesce(
                QuoteSetting.data["active"].as_boolean(),
                true(),
            ).is_(True)
        )
    return list(
        db.scalars(
            query.order_by(func.lower(QuoteSetting.data["name"].as_string()), QuoteSetting.id)
        )
    )


def resolve_terms(db: Session, selected: list[UUID] | None) -> list[dict]:
    if selected is None:
        default = default_terms(db)
        selected = [UUID(default.data["id"])] if default and default.data["id"] else []
    snapshots = []
    for key in dict.fromkeys(selected):
        record = find_setting(db, TERMS, key)
        if not record.data.get("active", True):
            raise HTTPException(422, f"Terms '{record.data['name']}' are inactive.")
        snapshots.append(terms_snapshot(record).model_dump(mode="json"))
    return snapshots


def agreement_rows(db: Session, company_id: UUID) -> list[QuoteSetting]:
    return list(
        db.scalars(
            select(QuoteSetting)
            .where(
                QuoteSetting.feature == AGREEMENTS,
                QuoteSetting.data["company_id"].as_string() == str(company_id),
            )
            .order_by(
                func.lower(QuoteSetting.data["name"].as_string()),
                QuoteSetting.data["version"].as_integer().desc(),
                QuoteSetting.id,
            )
        )
    )


def available_on(data: dict, quote_date: date) -> bool:
    day = quote_date.isoformat()
    return (
        data["active"]
        and data["effective_date"] <= day
        and (data["expiry_date"] is None or day <= data["expiry_date"])
    )


def agreement_snapshot(
    db: Session,
    version_id: UUID | None,
    company_id: UUID,
    quote_date: date,
) -> dict | None:
    if version_id is None:
        return None
    record = find_setting(db, AGREEMENTS, version_id)
    if record.data["company_id"] != str(company_id) or not available_on(record.data, quote_date):
        raise HTTPException(422, "Choose an active agreement for this company and quote date.")
    return AgreementRecord(id=record.id, **record.data).model_dump(mode="json")
