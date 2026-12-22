"""End-to-end tests covering the §8 full multi-space interaction workflow:
Client order + T-Money -> Auto-assignment -> Driver accept/GPS/offline-sync/delivery proof ->
Stock deduction -> Client rating -> Restock request -> Manager analytics & surveillance.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.seed import DEMO_PASSWORD, seed_demo_data


async def test_full_three_spaces_interaction_flow(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Authenticate Client, Driver (Koffi Mensah), and Manager
    cli_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "maquis.palmier@client.tg", "password": DEMO_PASSWORD},
    )
    cli_token = cli_login.json()["access_token"]
    cli_headers = {"Authorization": f"Bearer {cli_token}"}

    drv_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "koffi.mensah@essivivi.tg", "password": DEMO_PASSWORD},
    )
    drv_token = drv_login.json()["access_token"]
    drv_headers = {"Authorization": f"Bearer {drv_token}"}

    mgr_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    mgr_token = mgr_login.json()["access_token"]
    mgr_headers = {"Authorization": f"Bearer {mgr_token}"}

    # 1. Client inspects catalog, zones, and personalized recommendations
    prods_resp = await client.get("/api/v1/products")
    assert prods_resp.status_code == 200
    products = prods_resp.json()
    assert len(products) == 14
    flag_prod = next(p for p in products if p["sku"] == "ESS-BIERE-FLAG-C12")

    recs_resp = await client.get("/api/v1/clients/me/recommendations", headers=cli_headers)
    assert recs_resp.status_code == 200
    assert len(recs_resp.json()) >= 4

    # Check Koffi's initial embedded stock of Flag Spéciale (8 crates)
    drv_before = (await client.get("/api/v1/drivers/me", headers=drv_headers)).json()
    initial_flag_qty = next(
        s["quantity"] for s in drv_before["stocks"] if s["product_id"] == flag_prod["id"]
    )
    initial_earnings = drv_before["total_earnings_fcfa"]
    assert initial_flag_qty == 8

    # 2. Client places order in Tokoin with T-Money payment
    order_resp = await client.post(
        "/api/v1/orders",
        headers=cli_headers,
        json={
            "items": [{"product_id": flag_prod["id"], "quantity": 3}],
            "delivery_address": "Rue de l'OCAM, Tokoin Habitat, Lomé",
            "delivery_lat": 6.1562,
            "delivery_lng": 1.2188,
            "payment_method": "TMONEY",
            "payment_phone": "+22891220001",
            "delivery_notes": "Appeler à l'arrivée devant le portail vert",
        },
    )
    assert order_resp.status_code == 201, order_resp.text
    created_order = order_resp.json()
    order_id = created_order["id"]
    client_conf_code = created_order["confirmation_code"]
    assert len(client_conf_code) == 4
    assert created_order["status"] == "ASSIGNED"
    assert created_order["driver"]["full_name"] == "Koffi Mensah"

    # 3. Client confirms interactive T-Money USSD payment simulation
    payment_id = created_order["latest_payment"]["id"]
    pay_confirm = await client.post(
        f"/api/v1/payments/{payment_id}/confirm-simulation",
        headers=cli_headers,
        json={"approved": True},
    )
    assert pay_confirm.status_code == 200
    assert pay_confirm.json()["status"] == "SUCCESS"

    # 4. Driver views assigned order (confirmation code is masked "••••" for Driver!)
    drv_order_view = await client.get(f"/api/v1/orders/{order_id}", headers=drv_headers)
    assert drv_order_view.status_code == 200
    assert drv_order_view.json()["confirmation_code"] == "••••"

    # Driver accepts mission -> advances EN_ROUTE -> syncs offline GPS -> advances ARRIVED
    acc_resp = await client.post(f"/api/v1/orders/{order_id}/accept", headers=drv_headers)
    assert acc_resp.status_code == 200
    assert acc_resp.json()["status"] == "ACCEPTED"

    en_route_resp = await client.patch(
        f"/api/v1/orders/{order_id}/status",
        headers=drv_headers,
        json={"status": "EN_ROUTE"},
    )
    assert en_route_resp.status_code == 200

    offline_resp = await client.post(
        "/api/v1/drivers/me/offline-sync",
        headers=drv_headers,
        json={
            "locations": [
                {"lat": 6.1570, "lng": 1.2196, "speed_kmh": 24.0, "heading_deg": 200.0},
                {"lat": 6.1563, "lng": 1.2189, "speed_kmh": 12.0, "heading_deg": 195.0},
            ],
            "actions": [{"order_id": order_id, "action": "ARRIVED"}],
        },
    )
    assert offline_resp.status_code == 200
    assert offline_resp.json()["synced_locations"] == 2
    assert offline_resp.json()["synced_actions"] == 1

    # Wrong confirmation code is rejected
    bad_proof = await client.post(
        f"/api/v1/orders/{order_id}/confirm-delivery",
        headers=drv_headers,
        json={"confirmation_code": "0000"},
    )
    assert bad_proof.status_code == 400

    # Valid 4-digit confirmation code completes delivery & deducts embedded stock!
    good_proof = await client.post(
        f"/api/v1/orders/{order_id}/confirm-delivery",
        headers=drv_headers,
        json={"confirmation_code": client_conf_code},
    )
    assert good_proof.status_code == 200
    assert good_proof.json()["status"] == "DELIVERED"
    assert good_proof.json()["payment_status"] == "PAID"

    # 5. Verify embedded vehicle stock deducted (8 - 3 = 5) & driver earnings credited
    drv_after = (await client.get("/api/v1/drivers/me", headers=drv_headers)).json()
    after_flag_qty = next(
        s["quantity"] for s in drv_after["stocks"] if s["product_id"] == flag_prod["id"]
    )
    assert after_flag_qty == 5
    assert drv_after["total_earnings_fcfa"] > initial_earnings

    # 6. Client rates the delivery 5 stars
    rev_resp = await client.post(
        f"/api/v1/orders/{order_id}/review",
        headers=cli_headers,
        json={"rating": 5, "comment": "Casiers bien glacés, livraison éclair !"},
    )
    assert rev_resp.status_code == 201

    # 7. Driver requests return to depot for restocking, Manager completes it
    restock_req = await client.post(
        "/api/v1/stocks/restock-requests",
        headers=drv_headers,
        json={
            "items": [{"product_id": flag_prod["id"], "quantity": 4}],
            "notes": "Retour rapide Dépôt Tokoin après livraison Maquis Le Palmier",
        },
    )
    assert restock_req.status_code == 201
    restock_id = restock_req.json()["id"]

    resolve_restock = await client.patch(
        f"/api/v1/stocks/restock-requests/{restock_id}",
        headers=mgr_headers,
        json={"status": "COMPLETED", "notes": "Chargé sur quai N°1"},
    )
    assert resolve_restock.status_code == 200

    drv_reloaded = (await client.get("/api/v1/drivers/me", headers=drv_headers)).json()
    reloaded_flag_qty = next(
        s["quantity"] for s in drv_reloaded["stocks"] if s["product_id"] == flag_prod["id"]
    )
    assert reloaded_flag_qty == 9  # 5 + 4 replenished!

    # 8. Manager verifies Dashboard KPIs, Client Analytics (Top/Regular/Frequent/Favorite), & Live 3D Surveillance
    dash = await client.get("/api/v1/analytics/dashboard", headers=mgr_headers)
    assert dash.status_code == 200
    assert dash.json()["delivered_total_count"] >= 13

    cli_analytics = await client.get("/api/v1/analytics/clients", headers=mgr_headers)
    assert cli_analytics.status_code == 200
    report = cli_analytics.json()
    assert report["favorite_client"]["business_name"] == "Maquis Le Palmier d'Or"
    assert len(report["most_regular_clients"]) >= 4
    assert len(report["most_frequent_clients"]) >= 4
    assert len(report["clients_who_ordered"]) >= 4

    surv = await client.get("/api/v1/surveillance/live", headers=mgr_headers)
    assert surv.status_code == 200
    assert len(surv.json()["zones"]) >= 12
    assert len(surv.json()["drivers"]) == 5
