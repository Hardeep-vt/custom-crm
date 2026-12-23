from datetime import UTC, date, datetime, timedelta

from test_deals import auth, client, deal_data  # noqa: F401


def test_activity_crud_permissions_and_company_resolution(client, deal_data):  # noqa: F811
    owner = deal_data["owner"]
    other = deal_data["other"]
    lead = deal_data["lead"]
    company = deal_data["company"]
    contact = deal_data["contact"]
    pipeline = deal_data["pipeline"]
    stage = deal_data["first_stage"]

    deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Enterprise rollout",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(stage.id),
            "company_id": str(company.id),
            "primary_contact_id": str(contact.id),
        },
    ).json()

    # Omit company_id; it should resolve automatically from deal_id
    occurred = (datetime.now(UTC) - timedelta(days=2)).isoformat()
    created = client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "meeting",
            "title": "Architecture & security review",
            "details": "Reviewed SSO requirements and deployment timeline with Ada.",
            "outcome": "Approved technical architecture",
            "next_steps": "Send commercial proposal",
            "duration_minutes": 45,
            "occurred_at": occurred,
            "contact_id": str(contact.id),
            "deal_id": deal["id"],
        },
    )
    assert created.status_code == 201
    activity = created.json()
    assert activity["company_id"] == str(company.id)
    assert activity["deal_id"] == deal["id"]
    assert activity["created_by"]["id"] == str(owner.id)

    # Another rep cannot edit or delete someone else's logged meeting
    denied = client.patch(
        f"/api/activities/{activity['id']}",
        headers=auth(other),
        json={"title": "Tampered"},
    )
    assert denied.status_code == 403
    assert (
        client.delete(f"/api/activities/{activity['id']}", headers=auth(other)).status_code == 403
    )

    # Author can update meeting details; lead can also manage
    updated = client.patch(
        f"/api/activities/{activity['id']}",
        headers=auth(owner),
        json={"outcome": "Signed off by security"},
    )
    assert updated.status_code == 200
    assert updated.json()["outcome"] == "Signed off by security"

    listed = client.get(f"/api/activities?company_id={company.id}", headers=auth(other))
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    assert client.delete(f"/api/activities/{activity['id']}", headers=auth(lead)).status_code == 204


def test_deals_company_contact_filters_and_task_deal_link(client, deal_data):  # noqa: F811
    owner = deal_data["owner"]
    company = deal_data["company"]
    other_company = deal_data["other_company"]
    contact = deal_data["contact"]
    pipeline = deal_data["pipeline"]
    stage = deal_data["first_stage"]

    deal_one = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Acme Deal",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(stage.id),
            "company_id": str(company.id),
            "primary_contact_id": str(contact.id),
        },
    ).json()
    client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Other Co Deal",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(stage.id),
            "company_id": str(other_company.id),
        },
    )

    by_company = client.get(f"/api/deals?company_id={company.id}", headers=auth(owner))
    assert by_company.status_code == 200
    assert [d["id"] for d in by_company.json()["items"]] == [deal_one["id"]]

    by_contact = client.get(f"/api/deals?contact_id={contact.id}", headers=auth(owner))
    assert by_contact.status_code == 200
    assert [d["id"] for d in by_contact.json()["items"]] == [deal_one["id"]]

    due = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    task_res = client.post(
        "/api/tasks",
        headers=auth(owner),
        json={
            "title": "Follow up on Acme Deal",
            "due_at": due,
            "company_id": str(company.id),
            "deal_id": deal_one["id"],
        },
    )
    assert task_res.status_code == 201
    assert task_res.json()["deal_id"] == deal_one["id"]

    by_deal = client.get(f"/api/tasks?deal_id={deal_one['id']}", headers=auth(owner))
    assert by_deal.status_code == 200
    assert len(by_deal.json()) == 1


def test_unified_timelines_feedback_and_response_patterns(client, deal_data):  # noqa: F811
    owner = deal_data["owner"]
    company = deal_data["company"]
    contact = deal_data["contact"]
    pipeline = deal_data["pipeline"]
    first_stage = deal_data["first_stage"]
    second_stage = deal_data["second_stage"]

    deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Annual Subscription",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(first_stage.id),
            "company_id": str(company.id),
            "primary_contact_id": str(contact.id),
            "amount": 25000,
        },
    ).json()
    client.patch(
        f"/api/deals/{deal['id']}/stage",
        headers=auth(owner),
        json={"stage_id": str(second_stage.id)},
    )

    now = datetime.now(UTC)
    client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "email",
            "direction": "outbound",
            "title": "Sent pricing deck",
            "details": "Shared tiered pricing options.",
            "occurred_at": (now - timedelta(days=3)).isoformat(),
            "company_id": str(company.id),
            "contact_id": str(contact.id),
            "deal_id": deal["id"],
        },
    )
    client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "email",
            "direction": "inbound",
            "title": "Ada replied with procurement timeline",
            "details": "Procurement reviews on Friday.",
            "occurred_at": (now - timedelta(days=2, hours=12)).isoformat(),
            "company_id": str(company.id),
            "contact_id": str(contact.id),
            "deal_id": deal["id"],
        },
    )
    client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "meeting",
            "title": "Executive alignment meeting",
            "details": "Discussed Q1 onboarding schedule.",
            "outcome": "Verbal green light",
            "next_steps": "Prepare order form",
            "duration_minutes": 30,
            "occurred_at": (now + timedelta(days=2)).isoformat(),
            "company_id": str(company.id),
            "contact_id": str(contact.id),
            "deal_id": deal["id"],
        },
    )

    fb = client.post(
        f"/api/companies/{company.id}/feedback",
        headers=auth(owner),
        json={
            "sentiment": "positive",
            "rating": 5,
            "summary": "Team loves the onboarding clarity.",
            "recorded_at": date.today().isoformat(),
        },
    )
    assert fb.status_code == 201

    company_tl = client.get(f"/api/companies/{company.id}/timeline", headers=auth(owner))
    assert company_tl.status_code == 200
    body = company_tl.json()
    kinds = {e["kind"] for e in body["events"]}
    assert {"email", "meeting", "deal_created", "deal_stage", "feedback"}.issubset(kinds)
    assert body["summary"]["meetings_count"] == 1
    assert body["summary"]["emails_count"] == 2
    assert body["summary"]["last_interaction_at"] is not None

    contact_tl = client.get(f"/api/contacts/{contact.id}/timeline", headers=auth(owner))
    assert contact_tl.status_code == 200
    assert len(contact_tl.json()["events"]) >= 4

    deal_tl = client.get(f"/api/deals/{deal['id']}/timeline", headers=auth(owner))
    assert deal_tl.status_code == 200
    assert {e["kind"] for e in deal_tl.json()["events"]} >= {
        "deal_created",
        "deal_stage",
        "email",
        "meeting",
    }

    patterns = client.get(f"/api/contacts/{contact.id}/response-patterns", headers=auth(owner))
    assert patterns.status_code == 200
    p = patterns.json()
    assert p["emails_sent"] == 1
    assert p["emails_received"] == 1
    assert p["meetings_count"] == 1
    assert p["avg_response_hours"] == 12.0
    assert p["status_label"] == "Responsive"


def test_future_events_are_upcoming_not_last_interaction(client, deal_data):  # noqa: F811
    owner = deal_data["owner"]
    company = deal_data["company"]
    future_at = (datetime.now(UTC) + timedelta(days=5)).isoformat()

    created = client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "meeting",
            "title": "Upcoming kickoff next week",
            "occurred_at": future_at,
            "company_id": str(company.id),
        },
    )
    assert created.status_code == 201

    tl = client.get(f"/api/companies/{company.id}/timeline", headers=auth(owner))
    assert tl.status_code == 200
    summary = tl.json()["summary"]
    assert summary["last_interaction_at"] is None
    assert summary["last_interaction_title"] is None
    assert summary["next_upcoming_title"] == "Upcoming kickoff next week"
    assert summary["next_upcoming_kind"] == "meeting"


def test_deal_opened_preserves_initial_stage_and_owner_after_move_and_reassign(
    client, deal_data  # noqa: F811
):
    owner = deal_data["owner"]
    other = deal_data["other"]
    lead = deal_data["lead"]
    company = deal_data["company"]
    pipeline = deal_data["pipeline"]
    first_stage = deal_data["first_stage"]
    second_stage = deal_data["second_stage"]

    deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Snapshot Deal",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(first_stage.id),
            "company_id": str(company.id),
        },
    ).json()

    # Move stage to second_stage and reassign owner to other
    assert (
        client.patch(
            f"/api/deals/{deal['id']}/stage",
            headers=auth(owner),
            json={"stage_id": str(second_stage.id)},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/deals/{deal['id']}/reassign",
            headers=auth(lead),
            json={"new_owner_id": str(other.id)},
        ).status_code
        == 200
    )

    tl = client.get(f"/api/deals/{deal['id']}/timeline", headers=auth(lead))
    assert tl.status_code == 200
    opened = next(e for e in tl.json()["events"] if e["kind"] == "deal_created")
    assert first_stage.name in (opened["summary"] or "")
    assert second_stage.name not in (opened["summary"] or "")
    assert opened["actor_id"] == str(owner.id)
    assert opened["actor_name"] == owner.name


def test_activity_link_consistency_validation(client, deal_data):  # noqa: F811
    owner = deal_data["owner"]
    company = deal_data["company"]
    other_company = deal_data["other_company"]
    contact = deal_data["contact"]
    other_contact = deal_data["other_contact"]
    pipeline = deal_data["pipeline"]
    first_stage = deal_data["first_stage"]

    deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Acme Deal",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(first_stage.id),
            "company_id": str(company.id),
            "primary_contact_id": str(contact.id),
        },
    ).json()

    now_iso = datetime.now(UTC).isoformat()

    # Deal belongs to company, but payload specifies other_company -> 422
    bad_deal_company = client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "call",
            "title": "Mismatched company and deal",
            "occurred_at": now_iso,
            "company_id": str(other_company.id),
            "deal_id": deal["id"],
        },
    )
    assert bad_deal_company.status_code == 422

    # other_contact belongs to other_company, not company -> 422
    bad_contact_company = client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "meeting",
            "title": "Mismatched contact and company",
            "occurred_at": now_iso,
            "company_id": str(company.id),
            "contact_id": str(other_contact.id),
        },
    )
    assert bad_contact_company.status_code == 422

    # other_contact does not belong to deal's company -> 422
    bad_contact_deal = client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "email",
            "title": "Mismatched contact and deal",
            "occurred_at": now_iso,
            "deal_id": deal["id"],
            "contact_id": str(other_contact.id),
        },
    )
    assert bad_contact_deal.status_code == 422

    # Create a contact via API (so ContactCompanyHistory is recorded), move them to other_company,
    # and verify historical logging against their former company is still allowed.
    moved_contact = client.post(
        "/api/contacts",
        headers=auth(owner),
        json={
            "first_name": "Alan",
            "last_name": "Turing",
            "company_id": str(company.id),
        },
    ).json()
    assert (
        client.post(
            f"/api/contacts/{moved_contact['id']}/move",
            headers=auth(owner),
            json={"new_company_id": str(other_company.id)},
        ).status_code
        == 200
    )
    historical_log = client.post(
        "/api/activities",
        headers=auth(owner),
        json={
            "activity_type": "meeting",
            "title": "Past meeting while at Acme",
            "occurred_at": (datetime.now(UTC) - timedelta(days=1)).isoformat(),
            "company_id": str(company.id),
            "contact_id": moved_contact["id"],
        },
    )
    assert historical_log.status_code == 201
