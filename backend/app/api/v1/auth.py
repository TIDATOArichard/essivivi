"""Authentication, role-aware registration, JWT refresh, and RBAC user management routes."""

from typing import Annotated
import uuid

from fastapi import APIRouter, HTTPException, Path, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.hashing import hash_password, verify_password
from app.core.rate_limit import auth_rate_limiter
from app.core.security import (
    CurrentUserDep,
    ManagerUserDep,
    create_access_token,
    create_refresh_token,
    decode_jwt_token,
    load_user_with_profiles,
)
from app.db.base import utc_now
from app.db.seed import DEMO_PASSWORD
from app.db.session import DbSessionDep
from app.models import (
    ClientProfile,
    DriverProfile,
    DriverStatus,
    DriverStock,
    Product,
    User,
    UserRole,
    VehicleType,
    Zone,
    haversine_km,
    make_point_wkt,
)
from app.schemas.auth import (
    DemoAccountOut,
    LoginRequest,
    RefreshTokenRequest,
    RegisterRequest,
    TokenResponse,
    UserProfileOut,
    UserStatusUpdateRequest,
    normalize_togo_phone,
)
from app.services.audit import add_audit_log

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def _build_token_response(user: User) -> TokenResponse:
    access_token = create_access_token(user_id=user.id, role=user.role, email=user.email)
    refresh_token = create_refresh_token(user_id=user.id, role=user.role)
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        token_type="bearer",
        expires_in=settings.jwt_access_token_expire_minutes * 60,
        user=UserProfileOut.model_validate(user),
    )


async def _find_nearest_zone_id(
    session: DbSessionDep,
    lat: float,
    lng: float,
) -> uuid.UUID | None:
    zones = (await session.scalars(select(Zone))).all()
    if not zones:
        return None
    nearest = min(
        zones,
        key=lambda z: haversine_km(lat, lng, z.center_lat, z.center_lng),
    )
    return nearest.id


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
)
async def register_user(
    payload: RegisterRequest,
    request: Request,
    session: DbSessionDep,
) -> TokenResponse:
    """Register a Client, Driver, or Manager account and issue JWT tokens."""
    existing = await session.scalar(
        select(User).where(
            or_(
                func.lower(User.email) == payload.email.lower(),
                User.phone == payload.phone,
            )
        )
    )
    if existing is not None:
        conflict_field = (
            "cette adresse e-mail"
            if existing.email.lower() == payload.email.lower()
            else "ce numéro de téléphone"
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Un compte existe déjà avec {conflict_field}.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=payload.email.lower(),
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    session.add(user)
    await session.flush()

    if payload.role == UserRole.CLIENT:
        zone_id = await _find_nearest_zone_id(session, payload.lat, payload.lng)
        session.add(
            ClientProfile(
                user_id=user.id,
                business_name=payload.business_name,
                client_type=payload.client_type,
                default_address=payload.default_address,
                zone_id=zone_id,
                default_lat=payload.lat,
                default_lng=payload.lng,
                default_location=make_point_wkt(payload.lat, payload.lng),
            )
        )
    elif payload.role == UserRole.DRIVER:
        capacity_map = {
            VehicleType.MOTO: 14,
            VehicleType.TRICYCLE: 34,
            VehicleType.VAN: 70,
        }
        plate = (
            payload.vehicle_plate.strip().upper()
            if payload.vehicle_plate
            else f"TG-{str(user.id.int)[:4]}-EV"
        )
        driver_profile = DriverProfile(
            user_id=user.id,
            vehicle_type=payload.vehicle_type,
            vehicle_plate=plate,
            max_capacity_crates=capacity_map.get(payload.vehicle_type, 34),
            status=DriverStatus.AVAILABLE,
            current_lat=payload.lat,
            current_lng=payload.lng,
            current_location=make_point_wkt(payload.lat, payload.lng),
            last_location_at=utc_now(),
        )
        session.add(driver_profile)
        await session.flush()

        products = (
            await session.scalars(select(Product).where(Product.is_active.is_(True)))
        ).all()
        for prod in products:
            session.add(
                DriverStock(
                    driver_id=driver_profile.id,
                    product_id=prod.id,
                    quantity=0,
                    reserved_quantity=0,
                )
            )

    add_audit_log(
        session,
        action="USER_REGISTERED",
        entity_type="user",
        entity_id=str(user.id),
        actor_user_id=user.id,
        actor_role=user.role.value,
        details={"email": user.email, "phone": user.phone, "role": user.role.value},
        ip_address=_client_ip(request),
    )

    await session.commit()
    hydrated = await load_user_with_profiles(session, user.id)
    assert hydrated is not None
    return _build_token_response(hydrated)


@router.post("/login")
async def login_user(
    payload: LoginRequest,
    request: Request,
    session: DbSessionDep,
) -> TokenResponse:
    """Authenticate by email or phone number with brute-force lockout protection."""
    ip_addr = _client_ip(request)
    raw_identifier = (payload.identifier or "").strip()
    rate_key = f"{ip_addr}:{raw_identifier.lower()}"

    await auth_rate_limiter.ensure_not_locked(rate_key)

    phone_candidate = raw_identifier
    try:
        phone_candidate = normalize_togo_phone(raw_identifier)
    except ValueError:
        pass

    stmt = (
        select(User)
        .options(
            selectinload(User.driver_profile),
            selectinload(User.client_profile),
        )
        .where(
            or_(
                func.lower(User.email) == raw_identifier.lower(),
                User.phone == phone_candidate,
                User.phone == raw_identifier,
            )
        )
    )
    user = await session.scalar(stmt)

    if user is None or not verify_password(payload.password, user.password_hash):
        failures = await auth_rate_limiter.record_failure(rate_key)
        add_audit_log(
            session,
            action="USER_LOGIN_FAILED",
            entity_type="auth",
            entity_id=raw_identifier,
            actor_user_id=user.id if user else None,
            actor_role=user.role.value if user else None,
            details={"identifier": raw_identifier, "failure_count": failures},
            ip_address=ip_addr,
        )
        await session.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identifiants incorrects (e-mail/téléphone ou mot de passe).",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce compte est suspendu. Contactez le gestionnaire ESSIVIVI.",
        )

    await auth_rate_limiter.clear_failures(rate_key)
    add_audit_log(
        session,
        action="USER_LOGIN_SUCCESS",
        entity_type="user",
        entity_id=str(user.id),
        actor_user_id=user.id,
        actor_role=user.role.value,
        details={"email": user.email},
        ip_address=ip_addr,
    )
    await session.commit()
    return _build_token_response(user)


@router.post("/refresh")
async def refresh_tokens(
    payload: RefreshTokenRequest,
    request: Request,
    session: DbSessionDep,
) -> TokenResponse:
    """Validate a refresh token and rotate the JWT token pair."""
    claims = decode_jwt_token(payload.refresh_token, expected_type="refresh")
    try:
        user_id = uuid.UUID(str(claims["sub"]))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identifiant utilisateur invalide.",
        ) from exc

    user = await load_user_with_profiles(session, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Utilisateur introuvable.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce compte a été suspendu.",
        )

    add_audit_log(
        session,
        action="TOKEN_REFRESHED",
        entity_type="user",
        entity_id=str(user.id),
        actor_user_id=user.id,
        actor_role=user.role.value,
        ip_address=_client_ip(request),
    )
    await session.commit()
    return _build_token_response(user)


@router.get("/me")
async def read_current_user(current_user: CurrentUserDep) -> UserProfileOut:
    """Return the authenticated user's profile and role metadata."""
    return UserProfileOut.model_validate(current_user)


@router.get("/demo-accounts")
async def list_demo_accounts() -> list[DemoAccountOut]:
    """Return Lomé showcase demo accounts for instant 1-click sign-in on the landing page."""
    return [
        DemoAccountOut(
            label="Ama Kpegba — Gestionnaire Lomé",
            role=UserRole.MANAGER,
            email="admin@essivivi.tg",
            phone="+22890000100",
            password_hint=DEMO_PASSWORD,
            neighborhood="Tokoin Séminaire",
            highlight="Accès global : dashboard, stocks, flotte live & Lomé 3D",
        ),
        DemoAccountOut(
            label="Koffi Mensah — Livreur Tricycle",
            role=UserRole.DRIVER,
            email="koffi.mensah@essivivi.tg",
            phone="+22890110001",
            password_hint=DEMO_PASSWORD,
            neighborhood="Tokoin",
            highlight="Disponible avec stock complet embarqué (note 4.9/5)",
        ),
        DemoAccountOut(
            label="Komi Agbeko — Livreur Tricycle",
            role=UserRole.DRIVER,
            email="komi.agbeko@essivivi.tg",
            phone="+22890110002",
            password_hint=DEMO_PASSWORD,
            neighborhood="Bè",
            highlight="Stock partiel (illustre le réapprovisionnement magasin)",
        ),
        DemoAccountOut(
            label="Maquis Le Palmier d'Or — Client Favori",
            role=UserRole.CLIENT,
            email="maquis.palmier@client.tg",
            phone="+22891220001",
            password_hint=DEMO_PASSWORD,
            neighborhood="Tokoin Habitat",
            highlight="Client le plus régulier de Lomé",
        ),
        DemoAccountOut(
            label="Bar Terrasse La Lagune — Client",
            role=UserRole.CLIENT,
            email="bar.lagune@client.tg",
            phone="+22891220002",
            password_hint=DEMO_PASSWORD,
            neighborhood="Bè-Plage",
            highlight="Commandes fréquentes Mobile Money & Espèces",
        ),
    ]


@router.get("/users")
async def list_users_for_manager(
    _manager: ManagerUserDep,
    session: DbSessionDep,
    role: Annotated[UserRole | None, Query(description="Filtrer par rôle")] = None,
) -> list[UserProfileOut]:
    """Manager-only RBAC endpoint listing platform users."""
    stmt = (
        select(User)
        .options(
            selectinload(User.driver_profile),
            selectinload(User.client_profile),
        )
        .order_by(User.created_at.desc())
    )
    if role is not None:
        stmt = stmt.where(User.role == role)
    users = (await session.scalars(stmt)).all()
    return [UserProfileOut.model_validate(u) for u in users]


@router.patch("/users/{user_id}/status")
async def update_user_active_status(
    user_id: Annotated[uuid.UUID, Path(description="Identifiant de l'utilisateur")],
    payload: UserStatusUpdateRequest,
    request: Request,
    manager: ManagerUserDep,
    session: DbSessionDep,
) -> UserProfileOut:
    """Manager-only endpoint to suspend or reactivate a user account immediately."""
    if user_id == manager.id and not payload.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un gestionnaire ne peut pas suspendre son propre compte.",
        )

    target = await load_user_with_profiles(session, user_id)
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Utilisateur introuvable.",
        )

    target.is_active = payload.is_active
    if target.driver_profile is not None and not payload.is_active:
        target.driver_profile.status = DriverStatus.OFFLINE

    add_audit_log(
        session,
        action="USER_STATUS_UPDATED",
        entity_type="user",
        entity_id=str(target.id),
        actor_user_id=manager.id,
        actor_role=manager.role.value,
        details={"is_active": payload.is_active, "target_email": target.email},
        ip_address=_client_ip(request),
    )
    await session.commit()
    refreshed = await load_user_with_profiles(session, target.id)
    assert refreshed is not None
    return UserProfileOut.model_validate(refreshed)
