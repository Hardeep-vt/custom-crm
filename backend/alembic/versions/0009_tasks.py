"""Add tasks table for self-added and lead-assigned follow-ups and meeting reminders.

Revision ID: 0009_tasks
Revises: 0008_contact_notes
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009_tasks"
down_revision: str | None = "0008_contact_notes"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "tasks",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("assignee_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column(
            "created_by_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id"), nullable=False
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column(
            "company_id", sa.Uuid(as_uuid=True), sa.ForeignKey("companies.id"), nullable=True
        ),
        sa.Column(
            "contact_id", sa.Uuid(as_uuid=True), sa.ForeignKey("contacts.id"), nullable=True
        ),
        sa.CheckConstraint("status IN ('open', 'done')", name="ck_tasks_status"),
    )
    op.create_index("ix_tasks_assignee_due", "tasks", ["assignee_id", "due_at"])


def downgrade() -> None:
    op.drop_index("ix_tasks_assignee_due", table_name="tasks")
    op.drop_table("tasks")
