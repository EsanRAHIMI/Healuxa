"""Mail server settings: super admin console routes and the internal read for notification-service.

identity.openapi.yaml: ``/iam/email-settings`` (``email_settings:manage``, held by ``superadmin``) and
``/internal/email-settings`` (service tokens; the production gateway refuses ``/v1/internal/*``).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy.ext.asyncio import AsyncSession

from identity_service.api.admin import need
from identity_service.api.deps import get_db, require_service_token
from identity_service.domain import email_settings
from identity_service.domain.email_settings import EmailSettingsUpdate, EmailTestRequest

PERMISSION = "email_settings:manage"

admin_router = APIRouter(prefix="/v1/iam", tags=["iam"])
internal_router = APIRouter(prefix="/v1/internal", tags=["internal"])


@admin_router.get("/email-settings", operation_id="getEmailSettings")
async def get_email_settings(db: AsyncSession = Depends(get_db), principal: Principal = Depends(need(PERMISSION))) -> dict:
    """The outgoing mail server settings; the password is never returned (only ``password_set``)."""
    return await email_settings.get_settings(db, principal.tenant_id)


@admin_router.put("/email-settings", operation_id="updateEmailSettings")
async def update_email_settings(
    body: EmailSettingsUpdate, db: AsyncSession = Depends(get_db), principal: Principal = Depends(need(PERMISSION))
) -> dict:
    """Replace the settings. Omit ``password`` to keep the stored one. Audit-logged (field names only)."""
    return await email_settings.update_settings(db, tenant_id=principal.tenant_id, actor=principal.user_id, body=body)


@admin_router.post("/email-settings/test", operation_id="sendEmailSettingsTest")
async def test_email_settings(
    body: EmailTestRequest, db: AsyncSession = Depends(get_db), principal: Principal = Depends(need(PERMISSION))
) -> dict:
    """Send one test email now with the saved settings and report the outcome. Audit-logged."""
    return await email_settings.send_test(db, tenant_id=principal.tenant_id, actor=principal.user_id, body=body)


@internal_router.get("/email-settings", operation_id="getInternalEmailSettings")
async def internal_email_settings(db: AsyncSession = Depends(get_db), principal: Principal = Depends(require_service_token)) -> dict:
    """Full settings including the decrypted password, for notification-service at send time."""
    return await email_settings.internal_settings(db, principal.tenant_id)
