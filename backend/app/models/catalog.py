"""Beverage catalog, warehouse stocks, embedded driver stocks, and movements."""

from datetime import datetime
from typing import TYPE_CHECKING, Any
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import (
    Model3DType,
    ProductCategory,
    RestockRequestStatus,
    StockMovementType,
)

if TYPE_CHECKING:
    from app.models.geography import Warehouse
    from app.models.user import DriverProfile

JSONVariant = JSON().with_variant(JSONB, "postgresql")


class Product(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Beverage product sold by ESSIVIVI (bottles, cans, crates)."""

    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("unit_price_fcfa >= 0", name="unit_price_non_negative"),
        CheckConstraint("volume_ml > 0", name="volume_positive"),
    )

    sku: Mapped[str] = mapped_column(String(48), nullable=False, unique=True, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    brand: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    category: Mapped[ProductCategory] = mapped_column(
        Enum(ProductCategory, name="product_category", native_enum=False),
        nullable=False,
        index=True,
    )
    packaging: Mapped[str] = mapped_column(String(80), nullable=False)
    volume_ml: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price_fcfa: Mapped[int] = mapped_column(Integer, nullable=False)
    crate_size: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    color_hex: Mapped[str] = mapped_column(String(16), default="#f59e0b", nullable=False)
    model_3d_type: Mapped[Model3DType] = mapped_column(
        Enum(Model3DType, name="model_3d_type", native_enum=False),
        default=Model3DType.BOTTLE,
        nullable=False,
    )
    model_3d_path: Mapped[str] = mapped_column(
        String(255),
        default="/models/essivivi_bottle.glb",
        nullable=False,
    )
    image_url: Mapped[str] = mapped_column(
        String(255),
        default="/images/products/flag-speciale.jpg",
        nullable=False,
    )
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    warehouse_stocks: Mapped[list["WarehouseStock"]] = relationship(back_populates="product")
    driver_stocks: Mapped[list["DriverStock"]] = relationship(back_populates="product")


class WarehouseStock(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Inventory per product in an ESSIVIVI warehouse."""

    __tablename__ = "warehouse_stocks"
    __table_args__ = (
        UniqueConstraint("warehouse_id", "product_id", name="uq_warehouse_product"),
        CheckConstraint("quantity >= 0", name="wh_qty_non_negative"),
        CheckConstraint("reserved_quantity >= 0", name="wh_reserved_non_negative"),
    )

    warehouse_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reserved_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=25, nullable=False)

    warehouse: Mapped["Warehouse"] = relationship(back_populates="stocks")
    product: Mapped["Product"] = relationship(back_populates="warehouse_stocks")

    @property
    def available_quantity(self) -> int:
        return max(0, self.quantity - self.reserved_quantity)


class DriverStock(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Embedded inventory currently loaded inside a driver's vehicle."""

    __tablename__ = "driver_stocks"
    __table_args__ = (
        UniqueConstraint("driver_id", "product_id", name="uq_driver_product"),
        CheckConstraint("quantity >= 0", name="drv_qty_non_negative"),
        CheckConstraint("reserved_quantity >= 0", name="drv_reserved_non_negative"),
    )

    driver_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("driver_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reserved_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    driver: Mapped["DriverProfile"] = relationship(back_populates="stocks")
    product: Mapped["Product"] = relationship(back_populates="driver_stocks")

    @property
    def available_quantity(self) -> int:
        return max(0, self.quantity - self.reserved_quantity)


class StockMovement(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Immutable ledger of every stock change across warehouses and vehicles."""

    __tablename__ = "stock_movements"

    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    movement_type: Mapped[StockMovementType] = mapped_column(
        Enum(StockMovementType, name="stock_movement_type", native_enum=False),
        nullable=False,
        index=True,
    )
    warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
    )
    driver_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("driver_profiles.id", ondelete="SET NULL"),
        nullable=True,
    )
    order_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("orders.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    quantity_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)


class RestockRequest(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Driver request to return to an ESSIVIVI store for vehicle replenishment."""

    __tablename__ = "restock_requests"

    driver_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("driver_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    warehouse_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[RestockRequestStatus] = mapped_column(
        Enum(RestockRequestStatus, name="restock_request_status", native_enum=False),
        default=RestockRequestStatus.PENDING,
        nullable=False,
        index=True,
    )
    requested_items: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONVariant,
        default=list,
        nullable=False,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    driver: Mapped["DriverProfile"] = relationship(back_populates="restock_requests")
