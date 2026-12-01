"""Catalogue import RBAC: only platform admins may bulk-load the catalogue."""

from __future__ import annotations

from sqlalchemy import select

from identity_service.config import settings
from identity_service.infra.db import SessionLocal
from identity_service.infra.models import Role


async def _permissions(role_name: str) -> set[str]:
    async with SessionLocal() as db:
        role = await db.scalar(select(Role).where(Role.tenant_id == settings.tenant_default, Role.name == role_name))
    assert role is not None
    return set(role.permissions or [])


async def test_admin_role_can_import_catalog() -> None:
    assert "catalog:import" in await _permissions("admin")


async def test_user_role_cannot_import_catalog() -> None:
    assert "catalog:import" not in await _permissions("user")
