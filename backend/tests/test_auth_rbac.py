"""End-to-end integration tests for Authentication, JWT rotation, RBAC, and brute-force protection."""

from datetime import timedelta

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, verify_socket_jwt
from app.db.seed import DEMO_PASSWORD, seed_demo_data
from app.models import AuditLog, DriverStatus, UserRole


async def test_health_and_security_headers(client: AsyncClient) -> None:
    resp = await client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
    assert resp.headers["X-Content-Type-Options"] == "nosniff"
    assert resp.headers["X-Frame-Options"] == "DENY"


async def test_register_client_driver_and_duplicate_detection(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # 1. Register a new Client in Lomé (Tokoin)
    client_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kossiwa Amouzou",
            "email": "kossiwa@lome.tg",
            "phone": "92334455",
            "password": "Password2026",
            "role": "CLIENT",
            "business_name": "Maquis Fraîcheur Kossiwa",
            "client_type": "MAQUIS",
            "default_address": "Tokoin Wuiti, Lomé",
            "lat": 6.1620,
            "lng": 1.2240,
        },
    )
    assert client_resp.status_code == 201, client_resp.text
    c_body = client_resp.json()
    assert c_body["user"]["role"] == "CLIENT"
    assert c_body["user"]["phone"] == "+22892334455"
    assert c_body["user"]["client_profile"]["business_name"] == "Maquis Fraîcheur Kossiwa"
    assert c_body["user"]["client_profile"]["zone_id"] is not None

    # 2. Register a new Driver -> verifies DriverProfile & DriverStock initialization
    drv_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Atsou Koffi",
            "email": "atsou.driver@essivivi.tg",
            "phone": "+22893445566",
            "password": "Password2026",
            "role": "DRIVER",
            "vehicle_type": "TRICYCLE",
            "vehicle_plate": "tg-9911-ev",
            "lat": 6.1400,
            "lng": 1.2450,
        },
    )
    assert drv_resp.status_code == 201, drv_resp.text
    d_body = drv_resp.json()
    assert d_body["user"]["role"] == "DRIVER"
    assert d_body["user"]["driver_profile"]["vehicle_plate"] == "TG-9911-EV"
    assert d_body["user"]["driver_profile"]["status"] == "AVAILABLE"

    # 3. Duplicate email or phone -> 409 Conflict
    dup_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Doublon Test",
            "email": "kossiwa@lome.tg",
            "phone": "+22899887766",
            "password": "Password2026",
            "role": "CLIENT",
        },
    )
    assert dup_resp.status_code == 409

    # 4. Weak password -> 422 Unprocessable Entity
    weak_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "MotDePasseFaible",
            "email": "faible@lome.tg",
            "phone": "+22897778899",
            "password": "onlyletters",
            "role": "CLIENT",
        },
    )
    assert weak_resp.status_code == 422


async def test_login_by_email_and_phone_and_jwt_refresh(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Login by email
    email_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    assert email_login.status_code == 200
    tokens = email_login.json()
    access_token = tokens["access_token"]
    refresh_token = tokens["refresh_token"]

    # Socket JWT helper validates access token and rejects refresh token
    ws_claims = verify_socket_jwt(f"Bearer {access_token}")
    assert ws_claims is not None
    assert ws_claims["role"] == "MANAGER"
    assert verify_socket_jwt(refresh_token) is None

    # Login by local Togo 8-digit phone number (normalized to +228...)
    phone_login = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "90110001", "password": DEMO_PASSWORD},
    )
    assert phone_login.status_code == 200
    assert phone_login.json()["user"]["email"] == "koffi.mensah@essivivi.tg"

    # GET /me with valid access token
    me_resp = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["role"] == "MANAGER"

    # Refresh token cannot be used as Bearer access token
    misuse_resp = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {refresh_token}"},
    )
    assert misuse_resp.status_code == 401

    # Expired access token is rejected with 401
    expired_token = create_access_token(
        user_id=me_resp.json()["id"],
        role=UserRole.MANAGER,
        email="admin@essivivi.tg",
        expires_delta=timedelta(seconds=-10),
    )
    expired_resp = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert expired_resp.status_code == 401

    # Rotate via POST /refresh
    rotated = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    assert rotated.status_code == 200
    assert rotated.json()["access_token"] != access_token


async def test_rbac_role_guards_and_immediate_account_suspension(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # Authenticate Manager and Driver
    mgr_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    mgr_token = mgr_login.json()["access_token"]
    mgr_id = mgr_login.json()["user"]["id"]

    drv_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "koffi.mensah@essivivi.tg", "password": DEMO_PASSWORD},
    )
    drv_token = drv_login.json()["access_token"]
    drv_user_id = drv_login.json()["user"]["id"]

    # Driver cannot access Manager endpoint -> 403 Forbidden
    forbidden = await client.get(
        "/api/v1/auth/users",
        headers={"Authorization": f"Bearer {drv_token}"},
    )
    assert forbidden.status_code == 403

    # Manager accesses user directory -> 200 OK
    users_resp = await client.get(
        "/api/v1/auth/users?role=DRIVER",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert users_resp.status_code == 200
    assert len(users_resp.json()) == 5

    # Manager cannot suspend their own account -> 400
    self_suspend = await client.patch(
        f"/api/v1/auth/users/{mgr_id}/status",
        json={"is_active": False},
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert self_suspend.status_code == 400

    # Manager suspends Driver -> Driver loses access immediately & becomes OFFLINE
    suspend_resp = await client.patch(
        f"/api/v1/auth/users/{drv_user_id}/status",
        json={"is_active": False},
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert suspend_resp.status_code == 200
    assert suspend_resp.json()["is_active"] is False
    assert suspend_resp.json()["driver_profile"]["status"] == DriverStatus.OFFLINE.value

    revoked_me = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {drv_token}"},
    )
    assert revoked_me.status_code == 403


async def test_brute_force_rate_limiter_and_audit_trail(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_demo_data(db_session)

    # 5 failed login attempts return 401; 6th attempt triggers 429 Too Many Requests
    for _ in range(5):
        bad = await client.post(
            "/api/v1/auth/login",
            json={"email": "admin@essivivi.tg", "password": "WrongPassword123"},
        )
        assert bad.status_code == 401

    locked = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@essivivi.tg", "password": DEMO_PASSWORD},
    )
    assert locked.status_code == 429

    failed_logs = await db_session.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(AuditLog.action == "USER_LOGIN_FAILED")
    )
    assert failed_logs == 5

    demo_resp = await client.get("/api/v1/auth/demo-accounts")
    assert demo_resp.status_code == 200
    assert len(demo_resp.json()) == 5
