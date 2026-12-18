"""Create a repeatable, fictional SaaS sales dataset in a development database."""

import argparse
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select

from app.db import SessionLocal
from app.models import (
    Company,
    CompanyNote,
    Contact,
    ContactCompanyHistory,
    ContactNote,
    Task,
    User,
)
from app.seed import DEVELOPMENT_USERS, seed_users

COMPANY_NAMES = (
    "Northstar Analytics",
    "Bluebird Health",
    "Cedar Logistics",
    "Atlas Learning",
    "Harbor Retail",
    "Summit Finance",
    "Brightline Media",
    "Orbit Travel",
    "Evergreen Energy",
    "Nimbus Software",
    "Redwood Manufacturing",
    "Clearwater Labs",
    "Pioneer Foods",
    "Silverline Consulting",
    "Maple Property",
    "Sunrise Telecom",
    "Cobalt Security",
    "Lighthouse Fitness",
    "Riverbend Legal",
    "Acorn Commerce",
)
FIRST_NAMES = (
    "Ava",
    "Liam",
    "Maya",
    "Noah",
    "Zoe",
    "Ethan",
    "Isha",
    "Lucas",
    "Nina",
    "Oliver",
    "Sara",
    "Leo",
    "Priya",
    "James",
    "Ella",
    "Arjun",
)
LAST_NAMES = (
    "Shah",
    "Patel",
    "Singh",
    "Khan",
    "Brown",
    "Chen",
    "Garcia",
    "Wilson",
    "Miller",
    "Taylor",
    "Das",
    "Rao",
    "Martin",
    "Lee",
    "Scott",
    "Young",
)
INDUSTRIES = ("Technology", "Healthcare", "Logistics", "Education", "Retail", "Finance")
CITIES = ("New York", "San Francisco", "Chicago", "Austin", "Boston", "Seattle")


def demo_id(kind: str, number: int):
    return uuid5(NAMESPACE_URL, f"custom-crm-demo-v1/{kind}/{number}")


def add_missing(session, record) -> bool:
    if session.get(type(record), record.id) is not None:
        return False
    session.add(record)
    return True


def seed_demo(*, allow_remote: bool = False, now: datetime | None = None) -> dict[str, int]:
    # This also enforces the existing local-only safety rule and creates demo login accounts.
    seed_users(allow_remote=allow_remote)
    now = now or datetime.now(UTC)
    start = now - timedelta(days=730)
    counts: dict[str, int] = {}

    with SessionLocal.begin() as session:
        emails = [row[1] for row in DEVELOPMENT_USERS]
        users = {
            user.email: user for user in session.scalars(select(User).where(User.email.in_(emails)))
        }
        reps = [users[f"rep{i}@crm.local"] for i in (1, 2, 3)]
        lead = users["lead@crm.local"]

        companies = []
        counts["companies"] = 0
        for index, name in enumerate(COMPANY_NAMES):
            owner = reps[index % len(reps)]
            created = start + timedelta(days=15 + index * 34)
            company = Company(
                id=demo_id("company", index),
                name=name,
                owner_id=owner.id,
                industry=INDUSTRIES[index % len(INDUSTRIES)],
                city=CITIES[index % len(CITIES)],
                employee_count=20 + index * 17,
                annual_revenue=Decimal(250000 + index * 85000),
                expected_team_size=15 + index * 6,
                website=f"https://demo-{index + 1}.example",
                customer_since=(created + timedelta(days=60)).date() if index % 3 == 0 else None,
                created_at=created,
            )
            counts["companies"] += add_missing(session, company)
            companies.append(company)
        session.flush()

        contacts = []
        counts["contacts"] = 0
        counts["contact_company_history"] = 0
        for index in range(40):
            company = companies[index // 2]
            created = company.created_at + timedelta(days=5 + index % 19)
            contact = Contact(
                id=demo_id("contact", index),
                first_name=FIRST_NAMES[index % len(FIRST_NAMES)],
                last_name=LAST_NAMES[(index * 3) % len(LAST_NAMES)],
                email=f"contact{index + 1}@demo-{index // 2 + 1}.example",
                position=("VP Sales", "Operations Lead", "Founder", "IT Manager")[index % 4],
                role=("Decision maker", "Influencer", "User", "Other")[index % 4],
                owner_id=company.owner_id,
                company_id=company.id,
                created_at=created,
            )
            counts["contacts"] += add_missing(session, contact)
            contacts.append(contact)
            history = ContactCompanyHistory(
                id=demo_id("history", index),
                contact_id=contact.id,
                company_id=company.id,
                started_at=created,
                created_at=created,
            )
            counts["contact_company_history"] += add_missing(session, history)
        session.flush()

        counts["company_notes"] = 0
        counts["contact_notes"] = 0
        for index in range(40):
            company = companies[index % 20]
            contact = contacts[index]
            noted = contact.created_at + timedelta(days=10 + index % 7)
            company_note = CompanyNote(
                id=demo_id("company-note", index),
                company_id=company.id,
                author_id=reps[index % 3].id,
                body=f"Demo account review {index + 1}: interested in reducing manual reporting.",
                created_at=noted,
            )
            contact_note = ContactNote(
                id=demo_id("contact-note", index),
                contact_id=contact.id,
                author_id=reps[index % 3].id,
                body=(
                    "Discussed team workflow and a possible pilot. Follow up with a tailored demo."
                ),
                created_at=noted,
            )
            counts["company_notes"] += add_missing(session, company_note)
            counts["contact_notes"] += add_missing(session, contact_note)
        session.flush()

        counts["tasks"] = 0
        for index in range(60):
            contact = contacts[(index % 20) * 2]
            company = companies[index % 20]
            due = start + timedelta(days=75 + index * 12)
            done = index % 4 == 0 and due < now
            assignee = reps[index % 3]
            task = Task(
                id=demo_id("task", index),
                title=("Prepare product demo", "Follow up on proposal", "Schedule intro meeting")[
                    index % 3
                ],
                description="Demo task / meeting reminder for the sales workflow.",
                due_at=due,
                status="done" if done else "open",
                assignee_id=assignee.id,
                created_by_id=lead.id if index % 5 == 0 else assignee.id,
                completed_at=due - timedelta(days=1) if done else None,
                source="lead-assigned" if index % 5 == 0 else "manual",
                company_id=company.id,
                contact_id=contact.id,
                created_at=min(due - timedelta(days=14), now - timedelta(days=1)),
            )
            counts["tasks"] += add_missing(session, task)

    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--allow-remote", action="store_true", help="only for an isolated demo database"
    )
    args = parser.parse_args()
    counts = seed_demo(allow_remote=args.allow_remote)
    print("Created demo records: " + ", ".join(f"{key}={value}" for key, value in counts.items()))


if __name__ == "__main__":
    main()
