"""Public index of fund pages (investfunds.ru id -> ISIN) for fund payouts."""
from alembic import op
import sqlalchemy as sa

revision = "d4f6a8b0c2e3"
down_revision = "c3e5f7a9b1d2"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "fund_sources",
        sa.Column("fund_id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("isin", sa.String(12), nullable=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_fund_sources_isin", "fund_sources", ["isin"])


def downgrade():
    op.drop_index("ix_fund_sources_isin", table_name="fund_sources")
    op.drop_table("fund_sources")
