"""Order creation, real-time lifecycle transitions, proof-of-delivery, stock deduction, and reviews."""

from datetime import datetime
import secrets
from typing import Annotated, Any
import uuid

from fastapi import APIRouter, HTTPException, Path, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core.security import ClientUserDep, CurrentUserDep, DriverUserDep
from app.db.base import utc_now
from app.db.session import DbSessionDep
from app.models import (
    ClientProfile,
    DriverProfile,
    DriverStatus,
    DriverStock,
    Order,
    OrderItem,
    OrderStatus,
    Payment,
    PaymentMethod,
    PaymentStatus,
    Product,
    Review,
    StockMovement,
    StockMovementType,
    TransactionStatus,
    User,
    UserRole,
    Warehouse,
    WarehouseStock,
    make_point_wkt,
)
from app.realtime.publisher import realtime_publisher
from app.services.assignment import (
     _release_stock_reservation,
    assign_order_automatically,
    handle_driver_accept_mission,
    handle_driver_reject_mission,
)
from app.services.audit import add_audit_log
from app.services.geo import resolve_zone_for_point
from app.services.payment import initiate_order_payment

router = APIRouter(prefix="/orders", tags=["orders"])


class OrderItemCreateInput(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(gt=0, le=500)


class CreateOrderRequest(BaseModel):
    items: list[OrderItemCreateInput] = Field(min_length=1)
    delivery_address: str = Field(min_length=3, max_length=255)
    delivery_lat: float = Field(ge=-90.0, le=90.0)
    delivery_lng: float = Field(ge=-180.0, le=180.0)
    payment_method: PaymentMethod = PaymentMethod.CASH
    payment_phone: str | None = Field(default=None, max_length=32)
    auto_confirm_mobile_money: bool = False
    delivery_notes: str | None = Field(default=None, max_length=500)


class RejectMissionRequest(BaseModel):
    reason: str = Field(default="Indisponible pour cette course", max_length=255)


class UpdateOrderStageRequest(BaseModel):
    status: OrderStatus


class ConfirmDeliveryRequest(BaseModel):
    confirmation_code: str | None = Field(default=None, max_length=12)
    signature_svg: str | None = Field(default=None, max_length=25000)


class SubmitReviewRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=500)


class OrderItemOut(BaseModel):
    id: uuid.UUID
    product_id: uuid.UUID
    product_sku: str
    product_name: str
    image_url: str
    color_hex: str
    quantity: int
    unit_price_fcfa: int
    line_total_fcfa: int


class OrderDriverBriefOut(BaseModel):
    id: uuid.UUID
    full_name: str
    phone: str
    vehicle_type: str
    vehicle_plate: str
    status: str
    current_lat: float
    current_lng: float
    rating_avg: float


class OrderPaymentBriefOut(BaseModel):
    id: uuid.UUID
    method: str
    provider: str
    status: str
    amount_fcfa: int
    external_ref: str | None


class OrderReviewOut(BaseModel):
    id: uuid.UUID
    rating: int
    comment: str | None
    created_at: datetime


class OrderHydratedOut(BaseModel):
    id: uuid.UUID
    order_number: str
    status: OrderStatus
    requires_restock: bool
    client_id: uuid.UUID
    client_name: str
    client_phone: str
    zone_id: uuid.UUID | None
    zone_name: str | None
    warehouse_id: uuid.UUID | None
    warehouse_name: str | None
    delivery_address: str
    delivery_lat: float
    delivery_lng: float
    subtotal_fcfa: int
    delivery_fee_fcfa: int
    driver_commission_fcfa: int
    total_fcfa: int
    payment_method: PaymentMethod
    payment_status: PaymentStatus
    confirmation_code: str
    has_signature: bool
    delivery_notes: str | None
    distance_km: float
    estimated_eta_minutes: int
    assignment_score: float | None
    assignment_breakdown: dict[str, Any] | None
    driver: OrderDriverBriefOut | None
    items: list[OrderItemOut]
    latest_payment: OrderPaymentBriefOut | None
    review: OrderReviewOut | None
    created_at: datetime
    assigned_at: datetime | None
    accepted_at: datetime | None
    en_route_at: datetime | None
    arrived_at: datetime | None
    delivered_at: datetime | None


async def _fetch_hydrated_order(session: DbSessionDep, order_id: uuid.UUID) -> Order | None:
    return await session.scalar(
        select(Order)
        .options(
            selectinload(Order.client),
            selectinload(Order.zone),
            selectinload(Order.warehouse),
            selectinload(Order.assigned_driver).selectinload(DriverProfile.user),
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.payments),
            selectinload(Order.review),
        )
        .execution_options(populate_existing=True)
        .where(Order.id == order_id)
    )


def _serialize_hydrated_order(order: Order, viewer_role: UserRole) -> OrderHydratedOut:
    # Mask confirmation_code for drivers until delivery is confirmed so proof cannot be spoofed
    visible_code = (
        "••••"
        if (viewer_role == UserRole.DRIVER and order.status != OrderStatus.DELIVERED)
        else order.confirmation_code
    )

    drv_out: OrderDriverBriefOut | None = None
    if order.assigned_driver is not None and order.assigned_driver.user is not None:
        d = order.assigned_driver
        drv_out = OrderDriverBriefOut(
            id=d.id,
            full_name=d.user.full_name,
            phone=d.user.phone,
            vehicle_type=d.vehicle_type.value,
            vehicle_plate=d.vehicle_plate,
            status=d.status.value,
            current_lat=d.current_lat,
            current_lng=d.current_lng,
            rating_avg=d.rating_avg,
        )

    latest_pay: OrderPaymentBriefOut | None = None
    if order.payments:
        p = sorted(order.payments, key=lambda x: x.created_at)[-1]
        latest_pay = OrderPaymentBriefOut(
            id=p.id,
            method=p.method.value,
            provider=p.provider.value,
            status=p.status.value,
            amount_fcfa=p.amount_fcfa,
            external_ref=p.external_ref,
        )

    rev_out: OrderReviewOut | None = None
    if order.review is not None:
        rev_out = OrderReviewOut(
            id=order.review.id,
            rating=order.review.rating,
            comment=order.review.comment,
            created_at=order.review.created_at,
        )

    return OrderHydratedOut(
        id=order.id,
        order_number=order.order_number,
        status=order.status,
        requires_restock=order.requires_restock,
        client_id=order.client_id,
        client_name=order.client.full_name if order.client else "Client",
        client_phone=order.client.phone if order.client else "",
        zone_id=order.zone_id,
        zone_name=order.zone.name if order.zone else None,
        warehouse_id=order.warehouse_id,
        warehouse_name=order.warehouse.name if order.warehouse else None,
        delivery_address=order.delivery_address,
        delivery_lat=order.delivery_lat,
        delivery_lng=order.delivery_lng,
        subtotal_fcfa=order.subtotal_fcfa,
        delivery_fee_fcfa=order.delivery_fee_fcfa,
        driver_commission_fcfa=order.driver_commission_fcfa,
        total_fcfa=order.total_fcfa,
        payment_method=order.payment_method,
        payment_status=order.payment_status,
        confirmation_code=visible_code,
        has_signature=bool(order.signature_svg),
        delivery_notes=order.delivery_notes,
        distance_km=order.distance_km,
        estimated_eta_minutes=order.estimated_eta_minutes,
        assignment_score=order.assignment_score,
        assignment_breakdown=order.assignment_breakdown,
        driver=drv_out,
        items=[
            OrderItemOut(
                id=it.id,
                product_id=it.product_id,
                product_sku=it.product.sku,
                product_name=it.product.name,
                image_url=it.product.image_url,
                color_hex=it.product.color_hex,
                quantity=it.quantity,
                unit_price_fcfa=it.unit_price_fcfa,
                line_total_fcfa=it.line_total_fcfa,
            )
            for it in order.items
        ],
        latest_payment=latest_pay,
        review=rev_out,
        created_at=order.created_at,
        assigned_at=order.assigned_at,
        accepted_at=order.accepted_at,
        en_route_at=order.en_route_at,
        arrived_at=order.arrived_at,
        delivered_at=order.delivered_at,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_order(
    payload: CreateOrderRequest,
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> OrderHydratedOut:
    """Create a beverage order, initiate payment, and automatically trigger §7 driver assignment."""
    if current_user.role not in (UserRole.CLIENT, UserRole.MANAGER):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un client ou un gestionnaire peut créer une commande.",
        )

    prod_ids = [it.product_id for it in payload.items]
    products = list(
        (
            await session.scalars(
                select(Product).where(Product.id.in_(prod_ids), Product.is_active.is_(True))
            )
        ).all()
    )
    prod_map = {p.id: p for p in products}

    # Consolidate duplicate product lines if any
    merged_qty: dict[uuid.UUID, int] = {}
    for it in payload.items:
        if it.product_id not in prod_map:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Produit {it.product_id} introuvable ou inactif.",
            )
        merged_qty[it.product_id] = merged_qty.get(it.product_id, 0) + it.quantity

    zone = await resolve_zone_for_point(session, payload.delivery_lat, payload.delivery_lng)
    main_wh = await session.scalar(
        select(Warehouse).order_by(Warehouse.is_main.desc()).limit(1)
    )

    subtotal = 0
    order_items: list[OrderItem] = []
    for pid, qty in merged_qty.items():
        prod = prod_map[pid]
        line_total = prod.unit_price_fcfa * qty
        subtotal += line_total
        order_items.append(
            OrderItem(
                product_id=pid,
                quantity=qty,
                unit_price_fcfa=prod.unit_price_fcfa,
                line_total_fcfa=line_total,
            )
        )

    delivery_fee = zone.base_delivery_fee_fcfa if zone else 500
    commission = max(600, int(subtotal * 0.05))
    total_fcfa = subtotal + delivery_fee
    now = utc_now()
    count_orders = int(await session.scalar(select(func.count()).select_from(Order)) or 0) + 1
    order_number = f"ESS-{now.strftime('%Y%m%d')}-{count_orders:04d}"
    conf_code = f"{1000 + secrets.randbelow(9000)}"

    order = Order(
        order_number=order_number,
        client_id=current_user.id,
        zone_id=zone.id if zone else None,
        warehouse_id=main_wh.id if main_wh else None,
        status=OrderStatus.PENDING,
        requires_restock=False,
        delivery_address=payload.delivery_address.strip(),
        delivery_lat=payload.delivery_lat,
        delivery_lng=payload.delivery_lng,
        delivery_location=make_point_wkt(payload.delivery_lat, payload.delivery_lng),
        subtotal_fcfa=subtotal,
        delivery_fee_fcfa=delivery_fee,
        driver_commission_fcfa=commission,
        total_fcfa=total_fcfa,
        payment_method=payload.payment_method,
        payment_status=PaymentStatus.PENDING,
        confirmation_code=conf_code,
        delivery_notes=payload.delivery_notes,
    )
    order.items.extend(order_items)
    session.add(order)
    await session.flush()

    await initiate_order_payment(
        session,
        order=order,
        method=payload.payment_method,
        phone_number=payload.payment_phone or current_user.phone,
        auto_confirm_simulation=payload.auto_confirm_mobile_money,
    )

    add_audit_log(
        session,
        action="ORDER_CREATED",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=current_user.id,
        actor_role=current_user.role.value,
        details={
            "order_number": order_number,
            "total_fcfa": total_fcfa,
            "zone": zone.name if zone else None,
        },
    )
    await session.commit()

    await realtime_publisher.emit_order_created(
        order_data={
            "id": str(order.id),
            "order_number": order_number,
            "total_fcfa": total_fcfa,
            "zone_name": zone.name if zone else "Lomé",
            "status": order.status.value,
        },
        client_id=str(current_user.id),
    )

    # Execute §7 spatial & embedded-stock assignment engine immediately!
    await assign_order_automatically(session, order.id)

    hydrated = await _fetch_hydrated_order(session, order.id)
    assert hydrated is not None
    return _serialize_hydrated_order(hydrated, current_user.role)


@router.get("")
async def list_orders(
    current_user: CurrentUserDep,
    session: DbSessionDep,
    status_filter: Annotated[OrderStatus | None, Query(alias="status")] = None,
    zone_id: Annotated[uuid.UUID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 80,
) -> list[OrderHydratedOut]:
    """List orders scoped automatically by RBAC role."""
    stmt = (
        select(Order)
        .options(
            selectinload(Order.client),
            selectinload(Order.zone),
            selectinload(Order.warehouse),
            selectinload(Order.assigned_driver).selectinload(DriverProfile.user),
            selectinload(Order.items).selectinload(OrderItem.product),
            selectinload(Order.payments),
            selectinload(Order.review),
        )
        .order_by(Order.created_at.desc())
        .limit(limit)
    )

    if current_user.role == UserRole.CLIENT:
        stmt = stmt.where(Order.client_id == current_user.id)
    elif current_user.role == UserRole.DRIVER:
        if current_user.driver_profile is None:
            return []
        stmt = stmt.where(Order.assigned_driver_id == current_user.driver_profile.id)

    if status_filter is not None:
        stmt = stmt.where(Order.status == status_filter)
    if zone_id is not None:
        stmt = stmt.where(Order.zone_id == zone_id)

    orders = (await session.scalars(stmt)).all()
    return [_serialize_hydrated_order(o, current_user.role) for o in orders]


@router.get("/{order_id}")
async def get_order_detail(
    order_id: Annotated[uuid.UUID, Path()],
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> OrderHydratedOut:
    """Return full hydrated order detail with RBAC ownership verification."""
    order = await _fetch_hydrated_order(session, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")

    if current_user.role == UserRole.CLIENT and order.client_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    if (
        current_user.role == UserRole.DRIVER
        and current_user.driver_profile is not None
        and order.assigned_driver_id != current_user.driver_profile.id
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")

    return _serialize_hydrated_order(order, current_user.role)


@router.post("/{order_id}/accept")
async def driver_accept_order(
    order_id: Annotated[uuid.UUID, Path()],
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> OrderHydratedOut:
    """Driver accepts an assigned mission."""
    if driver_user.driver_profile is None:
        raise HTTPException(status_code=400, detail="Profil livreur manquant.")
    try:
        await handle_driver_accept_mission(
            session,
            order_id=order_id,
            driver_profile=driver_user.driver_profile,
            actor_user=driver_user,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    hydrated = await _fetch_hydrated_order(session, order_id)
    assert hydrated is not None
    return _serialize_hydrated_order(hydrated, driver_user.role)


@router.post("/{order_id}/reject")
async def driver_reject_order(
    order_id: Annotated[uuid.UUID, Path()],
    payload: RejectMissionRequest,
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> dict[str, Any]:
    """Driver refuses an offered mission -> automatically reassigns to the next best driver."""
    if driver_user.driver_profile is None:
        raise HTTPException(status_code=400, detail="Profil livreur manquant.")
    try:
        outcome = await handle_driver_reject_mission(
            session,
            order_id=order_id,
            driver_profile=driver_user.driver_profile,
            actor_user=driver_user,
            reason=payload.reason,
        )
        return {"ok": True, "reassignment": outcome.model_dump(mode="json")}
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.patch("/{order_id}/status")
async def advance_delivery_stage(
    order_id: Annotated[uuid.UUID, Path()],
    payload: UpdateOrderStageRequest,
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> OrderHydratedOut:
    """Advance delivery step (`RESTOCKING` -> `EN_ROUTE` -> `ARRIVED`)."""
    drv = driver_user.driver_profile
    if drv is None:
        raise HTTPException(status_code=400, detail="Profil livreur manquant.")

    order = await _fetch_hydrated_order(session, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")
    if order.assigned_driver_id != drv.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Mission non attribuée.")

    allowed_transitions: dict[OrderStatus, set[OrderStatus]] = {
        OrderStatus.ASSIGNED: {OrderStatus.EN_ROUTE, OrderStatus.RESTOCKING},
        OrderStatus.ACCEPTED: {OrderStatus.EN_ROUTE},
        OrderStatus.RESTOCKING: {OrderStatus.EN_ROUTE},
        OrderStatus.EN_ROUTE: {OrderStatus.ARRIVED},
    }
    if payload.status not in allowed_transitions.get(order.status, set()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Transition invalide de {order.status.value} vers {payload.status.value}.",
        )

    now = utc_now()
    # If driver was RESTOCKING at the depot and now departs EN_ROUTE, move missing reserved
    # warehouse units into the driver's embedded vehicle stock!
    if order.status == OrderStatus.RESTOCKING and payload.status == OrderStatus.EN_ROUTE:
        for item in order.items:
            ds = await session.scalar(
                select(DriverStock).where(
                    DriverStock.driver_id == drv.id,
                    DriverStock.product_id == item.product_id,
                )
            )
            if ds is None:
                ds = DriverStock(
                    driver_id=drv.id,
                    product_id=item.product_id,
                    quantity=0,
                    reserved_quantity=0,
                )
                session.add(ds)

            shortfall = max(0, item.quantity - ds.quantity)
            if shortfall > 0 and order.warehouse_id is not None:
                ws = await session.scalar(
                    select(WarehouseStock).where(
                        WarehouseStock.warehouse_id == order.warehouse_id,
                        WarehouseStock.product_id == item.product_id,
                    )
                )
                if ws is not None:
                    pulled = min(ws.quantity, shortfall)
                    ws.quantity -= pulled
                    ws.reserved_quantity = max(0, ws.reserved_quantity - pulled)
                    ds.quantity += pulled
                    ds.reserved_quantity += pulled
                    session.add(
                        StockMovement(
                            product_id=item.product_id,
                            movement_type=StockMovementType.LOAD_VEHICLE,
                            warehouse_id=order.warehouse_id,
                            driver_id=drv.id,
                            order_id=order.id,
                            actor_user_id=driver_user.id,
                            quantity_delta=pulled,
                            reason=f"Réapprovisionnement commande {order.order_number}",
                        )
                    )
        order.requires_restock = False

    if order.status == OrderStatus.ASSIGNED:
        order.accepted_at = now
        drv.active_orders_count += 1

    order.status = payload.status
    if payload.status == OrderStatus.EN_ROUTE:
        order.en_route_at = now
        drv.status = DriverStatus.EN_ROUTE
    elif payload.status == OrderStatus.ARRIVED:
        order.arrived_at = now

    add_audit_log(
        session,
        action=f"ORDER_STAGE_{payload.status.value}",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=driver_user.id,
        actor_role=driver_user.role.value,
    )
    await session.commit()

    hydrated = await _fetch_hydrated_order(session, order_id)
    assert hydrated is not None
    serialized = _serialize_hydrated_order(hydrated, UserRole.MANAGER)

    await realtime_publisher.emit_order_status_changed(
        order_data=serialized.model_dump(mode="json"),
        client_id=str(order.client_id),
        driver_id=str(drv.id),
    )
    return _serialize_hydrated_order(hydrated, driver_user.role)


@router.post("/{order_id}/confirm-delivery")
async def confirm_order_delivery(
    order_id: Annotated[uuid.UUID, Path()],
    payload: ConfirmDeliveryRequest,
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> OrderHydratedOut:
    """Confirm physical delivery via 4-digit confirmation code OR client SVG signature.

    Atomically deducts embedded vehicle stock, credits driver commission, updates client
    regularity & spend statistics, and synchronizes all 3 spaces in real time (§8).
    """
    order = await _fetch_hydrated_order(session, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")
    if order.status == OrderStatus.DELIVERED:
        return _serialize_hydrated_order(order, current_user.role)
    if order.status == OrderStatus.CANCELLED:
        raise HTTPException(status_code=400, detail="Cette commande a été annulée.")

    if current_user.role == UserRole.CLIENT and order.client_id != current_user.id:
        raise HTTPException(status_code=403, detail="Accès refusé.")
    if (
        current_user.role == UserRole.DRIVER
        and current_user.driver_profile is not None
        and order.assigned_driver_id != current_user.driver_profile.id
    ):
        raise HTTPException(status_code=403, detail="Cette commande ne vous est pas attribuée.")

    code_ok = bool(
        payload.confirmation_code
        and payload.confirmation_code.strip() == order.confirmation_code
    )
    sig_ok = bool(payload.signature_svg and len(payload.signature_svg.strip()) >= 16)
    if not (code_ok or sig_ok):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code de confirmation à 4 chiffres invalide ou signature cliente manquante.",
        )

    now = utc_now()
    order.status = OrderStatus.DELIVERED
    order.delivered_at = now
    if sig_ok and payload.signature_svg:
        order.signature_svg = payload.signature_svg.strip()

    # Settle cash payment on delivery
    if order.payment_status != PaymentStatus.PAID:
        order.payment_status = PaymentStatus.PAID
        for pay in order.payments:
            if pay.status in (TransactionStatus.INITIATED, TransactionStatus.PENDING_USER):
                pay.status = TransactionStatus.SUCCESS
                pay.confirmed_at = now

    # Deduct embedded driver stock & credit driver earnings
    drv = order.assigned_driver
    if drv is not None:
        for item in order.items:
            ds = await session.scalar(
                select(DriverStock).where(
                    DriverStock.driver_id == drv.id,
                    DriverStock.product_id == item.product_id,
                )
            )
            if ds is not None:
                ds.quantity = max(0, ds.quantity - item.quantity)
                ds.reserved_quantity = max(0, ds.reserved_quantity - item.quantity)

            session.add(
                StockMovement(
                    product_id=item.product_id,
                    movement_type=StockMovementType.DELIVERY_OUT,
                    driver_id=drv.id,
                    order_id=order.id,
                    actor_user_id=current_user.id,
                    quantity_delta=-item.quantity,
                    reason=f"Livraison confirmée {order.order_number}",
                )
            )

        drv.total_deliveries += 1
        drv.total_earnings_fcfa += order.driver_commission_fcfa
        drv.active_orders_count = max(0, drv.active_orders_count - 1)
        if drv.active_orders_count == 0:
            drv.status = DriverStatus.AVAILABLE

    # Update Client analytics (total orders, total spent, regularity score, loyalty points)
    client_prof = await session.scalar(
        select(ClientProfile).where(ClientProfile.user_id == order.client_id)
    )
    if client_prof is not None:
        client_prof.total_orders += 1
        client_prof.total_spent_fcfa += order.total_fcfa
        client_prof.loyalty_points += max(10, order.total_fcfa // 1000)
        client_prof.regularity_score = round(
            min(100.0, client_prof.regularity_score + 4.5 if client_prof.regularity_score else 65.0),
            2,
        )
        client_prof.last_order_at = now

    add_audit_log(
        session,
        action="ORDER_DELIVERED",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=current_user.id,
        actor_role=current_user.role.value,
        details={
            "order_number": order.order_number,
            "proof_mode": "CODE" if code_ok else "SIGNATURE",
            "total_fcfa": order.total_fcfa,
        },
    )
    await session.commit()

    hydrated = await _fetch_hydrated_order(session, order_id)
    assert hydrated is not None
    full_payload = _serialize_hydrated_order(hydrated, UserRole.MANAGER).model_dump(mode="json")

    await realtime_publisher.emit_order_status_changed(
        order_data=full_payload,
        client_id=str(order.client_id),
        driver_id=str(drv.id) if drv else None,
    )
    if drv is not None:
        for item in hydrated.items:
            await realtime_publisher.emit_stock_updated(
                scope="DRIVER",
                owner_id=str(drv.id),
                product_id=str(item.product_id),
                product_name=item.product.name,
                quantity=0,
                driver_id=str(drv.id),
            )
    await realtime_publisher.emit_analytics_refresh(
        {
            "event": "ORDER_DELIVERED",
            "order_id": str(order.id),
            "amount_fcfa": order.total_fcfa,
            "client_id": str(order.client_id),
        }
    )

    return _serialize_hydrated_order(hydrated, current_user.role)


@router.post("/{order_id}/cancel")
async def cancel_order(
    order_id: Annotated[uuid.UUID, Path()],
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> OrderHydratedOut:
    """Cancel an order prior to delivery and release any reserved stock."""
    order = await _fetch_hydrated_order(session, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")
    if current_user.role == UserRole.CLIENT and order.client_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    if order.status == OrderStatus.DELIVERED:
        raise HTTPException(status_code=400, detail="Impossible d'annuler une commande déjà livrée.")

    if order.assigned_driver_id is not None:
        await _release_stock_reservation(
            session,
            order=order,
            driver_id=order.assigned_driver_id,
            requires_restock=order.requires_restock,
            warehouse_id=order.warehouse_id,
        )
        if (
            order.assigned_driver is not None
            and order.accepted_at is not None
            and order.status != OrderStatus.CANCELLED
        ):
            order.assigned_driver.active_orders_count = max(
                0, order.assigned_driver.active_orders_count - 1
            )
            if order.assigned_driver.active_orders_count == 0:
                order.assigned_driver.status = DriverStatus.AVAILABLE

    order.status = OrderStatus.CANCELLED
    order.cancelled_at = utc_now()
    add_audit_log(
        session,
        action="ORDER_CANCELLED",
        entity_type="order",
        entity_id=str(order.id),
        actor_user_id=current_user.id,
        actor_role=current_user.role.value,
    )
    await session.commit()

    hydrated = await _fetch_hydrated_order(session, order_id)
    assert hydrated is not None
    await realtime_publisher.emit_order_status_changed(
        order_data=_serialize_hydrated_order(hydrated, UserRole.MANAGER).model_dump(mode="json"),
        client_id=str(order.client_id),
        driver_id=str(order.assigned_driver_id) if order.assigned_driver_id else None,
    )
    return _serialize_hydrated_order(hydrated, current_user.role)


@router.post("/{order_id}/review", status_code=status.HTTP_201_CREATED)
async def submit_delivery_review(
    order_id: Annotated[uuid.UUID, Path()],
    payload: SubmitReviewRequest,
    client_user: ClientUserDep,
    session: DbSessionDep,
) -> OrderReviewOut:
    """Client rates the driver (1..5 stars) after delivery, updating driver average score."""
    order = await _fetch_hydrated_order(session, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")
    if order.client_id != client_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    if order.status != OrderStatus.DELIVERED or order.assigned_driver_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Seule une commande livrée peut être notée.",
        )
    if order.review is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Vous avez déjà noté cette livraison.",
        )

    review = Review(
        order_id=order.id,
        client_id=client_user.id,
        driver_id=order.assigned_driver_id,
        rating=payload.rating,
        comment=payload.comment,
    )
    session.add(review)

    drv = order.assigned_driver
    if drv is not None:
        total_points = drv.rating_avg * drv.rating_count + payload.rating
        drv.rating_count += 1
        drv.rating_avg = round(total_points / drv.rating_count, 2)

    await session.commit()
    await session.refresh(review)
    return OrderReviewOut(
        id=review.id,
        rating=review.rating,
        comment=review.comment,
        created_at=review.created_at,
    )
