"""Root API v1 router aggregating domain routers."""

from fastapi import APIRouter

from app.api.v1 import assignment, auth, realtime

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth.router)
api_v1_router.include_router(realtime.router)
api_v1_router.include_router(assignment.router)
