from pydantic_settings import SettingsConfigDict

from healuxa_py_common.config import ServiceSettings


class Settings(ServiceSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    service_name: str = "notification-service"
    database_url: str = "postgresql+asyncpg://healuxa:dev@localhost:5432/notification"
    nats_enabled: bool = False
    identity_introspect_url: str = "http://localhost:8001/v1/auth/introspect"
    # identity-service base URL: service tokens and the contact lookup for email/SMS addresses.
    identity_service_url: str = "http://localhost:8001"
    # Public web origin, for links in messages (password reset).
    site_url: str = "http://localhost:3000"
    service_auth_client_id: str = "healuxa-internal"
    service_auth_client_secret: str = "dev-service-secret-change-me"

    default_locale: str = "en"
    default_timezone: str = "Asia/Dubai"

    # Delivery worker (email/SMS/WhatsApp/push). In-app inbox entries need no worker.
    delivery_worker_enabled: bool = True
    delivery_poll_seconds: float = 2.0
    delivery_batch_size: int = 50
    delivery_max_attempts: int = 5
    delivery_backoff_base_seconds: int = 30
    delivery_backoff_max_seconds: int = 3600

    # Channel drivers: `log` (default — records the attempt, sends nothing), `disabled`, or a real
    # driver (`smtp` for email). Real drivers additionally require ALLOW_REAL_DELIVERY=true so that
    # development and test environments can never send a real message.
    email_driver: str = "log"
    sms_driver: str = "log"
    whatsapp_driver: str = "log"
    push_driver: str = "log"
    allow_real_delivery: bool = False
    # Local development / smoke tests only: the log driver also writes each message (title, body —
    # including reset links) as JSON into this directory. Refused when APP_ENV is production/staging.
    log_driver_capture_dir: str = ""

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""  # checked by the SMTP driver when it is selected
    smtp_from: str = "Healuxa <no-reply@healuxa.ae>"
    smtp_starttls: bool = True

    # Mail server settings managed by a super admin in the admin console (identity-service stores them,
    # password encrypted). When enabled there, they replace the EMAIL_DRIVER above for email. They send
    # real mail only in production/staging or with ALLOW_REAL_DELIVERY=true; EMAIL_DRIVER=disabled
    # still turns email off. MANAGED_EMAIL_ENABLED=false ignores them entirely.
    managed_email_enabled: bool = True
    mail_settings_cache_seconds: float = 60.0

    # Native push (PUSH_DRIVER=native). APNs token auth: the .p8 key's PEM text (newlines may be
    # written as \\n), its key id and the Apple team id. FCM: the service-account JSON.
    apns_key_p8: str = ""
    apns_key_id: str = ""
    apns_team_id: str = ""
    apns_bundle_id: str = "ae.healuxa.app"
    apns_use_sandbox: bool = False
    fcm_service_account_json: str = ""


settings = Settings()
