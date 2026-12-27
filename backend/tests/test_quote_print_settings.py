from base64 import b64decode, b64encode
from collections.abc import Generator
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app
from app.models import QuoteSetting, User
from app.security import create_access_token

PATH = "/api/quote-settings/print"


@pytest.fixture
def print_client(db_session: Session) -> Generator:
    lead = User(
        name="Lead", email="lead@print.test", password_hash="unused", role="lead", team="sales"
    )
    rep = User(name="Rep", email="rep@print.test", password_hash="unused", role="rep", team="sales")
    db_session.add_all([lead, rep])
    db_session.commit()
    previous = app.dependency_overrides.copy()

    def fresh_session():
        with Session(db_session.get_bind()) as session:
            yield session

    app.dependency_overrides[get_db] = fresh_session
    try:
        with TestClient(app) as client:
            yield (
                client,
                {
                    "lead": {"Authorization": f"Bearer {create_access_token(lead.id)}"},
                    "rep": {"Authorization": f"Bearer {create_access_token(rep.id)}"},
                },
            )
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


def test_save_and_reload_print_settings_with_logo(print_client, db_session):
    client, auth = print_client
    defaults = client.get(PATH, headers=auth["rep"]).json()
    assert defaults["page_size"] == "A4"
    assert defaults["orientation"] == "Portrait"
    assert defaults["logo"] is None

    logo = BytesIO()
    Image.new("RGB", (200, 60), "green").save(logo, format="JPEG")
    submitted = {
        **defaults,
        "company_name": "Example & Sons",
        "company_address": "10 Main Street",
        "logo": "data:image/jpeg;base64," + b64encode(logo.getvalue()).decode(),
        "page_size": "Letter",
        "orientation": "Landscape",
        "header": "Sales team",
        "footer": "Thank you",
        "bank_details": "Sample bank account 1234",
        "terms": "Valid for 45 days",
        "show_taxes": False,
        "show_customer": False,
    }
    response = client.put(PATH, headers=auth["lead"], json=submitted)
    assert response.status_code == 200, response.text
    saved = response.json()
    restored_logo = saved["logo"].removeprefix("data:image/png;base64,")
    assert Image.open(BytesIO(b64decode(restored_logo))).size == (200, 60)
    assert saved == {**submitted, "logo": saved["logo"]}
    assert client.get(PATH, headers=auth["rep"]).json() == saved

    edited = client.put(PATH, headers=auth["lead"], json={**saved, "logo": None, "footer": ""})
    assert edited.status_code == 200
    stored = db_session.scalars(select(QuoteSetting)).all()
    assert len(stored) == 1
    assert stored[0].data["logo"] is None
    assert client.get(PATH, headers=auth["lead"]).json()["footer"] == ""


def test_preview_and_permissions(print_client):
    client, auth = print_client
    assert client.get(PATH).status_code == 401
    assert client.get(PATH + "/preview").status_code == 401
    assert client.put(PATH, headers=auth["rep"], json={}).status_code == 403
    assert client.post(PATH + "/preview", headers=auth["rep"], json={}).status_code == 403

    document = client.post(
        PATH + "/preview",
        headers=auth["lead"],
        json={
            "page_size": "Letter",
            "orientation": "Landscape",
            "company_name": "Preview Company",
            "show_customer": False,
        },
    )
    assert document.status_code == 200, document.text
    assert document.headers["content-type"] == "application/pdf"
    assert document.content.startswith(b"%PDF-")
    assert b"/MediaBox [ 0 0 792 612 ]" in document.content
    assert b"Preview Company" in document.content
    assert b"Example Customer" not in document.content
    saved_preview = client.get(PATH + "/preview", headers=auth["rep"])
    assert saved_preview.status_code == 200
    assert b"Example Customer" in saved_preview.content
    assert b"Preview Company" not in saved_preview.content


def test_invalid_logo_and_oversized_payload(print_client):
    client, auth = print_client
    for logo in ("https://example.test/logo.png", "data:image/png;base64,ZmFrZQ=="):
        rejected = client.put(PATH, headers=auth["lead"], json={"logo": logo})
        assert rejected.status_code == 422
    oversized = client.put(PATH, headers=auth["lead"], content=b" " * (3 * 1024 * 1024))
    assert oversized.status_code == 413
    assert client.get(PATH, headers=auth["lead"]).json()["logo"] is None
