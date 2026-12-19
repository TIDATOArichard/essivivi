"""Payment endpoints for T-Money, Flooz, Cash, interactive simulator, and DrimPay webhooks."""

from datetime import datetime
from typing import Annotated, Any
import uuid

from fastapi import APIRouter, Header, HTTPException, Path, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.core.config import settings
from app.core.security import CurrentUserDep
from app.db.session import DbSessionDep
from app.models import Order, Payment, PaymentMethod, UserRole
from app.schemas.auth import normalize_togo_phone
from app.services.payment import (
    finalize_payment_status,
    initiate_order_payment,
    verify_drimpay_hmac_signature,
)

router = APIRouter(prefix="/payments", tags=["payments"])


class PaymentInitiateRequest(BaseModel):
    order_id: uuid.UUID
    method: PaymentMethod
    phone_number: str | None = Field(default=None, max_length=32)
    idempotency_key: str | None = Field(default=None, max_length=120)
    auto_confirm: bool = False


class SimulateUssdDecisionRequest(BaseModel):
    approved: bool = True


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    order_id: uuid.UUID
    method: PaymentMethod
    provider: str
    phone_number: str | None
    amount_fcfa: int
    status: str
    external_ref: str | None
    raw_payload: dict[str, Any] | None
    created_at: datetime
    confirmed_at: datetime | None


@router.post("/initiate", status_code=status.HTTP_201_CREATED)
async def initiate_payment(
    payload: PaymentInitiateRequest,
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> PaymentOut:
    """Initiate Cash, T-Money, or Flooz payment for an order."""
    order = await session.scalar(select(Order).where(Order.id == payload.order_id))
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")

    if current_user.role == UserRole.CLIENT and order.client_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")

    normalized_phone = payload.phone_number
    if payload.method in (PaymentMethod.TMONEY, PaymentMethod.FLOOZ):
        raw_phone = payload.phone_number or current_user.phone
        normalized_phone = normalize_togo_phone(raw_phone)

    order.payment_method = payload.method
    payment = await initiate_order_payment(
        session,
        order=order,
        method=payload.method,
        phone_number=normalized_phone,
        idempotency_key=payload.idempotency_key,
        auto_confirm_simulation=payload.auto_confirm,
    )
    await session.commit()
    await session.refresh(payment)
    return PaymentOut.model_validate(payment)


@router.post("/{payment_id}/confirm-simulation")
async def confirm_mobile_money_simulation(
    payment_id: Annotated[uuid.UUID, Path()],
    payload: SimulateUssdDecisionRequest,
    current_user: CurrentUserDep,
    session: DbSessionDep,
) -> PaymentOut:
    """Approve or decline the interactive T-Money / Flooz USSD prompt on the client phone."""
    payment = await session.scalar(select(Payment).where(Payment.id == payment_id))
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paiement introuvable.")

    order = await session.scalar(select(Order).where(Order.id == payment.order_id))
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commande introuvable.")

    if current_user.role == UserRole.CLIENT and order.client_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")

    updated = await finalize_payment_status(
        session,
        payment=payment,
        order=order,
        succeeded=payload.approved,
    )
    return PaymentOut.model_validate(updated)


@router.post("/webhooks/drimpay")
async def drimpay_webhook(
    request: Request,
    session: DbSessionDep,
    x_drimpay_signature: Annotated[str | None, Header()] = None,
    x_drimpay_timestamp: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    """Receive and verify HMAC-SHA256 signed DrimPay Mobile Money notifications."""
    raw_body = await request.body()
    if not verify_drimpay_hmac_signature(
        raw_body=raw_body,
        timestamp_header=x_drimpay_timestamp or "",
        signature_header=x_drimpay_signature or "",
        secret=settings.drimpay_webhook_secret,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Signature HMAC DrimPay invalide.",
        )

    body = await request.json()
    reference = str(body.get("reference", ""))
    event_status = str(body.get("status", "")).lower()

    payment = await session.scalar(
        select(Payment).where(Payment.external_ref == reference)
    )
    if payment is None:
        return {"received": True, "matched": False}

    order = await session.scalar(select(Order).where(Order.id == payment.order_id))
    if order is not None and event_status in ("success", "failed", "expired"):
        await finalize_payment_status(
            session,
            payment=payment,
            order=order,
            succeeded=(event_status == "success"),
        )
    return {"received": True, "matched": True}
