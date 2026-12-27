import json
from uuid import UUID, uuid4

import pytest
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import QuoteDraft

PATH = "/api/quote-extra-fields"
DRAFTS = "/api/quote-drafts"


def create_field(client, auth, field_type="text", **overrides):
    payload = {"label": field_type.title(), "field_type": field_type, **overrides}
    if field_type == "dropdown":
        payload.setdefault("options", ["Standard", "Expedited"])
    response = client.post(PATH, headers=auth["lead"], json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def edit_field(client, auth, field, **changes):
    payload = {key: value for key, value in field.items() if key != "id"}
    response = client.put(
        f"{PATH}/{field['id']}", headers=auth["lead"], json={**payload, **changes}
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_extra_field_permissions_ordering_and_activation(template_client):
    client, auth, _ = template_client
    first = create_field(client, auth, label="Purchase order", help_text="  Customer reference.  ")
    second = create_field(client, auth, "number", sort_order=10)
    hidden = create_field(client, auth, "checkbox", active=False)
    assert client.get(PATH + "/options").status_code == 401
    assert client.get(PATH, headers=auth["rep"]).status_code == 403
    assert (
        client.post(
            PATH,
            headers=auth["rep"],
            json={
                "label": "Blocked",
                "field_type": "text",
            },
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"{PATH}/{first['id']}",
            headers=auth["rep"],
            json={
                "label": "Blocked",
                "field_type": "text",
            },
        ).status_code
        == 403
    )
    assert first["help_text"] == "Customer reference."
    first = edit_field(client, auth, first, sort_order=20)
    assert client.get(PATH, headers=auth["lead"]).json() == [hidden, second, first]
    assert client.get(PATH + "/options", headers=auth["rep"]).json() == [second, first]
    hidden = edit_field(client, auth, hidden, active=True)
    assert client.get(PATH + "/options", headers=auth["rep"]).json() == [hidden, second, first]


@pytest.mark.parametrize(
    ("field_type", "options"),
    [("dropdown", []), ("dropdown", ["A", " A "]), ("dropdown", [" "]), ("text", ["A"])],
)
def test_invalid_dropdown_configuration(template_client, field_type, options):
    client, auth, _ = template_client
    response = client.post(
        PATH,
        headers=auth["lead"],
        json={"label": "Custom", "field_type": field_type, "options": options},
    )
    assert response.status_code == 422


@pytest.mark.parametrize(
    ("field_type", "value"),
    [
        ("text", 4),
        ("text", "x" * 2001),
        ("number", "2.5"),
        ("number", True),
        ("date", "2026-02-29"),
        ("date", "2026-12-01T00:00:00"),
        ("date", "20261201"),
        ("dropdown", "expedited"),
        ("dropdown", ""),
        ("checkbox", "false"),
        ("checkbox", 0),
    ],
)
def test_create_quote_rejects_wrong_field_values(template_client, field_type, value):
    client, auth, company = template_client
    field = create_field(client, auth, field_type)
    response = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={**default_payload(company), "extra_field_values": {field["id"]: value}},
    )
    assert response.status_code == 422
    assert field["label"] in response.json()["detail"]


def test_number_rejects_nonfinite_json_value(template_client):
    client, auth, company = template_client
    field = create_field(client, auth, "number")
    payload = {**default_payload(company), "extra_field_values": {field["id"]: "overflow"}}
    response = client.post(
        DRAFTS,
        headers={**auth["rep"], "Content-Type": "application/json"},
        content=json.dumps(payload).replace('"overflow"', "1e999"),
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "Number: Enter a finite number."


def test_required_optional_and_unavailable_fields(template_client, db_session):
    client, auth, company = template_client
    original = client.post(DRAFTS, headers=auth["rep"], json=default_payload(company))
    assert original.status_code == 201
    assert original.json()["extra_fields"] == []
    original_id = original.json()["id"]
    legacy_draft = db_session.get(QuoteDraft, UUID(original_id))
    legacy_draft.details = {
        key: value for key, value in legacy_draft.details.items() if key != "extra_fields"
    }
    db_session.commit()
    optional = create_field(client, auth, "number")
    required = create_field(client, auth, label="Project", required=True)
    checkbox = create_field(client, auth, "checkbox", required=True)
    hidden = create_field(client, auth, "date", active=False, required=True)

    def create(values):
        return client.post(
            DRAFTS,
            headers=auth["rep"],
            json={**default_payload(company), "extra_field_values": values},
        )

    for values in ({}, {required["id"]: None}, {required["id"]: "   "}):
        response = create(values)
        assert response.status_code == 422
        assert response.json()["detail"] == "Project: This field is required."

    values = {required["id"]: "Launch", checkbox["id"]: False}
    response = create(values)
    assert response.status_code == 422
    assert response.json()["detail"] == "Checkbox: This checkbox must be checked."
    values[checkbox["id"]] = True
    for key in (hidden["id"], str(uuid4())):
        response = create({**values, key: "2026-12-26"})
        assert response.status_code == 422
        assert "unknown or inactive" in response.json()["detail"]
    response = create(values)
    assert response.status_code == 201, response.text
    assert {item["id"]: item["value"] for item in response.json()["extra_fields"]} == {
        optional["id"]: None,
        required["id"]: "Launch",
        checkbox["id"]: True,
    }
    assert client.get(f"{DRAFTS}/{original_id}", headers=auth["rep"]).json()["extra_fields"] == []


@pytest.mark.parametrize("number", [0, -12.75])
def test_all_field_types_round_trip_to_quote_details_and_issued_snapshot(template_client, number):
    client, auth, company = template_client
    cases = [
        ("text", "  Site A  ", "Site A"),
        ("number", number, number),
        ("date", "2028-02-29", "2028-02-29"),
        ("dropdown", "Expedited", "Expedited"),
        ("checkbox", False, False),
    ]
    definitions = [
        create_field(client, auth, field_type, sort_order=order)
        for order, (field_type, _, _) in enumerate(cases)
    ]
    values = {field["id"]: case[1] for field, case in zip(definitions, cases, strict=True)}
    created = client.post(
        DRAFTS, headers=auth["rep"], json={**default_payload(company), "extra_field_values": values}
    )
    assert created.status_code == 201, created.text
    fields = created.json()["extra_fields"]
    assert fields == [
        {
            "id": field["id"],
            "label": field["label"],
            "field_type": field["field_type"],
            "value": case[2],
        }
        for field, case in zip(definitions, cases, strict=True)
    ]
    assert fields[-1]["value"] is False
    edit_field(client, auth, definitions[0], label="Updated label", sort_order=20, active=False)
    edit_field(client, auth, definitions[3], options=["Standard"])

    resource = f"{DRAFTS}/{created.json()['id']}"
    assert client.get(resource, headers=auth["rep"]).json()["extra_fields"] == fields
    assert client.get(resource, headers=auth["other"]).status_code == 404
    issued = client.post(resource + "/issue", headers=auth["rep"])
    assert issued.status_code == 200, issued.text
    assert issued.json()["extra_fields"] == fields
    assert client.get(resource, headers=auth["rep"]).json()["extra_fields"] == fields
