"""Spatial & Multi-Criteria Order Assignment Engine for ESSIVIVI (Lomé, Togo).

Implements §7 of specifications:
1. Identifies client neighborhood zone (PostGIS) and ranks nearby drivers.
2. Filters available online drivers below maximum concurrent workload.
3. Checks embedded vehicle stock of the closest driver:
   - Sufficient stock -> direct delivery (`requires_restock=False`).
   - Insufficient stock -> checks warehouse availability and detour <= `max_detour_km`
     so the driver passes by the depot to replenish before delivering (`requires_restock=True`).
   - If closest driver cannot fulfill or detour is unreasonable -> selects the best alternative
     driver by configurable score (distance, stock, workload, rating), or places the order in
     `QUEUED` state and alerts the manager immediately.
4. Handles driver refusals, offer expiration timeouts (automatic reassignment), and manual
   manager override (`FORCED`).
"""

import asyncio
from datetime import timedelta
import logging
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.db.base import utc_now
from app.models import (
    Alert,
    AlertSeverity,
    AlertType,
    AssignmentStatus,
    DriverProfile,
    DriverStatus,
    DriverStock,
    Order,
    OrderAssignment,
    OrderStatus,
    SystemConfig,
    User,
    Warehouse,
    WarehouseStock,
    estimate_eta_minutes,
    haversine_km,
)
from app.realtime.publisher import realtime_publisher
from app.schemas.assignment import (
    AssignmentConfigSchema,
    AssignmentOutcomeOut,
    CandidateScoreOut,
)
from app.services.audit import add_audit_log
from app.services.geo import (
    compute_distances_to_point_km,
    find_best_stocked_warehouse,
    resolve_zone_for_point,
)

logger = logging.getLogger(__name__)

ASSIGNMENT_FORMULA_DOC = (
    "S(L) = 100 × [ w_distance·max(0, 1 - d_eff/D_ref) + w_stock·S_stock "
    "+ w_load·(1 - charge/C_max) + w_rating·(note/5) ] "
    "avec priorité directe au livreur le plus proche disposant de 100% du stock embarqué "
    "ou d'un détour magasin raisonnable (Δd ≤ max_detour_km)."
)

_background_timeout_tasks: set[asyncio.Task[Any]] = set()


async def get_assignment_config(session: AsyncSession) -> AssignmentConfigSchema:
    """Load configurable assignment parameters from `system_configs` or fallback to env."""
    cfg_row = await session.scalar(
        select(SystemConfig).where(SystemConfig.key == "assignment_algorithm")
    )
    if cfg_row is not None and isinstance(cfg_row.value_json, dict):
        return AssignmentConfigSchema(**cfg_row.value_json)

    return AssignmentConfigSchema(
        weight_distance=settings.assignment_weight_distance,
        weight_stock=settings.assignment_weight_stock,
        weight_load=settings.assignment_weight_load,
        weight_rating=settings.assignment_weight_rating,
        max_detour_km=settings.assignment_max_detour_km,
        reference_distance_km=15.0,
        offer_timeout_seconds=settings.assignment_offer_timeout_seconds,
        max_active_orders_per_driver=settings.assignment_max_active_orders,
    )


async def update_assignment_config(
    session: AsyncSession,
    new_cfg: AssignmentConfigSchema,
    actor: User,
) -> AssignmentConfigSchema:
    """Persist updated assignment algorithm weights & thresholds in `system_configs`."""
    cfg_row = await session.scalar(
        select(SystemConfig).where(SystemConfig.key == "assignment_algorithm")
    )
    payload = new_cfg.model_dump()
    if cfg_row is None:
        cfg_row = SystemConfig(
            key="assignment_algorithm",
            value_json=payload,
            description="Pondérations et seuils de l'algorithme d'attribution spatial des commandes",
        )
        session.add(cfg_row)
    else:
        cfg_row.value_json = payload

    add_audit_log(
        session,
        action="ASSIGNMENT_CONFIG_UPDATED",
        entity_type="system_config",
        entity_id="assignment_algorithm",
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        details=payload,
    )
    await session.commit()
    return new_cfg


def _serialize_order_brief(order: Order) -> dict[str, Any]:
    return {
        "id": str(order.id),
        "order_number": order.order_number,
        "client_id": str(order.client_id),
        "assigned_driver_id": str(order.assigned_driver_id) if order.assigned_driver_id else None,
        "zone_id": str(order.zone_id) if order.zone_id else None,
        "warehouse_id": str(order.warehouse_id) if order.warehouse_id else None,
        "status": order.status.value,
        "requires_restock": order.requires_restock,
        "delivery_address": order.delivery_address,
        "delivery_lat": order.delivery_lat,
        "delivery_lng": order.delivery_lng,
        "total_fcfa": order.total_fcfa,
        "payment_method": order.payment_method.value,
        "payment_status": order.payment_status.value,
        "distance_km": order.distance_km,
        "estimated_eta_minutes": order.estimated_eta_minutes,
        "assignment_score": order.assignment_score,
        "assignment_breakdown": order.assignment_breakdown,
    }


async def _load_order_full(session: AsyncSession, order_id: uuid.UUID) -> Order | None:
    return await session.scalar(
        select(Order)
        .options(
            selectinload(Order.items),
            selectinload(Order.assignments),
        )
        .execution_options(populate_existing=True)
        .where(Order.id == order_id)
    )


async def evaluate_candidates_for_order(
    session: AsyncSession,
    order: Order,
    config: AssignmentConfigSchema | None = None,
    ignore_previous_rejections: bool = False,
) -> list[CandidateScoreOut]:
    """Evaluate and score all active drivers for `order` according to §7 rules."""
    cfg = config or await get_assignment_config(session)
    total_w = cfg.weight_distance + cfg.weight_stock + cfg.weight_load + cfg.weight_rating

    excluded_driver_ids: set[uuid.UUID] = set()
    if not ignore_previous_rejections:
        for past in order.assignments:
            if past.status in (AssignmentStatus.REJECTED, AssignmentStatus.EXPIRED):
                excluded_driver_ids.add(past.driver_id)

    drivers = list(
        (
            await session.scalars(
                select(DriverProfile)
                .join(User, DriverProfile.user_id == User.id)
                .options(
                    selectinload(DriverProfile.user),
                    selectinload(DriverProfile.stocks),
                )
                .where(User.is_active.is_(True))
            )
        ).all()
    )

    if not drivers:
        return []

    distances_map = await compute_distances_to_point_km(
        session,
        order.delivery_lat,
        order.delivery_lng,
        drivers,
    )

    # Filter available online drivers not overloaded and not already rejected/expired
    available_drivers = [
        d
        for d in drivers
        if d.status in (DriverStatus.AVAILABLE, DriverStatus.EN_ROUTE)
        and d.active_orders_count < cfg.max_active_orders_per_driver
        and d.id not in excluded_driver_ids
    ]
    available_drivers.sort(key=lambda d: distances_map.get(d.id, 9999.0))
    closest_available_id = available_drivers[0].id if available_drivers else None

    required_by_product: dict[uuid.UUID, int] = {}
    total_requested_units = 0
    for item in order.items:
        required_by_product[item.product_id] = (
            required_by_product.get(item.product_id, 0) + item.quantity
        )
        total_requested_units += item.quantity

    candidates: list[CandidateScoreOut] = []
    # Sort all drivers by distance so diagnostic output is ordered geographically
    drivers_sorted = sorted(drivers, key=lambda d: distances_map.get(d.id, 9999.0))

    for drv in drivers_sorted:
        direct_km = distances_map.get(drv.id, 0.0)
        is_closest = drv.id == closest_available_id

        # Availability checks
        if drv.id in excluded_driver_ids:
            candidates.append(
                CandidateScoreOut(
                    driver_id=drv.id,
                    driver_name=drv.user.full_name,
                    vehicle_type=drv.vehicle_type.value,
                    vehicle_plate=drv.vehicle_plate,
                    status=drv.status.value,
                    is_closest=False,
                    eligible=False,
                    ineligibility_reason="A déjà refusé ou laissé expirer cette mission",
                    direct_distance_km=direct_km,
                    effective_distance_km=direct_km,
                    detour_km=0.0,
                    requires_restock=False,
                    stock_coverage_ratio=0.0,
                    active_orders_count=drv.active_orders_count,
                    rating_avg=drv.rating_avg,
                    score=0.0,
                    score_breakdown={"eligible": False, "reason": "EXCLUDED_PREVIOUS_ATTEMPT"},
                )
            )
            continue

        if drv.status not in (DriverStatus.AVAILABLE, DriverStatus.EN_ROUTE):
            candidates.append(
                CandidateScoreOut(
                    driver_id=drv.id,
                    driver_name=drv.user.full_name,
                    vehicle_type=drv.vehicle_type.value,
                    vehicle_plate=drv.vehicle_plate,
                    status=drv.status.value,
                    is_closest=False,
                    eligible=False,
                    ineligibility_reason=f"Statut indisponible ({drv.status.value})",
                    direct_distance_km=direct_km,
                    effective_distance_km=direct_km,
                    detour_km=0.0,
                    requires_restock=False,
                    stock_coverage_ratio=0.0,
                    active_orders_count=drv.active_orders_count,
                    rating_avg=drv.rating_avg,
                    score=0.0,
                    score_breakdown={"eligible": False, "reason": f"STATUS_{drv.status.value}"},
                )
            )
            continue

        if drv.active_orders_count >= cfg.max_active_orders_per_driver:
            candidates.append(
                CandidateScoreOut(
                    driver_id=drv.id,
                    driver_name=drv.user.full_name,
                    vehicle_type=drv.vehicle_type.value,
                    vehicle_plate=drv.vehicle_plate,
                    status=drv.status.value,
                    is_closest=False,
                    eligible=False,
                    ineligibility_reason="Charge maximale de commandes atteinte",
                    direct_distance_km=direct_km,
                    effective_distance_km=direct_km,
                    detour_km=0.0,
                    requires_restock=False,
                    stock_coverage_ratio=0.0,
                    active_orders_count=drv.active_orders_count,
                    rating_avg=drv.rating_avg,
                    score=0.0,
                    score_breakdown={"eligible": False, "reason": "MAX_WORKLOAD_REACHED"},
                )
            )
            continue

        # Embedded vehicle stock inspection
        drv_stock_map = {s.product_id: s.available_quantity for s in drv.stocks}
        covered_units = 0
        missing_items: dict[uuid.UUID, int] = {}
        for prod_id, needed in required_by_product.items():
            dispo = drv_stock_map.get(prod_id, 0)
            covered_units += min(dispo, needed)
            if dispo < needed:
                missing_items[prod_id] = needed - dispo

        coverage_ratio = (
            round(covered_units / total_requested_units, 4)
            if total_requested_units > 0
            else 1.0
        )
        has_full_stock = len(missing_items) == 0

        requires_restock = False
        detour_km = 0.0
        effective_km = direct_km
        restock_wh: Warehouse | None = None

        if has_full_stock:
            stock_component = 1.0
        else:
            restock_wh, via_wh_km = await find_best_stocked_warehouse(
                session,
                drv.current_lat,
                drv.current_lng,
                order.delivery_lat,
                order.delivery_lng,
                missing_items,
            )
            if restock_wh is None:
                candidates.append(
                    CandidateScoreOut(
                        driver_id=drv.id,
                        driver_name=drv.user.full_name,
                        vehicle_type=drv.vehicle_type.value,
                        vehicle_plate=drv.vehicle_plate,
                        status=drv.status.value,
                        is_closest=is_closest,
                        eligible=False,
                        ineligibility_reason="Stock embarqué et stock magasin insuffisants",
                        direct_distance_km=direct_km,
                        effective_distance_km=direct_km,
                        detour_km=0.0,
                        requires_restock=True,
                        stock_coverage_ratio=coverage_ratio,
                        active_orders_count=drv.active_orders_count,
                        rating_avg=drv.rating_avg,
                        score=0.0,
                        score_breakdown={"eligible": False, "reason": "NO_WAREHOUSE_STOCK"},
                    )
                )
                continue

            detour_km = round(max(0.0, via_wh_km - direct_km), 4)
            effective_km = via_wh_km
            requires_restock = True

            if detour_km > cfg.max_detour_km:
                candidates.append(
                    CandidateScoreOut(
                        driver_id=drv.id,
                        driver_name=drv.user.full_name,
                        vehicle_type=drv.vehicle_type.value,
                        vehicle_plate=drv.vehicle_plate,
                        status=drv.status.value,
                        is_closest=is_closest,
                        eligible=False,
                        ineligibility_reason=(
                            f"Détour réapprovisionnement trop long "
                            f"({round(detour_km, 2)} km > {cfg.max_detour_km} km)"
                        ),
                        direct_distance_km=direct_km,
                        effective_distance_km=effective_km,
                        detour_km=detour_km,
                        requires_restock=True,
                        restock_warehouse_id=restock_wh.id,
                        restock_warehouse_name=restock_wh.name,
                        stock_coverage_ratio=coverage_ratio,
                        active_orders_count=drv.active_orders_count,
                        rating_avg=drv.rating_avg,
                        score=0.0,
                        score_breakdown={
                            "eligible": False,
                            "reason": "DETOUR_EXCEEDS_LIMIT",
                            "detour_km": detour_km,
                            "max_detour_km": cfg.max_detour_km,
                        },
                    )
                )
                continue

            # Partial embedded stock + reasonable warehouse detour
            stock_component = round(0.45 + 0.35 * coverage_ratio, 4)

        dist_component = round(max(0.0, 1.0 - (effective_km / cfg.reference_distance_km)), 4)
        load_component = round(
            max(0.0, 1.0 - (drv.active_orders_count / cfg.max_active_orders_per_driver)),
            4,
        )
        rating_component = round(min(1.0, max(0.0, drv.rating_avg / 5.0)), 4)

        weighted_sum = (
            cfg.weight_distance * dist_component
            + cfg.weight_stock * stock_component
            + cfg.weight_load * load_component
            + cfg.weight_rating * rating_component
        )
        final_score = round(100.0 * (weighted_sum / total_w), 2)

        breakdown = {
            "distance_score": dist_component,
            "stock_score": stock_component,
            "load_score": load_component,
            "rating_score": rating_component,
            "direct_distance_km": direct_km,
            "effective_distance_km": effective_km,
            "detour_km": detour_km,
            "requires_restock": requires_restock,
            "stock_coverage_ratio": coverage_ratio,
            "is_closest": is_closest,
            "mode": "WAREHOUSE_RESTOCK" if requires_restock else "DIRECT_STOCK",
        }

        candidates.append(
            CandidateScoreOut(
                driver_id=drv.id,
                driver_name=drv.user.full_name,
                vehicle_type=drv.vehicle_type.value,
                vehicle_plate=drv.vehicle_plate,
                status=drv.status.value,
                is_closest=is_closest,
                eligible=True,
                direct_distance_km=direct_km,
                effective_distance_km=effective_km,
                detour_km=detour_km,
                requires_restock=requires_restock,
                restock_warehouse_id=restock_wh.id if restock_wh else None,
                restock_warehouse_name=restock_wh.name if restock_wh else None,
                stock_coverage_ratio=coverage_ratio,
                active_orders_count=drv.active_orders_count,
                rating_avg=drv.rating_avg,
                score=final_score,
                score_breakdown=breakdown,
            )
        )

    return candidates


def select_winning_candidate(
    candidates: list[CandidateScoreOut],
) -> tuple[CandidateScoreOut | None, str]:
    """Apply §7.3 priority rule on evaluated candidates:
    1. Closest available driver with sufficient stock -> direct delivery.
    2. Closest available driver needing restock with reasonable detour (<= max_detour_km)
       -> passes by warehouse to restock, then delivers.
    3. If closest driver is ineligible (detour too large or unavailable), reassign to the
       best alternative driver by multi-criteria score (distance, stock, load, rating).
    """
    eligible = [c for c in candidates if c.eligible]
    if not eligible:
        return None, "NO_ELIGIBLE_DRIVER"

    closest_eligible = next((c for c in eligible if c.is_closest), None)
    if closest_eligible is not None:
        if not closest_eligible.requires_restock:
            return closest_eligible, "CLOSEST_DRIVER_DIRECT_STOCK"
        return closest_eligible, "CLOSEST_DRIVER_WAREHOUSE_RESTOCK"

    best_by_score = max(eligible, key=lambda c: c.score)
    return best_by_score, "BEST_ALTERNATIVE_MULTI_CRITERIA_SCORE"


async def _reserve_stock_for_assignment(
    session: AsyncSession,
    order: Order,
    driver_id: uuid.UUID,
    requires_restock: bool,
    warehouse_id: uuid.UUID | None,
) -> None:
    """Reserve embedded driver stock (and missing units at warehouse when restock is needed)."""
    drv_stocks = list(
        (
            await session.scalars(
                select(DriverStock).where(DriverStock.driver_id == driver_id)
            )
        ).all()
    )
    drv_map = {s.product_id: s for s in drv_stocks}

    wh_map: dict[uuid.UUID, WarehouseStock] = {}
    if requires_restock and warehouse_id is not None:
        wh_stocks = list(
            (
                await session.scalars(
                    select(WarehouseStock).where(WarehouseStock.warehouse_id == warehouse_id)
                )
            ).all()
        )
        wh_map = {s.product_id: s for s in wh_stocks}

    for item in order.items:
        d_stock = drv_map.get(item.product_id)
        from_vehicle = 0
        if d_stock is not None:
            from_vehicle = min(d_stock.available_quantity, item.quantity)
            d_stock.reserved_quantity += from_vehicle
        missing = item.quantity - from_vehicle
        if missing > 0 and item.product_id in wh_map:
            w_stock = wh_map[item.product_id]
            w_stock.reserved_quantity += min(w_stock.available_quantity, missing)


async def _release_stock_reservation(
    session: AsyncSession,
    order: Order,
    driver_id: uuid.UUID,
    requires_restock: bool,
    warehouse_id: uuid.UUID | None,
) -> None:
    """Release reserved stock when an offer is rejected, expires, or is reassigned."""
    drv_stocks = list(
        (
            await session.scalars(
                select(DriverStock).where(DriverStock.driver_id == driver_id)
            )
        ).all()
    )
    drv_map = {s.product_id: s for s in drv_stocks}

    wh_map: dict[uuid.UUID, WarehouseStock] = {}
    if requires_restock and warehouse_id is not None:
        wh_stocks = list(
            (
                await session.scalars(
                    select(WarehouseStock).where(WarehouseStock.warehouse_id == warehouse_id)
                )
            ).all()
        )
        wh_map = {s.product_id: s for s in wh_stocks}

    for item in order.items:
        d_stock = drv_map.get(item.product_id)
        released_from_vehicle = 0
        if d_stock is not None and d_stock.reserved_quantity > 0:
            released_from_vehicle = min(d_stock.reserved_quantity, item.quantity)
            d_stock.reserved_quantity -= released_from_vehicle
        rem = item.quantity - released_from_vehicle
        if rem > 0 and item.product_id in wh_map:
            w_stock = wh_map[item.product_id]
            w_stock.reserved_quantity = max(0, w_stock.reserved_quantity - rem)


async def assign_order_automatically(
    session: AsyncSession,
    order_id: uuid.UUID,
    schedule_timeout_watcher: bool = True,
) -> AssignmentOutcomeOut:
    """Execute the full §7 assignment algorithm on `order_id`."""
    order = await _load_order_full(session, order_id)
    if order is None:
        raise ValueError("Commande introuvable.")

    if order.zone_id is None:
        zone = await resolve_zone_for_point(session, order.delivery_lat, order.delivery_lng)
        if zone is not None:
            order.zone_id = zone.id

    if order.warehouse_id is None:
        main_wh = await session.scalar(
            select(Warehouse).order_by(Warehouse.is_main.desc()).limit(1)
        )
        if main_wh is not None:
            order.warehouse_id = main_wh.id

    config = await get_assignment_config(session)
    candidates = await evaluate_candidates_for_order(session, order, config=config)
    winner, selection_reason = select_winning_candidate(candidates)
    now = utc_now()

    if winner is None:
        order.status = OrderStatus.QUEUED
        order.assigned_driver_id = None
        order.assignment_score = None
        order.assignment_breakdown = {"selection_reason": selection_reason}

        existing_alert = await session.scalar(
            select(Alert).where(
                Alert.order_id == order.id,
                Alert.alert_type == AlertType.UNASSIGNED_ORDER,
                Alert.is_resolved.is_(False),
            )
        )
        created_alert: Alert | None = None
        if existing_alert is None:
            created_alert = Alert(
                alert_type=AlertType.UNASSIGNED_ORDER,
                severity=AlertSeverity.CRITICAL,
                title=f"Commande en file d'attente — {order.order_number}",
                message=(
                    f"Aucun livreur disponible ou adapté pour la commande {order.order_number} "
                    f"({order.delivery_address}). Attribution manuelle ou réappro requise."
                ),
                order_id=order.id,
                is_resolved=False,
            )
            session.add(created_alert)

        add_audit_log(
            session,
            action="ORDER_QUEUED_NO_DRIVER",
            entity_type="order",
            entity_id=str(order.id),
            details={"order_number": order.order_number, "candidates": len(candidates)},
        )
        await session.commit()

        await realtime_publisher.emit_order_status_changed(
            order_data=_serialize_order_brief(order),
            client_id=str(order.client_id),
        )
        if created_alert is not None:
            await realtime_publisher.emit_alert(
                alert_data={
                    "id": str(created_alert.id),
                    "alert_type": created_alert.alert_type.value,
                    "severity": created_alert.severity.value,
                    "title": created_alert.title,
                    "message": created_alert.message,
                    "order_id": str(order.id),
                    "is_resolved": False,
                }
            )

        return AssignmentOutcomeOut(
            order_id=order.id,
            order_number=order.order_number,
            order_status=order.status.value,
            selection_reason=selection_reason,
            estimated_eta_minutes=order.estimated_eta_minutes,
            candidates_evaluated=len(candidates),
        )

    # Winner found: create OFFERED OrderAssignment, reserve stock, update order
    target_wh_id = winner.restock_warehouse_id or order.warehouse_id
    attempt_no = len(order.assignments) + 1
    expires_at = now + timedelta(seconds=config.offer_timeout_seconds)
    eta_min = estimate_eta_minutes(winner.effective_distance_km) + (
        7 if winner.requires_restock else 0
    )

    assignment = OrderAssignment(
        order_id=order.id,
        driver_id=winner.driver_id,
        attempt_no=attempt_no,
        score=winner.score,
        score_breakdown={**winner.score_breakdown, "selection_reason": selection_reason},
        requires_restock=winner.requires_restock,
        detour_km=winner.detour_km,
        status=AssignmentStatus.OFFERED,
        is_manual=False,
        offered_at=now,
        expires_at=expires_at,
    )
    session.add(assignment)

    order.status = OrderStatus.ASSIGNED
    order.assigned_driver_id = winner.driver_id
    order.requires_restock = winner.requires_restock
    if target_wh_id is not None:
        order.warehouse_id = target_wh_id
    order.distance_km = winner.effective_distance_km
    order.estimated_eta_minutes = eta_min
    order.assignment_score = winner.score
    order.assignment_breakdown = {
        **winner.score_breakdown,
        "selection_reason": selection_reason,
        "driver_name": winner.driver_name,
    }
    order.assigned_at = now

    await _reserve_stock_for_assignment(
        session,
        order=order,
        driver_id=winner.driver_id,
        requires_restock=winner.requires_restock,
        warehouse_id=target_wh_id,
    )

    # Auto-resolve any previous UNASSIGNED_ORDER alert on this order
    open_queue_alerts = (
        await session.scalars(
            select(Alert).where(
                Alert.order_id == order.id,
                Alert.alert_type == AlertType.UNASSIGNED_ORDER,
                Alert.is_resolved.is_(False),
            )
        )
    ).all()
    for al in open_queue_alerts:
        al.is_resolved = True
        al.resolved_at = now

    add_audit_log(
        session,
        action="ORDER_AUTO_ASSIGNED",
        entity_type="order",
        entity_id=str(order.id),
        details={
            "driver_id": str(winner.driver_id),
            "driver_name": winner.driver_name,
            "score": winner.score,
            "requires_restock": winner.requires_restock,
            "detour_km": winner.detour_km,
            "selection_reason": selection_reason,
        },
    )

    await session.commit()
    await session.refresh(assignment)

    order_payload = _serialize_order_brief(order)
    await realtime_publisher.emit_mission_offered(
        driver_id=str(winner.driver_id),
        order_data=order_payload,
        assignment_data={
            "id": str(assignment.id),
            "attempt_no": attempt_no,
            "score": winner.score,
            "requires_restock": winner.requires_restock,
            "detour_km": winner.detour_km,
            "selection_reason": selection_reason,
            "expires_at": expires_at.isoformat(),
        },
    )
    await realtime_publisher.emit_order_assigned(
        order_data=order_payload,
        client_id=str(order.client_id),
        driver_id=str(winner.driver_id),
    )

    if schedule_timeout_watcher and settings.app_env != "test":
        _schedule_background_timeout(assignment.id, config.offer_timeout_seconds)

    return AssignmentOutcomeOut(
        order_id=order.id,
        order_number=order.order_number,
        order_status=order.status.value,
        assigned_driver_id=winner.driver_id,
        assigned_driver_name=winner.driver_name,
        assignment_id=assignment.id,
        requires_restock=winner.requires_restock,
        detour_km=winner.detour_km,
        score=winner.score,
        selection_reason=selection_reason,
        estimated_eta_minutes=eta_min,
        candidates_evaluated=len(candidates),
    )


def _schedule_background_timeout(assignment_id: uuid.UUID, delay_seconds: int) -> None:
    """Spawn a non-blocking asyncio timer to auto-expire unanswered driver mission offers."""
    from app.db.session import AsyncSessionLocal

    async def _watcher() -> None:
        await asyncio.sleep(delay_seconds + 1)
        try:
            async with AsyncSessionLocal() as bg_session:
                await expire_stale_assignments(bg_session, specific_assignment_id=assignment_id)
        except Exception as exc:
            logger.warning("Background assignment timeout watcher error: %s", exc)

    task = asyncio.create_task(_watcher())
    _background_timeout_tasks.add(task)
    task.add_done_callback(_background_timeout_tasks.discard)


async def handle_driver_accept_mission(
    session: AsyncSession,
    order_id: uuid.UUID,
    driver_profile: DriverProfile,
    actor_user: User,
) -> Order:
    """Driver accepts an assigned mission."""
    order = await _load_order_full(session, order_id)
    if order is None:
        raise ValueError("Commande introuvable.")
    if order.assigned_driver_id != driver_profile.id:
        raise PermissionError("Cette commande n'est pas attribuée à votre profil livreur.")
    if order.status not in (OrderStatus.ASSIGNED, OrderStatus.ACCEPTED):
        raise ValueError(f"Impossible d'accepter une commande au statut {order.status.value}.")

    now = utc_now()
    offered = next(
        (
            a
            for a in order.assignments
            if a.driver_id == driver_profile.id and a.status == AssignmentStatus.OFFERED
        ),
        None,
    )
    if offered is not None:
        offered.status = AssignmentStatus.ACCEPTED
        offered.responded_at = now

    order.accepted_at = now
    if order.requires_restock:
        order.status = OrderStatus.RESTOCKING
        driver_profile.status = DriverStatus.RESTOCKING
    else:
        order.status = OrderStatus.ACCEPTED
        driver_profile.status = DriverStatus.EN_ROUTE

    driver_profile.active_orders_count += 1

    add_audit_log(
        session,
        action="DRIVER_ACCEPTED_MISSION",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=actor_user.id,
        actor_role=actor_user.role.value,
        details={"requires_restock": order.requires_restock},
    )
    await session.commit()

    await realtime_publisher.emit_order_status_changed(
        order_data=_serialize_order_brief(order),
        client_id=str(order.client_id),
        driver_id=str(driver_profile.id),
    )
    await realtime_publisher.emit_driver_status_changed(
        driver_id=str(driver_profile.id),
        user_id=str(actor_user.id),
        driver_name=actor_user.full_name,
        status=driver_profile.status.value,
        active_orders_count=driver_profile.active_orders_count,
        lat=driver_profile.current_lat,
        lng=driver_profile.current_lng,
    )
    return order


async def handle_driver_reject_mission(
    session: AsyncSession,
    order_id: uuid.UUID,
    driver_profile: DriverProfile,
    actor_user: User,
    reason: str = "Refusé par le livreur",
) -> AssignmentOutcomeOut:
    """Driver refuses an offered mission -> release reservation & auto-reassign immediately."""
    order = await _load_order_full(session, order_id)
    if order is None:
        raise ValueError("Commande introuvable.")
    if order.assigned_driver_id != driver_profile.id:
        raise PermissionError("Cette commande ne vous est pas attribuée.")
    if order.status != OrderStatus.ASSIGNED:
        raise ValueError("Seule une mission en attente d'acceptation peut être refusée.")

    now = utc_now()
    offered = next(
        (
            a
            for a in order.assignments
            if a.driver_id == driver_profile.id and a.status == AssignmentStatus.OFFERED
        ),
        None,
    )
    if offered is not None:
        offered.status = AssignmentStatus.REJECTED
        offered.rejection_reason = reason
        offered.responded_at = now

    await _release_stock_reservation(
        session,
        order=order,
        driver_id=driver_profile.id,
        requires_restock=order.requires_restock,
        warehouse_id=order.warehouse_id,
    )

    order.assigned_driver_id = None
    order.status = OrderStatus.PENDING
    add_audit_log(
        session,
        action="DRIVER_REJECTED_MISSION",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=actor_user.id,
        actor_role=actor_user.role.value,
        details={"reason": reason},
    )
    await session.commit()

    return await assign_order_automatically(session, order.id)


async def expire_stale_assignments(
    session: AsyncSession,
    specific_assignment_id: uuid.UUID | None = None,
) -> list[AssignmentOutcomeOut]:
    """Expire any unanswered `OFFERED` missions past `expires_at` and reassign automatically."""
    now = utc_now()
    stmt = select(OrderAssignment).where(
        OrderAssignment.status == AssignmentStatus.OFFERED,
        OrderAssignment.expires_at.is_not(None),
        OrderAssignment.expires_at <= now,
    )
    if specific_assignment_id is not None:
        stmt = stmt.where(OrderAssignment.id == specific_assignment_id)

    expired_list = list((await session.scalars(stmt)).all())
    outcomes: list[AssignmentOutcomeOut] = []

    for expired_offer in expired_list:
        order = await _load_order_full(session, expired_offer.order_id)
        if order is None or order.status != OrderStatus.ASSIGNED:
            expired_offer.status = AssignmentStatus.EXPIRED
            expired_offer.responded_at = now
            await session.commit()
            continue

        expired_offer.status = AssignmentStatus.EXPIRED
        expired_offer.rejection_reason = "Délai de réponse dépassé (timeout)"
        expired_offer.responded_at = now

        await _release_stock_reservation(
            session,
            order=order,
            driver_id=expired_offer.driver_id,
            requires_restock=expired_offer.requires_restock,
            warehouse_id=order.warehouse_id,
        )
        order.assigned_driver_id = None
        order.status = OrderStatus.PENDING
        await session.commit()

        await realtime_publisher.emit_mission_expired(
            driver_id=str(expired_offer.driver_id),
            order_id=str(order.id),
            assignment_id=str(expired_offer.id),
            reason="TIMEOUT",
        )

        outcome = await assign_order_automatically(session, order.id)
        outcomes.append(outcome)

    return outcomes


async def force_manual_assignment(
    session: AsyncSession,
    order_id: uuid.UUID,
    target_driver_id: uuid.UUID,
    manager_user: User,
    note: str | None = None,
) -> AssignmentOutcomeOut:
    """Allow a Manager to manually override and force-assign an order to a chosen driver."""
    order = await _load_order_full(session, order_id)
    if order is None:
        raise ValueError("Commande introuvable.")
    if order.status in (OrderStatus.DELIVERED, OrderStatus.CANCELLED):
        raise ValueError("Impossible de réattribuer une commande terminée ou annulée.")

    drv = await session.scalar(
        select(DriverProfile)
        .options(selectinload(DriverProfile.user), selectinload(DriverProfile.stocks))
        .where(DriverProfile.id == target_driver_id)
    )
    if drv is None:
        raise ValueError("Livreur cible introuvable.")

    now = utc_now()
    # Cancel any currently open OFFERED assignment & release its reservation
    for past in order.assignments:
        if past.status == AssignmentStatus.OFFERED:
            past.status = AssignmentStatus.EXPIRED
            past.rejection_reason = "Remplacé par une attribution manuelle du gestionnaire"
            past.responded_at = now
            await _release_stock_reservation(
                session,
                order=order,
                driver_id=past.driver_id,
                requires_restock=past.requires_restock,
                warehouse_id=order.warehouse_id,
            )

    # Check if the manually chosen driver needs warehouse restock
    drv_stock_map = {s.product_id: s.available_quantity for s in drv.stocks}
    missing: dict[uuid.UUID, int] = {}
    for item in order.items:
        dispo = drv_stock_map.get(item.product_id, 0)
        if dispo < item.quantity:
            missing[item.product_id] = item.quantity - dispo

    direct_km = haversine_km(
        drv.current_lat,
        drv.current_lng,
        order.delivery_lat,
        order.delivery_lng,
    )
    requires_restock = len(missing) > 0
    detour_km = 0.0
    effective_km = direct_km
    target_wh_id = order.warehouse_id

    if requires_restock:
        wh, via_km = await find_best_stocked_warehouse(
            session,
            drv.current_lat,
            drv.current_lng,
            order.delivery_lat,
            order.delivery_lng,
            missing,
        )
        if wh is not None:
            target_wh_id = wh.id
            effective_km = via_km
            detour_km = round(max(0.0, via_km - direct_km), 4)

    eta_min = estimate_eta_minutes(effective_km) + (7 if requires_restock else 0)
    attempt_no = len(order.assignments) + 1
    manual_assignment = OrderAssignment(
        order_id=order.id,
        driver_id=drv.id,
        attempt_no=attempt_no,
        score=100.0,
        score_breakdown={
            "selection_reason": "MANUAL_MANAGER_OVERRIDE",
            "manager_id": str(manager_user.id),
            "note": note,
            "requires_restock": requires_restock,
            "detour_km": detour_km,
        },
        requires_restock=requires_restock,
        detour_km=detour_km,
        status=AssignmentStatus.FORCED,
        is_manual=True,
        offered_at=now,
        responded_at=now,
    )
    session.add(manual_assignment)

    order.assigned_driver_id = drv.id
    order.status = OrderStatus.ASSIGNED
    order.requires_restock = requires_restock
    if target_wh_id is not None:
        order.warehouse_id = target_wh_id
    order.distance_km = effective_km
    order.estimated_eta_minutes = eta_min
    order.assignment_score = 100.0
    order.assignment_breakdown = {
        "selection_reason": "MANUAL_MANAGER_OVERRIDE",
        "driver_name": drv.user.full_name,
        "note": note,
        "requires_restock": requires_restock,
        "detour_km": detour_km,
    }
    order.assigned_at = now

    await _reserve_stock_for_assignment(
        session,
        order=order,
        driver_id=drv.id,
        requires_restock=requires_restock,
        warehouse_id=target_wh_id,
    )

    open_alerts = (
        await session.scalars(
            select(Alert).where(
                Alert.order_id == order.id,
                Alert.alert_type == AlertType.UNASSIGNED_ORDER,
                Alert.is_resolved.is_(False),
            )
        )
    ).all()
    for al in open_alerts:
        al.is_resolved = True
        al.resolved_at = now

    add_audit_log(
        session,
        action="ORDER_MANUAL_ASSIGNED",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=manager_user.id,
        actor_role=manager_user.role.value,
        details={
            "driver_id": str(drv.id),
            "driver_name": drv.user.full_name,
            "requires_restock": requires_restock,
            "note": note,
        },
    )
    await session.commit()
    await session.refresh(manual_assignment)

    order_payload = _serialize_order_brief(order)
    await realtime_publisher.emit_mission_offered(
        driver_id=str(drv.id),
        order_data=order_payload,
        assignment_data={
            "id": str(manual_assignment.id),
            "attempt_no": attempt_no,
            "score": 100.0,
            "is_manual": True,
            "requires_restock": requires_restock,
            "detour_km": detour_km,
            "selection_reason": "MANUAL_MANAGER_OVERRIDE",
        },
    )
    await realtime_publisher.emit_order_assigned(
        order_data=order_payload,
        client_id=str(order.client_id),
        driver_id=str(drv.id),
    )

    return AssignmentOutcomeOut(
        order_id=order.id,
        order_number=order.order_number,
        order_status=order.status.value,
        assigned_driver_id=drv.id,
        assigned_driver_name=drv.user.full_name,
        assignment_id=manual_assignment.id,
        requires_restock=requires_restock,
        detour_km=detour_km,
        score=100.0,
        selection_reason="MANUAL_MANAGER_OVERRIDE",
        estimated_eta_minutes=eta_min,
        candidates_evaluated=1,
    )
