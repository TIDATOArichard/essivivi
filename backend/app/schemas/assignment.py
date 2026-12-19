"""Pydantic v2 schemas for the configurable Order Assignment Algorithm."""

from typing import Any
import uuid

from pydantic import BaseModel, Field, model_validator


class AssignmentConfigSchema(BaseModel):
    """Configurable multi-criteria scoring parameters for driver assignment."""

    weight_distance: float = Field(default=0.35, ge=0.0, le=1.0)
    weight_stock: float = Field(default=0.30, ge=0.0, le=1.0)
    weight_load: float = Field(default=0.20, ge=0.0, le=1.0)
    weight_rating: float = Field(default=0.15, ge=0.0, le=1.0)
    max_detour_km: float = Field(default=6.0, ge=0.5, le=30.0)
    reference_distance_km: float = Field(default=15.0, ge=2.0, le=50.0)
    offer_timeout_seconds: int = Field(default=45, ge=5, le=600)
    max_active_orders_per_driver: int = Field(default=3, ge=1, le=15)

    @model_validator(mode="after")
    def validate_positive_total_weight(self) -> "AssignmentConfigSchema":
        total = (
            self.weight_distance
            + self.weight_stock
            + self.weight_load
            + self.weight_rating
        )
        if total <= 0:
            raise ValueError("La somme des pondérations du score doit être strictement positive.")
        return self


class AssignmentConfigDocumentedOut(BaseModel):
    """Config alongside formula documentation for the Manager Dashboard."""

    config: AssignmentConfigSchema
    formula_markdown: str


class CandidateScoreOut(BaseModel):
    """Detailed evaluation of a driver candidate for an order."""

    driver_id: uuid.UUID
    driver_name: str
    vehicle_type: str
    vehicle_plate: str
    status: str
    is_closest: bool
    eligible: bool
    ineligibility_reason: str | None = None
    direct_distance_km: float
    effective_distance_km: float
    detour_km: float
    requires_restock: bool
    restock_warehouse_id: uuid.UUID | None = None
    restock_warehouse_name: str | None = None
    stock_coverage_ratio: float
    active_orders_count: int
    rating_avg: float
    score: float
    score_breakdown: dict[str, Any]


class ManualAssignRequest(BaseModel):
    """Manager payload to force assignment of an order to a specific driver."""

    driver_id: uuid.UUID
    note: str | None = Field(default=None, max_length=255)


class AssignmentOutcomeOut(BaseModel):
    """Result returned after running automatic or manual assignment."""

    order_id: uuid.UUID
    order_number: str
    order_status: str
    assigned_driver_id: uuid.UUID | None = None
    assigned_driver_name: str | None = None
    assignment_id: uuid.UUID | None = None
    requires_restock: bool = False
    detour_km: float = 0.0
    score: float | None = None
    selection_reason: str
    estimated_eta_minutes: int
    candidates_evaluated: int
