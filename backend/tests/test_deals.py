from collections.abc import Generator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app
from app.models import Company, Contact, Pipeline, PipelineStage, User
from app.security import create_access_token
from scripts.seed_pipeline_deals import SALES_STAGES, ensure_sales_pipeline


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def override_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def auth(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}


@pytest.fixture
def deal_data(db_session: Session) -> dict[str, Any]:
    owner = User(
        name="Rep", email="rep@deals.test", password_hash="unused", role="rep", team="sales"
    )
    other = User(
        name="Other", email="other@deals.test", password_hash="unused", role="rep", team="sales"
    )
    lead = User(
        name="Lead", email="lead@deals.test", password_hash="unused", role="lead", team="sales"
    )
    db_session.add_all([owner, other, lead])
    db_session.flush()
    company = Company(name="Acme", owner_id=owner.id)
    other_company = Company(name="Other Co", owner_id=owner.id)
    pipeline = Pipeline(name="Sales Pipeline")
    other_pipeline = Pipeline(name="Other Pipeline")
    db_session.add_all([company, other_company, pipeline, other_pipeline])
    db_session.flush()

    first_stage = PipelineStage(pipeline_id=pipeline.id, name="Discovery", sort_order=1)
    second_stage = PipelineStage(pipeline_id=pipeline.id, name="Proposal", sort_order=2)
    foreign_stage = PipelineStage(
        pipeline_id=other_pipeline.id,
        name="Qualification",
        sort_order=1,
    )
    contact = Contact(
        first_name="Ada",
        last_name="Lovelace",
        owner_id=owner.id,
        company_id=company.id,
    )
    other_contact = Contact(
        first_name="Grace",
        last_name="Hopper",
        owner_id=owner.id,
        company_id=other_company.id,
    )
    db_session.add_all([first_stage, second_stage, foreign_stage, contact, other_contact])
    db_session.commit()
    return {
        "owner": owner,
        "other": other,
        "lead": lead,
        "company": company,
        "other_company": other_company,
        "pipeline": pipeline,
        "other_pipeline": other_pipeline,
        "first_stage": first_stage,
        "second_stage": second_stage,
        "foreign_stage": foreign_stage,
        "contact": contact,
        "other_contact": other_contact,
    }


@pytest.fixture
def deal_payload(deal_data: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": "Acme platform rollout",
        "pipeline_id": str(deal_data["pipeline"].id),
        "stage_id": str(deal_data["first_stage"].id),
        "company_id": str(deal_data["company"].id),
        "primary_contact_id": str(deal_data["contact"].id),
        "expected_close_date": "2027-06-30",
        "priority": "high",
        "amount": "12500.50",
    }


def test_deal_create_list_read_update_and_archive(
    client: TestClient,
    deal_data: dict[str, Any],
    deal_payload: dict[str, Any],
) -> None:
    owner = deal_data["owner"]
    created = client.post("/api/deals", headers=auth(owner), json=deal_payload)
    assert created.status_code == 201
    deal = created.json()
    assert deal["amount"] == "12500.50"
    assert deal["priority"] == "high"
    assert deal["company"]["name"] == "Acme"
    assert deal["primary_contact"]["first_name"] == "Ada"

    listed = client.get("/api/deals?q=Acme&pipeline_id=" + deal["pipeline_id"], headers=auth(owner))
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["id"] == deal["id"]
    assert client.get(f"/api/deals/{deal['id']}", headers=auth(owner)).json()["name"] == deal[
        "name"
    ]

    updated = client.patch(
        f"/api/deals/{deal['id']}",
        headers=auth(owner),
        json={"name": "Acme rollout revised", "amount": "15000.25"},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Acme rollout revised"
    assert updated.json()["amount"] == "15000.25"

    assert client.delete(f"/api/deals/{deal['id']}", headers=auth(owner)).status_code == 204
    assert client.get(f"/api/deals/{deal['id']}", headers=auth(owner)).status_code == 404
    assert client.get("/api/deals", headers=auth(owner)).json()["total"] == 0


def test_pipeline_list_returns_stages_in_order(
    client: TestClient,
    deal_data: dict[str, Any],
) -> None:
    response = client.get("/api/pipelines", headers=auth(deal_data["owner"]))
    sales = next(item for item in response.json() if item["id"] == str(deal_data["pipeline"].id))
    assert [stage["sort_order"] for stage in sales["stages"]] == [1, 2]


def test_sales_pipeline_seed_is_ordered_and_idempotent(db_session: Session) -> None:
    first, created = ensure_sales_pipeline(db_session)
    db_session.flush()
    second, created_again = ensure_sales_pipeline(db_session)
    db_session.flush()

    assert created is True
    assert created_again is False
    assert first.id == second.id
    assert second.name == "Sales Pipeline"
    assert [
        (stage.name, stage.sort_order, stage.is_won, stage.is_lost)
        for stage in second.stages
    ] == [
        (name, order, is_won, is_lost)
        for order, (name, is_won, is_lost) in enumerate(SALES_STAGES, start=1)
    ]
    assert db_session.query(Pipeline).filter_by(name="Sales Pipeline").count() == 1


@pytest.mark.parametrize(
    ("changes", "expected_status"),
    [
        ({"company_id": str(uuid4())}, 422),
        ({"primary_contact_id": str(uuid4())}, 422),
        ({"primary_contact_id": "other_contact"}, 422),
        ({"stage_id": "foreign_stage"}, 422),
        ({"amount": "-1.00"}, 422),
        ({"priority": "urgent"}, 422),
    ],
)
def test_deal_create_validation(
    client: TestClient,
    deal_data: dict[str, Any],
    deal_payload: dict[str, Any],
    changes: dict[str, Any],
    expected_status: int,
) -> None:
    payload = dict(deal_payload)
    for key, value in changes.items():
        if value == "other_contact":
            value = str(deal_data["other_contact"].id)
        elif value == "foreign_stage":
            value = str(deal_data["foreign_stage"].id)
        payload[key] = value
    response = client.post("/api/deals", headers=auth(deal_data["owner"]), json=payload)
    assert response.status_code == expected_status


@pytest.mark.parametrize("changes", [{"name": None}, {"priority": None}])
def test_deal_patch_rejects_null_mandatory_fields(
    client: TestClient,
    deal_data: dict[str, Any],
    deal_payload: dict[str, Any],
    changes: dict[str, Any],
) -> None:
    created = client.post(
        "/api/deals",
        headers=auth(deal_data["owner"]),
        json=deal_payload,
    ).json()
    response = client.patch(
        f"/api/deals/{created['id']}",
        headers=auth(deal_data["owner"]),
        json=changes,
    )
    assert response.status_code == 422


def test_deal_patch_rejects_contact_from_another_company(
    client: TestClient,
    deal_data: dict[str, Any],
    deal_payload: dict[str, Any],
) -> None:
    created = client.post(
        "/api/deals", headers=auth(deal_data["owner"]), json=deal_payload
    ).json()
    response = client.patch(
        f"/api/deals/{created['id']}",
        headers=auth(deal_data["owner"]),
        json={
            "company_id": str(deal_data["other_company"].id),
            "primary_contact_id": str(deal_data["contact"].id),
        },
    )
    assert response.status_code == 422


def test_deal_permissions_for_representatives_and_leads(
    client: TestClient,
    deal_data: dict[str, Any],
    deal_payload: dict[str, Any],
) -> None:
    owner, other, lead = deal_data["owner"], deal_data["other"], deal_data["lead"]
    own = client.post("/api/deals", headers=auth(owner), json=deal_payload).json()
    other_payload = dict(deal_payload, owner_id=str(other.id), name="Other rep deal")
    other_deal = client.post("/api/deals", headers=auth(lead), json=other_payload).json()
    assert client.get("/api/deals", headers=auth(owner)).json()["total"] == 2

    assert client.patch(
        f"/api/deals/{own['id']}", headers=auth(owner), json={"name": "Updated own"}
    ).status_code == 200
    assert client.patch(
        f"/api/deals/{other_deal['id']}", headers=auth(owner), json={"name": "Forbidden"}
    ).status_code == 403
    assert client.patch(
        f"/api/deals/{own['id']}",
        headers=auth(owner),
        json={"owner_id": str(other.id)},
    ).status_code == 403
    assert client.delete(f"/api/deals/{other_deal['id']}", headers=auth(owner)).status_code == 403

    reassigned = client.patch(
        f"/api/deals/{other_deal['id']}",
        headers=auth(lead),
        json={"owner_id": str(owner.id), "name": "Lead edit"},
    )
    assert reassigned.status_code == 200
    assert reassigned.json()["owner_id"] == str(owner.id)


def test_stage_history_records_only_real_stage_changes_and_actor(
    client: TestClient,
    deal_data: dict[str, Any],
    deal_payload: dict[str, Any],
) -> None:
    owner = deal_data["owner"]
    deal = client.post("/api/deals", headers=auth(owner), json=deal_payload).json()
    history_path = f"/api/deals/{deal['id']}/stage-history"
    assert client.get(history_path, headers=auth(owner)).json() == []

    unrelated = client.patch(
        f"/api/deals/{deal['id']}", headers=auth(owner), json={"name": "Renamed"}
    )
    assert unrelated.status_code == 200
    assert client.get(history_path, headers=auth(owner)).json() == []
    unchanged_stage = client.patch(
        f"/api/deals/{deal['id']}",
        headers=auth(owner),
        json={"stage_id": str(deal_data["first_stage"].id)},
    )
    assert unchanged_stage.status_code == 200
    assert client.get(history_path, headers=auth(owner)).json() == []

    changed = client.patch(
        f"/api/deals/{deal['id']}",
        headers=auth(owner),
        json={"stage_id": str(deal_data["second_stage"].id)},
    )
    assert changed.status_code == 200
    history = client.get(history_path, headers=auth(owner))
    assert history.status_code == 200
    assert len(history.json()) == 1
    item = history.json()[0]
    assert item["previous_stage_id"] == str(deal_data["first_stage"].id)
    assert item["new_stage_id"] == str(deal_data["second_stage"].id)
    assert item["changed_by_id"] == str(owner.id)
    assert item["changed_by"]["name"] == owner.name
