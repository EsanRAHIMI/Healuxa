"""Import jobs: upload → dry run (report stored) → commit (same code path, one transaction)."""

from __future__ import annotations

import asyncio
import hashlib
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.domain.access import conflict, not_found
from provider_service.domain.catalog_import.importer import CatalogImporter, Report
from provider_service.domain.catalog_import.parser import ImportFileError, parse_file
from provider_service.domain.pagination import decode_cursor, encode_cursor
from provider_service.infra.models import CatalogImportJob

log = logging.getLogger(__name__)

# A dry-run report describes the catalogue as it was; after this long, upload the file again.
COMMIT_WINDOW = timedelta(hours=24)


def _now() -> datetime:
    return datetime.now(UTC)


def job_view(job: CatalogImportJob, *, with_issues: bool) -> dict[str, Any]:
    summary = job.summary or {}
    view: dict[str, Any] = {
        "id": job.id,
        "filename": job.filename,
        "file_format": job.file_format,
        "file_size": job.file_size,
        "file_sha256": job.file_sha256,
        "status": job.status,
        "row_count": summary.get("row_count", 0),
        "error_count": job.error_count,
        "warning_count": summary.get("warning_count", 0),
        "sheets": summary.get("sheets", {}),
        "created_by": job.created_by,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "committed_by": job.committed_by,
        "committed_at": job.committed_at.isoformat() if job.committed_at else None,
        "commit_deadline": (job.created_at + COMMIT_WINDOW).isoformat() if job.created_at and job.status == "validated" else None,
    }
    if with_issues:
        view["issues"] = job.errors or []
    return view


def _store_report(job: CatalogImportJob, report: Report, file_issues: list[dict[str, Any]], row_count: int) -> None:
    issues = [{"severity": "error", **issue} for issue in file_issues] + report.issues
    job.errors = issues
    job.error_count = report.error_count + len(file_issues)
    job.summary = {"sheets": report.summary, "row_count": row_count, "warning_count": report.warning_count}


class ImportJobService:
    async def create(self, db: AsyncSession, principal: Principal, filename: str, content: bytes) -> CatalogImportJob:
        """Parses and dry-runs the file; nothing in the catalogue changes. Raises 422 for unreadable files."""
        try:
            parsed = await asyncio.to_thread(parse_file, filename, content)
        except ImportFileError as exc:
            raise ApiError(
                status=422,
                code="unprocessable",
                title="Unprocessable",
                detail=exc.message,
                errors=[{"field": "file", "code": exc.code, "message": exc.message}],
            ) from exc
        job = CatalogImportJob(
            id=str(ULID()),
            tenant_id=principal.tenant_id,
            created_by=principal.user_id,
            filename=filename[:255],
            file_format=filename.rsplit(".", 1)[-1].lower(),
            file_sha256=hashlib.sha256(content).hexdigest(),
            file_size=len(content),
            status="invalid",
            rows=parsed.sheets,
        )
        db.add(job)
        await db.flush()
        report = await self._run(db, principal, job, keep=False)
        _store_report(job, report, parsed.errors, parsed.total_rows)
        job.status = "validated" if job.error_count == 0 else "invalid"
        await db.commit()
        await db.refresh(job)
        return job

    async def commit(self, db: AsyncSession, principal: Principal, job_id: str) -> CatalogImportJob:
        job = await db.scalar(
            select(CatalogImportJob)
            .where(CatalogImportJob.id == job_id, CatalogImportJob.tenant_id == principal.tenant_id)
            .with_for_update()
        )
        if job is None:
            raise not_found("Import job")
        if job.status == "committed":
            raise conflict("This import was already committed")
        if job.status != "validated":
            raise conflict("Only an import whose dry run passed can be committed; fix the file and upload it again")
        if job.created_at + COMMIT_WINDOW < _now():
            raise conflict("This dry run is older than 24 hours; upload the file again")
        report = await self._run(db, principal, job, keep=True)
        if report.crashed:
            # Not the file's fault (e.g. a deadlock): keep the job committable and let staff retry.
            await db.rollback()
            raise ApiError(
                status=503, code="service_unavailable", title="Service unavailable", detail="The import could not finish; nothing was written. Try again."
            )
        if report.ok:
            _store_report(job, report, [], job.summary.get("row_count", 0))
            job.status = "committed"
            job.committed_by = principal.user_id
            job.committed_at = _now()
            await db.commit()
        else:
            # The catalogue changed since the dry run (or another import ran first): nothing was written.
            _store_report(job, report, [], job.summary.get("row_count", 0))
            job.status = "failed"
            await db.commit()
        await db.refresh(job)
        return job

    async def _run(self, db: AsyncSession, principal: Principal, job: CatalogImportJob, *, keep: bool) -> Report:
        """Runs the import in a savepoint: rolled back for a dry run or on any error, kept on success."""
        savepoint = await db.begin_nested()
        try:
            report = await CatalogImporter(db, principal, job.id, job.rows or {}, lock_rows=keep).run()
        except IntegrityError as exc:
            # A uniqueness rule the row checks do not cover (e.g. two facilities swapping licences).
            await savepoint.rollback()
            report = Report()
            constraint = getattr(getattr(exc.orig, "__cause__", None), "constraint_name", None) or "a uniqueness rule"
            report.error(None, None, None, f"The file conflicts with existing data ({constraint}); nothing was written.")
            return report
        except Exception:
            await savepoint.rollback()
            log.exception("catalog import %s crashed", job.id)
            report = Report()
            report.crashed = True
            report.error(None, None, None, "The import stopped on an unexpected error; nothing was written. Contact engineering.")
            return report
        if keep and report.ok:
            await savepoint.commit()
        else:
            await savepoint.rollback()
        return report

    async def get(self, db: AsyncSession, principal: Principal, job_id: str) -> CatalogImportJob:
        job = await db.scalar(
            select(CatalogImportJob).where(CatalogImportJob.id == job_id, CatalogImportJob.tenant_id == principal.tenant_id)
        )
        if job is None:
            raise not_found("Import job")
        return job

    async def history(
        self, db: AsyncSession, principal: Principal, *, limit: int, cursor: str | None
    ) -> tuple[list[CatalogImportJob], str | None, bool]:
        stmt = select(CatalogImportJob).where(CatalogImportJob.tenant_id == principal.tenant_id)
        if cursor:
            created_at, last_id = decode_cursor(cursor)
            stmt = stmt.where(
                or_(
                    CatalogImportJob.created_at < created_at,
                    and_(CatalogImportJob.created_at == created_at, CatalogImportJob.id < last_id),
                )
            )
        rows = list(
            (await db.scalars(stmt.order_by(CatalogImportJob.created_at.desc(), CatalogImportJob.id.desc()).limit(limit + 1))).all()
        )
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = encode_cursor(created_at=rows[-1].created_at, resource_id=rows[-1].id) if has_more else None
        return rows, next_cursor, has_more


import_job_service = ImportJobService()
