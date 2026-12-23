from datetime import UTC, datetime, timedelta
from decimal import Decimal

from test_deals import auth, client, deal_data  # noqa: F401

from app.models import Deal, PipelineStage, User


def test_task_reminders_dedupe_and_bell_endpoints(client, db_session, deal_data):  # noqa: F811
    owner = deal_data["owner"]
    other = deal_data["other"]
    lead = deal_data["lead"]
    company = deal_data["company"]

    now = datetime.now(UTC)
    # Lead assigns a task due in 6 hours (triggers task_assigned + 24h deadline reminder)
    soon = (now + timedelta(hours=6)).isoformat()
    assigned = client.post(
        "/api/tasks",
        headers=auth(lead),
        json={
            "title": "Prep demo deck",
            "due_at": soon,
            "assignee_id": str(owner.id),
            "company_id": str(company.id),
        },
    )
    assert assigned.status_code == 201

    # Rep creates an already-overdue task
    past = (now - timedelta(hours=3)).isoformat()
    overdue = client.post(
        "/api/tasks",
        headers=auth(owner),
        json={"title": "Send NDA", "due_at": past},
    )
    assert overdue.status_code == 201

    # Auth guard on reminder runner
    assert client.post("/api/jobs/run-reminders").status_code == 401
    assert client.post("/api/jobs/run-reminders", headers=auth(owner)).status_code == 403

    first_run = client.post("/api/jobs/run-reminders", headers=auth(lead))
    assert first_run.status_code == 200
    assert first_run.json()["task_deadline_created"] == 1
    assert first_run.json()["task_overdue_created"] == 1

    # Running a second time must not duplicate notifications
    second_run = client.post("/api/jobs/run-reminders", headers=auth(lead))
    assert second_run.status_code == 200
    assert second_run.json()["total_created"] == 0

    inbox = client.get("/api/notifications", headers=auth(owner))
    assert inbox.status_code == 200
    assert inbox.json()["unread_count"] == 3
    kinds = {item["kind"] for item in inbox.json()["items"]}
    assert kinds == {"task_assigned", "task_deadline", "task_overdue"}

    # Other user cannot mark owner's notification read
    first_id = inbox.json()["items"][0]["id"]
    assert (
        client.patch(f"/api/notifications/{first_id}/read", headers=auth(other)).status_code == 403
    )
    marked = client.patch(f"/api/notifications/{first_id}/read", headers=auth(owner))
    assert marked.status_code == 200
    assert marked.json()["is_read"] is True

    read_all = client.post("/api/notifications/read-all", headers=auth(owner))
    assert read_all.status_code == 200
    assert read_all.json()["marked_read"] == 2
    assert client.get("/api/notifications", headers=auth(owner)).json()["unread_count"] == 0


def test_ten_day_email_followup_snooze_and_closed_deal_skip(
    client, db_session, deal_data  # noqa: F811
):
    owner = deal_data["owner"]
    lead = deal_data["lead"]
    company = deal_data["company"]
    contact = deal_data["contact"]
    other_contact = deal_data["other_contact"]
    pipeline = deal_data["pipeline"]
    open_stage = deal_data["first_stage"]

    won_stage = PipelineStage(
        pipeline_id=pipeline.id,
        name="Closed Won",
        sort_order=3,
        is_won=True,
        is_lost=False,
    )
    db_session.add(won_stage)
    db_session.flush()

    # Contact 1 has an open deal; Contact 2 only has a closed won deal
    db_session.add_all(
        [
            Deal(
                name="Open Deal",
                pipeline_id=pipeline.id,
                stage_id=open_stage.id,
                company_id=company.id,
                owner_id=owner.id,
                primary_contact_id=contact.id,
            ),
            Deal(
                name="Closed Deal",
                pipeline_id=pipeline.id,
                stage_id=won_stage.id,
                company_id=deal_data["other_company"].id,
                owner_id=owner.id,
                primary_contact_id=other_contact.id,
            ),
        ]
    )
    db_session.commit()

    old_email_at = (datetime.now(UTC) - timedelta(days=12)).isoformat()
    for target in (contact, other_contact):
        res = client.post(
            "/api/activities",
            headers=auth(owner),
            json={
                "activity_type": "email",
                "direction": "outbound",
                "title": "Follow-up proposal",
                "occurred_at": old_email_at,
                "contact_id": str(target.id),
            },
        )
        assert res.status_code == 201

    # Snooze contact 1 first -> 0 reminders created
    snoozed = client.post(
        f"/api/contacts/{contact.id}/snooze-followup",
        headers=auth(owner),
        json={"days": 7},
    )
    assert snoozed.status_code == 200
    assert snoozed.json()["followup_snoozed_until"] is not None

    run_snoozed = client.post("/api/jobs/run-reminders", headers=auth(lead))
    assert run_snoozed.json()["email_followup_created"] == 0

    # Clear snooze on contact 1 -> fires 1 reminder (contact 2 skipped because deal is won)
    client.post(
        f"/api/contacts/{contact.id}/snooze-followup",
        headers=auth(owner),
        json={"days": 0},
    )
    run_active = client.post("/api/jobs/run-reminders", headers=auth(lead))
    assert run_active.json()["email_followup_created"] == 1


def test_presentation_stage_alerts_presentation_team(
    client, db_session, deal_data  # noqa: F811
):
    owner = deal_data["owner"]
    company = deal_data["company"]
    pipeline = deal_data["pipeline"]
    first_stage = deal_data["first_stage"]

    presenter = User(
        name="Presenter",
        email="presenter@deals.test",
        password_hash="unused",
        role="rep",
        team="presentation",
    )
    db_session.add(presenter)
    pres_stage = PipelineStage(
        pipeline_id=pipeline.id,
        name="Presentation / Demo",
        sort_order=4,
    )
    db_session.add(pres_stage)
    db_session.commit()

    deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Demo Opportunity",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(first_stage.id),
            "company_id": str(company.id),
        },
    ).json()

    moved = client.patch(
        f"/api/deals/{deal['id']}/stage",
        headers=auth(owner),
        json={"stage_id": str(pres_stage.id)},
    )
    assert moved.status_code == 200

    inbox = client.get("/api/notifications", headers=auth(presenter)).json()
    assert inbox["unread_count"] == 1
    assert inbox["items"][0]["kind"] == "presentation_alert"
    assert inbox["items"][0]["deal_id"] == deal["id"]


def test_lead_overview_cascade_reassign_and_deal_comments(
    client, db_session, deal_data  # noqa: F811
):
    owner = deal_data["owner"]
    other = deal_data["other"]
    lead = deal_data["lead"]
    company = deal_data["company"]
    contact = deal_data["contact"]
    pipeline = deal_data["pipeline"]
    first_stage = deal_data["first_stage"]

    won_stage = PipelineStage(
        pipeline_id=pipeline.id,
        name="Closed Won",
        sort_order=5,
        is_won=True,
    )
    db_session.add(won_stage)
    db_session.commit()

    open_deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Open Expansion",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(first_stage.id),
            "company_id": str(company.id),
            "amount": 15000,
        },
    ).json()
    won_deal = client.post(
        "/api/deals",
        headers=auth(owner),
        json={
            "name": "Past Won Deal",
            "pipeline_id": str(pipeline.id),
            "stage_id": str(won_stage.id),
            "company_id": str(company.id),
            "amount": 10000,
        },
    ).json()
    task = client.post(
        "/api/tasks",
        headers=auth(owner),
        json={
            "title": "Send proposal",
            "due_at": (datetime.now(UTC) - timedelta(days=1)).isoformat(),
            "company_id": str(company.id),
            "deal_id": open_deal["id"],
        },
    ).json()

    # Rep cannot view lead overview or reassign company
    assert client.get("/api/lead/overview", headers=auth(owner)).status_code == 403
    assert (
        client.post(
            f"/api/companies/{company.id}/reassign",
            headers=auth(owner),
            json={"new_owner_id": str(other.id)},
        ).status_code
        == 403
    )

    overview = client.get("/api/lead/overview", headers=auth(lead))
    assert overview.status_code == 200
    data = overview.json()
    assert data["open_deals_count"] == 1
    assert Decimal(str(data["open_pipeline_amount"])) == Decimal("15000")
    assert data["won_deals_count"] == 1
    assert data["overdue_tasks_count"] == 1

    # Lead reassigns company -> moves open deal, contact, and open task; closed deal keeps owner
    reassigned = client.post(
        f"/api/companies/{company.id}/reassign",
        headers=auth(lead),
        json={
            "new_owner_id": str(other.id),
            "move_open_deals": True,
            "move_contacts": True,
            "move_open_tasks": True,
        },
    )
    assert reassigned.status_code == 200
    body = reassigned.json()
    assert body["company"]["owner_id"] == str(other.id)
    assert body["moved_deals_count"] == 1
    assert body["moved_contacts_count"] == 1
    assert body["moved_tasks_count"] == 1

    assert (
        client.get(f"/api/deals/{open_deal['id']}", headers=auth(lead)).json()["owner_id"]
        == str(other.id)
    )
    assert (
        client.get(f"/api/deals/{won_deal['id']}", headers=auth(lead)).json()["owner_id"]
        == str(owner.id)
    )
    assert (
        client.get(f"/api/contacts/{contact.id}", headers=auth(lead)).json()["owner_id"]
        == str(other.id)
    )
    other_tasks = client.get("/api/tasks", headers=auth(other)).json()
    assert any(t["id"] == task["id"] for t in other_tasks)

    # Lead comments on the deal -> notifies new deal owner (`other`)
    comment = client.post(
        f"/api/deals/{open_deal['id']}/comments",
        headers=auth(lead),
        json={"body": "Focus on security sign-off this week."},
    )
    assert comment.status_code == 201
    comment_id = comment.json()["id"]
    assert (
        client.patch(
            f"/api/deals/{open_deal['id']}/comments/{comment_id}",
            headers=auth(owner),
            json={"body": "Nope"},
        ).status_code
        == 403
    )

    other_notifs = client.get("/api/notifications", headers=auth(other)).json()
    assert {n["kind"] for n in other_notifs["items"]} >= {"reassignment", "deal_comment"}

    comments = client.get(f"/api/deals/{open_deal['id']}/comments", headers=auth(other)).json()
    assert len(comments) == 1
    assert comments[0]["author"]["role"] == "lead"
    assert (
        client.delete(
            f"/api/deals/{open_deal['id']}/comments/{comment_id}",
            headers=auth(lead),
        ).status_code
        == 204
    )
