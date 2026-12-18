from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app
from app.models import Company, User
from app.security import create_access_token


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def override_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def contact_data(db_session: Session) -> dict[str, User | Company]:
    owner = User(name="Rep", email="rep@crm.local", password_hash="unused", role="rep", team="sales")
    other = User(name="Other", email="other@crm.local", password_hash="unused", role="rep", team="sales")
    lead = User(name="Lead", email="lead@crm.local", password_hash="unused", role="lead", team="sales")
    db_session.add_all([owner, other, lead])
    db_session.flush()
    company = Company(name="Acme", owner_id=owner.id)
    db_session.add(company)
    db_session.commit()
    return {"owner": owner, "other": other, "lead": lead, "company": company}


def auth(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}


def test_contacts_can_be_created_listed_and_filtered_by_owner(
    client: TestClient,
    contact_data: dict[str, User | Company],
) -> None:
    owner = contact_data["owner"]
    company = contact_data["company"]
    assert isinstance(owner, User) and isinstance(company, Company)
    created = client.post(
        "/api/contacts",
        headers=auth(owner),
        json={
            "first_name": "Ada",
            "last_name": "Lovelace",
            "email": "ada@example.com",
            "position": "VP Sales",
            "role": "Decision maker",
            "company_id": str(company.id),
        },
    )
    assert created.status_code == 201
    assert created.json()["company"]["name"] == "Acme"

    all_contacts = client.get("/api/contacts?q=Ada", headers=auth(owner))
    mine = client.get(f"/api/contacts?owner_id={owner.id}", headers=auth(owner))
    other = contact_data["other"]
    assert isinstance(other, User)
    not_mine = client.get(f"/api/contacts?owner_id={other.id}", headers=auth(other))
    assert all_contacts.json()["total"] == 1
    assert mine.json()["total"] == 1
    assert not_mine.json()["total"] == 0

    duplicate = client.post(
        "/api/contacts",
        headers=auth(owner),
        json={"first_name": "Ada", "last_name": "Again", "email": "ADA@example.com"},
    )
    assert duplicate.status_code == 201
    assert duplicate.json()["warnings"] == ["Another active contact already uses this email address."]
    assert duplicate.json()["company_id"] is None
    assert client.get("/api/contacts", headers=auth(owner)).json()["total"] == 2


def test_only_contact_owner_or_lead_can_edit_contact(
    client: TestClient,
    db_session: Session,
    contact_data: dict[str, User | Company],
) -> None:
    owner = contact_data["owner"]
    other = contact_data["other"]
    lead = contact_data["lead"]
    company = contact_data["company"]
    assert isinstance(owner, User) and isinstance(other, User) and isinstance(lead, User) and isinstance(company, Company)
    created = client.post(
        "/api/contacts",
        headers=auth(owner),
        json={"first_name": "Grace", "last_name": "Hopper", "company_id": str(company.id)},
    )
    contact_id = created.json()["id"]

    denied = client.patch(f"/api/contacts/{contact_id}", headers=auth(other), json={"position": "CTO"})
    allowed = client.patch(f"/api/contacts/{contact_id}", headers=auth(lead), json={"position": "CTO"})
    assert denied.status_code == 403
    assert allowed.status_code == 200
    assert allowed.json()["position"] == "CTO"
    db_session.expire_all()


def test_move_records_company_history_and_exposes_former_contact(
    client: TestClient,
    db_session: Session,
    contact_data: dict[str, User | Company],
) -> None:
    owner = contact_data["owner"]
    old_company = contact_data["company"]
    assert isinstance(owner, User) and isinstance(old_company, Company)
    new_company = Company(name="New Co", owner_id=owner.id)
    db_session.add(new_company)
    db_session.commit()
    created = client.post(
        "/api/contacts",
        headers=auth(owner),
        json={"first_name": "Katherine", "last_name": "Johnson", "company_id": str(old_company.id)},
    )
    contact_id = created.json()["id"]

    moved = client.post(
        f"/api/contacts/{contact_id}/move",
        headers=auth(owner),
        json={"new_company_id": str(new_company.id)},
    )
    history = client.get(f"/api/contacts/{contact_id}/history", headers=auth(owner))
    past_contacts = client.get(f"/api/companies/{old_company.id}/former-contacts", headers=auth(owner))

    assert moved.status_code == 200
    assert moved.json()["company_id"] == str(new_company.id)
    assert history.status_code == 200
    assert len(history.json()) == 2
    old_affiliation = next(item for item in history.json() if item["company_id"] == str(old_company.id))
    assert old_affiliation["ended_at"] is not None
    assert past_contacts.status_code == 200
    assert [item["id"] for item in past_contacts.json()] == [contact_id]


def test_contact_notes_are_shared_but_only_author_or_lead_can_manage(
    client: TestClient,
    contact_data: dict[str, User | Company],
) -> None:
    owner = contact_data["owner"]
    other = contact_data["other"]
    lead = contact_data["lead"]
    assert isinstance(owner, User) and isinstance(other, User) and isinstance(lead, User)
    contact = client.post(
        "/api/contacts", headers=auth(owner), json={"first_name": "Ada", "last_name": "Lovelace"}
    ).json()
    path = f"/api/contacts/{contact['id']}/notes"

    assert client.get(path).status_code == 401
    assert client.post(path, headers=auth(other), json={"body": "   "}).status_code == 422
    created = client.post(path, headers=auth(other), json={"body": "  Called about renewal.  "})
    assert created.status_code == 201
    note = created.json()
    assert note["body"] == "Called about renewal."
    assert note["author_id"] == str(other.id)
    assert note["author"]["name"] == other.name
    assert client.get(path, headers=auth(owner)).json()[0]["id"] == note["id"]

    note_path = f"{path}/{note['id']}"
    assert client.patch(note_path, headers=auth(owner), json={"body": "No"}).status_code == 403
    assert client.delete(note_path, headers=auth(owner)).status_code == 403
    edited = client.patch(note_path, headers=auth(lead), json={"body": "Lead update"})
    assert edited.status_code == 200
    assert edited.json()["body"] == "Lead update"
    assert client.delete(note_path, headers=auth(other)).status_code == 204
    assert client.get(path, headers=auth(owner)).json() == []


def test_contact_notes_are_not_available_for_archived_contacts(
    client: TestClient,
    contact_data: dict[str, User | Company],
) -> None:
    owner = contact_data["owner"]
    assert isinstance(owner, User)
    contact = client.post(
        "/api/contacts", headers=auth(owner), json={"first_name": "Ada", "last_name": "Lovelace"}
    ).json()
    path = f"/api/contacts/{contact['id']}/notes"
    assert client.delete(f"/api/contacts/{contact['id']}", headers=auth(owner)).status_code == 204
    assert client.get(path, headers=auth(owner)).status_code == 404
    assert client.post(path, headers=auth(owner), json={"body": "Too late"}).status_code == 404
