from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.config import get_settings
from app.models import Notification, QuoteDraft, User
from app.quote_reminder_schemas import QuoteReminderSettings
from app.services import quote_reminders
from app.services.notifications import run_scheduled_reminders

PATH = "/api/quote-reminders"


def quote_for_reminder(
    db,
    company,
    *,
    status,
    expires,
    now,
    number="QT-TEST",
    sent_at=None,
):
    owner = db.scalar(select(User).where(User.email == "rep@templates.test"))
    quote = QuoteDraft(
        owner_id=owner.id,
        company_id=UUID(company),
        title="Example proposal",
        number=number,
        quote_date=now.date() - timedelta(days=10),
        expiry_date=expires,
        status=status,
        details={"kind": "mixed", **({"sent_at": sent_at.isoformat()} if sent_at else {})},
    )
    db.add(quote)
    db.commit()
    return quote


def test_scheduling_catch_up_expiry_and_duplicate_prevention(
    template_client, db_session, monkeypatch
):
    client, auth, company = template_client
    now = datetime(2027, 2, 10, 12, tzinfo=UTC)
    quote = quote_for_reminder(
        db_session, company, status="issued", expires=now.date() + timedelta(days=1), now=now
    )
    quote_for_reminder(
        db_session,
        company,
        status="draft",
        now=now,
        expires=now.date() + timedelta(days=1),
        number="QT-DRAFT",
    )
    quote_for_reminder(
        db_session,
        company,
        status="issued",
        now=now,
        expires=now.date() - timedelta(days=1),
        number="QT-EXPIRED",
    )
    quote_for_reminder(
        db_session,
        company,
        status="responded",
        now=now,
        expires=now.date() + timedelta(days=1),
        number="QT-RESPONDED",
    )
    monkeypatch.setattr(quote_reminders, "email_configured", lambda _: False)
    assert run_scheduled_reminders(db_session, now=now)["quote_reminder_created"] == 0
    saved = client.put(
        PATH,
        headers=auth["lead"],
        json={
            "enabled": True,
            "email_enabled": True,
            "expiry_days": [3, 1],
            "expiry_template": {
                "subject": "{quote_number} due soon",
                "body": "Expires {expiry_date}.",
            },
        },
    )
    assert saved.status_code == 200, saved.text
    first = run_scheduled_reminders(db_session, now=now)
    assert first["quote_reminder_created"] == 1 and first["quote_reminder_email_sent"] == 0
    assert (
        run_scheduled_reminders(db_session, now=now + timedelta(hours=1))["quote_reminder_created"]
        == 0
    )
    assert (
        run_scheduled_reminders(db_session, now=now + timedelta(days=1))["quote_reminder_created"]
        == 0
    )
    history = client.get(PATH + "/history", headers=auth["lead"]).json()
    assert len(history) == 1
    assert history[0]["quote_id"] == str(quote.id)
    assert history[0]["scheduled_for"] == now.date().isoformat()
    assert history[0]["email_status"] == "not_configured"
    assert history[0]["subject"] == "QT-TEST due soon"
    alerts = db_session.scalars(
        select(Notification).where(
            Notification.kind == "quote_expiry_reminder",
        )
    ).all()
    assert len(alerts) == 1 and alerts[0].link_url == f"/quotes/drafts/{quote.id}"


def test_mark_sent_response_intervals_and_stop_after_response(template_client, db_session):
    client, auth, company = template_client
    response = client.post("/api/quote-drafts", headers=auth["rep"], json=default_payload(company))
    assert response.status_code == 201, response.text
    key = response.json()["id"]
    uri = f"/api/quote-drafts/{key}"
    assert client.post(uri + "/issue", headers=auth["rep"]).status_code == 200
    assert (
        client.put(
            PATH,
            headers=auth["lead"],
            json={
                "enabled": True,
                "expiry_enabled": False,
                "response_days": [2, 4, 6],
            },
        ).status_code
        == 200
    )
    now = datetime.now(UTC)
    assert (
        run_scheduled_reminders(db_session, now=now + timedelta(days=2))["quote_reminder_created"]
        == 0
    )
    assert client.post(uri + "/mark-sent", headers=auth["other"]).status_code == 404
    sent = client.post(uri + "/mark-sent", headers=auth["rep"])
    assert sent.status_code == 200 and sent.json()["status"] == "sent"
    sent_at = db_session.get(QuoteDraft, UUID(key)).details["sent_at"]
    assert client.post(uri + "/mark-sent", headers=auth["rep"]).status_code == 200
    db_session.expire_all()
    assert db_session.get(QuoteDraft, UUID(key)).details["sent_at"] == sent_at
    anchor = datetime.fromisoformat(sent_at)
    assert (
        run_scheduled_reminders(db_session, now=anchor + timedelta(days=1))[
            "quote_reminder_created"
        ]
        == 0
    )
    for days, count in ((2, 1), (2, 0), (4, 1), (4, 0)):
        assert (
            run_scheduled_reminders(db_session, now=anchor + timedelta(days=days))[
                "quote_reminder_created"
            ]
            == count
        )
    response = client.post(uri + "/mark-responded", headers=auth["rep"])
    assert response.status_code == 200 and response.json()["status"] == "responded"
    db_session.expire_all()
    assert (
        run_scheduled_reminders(db_session, now=anchor + timedelta(days=6))[
            "quote_reminder_created"
        ]
        == 0
    )
    history = client.get(PATH + "/history", headers=auth["lead"]).json()
    assert len(history) == 2
    assert all(
        entry["kind"] == "response" and entry["email_status"] == "disabled" for entry in history
    )


def test_durable_email_claim_and_no_retry_for_uncertain_delivery(
    template_client, db_session, monkeypatch
):
    client, auth, company = template_client
    now = datetime(2027, 2, 10, 12, tzinfo=UTC)
    quote_for_reminder(
        db_session, company, status="issued", expires=now.date() + timedelta(days=1), now=now
    )
    quote_for_reminder(
        db_session,
        company,
        status="issued",
        expires=now.date() + timedelta(days=1),
        now=now,
        number="QT-SECOND",
    )
    settings = get_settings().model_copy(
        update={
            "quote_reminder_smtp_host": "smtp.test",
            "quote_reminder_smtp_from": "crm@example.test",
        }
    )
    monkeypatch.setattr(quote_reminders, "get_settings", lambda: settings)
    calls = []

    def fake_send(_settings, recipient, subject, body):
        calls.append((recipient, subject, body))
        return "sent" if len(calls) == 1 else "uncertain"

    monkeypatch.setattr(quote_reminders, "send_email", fake_send)
    quote_reminders.save_reminder_settings(
        db_session,
        QuoteReminderSettings(
            enabled=True,
            email_enabled=True,
            expiry_days=[1],
        ),
    )
    assert quote_reminders.schedule_quote_reminders(db_session, now) == 2
    db_session.commit()
    assert calls == []
    assert quote_reminders.deliver_quote_reminder_emails(db_session, now) == 1
    assert quote_reminders.run_quote_reminders(db_session, now + timedelta(hours=1)) == (0, 0)
    assert len(calls) == 2 and all(entry[0] == "rep@templates.test" for entry in calls)
    history = client.get(PATH + "/history", headers=auth["lead"]).json()
    assert {entry["email_status"] for entry in history} == {"sent", "uncertain"}


def test_permissions_and_validation(template_client):
    client, auth, _ = template_client
    assert client.get(PATH).status_code == 401
    assert client.put(PATH, headers=auth["rep"], json={}).status_code == 403
    assert client.get(PATH + "/history", headers=auth["rep"]).status_code == 403
    assert client.post(PATH + "/run", headers=auth["rep"]).status_code == 403
    for invalid in [
        {"expiry_days": [1, 1]},
        {"expiry_days": [0]},
        {"response_template": {"subject": "Hello {quote_title.__class__}", "body": "Message"}},
        {"expiry_template": {"subject": "Hi\nNew header", "body": "Message"}},
    ]:
        assert client.put(PATH, headers=auth["lead"], json=invalid).status_code == 422
