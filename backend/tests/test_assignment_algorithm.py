"""Comprehensive tests for the §7 Spatial & Multi-Criteria Order Assignment Algorithm."""

from datetime import timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.seed import DEMO_PASSWORD, seed_demo_data
from app.models import (
    Alert,
    AlertType,
    AssignmentStatus,
    DriverProfile,
    DriverStatus,
    Order,
    OrderAssignment,
    OrderItem,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    Product,
    User,
    make_point_wkt,
)
from app.services.assignment import (
    assign_order_automatically,
    expire_stale_assignments,
    handle_driver_accept_mission,
    handle_driver_reject_mission,
)


async def _create_test_order(
    session: AsyncSession,
    *,
    client_email: str,
    lat: float,
    lng: float,
    address: str,
    sku_quantities: list[tuple[str, int]],
    order_number: str,
) -> Order:
    client_user = await session.scalar(select(User).where(User.email == client_email))
    assert client_user is not None

    subtotal = 0
    items: list[OrderItem] = []
    for sku, qty in sku_quantities:
        prod = await session.scalar(select(Product).where(Product.sku == sku))
        assert prod is not None
        line_total = prod.unit_price_fcfa * qty
        subtotal += line_total
        items.append(
            OrderItem(
                product_id=prod.id,
                quantity=qty,
                unit_price_fcfa=prod.unit_price_fcfa,
                line_total_fcfa=line_total,
            )
        )

    order = Order(
        order_number=order_number,
        client_id=client_user.id,
        status=OrderStatus.PENDING,
        requires_restock=False,
        delivery_address=address,
        delivery_lat=lat,
        delivery_lng=lng,
        delivery_location=make_point_wkt(lat, lng),
        subtotal_fcfa=subtotal,
        delivery_fee_fcfa=500,
        driver_commission_fcfa=800,
        total_fcfa=subtotal + 500,
        payment_method=PaymentMethod.TMONEY,
        payment_status=PaymentStatus.PENDING,
        confirmation_code="8421",
    )
    order.items.extend(items)
    session.add(order)
    await session.commit()
    await session.refresh(order)
    return order


async def test_case_1_closest_driver_has_full_embedded_stock_direct_delivery(
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Order in Tokoin (6.1565, 1.2190) -> Koffi Mensah is closest (6.1578, 1.2205) and has 8 Flag crates
    order = await _create_test_order(
        db_session,
        client_email="maquis.palmier@client.tg",
        lat=6.1565,
        lng=1.2190,
        address="Tokoin Habitat, Lomé",
        sku_quantities=[("ESS-BIERE-FLAG-C12", 4)],
        order_number="ESS-TEST-DIRECT-01",
    )

    outcome = await assign_order_automatically(db_session, order.id)
    assert outcome.order_status == OrderStatus.ASSIGNED.value
    assert outcome.assigned_driver_name == "Koffi Mensah"
    assert outcome.requires_restock is False
    assert outcome.detour_km == 0.0
    assert outcome.selection_reason == "CLOSEST_DRIVER_DIRECT_STOCK"


async def test_case_2_closest_driver_partial_stock_reasonable_warehouse_detour(
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Order in Bè (6.1440, 1.2390) between Tokoin Warehouse and Komi Agbeko (6.1388, 1.2442)
    # Komi Agbeko only carries 2 beer crates in vehicle ("PARTIAL"), order asks for 5 Flag crates!
    # Detour via Tokoin Central Warehouse is short (< 6.0 km) -> Komi passes by store to restock!
    order = await _create_test_order(
        db_session,
        client_email="bar.lagune@client.tg",
        lat=6.1440,
        lng=1.2390,
        address="Bè-Kpota, Lomé",
        sku_quantities=[("ESS-BIERE-FLAG-C12", 5)],
        order_number="ESS-TEST-RESTOCK-02",
    )

    outcome = await assign_order_automatically(db_session, order.id)
    assert outcome.order_status == OrderStatus.ASSIGNED.value
    assert outcome.assigned_driver_name == "Komi Agbeko"
    assert outcome.requires_restock is True
    assert 0.0 <= outcome.detour_km <= 6.0
    assert outcome.selection_reason == "CLOSEST_DRIVER_WAREHOUSE_RESTOCK"

    # When Komi accepts, order moves to RESTOCKING status automatically
    komi_user = await db_session.scalar(
        select(User).where(User.email == "komi.agbeko@essivivi.tg")
    )
    assert komi_user is not None
    komi_drv = await db_session.scalar(
        select(DriverProfile).where(DriverProfile.user_id == komi_user.id)
    )
    assert komi_drv is not None

    accepted_order = await handle_driver_accept_mission(
        db_session,
        order.id,
        komi_drv,
        komi_user,
    )
    assert accepted_order.status == OrderStatus.RESTOCKING


async def test_case_3_unreasonable_detour_falls_back_to_best_other_driver(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Manager tightens max_detour_km to 0.6 km via live API
    mgr_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    mgr_token = mgr_login.json()["access_token"]

    cfg_resp = await client.put(
        "/api/v1/assignment/config",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "weight_distance": 0.35,
            "weight_stock": 0.35,
            "weight_load": 0.15,
            "weight_rating": 0.15,
            "max_detour_km": 0.6,
            "reference_distance_km": 15.0,
            "offer_timeout_seconds": 45,
            "max_active_orders_per_driver": 3,
        },
    )
    assert cfg_resp.status_code == 200

    # Order at Bè-Plage (6.1342, 1.2485) for 6 Flag crates:
    # Closest driver Komi Agbeko only has 2 Flag crates, and going to Tokoin depot adds > 3.5 km detour (> 0.6 km)!
    # Algorithm must skip Komi and assign the best alternative full-stock driver (Koffi Mensah, 8 Flag crates)!
    order = await _create_test_order(
        db_session,
        client_email="bar.lagune@client.tg",
        lat=6.1342,
        lng=1.2485,
        address="Bè-Plage, Lomé",
        sku_quantities=[("ESS-BIERE-FLAG-C12", 6)],
        order_number="ESS-TEST-FALLBACK-03",
    )

    preview_resp = await client.get(
        f"/api/v1/assignment/preview/{order.id}",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert preview_resp.status_code == 200

    outcome = await assign_order_automatically(db_session, order.id)
    assert outcome.order_status == OrderStatus.ASSIGNED.value
    assert outcome.assigned_driver_name == "Koffi Mensah"
    assert outcome.requires_restock is False
    assert outcome.selection_reason == "BEST_ALTERNATIVE_MULTI_CRITERIA_SCORE"


async def test_case_4_refusal_timeout_queueing_alert_and_manual_override(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Keep only 2 drivers online (Koffi Mensah & Yawovi Tetteh) so we can exhaust all candidates cleanly
    all_drivers = list((await db_session.scalars(select(DriverProfile))).all())
    koffi_user = await db_session.scalar(
        select(User).where(User.email == "koffi.mensah@essivivi.tg")
    )
    yawovi_user = await db_session.scalar(
        select(User).where(User.email == "yawovi.tetteh@essivivi.tg")
    )
    kodjo_user = await db_session.scalar(
        select(User).where(User.email == "kodjo.amegan@essivivi.tg")
    )
    assert koffi_user and yawovi_user and kodjo_user

    koffi_drv = next(d for d in all_drivers if d.user_id == koffi_user.id)
    yawovi_drv = next(d for d in all_drivers if d.user_id == yawovi_user.id)
    kodjo_drv = next(d for d in all_drivers if d.user_id == kodjo_user.id)

    for d in all_drivers:
        if d.id not in (koffi_drv.id, yawovi_drv.id):
            d.status = DriverStatus.OFFLINE
    await db_session.commit()

    order = await _create_test_order(
        db_session,
        client_email="maquis.palmier@client.tg",
        lat=6.1560,
        lng=1.2180,
        address="Tokoin, Lomé",
        sku_quantities=[("ESS-EAU-VOLTIC-P6", 3)],
        order_number="ESS-TEST-REASSIGN-04",
    )

    # 1. Initial assignment -> Koffi Mensah
    first = await assign_order_automatically(db_session, order.id)
    assert first.assigned_driver_id == koffi_drv.id

    # 2. Koffi refuses -> automatic reassignment to Yawovi Tetteh!
    second = await handle_driver_reject_mission(
        db_session,
        order.id,
        koffi_drv,
        koffi_user,
        reason="Crevaison pneu avant",
    )
    assert second.assigned_driver_id == yawovi_drv.id
    assert second.order_status == OrderStatus.ASSIGNED.value

    # 3. Yawovi does not respond -> simulate timeout expiration -> no drivers left -> QUEUED + Alert!
    yawovi_offer = await db_session.scalar(
        select(OrderAssignment).where(OrderAssignment.id == second.assignment_id)
    )
    assert yawovi_offer is not None
    yawovi_offer.expires_at = utc_now() - timedelta(seconds=5)
    await db_session.commit()

    timeout_outcomes = await expire_stale_assignments(db_session)
    assert len(timeout_outcomes) == 1
    assert timeout_outcomes[0].order_status == OrderStatus.QUEUED.value

    queue_alert = await db_session.scalar(
        select(Alert).where(
            Alert.order_id == order.id,
            Alert.alert_type == AlertType.UNASSIGNED_ORDER,
            Alert.is_resolved.is_(False),
        )
    )
    assert queue_alert is not None

    # 4. Manager forces manual assignment to Kodjo Amegan -> order assigned & alert resolved!
    mgr_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    mgr_token = mgr_login.json()["access_token"]

    manual_resp = await client.post(
        f"/api/v1/assignment/orders/{order.id}/manual-assign",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "driver_id": str(kodjo_drv.id),
            "note": "Rappelé de pause pour urgence client favori",
        },
    )
    assert manual_resp.status_code == 200
    manual_data = manual_resp.json()
    assert manual_data["assigned_driver_id"] == str(kodjo_drv.id)
    assert manual_data["selection_reason"] == "MANUAL_MANAGER_OVERRIDE"

    await db_session.refresh(queue_alert)
    assert queue_alert.is_resolved is True
