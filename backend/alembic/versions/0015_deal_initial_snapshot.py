"""Add initial_stage_id and initial_owner_id snapshot fields to deals.

Revision ID: 0015_deal_initial_snapshot
Revises: 0014_notifications_lead
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015_deal_initial_snapshot"
down_revision: str | None = "0014_notifications_lead"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "deals",
        sa.Column(
            "initial_stage_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("pipeline_stages.id", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.add_column(
        "deals",
        sa.Column(
            "initial_owner_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.execute(
        "UPDATE deals SET initial_stage_id = COALESCE("
        "(SELECT previous_stage_id FROM deal_stage_history "
        "WHERE deal_stage_history.deal_id = deals.id "
        "ORDER BY changed_at, id LIMIT 1), stage_id), initial_owner_id = owner_id "
        "WHERE initial_stage_id IS NULL OR initial_owner_id IS NULL"
    )


def downgrade() -> None:
    op.drop_column("deals", "initial_owner_id")
    op.drop_column("deals", "initial_stage_id")
