"""Safe reading of an uploaded catalogue file into plain rows.

Accepted: one `.xlsx` workbook (one sheet per entity), one `.csv` (the file name names the sheet, e.g.
`facilities.csv`), or a `.zip` of such CSV files. Nothing in the file is executed or evaluated:

- `.xlsx` is opened with openpyxl in read-only mode with external links disabled; macro-enabled
  workbooks and any cell holding a formula are rejected, so no cached formula result is trusted.
- Archives (xlsx and zip) are checked before opening: entry count, total uncompressed size and
  compression ratio are bounded (zip-bomb guard).
- Byte size, rows per sheet, total rows, columns and cell length are all capped.

The output is JSON-safe (str / int / float / bool / ISO date strings) so it can be stored on the job
and validated again at commit time without the original file.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import PurePosixPath
from typing import Any

from provider_service.domain.catalog_import.spec import IGNORED_SHEETS, SHEET_BY_NAME, is_blank, normalise_header

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 60 * 1024 * 1024
MAX_COMPRESSION_RATIO = 200
MAX_ARCHIVE_ENTRIES = 500
MAX_ROWS_PER_SHEET = 5_000
MAX_TOTAL_ROWS = 20_000
MAX_COLUMNS = 40
# Rows read per sheet including blank ones (spreadsheets often carry formatted empty rows).
MAX_SCANNED_ROWS = 50_000
MAX_CELL_CHARS = 4_000
FORMATS = ("xlsx", "csv", "zip")


class ImportFileError(Exception):
    """The file as a whole cannot be read; ``code`` is stable for clients, the message is for people."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class ParsedFile:
    # sheet name → list of {"row": spreadsheet row number, "values": {column: raw value}}
    sheets: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    # file-level problems found while reading (unknown sheet or column, formulas, limits)
    errors: list[dict[str, Any]] = field(default_factory=list)

    @property
    def total_rows(self) -> int:
        return sum(len(rows) for rows in self.sheets.values())


def detect_format(filename: str) -> str:
    suffix = PurePosixPath(filename.lower()).suffix.lstrip(".")
    if suffix in ("xlsm", "xltm", "xlsb", "xls"):
        raise ImportFileError("unsupported_format", "Only .xlsx, .csv or .zip files are accepted (no macro-enabled or legacy Excel files).")
    if suffix not in FORMATS:
        raise ImportFileError("unsupported_format", "Upload an .xlsx workbook, a .csv file or a .zip of .csv files.")
    return suffix


def parse_file(filename: str, content: bytes) -> ParsedFile:
    if len(content) > MAX_FILE_BYTES:
        raise ImportFileError("too_large", f"The file is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB.")
    if not content:
        raise ImportFileError("empty", "The file is empty.")
    fmt = detect_format(filename)
    parsed = ParsedFile()
    if fmt == "xlsx":
        _read_xlsx(content, parsed)
    elif fmt == "csv":
        _read_csv(_sheet_from_filename(filename), content, parsed)
    else:
        _read_zip(content, parsed)
    if not parsed.sheets and not parsed.errors:
        raise ImportFileError("no_sheets", "No catalogue sheet was found. Use the sheet names from the template.")
    return parsed


# ── Archives ─────────────────────────────────────────────────────────────────────────────────


def _check_archive(archive: zipfile.ZipFile) -> list[zipfile.ZipInfo]:
    entries = archive.infolist()
    if len(entries) > MAX_ARCHIVE_ENTRIES:
        raise ImportFileError("archive_too_large", "The archive has too many entries.")
    total = 0
    for entry in entries:
        total += entry.file_size
        if entry.compress_size and entry.file_size / entry.compress_size > MAX_COMPRESSION_RATIO and entry.file_size > 1024 * 1024:
            raise ImportFileError("archive_too_large", "The archive is compressed suspiciously well and was rejected.")
        if entry.flag_bits & 0x1:
            raise ImportFileError("encrypted", "Password-protected files are not accepted.")
    if total > MAX_UNCOMPRESSED_BYTES:
        raise ImportFileError("archive_too_large", "The file expands to more than the allowed size.")
    return entries


def _open_zip(content: bytes) -> zipfile.ZipFile:
    try:
        return zipfile.ZipFile(io.BytesIO(content))
    except (zipfile.BadZipFile, ValueError) as exc:
        raise ImportFileError("unreadable", "The file is not a valid .xlsx or .zip archive.") from exc


def _read_zip(content: bytes, parsed: ParsedFile) -> None:
    with _open_zip(content) as archive:
        for entry in _check_archive(archive):
            path = PurePosixPath(entry.filename)
            if entry.is_dir() or path.name.startswith(".") or "__MACOSX" in path.parts:
                continue
            if path.suffix.lower() != ".csv":
                parsed.errors.append(_file_error(f"{path.name} is not a .csv file and was ignored."))
                continue
            sheet_name = _sheet_from_filename(path.name)
            if sheet_name in IGNORED_SHEETS:
                continue
            with archive.open(entry) as handle:
                data = handle.read(MAX_FILE_BYTES * 4 + 1)
            _read_csv(sheet_name, data, parsed)


def _read_xlsx(content: bytes, parsed: ParsedFile) -> None:
    with _open_zip(content) as archive:
        names = {e.filename for e in _check_archive(archive)}
    if any(name.lower().endswith("vbaproject.bin") for name in names):
        raise ImportFileError("macros", "Macro-enabled workbooks are not accepted. Save as a plain .xlsx.")
    from openpyxl import load_workbook

    try:
        workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=False, keep_links=False, keep_vba=False)
    except Exception as exc:  # openpyxl raises many types for malformed files
        raise ImportFileError("unreadable", "The workbook could not be read. Save it again as .xlsx.") from exc
    try:
        for worksheet in workbook.worksheets:
            sheet_name = normalise_header(worksheet.title)
            if sheet_name in IGNORED_SHEETS:
                continue
            # Bound the sheet before reading: read-only openpyxl pads to the declared dimension, so a tiny
            # file can claim a million rows or columns.
            declared_rows = worksheet.max_row or 0
            if declared_rows > MAX_SCANNED_ROWS:
                parsed.errors.append(
                    _file_error(f"Sheet '{worksheet.title}' spans {declared_rows} rows. Delete the empty rows below the data, or split the file.", sheet=sheet_name)
                )
                continue
            rows = worksheet.iter_rows(values_only=True, max_col=MAX_COLUMNS + 1, max_row=MAX_SCANNED_ROWS)
            _collect(sheet_name, rows, parsed, source=worksheet.title)
    finally:
        workbook.close()


# ── CSV ──────────────────────────────────────────────────────────────────────────────────────


def _sheet_from_filename(filename: str) -> str:
    stem = normalise_header(PurePosixPath(filename).stem)
    for name in sorted(SHEET_BY_NAME, key=len, reverse=True):
        if stem == name or stem.endswith("_" + name):
            return name
    return stem


def _read_csv(sheet_name: str, content: bytes, parsed: ParsedFile) -> None:
    if len(content) > MAX_FILE_BYTES * 4:
        raise ImportFileError("too_large", "A CSV file in the upload is too large.")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        parsed.errors.append(_file_error(f"{sheet_name}: the CSV must be saved as UTF-8.", sheet=sheet_name))
        return
    if "\x00" in text:
        parsed.errors.append(_file_error(f"{sheet_name}: the CSV contains binary data.", sheet=sheet_name))
        return
    # The delimiter comes from the header line only (data cells such as "en; ar" or O'Brien must not
    # steer it); quoting is always the standard double quote.
    header = text.split("\n", 1)[0]
    delimiter = max((",", ";", "\t"), key=header.count) if any(d in header for d in ",;\t") else ","
    csv.field_size_limit(MAX_CELL_CHARS * 2)
    try:
        _collect(sheet_name, csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, quotechar='"'), parsed, source=sheet_name)
    except csv.Error as exc:
        parsed.errors.append(_file_error(f"{sheet_name}: the CSV is malformed ({exc}).", sheet=sheet_name))


# ── Shared row collection ────────────────────────────────────────────────────────────────────


def _file_error(message: str, *, sheet: str | None = None, row: int | None = None, column: str | None = None) -> dict[str, Any]:
    return {"sheet": sheet, "row": row, "column": column, "message": message}


def _json_safe(value: Any) -> Any:
    if isinstance(value, datetime):
        if value.time() == time(0):
            return value.date().isoformat()
        if value.date() == date(1899, 12, 30):  # Excel's epoch: a time-only cell
            return value.strftime("%H:%M")
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str | int | float | bool) or value is None:
        return value
    return str(value)


_FORMULA = re.compile(r"^\s*=")


def _collect(sheet_name: str, rows, parsed: ParsedFile, *, source: str) -> None:
    sheet = SHEET_BY_NAME.get(sheet_name)
    if sheet is None:
        parsed.errors.append(
            _file_error(f"Unknown sheet '{source}'. Expected one of: {', '.join(SHEET_BY_NAME)}.", sheet=source)
        )
        return
    if sheet_name in parsed.sheets:
        parsed.errors.append(_file_error(f"Sheet '{sheet_name}' appears more than once.", sheet=sheet_name))
        return

    headers: list[str] | None = None
    out: list[dict[str, Any]] = []
    for row_number, row in enumerate(rows, start=1):
        cells = list(row or ())
        if headers is None:
            if all(is_blank(c) for c in cells):
                continue  # leading empty rows before the header
            headers = [normalise_header(c) for c in cells[:MAX_COLUMNS + 1]]
            while headers and headers[-1] == "":
                headers.pop()
            if len(headers) > MAX_COLUMNS:
                parsed.errors.append(_file_error(f"Too many columns (max {MAX_COLUMNS}).", sheet=sheet_name, row=row_number))
                return
            problems = _header_problems(sheet_name, headers, row_number)
            if problems:
                parsed.errors.extend(problems)
                return
            continue
        if all(is_blank(c) for c in cells):
            continue
        if len(out) >= MAX_ROWS_PER_SHEET:
            parsed.errors.append(
                _file_error(f"Sheet '{sheet_name}' has more than {MAX_ROWS_PER_SHEET} rows. Split the file.", sheet=sheet_name)
            )
            return
        if parsed.total_rows + len(out) >= MAX_TOTAL_ROWS:
            parsed.errors.append(_file_error(f"The file has more than {MAX_TOTAL_ROWS} rows. Split the file.", sheet=sheet_name))
            return
        values: dict[str, Any] = {}
        for index, header in enumerate(headers):
            raw = cells[index] if index < len(cells) else None
            if header == "" or is_blank(raw):
                continue
            if isinstance(raw, str):
                if _FORMULA.match(raw):
                    parsed.errors.append(
                        _file_error("Formulas are not accepted; paste the value instead.", sheet=sheet_name, row=row_number, column=header)
                    )
                    continue
                if len(raw) > MAX_CELL_CHARS:
                    parsed.errors.append(
                        _file_error(f"Cell is longer than {MAX_CELL_CHARS} characters.", sheet=sheet_name, row=row_number, column=header)
                    )
                    continue
            values[header] = _json_safe(raw)
        extra = [c for c in cells[len(headers):] if not is_blank(c)]
        if extra:
            parsed.errors.append(_file_error("Values found to the right of the last column header.", sheet=sheet_name, row=row_number))
        out.append({"row": row_number, "values": values})
    if headers is None:
        parsed.errors.append(_file_error(f"Sheet '{sheet_name}' has no header row.", sheet=sheet_name))
        return
    parsed.sheets[sheet_name] = out


def _header_problems(sheet_name: str, headers: list[str], row_number: int) -> list[dict[str, Any]]:
    sheet = SHEET_BY_NAME[sheet_name]
    problems: list[dict[str, Any]] = []
    seen: set[str] = set()
    for header in headers:
        if header == "":
            continue
        if header in seen:
            problems.append(_file_error(f"Column '{header}' appears twice.", sheet=sheet_name, row=row_number, column=header))
        seen.add(header)
        if header not in sheet.by_name:
            problems.append(
                _file_error(
                    f"Unknown column '{header}'. Allowed: {', '.join(sheet.headers)}.", sheet=sheet_name, row=row_number, column=header
                )
            )
    for required in sheet.required:
        if required not in seen:
            problems.append(_file_error(f"Required column '{required}' is missing.", sheet=sheet_name, row=row_number, column=required))
    return problems
