"""Shared async pytest fixtures with spatial-compatible in-memory database and HTTPX client."""

from collections.abc import AsyncGenerator

from httpx import ASGITransport, AsyncClient
import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.rate_limit import auth_rate_limiter
from app.db.base import Base
from app.db.session import get_db_session
from app.main import app
from app.realtime.publisher import realtime_publisher
from app.realtime.socket_manager import connected_clients, set_socket_session_factory


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    """Provide an isolated async database session with all 19 tables for each test."""
    auth_rate_limiter.reset_memory()
    test_engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(test_engine.sync_engine, "connect")
    def _register_spatialite_shims(dbapi_conn, _connection_record) -> None:
        # Lightweight WKT shims allowing GeoAlchemy2 PostGIS columns to run in SQLite memory tests
        dbapi_conn.create_function("GeomFromEWKT", 1, lambda wkt: wkt)
        dbapi_conn.create_function("ST_GeomFromEWKT", 1, lambda wkt: wkt)
        dbapi_conn.create_function("AsEWKB", 1, lambda val: None)
        dbapi_conn.create_function("ST_AsEWKB", 1, lambda val: None)
        dbapi_conn.create_function("AsEWKT", 1, lambda val: val)
        dbapi_conn.create_function("ST_AsEWKT", 1, lambda val: val)
        dbapi_conn.create_function("RecoverGeometryColumn", 5, lambda *args: 1)
        dbapi_conn.create_function("DiscardGeometryColumn", 2, lambda *args: 1)
        dbapi_conn.create_function("CreateSpatialIndex", 2, lambda *args: 1)
        dbapi_conn.create_function("DisableSpatialIndex", 2, lambda *args: 1)
        dbapi_conn.create_function("CheckSpatialIndex", 2, lambda *args: 1)

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    set_socket_session_factory(session_factory)
    realtime_publisher.recent_events.clear()
    connected_clients.clear()

    async with session_factory() as session:
        yield session

    await test_engine.dispose()


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    """Provide an HTTPX AsyncClient wired to the FastAPI app and test DB session."""

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db_session] = _override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
    app.dependency_overrides.clear()
