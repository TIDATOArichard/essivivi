"""Mobile Money (T-Money & Flooz) interactive simulator + optional DrimPay HMAC connector."""

import hashlib
import hmac
import secrets
from typing import Any
import uuid

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.base import utc_now
from app.models import (
    Order,
    Payment,
    PaymentMethod,
    PaymentProviderType,
    PaymentStatus,
    TransactionStatus,
)
from app.realtime.publisher import realtime_publisher


def verify_drimpay_hmac_signature(
    raw_body: bytes,
    timestamp_header: str,
    signature_header: str,
    secret: str,
) -> bool:
    """Verify DrimPay HMAC-SHA256 webhook signature (`t=...,v1=...`) in constant time."""
    if not secret or not timestamp_header or not signature_header:
        return False

    sig_v1 = ""
    for part in signature_header.split(","):
        if part.strip().startswith("v1="):
            sig_v1 = part.strip().removeprefix("v1=")
            break
    if not sig_v1:
        sig_v1 = signature_header.strip()

    signed_payload = f"{timestamp_header}.".encode("utf-8") + raw_body
    expected = hmac.new(
        secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, sig_v1)


async def initiate_order_payment(
    session: AsyncSession,
    *,
    order: Order,
    method: PaymentMethod,
    phone_number: str | None,
    idempotency_key: str | None = None,
    auto_confirm_simulation: bool = False,
) -> Payment:
    """Create or return an idempotent payment transaction for an order."""
    idem = idempotency_key or f"pay-{order.id}-{secrets.token_hex(6)}"
    existing = await session.scalar(
        select(Payment).where(Payment.idempotency_key == idem)
    )
    if existing is not None:
        return existing

    if method == PaymentMethod.CASH:
        payment = Payment(
            order_id=order.id,
            method=PaymentMethod.CASH,
            provider=PaymentProviderType.INTERNAL_SIM,
            phone_number=phone_number,
            amount_fcfa=order.total_fcfa,
            status=TransactionStatus.INITIATED,
            external_ref=f"CASH-{order.order_number}",
            idempotency_key=idem,
            raw_payload={"note": "Paiement en espèces à la remise au livreur"},
        )
        session.add(payment)
        await session.flush()
        return payment

    # Mobile Money: T-Money or Flooz
    prefix = "TM" if method == PaymentMethod.TMONEY else "FLZ"
    provider = (
        PaymentProviderType.DRIMPAY
        if (settings.drimpay_enabled and settings.drimpay_api_key)
        else PaymentProviderType.INTERNAL_SIM
    )
    ext_ref = f"{prefix}-TG-{secrets.token_hex(4).upper()}"
    raw_meta: dict[str, Any] = {
        "operator": "T-Money Togocom" if method == PaymentMethod.TMONEY else "Flooz Moov Africa",
        "ussd_prompt": f"Confirmez le débit de {order.total_fcfa} FCFA pour ESSIVIVI Lomé",
    }

    if provider == PaymentProviderType.DRIMPAY:
        operator_code = "tmoney" if method == PaymentMethod.TMONEY else "flooz"
        async with httpx.AsyncClient(timeout=10.0) as http_client:
            resp = await http_client.post(
                f"{settings.drimpay_base_url.rstrip('/')}/payin/initiate",
                headers={"Authorization": f"Bearer {settings.drimpay_api_key}"},
                json={
                    "amount": order.total_fcfa,
                    "currency": "XOF",
                    "country_code": "TG",
                    "operator": operator_code,
                    "phone": phone_number,
                    "order_id": idem,
                    "description": f"Commande ESSIVIVI {order.order_number}",
                },
            )
            resp.raise_for_status()
            data = resp.json()
            ext_ref = str(data.get("reference", ext_ref))
            raw_meta["drimpay"] = data

    now = utc_now()
    tx_status = (
        TransactionStatus.SUCCESS
        if (auto_confirm_simulation and provider == PaymentProviderType.INTERNAL_SIM)
        else TransactionStatus.PENDING_USER
    )
    payment = Payment(
        order_id=order.id,
        method=method,
        provider=provider,
        phone_number=phone_number,
        amount_fcfa=order.total_fcfa,
        status=tx_status,
        external_ref=ext_ref,
        idempotency_key=idem,
        raw_payload=raw_meta,
        confirmed_at=now if tx_status == TransactionStatus.SUCCESS else None,
    )
    session.add(payment)

    if tx_status == TransactionStatus.SUCCESS:
        order.payment_status = PaymentStatus.PAID

    await session.flush()
    return payment


async def finalize_payment_status(
    session: AsyncSession,
    *,
    payment: Payment,
    order: Order,
    succeeded: bool,
) -> Payment:
    """Idempotently mark a Mobile Money payment as SUCCESS or FAILED and notify spaces."""
    if payment.status == TransactionStatus.SUCCESS:
        return payment

    now = utc_now()
    if succeeded:
        payment.status = TransactionStatus.SUCCESS
        payment.confirmed_at = now
        order.payment_status = PaymentStatus.PAID
    else:
        payment.status = TransactionStatus.FAILED
        order.payment_status = PaymentStatus.FAILED

    await session.commit()
    await session.refresh(payment)

    await realtime_publisher.emit_payment_updated(
        order_id=str(order.id),
        client_id=str(order.client_id),
        driver_id=str(order.assigned_driver_id) if order.assigned_driver_id else None,
        payment_data={
            "id": str(payment.id),
            "order_id": str(order.id),
            "method": payment.method.value,
            "provider": payment.provider.value,
            "amount_fcfa": payment.amount_fcfa,
            "status": payment.status.value,
            "external_ref": payment.external_ref,
            "order_payment_status": order.payment_status.value,
        },
    )
    return payment
