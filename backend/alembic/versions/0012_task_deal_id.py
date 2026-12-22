"""Add optional deal_id link to tasks.

Revision ID: 0012_task_deal_id
Revises: 0011_deal_stage_history
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0012_task_deal_id"
down_revision: str | None = "0011_deal_stage_history"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tasks",
        sa.Column(
            "deal_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("deals.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_tasks_deal_id", "tasks", ["deal_id"])


def downgrade() -> None:
    op.drop_index("ix_tasks_deal_id", table_name="tasks")
    op.drop_column("tasks", "deal_id")
