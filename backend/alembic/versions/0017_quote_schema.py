"""Add quote settings, drafts, issued versions and activity history."""

import sqlalchemy as sa

from alembic import op

revision = "0017_quote_schema"
down_revision = "0015_deal_initial_snapshot"
branch_labels = None
depends_on = None


def identity_columns():
    return [
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    ]


def upgrade():
    op.create_table(
        "quote_settings",
        *identity_columns(),
        sa.Column("feature", sa.String(40), nullable=False),
        sa.Column("key", sa.String(36), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.UniqueConstraint("feature", "key"),
    )
    op.create_table(
        "quote_contract_documents",
        *identity_columns(),
        sa.Column(
            "setting_id", sa.Uuid(), sa.ForeignKey("quote_settings.id"), nullable=False, unique=True
        ),
        sa.Column("filename", sa.String(240), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
    )
    op.create_table(
        "quote_series_counters",
        sa.Column("prefix", sa.String(20), primary_key=True),
        sa.Column("period", sa.String(4), primary_key=True),
        sa.Column("next_number", sa.Integer(), nullable=False),
    )
    op.create_table(
        "quotes",
        *identity_columns(),
        sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id"), nullable=False),
        sa.Column("contact_id", sa.Uuid(), sa.ForeignKey("contacts.id")),
        sa.Column("deal_id", sa.Uuid(), sa.ForeignKey("deals.id")),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("number", sa.String(48), unique=True),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("quote_date", sa.Date(), nullable=False),
        sa.Column("expiry_date", sa.Date(), nullable=False),
        sa.Column("subtotal", sa.Numeric(20, 2), nullable=False),
        sa.Column("total", sa.Numeric(20, 2), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
    )
    op.create_table(
        "quote_versions",
        *identity_columns(),
        sa.Column("quote_id", sa.Uuid(), sa.ForeignKey("quotes.id"), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
        sa.UniqueConstraint("quote_id", "revision"),
    )
    op.create_table(
        "quote_events",
        *identity_columns(),
        sa.Column("quote_id", sa.Uuid(), sa.ForeignKey("quotes.id"), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("detail", sa.String(2000), nullable=False),
    )
    op.create_table(
        "quote_portal_links",
        *identity_columns(),
        sa.Column("version_id", sa.Uuid(), sa.ForeignKey("quote_versions.id"), nullable=False),
        sa.Column("token_digest", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_on", sa.Date(), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False),
        sa.Column("viewed", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "quote_attachments",
        *identity_columns(),
        sa.Column("quote_id", sa.Uuid(), sa.ForeignKey("quotes.id"), nullable=False),
        sa.Column("filename", sa.String(240), nullable=False),
        sa.Column("media_type", sa.String(120), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
    )
    op.create_table(
        "quote_payments",
        *identity_columns(),
        sa.Column("quote_id", sa.Uuid(), sa.ForeignKey("quotes.id"), nullable=False),
        sa.Column("reference", sa.String(120), nullable=False),
        sa.Column("amount", sa.Numeric(20, 2), nullable=False),
        sa.UniqueConstraint("quote_id", "reference"),
    )
    for table, columns in {
        "quotes": ("company_id", "deal_id", "owner_id", "status"),
        "quote_versions": ("quote_id",),
        "quote_events": ("quote_id",),
        "quote_portal_links": ("version_id",),
        "quote_attachments": ("quote_id",),
        "quote_payments": ("quote_id",),
    }.items():
        for column in columns:
            op.create_index(f"ix_{table}_{column}", table, [column])


def downgrade():
    for table in (
        "quote_attachments",
        "quote_payments",
        "quote_portal_links",
        "quote_events",
        "quote_versions",
        "quotes",
        "quote_series_counters",
        "quote_contract_documents",
        "quote_settings",
    ):
        op.drop_table(table)
