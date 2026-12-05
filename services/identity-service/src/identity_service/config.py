from pydantic_settings import BaseSettings, SettingsConfigDict

from healuxa_py_common.config import ServiceSettings


class Settings(ServiceSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "identity-service"
    database_url: str = "postgresql+asyncpg://healuxa:dev@localhost:5432/identity"
    jwt_private_key_pem: str | None = None
    jwt_access_ttl: int = 900
    jwt_refresh_ttl: int = 2592000
    jwt_issuer: str = "https://api.healuxa.com"
    argon2_memory_cost: int = 65536
    argon2_time_cost: int = 3
    argon2_parallelism: int = 4
    password_pepper: str = "dev-pepper-change-me"
    mfa_issuer: str = "Healuxa"
    mfa_encryption_key: str = "dev-mfa-key-32bytes-long!!!!!!"
    otp_ttl: int = 300
    login_max_attempts: int = 5
    lockout_seconds: int = 900
    nats_enabled: bool = False
    # Password reset (POST /v1/auth/password-reset). Tokens are single use and expire quickly; requests
    # are rate limited per identifier and per client IP (fixed windows in Redis).
    password_reset_ttl_seconds: int = 1800
    password_reset_window_seconds: int = 3600
    password_reset_max_per_identifier: int = 5
    password_reset_max_per_ip: int = 20
    # E-mail verification (POST /v1/auth/email-verification): single-use link, rate limited per account.
    email_verification_ttl_seconds: int = 86400
    email_verification_window_seconds: int = 3600
    email_verification_max_per_user: int = 5
    # notification-service delivers the reset e-mail (POST /v1/notifications/send, service token).
    notification_service_url: str = "http://localhost:8022"
    service_auth_client_id: str = "healuxa-internal"
    service_auth_client_secret: str = "dev-service-secret-change-me"
    # Comma-separated e-mails of the system's super admins. When it lists e-mails, the superadmin role is
    # given to exactly these accounts at start-up (and taken from anyone else). Unset or empty: unchanged.
    superadmin_emails: str | None = None


settings = Settings()
