"""Warehouse stocks, embedded driver stocks, replenishments, and restock requests."""

from datetime import datetime
from typing import Annotated, Any
import uuid

from fastapi import APIRouter, HTTPException, Path, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.security import DriverUserDep, ManagerOrDriverDep, ManagerUserDep
from app.db.base import utc_now
from app.db.session import DbSessionDep
from app.models import (
    Alert,
    AlertSeverity,
    AlertType,
    DriverProfile,
    DriverStatus,
    DriverStock,
    Product,
    RestockRequest,
    RestockRequestStatus,
    StockMovement,
    StockMovementType,
    UserRole,
    Warehouse,
    WarehouseStock,
)
from app.realtime.publisher import realtime_publisher
from app.services.audit import add_audit_log

router = APIRouter(prefix="/stocks", tags=["stocks"])


class WarehouseStockItemOut(BaseModel):
    id: uuid.UUID
    warehouse_id: uuid.UUID
    warehouse_name: str
    product_id: uuid.UUID
    product_sku: str
    product_name: str
    image_url: str
    category: str
    quantity: int
    reserved_quantity: int
    available_quantity: int
    low_stock_threshold: int
    is_low_stock: bool


class DriverEmbeddedStockItemOut(BaseModel):
    product_id: uuid.UUID
    product_sku: str
    product_name: str
    image_url: str
    category: str
    color_hex: str
    quantity: int
    reserved_quantity: int
    available_quantity: int


class DriverStockOverviewOut(BaseModel):
    driver_id: uuid.UUID
    driver_name: str
    vehicle_type: str
    vehicle_plate: str
    status: str
    total_units_loaded: int
    max_capacity_crates: int
    items: list[DriverEmbeddedStockItemOut]


class StocksOverviewOut(BaseModel):
    warehouse_stocks: list[WarehouseStockItemOut]
    driver_stocks: list[DriverStockOverviewOut]
    low_stock_count: int


class WarehouseReplenishRequest(BaseModel):
    warehouse_id: uuid.UUID
    product_id: uuid.UUID
    quantity_added: int = Field(gt=0, le=10000)
    reason: str = Field(default="Approvisionnement fournisseur Lomé", max_length=255)


class VehicleLoadItem(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(gt=0, le=500)


class VehicleLoadRequest(BaseModel):
    warehouse_id: uuid.UUID
    items: list[VehicleLoadItem] = Field(min_length=1)
    reason: str = Field(default="Chargement véhicule au dépôt", max_length=255)


class StockMovementOut(BaseModel):
    id: uuid.UUID
    product_id: uuid.UUID
    product_name: str
    movement_type: str
    warehouse_id: uuid.UUID | None
    driver_id: uuid.UUID | None
    order_id: uuid.UUID | None
    quantity_delta: int
    reason: str
    created_at: datetime


class RestockItemInput(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(gt=0, le=200)


class CreateRestockRequestPayload(BaseModel):
    warehouse_id: uuid.UUID | None = None
    items: list[RestockItemInput] = Field(min_length=1)
    notes: str | None = Field(default=None, max_length=300)


class ResolveRestockRequestPayload(BaseModel):
    status: RestockRequestStatus
    notes: str | None = Field(default=None, max_length=300)


class RestockRequestOut(BaseModel):
    id: uuid.UUID
    driver_id: uuid.UUID
    driver_name: str
    vehicle_plate: str
    warehouse_id: uuid.UUID
    warehouse_name: str
    status: str
    requested_items: list[dict[str, Any]]
    notes: str | None
    created_at: datetime
    resolved_at: datetime | None


@router.get("/overview")
async def get_stocks_overview(
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> StocksOverviewOut:
    """Return complete inventory visibility across warehouses and every driver's vehicle."""
    wh_stocks = (
        await session.scalars(
            select(WarehouseStock)
            .options(
                selectinload(WarehouseStock.warehouse),
                selectinload(WarehouseStock.product),
            )
            .order_by(WarehouseStock.warehouse_id)
        )
    ).all()

    wh_out: list[WarehouseStockItemOut] = []
    low_count = 0
    for ws in wh_stocks:
        is_low = ws.available_quantity < ws.low_stock_threshold
        if is_low:
            low_count += 1
        wh_out.append(
            WarehouseStockItemOut(
                id=ws.id,
                warehouse_id=ws.warehouse_id,
                warehouse_name=ws.warehouse.name,
                product_id=ws.product_id,
                product_sku=ws.product.sku,
                product_name=ws.product.name,
                image_url=ws.product.image_url,
                category=ws.product.category.value,
                quantity=ws.quantity,
                reserved_quantity=ws.reserved_quantity,
                available_quantity=ws.available_quantity,
                low_stock_threshold=ws.low_stock_threshold,
                is_low_stock=is_low,
            )
        )

    drivers = (
        await session.scalars(
            select(DriverProfile).options(
                selectinload(DriverProfile.user),
                selectinload(DriverProfile.stocks).selectinload(DriverStock.product),
            )
        )
    ).all()

    drv_out: list[DriverStockOverviewOut] = []
    for drv in drivers:
        items_list: list[DriverEmbeddedStockItemOut] = []
        total_loaded = 0
        for ds in drv.stocks:
            total_loaded += ds.quantity
            items_list.append(
                DriverEmbeddedStockItemOut(
                    product_id=ds.product_id,
                    product_sku=ds.product.sku,
                    product_name=ds.product.name,
                    image_url=ds.product.image_url,
                    category=ds.product.category.value,
                    color_hex=ds.product.color_hex,
                    quantity=ds.quantity,
                    reserved_quantity=ds.reserved_quantity,
                    available_quantity=ds.available_quantity,
                )
            )
        items_list.sort(key=lambda x: x.product_name)
        drv_out.append(
            DriverStockOverviewOut(
                driver_id=drv.id,
                driver_name=drv.user.full_name,
                vehicle_type=drv.vehicle_type.value,
                vehicle_plate=drv.vehicle_plate,
                status=drv.status.value,
                total_units_loaded=total_loaded,
                max_capacity_crates=drv.max_capacity_crates,
                items=items_list,
            )
        )

    return StocksOverviewOut(
        warehouse_stocks=wh_out,
        driver_stocks=drv_out,
        low_stock_count=low_count,
    )


@router.post("/warehouse/replenish")
async def replenish_warehouse_stock(
    payload: WarehouseReplenishRequest,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> WarehouseStockItemOut:
    """Replenish warehouse stock, record stock movement, and auto-resolve low-stock alerts."""
    ws = await session.scalar(
        select(WarehouseStock)
        .options(selectinload(WarehouseStock.warehouse), selectinload(WarehouseStock.product))
        .where(
            WarehouseStock.warehouse_id == payload.warehouse_id,
            WarehouseStock.product_id == payload.product_id,
        )
    )
    if ws is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Ligne de stock magasin introuvable.",
        )

    ws.quantity += payload.quantity_added
    session.add(
        StockMovement(
            product_id=ws.product_id,
            movement_type=StockMovementType.WAREHOUSE_IN,
            warehouse_id=ws.warehouse_id,
            actor_user_id=manager.id,
            quantity_delta=payload.quantity_added,
            reason=payload.reason,
        )
    )

    if ws.available_quantity >= ws.low_stock_threshold:
        open_alerts = (
            await session.scalars(
                select(Alert).where(
                    Alert.product_id == ws.product_id,
                    Alert.alert_type == AlertType.LOW_STOCK,
                    Alert.is_resolved.is_(False),
                )
            )
        ).all()
        now = utc_now()
        for al in open_alerts:
            al.is_resolved = True
            al.resolved_at = now

    add_audit_log(
        session,
        action="WAREHOUSE_STOCK_REPLENISHED",
        entity_type="warehouse_stock",
        entity_id=str(ws.id),
        actor_user_id=manager.id,
        actor_role=manager.role.value,
        details={
            "product": ws.product.name,
            "added": payload.quantity_added,
            "new_quantity": ws.quantity,
        },
    )
    await session.commit()

    await realtime_publisher.emit_stock_updated(
        scope="WAREHOUSE",
        owner_id=str(ws.warehouse_id),
        product_id=str(ws.product_id),
        product_name=ws.product.name,
        quantity=ws.quantity,
    )

    return WarehouseStockItemOut(
        id=ws.id,
        warehouse_id=ws.warehouse_id,
        warehouse_name=ws.warehouse.name,
        product_id=ws.product_id,
        product_sku=ws.product.sku,
        product_name=ws.product.name,
        image_url=ws.product.image_url,
        category=ws.product.category.value,
        quantity=ws.quantity,
        reserved_quantity=ws.reserved_quantity,
        available_quantity=ws.available_quantity,
        low_stock_threshold=ws.low_stock_threshold,
        is_low_stock=ws.available_quantity < ws.low_stock_threshold,
    )


@router.post("/drivers/{driver_id}/load")
async def load_driver_vehicle_from_warehouse(
    driver_id: Annotated[uuid.UUID, Path()],
    payload: VehicleLoadRequest,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> dict[str, Any]:
    """Transfer beverage stock from a warehouse into a driver's embedded vehicle."""
    drv = await session.scalar(
        select(DriverProfile)
        .options(selectinload(DriverProfile.user))
        .where(DriverProfile.id == driver_id)
    )
    if drv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Livreur introuvable.")

    created_alerts: list[Alert] = []
    transferred_summary: list[dict[str, Any]] = []

    for item in payload.items:
        ws = await session.scalar(
            select(WarehouseStock)
            .options(selectinload(WarehouseStock.product))
            .where(
                WarehouseStock.warehouse_id == payload.warehouse_id,
                WarehouseStock.product_id == item.product_id,
            )
        )
        if ws is None or ws.available_quantity < item.quantity:
            prod_label = ws.product.name if ws else str(item.product_id)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Stock magasin insuffisant pour {prod_label}.",
            )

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

        ws.quantity -= item.quantity
        ds.quantity += item.quantity

        session.add(
            StockMovement(
                product_id=item.product_id,
                movement_type=StockMovementType.LOAD_VEHICLE,
                warehouse_id=payload.warehouse_id,
                driver_id=drv.id,
                actor_user_id=manager.id,
                quantity_delta=item.quantity,
                reason=f"{payload.reason} ({drv.user.full_name})",
            )
        )
        transferred_summary.append(
            {
                "product_id": str(item.product_id),
                "product_name": ws.product.name,
                "loaded_qty": item.quantity,
                "driver_new_qty": ds.quantity,
                "warehouse_new_qty": ws.quantity,
            }
        )

        if ws.available_quantity < ws.low_stock_threshold:
            existing_al = await session.scalar(
                select(Alert).where(
                    Alert.product_id == ws.product_id,
                    Alert.alert_type == AlertType.LOW_STOCK,
                    Alert.is_resolved.is_(False),
                )
            )
            if existing_al is None:
                al = Alert(
                    alert_type=AlertType.LOW_STOCK,
                    severity=AlertSeverity.WARNING,
                    title=f"Seuil de stock bas — {ws.product.name}",
                    message=(
                        f"Il reste {ws.available_quantity} unités disponibles de "
                        f"{ws.product.name} (seuil : {ws.low_stock_threshold})."
                    ),
                    product_id=ws.product_id,
                    is_resolved=False,
                )
                session.add(al)
                created_alerts.append(al)

    add_audit_log(
        session,
        action="DRIVER_VEHICLE_LOADED",
        entity_type="driver_stock",
        entity_id=str(drv.id),
        actor_user_id=manager.id,
        actor_role=manager.role.value,
        details={"driver": drv.user.full_name, "items": transferred_summary},
    )
    await session.commit()

    for t in transferred_summary:
        await realtime_publisher.emit_stock_updated(
            scope="DRIVER",
            owner_id=str(drv.id),
            product_id=t["product_id"],
            product_name=t["product_name"],
            quantity=t["driver_new_qty"],
            driver_id=str(drv.id),
        )
    for al in created_alerts:
        await session.refresh(al)
        await realtime_publisher.emit_alert(
            alert_data={
                "id": str(al.id),
                "alert_type": al.alert_type.value,
                "severity": al.severity.value,
                "title": al.title,
                "message": al.message,
                "product_id": str(al.product_id),
                "is_resolved": False,
            }
        )

    return {"ok": True, "driver_id": str(drv.id), "transferred": transferred_summary}


@router.get("/movements")
async def list_stock_movements(
    _manager: ManagerUserDep,
    session: DbSessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 60,
) -> list[StockMovementOut]:
    """Return recent stock movement ledger across depots and vehicles."""
    rows = (
        await session.execute(
            select(StockMovement, Product.name)
            .join(Product, StockMovement.product_id == Product.id)
            .order_by(StockMovement.created_at.desc())
            .limit(limit)
        )
    ).all()
    return [
        StockMovementOut(
            id=mov.id,
            product_id=mov.product_id,
            product_name=prod_name,
            movement_type=mov.movement_type.value,
            warehouse_id=mov.warehouse_id,
            driver_id=mov.driver_id,
            order_id=mov.order_id,
            quantity_delta=mov.quantity_delta,
            reason=mov.reason,
            created_at=mov.created_at,
        )
        for mov, prod_name in rows
    ]


@router.post("/restock-requests", status_code=status.HTTP_201_CREATED)
async def create_driver_restock_request(
    payload: CreateRestockRequestPayload,
    driver_user: DriverUserDep,
    session: DbSessionDep,
) -> RestockRequestOut:
    """Driver requests a return to store for vehicle stock replenishment (§5)."""
    drv = driver_user.driver_profile
    if drv is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Profil livreur introuvable.",
        )

    if payload.warehouse_id is not None:
        wh = await session.scalar(select(Warehouse).where(Warehouse.id == payload.warehouse_id))
    else:
        wh = await session.scalar(select(Warehouse).order_by(Warehouse.is_main.desc()).limit(1))
    if wh is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Magasin introuvable.")

    prod_ids = [it.product_id for it in payload.items]
    products = (await session.scalars(select(Product).where(Product.id.in_(prod_ids)))).all()
    prod_map = {p.id: p for p in products}

    enriched_items: list[dict[str, Any]] = []
    for it in payload.items:
        prod = prod_map.get(it.product_id)
        if prod is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Produit {it.product_id} introuvable.",
            )
        enriched_items.append(
            {
                "product_id": str(prod.id),
                "product_name": prod.name,
                "sku": prod.sku,
                "quantity": it.quantity,
            }
        )

    req = RestockRequest(
        driver_id=drv.id,
        warehouse_id=wh.id,
        status=RestockRequestStatus.PENDING,
        requested_items=enriched_items,
        notes=payload.notes,
    )
    session.add(req)

    alert = Alert(
        alert_type=AlertType.RESTOCK_REQUEST,
        severity=AlertSeverity.INFO,
        title=f"Demande retour magasin — {driver_user.full_name}",
        message=(
            f"{driver_user.full_name} ({drv.vehicle_plate}) demande un réapprovisionnement "
            f"au {wh.name} ({len(enriched_items)} référence(s))."
        ),
        driver_id=drv.id,
        is_resolved=False,
    )
    session.add(alert)
    await session.commit()
    await session.refresh(req)
    await session.refresh(alert)

    out = RestockRequestOut(
        id=req.id,
        driver_id=drv.id,
        driver_name=driver_user.full_name,
        vehicle_plate=drv.vehicle_plate,
        warehouse_id=wh.id,
        warehouse_name=wh.name,
        status=req.status.value,
        requested_items=req.requested_items,
        notes=req.notes,
        created_at=req.created_at,
        resolved_at=req.resolved_at,
    )
    await realtime_publisher.emit_restock_updated(
        driver_id=str(drv.id),
        restock_data=out.model_dump(mode="json"),
    )
    await realtime_publisher.emit_alert(
        alert_data={
            "id": str(alert.id),
            "alert_type": alert.alert_type.value,
            "severity": alert.severity.value,
            "title": alert.title,
            "message": alert.message,
            "driver_id": str(drv.id),
            "is_resolved": False,
        }
    )
    return out


@router.get("/restock-requests")
async def list_restock_requests(
    current_user: ManagerOrDriverDep,
    session: DbSessionDep,
) -> list[RestockRequestOut]:
    """List vehicle restock requests (all for Manager, own for Driver)."""
    stmt = (
        select(RestockRequest, Warehouse.name)
        .join(Warehouse, RestockRequest.warehouse_id == Warehouse.id)
        .options(selectinload(RestockRequest.driver).selectinload(DriverProfile.user))
        .order_by(RestockRequest.created_at.desc())
    )
    if current_user.role == UserRole.DRIVER and current_user.driver_profile is not None:
        stmt = stmt.where(RestockRequest.driver_id == current_user.driver_profile.id)

    rows = (await session.execute(stmt)).all()
    return [
        RestockRequestOut(
            id=req.id,
            driver_id=req.driver_id,
            driver_name=req.driver.user.full_name,
            vehicle_plate=req.driver.vehicle_plate,
            warehouse_id=req.warehouse_id,
            warehouse_name=wh_name,
            status=req.status.value,
            requested_items=req.requested_items,
            notes=req.notes,
            created_at=req.created_at,
            resolved_at=req.resolved_at,
        )
        for req, wh_name in rows
    ]


@router.patch("/restock-requests/{request_id}")
async def resolve_restock_request(
    request_id: Annotated[uuid.UUID, Path()],
    payload: ResolveRestockRequestPayload,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> RestockRequestOut:
    """Manager approves, completes (transferring stock to vehicle), or rejects a restock request."""
    req = await session.scalar(
        select(RestockRequest)
        .options(selectinload(RestockRequest.driver).selectinload(DriverProfile.user))
        .where(RestockRequest.id == request_id)
    )
    if req is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Demande introuvable.")

    wh = await session.scalar(select(Warehouse).where(Warehouse.id == req.warehouse_id))
    assert wh is not None

    now = utc_now()
    if (
        payload.status == RestockRequestStatus.COMPLETED
        and req.status != RestockRequestStatus.COMPLETED
    ):
        for item in req.requested_items:
            prod_uuid = uuid.UUID(str(item["product_id"]))
            qty = int(item["quantity"])
            ws = await session.scalar(
                select(WarehouseStock).where(
                    WarehouseStock.warehouse_id == req.warehouse_id,
                    WarehouseStock.product_id == prod_uuid,
                )
            )
            if ws is None or ws.available_quantity < qty:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Stock magasin insuffisant pour {item.get('product_name', prod_uuid)}.",
                )
            ds = await session.scalar(
                select(DriverStock).where(
                    DriverStock.driver_id == req.driver_id,
                    DriverStock.product_id == prod_uuid,
                )
            )
            if ds is None:
                ds = DriverStock(
                    driver_id=req.driver_id,
                    product_id=prod_uuid,
                    quantity=0,
                    reserved_quantity=0,
                )
                session.add(ds)

            ws.quantity -= qty
            ds.quantity += qty
            session.add(
                StockMovement(
                    product_id=prod_uuid,
                    movement_type=StockMovementType.RESTOCK_RETURN,
                    warehouse_id=req.warehouse_id,
                    driver_id=req.driver_id,
                    actor_user_id=manager.id,
                    quantity_delta=qty,
                    reason=f"Réapprovisionnement validé ({req.driver.user.full_name})",
                )
            )

        if req.driver.status == DriverStatus.RESTOCKING and req.driver.active_orders_count == 0:
            req.driver.status = DriverStatus.AVAILABLE

    req.status = payload.status
    if payload.notes:
        req.notes = payload.notes
    if payload.status in (RestockRequestStatus.COMPLETED, RestockRequestStatus.REJECTED):
        req.resolved_by_id = manager.id
        req.resolved_at = now

    await session.commit()
    out = RestockRequestOut(
        id=req.id,
        driver_id=req.driver_id,
        driver_name=req.driver.user.full_name,
        vehicle_plate=req.driver.vehicle_plate,
        warehouse_id=wh.id,
        warehouse_name=wh.name,
        status=req.status.value,
        requested_items=req.requested_items,
        notes=req.notes,
        created_at=req.created_at,
        resolved_at=req.resolved_at,
    )
    await realtime_publisher.emit_restock_updated(
        driver_id=str(req.driver_id),
        restock_data=out.model_dump(mode="json"),
    )
    return out
