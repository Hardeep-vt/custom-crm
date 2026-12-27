from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from test_quote_email import create_quote, email_payload, fake_smtp
from test_quote_portal import CUSTOMER, bearer, create_link
from test_quote_series import db_session as db_session
from test_quote_templates import template_client as template_client


def test_quote_recipients_save_validate_and_keep_history(template_client):
    client, auth, company = template_client
    staff = auth["rep"]
    url = create_quote(client, auth, company)
    path = url + "/recipients"
    manual = {"email": "Buyer@example.test", "name": "Buyer"}
    assert client.get(path).status_code == 401
    assert client.get(path, headers=auth["other"]).status_code == 404
    assert client.post(path, headers=auth["other"], json=manual).status_code == 404
    assert client.post(path, headers=staff, json={"email": "a@b.test, c@d.test"}).status_code == 422
    added = client.post(path, headers=staff, json=manual)
    assert added.status_code == 201, added.text
    saved = added.json()
    assert saved["name"] == "Buyer" and saved["contact_id"] is None
    assert client.post(path, headers=staff, json={"email": "buyer@example.test"}).status_code == 409

    contact_details = {"first_name": "Ada", "last_name": "Buyer", "email": "ada@example.test"}
    contact = client.post(
        "/api/contacts", headers=staff, json={**contact_details, "company_id": company}
    )
    assert contact.status_code == 201, contact.text
    contact_id = contact.json()["id"]
    unaffiliated = client.post(
        "/api/contacts", headers=staff, json={**contact_details, "email": "outside@example.test"}
    )
    assert unaffiliated.status_code == 201, unaffiliated.text
    assert (
        client.post(path, headers=staff, json={"contact_id": unaffiliated.json()["id"]}).status_code
        == 422
    )
    assert (
        client.post(path, headers=staff, json={"contact_id": contact_id, **manual}).status_code
        == 422
    )
    added = client.post(path, headers=auth["lead"], json={"contact_id": contact_id})
    assert added.status_code == 201, added.text
    selected = added.json()
    assert selected["name"] == "Ada Buyer" and selected["email"] == "ada@example.test"
    assert selected["contact_id"] == contact_id
    result = client.get(path, headers=staff)
    assert result.headers["cache-control"] == "no-store"
    assert result.json() == [saved, selected]
    assert client.get(url + "/email", headers=staff).json()["recipients"] == [saved, selected]

    other_quote = create_quote(client, auth, company)
    assert (
        client.delete(other_quote + "/recipients/" + saved["id"], headers=staff).status_code == 404
    )
    remove = path + "/" + saved["id"]
    assert client.delete(remove, headers=auth["other"]).status_code == 404
    assert client.delete(remove, headers=staff).status_code == 204
    assert client.get(path, headers=staff).json() == [selected]
    activity = client.get(url + "/activity", headers=staff).json()["items"]
    assert {(item["kind"], item["detail"]) for item in activity} >= {
        ("recipient_removed", manual["email"]),
        ("recipient_added", selected["email"]),
        ("recipient_added", manual["email"]),
    }


@pytest.mark.parametrize("decision", ["accepted", "rejected"])
def test_timeline_combines_staff_approval_email_and_portal_events(
    template_client, monkeypatch, decision
):
    client, auth, company = template_client
    staff = auth["rep"]
    messages = []
    fake_smtp(monkeypatch, lambda message: messages.append(message) or {})
    url = create_quote(client, auth, company)
    activity_path = url + "/activity"
    note_path = activity_path + "/notes"
    assert client.get(activity_path).status_code == 401
    assert client.get(activity_path, headers=auth["other"]).status_code == 404
    assert client.post(note_path, headers=auth["other"], json={"note": "Hidden"}).status_code == 404
    assert client.post(note_path, headers=staff, json={"note": "   "}).status_code == 422
    note = client.post(note_path, headers=staff, json={"note": "Internal margin review"})
    assert note.status_code == 201, note.text
    assert note.json()["actor_name"] == "Rep"

    approval = client.post(url + "/approvals", headers=staff, json={"note": "Review pricing"})
    assert approval.status_code == 201, approval.text
    review = client.post(
        f"{url}/approvals/{approval.json()['id']}/decision",
        headers=auth["lead"],
        json={"decision": "approved", "note": "Pricing confirmed"},
    )
    assert review.status_code == 200, review.text
    issued = client.post(url + "/issue", headers=staff)
    assert issued.status_code == 200, issued.text
    payload = email_payload()
    assert client.post(url + "/email", headers=staff, json=payload).json()["status"] == "sent"
    assert len(messages) == 1

    link = create_link(client, auth, issued.json())
    customer = bearer(link)
    view = client.post(CUSTOMER + "/view", headers=customer)
    assert view.status_code == 200
    assert "Internal margin review" not in view.text
    assert client.get(activity_path, headers=customer).status_code == 401
    assert client.get(url + "/recipients", headers=customer).status_code == 401
    assert client.get(CUSTOMER + "/quotation.pdf", headers=customer).status_code == 200
    assert (
        client.post(
            CUSTOMER + "/comments", headers=customer, json={"comment": "Thanks"}
        ).status_code
        == 204
    )
    response = client.post(CUSTOMER + "/decision", headers=customer, json={"decision": decision})
    assert response.status_code == 200, response.text

    result = client.get(activity_path, headers=staff)
    assert result.status_code == 200, result.text
    assert result.headers["cache-control"] == "no-store"
    assert link["token"] not in result.text
    items = result.json()["items"]
    assert items[-1]["kind"] == "created"
    assert {item["kind"] for item in items} == {
        "created",
        "staff_note",
        "approval_requested",
        "approval_approved",
        "issued",
        "sent",
        "email_sent",
        "viewed",
        "downloaded",
        "commented",
        decision,
        "responded",
    }
    by_kind = {item["kind"]: item for item in items}
    assert by_kind["staff_note"] == note.json()
    assert by_kind["approval_approved"]["actor_name"] == "Lead"
    assert by_kind["commented"]["detail"] == "Thanks"
    assert by_kind[decision]["actor_name"] == "Customer"
    assert by_kind["email_sent"]["detail"] == payload["recipient"]
    assert by_kind["email_sent"]["actor_name"] == "Rep"


def test_activity_pagination(template_client):
    client, auth, company = template_client
    path = create_quote(client, auth, company) + "/activity"
    for i in range(26):
        assert (
            client.post(path + "/notes", headers=auth["rep"], json={"note": str(i)}).status_code
            == 201
        )
    recent = client.get(path, headers=auth["rep"]).json()
    older = client.get(path, headers=auth["rep"], params={"offset": 25}).json()
    assert recent["has_more"]
    assert not older["has_more"]
    assert [item["kind"] for item in older["items"]] == ["staff_note", "created"]
    items = recent["items"] + older["items"]
    assert len(recent["items"]) == 25 and len({item["id"] for item in items}) == 27
    assert {item["detail"] for item in items if item["kind"] == "staff_note"} == {
        str(i) for i in range(26)
    }
    assert items == sorted(items, key=lambda item: (item["occurred_at"], item["id"]), reverse=True)


def test_simultaneous_recipient_updates_preserve_data(template_client):
    client, auth, company = template_client
    url = create_quote(client, auth, company)
    path = url + "/recipients"
    barrier = Barrier(3, timeout=5)

    def save(email):
        barrier.wait()
        return client.post(path, headers=auth["rep"], json={"email": email})

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(
            pool.map(save, ["buyer@example.test", "BUYER@example.test", "other@example.test"])
        )
    assert sorted(response.status_code for response in results) == [201, 201, 409]
    saved = client.get(path, headers=auth["rep"]).json()
    assert {item["email"].lower() for item in saved} == {"buyer@example.test", "other@example.test"}
    activity = client.get(url + "/activity", headers=auth["rep"]).json()["items"]
    assert [item["kind"] for item in activity].count("recipient_added") == 2
