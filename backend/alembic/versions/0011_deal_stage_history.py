"""Add deal stage change history.

Revision ID: 0011_deal_stage_history
Revises: 0010_pipelines_deals
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0011_deal_stage_history"
down_revision: str | None = "0010_pipelines_deals"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "deal_stage_history",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "deal_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("deals.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "previous_stage_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("pipeline_stages.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "new_stage_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("pipeline_stages.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "changed_by_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "changed_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_deal_stage_history_deal_changed_at",
        "deal_stage_history",
        ["deal_id", "changed_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_deal_stage_history_deal_changed_at", table_name="deal_stage_history")
    op.drop_table("deal_stage_history")
