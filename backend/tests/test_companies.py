from collections.abc import Generator
from decimal import Decimal
from uuid import UUID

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
def users(db_session: Session) -> dict[str, User]:
    reps = {
        name: User(
            name=name.title(),
            email=f"{name}@crm.local",
            password_hash="not-used-in-token-tests",
            role="rep",
            team="sales",
            is_active=True,
        )
        for name in ("rep-a", "rep-b")
    }
    lead = User(
        name="Lead",
        email="lead@crm.local",
        password_hash="not-used-in-token-tests",
        role="lead",
        team="sales",
        is_active=True,
    )
    db_session.add_all([*reps.values(), lead])
    db_session.commit()
    return {**reps, "lead": lead}


def auth(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}


def create_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "name": " Acme, Inc. ",
        "industry": "Time travel services",
        "city": "Chicago",
        "employee_count": 25,
        "annual_revenue": "1234567.89",
        "timezone": "America/Chicago",
        "website": "https://acme.example",
        "linkedin_url": "https://www.linkedin.com/company/acme",
        "expected_team_size": 12,
        "customer_since": None,
    }
    payload.update(overrides)
    return payload


def test_company_routes_and_user_list_require_auth(client: TestClient) -> None:
    assert client.get("/api/companies").status_code == 401
    assert client.get("/api/users").status_code == 401


def test_only_leads_can_create_user_accounts(
    client: TestClient,
    users: dict[str, User],
) -> None:
    payload = {
        "name": "New Rep",
        "email": "new-rep@crm.local",
        "password": "PassWord123!",
        "role": "rep",
        "team": "sales",
    }
    assert client.post("/api/users", json=payload).status_code == 401
    assert client.post("/api/users", headers=auth(users["rep-a"]), json=payload).status_code == 403
    assert client.post("/api/users", headers=auth(users["lead"]), json=payload).status_code == 201


def test_rep_creates_company_as_self_with_usd_revenue(
    client: TestClient,
    users: dict[str, User],
) -> None:
    response = client.post("/api/companies", headers=auth(users["rep-a"]), json=create_payload())

    assert response.status_code == 201
    company = response.json()
    assert company["name"] == "Acme, Inc."
    assert company["owner_id"] == str(users["rep-a"].id)
    assert company["owner"]["name"] == "Rep-A"
    assert Decimal(str(company["annual_revenue"])) == Decimal("1234567.89")
    assert company["industry"] == "Time travel services"


def test_company_profile_accepts_whole_number_employee_count(
    client: TestClient,
    users: dict[str, User],
) -> None:
    response = client.post(
        "/api/companies",
        headers=auth(users["rep-a"]),
        json=create_payload(name="Dummy Employee Count Co", employee_count=250),
    )

    assert response.status_code == 201
    assert response.json()["name"] == "Dummy Employee Count Co"
    assert response.json()["employee_count"] == 250


def test_rep_cannot_assign_or_edit_another_reps_company(
    client: TestClient,
    db_session: Session,
    users: dict[str, User],
) -> None:
    created = client.post("/api/companies", headers=auth(users["rep-a"]), json=create_payload())
    company_id = created.json()["id"]

    reassignment = client.post(
        "/api/companies",
        headers=auth(users["rep-a"]),
        json=create_payload(name="Another Co", owner_id=str(users["rep-b"].id)),
    )
    forbidden_edit = client.patch(
        f"/api/companies/{company_id}",
        headers=auth(users["rep-b"]),
        json={"city": "Boston"},
    )
    can_view = client.get(f"/api/companies/{company_id}", headers=auth(users["rep-b"]))

    assert reassignment.status_code == 403
    assert forbidden_edit.status_code == 403
    assert can_view.status_code == 200
    assert db_session.get(Company, UUID(company_id)).city == "Chicago"


def test_lead_can_assign_company_to_another_active_user(
    client: TestClient,
    users: dict[str, User],
) -> None:
    response = client.post(
        "/api/companies",
        headers=auth(users["lead"]),
        json=create_payload(owner_id=str(users["rep-b"].id)),
    )

    assert response.status_code == 201
    assert response.json()["owner_id"] == str(users["rep-b"].id)


def test_company_search_filter_and_pagination(
    client: TestClient,
    users: dict[str, User],
) -> None:
    for name, industry, city in (
        ("Acme North", "Technology", "Chicago"),
        ("Acme South", "Technology", "Austin"),
        ("Other Corp", "Retail", "Chicago"),
    ):
        response = client.post(
            "/api/companies",
            headers=auth(users["rep-a"]),
            json=create_payload(name=name, industry=industry, city=city),
        )
        assert response.status_code == 201

    response = client.get(
        "/api/companies?q=Acme&industry=technology&offset=1&limit=1",
        headers=auth(users["rep-b"]),
    )

    assert response.status_code == 200
    assert response.json()["total"] == 2
    assert response.json()["offset"] == 1
    assert len(response.json()["items"]) == 1


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "Bad count", "employee_count": -1},
        {"name": "Bad revenue", "annual_revenue": "-1"},
        {"name": "Bad timezone", "timezone": "Not/A_Timezone"},
        {"name": "Bad URL", "website": "javascript:alert(1)"},
        {"name": "   "},
    ],
)
def test_invalid_company_fields_are_rejected(
    client: TestClient,
    users: dict[str, User],
    payload: dict[str, object],
) -> None:
    response = client.post("/api/companies", headers=auth(users["rep-a"]), json=payload)

    assert response.status_code == 422


def test_company_context_is_shared_but_only_author_or_lead_can_manage(
    client: TestClient,
    users: dict[str, User],
) -> None:
    company = client.post(
        "/api/companies",
        headers=auth(users["rep-a"]),
        json=create_payload(),
    ).json()
    note = client.post(
        f"/api/companies/{company['id']}/notes",
        headers=auth(users["rep-b"]),
        json={"body": "Met the operations director; follow up next week."},
    )
    note_id = note.json()["id"]
    visible_to_owner = client.get(
        f"/api/companies/{company['id']}/notes",
        headers=auth(users["rep-a"]),
    )
    forbidden_edit = client.patch(
        f"/api/companies/{company['id']}/notes/{note_id}",
        headers=auth(users["rep-a"]),
        json={"body": "Changed by another rep."},
    )
    lead_edit = client.patch(
        f"/api/companies/{company['id']}/notes/{note_id}",
        headers=auth(users["lead"]),
        json={"body": "Lead added an update."},
    )

    assert note.status_code == 201
    assert note.json()["author_id"] == str(users["rep-b"].id)
    assert visible_to_owner.json()[0]["body"] == "Met the operations director; follow up next week."
    assert forbidden_edit.status_code == 403
    assert lead_edit.status_code == 200
    assert lead_edit.json()["body"] == "Lead added an update."


def test_only_note_author_or_lead_can_delete_context(
    client: TestClient,
    users: dict[str, User],
) -> None:
    company = client.post(
        "/api/companies",
        headers=auth(users["rep-a"]),
        json=create_payload(),
    ).json()
    note = client.post(
        f"/api/companies/{company['id']}/notes",
        headers=auth(users["rep-b"]),
        json={"body": "Shared account context."},
    ).json()
    path = f"/api/companies/{company['id']}/notes/{note['id']}"

    assert client.delete(path, headers=auth(users["rep-a"])).status_code == 403
    assert client.delete(path, headers=auth(users["rep-b"])).status_code == 204


def test_archive_hides_company_from_active_routes(
    client: TestClient,
    db_session: Session,
    users: dict[str, User],
) -> None:
    company = client.post(
        "/api/companies",
        headers=auth(users["rep-a"]),
        json=create_payload(),
    ).json()
    company_id = company["id"]

    archived = client.delete(
        f"/api/companies/{company_id}",
        headers=auth(users["rep-a"]),
    )
    listing = client.get("/api/companies", headers=auth(users["rep-b"]))

    assert archived.status_code == 204
    assert listing.json()["total"] == 0
    assert client.get(f"/api/companies/{company_id}", headers=auth(users["rep-a"])).status_code == 404
    db_session.expire_all()
    assert db_session.get(Company, UUID(company_id)).archived_at is not None


def test_company_update_rejects_null_name(
    client: TestClient,
    users: dict[str, User],
) -> None:
    company = client.post(
        "/api/companies",
        headers=auth(users["rep-a"]),
        json=create_payload(),
    ).json()

    response = client.patch(
        f"/api/companies/{company['id']}",
        headers=auth(users["rep-a"]),
        json={"name": None},
    )

    assert response.status_code == 422
