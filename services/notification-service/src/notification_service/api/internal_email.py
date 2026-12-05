"""Service-to-service email endpoints (the production gateway refuses ``/v1/internal/*``).

``POST /v1/internal/email/test`` sends one test message right away, with the super admin's saved
mail server settings read fresh from identity-service, and reports a safe outcome code. identity-
service calls it from the admin console ("Send test email") and audit-logs the attempt.
"""

from __future__ import annotations

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel, Field

from notification_service.api.deps import require_permission
from notification_service.channels.base import TransientDeliveryError
from notification_service.channels.drivers import real_delivery_allowed
from notification_service.channels.mail_settings import SmtpSendError, build_email
from notification_service.config import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/internal", tags=["internal"])

Service = Annotated[Principal, Depends(require_permission("service"))]

TEST_MESSAGES = {
    "en": (
        "HEALUXA test email",
        "This is a test message from HEALUXA.\n\nIt confirms that the outgoing mail server settings saved in the "
        "admin console can send email. No action is needed.",
    ),
    "ar": (
        "رسالة اختبار من HEALUXA",
        "هذه رسالة اختبار من HEALUXA.\n\nتؤكد أن إعدادات خادم البريد الصادر المحفوظة في لوحة الإدارة "
        "تستطيع إرسال البريد الإلكتروني. لا يلزم اتخاذ أي إجراء.",
    ),
    "fa": (
        "ایمیل آزمایشی HEALUXA",
        "این یک پیام آزمایشی از HEALUXA است.\n\nاین پیام تأیید می‌کند که تنظیمات سرور ایمیل خروجی ذخیره‌شده "
        "در پنل مدیریت می‌تواند ایمیل ارسال کند. نیازی به انجام کاری نیست.",
    ),
}


class TestEmailRequest(BaseModel):
    model_config = {"extra": "forbid"}

    to: str = Field(max_length=320, pattern=r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$")
    locale: Literal["en", "ar", "fa"] = "en"


class TestEmailResult(BaseModel):
    sent: bool
    error_code: (
        Literal[
            "not_configured",
            "real_delivery_not_allowed",
            "settings_unavailable",
            "auth_failed",
            "tls_failed",
            "connection_failed",
            "sender_refused",
            "recipient_refused",
            "smtp_error",
        ]
        | None
    ) = None
    smtp_code: int | None = None


@router.post("/email/test", response_model=TestEmailResult, operation_id="sendTestEmail")
async def send_test_email(body: TestEmailRequest, request: Request, principal: Service) -> TestEmailResult:
    if not real_delivery_allowed(settings) or not settings.managed_email_enabled:
        return TestEmailResult(sent=False, error_code="real_delivery_not_allowed")
    source = request.app.state.mail_settings
    try:
        config = await source.get(fresh=True)
    except TransientDeliveryError:
        return TestEmailResult(sent=False, error_code="settings_unavailable")
    if config is None:
        return TestEmailResult(sent=False, error_code="not_configured")
    subject, text = TEST_MESSAGES[body.locale]
    email = build_email(config, to=body.to.strip(), subject=subject, body=text)
    try:
        await request.app.state.mail_sender.send(config, email)
    except SmtpSendError as exc:
        logger.info("test email failed: %s", exc.code)
        return TestEmailResult(sent=False, error_code=exc.code, smtp_code=exc.smtp_code)  # type: ignore[arg-type]
    logger.info("test email sent")
    return TestEmailResult(sent=True)
