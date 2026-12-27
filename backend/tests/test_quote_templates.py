from collections.abc import Generator
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app
from app.models import Company, QuoteDraft, QuoteSetting, User
from app.security import create_access_token

PATH = "/api/quote-templates"


@pytest.fixture
def template_client(db_session: Session) -> Generator:
    users = {
        key: User(
            name=key.title(),
            email=f"{key}@templates.test",
            password_hash="unused",
            role=role,
            team="sales",
        )
        for key, role in (("lead", "lead"), ("rep", "rep"), ("other", "rep"))
    }
    db_session.add_all(users.values())
    db_session.flush()
    company = Company(name="Example Customer", owner_id=users["rep"].id)
    db_session.add(company)
    db_session.commit()
    credentials = {
        key: {"Authorization": f"Bearer {create_access_token(user.id)}"}
        for key, user in users.items()
    }

    def fresh_session():
        with Session(db_session.get_bind()) as session:
            yield session

    app.dependency_overrides[get_db] = fresh_session
    try:
        with TestClient(app) as client:
            yield client, credentials, str(company.id)
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_create_edit_duplicate_and_deactivate(template_client):
    client, auth, _ = template_client
    source = {
        "name": "Implementation",
        "description": "For services",
        "kind": "service",
        "header": "Project services",
        "footer": "Thank you",
        "item_layout": "simple",
        "terms": "Valid for 30 days",
    }
    created = client.post(PATH, headers=auth["lead"], json=source)
    assert created.status_code == 201, created.text
    record = created.json()
    resource = f"{PATH}/{record['id']}"
    assert record["active"]
    assert client.put(resource + "/default", headers=auth["lead"]).json()["is_default"]
    edit = client.put(resource, headers=auth["lead"], json={**source, "header": "Updated header"})
    assert edit.status_code == 200, edit.text
    assert edit.json()["header"] == "Updated header"
    assert edit.json()["is_default"]

    duplicated = client.post(resource + "/duplicate", headers=auth["lead"])
    assert duplicated.status_code == 201, duplicated.text
    copy = duplicated.json()
    assert copy["id"] != record["id"]
    assert copy["name"] == "Implementation (copy)"
    assert copy["header"] == "Updated header"
    assert copy["terms"] == source["terms"]
    assert not copy["active"] and not copy["is_default"]
    assert client.put(f"{PATH}/{copy['id']}/default", headers=auth["lead"]).status_code == 409

    options = client.get(PATH + "/options?kind=service", headers=auth["rep"])
    assert options.json() == [{"name": source["name"], "id": record["id"], "is_default": True}]
    deactivated = client.put(resource + "/active", headers=auth["lead"], json={"active": False})
    assert not deactivated.json()["is_default"]
    assert client.get(PATH + "/options?kind=service", headers=auth["rep"]).json() == []
    activated = client.put(resource + "/active", headers=auth["lead"], json={"active": True})
    assert activated.json()["active"] and not activated.json()["is_default"]
    assert len(client.get(PATH, headers=auth["lead"]).json()) == 2


def test_default_by_type_and_draft_template_snapshot(template_client, db_session):
    client, auth, company_id = template_client
    for name, kind in (
        ("Product layout", "product"),
        ("Services v1", "service"),
        ("Services v2", "service"),
    ):
        created = client.post(
            PATH,
            headers=auth["lead"],
            json={
                "name": name,
                "kind": kind,
                "header": name + " header",
            },
        )
        assert created.status_code == 201, created.text
        template_id = created.json()["id"]
        assert client.put(f"{PATH}/{template_id}/default", headers=auth["lead"]).status_code == 200
    listing = client.get(PATH, headers=auth["lead"]).json()
    assert {row["name"] for row in listing if row["is_default"]} == {
        "Product layout",
        "Services v2",
    }
    payload = {
        "title": "Support proposal",
        "kind": "service",
        "company_id": company_id,
        "quote_date": "2027-01-05",
        "expiry_date": "2027-02-05",
    }
    response = client.post("/api/quote-drafts", headers=auth["rep"], json=payload)
    assert response.status_code == 201, response.text
    draft = response.json()
    assert draft["template_name"] == "Services v2"
    assert client.get(f"/api/quote-drafts/{draft['id']}", headers=auth["other"]).status_code == 404
    wrong_type = next(row["id"] for row in listing if row["kind"] == "product")
    assert (
        client.post(
            "/api/quote-drafts",
            headers=auth["rep"],
            json={
                **payload,
                "template_id": wrong_type,
            },
        ).status_code
        == 422
    )
    explicit = next(row["id"] for row in listing if row["name"] == "Services v1")
    assert (
        client.post(
            "/api/quote-drafts",
            headers=auth["rep"],
            json={
                **payload,
                "template_id": explicit,
            },
        ).json()["template_name"]
        == "Services v1"
    )
    edited = client.put(
        f"{PATH}/{template_id}", headers=auth["lead"], json={"name": "Later", "kind": "service"}
    )
    assert edited.status_code == 200
    persisted = db_session.get(QuoteDraft, UUID(draft["id"]))
    assert persisted.details["template"]["name"] == "Services v2"
    assert persisted.details["template"]["header"] == "Services v2 header"


def test_manager_permissions_and_pdf_layout(template_client):
    client, auth, _ = template_client
    payload = {
        "name": "Product PDF",
        "kind": "product",
        "header": "Product layout",
        "item_layout": "simple",
        "show_terms": False,
        "terms": "Private terms sample",
    }
    assert client.get(PATH).status_code == 401
    assert client.get(PATH, headers=auth["rep"]).status_code == 403
    assert client.post(PATH, headers=auth["rep"], json=payload).status_code == 403
    assert client.post(PATH + "/preview", headers=auth["rep"], json=payload).status_code == 403
    preview = client.post(PATH + "/preview", headers=auth["lead"], json=payload)
    assert preview.status_code == 200, preview.text
    assert preview.headers["content-type"] == "application/pdf"
    assert b"Product layout" in preview.content
    assert b"Office chair" in preview.content
    assert b"Unit price" not in preview.content
    assert b"Private terms sample" not in preview.content
    assert (
        client.post(
            PATH,
            headers=auth["lead"],
            json={
                **payload,
                "logo": "data:image/png;base64,ZmFrZQ==",
            },
        ).status_code
        == 422
    )


def test_existing_template_rows_remain_available(template_client, db_session):
    client, auth, _ = template_client
    record = QuoteSetting(
        feature="templates",
        key=str(uuid4()),
        data={
            "name": "Previous Products",
            "category": "Products",
            "introduction": "Existing header",
            "default": True,
        },
    )
    db_session.add(record)
    db_session.commit()
    result = client.get(f"{PATH}/{record.id}", headers=auth["lead"])
    assert result.status_code == 200, result.text
    assert result.json()["kind"] == "product"
    assert result.json()["header"] == "Existing header"
    assert result.json()["is_default"]
    options = client.get(PATH + "/options?kind=product", headers=auth["rep"])
    assert options.json()[0]["is_default"]
    assert client.get(PATH, headers=auth["lead"]).json()[0]["active"]
