"""Geospatial resolution service using PostGIS in production and Shapely/Haversine fallback."""

import json
import uuid

from shapely.geometry import Point, shape
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    DriverProfile,
    Warehouse,
    WarehouseStock,
    Zone,
    haversine_km,
)


def _is_postgresql(session: AsyncSession) -> bool:
    bind = session.get_bind()
    return bind.dialect.name == "postgresql"


async def resolve_zone_for_point(
    session: AsyncSession,
    lat: float,
    lng: float,
) -> Zone | None:
    """Identify the Lomé Zone containing (lat, lng) via PostGIS ST_Covers or Shapely polygon."""
    if _is_postgresql(session):
        point_expr = func.ST_SetSRID(func.ST_MakePoint(lng, lat), 4326)
        zone = await session.scalar(
            select(Zone).where(func.ST_Covers(Zone.boundary, point_expr)).limit(1)
        )
        if zone is not None:
            return zone

    zones = list((await session.scalars(select(Zone))).all())
    if not zones:
        return None

    pt = Point(lng, lat)
    for z in zones:
        if z.polygon_geojson:
            try:
                poly = shape(json.loads(z.polygon_geojson))
                if poly.covers(pt):
                    return z
            except Exception:
                continue

    # Nearest zone center fallback if point lies slightly outside polygon borders
    return min(zones, key=lambda z: haversine_km(lat, lng, z.center_lat, z.center_lng))


async def compute_distances_to_point_km(
    session: AsyncSession,
    target_lat: float,
    target_lng: float,
    drivers: list[DriverProfile],
) -> dict[uuid.UUID, float]:
    """Compute spherical distance in km from each driver to target point (PostGIS or Haversine)."""
    if not drivers:
        return {}

    if _is_postgresql(session):
        driver_ids = [d.id for d in drivers]
        target_geog = func.ST_GeogFromText(f"SRID=4326;POINT({target_lng:.6f} {target_lat:.6f})")
        stmt = select(
            DriverProfile.id,
            (
                func.ST_Distance(
                    func.Geography(DriverProfile.current_location),
                    target_geog,
                )
                / 1000.0
            ).label("dist_km"),
        ).where(DriverProfile.id.in_(driver_ids))
        rows = (await session.execute(stmt)).all()
        return {row.id: round(float(row.dist_km), 4) for row in rows}

    return {
        d.id: haversine_km(d.current_lat, d.current_lng, target_lat, target_lng)
        for d in drivers
    }


async def find_best_stocked_warehouse(
    session: AsyncSession,
    driver_lat: float,
    driver_lng: float,
    client_lat: float,
    client_lng: float,
    missing_items: dict[uuid.UUID, int],
) -> tuple[Warehouse | None, float]:
    """Find the warehouse with enough stock for `missing_items` minimizing total route distance."""
    warehouses = list((await session.scalars(select(Warehouse))).all())
    if not warehouses:
        return None, 0.0

    wh_ids = [w.id for w in warehouses]
    stocks = list(
        (
            await session.scalars(
                select(WarehouseStock).where(WarehouseStock.warehouse_id.in_(wh_ids))
            )
        ).all()
    )
    stock_lookup: dict[tuple[uuid.UUID, uuid.UUID], int] = {
        (s.warehouse_id, s.product_id): s.available_quantity for s in stocks
    }

    best_wh: Warehouse | None = None
    best_total_km = float("inf")

    for wh in warehouses:
        can_supply = all(
            stock_lookup.get((wh.id, prod_id), 0) >= needed_qty
            for prod_id, needed_qty in missing_items.items()
        )
        if not can_supply:
            continue
        leg1 = haversine_km(driver_lat, driver_lng, wh.lat, wh.lng)
        leg2 = haversine_km(wh.lat, wh.lng, client_lat, client_lng)
        total_km = leg1 + leg2
        if total_km < best_total_km:
            best_total_km = total_km
            best_wh = wh

    return best_wh, round(best_total_km, 4) if best_wh else 0.0
