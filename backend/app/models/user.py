"""User, DriverProfile, and ClientProfile ORM models."""

from datetime import datetime
from typing import TYPE_CHECKING, Any
import uuid

from geoalchemy2 import Geometry
from sqlalchemy import Boolean, DateTime, Enum, Float, ForeignKey, Integer, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import ClientType, DriverStatus, UserRole, VehicleType

if TYPE_CHECKING:
    from app.models.catalog import DriverStock, RestockRequest
    from app.models.geography import Zone
    from app.models.order import Order, OrderAssignment, Review
    from app.models.tracking import DriverLocation


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Platform account for Manager, Driver, or Client."""

    __tablename__ = "users"

    full_name: Mapped[str] = mapped_column(String(140), nullable=False)
    email: Mapped[str] = mapped_column(String(180), nullable=False, unique=True, index=True)
    phone: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(
        Enum(UserRole, name="user_role", native_enum=False),
        nullable=False,
        index=True,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    avatar_url: Mapped[str | None] = mapped_column(String(255), nullable=True)

    driver_profile: Mapped["DriverProfile | None"] = relationship(
        back_populates="user",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
    )
    client_profile: Mapped["ClientProfile | None"] = relationship(
        back_populates="user",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
    )
    orders: Mapped[list["Order"]] = relationship(
        back_populates="client",
        foreign_keys="Order.client_id",
    )


class DriverProfile(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Real-time driver status, vehicle capacity, GPS position, and performance metrics."""

    __tablename__ = "driver_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    vehicle_type: Mapped[VehicleType] = mapped_column(
        Enum(VehicleType, name="vehicle_type", native_enum=False),
        default=VehicleType.TRICYCLE,
        nullable=False,
    )
    vehicle_plate: Mapped[str] = mapped_column(String(32), nullable=False)
    max_capacity_crates: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    status: Mapped[DriverStatus] = mapped_column(
        Enum(DriverStatus, name="driver_status", native_enum=False),
        default=DriverStatus.OFFLINE,
        nullable=False,
        index=True,
    )
    current_lat: Mapped[float] = mapped_column(Float, default=6.1612, nullable=False)
    current_lng: Mapped[float] = mapped_column(Float, default=1.2218, nullable=False)
    current_location: Mapped[Any] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    heading_deg: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    speed_kmh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    last_location_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    rating_avg: Mapped[float] = mapped_column(Float, default=5.0, nullable=False)
    rating_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_deliveries: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_earnings_fcfa: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    active_orders_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    user: Mapped["User"] = relationship(back_populates="driver_profile")
    stocks: Mapped[list["DriverStock"]] = relationship(
        back_populates="driver",
        cascade="all, delete-orphan",
    )
    assigned_orders: Mapped[list["Order"]] = relationship(back_populates="assigned_driver")
    assignments: Mapped[list["OrderAssignment"]] = relationship(back_populates="driver")
    locations: Mapped[list["DriverLocation"]] = relationship(
        back_populates="driver",
        cascade="all, delete-orphan",
    )
    restock_requests: Mapped[list["RestockRequest"]] = relationship(back_populates="driver")
    reviews: Mapped[list["Review"]] = relationship(back_populates="driver")


class ClientProfile(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Client profile, establishment metadata, default GPS point, and loyalty stats."""

    __tablename__ = "client_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    business_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    client_type: Mapped[ClientType] = mapped_column(
        Enum(ClientType, name="client_type", native_enum=False),
        default=ClientType.PARTICULIER,
        nullable=False,
    )
    default_address: Mapped[str] = mapped_column(
        String(255),
        default="Lomé, Togo",
        nullable=False,
    )
    zone_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("zones.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    default_lat: Mapped[float] = mapped_column(Float, default=6.1585, nullable=False)
    default_lng: Mapped[float] = mapped_column(Float, default=1.2195, nullable=False)
    default_location: Mapped[Any] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    total_orders: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_spent_fcfa: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    regularity_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    loyalty_points: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_order_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    user: Mapped["User"] = relationship(back_populates="client_profile")
    zone: Mapped["Zone | None"] = relationship(back_populates="clients")
