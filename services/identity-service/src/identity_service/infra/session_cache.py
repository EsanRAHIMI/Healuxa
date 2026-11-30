from __future__ import annotations

from redis.asyncio import Redis

SESSION_DENY_PREFIX = "deny:session:"
LOCKOUT_PREFIX = "lockout:"


async def deny_session(redis: Redis, session_id: str, ttl_seconds: int) -> None:
    await redis.set(f"{SESSION_DENY_PREFIX}{session_id}", "1", ex=ttl_seconds)


async def is_session_denied(redis: Redis, session_id: str) -> bool:
    return bool(await redis.exists(f"{SESSION_DENY_PREFIX}{session_id}"))


async def set_lockout(redis: Redis, identifier: str, seconds: int) -> None:
    await redis.set(f"{LOCKOUT_PREFIX}{identifier}", "1", ex=seconds)


async def is_locked_out(redis: Redis, identifier: str) -> bool:
    return bool(await redis.exists(f"{LOCKOUT_PREFIX}{identifier}"))


RATE_PREFIX = "rate:"


async def hit_rate_limit(redis: Redis, bucket: str, *, limit: int, window_seconds: int) -> bool:
    """Count one attempt in a fixed window; True when the bucket is over its limit."""
    key = f"{RATE_PREFIX}{bucket}"
    count = await redis.incr(key)
    if count == 1:
        await redis.expire(key, window_seconds)
    return count > limit


async def clear_lockout(redis: Redis, identifier: str) -> None:
    await redis.delete(f"{LOCKOUT_PREFIX}{identifier}")
