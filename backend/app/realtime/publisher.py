"""Typed real-time event broadcaster synchronizing Manager, Driver, and Client spaces."""

from collections import deque
from datetime import datetime, timezone
import json
import logging
from typing import Any

import redis.asyncio as aioredis
import socketio

from app.core.config import settings

logger = logging.getLogger(__name__)


class RealtimePublisher:
    """Broadcast domain events over Socket.IO rooms and Redis Pub/Sub channel."""

    def __init__(self) -> None:
        self._sio: socketio.AsyncServer | None = None
        self._redis: aioredis.Redis | None = None
        self.recent_events: deque[dict[str, Any]] = deque(maxlen=150)

    def bind_server(self, sio_server: socketio.AsyncServer) -> None:
        self._sio = sio_server

    async def _get_redis(self) -> aioredis.Redis | None:
        if settings.app_env == "test":
            return None
        if self._redis is None:
            try:
                client = aioredis.from_url(
                    settings.redis_url,
                    encoding="utf-8",
                    decode_responses=True,
                    socket_connect_timeout=0.4,
                )
                await client.ping()
                self._redis = client
            except Exception:
                self._redis = None
        return self._redis

    async def cache_driver_position(self, driver_id: str, payload: dict[str, Any]) -> None:
        """Cache latest driver GPS telemetry in Redis with 120s TTL."""
        client = await self._get_redis()
        if client is not None:
            try:
                await client.setex(
                    f"essivivi:driver_pos:{driver_id}",
                    120,
                    json.dumps(payload, default=str),
                )
            except Exception:
                self._redis = None

    async def emit_to_rooms(
        self,
        event: str,
        payload: dict[str, Any],
        rooms: list[str],
    ) -> None:
        """Emit an event to deduplicated Socket.IO rooms and publish on Redis Pub/Sub."""
        unique_rooms = list(dict.fromkeys(r for r in rooms if r))
        enriched = {
            **payload,
            "emitted_at": datetime.now(timezone.utc).isoformat(),
        }

        envelope = {
            "event": event,
            "rooms": unique_rooms,
            "payload": enriched,
        }
        self.recent_events.append(envelope)

        if self._sio is not None:
            for room in unique_rooms:
                try:
                    await self._sio.emit(event, enriched, room=room)
                except Exception as exc:
                    logger.warning("Socket.IO emit error on %s -> %s: %s", event, room, exc)

        client = await self._get_redis()
        if client is not None:
            try:
                await client.publish("essivivi:events", json.dumps(envelope, default=str))
            except Exception:
                self._redis = None

    async def emit_driver_location(
        self,
        *,
        driver_id: str,
        driver_name: str,
        lat: float,
        lng: float,
        speed_kmh: float,
        heading_deg: float,
        status: str,
        order_id: str | None = None,
        client_id: str | None = None,
        eta_minutes: int | None = None,
        distance_km: float | None = None,
    ) -> None:
        payload: dict[str, Any] = {
            "driver_id": driver_id,
            "driver_name": driver_name,
            "lat": lat,
            "lng": lng,
            "speed_kmh": speed_kmh,
            "heading_deg": heading_deg,
            "status": status,
            "order_id": order_id,
            "eta_minutes": eta_minutes,
            "distance_km": distance_km,
        }
        await self.cache_driver_position(driver_id, payload)
        rooms = ["role:MANAGER", f"driver:{driver_id}"]
        if order_id:
            rooms.append(f"order:{order_id}")
        if client_id:
            rooms.append(f"client:{client_id}")
        await self.emit_to_rooms("driver:location", payload, rooms)

    async def emit_driver_status_changed(
        self,
        *,
        driver_id: str,
        user_id: str,
        driver_name: str,
        status: str,
        active_orders_count: int,
        lat: float,
        lng: float,
    ) -> None:
        await self.emit_to_rooms(
            "driver:status_changed",
            {
                "driver_id": driver_id,
                "user_id": user_id,
                "driver_name": driver_name,
                "status": status,
                "active_orders_count": active_orders_count,
                "lat": lat,
                "lng": lng,
            },
            ["role:MANAGER", f"driver:{driver_id}", f"user:{user_id}"],
        )

    async def emit_order_created(
        self,
        *,
        order_data: dict[str, Any],
        client_id: str,
    ) -> None:
        await self.emit_to_rooms(
            "order:created",
            {"order": order_data},
            ["role:MANAGER", f"client:{client_id}"],
        )

    async def emit_mission_offered(
        self,
        *,
        driver_id: str,
        order_data: dict[str, Any],
        assignment_data: dict[str, Any],
    ) -> None:
        await self.emit_to_rooms(
            "order:mission_offered",
            {"order": order_data, "assignment": assignment_data},
            [f"driver:{driver_id}", "role:MANAGER"],
        )

    async def emit_mission_expired(
        self,
        *,
        driver_id: str,
        order_id: str,
        assignment_id: str,
        reason: str,
    ) -> None:
        await self.emit_to_rooms(
            "order:mission_expired",
            {
                "order_id": order_id,
                "assignment_id": assignment_id,
                "driver_id": driver_id,
                "reason": reason,
            },
            [f"driver:{driver_id}", "role:MANAGER"],
        )

    async def emit_order_assigned(
        self,
        *,
        order_data: dict[str, Any],
        client_id: str,
        driver_id: str,
    ) -> None:
        order_id = str(order_data.get("id", ""))
        await self.emit_to_rooms(
            "order:assigned",
            {"order": order_data},
            ["role:MANAGER", f"client:{client_id}", f"driver:{driver_id}", f"order:{order_id}"],
        )

    async def emit_order_status_changed(
        self,
        *,
        order_data: dict[str, Any],
        client_id: str,
        driver_id: str | None = None,
    ) -> None:
        order_id = str(order_data.get("id", ""))
        rooms = ["role:MANAGER", f"client:{client_id}", f"order:{order_id}"]
        if driver_id:
            rooms.append(f"driver:{driver_id}")
        await self.emit_to_rooms(
            "order:status_changed",
            {"order": order_data},
            rooms,
        )

    async def emit_stock_updated(
        self,
        *,
        scope: str,
        owner_id: str,
        product_id: str,
        product_name: str,
        quantity: int,
        driver_id: str | None = None,
    ) -> None:
        rooms = ["role:MANAGER", "role:CLIENT"]
        if driver_id:
            rooms.append(f"driver:{driver_id}")
        await self.emit_to_rooms(
            "stock:updated",
            {
                "scope": scope,
                "owner_id": owner_id,
                "product_id": product_id,
                "product_name": product_name,
                "quantity": quantity,
            },
            rooms,
        )

    async def emit_restock_updated(
        self,
        *,
        driver_id: str,
        restock_data: dict[str, Any],
    ) -> None:
        await self.emit_to_rooms(
            "restock:updated",
            {"restock_request": restock_data},
            ["role:MANAGER", f"driver:{driver_id}"],
        )

    async def emit_payment_updated(
        self,
        *,
        order_id: str,
        client_id: str,
        driver_id: str | None,
        payment_data: dict[str, Any],
    ) -> None:
        rooms = ["role:MANAGER", f"client:{client_id}", f"order:{order_id}"]
        if driver_id:
            rooms.append(f"driver:{driver_id}")
        await self.emit_to_rooms("payment:updated", {"payment": payment_data}, rooms)

    async def emit_alert(
        self,
        *,
        alert_data: dict[str, Any],
        resolved: bool = False,
    ) -> None:
        event_name = "alert:resolved" if resolved else "alert:created"
        await self.emit_to_rooms(event_name, {"alert": alert_data}, ["role:MANAGER"])

    async def emit_analytics_refresh(self, summary: dict[str, Any]) -> None:
        await self.emit_to_rooms("analytics:updated", summary, ["role:MANAGER"])


realtime_publisher = RealtimePublisher()
