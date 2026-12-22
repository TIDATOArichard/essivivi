"""Manager dashboard KPIs, deep Client Analytics (top/regular/frequent/favorite),
Client beverage recommendations, and 2D/3D Lomé Surveillance & Audit endpoints.
"""

from collections import Counter, defaultdict
from datetime import datetime
import json
from typing import Annotated, Any
import uuid

from fastapi import APIRouter, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.security import CurrentUserDep, ManagerUserDep
from app.db.base import utc_now
from app.db.session import DbSessionDep
from app.models import (
    Alert,
    AuditLog,
    ClientProfile,
    DriverProfile,
    DriverStatus,
    Order,
    OrderItem,
    OrderStatus,
    Product,
    User,
    UserRole,
    Warehouse,
    Zone,
)
from app.realtime.publisher import realtime_publisher
from app.services.audit import add_audit_log

router = APIRouter(tags=["analytics & surveillance"])


class DashboardOverviewOut(BaseModel):
    active_orders_count: int
    queued_orders_count: int
    delivered_today_count: int
    delivered_total_count: int
    revenue_today_fcfa: int
    revenue_total_fcfa: int
    online_drivers_count: int
    total_drivers_count: int
    unresolved_alerts_count: int
    revenue_by_zone: list[dict[str, Any]]
    top_products: list[dict[str, Any]]


class ClientAnalyticsItemOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    business_name: str | None
    client_type: str
    email: str
    phone: str
    zone_name: str | None
    default_address: str
    total_orders: int
    total_spent_fcfa: int
    regularity_score: float
    loyalty_points: int
    composite_rank_score: float
    favorite_products: list[dict[str, Any]]
    recent_orders: list[dict[str, Any]]
    last_order_at: datetime | None


class ClientsAnalyticsReportOut(BaseModel):
    favorite_client: ClientAnalyticsItemOut | None
    most_regular_clients: list[ClientAnalyticsItemOut]
    most_frequent_clients: list[ClientAnalyticsItemOut]
    clients_who_ordered: list[ClientAnalyticsItemOut]
    global_favorite_products: list[dict[str, Any]]


@router.get("/analytics/dashboard")
async def get_manager_dashboard_overview(
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> DashboardOverviewOut:
    """Return consolidated real-time KPIs for the Manager Dashboard (§4)."""
    orders = list(
        (
            await session.scalars(
                select(Order).options(
                    selectinload(Order.zone),
                    selectinload(Order.items).selectinload(OrderItem.product),
                )
            )
        ).all()
    )
    drivers = list((await session.scalars(select(DriverProfile))).all())
    open_alerts = list(
        (await session.scalars(select(Alert).where(Alert.is_resolved.is_(False)))).all()
    )

    today = utc_now().date()
    active_statuses = {
        OrderStatus.PENDING,
        OrderStatus.ASSIGNED,
        OrderStatus.ACCEPTED,
        OrderStatus.RESTOCKING,
        OrderStatus.EN_ROUTE,
        OrderStatus.ARRIVED,
    }

    active_count = 0
    queued_count = 0
    delivered_today = 0
    delivered_total = 0
    revenue_today = 0
    revenue_total = 0
    zone_rev: dict[str, dict[str, Any]] = {}
    prod_counter: dict[str, dict[str, Any]] = {}

    for o in orders:
        if o.status in active_statuses:
            active_count += 1
        elif o.status == OrderStatus.QUEUED:
            queued_count += 1
            active_count += 1

        if o.status == OrderStatus.DELIVERED:
            delivered_total += 1
            revenue_total += o.total_fcfa
            ref_dt = o.delivered_at or o.created_at
            if ref_dt.date() == today:
                delivered_today += 1
                revenue_today += o.total_fcfa

            z_name = o.zone.name if o.zone else "Hors zone"
            z_entry = zone_rev.setdefault(
                z_name,
                {"zone_name": z_name, "revenue_fcfa": 0, "orders_count": 0},
            )
            z_entry["revenue_fcfa"] += o.total_fcfa
            z_entry["orders_count"] += 1

            for it in o.items:
                p_name = it.product.name if it.product else str(it.product_id)
                p_entry = prod_counter.setdefault(
                    p_name,
                    {
                        "product_name": p_name,
                        "units_sold": 0,
                        "revenue_fcfa": 0,
                        "image_url": it.product.image_url if it.product else "/images/products/flag-speciale.jpg",
                        "color_hex": it.product.color_hex if it.product else "#0ea5e9",
                    },
                )
                p_entry["units_sold"] += it.quantity
                p_entry["revenue_fcfa"] += it.line_total_fcfa

    online_drivers = sum(
        1
        for d in drivers
        if d.status in (DriverStatus.AVAILABLE, DriverStatus.EN_ROUTE, DriverStatus.RESTOCKING)
    )

    return DashboardOverviewOut(
        active_orders_count=active_count,
        queued_orders_count=queued_count,
        delivered_today_count=delivered_today,
        delivered_total_count=delivered_total,
        revenue_today_fcfa=revenue_today,
        revenue_total_fcfa=revenue_total,
        online_drivers_count=online_drivers,
        total_drivers_count=len(drivers),
        unresolved_alerts_count=len(open_alerts),
        revenue_by_zone=sorted(
            zone_rev.values(),
            key=lambda x: x["revenue_fcfa"],
            reverse=True,
        ),
        top_products=sorted(
            prod_counter.values(),
            key=lambda x: x["units_sold"],
            reverse=True,
        )[:8],
    )


@router.get("/analytics/clients")
async def get_client_analytics_report(
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> ClientsAnalyticsReportOut:
    """Compute deep Client Analytics (§4): ordering clients, most regular, most frequent,
    #1 favorite client, favorite products per client, and order history.
    """
    clients = list(
        (
            await session.scalars(
                select(User)
                .options(selectinload(User.client_profile).selectinload(ClientProfile.zone))
                .where(User.role == UserRole.CLIENT)
            )
        ).all()
    )
    orders = list(
        (
            await session.scalars(
                select(Order)
                .options(selectinload(Order.items).selectinload(OrderItem.product))
                .where(Order.status != OrderStatus.CANCELLED)
                .order_by(Order.created_at.desc())
            )
        ).all()
    )

    orders_by_client: dict[uuid.UUID, list[Order]] = defaultdict(list)
    global_prod_units: Counter[str] = Counter()
    prod_meta: dict[str, dict[str, Any]] = {}

    for o in orders:
        orders_by_client[o.client_id].append(o)
        for it in o.items:
            if it.product:
                key = str(it.product_id)
                global_prod_units[key] += it.quantity
                prod_meta[key] = {
                    "product_id": key,
                    "product_name": it.product.name,
                    "brand": it.product.brand,
                    "image_url": it.product.image_url,
                    "color_hex": it.product.color_hex,
                }

    enriched_clients: list[ClientAnalyticsItemOut] = []
    for u in clients:
        c_orders = orders_by_client.get(u.id, [])
        prof = u.client_profile
        total_orders = len(c_orders)
        if total_orders == 0 and (prof is None or prof.total_orders == 0):
            continue

        total_spent = sum(
            o.total_fcfa for o in c_orders if o.status == OrderStatus.DELIVERED
        )
        if prof and prof.total_spent_fcfa > total_spent:
            total_spent = prof.total_spent_fcfa
        if prof and prof.total_orders > total_orders:
            total_orders = prof.total_orders

        client_prod_counter: Counter[str] = Counter()
        for o in c_orders:
            for it in o.items:
                client_prod_counter[str(it.product_id)] += it.quantity

        fav_prods = [
            {
                **prod_meta.get(pid, {"product_id": pid, "product_name": "Boisson"}),
                "total_units": units,
            }
            for pid, units in client_prod_counter.most_common(3)
        ]

        reg_score = prof.regularity_score if prof else min(100.0, total_orders * 15.0)
        loyalty_pts = prof.loyalty_points if prof else total_spent // 1000
        # Composite score balancing regularity (40%), order frequency (35%), and volume spent (25%)
        composite = round(
            0.40 * reg_score
            + 0.35 * min(100.0, total_orders * 16.0)
            + 0.25 * min(100.0, total_spent / 3000.0),
            2,
        )

        enriched_clients.append(
            ClientAnalyticsItemOut(
                user_id=u.id,
                full_name=u.full_name,
                business_name=prof.business_name if prof else None,
                client_type=prof.client_type.value if prof else "PARTICULIER",
                email=u.email,
                phone=u.phone,
                zone_name=prof.zone.name if (prof and prof.zone) else None,
                default_address=prof.default_address if prof else "Lomé",
                total_orders=total_orders,
                total_spent_fcfa=total_spent,
                regularity_score=reg_score,
                loyalty_points=loyalty_pts,
                composite_rank_score=composite,
                favorite_products=fav_prods,
                recent_orders=[
                    {
                        "id": str(o.id),
                        "order_number": o.order_number,
                        "status": o.status.value,
                        "total_fcfa": o.total_fcfa,
                        "created_at": o.created_at.isoformat(),
                    }
                    for o in c_orders[:5]
                ],
                last_order_at=(
                    c_orders[0].created_at
                    if c_orders
                    else (prof.last_order_at if prof else None)
                ),
            )
        )

    by_composite = sorted(
        enriched_clients,
        key=lambda c: (c.composite_rank_score, c.total_spent_fcfa),
        reverse=True,
    )
    by_regularity = sorted(
        enriched_clients,
        key=lambda c: (c.regularity_score, c.total_orders),
        reverse=True,
    )
    by_frequency = sorted(
        enriched_clients,
        key=lambda c: (c.total_orders, c.total_spent_fcfa),
        reverse=True,
    )

    global_favs = [
        {**prod_meta[pid], "total_units": units}
        for pid, units in global_prod_units.most_common(6)
        if pid in prod_meta
    ]

    return ClientsAnalyticsReportOut(
        favorite_client=by_composite[0] if by_composite else None,
        most_regular_clients=by_regularity[:6],
        most_frequent_clients=by_frequency[:6],
        clients_who_ordered=by_composite,
        global_favorite_products=global_favs,
    )


@router.get("/clients/me/recommendations")
async def get_client_recommendations(
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> list[dict[str, Any]]:
    """Personalized beverage recommendations for the Client PWA (§6)."""
    past_orders = list(
        (
            await session.scalars(
                select(Order)
                .options(selectinload(Order.items))
                .where(Order.client_id == current_user.id)
            )
        ).all()
    )
    personal_counts: Counter[uuid.UUID] = Counter()
    for o in past_orders:
        for it in o.items:
            personal_counts[it.product_id] += it.quantity

    all_products = list(
        (await session.scalars(select(Product).where(Product.is_active.is_(True)))).all()
    )
    ranked = sorted(
        all_products,
        key=lambda p: (personal_counts.get(p.id, 0), -p.unit_price_fcfa),
        reverse=True,
    )

    return [
        {
            "id": str(p.id),
            "sku": p.sku,
            "name": p.name,
            "brand": p.brand,
            "category": p.category.value,
            "packaging": p.packaging,
            "unit_price_fcfa": p.unit_price_fcfa,
            "image_url": p.image_url,
            "color_hex": p.color_hex,
            "model_3d_type": p.model_3d_type.value,
            "reason": (
                "Commandé régulièrement par vous"
                if personal_counts.get(p.id, 0) > 0
                else "Populaire dans votre quartier à Lomé"
            ),
        }
        for p in ranked[:6]
    ]


@router.get("/surveillance/live")
async def get_live_surveillance_snapshot(
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> dict[str, Any]:
    """Complete live geospatial state of Lomé for 2D Leaflet Map and 3D City View (§4)."""
    drivers = list(
        (
            await session.scalars(
                select(DriverProfile).options(selectinload(DriverProfile.user))
            )
        ).all()
    )
    active_orders = list(
        (
            await session.scalars(
                select(Order)
                .options(selectinload(Order.client), selectinload(Order.zone))
                .where(
                    Order.status.not_in([OrderStatus.DELIVERED, OrderStatus.CANCELLED])
                )
            )
        ).all()
    )
    warehouses = list((await session.scalars(select(Warehouse))).all())
    zones = list((await session.scalars(select(Zone))).all())
    alerts = list(
        (
            await session.scalars(
                select(Alert)
                .where(Alert.is_resolved.is_(False))
                .order_by(Alert.created_at.desc())
            )
        ).all()
    )

    return {
        "drivers": [
            {
                "id": str(d.id),
                "full_name": d.user.full_name,
                "phone": d.user.phone,
                "vehicle_type": d.vehicle_type.value,
                "vehicle_plate": d.vehicle_plate,
                "status": d.status.value,
                "lat": d.current_lat,
                "lng": d.current_lng,
                "heading_deg": d.heading_deg,
                "speed_kmh": d.speed_kmh,
                "active_orders_count": d.active_orders_count,
                "rating_avg": d.rating_avg,
            }
            for d in drivers
        ],
        "active_orders": [
            {
                "id": str(o.id),
                "order_number": o.order_number,
                "status": o.status.value,
                "requires_restock": o.requires_restock,
                "client_name": o.client.full_name if o.client else "Client",
                "zone_name": o.zone.name if o.zone else "Lomé",
                "address": o.delivery_address,
                "lat": o.delivery_lat,
                "lng": o.delivery_lng,
                "assigned_driver_id": str(o.assigned_driver_id) if o.assigned_driver_id else None,
                "total_fcfa": o.total_fcfa,
                "eta_minutes": o.estimated_eta_minutes,
            }
            for o in active_orders
        ],
        "warehouses": [
            {
                "id": str(w.id),
                "name": w.name,
                "code": w.code,
                "address": w.address,
                "lat": w.lat,
                "lng": w.lng,
                "is_main": w.is_main,
            }
            for w in warehouses
        ],
        "zones": [
            {
                "id": str(z.id),
                "name": z.name,
                "slug": z.slug,
                "center_lat": z.center_lat,
                "center_lng": z.center_lng,
                "color_hex": z.color_hex,
                "polygon": json.loads(z.polygon_geojson) if z.polygon_geojson else None,
            }
            for z in zones
        ],
        "alerts": [
            {
                "id": str(a.id),
                "alert_type": a.alert_type.value,
                "severity": a.severity.value,
                "title": a.title,
                "message": a.message,
                "order_id": str(a.order_id) if a.order_id else None,
                "driver_id": str(a.driver_id) if a.driver_id else None,
                "created_at": a.created_at.isoformat(),
            }
            for a in alerts
        ],
    }


@router.get("/surveillance/alerts")
async def list_surveillance_alerts(
    _manager: ManagerUserDep,
    session: DbSessionDep,
    include_resolved: Annotated[bool, Query()] = False,
) -> list[dict[str, Any]]:
    """List operational & security alerts."""
    stmt = select(Alert).order_by(Alert.created_at.desc()).limit(100)
    if not include_resolved:
        stmt = stmt.where(Alert.is_resolved.is_(False))
    alerts = (await session.scalars(stmt)).all()
    return [
        {
            "id": str(a.id),
            "alert_type": a.alert_type.value,
            "severity": a.severity.value,
            "title": a.title,
            "message": a.message,
            "order_id": str(a.order_id) if a.order_id else None,
            "driver_id": str(a.driver_id) if a.driver_id else None,
            "product_id": str(a.product_id) if a.product_id else None,
            "is_resolved": a.is_resolved,
            "created_at": a.created_at.isoformat(),
            "resolved_at": a.resolved_at.isoformat() if a.resolved_at else None,
        }
        for a in alerts
    ]


@router.patch("/surveillance/alerts/{alert_id}/resolve")
async def resolve_surveillance_alert(
    alert_id: Annotated[uuid.UUID, Path()],
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> dict[str, Any]:
    """Mark an alert as resolved and notify Manager dashboards."""
    alert = await session.scalar(select(Alert).where(Alert.id == alert_id))
    if alert is None:
        raise HTTPException(status_code=404, detail="Alerte introuvable.")

    alert.is_resolved = True
    alert.resolved_at = utc_now()
    add_audit_log(
        session,
        action="ALERT_RESOLVED",
        entity_type="alert",
        entity_id=str(alert.id),
        actor_user_id=manager.id,
        actor_role=manager.role.value,
        details={"title": alert.title},
    )
    await session.commit()

    payload = {
        "id": str(alert.id),
        "alert_type": alert.alert_type.value,
        "severity": alert.severity.value,
        "title": alert.title,
        "is_resolved": True,
    }
    await realtime_publisher.emit_alert(alert_data=payload, resolved=True)
    return payload


@router.get("/surveillance/audit-logs")
async def list_audit_logs(
    _manager: ManagerUserDep,
    session: DbSessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 80,
) -> list[dict[str, Any]]:
    """Return immutable audit log stream of actions across all three spaces."""
    logs = (
        await session.scalars(
            select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)
        )
    ).all()
    return [
        {
            "id": str(lg.id),
            "actor_user_id": str(lg.actor_user_id) if lg.actor_user_id else None,
            "actor_role": lg.actor_role,
            "action": lg.action,
            "entity_type": lg.entity_type,
            "entity_id": lg.entity_id,
            "details": lg.details,
            "ip_address": lg.ip_address,
            "created_at": lg.created_at.isoformat(),
        }
        for lg in logs
    ]
