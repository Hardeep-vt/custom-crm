from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.quote_setting import QuoteSetting
from app.quote_bank_schemas import BankAccountInput, BankAccountOption, BankPaymentInstructions
from app.quote_charge_schemas import QuoteCurrency
from app.services.quote_terms import find_setting

ACCOUNTS = "company_bank_account"
DEFAULTS = "company_bank_default"


def account_cipher() -> Fernet:
    key = get_settings().quote_bank_account_key
    if key is None:
        raise HTTPException(503, "Bank account encryption is not configured.")
    try:
        return Fernet(key.get_secret_value())
    except (ValueError, TypeError) as error:
        raise HTTPException(503, "Bank account encryption is not configured correctly.") from error


def account_rows(db: Session, currency: QuoteCurrency | None = None) -> list[QuoteSetting]:
    query = select(QuoteSetting).where(QuoteSetting.feature == ACCOUNTS)
    if currency:
        query = query.where(
            QuoteSetting.data["currency"].as_string() == currency,
            QuoteSetting.data["active"].as_boolean().is_(True),
        )
    return list(
        db.scalars(
            query.order_by(func.lower(QuoteSetting.data["bank"].as_string()), QuoteSetting.id)
        )
    )


def default_account(
    db: Session, currency: QuoteCurrency, *, lock: bool = False
) -> QuoteSetting | None:
    query = select(QuoteSetting).where(
        QuoteSetting.feature == DEFAULTS, QuoteSetting.key == currency
    )
    return db.scalar(query.with_for_update() if lock else query)


def clear_default(db: Session, record: QuoteSetting) -> None:
    default = default_account(db, record.data["currency"], lock=True)
    if default and default.data["id"] == str(record.id):
        default.data = {"id": None}


def prepare_account_data(payload: BankAccountInput, previous: dict | None = None) -> dict:
    if payload.account_number is None:
        if not previous:
            raise HTTPException(422, "Enter an account number.")
        protected = {
            "encrypted_number": previous["encrypted_number"],
            "account_last_four": previous["account_last_four"],
        }
    else:
        number = payload.account_number.get_secret_value()
        protected = {
            "encrypted_number": account_cipher().encrypt(number.encode()).decode(),
            "account_last_four": number[-4:],
        }
    return {
        **payload.model_dump(exclude={"account_number"}),
        **protected,
        "active": previous["active"] if previous else True,
    }


def snapshot_bank_account(
    db: Session, account_id: UUID | None, currency: QuoteCurrency
) -> dict | None:
    if account_id is None:
        return None
    record = find_setting(db, ACCOUNTS, account_id, lock=True)
    if not record.data["active"] or record.data["currency"] != currency:
        raise HTTPException(422, "Choose an active bank account for the quote currency.")
    # Fail before saving a quote if its selected account cannot be exported.
    payment_instructions(record.data)
    return {"id": str(record.id), **record.data}


def masked_account(data: dict | None) -> BankAccountOption | None:
    if not data:
        return None
    return BankAccountOption(
        id=data["id"],
        bank=data["bank"],
        account_last_four=data["account_last_four"],
        currency=data["currency"],
        is_default=False,
    )


def payment_instructions(data: dict) -> BankPaymentInstructions:
    try:
        number = account_cipher().decrypt(data["encrypted_number"].encode()).decode()
    except (InvalidToken, ValueError) as error:
        raise HTTPException(503, "Could not decrypt the selected bank account.") from error
    return BankPaymentInstructions(
        account_number=number,
        **{key: data[key] for key in ("holder", "bank", "branch", "ifsc", "swift", "currency")},
    )
