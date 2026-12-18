"""Audit logging helper for recording immutable security & operational events."""

from typing import Any
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


def add_audit_log(
    session: AsyncSession,
    *,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    actor_role: str | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> AuditLog:
    """Attach an immutable AuditLog entry to the current database session."""
    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        details=details or {},
        ip_address=ip_address,
    )
    session.add(entry)
    return entry
