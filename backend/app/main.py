"""Main FastAPI application entry point with security headers and CORS."""

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import socketio

from app.api.v1.router import api_v1_router
from app.core.config import settings
from app.realtime.socket_manager import sio


class HealthOut(BaseModel):
    status: str
    service: str
    environment: str


def create_fastapi_app() -> FastAPI:
    """Instantiate and configure the FastAPI application."""
    application = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description=(
            "API REST & Temps Réel pour ESSIVIVI – La livraison de boissons à Lomé "
            "(Espaces Gestionnaire, Livreur PWA, Client PWA)."
        ),
        max_body_size=5 * 1024 * 1024,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.middleware("http")
    async def attach_security_headers(request: Request, call_next) -> Response:
        response: Response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    @application.get("/health", tags=["health"])
    async def health_check() -> HealthOut:
        return HealthOut(
            status="ok",
            service="essivivi-backend",
            environment=settings.app_env,
        )

    application.include_router(api_v1_router)
    return application


app = create_fastapi_app()
asgi_app = socketio.ASGIApp(sio, other_asgi_app=app, socketio_path="socket.io")
