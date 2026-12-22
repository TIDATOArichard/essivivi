"""Driver fleet management, status toggles, live GPS, offline queue sync, and earnings."""

from datetime import datetime
from typing import Any
import uuid

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.security import DriverUserDep, ManagerUserDep
from app.db.base import utc_now
from app.db.session import DbSessionDep
from app.models import (
    DriverLocation,
    DriverProfile,
    DriverStatus,
    DriverStock,
    Order,
    OrderStatus,
    Review,
    make_point_wkt,
)
from app.realtime.publisher import realtime_publisher
from app.realtime.socket_manager import process_live_driver_gps
from app.services.audit import add_audit_log

router = APIRouter(prefix="/drivers", tags=["drivers"])


class DriverStockItemBrief(BaseModel):
    product_id: uuid.UUID
    product_sku: str
    product_name: str
    image_url: str
    color_hex: str
    quantity: int
    reserved_quantity: int
    available_quantity: int


class DriverFleetItemOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    full_name: str
    email: str
    phone: str
    is_active: bool
    vehicle_type: str
    vehicle_plate: str
    max_capacity_crates: int
    status: DriverStatus
    current_lat: float
    current_lng: float
    heading_deg: float
    speed_kmh: float
    last_location_at: datetime | None
    rating_avg: float
    rating_count: int
    total_deliveries: int
    total_earnings_fcfa: int
    active_orders_count: int
    stocks: list[DriverStockItemBrief]


class UpdateDriverStatusRequest(BaseModel):
    status: DriverStatus


class DriverGpsPingRequest(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)
    speed_kmh: float = Field(default=0.0, ge=0.0, le=180.0)
    heading_deg: float = Field(default=0.0, ge=0.0, le=360.0)


class OfflineGpsPoint(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)
    speed_kmh: float = 0.0
    heading_deg: float = 0.0
    recorded_at: datetime | None = None


class OfflineActionItem(BaseModel):
    order_id: uuid.UUID
    action: str  # "EN_ROUTE" | "ARRIVED"
    recorded_at: datetime | None = None


class OfflineSyncRequest(BaseModel):
    locations: list[OfflineGpsPoint] = Field(default_factory=list)
    actions: list[OfflineActionItem] = Field(default_factory=list)


class DriverEarningsOut(BaseModel):
    total_earnings_fcfa: int
    today_earnings_fcfa: int
    total_deliveries: int
    today_deliveries: int
    rating_avg: float
    rating_count: int
    recent_deliveries: list[dict[str, Any]]
    recent_reviews: list[dict[str, Any]]


def _serialize_driver_fleet_item(drv: DriverProfile) -> DriverFleetItemOut:
    stocks = [
        DriverStockItemBrief(
            product_id=s.product_id,
            product_sku=s.product.sku,
            product_name=s.product.name,
            image_url=s.product.image_url,
            color_hex=s.product.color_hex,
            quantity=s.quantity,
            reserved_quantity=s.reserved_quantity,
            available_quantity=s.available_quantity,
        )
        for s in sorted(drv.stocks, key=lambda x: x.product.name)
    ]
    return DriverFleetItemOut(
        id=drv.id,
        user_id=drv.user_id,
        full_name=drv.user.full_name,
        email=drv.user.email,
        phone=drv.user.phone,
        is_active=drv.user.is_active,
        vehicle_type=drv.vehicle_type.value,
        vehicle_plate=drv.vehicle_plate,
        max_capacity_crates=drv.max_capacity_crates,
        status=drv.status,
        current_lat=drv.current_lat,
        current_lng=drv.current_lng,
        heading_deg=drv.heading_deg,
        speed_kmh=drv.speed_kmh,
        last_location_at=drv.last_location_at,
        rating_avg=drv.rating_avg,
        rating_count=drv.rating_count,
        total_deliveries=drv.total_deliveries,
        total_earnings_fcfa=drv.total_earnings_fcfa,
        active_orders_count=drv.active_orders_count,
        stocks=stocks,
    )


@router.get("")
async def list_drivers_for_manager(
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> list[DriverFleetItemOut]:
    """Return all Lomé drivers with live GPS, status, vehicle, embedded stock, and KPIs."""
    drivers = (
        await session.scalars(
            select(DriverProfile)
            .options(
                selectinload(DriverProfile.user),
                selectinload(DriverProfile.stocks).selectinload(DriverStock.product),
            )
            .order_by(DriverProfile.total_deliveries.desc())
        )
    ).all()
    return [_serialize_driver_fleet_item(d) for d in drivers]


@router.get("/me")
async def get_my_driver_profile(
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> DriverFleetItemOut:
    """Return authenticated driver's complete profile and embedded vehicle stock."""
    drv = await session.scalar(
        select(DriverProfile)
        .options(
            selectinload(DriverProfile.user),
            selectinload(DriverProfile.stocks).selectinload(DriverStock.product),
        )
        .where(DriverProfile.user_id == driver_user.id)
    )
    if drv is None:
        raise HTTPException(status_code=404, detail="Profil livreur introuvable.")
    return _serialize_driver_fleet_item(drv)


@router.patch("/me/status")
async def update_my_driver_status(
    payload: UpdateDriverStatusRequest,
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> DriverFleetItemOut:
    """Toggle driver online/paused/offline availability and notify Manager in real time."""
    drv = await session.scalar(
        select(DriverProfile)
        .options(
            selectinload(DriverProfile.user),
            selectinload(DriverProfile.stocks).selectinload(DriverStock.product),
        )
        .where(DriverProfile.user_id == driver_user.id)
    )
    if drv is None:
        raise HTTPException(status_code=404, detail="Profil livreur introuvable.")

    if payload.status == DriverStatus.OFFLINE and drv.active_orders_count > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Terminez votre livraison en cours avant de passer hors ligne.",
        )

    drv.status = payload.status
    drv.last_location_at = utc_now()
    add_audit_log(
        session,
        action="DRIVER_STATUS_CHANGED",
        entity_type="driver_profile",
        entity_id=str(drv.id),
        actor_user_id=driver_user.id,
        actor_role=driver_user.role.value,
        details={"status": payload.status.value},
    )
    await session.commit()

    await realtime_publisher.emit_driver_status_changed(
        driver_id=str(drv.id),
        user_id=str(driver_user.id),
        driver_name=driver_user.full_name,
        status=drv.status.value,
        active_orders_count=drv.active_orders_count,
        lat=drv.current_lat,
        lng=drv.current_lng,
    )
    return _serialize_driver_fleet_item(drv)


@router.post("/me/location")
async def update_my_driver_location(
    payload: DriverGpsPingRequest,
    driver_user: DriverUserDep,
) -> dict[str, Any]:
    """HTTP fallback endpoint for continuous GPS sharing (delegates to real-time GPS processor)."""
    if driver_user.driver_profile is None:
        raise HTTPException(status_code=404, detail="Profil livreur introuvable.")

    session_info = {
        "user_id": str(driver_user.id),
        "full_name": driver_user.full_name,
        "role": driver_user.role.value,
        "driver_profile_id": str(driver_user.driver_profile.id),
    }
    return await process_live_driver_gps(session_info, payload.model_dump())


@router.post("/me/offline-sync")
async def synchronize_offline_driver_queue(
    payload: OfflineSyncRequest,
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> dict[str, Any]:
    """Synchronize buffered GPS breadcrumbs and stage transitions recorded while offline (§11)."""
    drv = driver_user.driver_profile
    if drv is None:
        raise HTTPException(status_code=404, detail="Profil livreur introuvable.")

    now = utc_now()
    synced_locations = 0
    for pt in payload.locations:
        ts = pt.recorded_at or now
        session.add(
            DriverLocation(
                driver_id=drv.id,
                lat=pt.lat,
                lng=pt.lng,
                location=make_point_wkt(pt.lat, pt.lng),
                speed_kmh=pt.speed_kmh,
                heading_deg=pt.heading_deg,
                is_offline_synced=True,
                recorded_at=ts,
            )
        )
        drv.current_lat = pt.lat
        drv.current_lng = pt.lng
        drv.current_location = make_point_wkt(pt.lat, pt.lng)
        drv.last_location_at = now
        synced_locations += 1

    synced_actions = 0
    for act in payload.actions:
        order = await session.scalar(
            select(Order).where(
                Order.id == act.order_id,
                Order.assigned_driver_id == drv.id,
            )
        )
        if order is None or order.status in (OrderStatus.DELIVERED, OrderStatus.CANCELLED):
            continue
        if act.action == "EN_ROUTE" and order.status in (
            OrderStatus.ASSIGNED,
            OrderStatus.ACCEPTED,
            OrderStatus.RESTOCKING,
        ):
            order.status = OrderStatus.EN_ROUTE
            order.en_route_at = act.recorded_at or now
            synced_actions += 1
        elif act.action == "ARRIVED" and order.status in (
            OrderStatus.ACCEPTED,
            OrderStatus.EN_ROUTE,
        ):
            order.status = OrderStatus.ARRIVED
            order.arrived_at = act.recorded_at or now
            synced_actions += 1

    await session.commit()
    return {
        "ok": True,
        "synced_locations": synced_locations,
        "synced_actions": synced_actions,
    }


@router.get("/me/earnings")
async def get_my_driver_earnings(
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> DriverEarningsOut:
    """Return driver earnings, today's performance, completed missions, and client ratings."""
    drv = driver_user.driver_profile
    if drv is None:
        raise HTTPException(status_code=404, detail="Profil livreur introuvable.")

    delivered_orders = list(
        (
            await session.scalars(
                select(Order)
                .where(
                    Order.assigned_driver_id == drv.id,
                    Order.status == OrderStatus.DELIVERED,
                )
                .order_by(Order.delivered_at.desc())
                .limit(30)
            )
        ).all()
    )

    today_date = utc_now().date()
    today_earnings = 0
    today_count = 0
    recent_deliveries: list[dict[str, Any]] = []
    for o in delivered_orders:
        if o.delivered_at and o.delivered_at.date() == today_date:
            today_earnings += o.driver_commission_fcfa
            today_count += 1
        recent_deliveries.append(
            {
                "id": str(o.id),
                "order_number": o.order_number,
                "delivery_address": o.delivery_address,
                "total_fcfa": o.total_fcfa,
                "commission_fcfa": o.driver_commission_fcfa,
                "delivered_at": o.delivered_at.isoformat() if o.delivered_at else None,
            }
        )

    reviews = (
        await session.scalars(
            select(Review)
            .where(Review.driver_id == drv.id)
            .order_by(Review.created_at.desc())
            .limit(10)
        )
    ).all()

    return DriverEarningsOut(
        total_earnings_fcfa=drv.total_earnings_fcfa,
        today_earnings_fcfa=today_earnings,
        total_deliveries=drv.total_deliveries,
        today_deliveries=today_count,
        rating_avg=drv.rating_avg,
        rating_count=drv.rating_count,
        recent_deliveries=recent_deliveries,
        recent_reviews=[
            {
                "id": str(r.id),
                "rating": r.rating,
                "comment": r.comment,
                "created_at": r.created_at.isoformat(),
            }
            for r in reviews
        ],
    )
