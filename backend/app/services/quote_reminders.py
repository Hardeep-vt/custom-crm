import ssl
from datetime import UTC, date, datetime, timedelta
from email.message import EmailMessage
from smtplib import SMTP_SSL, SMTPException, SMTPServerDisconnected
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.models import Notification, User
from app.models.quote_draft import QuoteDraft
from app.models.quote_setting import QuoteSetting
from app.quote_reminder_schemas import EmailStatus, QuoteReminderSettings, ReminderKind

SETTINGS_FEATURE = "quote_reminder_policy"
HISTORY_FEATURE = "quote_reminder_history"


def email_configured(settings: Settings) -> bool:
    return bool(
        settings.quote_reminder_smtp_host
        and settings.quote_reminder_smtp_from
        and (
            bool(settings.quote_reminder_smtp_username)
            == bool(settings.quote_reminder_smtp_password)
        )
    )


def load_reminder_settings(db: Session) -> QuoteReminderSettings:
    data = db.scalar(
        select(QuoteSetting.data).where(
            QuoteSetting.feature == SETTINGS_FEATURE,
            QuoteSetting.key == "default",
        )
    )
    return QuoteReminderSettings.model_validate(data or {})


def save_reminder_settings(db: Session, policy: QuoteReminderSettings) -> None:
    data = policy.model_dump(mode="json")
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    db.execute(
        insert(QuoteSetting)
        .values(feature=SETTINGS_FEATURE, key="default", data=data)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": data, "updated_at": datetime.now(UTC)},
        )
    )
    db.commit()


def eligible(quote: QuoteDraft, kind: ReminderKind, today: date) -> bool:
    if quote.quote_date > today or quote.expiry_date < today or not quote.number:
        return False
    if kind == "expiry":
        return quote.status in {"issued", "sent"} and today < quote.expiry_date
    return quote.status == "sent" and bool(quote.details.get("sent_at"))


def latest_due_day(days: list[int], anchor: date, today: date, *, direction: int) -> date | None:
    return max(
        (day for delay in days if (day := anchor + timedelta(days=delay * direction)) <= today),
        default=None,
    )


def schedule_quote_reminders(db: Session, current: datetime) -> int:
    policy = load_reminder_settings(db)
    if not policy.enabled or not (policy.expiry_enabled or policy.response_enabled):
        return 0
    today = current.date()
    configured = email_configured(get_settings())
    email_status: EmailStatus = (
        ("queued" if configured else "not_configured") if policy.email_enabled else "disabled"
    )
    expiry_window = today + timedelta(days=max(policy.expiry_days))
    quotes = db.execute(
        select(QuoteDraft, User)
        .join(User, QuoteDraft.owner_id == User.id)
        .where(
            QuoteDraft.expiry_date >= today,
            QuoteDraft.quote_date <= today,
            User.is_active.is_(True),
            (QuoteDraft.status == "sent")
            | ((QuoteDraft.status == "issued") & (QuoteDraft.expiry_date <= expiry_window)),
        )
        .with_for_update(of=QuoteDraft, skip_locked=True)
    )
    count = 0
    for quote, owner in quotes:
        due: list[tuple[ReminderKind, date]] = []
        if policy.expiry_enabled and eligible(quote, "expiry", today):
            day = latest_due_day(policy.expiry_days, quote.expiry_date, today, direction=-1)
            if day and quote.quote_date <= day:
                due.append(("expiry", day))
            elif day:
                # A quote may be created after its first configured lead time.
                due.append(("expiry", quote.quote_date))
        if policy.response_enabled and eligible(quote, "response", today):
            sent_day = datetime.fromisoformat(quote.details["sent_at"]).date()
            day = latest_due_day(policy.response_days, sent_day, today, direction=1)
            if day:
                due.append(("response", day))
        for kind, day in due:
            count += persist_reminder(db, quote, owner, kind, day, policy, email_status, current)
    return count


def persist_reminder(
    db: Session,
    quote: QuoteDraft,
    owner: User,
    kind: ReminderKind,
    day: date,
    policy: QuoteReminderSettings,
    email_status: EmailStatus,
    current: datetime,
) -> bool:
    # The existing feature/key uniqueness constraint arbitrates overlapping scheduler runs.
    key = str(uuid5(NAMESPACE_URL, f"crm-quote-reminder:{quote.id}:{kind}:{day.isoformat()}"))
    template = policy.expiry_template if kind == "expiry" else policy.response_template
    parameters = {
        "quote_title": quote.title,
        "quote_number": quote.number,
        "expiry_date": quote.expiry_date.isoformat(),
        "owner_name": owner.name,
    }
    subject = " ".join(template.subject.format_map(parameters).splitlines())
    body = template.body.format_map(parameters)
    data = {
        "quote_id": str(quote.id),
        "quote_number": quote.number,
        "kind": kind,
        "scheduled_for": day.isoformat(),
        "subject": subject,
        "body": body,
        "email_status": email_status,
        "owner_id": str(owner.id),
    }
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    created = db.scalar(
        insert(QuoteSetting)
        .values(
            feature=HISTORY_FEATURE,
            key=key,
            data=data,
            created_at=current,
            updated_at=current,
        )
        .on_conflict_do_nothing(index_elements=[QuoteSetting.feature, QuoteSetting.key])
        .returning(QuoteSetting.id)
    )
    if created is None:
        return False
    db.add(
        Notification(
            user_id=owner.id,
            kind=f"quote_{kind}_reminder",
            title=subject[:200],
            body=body,
            link_url=f"/quotes/drafts/{quote.id}",
            company_id=quote.company_id,
            deal_id=quote.deal_id,
            dedupe_key=f"quote-reminder:{key}",
            created_at=current,
        )
    )
    return True


def send_email(
    settings: Settings,
    recipient: str,
    subject: str,
    body: str,
    *,
    pdf: bytes | None = None,
    filename: str = "quotation.pdf",
) -> EmailStatus:
    message = EmailMessage()
    result: EmailStatus | None = None
    try:
        message["From"] = settings.quote_reminder_smtp_from
        message["To"] = recipient
        message["Subject"] = subject
        message.set_content(body)
        if pdf is not None:
            message.add_attachment(pdf, maintype="application", subtype="pdf", filename=filename)
        with SMTP_SSL(
            settings.quote_reminder_smtp_host,
            settings.quote_reminder_smtp_port,
            timeout=5,
            context=ssl.create_default_context(),
        ) as smtp:
            if settings.quote_reminder_smtp_username and settings.quote_reminder_smtp_password:
                smtp.login(
                    settings.quote_reminder_smtp_username,
                    settings.quote_reminder_smtp_password.get_secret_value(),
                )
            try:
                refused = smtp.send_message(message)
            except (SMTPServerDisconnected, OSError):
                result = "uncertain"
            else:
                result = "failed" if refused else "sent"
    except (SMTPException, OSError, ValueError):
        return result or "failed"
    return result or "failed"


def deliver_quote_reminder_emails(db: Session, current: datetime) -> int:
    settings = get_settings()
    policy = load_reminder_settings(db)
    interrupted = db.scalars(
        select(QuoteSetting)
        .where(
            QuoteSetting.feature == HISTORY_FEATURE,
            QuoteSetting.data["email_status"].as_string() == "sending",
            QuoteSetting.updated_at < current - timedelta(minutes=15),
        )
        .with_for_update(skip_locked=True)
    )
    for entry in interrupted:
        entry.data = {**entry.data, "email_status": "uncertain"}
    db.commit()
    ids = list(
        db.scalars(
            select(QuoteSetting.id)
            .where(
                QuoteSetting.feature == HISTORY_FEATURE,
                QuoteSetting.data["email_status"].as_string() == "queued",
            )
            .order_by(QuoteSetting.created_at, QuoteSetting.id)
            .limit(10)
        )
    )
    count = 0
    for entry_id in ids:
        entry = db.scalar(
            select(QuoteSetting)
            .where(
                QuoteSetting.id == entry_id,
                QuoteSetting.data["email_status"].as_string() == "queued",
            )
            .with_for_update(skip_locked=True)
        )
        if entry is None:
            continue
        data = entry.data
        quote = db.get(QuoteDraft, UUID(data["quote_id"]))
        owner = db.get(User, UUID(data["owner_id"]))
        kind = data["kind"]
        kind_enabled = policy.expiry_enabled if kind == "expiry" else policy.response_enabled
        if (
            not policy.enabled
            or not policy.email_enabled
            or not kind_enabled
            or quote is None
            or owner is None
            or not owner.is_active
            or quote.owner_id != owner.id
            or not eligible(quote, kind, current.date())
        ):
            entry.data = {**data, "email_status": "cancelled"}
            db.commit()
            continue
        if not email_configured(settings):
            entry.data = {**data, "email_status": "not_configured"}
            db.commit()
            continue
        entry.data = {**data, "email_status": "sending"}
        db.commit()
        # Persist the claim before SMTP so a possibly accepted message cannot be replayed.
        result = send_email(settings, owner.email, data["subject"], data["body"])
        entry.data = {**data, "email_status": result}
        db.commit()
        count += result == "sent"
    return count


def run_quote_reminders(db: Session, current: datetime) -> tuple[int, int]:
    count = schedule_quote_reminders(db, current)
    db.commit()
    return count, deliver_quote_reminder_emails(db, current)
