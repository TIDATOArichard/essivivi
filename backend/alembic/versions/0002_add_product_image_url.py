"""Add image_url column to products for real beverage photography.

Revision ID: 0002_add_product_image_url
Revises: 0001_initial_postgis
Create Date: 2026-12-19 12:55:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0002_add_product_image_url"
down_revision: str | None = "0001_initial_postgis"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "products",
        sa.Column(
            "image_url",
            sa.String(length=255),
            nullable=False,
            server_default="/images/products/flag-speciale.jpg",
        ),
    )


def downgrade() -> None:
    op.drop_column("products", "image_url")
