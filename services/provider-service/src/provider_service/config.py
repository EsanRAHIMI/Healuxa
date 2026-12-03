from pydantic_settings import SettingsConfigDict

from healuxa_py_common.config import ServiceSettings


class Settings(ServiceSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "provider-service"
    database_url: str = "postgresql+asyncpg://healuxa:dev@localhost:5432/provider"
    nats_enabled: bool = False
    identity_introspect_url: str = "http://localhost:8001/v1/auth/introspect"
    service_auth_client_id: str = "healuxa-internal"
    service_auth_client_secret: str = "dev-service-secret-change-me"
    supported_currencies: list[str] = ["AED"]
    # Version of the content publication licence profile owners accept (see legal/content-licence).
    # Bump it when the licence text changes; owners then re-accept via PATCH accept_content_license.
    content_license_version: str = "2026-11-01"
    # Public directory lookups run in this tenant when the caller is anonymous.
    public_tenant: str = "healuxa-dubai"
    # Outbound service calls (service token from identity-service): staff names and invitation e-mails.
    identity_service_url: str = "http://localhost:8001"
    identity_service_token_url: str = "http://localhost:8001/v1/auth/service-token"
    notification_service_url: str = "http://localhost:8022"
    #: test runs and local stacks without the other services can turn outbound calls off
    outbound_enabled: bool = True


settings = Settings()
