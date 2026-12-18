"""Pydantic v2 schemas for Authentication, Registration, JWT Tokens, and User Profiles."""

from datetime import datetime
import re
import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models.enums import ClientType, DriverStatus, UserRole, VehicleType

PHONE_CLEAN_RE = re.compile(r"[^\d+]")


def normalize_togo_phone(raw_phone: str) -> str:
    """Normalize Togo or international phone numbers into clean E.164-like format."""
    cleaned = PHONE_CLEAN_RE.sub("", raw_phone.strip())
    if len(cleaned) == 8 and cleaned.isdigit():
        cleaned = f"+228{cleaned}"
    elif cleaned.startswith("228") and len(cleaned) == 11 and cleaned.isdigit():
        cleaned = f"+{cleaned}"
    elif not cleaned.startswith("+") and cleaned.isdigit() and len(cleaned) >= 8:
        cleaned = f"+{cleaned}"

    digits_only = cleaned.removeprefix("+")
    if not digits_only.isdigit() or not (8 <= len(digits_only) <= 15):
        raise ValueError(
            "Numéro de téléphone invalide. Exemple attendu : +22890110001 ou 90110001."
        )
    return cleaned


class RegisterRequest(BaseModel):
    """Registration payload supporting Client, Driver, and Manager role selection."""

    full_name: str = Field(min_length=2, max_length=140)
    email: EmailStr
    phone: str = Field(min_length=8, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole = UserRole.CLIENT

    # Optional Client fields
    business_name: str | None = Field(default=None, max_length=160)
    client_type: ClientType = ClientType.PARTICULIER
    default_address: str = Field(default="Tokoin, Lomé, Togo", max_length=255)

    # Optional Driver fields
    vehicle_type: VehicleType = VehicleType.TRICYCLE
    vehicle_plate: str | None = Field(default=None, max_length=32)

    # Initial GPS location in Lomé (defaults to central Lomé / Tokoin)
    lat: float = Field(default=6.1585, ge=-90.0, le=90.0)
    lng: float = Field(default=1.2195, ge=-180.0, le=180.0)

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return normalize_togo_phone(value)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        has_letter = any(ch.isalpha() for ch in value)
        has_digit = any(ch.isdigit() for ch in value)
        if not (has_letter and has_digit):
            raise ValueError(
                "Le mot de passe doit contenir au moins 8 caractères dont une lettre et un chiffre."
            )
        return value


class LoginRequest(BaseModel):
    """Login request accepting either `identifier` (email or phone) or `email`."""

    identifier: str | None = Field(default=None, max_length=180)
    email: str | None = Field(default=None, max_length=180)
    password: str = Field(min_length=1, max_length=128)

    @model_validator(mode="after")
    def ensure_identifier_present(self) -> "LoginRequest":
        chosen = (self.identifier or self.email or "").strip()
        if not chosen:
            raise ValueError("Veuillez renseigner votre adresse e-mail ou numéro de téléphone.")
        self.identifier = chosen
        return self


class RefreshTokenRequest(BaseModel):
    """Refresh JWT request payload."""

    refresh_token: str = Field(min_length=16)


class UserStatusUpdateRequest(BaseModel):
    """Manager payload to activate or suspend a platform user."""

    is_active: bool


class DriverProfileSummaryOut(BaseModel):
    """Serialized driver profile attached to authenticated user responses."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    vehicle_type: VehicleType
    vehicle_plate: str
    max_capacity_crates: int
    status: DriverStatus
    current_lat: float
    current_lng: float
    rating_avg: float
    rating_count: int
    total_deliveries: int
    total_earnings_fcfa: int
    active_orders_count: int


class ClientProfileSummaryOut(BaseModel):
    """Serialized client profile attached to authenticated user responses."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_name: str | None
    client_type: ClientType
    default_address: str
    zone_id: uuid.UUID | None
    default_lat: float
    default_lng: float
    total_orders: int
    total_spent_fcfa: int
    regularity_score: float
    loyalty_points: int


class UserProfileOut(BaseModel):
    """Publicly safe user profile response (never exposes password_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str
    phone: str
    role: UserRole
    is_active: bool
    avatar_url: str | None
    created_at: datetime
    driver_profile: DriverProfileSummaryOut | None = None
    client_profile: ClientProfileSummaryOut | None = None


class TokenResponse(BaseModel):
    """JWT access + refresh token pair and hydrated user profile."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserProfileOut


class DemoAccountOut(BaseModel):
    """Quick-login demo account card for the Lomé showcase."""

    label: str
    role: UserRole
    email: str
    phone: str
    password_hint: str
    neighborhood: str
    highlight: str
