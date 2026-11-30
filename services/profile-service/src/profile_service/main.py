from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from healuxa_py_common.config import PRODUCTION_ENVS
from healuxa_py_common.errors import ApiError, error_response
from healuxa_py_common.events.outbox_mongo import OUTBOX_COLLECTION, MongoOutboxStore
from healuxa_py_common.events.runtime import EventRuntime
from healuxa_py_common.observability.metrics import metrics_payload
from healuxa_py_common.observability.tracing import TraceMiddleware, configure_logging, get_trace_id

from profile_service.api.profiles import router as profiles_router
from profile_service.api.internal import router as internal_router
from profile_service.api.records import close_directory
from profile_service.api.records import router as records_router
from profile_service.config import settings
from profile_service.consumers.user_deleted import build_consumer as build_user_deleted_consumer
from profile_service.domain.records import purge_pending_blobs
from profile_service.infra.crypto import EncryptionUnavailable, RecordCipher
from profile_service.infra.mongo import close_client, ensure_indexes, get_database, ping_database
from profile_service.infra.storage import GridFSRecordStore


def _records_key_ok() -> bool:
    try:
        RecordCipher.from_settings(
            key=settings.records_encryption_key, key_id=settings.records_key_id, retired_keys=settings.records_retired_keys
        )
    except EncryptionUnavailable:
        return False
    return True


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging(settings.service_name, settings.log_level)
    records_key_ok = _records_key_ok()
    if not records_key_ok and settings.app_env.lower() in PRODUCTION_ENVS:
        # Refuse to start rather than run with medical records silently switched off.
        raise RuntimeError("RECORDS_ENCRYPTION_KEY is missing or invalid (base64 of exactly 32 bytes)")
    runtime: EventRuntime | None = None
    if settings.mongodb_uri:
        await ensure_indexes()
        # Finish any record byte deletions interrupted by a crash or restart.
        await purge_pending_blobs(GridFSRecordStore(get_database()))
        if settings.nats_enabled:
            runtime = EventRuntime(nats_url=settings.nats_url, service_name=settings.service_name)
            runtime.add_outbox(MongoOutboxStore(get_database()[OUTBOX_COLLECTION]))
            runtime.add_consumer(build_user_deleted_consumer(runtime.connection))
            await runtime.start()
    try:
        yield
    finally:
        if runtime is not None:
            await runtime.stop()
        await close_directory()
        await close_client()


def create_app() -> FastAPI:
    app = FastAPI(
        title="Healuxa Profile Service",
        version="3.3.0",
        description="Customer profiles per profile.openapi.yaml (MongoDB Atlas)",
        lifespan=lifespan,
    )
    app.add_middleware(TraceMiddleware)
    app.include_router(profiles_router)
    app.include_router(records_router)
    app.include_router(internal_router)

    @app.exception_handler(ApiError)
    async def handle_api_error(request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status,
            content=error_response(
                status=exc.status,
                code=exc.code,
                title=exc.title,
                detail=exc.detail,
                instance=str(request.url.path),
                trace_id=get_trace_id(),
                errors=exc.errors,
            ),
        )

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready")
    async def ready():
        if not settings.mongodb_uri:
            return JSONResponse(
                status_code=503,
                content={"status": "not_ready", "detail": "MONGODB_URI not configured"},
            )
        try:
            await ping_database()
        except Exception as exc:
            return JSONResponse(
                status_code=503,
                content={"status": "not_ready", "detail": str(exc)},
            )
        pending = await MongoOutboxStore(get_database()[OUTBOX_COLLECTION]).pending_count()
        return {"status": "ready", "outbox_pending": pending, "records": "available" if _records_key_ok() else "unavailable"}

    @app.get("/metrics")
    async def metrics() -> Response:
        payload, content_type = metrics_payload()
        return Response(content=payload, media_type=content_type)

    return app


app = create_app()
