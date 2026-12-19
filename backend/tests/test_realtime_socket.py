"""Integration tests for Socket.IO authentication, room RBAC, live GPS ETA, and route deviation alerts."""

from httpx import AsyncClient
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.seed import DEMO_PASSWORD, seed_demo_data
from app.models import Alert, AlertType, Order, OrderStatus
from app.realtime.publisher import realtime_publisher
from app.realtime.socket_manager import (
    authenticate_socket_connection,
    authorize_order_room_join,
    process_live_driver_gps,
)


async def test_socket_handshake_authentication_and_driver_profile_resolution(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Missing or invalid JWT -> ConnectionRefusedError
    with pytest.raises(ConnectionRefusedError):
        await authenticate_socket_connection("sid-bad", {}, {"token": "invalid.jwt.token"})

    # Valid Driver JWT -> resolves user_id, role=DRIVER, and driver_profile_id
    drv_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "edem.lawson@essivivi.tg", "password": DEMO_PASSWORD},
    )
    drv_token = drv_login.json()["access_token"]

    session_info = await authenticate_socket_connection(
        "sid-drv-1",
        {},
        {"token": drv_token},
    )
    assert session_info["role"] == "DRIVER"
    assert session_info["driver_profile_id"] is not None


async def test_order_room_rbac_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    active_order = await db_session.scalar(
        select(Order).where(Order.status == OrderStatus.EN_ROUTE)
    )
    assert active_order is not None

    # Owner Client (etoile.golfe@client.tg)
    owner_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "etoile.golfe@client.tg", "password": DEMO_PASSWORD},
    )
    owner_session = await authenticate_socket_connection(
        "sid-owner",
        {},
        {"token": owner_login.json()["access_token"]},
    )
    allowed_owner, _ = await authorize_order_room_join(owner_session, str(active_order.id))
    assert allowed_owner is True

    # Other Client (maquis.palmier@client.tg) -> DENIED
    other_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "maquis.palmier@client.tg", "password": DEMO_PASSWORD},
    )
    other_session = await authenticate_socket_connection(
        "sid-other",
        {},
        {"token": other_login.json()["access_token"]},
    )
    allowed_other, _ = await authorize_order_room_join(other_session, str(active_order.id))
    assert allowed_other is False

    # Manager -> ALLOWED
    mgr_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    mgr_session = await authenticate_socket_connection(
        "sid-mgr",
        {},
        {"token": mgr_login.json()["access_token"]},
    )
    allowed_mgr, _ = await authorize_order_room_join(mgr_session, str(active_order.id))
    assert allowed_mgr is True


async def test_live_driver_gps_broadcast_eta_and_route_deviation_alert(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Edem Lawson has the seeded EN_ROUTE order to Nyékonakpoè (6.1369, 1.2022)
    drv_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "edem.lawson@essivivi.tg", "password": DEMO_PASSWORD},
    )
    drv_session = await authenticate_socket_connection(
        "sid-edem",
        {},
        {"token": drv_login.json()["access_token"]},
    )

    # 1. Normal approach toward Nyékonakpoè client
    normal_ack = await process_live_driver_gps(
        drv_session,
        {"lat": 6.1380, "lng": 1.2040, "speed_kmh": 26.0, "heading_deg": 210.0},
    )
    assert normal_ack["ok"] is True
    assert normal_ack["order_id"] is not None
    assert normal_ack["eta_minutes"] is not None
    assert normal_ack["distance_km"] < 0.5

    events = list(realtime_publisher.recent_events)
    assert any(e["event"] == "driver:location" for e in events)
    loc_evt = next(e for e in events if e["event"] == "driver:location")
    assert "role:MANAGER" in loc_evt["rooms"]
    assert f"order:{normal_ack['order_id']}" in loc_evt["rooms"]

    # 2. Non-driver cannot emit GPS
    mgr_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    mgr_token = mgr_login.json()["access_token"]
    mgr_session = await authenticate_socket_connection("sid-mgr2", {}, {"token": mgr_token})
    with pytest.raises(PermissionError):
        await process_live_driver_gps(mgr_session, {"lat": 6.15, "lng": 1.22})

    # 3. Abnormal detour (> 1.8 km away toward Baguida) triggers ROUTE_DEVIATION alert
    await process_live_driver_gps(
        drv_session,
        {"lat": 6.1615, "lng": 1.3180, "speed_kmh": 35.0, "heading_deg": 90.0},
    )
    deviation_alert = await db_session.scalar(
        select(Alert).where(Alert.alert_type == AlertType.ROUTE_DEVIATION)
    )
    assert deviation_alert is not None
    assert any(e["event"] == "alert:created" for e in realtime_publisher.recent_events)

    # 4. Realtime diagnostic REST endpoints
    status_resp = await client.get(
        "/api/v1/realtime/status",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert status_resp.status_code == 200
    assert status_resp.json()["recent_events_buffered"] >= 2

    recent_resp = await client.get(
        "/api/v1/realtime/recent-events",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert recent_resp.status_code == 200
    assert len(recent_resp.json()) >= 2
