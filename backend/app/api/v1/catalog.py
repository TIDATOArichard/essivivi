"""Catalog, Lomé Zones, and Warehouses endpoints."""

import json
from typing import Annotated, Any
import uuid

from fastapi import APIRouter, HTTPException, Path, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from app.core.security import ManagerUserDep
from app.db.session import DbSessionDep
from app.models import (
    DriverProfile,
    DriverStock,
    Model3DType,
    Product,
    ProductCategory,
    Warehouse,
    WarehouseStock,
    Zone,
)
from app.realtime.publisher import realtime_publisher
from app.services.audit import add_audit_log

router = APIRouter(tags=["catalog"])


class ZoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    center_lat: float
    center_lng: float
    color_hex: str
    base_delivery_fee_fcfa: int
    polygon: dict[str, Any] | None = None


class WarehouseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    code: str
    address: str
    phone: str
    lat: float
    lng: float
    is_main: bool


class ProductOut(BaseModel):
    id: uuid.UUID
    sku: str
    name: str
    brand: str
    category: ProductCategory
    packaging: str
    volume_ml: int
    unit_price_fcfa: int
    crate_size: int
    color_hex: str
    model_3d_type: Model3DType
    model_3d_path: str
    image_url: str
    low_stock_threshold: int
    description: str | None
    is_active: bool
    warehouse_available: int
    fleet_available: int
    in_stock: bool


class ProductCreateRequest(BaseModel):
    sku: str = Field(min_length=3, max_length=48)
    name: str = Field(min_length=2, max_length=140)
    brand: str = Field(min_length=2, max_length=80)
    category: ProductCategory
    packaging: str = Field(min_length=2, max_length=80)
    volume_ml: int = Field(gt=0, le=25000)
    unit_price_fcfa: int = Field(ge=100, le=500000)
    crate_size: int = Field(default=12, ge=1, le=48)
    color_hex: str = Field(default="#0ea5e9", max_length=16)
    model_3d_type: Model3DType = Model3DType.BOTTLE
    image_url: str = Field(default="/images/products/flag-speciale.jpg", max_length=255)
    low_stock_threshold: int = Field(default=20, ge=1)
    initial_warehouse_qty: int = Field(default=50, ge=0)
    description: str | None = None


class ProductUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=140)
    unit_price_fcfa: int | None = Field(default=None, ge=100)
    low_stock_threshold: int | None = Field(default=None, ge=1)
    is_active: bool | None = None
    description: str | None = None


MODEL_PATHS = {
    Model3DType.BOTTLE: "/models/essivivi_bottle.glb",
    Model3DType.CAN: "/models/essivivi_can.glb",
    Model3DType.CRATE: "/models/essivivi_crate.glb",
}


@router.get("/zones")
async def list_lome_zones(session: DbSessionDep) -> list[ZoneOut]:
    """List all Lomé delivery neighborhoods with GeoJSON polygons and base fees."""
    zones = (await session.scalars(select(Zone).order_by(Zone.name))).all()
    results: list[ZoneOut] = []
    for z in zones:
        poly = json.loads(z.polygon_geojson) if z.polygon_geojson else None
        results.append(
            ZoneOut(
                id=z.id,
                name=z.name,
                slug=z.slug,
                description=z.description,
                center_lat=z.center_lat,
                center_lng=z.center_lng,
                color_hex=z.color_hex,
                base_delivery_fee_fcfa=z.base_delivery_fee_fcfa,
                polygon=poly,
            )
        )
    return results


@router.get("/warehouses")
async def list_warehouses(session: DbSessionDep) -> list[WarehouseOut]:
    """List all ESSIVIVI beverage depots in Lomé."""
    warehouses = (
        await session.scalars(select(Warehouse).order_by(Warehouse.is_main.desc(), Warehouse.name))
    ).all()
    return [WarehouseOut.model_validate(w) for w in warehouses]


@router.get("/products")
async def list_products(
    session: DbSessionDep,
    category: Annotated[ProductCategory | None, Query()] = None,
    search: Annotated[str | None, Query(max_length=80)] = None,
    active_only: Annotated[bool, Query()] = True,
) -> list[ProductOut]:
    """Return beverage catalog enriched with real-time warehouse and fleet availability."""
    stmt = select(Product).order_by(Product.category, Product.name)
    if active_only:
        stmt = stmt.where(Product.is_active.is_(True))
    if category is not None:
        stmt = stmt.where(Product.category == category)
    if search:
        pattern = f"%{search.strip().lower()}%"
        stmt = stmt.where(
            func.lower(Product.name).like(pattern) | func.lower(Product.brand).like(pattern)
        )

    products = list((await session.scalars(stmt)).all())
    if not products:
        return []

    wh_rows = (
        await session.execute(
            select(
                WarehouseStock.product_id,
                func.sum(WarehouseStock.quantity - WarehouseStock.reserved_quantity),
            ).group_by(WarehouseStock.product_id)
        )
    ).all()
    wh_avail = {pid: max(0, int(total or 0)) for pid, total in wh_rows}

    drv_rows = (
        await session.execute(
            select(
                DriverStock.product_id,
                func.sum(DriverStock.quantity - DriverStock.reserved_quantity),
            ).group_by(DriverStock.product_id)
        )
    ).all()
    drv_avail = {pid: max(0, int(total or 0)) for pid, total in drv_rows}

    out: list[ProductOut] = []
    for p in products:
        w_qty = wh_avail.get(p.id, 0)
        f_qty = drv_avail.get(p.id, 0)
        out.append(
            ProductOut(
                id=p.id,
                sku=p.sku,
                name=p.name,
                brand=p.brand,
                category=p.category,
                packaging=p.packaging,
                volume_ml=p.volume_ml,
                unit_price_fcfa=p.unit_price_fcfa,
                crate_size=p.crate_size,
                color_hex=p.color_hex,
                model_3d_type=p.model_3d_type,
                model_3d_path=p.model_3d_path,
                image_url=p.image_url,
                low_stock_threshold=p.low_stock_threshold,
                description=p.description,
                is_active=p.is_active,
                warehouse_available=w_qty,
                fleet_available=f_qty,
                in_stock=(w_qty + f_qty) > 0,
            )
        )
    return out


@router.post("/products", status_code=status.HTTP_201_CREATED)
async def create_product(
    payload: ProductCreateRequest,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> ProductOut:
    """Manager-only creation of a beverage product and its initial stock slots."""
    existing = await session.scalar(
        select(Product).where(func.lower(Product.sku) == payload.sku.strip().lower())
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Un produit avec ce code SKU existe déjà.",
        )

    product = Product(
        sku=payload.sku.strip().upper(),
        name=payload.name.strip(),
        brand=payload.brand.strip(),
        category=payload.category,
        packaging=payload.packaging.strip(),
        volume_ml=payload.volume_ml,
        unit_price_fcfa=payload.unit_price_fcfa,
        crate_size=payload.crate_size,
        color_hex=payload.color_hex,
        model_3d_type=payload.model_3d_type,
        model_3d_path=MODEL_PATHS[payload.model_3d_type],
        image_url=payload.image_url,
        low_stock_threshold=payload.low_stock_threshold,
        description=payload.description,
        is_active=True,
    )
    session.add(product)
    await session.flush()

    warehouses = (await session.scalars(select(Warehouse))).all()
    for wh in warehouses:
        qty = payload.initial_warehouse_qty if wh.is_main else 0
        session.add(
            WarehouseStock(
                warehouse_id=wh.id,
                product_id=product.id,
                quantity=qty,
                reserved_quantity=0,
                low_stock_threshold=payload.low_stock_threshold,
            )
        )

    drivers = (await session.scalars(select(DriverProfile))).all()
    for drv in drivers:
        session.add(
            DriverStock(
                driver_id=drv.id,
                product_id=product.id,
                quantity=0,
                reserved_quantity=0,
            )
        )

    add_audit_log(
        session,
        action="PRODUCT_CREATED",
        entity_type="product",
        entity_id=str(product.id),
        actor_user_id=manager.id,
        actor_role=manager.role.value,
        details={"sku": product.sku, "name": product.name},
    )
    await session.commit()

    await realtime_publisher.emit_stock_updated(
        scope="WAREHOUSE",
        owner_id="all",
        product_id=str(product.id),
        product_name=product.name,
        quantity=payload.initial_warehouse_qty,
    )

    return ProductOut(
        id=product.id,
        sku=product.sku,
        name=product.name,
        brand=product.brand,
        category=product.category,
        packaging=product.packaging,
        volume_ml=product.volume_ml,
        unit_price_fcfa=product.unit_price_fcfa,
        crate_size=product.crate_size,
        color_hex=product.color_hex,
        model_3d_type=product.model_3d_type,
        model_3d_path=product.model_3d_path,
        image_url=product.image_url,
        low_stock_threshold=product.low_stock_threshold,
        description=product.description,
        is_active=product.is_active,
        warehouse_available=payload.initial_warehouse_qty,
        fleet_available=0,
        in_stock=payload.initial_warehouse_qty > 0,
    )


@router.patch("/products/{product_id}")
async def update_product(
    product_id: Annotated[uuid.UUID, Path()],
    payload: ProductUpdateRequest,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> dict[str, Any]:
    """Manager-only update of beverage pricing, stock alert threshold, or availability."""
    product = await session.scalar(select(Product).where(Product.id == product_id))
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produit introuvable.")

    if payload.name is not None:
        product.name = payload.name.strip()
    if payload.unit_price_fcfa is not None:
        product.unit_price_fcfa = payload.unit_price_fcfa
    if payload.low_stock_threshold is not None:
        product.low_stock_threshold = payload.low_stock_threshold
    if payload.is_active is not None:
        product.is_active = payload.is_active
    if payload.description is not None:
        product.description = payload.description

    add_audit_log(
        session,
        action="PRODUCT_UPDATED",
        entity_type="product",
        entity_id=str(product.id),
        actor_user_id=manager.id,
        actor_role=manager.role.value,
        details=payload.model_dump(exclude_none=True),
    )
    await session.commit()
    return {"ok": True, "id": str(product.id), "unit_price_fcfa": product.unit_price_fcfa}
