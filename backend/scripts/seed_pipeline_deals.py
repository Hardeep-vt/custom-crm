"""Insert repeatable sample pipelines and deals into the configured database."""

from datetime import date, timedelta
from decimal import Decimal
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import Company, Contact, Deal, Pipeline, PipelineStage, User

PIPELINES = (
    "New Business",
    "Inbound Leads",
    "Outbound Prospecting",
    "Enterprise Sales",
    "SMB Sales",
    "Partnerships",
    "Renewals",
    "Upsell and Cross-sell",
)
STAGES = (
    ("Qualification", False, False),
    ("Discovery", False, False),
    ("Solution Fit", False, False),
    ("Proposal", False, False),
    ("Negotiation", False, False),
    ("Closed Won", True, False),
    ("Closed Lost", False, True),
)
DEAL_TEMPLATES = (
    ("Platform rollout", 2, Decimal("18500.00"), "medium", 24),
    ("Annual subscription", 3, Decimal("42000.00"), "high", 45),
    ("Services expansion", 4, Decimal("12750.00"), "low", 60),
)
SALES_PIPELINE = "Sales Pipeline"
SALES_STAGES = (
    ("Initial Contact", False, False),
    ("Qualification", False, False),
    ("Discovery", False, False),
    ("Presentation / Demo", False, False),
    ("Proposal", False, False),
    ("Negotiation", False, False),
    ("Closed Won", True, False),
    ("Closed Lost", False, True),
)


def sample_id(kind: str, name: str) -> UUID:
    """Return a stable UUID so rerunning this script does not duplicate sample rows."""
    return uuid5(NAMESPACE_URL, f"custom-crm-sample:{kind}:{name}")


def ensure_sales_pipeline(session: Session) -> tuple[Pipeline, bool]:
    """Ensure the named Sales Pipeline and its ordered stages exist exactly once."""
    pipeline = session.scalar(select(Pipeline).where(Pipeline.name == SALES_PIPELINE))
    created = pipeline is None
    if pipeline is None:
        pipeline = Pipeline(id=sample_id("pipeline", SALES_PIPELINE), name=SALES_PIPELINE)
        session.add(pipeline)
        session.flush()

    for sort_order, (stage_name, is_won, is_lost) in enumerate(SALES_STAGES, start=1):
        stage = session.scalar(
            select(PipelineStage).where(
                PipelineStage.pipeline_id == pipeline.id,
                PipelineStage.name == stage_name,
            )
        )
        if stage is None:
            stage = PipelineStage(
                id=sample_id("sales-stage", stage_name),
                pipeline_id=pipeline.id,
                name=stage_name,
                sort_order=sort_order,
                is_won=is_won,
                is_lost=is_lost,
            )
            session.add(stage)
        else:
            stage.sort_order = sort_order
            stage.is_won = is_won
            stage.is_lost = is_lost
    return pipeline, created


def main() -> None:
    with SessionLocal.begin() as session:
        companies = list(session.scalars(select(Company).order_by(Company.name)))
        owners = list(
            session.scalars(
                select(User).where(User.is_active.is_(True)).order_by(User.name, User.id)
            )
        )
        if not companies:
            raise RuntimeError(
                "No companies exist in the database; add companies before seeding deals."
            )
        if not owners:
            raise RuntimeError(
                "No active users exist in the database; add users before seeding deals."
            )

        contacts_by_company: dict[object, list[Contact]] = {}
        for contact in session.scalars(
            select(Contact)
            .where(Contact.company_id.is_not(None), Contact.archived_at.is_(None))
            .order_by(Contact.first_name, Contact.last_name)
        ):
            contacts_by_company.setdefault(contact.company_id, []).append(contact)

        pipeline_count = deal_count = 0
        for pipeline_index, pipeline_name in enumerate(PIPELINES):
            pipeline_id = sample_id("pipeline", pipeline_name)
            pipeline = session.get(Pipeline, pipeline_id)
            if pipeline is None:
                pipeline = Pipeline(id=pipeline_id, name=f"[Sample] {pipeline_name}")
                session.add(pipeline)
                session.flush()
                pipeline_count += 1

            stages_by_order: dict[int, PipelineStage] = {}
            for sort_order, (stage_name, is_won, is_lost) in enumerate(STAGES, start=1):
                stage_id = sample_id("stage", f"{pipeline_name}:{stage_name}")
                stage = session.get(PipelineStage, stage_id)
                if stage is None:
                    stage = PipelineStage(
                        id=stage_id,
                        pipeline_id=pipeline.id,
                        name=stage_name,
                        sort_order=sort_order,
                        is_won=is_won,
                        is_lost=is_lost,
                    )
                    session.add(stage)
                stages_by_order[sort_order] = stage

            for deal_index, (deal_label, stage_order, amount, priority, close_days) in enumerate(
                DEAL_TEMPLATES
            ):
                deal_key = f"{pipeline_name}:{deal_label}"
                deal_id = sample_id("deal", deal_key)
                if session.get(Deal, deal_id) is not None:
                    continue

                company_index = (pipeline_index * len(DEAL_TEMPLATES) + deal_index) % len(companies)
                company = companies[company_index]
                contact_options = contacts_by_company.get(company.id, [])
                session.add(
                    Deal(
                        id=deal_id,
                        name=f"[Sample] {company.name} - {deal_label}",
                        pipeline_id=pipeline.id,
                        stage_id=stages_by_order[stage_order].id,
                        company_id=company.id,
                        owner_id=owners[(pipeline_index + deal_index) % len(owners)].id,
                        primary_contact_id=(
                            contact_options[deal_index % len(contact_options)].id
                            if contact_options
                            else None
                        ),
                        expected_close_date=date.today()
                        + timedelta(days=close_days + pipeline_index * 4),
                        priority=priority,
                        amount=amount + Decimal(pipeline_index * 1250),
                    )
                )
                deal_count += 1

        _, sales_pipeline_created = ensure_sales_pipeline(session)
        pipeline_count += int(sales_pipeline_created)

        session.flush()
        print(
            f"Sample data ready: {len(PIPELINES) + 1} pipelines, "
            f"{len(PIPELINES) * len(STAGES) + len(SALES_STAGES)} stages, and "
            f"{len(PIPELINES) * len(DEAL_TEMPLATES)} deals. "
            f"Inserted this run: {pipeline_count} pipelines and {deal_count} deals."
        )


if __name__ == "__main__":
    main()
