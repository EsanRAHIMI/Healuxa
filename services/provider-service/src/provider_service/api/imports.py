"""Staff-only catalogue import (provider.openapi.yaml v3.6 `admin` tag, `catalog:import`).

Upload a file (raw request body, the file name in `?filename=`), read the dry-run report, then commit.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy.ext.asyncio import AsyncSession

from provider_service.api.deps import get_db, require_permission
from provider_service.domain.catalog_import import template
from provider_service.domain.catalog_import.jobs import import_job_service, job_view
from provider_service.domain.catalog_import.parser import MAX_FILE_BYTES
from provider_service.domain.catalog_import.spec import SHEET_BY_NAME

IMPORT_PERMISSION = "catalog:import"

router = APIRouter(prefix="/v1/admin/catalog-imports", tags=["admin"])

Db = Annotated[AsyncSession, Depends(get_db)]
Importer = Annotated[Principal, Depends(require_permission(IMPORT_PERMISSION))]

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def _read_body(request: Request) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_FILE_BYTES:
        raise _too_large()
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_FILE_BYTES:
            raise _too_large()
        chunks.append(chunk)
    return b"".join(chunks)


def _too_large() -> ApiError:
    return ApiError(
        status=413,
        code="unprocessable",
        title="Payload too large", detail=f"The file is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB."
    )


@router.get("/template")
async def download_template(
    _: Importer,
    format: Literal["xlsx", "csv"] = "xlsx",
    sheet: str | None = Query(default=None, max_length=32),
) -> Response:
    """The empty template: an .xlsx workbook, a .zip of one .csv per sheet, or one sheet's .csv."""
    if format == "xlsx":
        return Response(template.workbook(), media_type=XLSX, headers=_attachment("healuxa-catalogue-template.xlsx"))
    if sheet is None:
        return Response(template.csv_zip(), media_type="application/zip", headers=_attachment("healuxa-catalogue-template-csv.zip"))
    spec = SHEET_BY_NAME.get(sheet)
    if spec is None:
        raise ApiError(status=404, code="not_found", title="Not found", detail="Unknown sheet")
    return Response(template.sheet_csv(spec), media_type="text/csv; charset=utf-8", headers=_attachment(f"{spec.name}.csv"))


def _attachment(name: str) -> dict[str, str]:
    return {"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"}


@router.post("", status_code=201)
async def upload(
    request: Request,
    db: Db,
    principal: Importer,
    filename: str = Query(min_length=5, max_length=255, pattern=r"^[^/\\\x00]+\.(xlsx|csv|zip|XLSX|CSV|ZIP)$"),
) -> dict:
    """Stores the file's rows and runs the dry run. Nothing in the catalogue changes until commit."""
    content = await _read_body(request)
    job = await import_job_service.create(db, principal, filename, content)
    return job_view(job, with_issues=True)


@router.get("")
async def history(
    db: Db, principal: Importer, limit: Annotated[int, Query(ge=1, le=100)] = 20, cursor: str | None = Query(default=None, max_length=512)
) -> dict:
    rows, next_cursor, has_more = await import_job_service.history(db, principal, limit=limit, cursor=cursor)
    return {"data": [job_view(j, with_issues=False) for j in rows], "page": {"next_cursor": next_cursor, "limit": limit, "has_more": has_more}}


@router.get("/{job_id}")
async def get_job(job_id: str, db: Db, principal: Importer) -> dict:
    return job_view(await import_job_service.get(db, principal, job_id), with_issues=True)


@router.post("/{job_id}/commit")
async def commit(job_id: str, db: Db, principal: Importer) -> dict:
    """Applies the job in one transaction. 422 when the rows no longer validate; the job then holds the new report."""
    job = await import_job_service.commit(db, principal, job_id)
    if job.status != "committed":
        raise ApiError(
            status=422,
            code="unprocessable",
            title="Unprocessable",
            detail="The catalogue changed since the dry run, so nothing was written. Open the import to see the new report.",
        )
    return job_view(job, with_issues=True)
