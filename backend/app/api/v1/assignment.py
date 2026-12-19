"""REST endpoints for configuring, previewing, and executing the Order Assignment Algorithm."""

from typing import Annotated
import uuid

from fastapi import APIRouter, HTTPException, Path, status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.security import CurrentUserDep, ManagerUserDep
from app.db.session import DbSessionDep
from app.models import Order
from app.schemas.assignment import (
    AssignmentConfigDocumentedOut,
    AssignmentConfigSchema,
    AssignmentOutcomeOut,
    CandidateScoreOut,
    ManualAssignRequest,
)
from app.services.assignment import (
    ASSIGNMENT_FORMULA_DOC,
    assign_order_automatically,
    evaluate_candidates_for_order,
    expire_stale_assignments,
    force_manual_assignment,
    get_assignment_config,
    update_assignment_config,
)

router = APIRouter(prefix="/assignment", tags=["assignment"])


@router.get("/config")
async def read_assignment_config(
    _user: CurrentUserDep,
    session: DbSessionDep,
) -> AssignmentConfigDocumentedOut:
    """Return active assignment scoring weights, detour limit, timeout, and formula doc."""
    cfg = await get_assignment_config(session)
    return AssignmentConfigDocumentedOut(
        config=cfg,
        formula_markdown=ASSIGNMENT_FORMULA_DOC,
    )


@router.put("/config")
async def save_assignment_config(
    payload: AssignmentConfigSchema,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> AssignmentConfigDocumentedOut:
    """Manager-only endpoint to reconfigure assignment weights and thresholds in real time."""
    updated = await update_assignment_config(session, payload, actor=manager)
    return AssignmentConfigDocumentedOut(
        config=updated,
        formula_markdown=ASSIGNMENT_FORMULA_DOC,
    )


@router.get("/preview/{order_id}")
async def preview_order_candidates(
    order_id: Annotated[uuid.UUID, Path(description="Identifiant de la commande")],
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> list[CandidateScoreOut]:
    """Simulate and inspect multi-criteria driver scores & restock detours for an order."""
    order = await session.scalar(
        select(Order)
        .options(selectinload(Order.items), selectinload(Order.assignments))
        .where(Order.id == order_id)
    )
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Commande introuvable.",
        )
    return await evaluate_candidates_for_order(session, order)


@router.post("/orders/{order_id}/auto-assign")
async def trigger_auto_assignment(
    order_id: Annotated[uuid.UUID, Path(description="Identifiant de la commande")],
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> AssignmentOutcomeOut:
    """Run or re-run the automatic spatial assignment algorithm on an order."""
    try:
        return await assign_order_automatically(session, order_id)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.post("/orders/{order_id}/manual-assign")
async def trigger_manual_assignment(
    order_id: Annotated[uuid.UUID, Path(description="Identifiant de la commande")],
    payload: ManualAssignRequest,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> AssignmentOutcomeOut:
    """Force manual assignment of an order to a specific driver chosen by the manager."""
    try:
        return await force_manual_assignment(
            session,
            order_id=order_id,
            target_driver_id=payload.driver_id,
            manager_user=manager,
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post("/sweep-timeouts")
async def sweep_expired_offers(
    _manager: ManagerUserDep,
    session: DbSessionDep,
) -> list[AssignmentOutcomeOut]:
    """Check for expired mission offers and automatically reassign them."""
    return await expire_stale_assignments(session)
