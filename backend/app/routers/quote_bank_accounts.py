from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_bank_schemas import BankAccountInput, BankAccountOption, BankAccountRecord
from app.quote_charge_schemas import QuoteCurrency
from app.quote_terms_schemas import Activation
from app.security import current_user, require_lead
from app.services.quote_bank_accounts import (
    ACCOUNTS,
    DEFAULTS,
    account_rows,
    clear_default,
    default_account,
    prepare_account_data,
)
from app.services.quote_terms import find_setting

router = APIRouter(prefix="/api/quote-bank-accounts", tags=["quote-bank-accounts"])
Db = Annotated[Session, Depends(get_db)]
MANAGERS = [Depends(require_lead)]


async def read_payload(request: Request) -> BankAccountInput:
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 8192:
            raise HTTPException(413, "The bank account form is too large.")
        raw.extend(chunk)
    try:
        return BankAccountInput.model_validate_json(raw)
    except ValidationError as error:
        raise RequestValidationError(
            error.errors(include_input=False, include_context=False)
        ) from error


AccountBody = Annotated[BankAccountInput, Depends(read_payload)]


def read_account(record: QuoteSetting, default_id: str | None) -> BankAccountRecord:
    return BankAccountRecord(
        id=record.id,
        is_default=default_id == str(record.id),
        **{
            key: record.data[key]
            for key in (
                "holder",
                "bank",
                "branch",
                "ifsc",
                "swift",
                "currency",
                "account_last_four",
                "active",
            )
        },
    )


def default_id_for(db: Session, record: QuoteSetting) -> str | None:
    default = default_account(db, record.data["currency"])
    return default.data["id"] if default else None


@router.get("/options", dependencies=[Depends(current_user)])
def account_options(
    db: Db, response: Response, currency: QuoteCurrency = "USD"
) -> list[BankAccountOption]:
    response.headers["Cache-Control"] = "no-store"
    default = default_account(db, currency)
    options = [
        BankAccountOption(
            id=record.id,
            bank=record.data["bank"],
            currency=currency,
            account_last_four=record.data["account_last_four"],
            is_default=bool(default and default.data["id"] == str(record.id)),
        )
        for record in account_rows(db, currency)
    ]
    return sorted(options, key=lambda option: not option.is_default)


@router.get("", dependencies=MANAGERS)
def list_accounts(db: Db, response: Response) -> list[BankAccountRecord]:
    response.headers["Cache-Control"] = "no-store"
    defaults = {
        record.key: record.data["id"]
        for record in db.scalars(
            select(QuoteSetting).where(QuoteSetting.feature == DEFAULTS),
        )
    }
    return [
        read_account(record, defaults.get(record.data["currency"])) for record in account_rows(db)
    ]


@router.post("", status_code=201, dependencies=MANAGERS)
def create_account(payload: AccountBody, db: Db, response: Response) -> BankAccountRecord:
    response.headers["Cache-Control"] = "no-store"
    record = QuoteSetting(feature=ACCOUNTS, key=str(uuid4()), data=prepare_account_data(payload))
    db.add(record)
    db.commit()
    return read_account(record, None)


@router.put("/{account_id}", dependencies=MANAGERS)
def edit_account(
    account_id: UUID, payload: AccountBody, db: Db, response: Response
) -> BankAccountRecord:
    response.headers["Cache-Control"] = "no-store"
    record = find_setting(db, ACCOUNTS, account_id, lock=True)
    data = prepare_account_data(payload, record.data)
    if data["currency"] != record.data["currency"]:
        clear_default(db, record)
    record.data = data
    db.commit()
    return read_account(record, default_id_for(db, record))


@router.put("/{account_id}/active", dependencies=MANAGERS)
def activate_account(
    account_id: UUID,
    payload: Activation,
    db: Db,
    response: Response,
) -> BankAccountRecord:
    response.headers["Cache-Control"] = "no-store"
    record = find_setting(db, ACCOUNTS, account_id, lock=True)
    if not payload.active:
        clear_default(db, record)
    record.data = {**record.data, "active": payload.active}
    db.commit()
    return read_account(record, default_id_for(db, record))


@router.put("/{account_id}/default", dependencies=MANAGERS)
def choose_default(account_id: UUID, db: Db, response: Response) -> BankAccountRecord:
    response.headers["Cache-Control"] = "no-store"
    record = find_setting(db, ACCOUNTS, account_id, lock=True)
    if not record.data["active"]:
        raise HTTPException(409, "Activate this account before setting it as the default.")
    data = {"id": str(record.id)}
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    db.execute(
        insert(QuoteSetting)
        .values(feature=DEFAULTS, key=record.data["currency"], data=data)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": data, "updated_at": func.now()},
        )
    )
    db.commit()
    return read_account(record, str(record.id))
