"""Root API v1 router aggregating all ESSIVIVI domain routers."""

from fastapi import APIRouter

from app.api.v1 import (
    analytics,
    assignment,
    auth,
    catalog,
    drivers,
    orders,
    payments,
    realtime,
    stocks,
)

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth.router)
api_v1_router.include_router(realtime.router)
api_v1_router.include_router(assignment.router)
api_v1_router.include_router(catalog.router)
api_v1_router.include_router(stocks.router)
api_v1_router.include_router(payments.router)
api_v1_router.include_router(orders.router)
api_v1_router.include_router(drivers.router)
api_v1_router.include_router(analytics.router)
