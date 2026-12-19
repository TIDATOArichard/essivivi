"""JWT token lifecycle (Access & Refresh) and FastAPI RBAC dependencies."""

from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
import uuid

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.db.session import DbSessionDep
from app.models import User, UserRole

bearer_scheme = HTTPBearer(auto_error=False)


def create_access_token(
    user_id: uuid.UUID,
    role: UserRole,
    email: str,
    expires_delta: timedelta | None = None,
) -> str:
    """Issue a signed JWT access token containing user identity and role claims."""
    now = datetime.now(timezone.utc)
    expire = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.jwt_access_token_expire_minutes)
    )
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "role": role.value,
        "email": email,
        "type": "access",
        "jti": str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def create_refresh_token(
    user_id: uuid.UUID,
    role: UserRole,
    expires_delta: timedelta | None = None,
) -> str:
    """Issue a signed JWT refresh token for session renewal."""
    now = datetime.now(timezone.utc)
    expire = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(days=settings.jwt_refresh_token_expire_days)
    )
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "role": role.value,
        "type": "refresh",
        "jti": str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_jwt_token(token: str, expected_type: str = "access") -> dict[str, Any]:
    """Decode and validate a JWT token signature, expiration, and token type."""
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expirée. Veuillez vous reconnecter.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Jeton d'authentification invalide.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    token_type = payload.get("type")
    if token_type != expected_type or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Type de jeton invalide (attendu : {expected_type}).",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


def verify_socket_jwt(token: str) -> dict[str, Any] | None:
    """Validate an access token during Socket.IO WebSocket handshake without HTTP exception."""
    if not token:
        return None
    cleaned = token.removeprefix("Bearer ").removeprefix("bearer ").strip()
    try:
        payload: dict[str, Any] = jwt.decode(
            cleaned,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
        if payload.get("type") != "access" or not payload.get("sub"):
            return None
        return payload
    except jwt.InvalidTokenError:
        return None


async def load_user_with_profiles(
    session: AsyncSession,
    user_id: uuid.UUID,
) -> User | None:
    """Fetch a User alongside eager-loaded DriverProfile and ClientProfile."""
    stmt = (
        select(User)
        .options(
            selectinload(User.driver_profile),
            selectinload(User.client_profile),
        )
        .execution_options(populate_existing=True)
        .where(User.id == user_id)
    )
    return await session.scalar(stmt)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    session: DbSessionDep,
) -> User:
    """Authenticate Bearer JWT and verify account remains active."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentification requise (jeton Bearer manquant).",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_jwt_token(credentials.credentials, expected_type="access")
    try:
        user_id = uuid.UUID(str(payload["sub"]))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identifiant utilisateur malformé dans le jeton.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = await load_user_with_profiles(session, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Utilisateur introuvable.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce compte est suspendu. Contactez le gestionnaire ESSIVIVI.",
        )

    return user


CurrentUserDep = Annotated[User, Depends(get_current_user)]


def require_roles(*allowed_roles: UserRole) -> Callable[[CurrentUserDep], User]:
    """Build an RBAC dependency restricting an endpoint to one or more UserRoles."""
    allowed_set = set(allowed_roles)

    def _role_guard(current_user: CurrentUserDep) -> User:
        if current_user.role not in allowed_set:
            allowed_labels = ", ".join(r.value for r in allowed_roles)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Accès refusé pour le rôle {current_user.role.value}. "
                    f"Rôle(s) autorisé(s) : {allowed_labels}."
                ),
            )
        return current_user

    return _role_guard


ManagerUserDep = Annotated[User, Depends(require_roles(UserRole.MANAGER))]
DriverUserDep = Annotated[User, Depends(require_roles(UserRole.DRIVER))]
ClientUserDep = Annotated[User, Depends(require_roles(UserRole.CLIENT))]
ManagerOrDriverDep = Annotated[User, Depends(require_roles(UserRole.MANAGER, UserRole.DRIVER))]
