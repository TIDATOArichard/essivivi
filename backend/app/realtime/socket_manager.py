"""Socket.IO AsyncServer with JWT handshake authentication, RBAC rooms, and live GPS handler."""

import logging
from typing import Any
from urllib.parse import parse_qs
import uuid

import redis
import socketio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.security import verify_socket_jwt
from app.db.base import utc_now
from app.db.session import AsyncSessionLocal
from app.models import (
    Alert,
    AlertSeverity,
    AlertType,
    DriverLocation,
    DriverProfile,
    Order,
    OrderStatus,
    User,
    UserRole,
    estimate_eta_minutes,
    haversine_km,
    make_point_wkt,
)
from app.realtime.publisher import realtime_publisher

logger = logging.getLogger(__name__)


def _build_client_manager() -> socketio.AsyncRedisManager | None:
    """Attach AsyncRedisManager when Redis is reachable in non-test environments."""
    if settings.app_env == "test":
        return None
    try:
        probe = redis.Redis.from_url(settings.redis_url, socket_connect_timeout=0.5)
        probe.ping()
        probe.close()
        logger.info("Socket.IO attached to AsyncRedisManager (%s)", settings.redis_url)
        return socketio.AsyncRedisManager(settings.redis_url, channel="essivivi:socketio")
    except Exception as exc:
        logger.warning(
            "Redis unavailable at startup (%s); Socket.IO falling back to in-process manager.",
            exc,
        )
        return None


sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins="*",
    client_manager=_build_client_manager(),
    logger=False,
    engineio_logger=False,
)
realtime_publisher.bind_server(sio)

# Overridable session factory so integration tests can inject their in-memory DB
_socket_session_factory: async_sessionmaker[AsyncSession] = AsyncSessionLocal
connected_clients: dict[str, dict[str, Any]] = {}


def set_socket_session_factory(factory: async_sessionmaker[AsyncSession]) -> None:
    """Allow test fixtures to bind the Socket.IO server to an isolated test DB session."""
    global _socket_session_factory
    _socket_session_factory = factory


def _extract_handshake_token(environ: dict[str, Any], auth: Any) -> str | None:
    if isinstance(auth, dict) and auth.get("token"):
        return str(auth["token"])
    query_string = environ.get("QUERY_STRING", "")
    if query_string:
        parsed = parse_qs(query_string)
        if "token" in parsed and parsed["token"]:
            return parsed["token"][0]
    auth_header = environ.get("HTTP_AUTHORIZATION")
    if auth_header:
        return str(auth_header)
    return None


async def authenticate_socket_connection(
    sid: str,
    environ: dict[str, Any],
    auth: Any,
) -> dict[str, Any]:
    """Verify JWT token, check user active state, and return session metadata."""
    token = _extract_handshake_token(environ, auth)
    claims = verify_socket_jwt(token or "")
    if claims is None:
        raise ConnectionRefusedError("Authentification WebSocket refusée : jeton JWT invalide.")

    try:
        user_uuid = uuid.UUID(str(claims["sub"]))
    except ValueError as exc:
        raise ConnectionRefusedError("Identifiant utilisateur JWT invalide.") from exc

    async with _socket_session_factory() as session:
        user = await session.scalar(select(User).where(User.id == user_uuid))
        if user is None or not user.is_active:
            raise ConnectionRefusedError("Compte utilisateur introuvable ou suspendu.")

        driver_profile_id: str | None = None
        if user.role == UserRole.DRIVER:
            drv = await session.scalar(
                select(DriverProfile).where(DriverProfile.user_id == user.id)
            )
            if drv is not None:
                driver_profile_id = str(drv.id)

        session_info = {
            "sid": sid,
            "user_id": str(user.id),
            "full_name": user.full_name,
            "email": user.email,
            "role": user.role.value,
            "driver_profile_id": driver_profile_id,
        }
        return session_info


async def authorize_order_room_join(
    session_info: dict[str, Any],
    order_id_raw: str,
) -> tuple[bool, str]:
    """Verify RBAC ownership before allowing a socket client to subscribe to `order:{id}`."""
    try:
        order_uuid = uuid.UUID(str(order_id_raw))
    except ValueError:
        return False, "Identifiant de commande invalide."

    role = session_info.get("role")
    if role == UserRole.MANAGER.value:
        return True, "ok"

    async with _socket_session_factory() as db:
        order = await db.scalar(select(Order).where(Order.id == order_uuid))
        if order is None:
            return False, "Commande introuvable."

        if role == UserRole.CLIENT.value and str(order.client_id) == session_info.get("user_id"):
            return True, "ok"

        if (
            role == UserRole.DRIVER.value
            and order.assigned_driver_id is not None
            and str(order.assigned_driver_id) == session_info.get("driver_profile_id")
        ):
            return True, "ok"

    return False, "Accès non autorisé au canal temps réel de cette commande."


async def process_live_driver_gps(
    session_info: dict[str, Any],
    data: dict[str, Any],
) -> dict[str, Any]:
    """Persist live driver GPS point, compute active order ETA, detect route deviation, and broadcast."""
    if session_info.get("role") != UserRole.DRIVER.value:
        raise PermissionError("Seul un livreur peut émettre une position GPS en direct.")

    driver_profile_id = session_info.get("driver_profile_id")
    if not driver_profile_id:
        raise ValueError("Profil livreur introuvable.")

    lat = float(data["lat"])
    lng = float(data["lng"])
    speed_kmh = float(data.get("speed_kmh", 0.0))
    heading_deg = float(data.get("heading_deg", 0.0))
    if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
        raise ValueError("Coordonnées GPS hors limites.")

    drv_uuid = uuid.UUID(driver_profile_id)
    now = utc_now()

    async with _socket_session_factory() as db:
        drv = await db.scalar(select(DriverProfile).where(DriverProfile.id == drv_uuid))
        if drv is None:
            raise ValueError("Profil livreur introuvable en base.")

        prev_lat, prev_lng = drv.current_lat, drv.current_lng
        drv.current_lat = lat
        drv.current_lng = lng
        drv.current_location = make_point_wkt(lat, lng)
        drv.speed_kmh = speed_kmh
        drv.heading_deg = heading_deg
        drv.last_location_at = now

        # Check active order in progress for live ETA and route anomaly surveillance
        active_order = await db.scalar(
            select(Order)
            .where(
                Order.assigned_driver_id == drv.id,
                Order.status.in_(
                    [
                        OrderStatus.ACCEPTED,
                        OrderStatus.RESTOCKING,
                        OrderStatus.EN_ROUTE,
                        OrderStatus.ARRIVED,
                    ]
                ),
            )
            .order_by(Order.created_at.desc())
        )

        order_id_str: str | None = None
        client_id_str: str | None = None
        eta_min: int | None = None
        rem_dist_km: float | None = None
        created_alert: Alert | None = None

        if active_order is not None:
            order_id_str = str(active_order.id)
            client_id_str = str(active_order.client_id)
            prev_dist = haversine_km(
                prev_lat,
                prev_lng,
                active_order.delivery_lat,
                active_order.delivery_lng,
            )
            rem_dist_km = haversine_km(
                lat,
                lng,
                active_order.delivery_lat,
                active_order.delivery_lng,
            )
            effective_speed = speed_kmh if speed_kmh >= 10.0 else 24.0
            eta_min = estimate_eta_minutes(rem_dist_km, avg_urban_speed_kmh=effective_speed)
            active_order.distance_km = rem_dist_km
            active_order.estimated_eta_minutes = eta_min

            # Detect abnormal route deviation (moving > 1.8 km further away while EN_ROUTE)
            if (
                active_order.status == OrderStatus.EN_ROUTE
                and (rem_dist_km - prev_dist) > 1.8
            ):
                existing_alert = await db.scalar(
                    select(Alert).where(
                        Alert.order_id == active_order.id,
                        Alert.alert_type == AlertType.ROUTE_DEVIATION,
                        Alert.is_resolved.is_(False),
                    )
                )
                if existing_alert is None:
                    created_alert = Alert(
                        alert_type=AlertType.ROUTE_DEVIATION,
                        severity=AlertSeverity.WARNING,
                        title=f"Trajet anormal — {session_info['full_name']}",
                        message=(
                            f"Le livreur {session_info['full_name']} s'est éloigné de "
                            f"{round(rem_dist_km - prev_dist, 2)} km de la commande "
                            f"{active_order.order_number}."
                        ),
                        order_id=active_order.id,
                        driver_id=drv.id,
                        is_resolved=False,
                    )
                    db.add(created_alert)

        db.add(
            DriverLocation(
                driver_id=drv.id,
                order_id=active_order.id if active_order else None,
                lat=lat,
                lng=lng,
                location=make_point_wkt(lat, lng),
                speed_kmh=speed_kmh,
                heading_deg=heading_deg,
                is_offline_synced=False,
                recorded_at=now,
            )
        )
        await db.commit()
        if created_alert is not None:
            await db.refresh(created_alert)

    await realtime_publisher.emit_driver_location(
        driver_id=driver_profile_id,
        driver_name=session_info["full_name"],
        lat=lat,
        lng=lng,
        speed_kmh=speed_kmh,
        heading_deg=heading_deg,
        status=drv.status.value,
        order_id=order_id_str,
        client_id=client_id_str,
        eta_minutes=eta_min,
        distance_km=rem_dist_km,
    )

    if created_alert is not None:
        await realtime_publisher.emit_alert(
            alert_data={
                "id": str(created_alert.id),
                "alert_type": created_alert.alert_type.value,
                "severity": created_alert.severity.value,
                "title": created_alert.title,
                "message": created_alert.message,
                "order_id": order_id_str,
                "driver_id": driver_profile_id,
                "is_resolved": False,
            }
        )

    return {
        "ok": True,
        "driver_id": driver_profile_id,
        "order_id": order_id_str,
        "eta_minutes": eta_min,
        "distance_km": rem_dist_km,
    }


@sio.event
async def connect(sid: str, environ: dict[str, Any], auth: Any = None) -> bool:
    """Authenticate Socket.IO client and subscribe to role and user rooms."""
    session_info = await authenticate_socket_connection(sid, environ, auth)
    await sio.save_session(sid, session_info)
    connected_clients[sid] = session_info

    role = session_info["role"]
    user_id = session_info["user_id"]
    await sio.enter_room(sid, f"role:{role}")
    await sio.enter_room(sid, f"user:{user_id}")

    if role == UserRole.CLIENT.value:
        await sio.enter_room(sid, f"client:{user_id}")
    elif role == UserRole.DRIVER.value and session_info.get("driver_profile_id"):
        await sio.enter_room(sid, f"driver:{session_info['driver_profile_id']}")

    await sio.emit(
        "connection:ready",
        {
            "sid": sid,
            "user_id": user_id,
            "role": role,
            "driver_profile_id": session_info.get("driver_profile_id"),
        },
        to=sid,
    )
    return True


@sio.event
async def disconnect(sid: str) -> None:
    """Clean up local connection registry on disconnect."""
    connected_clients.pop(sid, None)


@sio.on("order:join")
async def on_order_join(sid: str, data: dict[str, Any]) -> dict[str, Any]:
    """Allow authorized Client, assigned Driver, or Manager to join `order:{id}` room."""
    session_info = await sio.get_session(sid)
    order_id = str((data or {}).get("order_id", ""))
    allowed, reason = await authorize_order_room_join(session_info, order_id)
    if not allowed:
        return {"ok": False, "error": reason}
    await sio.enter_room(sid, f"order:{order_id}")
    return {"ok": True, "room": f"order:{order_id}"}


@sio.on("order:leave")
async def on_order_leave(sid: str, data: dict[str, Any]) -> dict[str, Any]:
    """Leave an `order:{id}` tracking room."""
    order_id = str((data or {}).get("order_id", ""))
    if order_id:
        await sio.leave_room(sid, f"order:{order_id}")
    return {"ok": True}


@sio.on("driver:ping_location")
async def on_driver_ping_location(sid: str, data: dict[str, Any]) -> dict[str, Any]:
    """Receive live GPS ping from Driver PWA over WebSocket."""
    session_info = await sio.get_session(sid)
    try:
        return await process_live_driver_gps(session_info, data or {})
    except (PermissionError, ValueError, KeyError) as exc:
        return {"ok": False, "error": str(exc)}
