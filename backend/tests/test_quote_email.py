from io import BytesIO
from smtplib import SMTPServerDisconnected
from uuid import uuid4

from pypdf import PdfReader
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.config import get_settings
from app.routers import quote_email
from app.services import quote_reminders


def create_quote(client, auth, company, **extra):
    response = client.post(
        "/api/quote-drafts", headers=auth["rep"], json={**default_payload(company), **extra}
    )
    assert response.status_code == 201
    return f"/api/quote-drafts/{response.json()['id']}"


def email_payload(**overrides):
    return {
        "request_id": str(uuid4()),
        "recipient": "buyer@example.test",
        "subject": "Your quote",
        "message": "Please review this quotation.",
        **overrides,
    }


def fake_smtp(monkeypatch, send):
    settings = get_settings().model_copy(
        update={
            "quote_reminder_smtp_host": "smtp.example.test",
            "quote_reminder_smtp_from": "sales@example.test",
            "quote_reminder_smtp_username": None,
            "quote_reminder_smtp_password": None,
        }
    )
    monkeypatch.setattr(quote_email, "get_settings", lambda: settings)

    class SMTP:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def send_message(self, message):
            return send(message)

    monkeypatch.setattr(quote_reminders, "SMTP_SSL", SMTP)


def test_quote_email_attaches_saved_pdf_and_only_sends_once(template_client, monkeypatch):
    client, auth, company = template_client
    messages = []
    fake_smtp(monkeypatch, lambda message: messages.append(message) or {})
    note = client.post(
        "/api/quote-notes",
        headers=auth["lead"],
        json={
            "title": "Internal pricing discussion",
            "content": "Confidential margin",
            "visibility": "internal",
        },
    )
    assert note.status_code == 201
    url = create_quote(
        client,
        auth,
        company,
        title="Workshop quotation",
        note_ids=[note.json()["id"]],
        line_items=[{"description": "Workshop", "quantity": "2", "unit_price": "50"}],
    )
    payload = email_payload()
    assert client.get(url + "/email", headers=auth["other"]).status_code == 404
    assert client.post(url + "/email", headers=auth["rep"], json=payload).status_code == 409
    issued = client.post(url + "/issue", headers=auth["rep"]).json()
    assert client.get(url + "/email", headers=auth["rep"]).json()["configured"]
    result = client.post(url + "/email", headers=auth["rep"], json=payload)
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "sent"
    assert client.post(url + "/email", headers=auth["rep"], json=payload).json() == result.json()
    assert (
        client.post(
            url + "/email", headers=auth["rep"], json={**payload, "recipient": "other@example.test"}
        ).status_code
        == 409
    )
    assert len(messages) == 1 and messages[0]["To"] == payload["recipient"]
    (attachment,) = messages[0].iter_attachments()
    assert attachment.get_content_type() == "application/pdf"
    content = "\n".join(
        page.extract_text()
        for page in PdfReader(BytesIO(attachment.get_payload(decode=True))).pages
    )
    assert issued["number"] in content and "Workshop" in content and "100.00" in content
    assert "Confidential margin" not in content
    detail = client.get(url, headers=auth["rep"]).json()
    assert detail["status"] == "sent" and detail["sent_at"]
    assert client.get(url + "/email", headers=auth["rep"]).json()["latest"] == result.json()


def test_failed_and_uncertain_delivery_leave_quote_issued(template_client, monkeypatch):
    client, auth, company = template_client
    attempts = []

    def provider(message):
        attempts.append(message)
        if len(attempts) == 1:
            return {"buyer@example.test": (550, b"refused")}
        raise SMTPServerDisconnected("connection dropped")

    fake_smtp(monkeypatch, provider)
    url = create_quote(client, auth, company)
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 200
    for expected in ("failed", "uncertain"):
        payload = email_payload()
        result = client.post(url + "/email", headers=auth["rep"], json=payload)
        assert result.json()["status"] == expected
        assert (
            client.post(url + "/email", headers=auth["rep"], json=payload).json() == result.json()
        )
        assert client.get(url, headers=auth["rep"]).json()["status"] == "issued"
    assert len(attempts) == 2


def test_email_validation_and_missing_smtp_configuration(template_client, monkeypatch):
    client, auth, company = template_client
    settings = get_settings().model_copy(update={"quote_reminder_smtp_host": None})
    monkeypatch.setattr(quote_email, "get_settings", lambda: settings)
    url = create_quote(client, auth, company)
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 200
    for invalid in (
        {"recipient": "not-an-email"},
        {"recipient": "a@example.test, b@example.test"},
        {"subject": "Test\r\nBcc: injected@example.test"},
    ):
        assert (
            client.post(
                url + "/email", headers=auth["rep"], json=email_payload(**invalid)
            ).status_code
            == 422
        )
    assert client.post(url + "/email", headers=auth["rep"], json=email_payload()).status_code == 503
