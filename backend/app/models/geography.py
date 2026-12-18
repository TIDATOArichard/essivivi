"""Geographic models for Lomé neighborhoods (Zones) and Warehouses."""

from typing import TYPE_CHECKING, Any

from geoalchemy2 import Geometry
from sqlalchemy import Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.catalog import WarehouseStock
    from app.models.order import Order
    from app.models.user import ClientProfile


class Zone(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Commercial delivery zone / neighborhood in Lomé (Bè, Tokoin, Agoè, etc.)."""

    __tablename__ = "zones"

    name: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    slug: Mapped[str] = mapped_column(String(100), nullable=False, unique=True, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    center_lng: Mapped[float] = mapped_column(Float, nullable=False)
    boundary: Mapped[Any] = mapped_column(
        Geometry(geometry_type="POLYGON", srid=4326, spatial_index=True),
        nullable=False,
    )
    polygon_geojson: Mapped[str | None] = mapped_column(Text, nullable=True)
    color_hex: Mapped[str] = mapped_column(String(16), default="#0ea5e9", nullable=False)
    base_delivery_fee_fcfa: Mapped[int] = mapped_column(Integer, default=500, nullable=False)

    clients: Mapped[list["ClientProfile"]] = relationship(back_populates="zone")
    orders: Mapped[list["Order"]] = relationship(back_populates="zone")


class Warehouse(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """ESSIVIVI beverage depot / store location in Lomé."""

    __tablename__ = "warehouses"

    name: Mapped[str] = mapped_column(String(140), nullable=False)
    code: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    address: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str] = mapped_column(String(32), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    location: Mapped[Any] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    is_main: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    stocks: Mapped[list["WarehouseStock"]] = relationship(
        back_populates="warehouse",
        cascade="all, delete-orphan",
    )
    orders: Mapped[list["Order"]] = relationship(back_populates="warehouse")
