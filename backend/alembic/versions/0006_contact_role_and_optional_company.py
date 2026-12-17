"""Rename contact buying role and make company optional.

Revision ID: 0006_contact_role
Revises: 0005_contacts
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0006_contact_role"
down_revision: str | None = "0005_contacts"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("contacts") as batch_op:
        batch_op.alter_column(
            "buying_role",
            new_column_name="role",
            existing_type=sa.String(length=32),
            existing_nullable=True,
        )
        batch_op.alter_column(
            "company_id",
            existing_type=sa.Uuid(as_uuid=True),
            nullable=True,
        )


def downgrade() -> None:
    with op.batch_alter_table("contacts") as batch_op:
        batch_op.alter_column(
            "company_id",
            existing_type=sa.Uuid(as_uuid=True),
            nullable=False,
        )
        batch_op.alter_column(
            "role",
            new_column_name="buying_role",
            existing_type=sa.String(length=32),
            existing_nullable=True,
        )
