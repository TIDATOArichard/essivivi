"""Brute-force and abuse protection backed by Redis with automatic memory fallback."""

import time
from fastapi import HTTPException, status
import redis.asyncio as aioredis

from app.core.config import settings


class AuthRateLimiter:
    """Protect authentication endpoints against brute-force attacks (5 failed attempts -> lock)."""

    def __init__(self, max_failures: int = 5, window_seconds: int = 300) -> None:
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self._redis: aioredis.Redis | None = None
        self._memory_failures: dict[str, list[float]] = {}

    async def _get_redis(self) -> aioredis.Redis | None:
        if self._redis is None:
            try:
                client = aioredis.from_url(
                    settings.redis_url,
                    encoding="utf-8",
                    decode_responses=True,
                    socket_connect_timeout=0.4,
                )
                await client.ping()
                self._redis = client
            except Exception:
                self._redis = None
        return self._redis

    def _prune_memory(self, key: str, now: float) -> list[float]:
        cutoff = now - self.window_seconds
        recent = [ts for ts in self._memory_failures.get(key, []) if ts > cutoff]
        if recent:
            self._memory_failures[key] = recent
        else:
            self._memory_failures.pop(key, None)
        return recent

    async def ensure_not_locked(self, key: str) -> None:
        """Raise HTTP 429 if identifier/IP exceeded allowed failed login attempts."""
        redis_key = f"essivivi:auth_fail:{key}"
        client = await self._get_redis()
        if client is not None:
            try:
                raw_count = await client.get(redis_key)
                if raw_count is not None and int(raw_count) >= self.max_failures:
                    ttl = await client.ttl(redis_key)
                    wait_s = max(ttl, 30)
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail=(
                            f"Trop de tentatives échouées. Compte temporairement protégé "
                            f"pendant {wait_s} secondes."
                        ),
                    )
                return
            except HTTPException:
                raise
            except Exception:
                self._redis = None

        now = time.monotonic()
        recent = self._prune_memory(redis_key, now)
        if len(recent) >= self.max_failures:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    "Trop de tentatives de connexion échouées (5 maximum). "
                    "Veuillez patienter quelques minutes avant de réessayer."
                ),
            )

    async def record_failure(self, key: str) -> int:
        """Increment failure counter for identifier/IP."""
        redis_key = f"essivivi:auth_fail:{key}"
        client = await self._get_redis()
        if client is not None:
            try:
                count = await client.incr(redis_key)
                if count == 1:
                    await client.expire(redis_key, self.window_seconds)
                return int(count)
            except Exception:
                self._redis = None

        now = time.monotonic()
        recent = self._prune_memory(redis_key, now)
        recent.append(now)
        self._memory_failures[redis_key] = recent
        return len(recent)

    async def clear_failures(self, key: str) -> None:
        """Reset failure counter after successful authentication."""
        redis_key = f"essivivi:auth_fail:{key}"
        self._memory_failures.pop(redis_key, None)
        client = await self._get_redis()
        if client is not None:
            try:
                await client.delete(redis_key)
            except Exception:
                self._redis = None

    def reset_memory(self) -> None:
        """Clear in-memory counters (used by automated test fixtures)."""
        self._memory_failures.clear()


auth_rate_limiter = AuthRateLimiter(max_failures=5, window_seconds=300)
