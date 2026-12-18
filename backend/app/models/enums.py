"""Domain enumerations for ESSIVIVI."""

from enum import StrEnum


class UserRole(StrEnum):
    MANAGER = "MANAGER"
    DRIVER = "DRIVER"
    CLIENT = "CLIENT"


class ProductCategory(StrEnum):
    BEER = "BEER"
    SODA = "SODA"
    WATER = "WATER"
    JUICE = "JUICE"
    ENERGY = "ENERGY"


class Model3DType(StrEnum):
    BOTTLE = "BOTTLE"
    CAN = "CAN"
    CRATE = "CRATE"


class VehicleType(StrEnum):
    TRICYCLE = "TRICYCLE"
    VAN = "VAN"
    MOTO = "MOTO"


class DriverStatus(StrEnum):
    AVAILABLE = "AVAILABLE"
    EN_ROUTE = "EN_ROUTE"
    PAUSED = "PAUSED"
    OFFLINE = "OFFLINE"
    RESTOCKING = "RESTOCKING"


class ClientType(StrEnum):
    PARTICULIER = "PARTICULIER"
    BAR = "BAR"
    MAQUIS = "MAQUIS"
    RESTAURANT = "RESTAURANT"
    BOUTIQUE = "BOUTIQUE"


class StockMovementType(StrEnum):
    WAREHOUSE_IN = "WAREHOUSE_IN"
    LOAD_VEHICLE = "LOAD_VEHICLE"
    UNLOAD_VEHICLE = "UNLOAD_VEHICLE"
    DELIVERY_OUT = "DELIVERY_OUT"
    RESTOCK_RETURN = "RESTOCK_RETURN"
    ADJUSTMENT = "ADJUSTMENT"


class RestockRequestStatus(StrEnum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    COMPLETED = "COMPLETED"
    REJECTED = "REJECTED"


class OrderStatus(StrEnum):
    PENDING = "PENDING"
    ASSIGNED = "ASSIGNED"
    ACCEPTED = "ACCEPTED"
    RESTOCKING = "RESTOCKING"
    EN_ROUTE = "EN_ROUTE"
    ARRIVED = "ARRIVED"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"
    QUEUED = "QUEUED"


class AssignmentStatus(StrEnum):
    OFFERED = "OFFERED"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    EXPIRED = "EXPIRED"
    FORCED = "FORCED"


class PaymentMethod(StrEnum):
    CASH = "CASH"
    TMONEY = "TMONEY"
    FLOOZ = "FLOOZ"


class PaymentProviderType(StrEnum):
    INTERNAL_SIM = "INTERNAL_SIM"
    DRIMPAY = "DRIMPAY"


class PaymentStatus(StrEnum):
    PENDING = "PENDING"
    PAID = "PAID"
    FAILED = "FAILED"
    REFUNDED = "REFUNDED"


class TransactionStatus(StrEnum):
    INITIATED = "INITIATED"
    PENDING_USER = "PENDING_USER"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"


class AlertType(StrEnum):
    LOW_STOCK = "LOW_STOCK"
    DELAYED_ORDER = "DELAYED_ORDER"
    DRIVER_INACTIVE = "DRIVER_INACTIVE"
    ROUTE_DEVIATION = "ROUTE_DEVIATION"
    UNASSIGNED_ORDER = "UNASSIGNED_ORDER"
    RESTOCK_REQUEST = "RESTOCK_REQUEST"


class AlertSeverity(StrEnum):
    INFO = "INFO"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"
