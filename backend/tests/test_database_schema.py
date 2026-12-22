"""Automated verification of PostGIS ORM schema, Alembic DDL, spatial helpers, and Lomé seed."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from geoalchemy2 import Geometry
import pytest

from app.core.hashing import hash_password, verify_password
from app.db.base import Base
from app.db.seed import DEMO_PASSWORD, ESSIVIVI_PRODUCTS, LOME_WAREHOUSES, LOME_ZONES
from app.models import (
    DriverStock,
    WarehouseStock,
    estimate_eta_minutes,
    haversine_km,
    make_point_wkt,
    make_polygon_wkt,
)

EXPECTED_TABLES = {
    "zones",
    "warehouses",
    "users",
    "driver_profiles",
    "client_profiles",
    "products",
    "warehouse_stocks",
    "driver_stocks",
    "orders",
    "order_items",
    "order_assignments",
    "payments",
    "reviews",
    "stock_movements",
    "restock_requests",
    "driver_locations",
    "alerts",
    "audit_logs",
    "system_configs",
}


def test_all_19_tables_registered_in_metadata() -> None:
    registered = set(Base.metadata.tables.keys())
    assert registered == EXPECTED_TABLES


def test_postgis_geometry_columns_use_srid_4326() -> None:
    spatial_columns = [
        ("zones", "boundary", "POLYGON"),
        ("warehouses", "location", "POINT"),
        ("driver_profiles", "current_location", "POINT"),
        ("client_profiles", "default_location", "POINT"),
        ("orders", "delivery_location", "POINT"),
        ("driver_locations", "location", "POINT"),
    ]
    for table_name, col_name, expected_geom in spatial_columns:
        col = Base.metadata.tables[table_name].c[col_name]
        assert isinstance(col.type, Geometry)
        assert col.type.srid == 4326
        assert col.type.geometry_type == expected_geom


def test_alembic_offline_sql_generation_covers_all_tables_and_gist_indexes(
    capsys: pytest.CaptureFixture[str],
) -> None:
    backend_dir = Path(__file__).resolve().parents[1]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    command.upgrade(alembic_cfg, "head", sql=True)
    generated_sql = capsys.readouterr().out

    assert "CREATE EXTENSION IF NOT EXISTS postgis;" in generated_sql
    for table_name in EXPECTED_TABLES:
        assert f"CREATE TABLE {table_name}" in generated_sql

    # Every ORM column must appear in the generated DDL
    for table_name, table in Base.metadata.tables.items():
        for col in table.columns:
            assert col.name in generated_sql, f"Missing column {table_name}.{col.name} in Alembic DDL"

    # Verify PostGIS GiST indexes
    for gist_idx in (
        "idx_zones_boundary",
        "idx_warehouses_location",
        "idx_driver_profiles_current_location",
        "idx_client_profiles_default_location",
        "idx_orders_delivery_location",
        "idx_driver_locations_location",
    ):
        assert gist_idx in generated_sql
        assert "USING gist" in generated_sql


def test_spatial_wkt_and_haversine_lome_distances() -> None:
    pt = make_point_wkt(6.1612, 1.2218)
    assert pt.srid == 4326
    assert pt.data == "POINT(1.221800 6.161200)"

    poly = make_polygon_wkt([(1.20, 6.14), (1.23, 6.14), (1.23, 6.17)])
    assert poly.srid == 4326
    assert poly.data.startswith("POLYGON((1.200000 6.140000,")
    assert poly.data.endswith("1.200000 6.140000))")

    with pytest.raises(ValueError):
        make_point_wkt(95.0, 1.22)

    # Distance between Tokoin Central Depot and Bè-Plage (~4.2 km)
    dist_km = haversine_km(6.1612, 1.2218, 6.1342, 1.2485)
    assert 3.5 <= dist_km <= 5.0
    eta = estimate_eta_minutes(dist_km)
    assert 10 <= eta <= 18


def test_lome_demo_seed_specifications_and_argon2_hashing() -> None:
    required_quartiers = {"Tokoin", "Bè", "Agoè-Nyivé", "Nyékonakpoè"}
    zone_names = {z["name"] for z in LOME_ZONES}
    assert required_quartiers.issubset(zone_names)
    assert len(LOME_ZONES) >= 12

    for z in LOME_ZONES:
        assert 6.10 <= z["center_lat"] <= 6.32
        assert 1.09 <= z["center_lng"] <= 1.38
        assert z["base_delivery_fee_fcfa"] >= 500

    assert any(w["is_main"] for w in LOME_WAREHOUSES)
    assert len(ESSIVIVI_PRODUCTS) >= 12
    for prod in ESSIVIVI_PRODUCTS:
        assert isinstance(prod["unit_price_fcfa"], int)
        assert prod["unit_price_fcfa"] > 0
        assert prod["model_3d_path"].endswith(".glb")

    hashed = hash_password(DEMO_PASSWORD)
    assert hashed != DEMO_PASSWORD
    assert verify_password(DEMO_PASSWORD, hashed) is True
    assert verify_password("WrongPassword!", hashed) is False


def test_stock_available_quantity_computed_properties() -> None:
    wh_stock = WarehouseStock(quantity=50, reserved_quantity=12)
    drv_stock = DriverStock(quantity=8, reserved_quantity=3)
    assert wh_stock.available_quantity == 38
    assert drv_stock.available_quantity == 5
