"""Diagnostic & health endpoints for the Socket.IO / Redis Pub-Sub real-time bus."""

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.security import CurrentUserDep, ManagerUserDep
from app.realtime.publisher import realtime_publisher
from app.realtime.socket_manager import connected_clients

router = APIRouter(prefix="/realtime", tags=["realtime"])


class RealtimeStatusOut(BaseModel):
    active_connections: int
    connected_roles: dict[str, int]
    recent_events_buffered: int


@router.get("/status")
async def get_realtime_status(_user: CurrentUserDep) -> RealtimeStatusOut:
    """Return active WebSocket connection count and real-time event buffer health."""
    role_counts: dict[str, int] = {"MANAGER": 0, "DRIVER": 0, "CLIENT": 0}
    for meta in connected_clients.values():
        role = str(meta.get("role", ""))
        if role in role_counts:
            role_counts[role] += 1

    return RealtimeStatusOut(
        active_connections=len(connected_clients),
        connected_roles=role_counts,
        recent_events_buffered=len(realtime_publisher.recent_events),
    )


@router.get("/recent-events")
async def list_recent_realtime_events(_manager: ManagerUserDep) -> list[dict[str, Any]]:
    """Manager-only diagnostic stream of recent real-time broadcast envelopes."""
    return list(realtime_publisher.recent_events)[-50:]
