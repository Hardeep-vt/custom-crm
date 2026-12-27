"""Associate customer actions with the quotation link used."""

import sqlalchemy as sa

from alembic import op

revision = "0018_quote_portal_events"
down_revision = "0017_quotes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("quote_events") as table:
        table.add_column(sa.Column("portal_link_id", sa.Uuid(), nullable=True))
        table.create_foreign_key(
            "fk_quote_events_portal_link", "quote_portal_links", ["portal_link_id"], ["id"]
        )
        table.create_index("ix_quote_events_portal_link_id", ["portal_link_id"])


def downgrade() -> None:
    with op.batch_alter_table("quote_events") as table:
        table.drop_index("ix_quote_events_portal_link_id")
        table.drop_constraint("fk_quote_events_portal_link", type_="foreignkey")
        table.drop_column("portal_link_id")
