from datetime import UTC, datetime, timedelta

from test_contacts import auth, client, contact_data  # noqa: F401


def test_task_assignment_completion_and_visibility(client, contact_data):  # noqa: F811
    owner, other, lead = (contact_data[key] for key in ("owner", "other", "lead"))
    company = contact_data["company"]
    contact = client.post(
        "/api/contacts",
        headers=auth(owner),
        json={"first_name": "Ada", "last_name": "Lovelace", "company_id": str(company.id)},
    ).json()

    payload = dict(
        title="Meeting with Ada",
        description="Review onboarding timeline",
        due_at=(datetime.now(UTC) + timedelta(hours=2)).isoformat(),
        assignee_id=str(other.id),
        company_id=str(company.id),
        contact_id=contact["id"],
    )
    assert client.post("/api/tasks", headers=auth(owner), json=payload).status_code == 403

    created = client.post("/api/tasks", headers=auth(lead), json=payload)
    assert created.status_code == 201
    assert created.json()["source"] == "lead-assigned"
    assert client.get("/api/tasks", headers=auth(owner)).json() == []

    task = client.get("/api/tasks", headers=auth(other)).json()[0]
    assert task["created_by_id"] == str(lead.id)

    payload["status"] = "done"
    completed = client.put(f"/api/tasks/{task['id']}", headers=auth(other), json=payload)
    assert completed.status_code == 200
    assert completed.json()["completed_at"] is not None

    # Owner rep cannot delete another rep's task; assignee or lead can
    assert client.delete(f"/api/tasks/{task['id']}", headers=auth(owner)).status_code == 403
    assert client.delete(f"/api/tasks/{task['id']}", headers=auth(other)).status_code == 204
    assert client.get("/api/tasks", headers=auth(other)).json() == []


def test_rep_can_create_reopen_and_edit_own_task(client, contact_data):  # noqa: F811
    owner = contact_data["owner"]
    due = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    created = client.post(
        "/api/tasks",
        headers=auth(owner),
        json={"title": "Follow-up call", "due_at": due},
    )
    assert created.status_code == 201
    task = created.json()
    assert task["source"] == "manual"
    assert task["assignee_id"] == str(owner.id)

    done = client.put(
        f"/api/tasks/{task['id']}",
        headers=auth(owner),
        json={"title": "Follow-up call", "due_at": due, "status": "done"},
    )
    assert done.status_code == 200
    assert done.json()["completed_at"] is not None

    reopened = client.put(
        f"/api/tasks/{task['id']}",
        headers=auth(owner),
        json={"title": "Follow-up call (rescheduled)", "due_at": due, "status": "open"},
    )
    assert reopened.status_code == 200
    assert reopened.json()["completed_at"] is None
    assert reopened.json()["title"] == "Follow-up call (rescheduled)"
