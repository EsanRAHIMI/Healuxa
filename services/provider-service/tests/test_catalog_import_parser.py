"""Catalogue import file reading: formats, template round trip, header checks and hard limits."""

from __future__ import annotations

import io
import re
import zipfile
from pathlib import Path

import pytest
from openpyxl import Workbook

from import_fixtures import example_catalog, to_csv, to_xlsx, to_zip
from provider_service.domain.catalog_import import parser, template
from provider_service.domain.catalog_import.parser import ImportFileError, parse_file
from provider_service.domain.catalog_import.spec import SHEET_BY_NAME, SHEETS, coerce_row

DOCS = Path(__file__).resolve().parents[3] / "docs" / "catalog-import.md"


def test_xlsx_template_round_trips_with_every_sheet_and_no_rows() -> None:
    parsed = parse_file("template.xlsx", template.workbook())
    assert parsed.errors == []
    assert set(parsed.sheets) == {s.name for s in SHEETS}
    assert parsed.total_rows == 0


def test_csv_template_zip_round_trips() -> None:
    parsed = parse_file("template.zip", template.csv_zip())
    assert parsed.errors == []
    assert set(parsed.sheets) == {s.name for s in SHEETS}


def test_instructions_cover_every_column() -> None:
    documented = {(sheet, column) for sheet, column, *_ in template.instruction_rows() if column}
    assert documented == {(s.name, c.name) for s in SHEETS for c in s.columns}


def test_docs_list_every_sheet_and_column() -> None:
    """docs/catalog-import.md is hand-written; this keeps it in step with the schema."""
    text = DOCS.read_text(encoding="utf-8")
    for sheet in SHEETS:
        assert re.search(rf"^### `{sheet.name}`", text, re.MULTILINE), f"docs miss sheet {sheet.name}"
        for column in sheet.columns:
            assert f"| `{column.name}` |" in text.split(f"### `{sheet.name}`", 1)[1].split("\n### ", 1)[0], (
                f"docs miss {sheet.name}.{column.name}"
            )


def test_example_workbook_reads_rows_with_spreadsheet_row_numbers() -> None:
    parsed = parse_file("catalogue.xlsx", to_xlsx(example_catalog()))
    assert parsed.errors == []
    assert len(parsed.sheets["facilities"]) == 3
    assert parsed.sheets["facilities"][0]["row"] == 2
    assert parsed.sheets["practitioners"][4]["values"]["display_name"] == "Dr. Example 5"


def test_single_csv_takes_its_sheet_from_the_file_name() -> None:
    rows = example_catalog()["facilities"]
    parsed = parse_file("healuxa-facilities.csv", to_csv("facilities", rows))
    assert list(parsed.sheets) == ["facilities"]
    assert parsed.sheets["facilities"][1]["values"]["name"] == "Example Clinic 2"


def test_zip_of_csvs_reads_every_sheet() -> None:
    parsed = parse_file("catalogue.zip", to_zip(example_catalog()))
    assert parsed.errors == []
    assert len(parsed.sheets["offerings"]) == 10


def test_unknown_sheet_and_columns_are_reported() -> None:
    sheets = {"facilities": [{"external_ref": "EX-1"}], "doctors": [{"a": 1}]}
    book = Workbook()
    book.remove(book.active)
    page = book.create_sheet("facilities")
    page.append(["external_ref", "nmae"])
    page.append(["EX-1", "Example"])
    book.create_sheet("doctors").append(["x"])
    buffer = io.BytesIO()
    book.save(buffer)
    del sheets
    parsed = parse_file("bad.xlsx", buffer.getvalue())
    messages = [e["message"] for e in parsed.errors]
    assert any("Unknown sheet 'doctors'" in m for m in messages)
    assert any("Unknown column 'nmae'" in m for m in messages)
    assert any("Required column 'name' is missing" in m for m in messages)


def test_formula_cells_are_rejected_not_evaluated() -> None:
    book = Workbook()
    page = book.active
    page.title = "services"
    page.append(SHEET_BY_NAME["services"].headers)
    page.append(["EX-SV-1", "Example", "consultation", None, None, "=10*3", None])
    buffer = io.BytesIO()
    book.save(buffer)
    parsed = parse_file("formula.xlsx", buffer.getvalue())
    assert parsed.errors[0]["column"] == "duration_minutes"
    assert "Formulas are not accepted" in parsed.errors[0]["message"]


@pytest.mark.parametrize("name", ["catalogue.xlsm", "catalogue.xls", "catalogue.txt", "catalogue.json"])
def test_unsupported_formats_are_rejected(name: str) -> None:
    with pytest.raises(ImportFileError) as exc:
        parse_file(name, b"PK\x03\x04")
    assert exc.value.code == "unsupported_format"


def test_macro_payload_inside_xlsx_is_rejected() -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("xl/vbaProject.bin", b"\x00" * 10)
    with pytest.raises(ImportFileError) as exc:
        parse_file("renamed.xlsx", buffer.getvalue())
    assert exc.value.code == "macros"


def test_file_size_limit() -> None:
    with pytest.raises(ImportFileError) as exc:
        parse_file("big.csv", b"a" * (parser.MAX_FILE_BYTES + 1))
    assert exc.value.code == "too_large"


def test_zip_bomb_is_rejected_before_reading(monkeypatch: pytest.MonkeyPatch) -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("facilities.csv", "external_ref\n" + "0" * (3 * 1024 * 1024))
    with pytest.raises(ImportFileError) as exc:
        parse_file("bomb.zip", buffer.getvalue())
    assert exc.value.code == "archive_too_large"


def test_row_limit_per_sheet(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(parser, "MAX_ROWS_PER_SHEET", 4)
    rows = [{"external_ref": f"EX-{i}", "name": "Example", "category": "consultation", "duration_minutes": 30} for i in range(6)]
    parsed = parse_file("services.csv", to_csv("services", rows))
    assert any("more than 4 rows" in e["message"] for e in parsed.errors)
    assert "services" not in parsed.sheets


def test_total_row_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(parser, "MAX_TOTAL_ROWS", 5)
    parsed = parse_file("catalogue.xlsx", to_xlsx(example_catalog()))
    assert any("more than 5 rows" in e["message"] for e in parsed.errors)


def test_non_utf8_csv_is_reported() -> None:
    parsed = parse_file("facilities.csv", "external_ref,name\nEX-1,Caf\xe9\n".encode("latin-1"))
    assert "UTF-8" in parsed.errors[0]["message"]


def test_coercion_rules() -> None:
    sheet = SHEET_BY_NAME["practitioners"]
    values, errors = coerce_row(
        sheet,
        {
            "external_ref": "EX PR 1",
            "display_name": "Dr. Example",
            "type": "Doctor",
            "specialties": "Dermatology; dermatology",
            "languages": "en; xx",
            "verified": "maybe",
            "license_valid_until": "31/12/2030",
        },
    )
    by_column = dict(errors)
    assert "external_ref" in by_column  # spaces are not allowed in refs
    assert values["type"] == "doctor"
    assert values["specialties"] == ["dermatology"]
    assert "'xx' is not one of" in by_column["languages"]
    assert by_column["verified"] == "must be yes or no"
    assert "YYYY-MM-DD" in by_column["license_valid_until"]
    assert values["content_license"] is False  # default


def test_time_and_weekday_coercion() -> None:
    values, errors = coerce_row(SHEET_BY_NAME["opening_hours"], {"branch_ref": "EX-BR-1", "weekday": "Monday", "open": "9:30", "close": "24:00"})
    assert errors == []
    assert (values["weekday"], values["open"], values["close"]) == (0, 570, 1440)


def test_csv_delimiter_comes_from_the_header_not_the_data() -> None:
    rows = example_catalog()["practitioners"]  # cells such as "en; ar" contain semicolons
    parsed = parse_file("practitioners.csv", to_csv("practitioners", rows))
    assert parsed.errors == []
    assert parsed.sheets["practitioners"][0]["values"]["languages"] == "en; ar"


def test_sheet_with_a_huge_declared_range_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(parser, "MAX_SCANNED_ROWS", 100)
    book = Workbook()
    page = book.active
    page.title = "services"
    page.append(SHEET_BY_NAME["services"].headers)
    page.cell(row=5000, column=1, value="EX-FAR")
    buffer = io.BytesIO()
    book.save(buffer)
    parsed = parse_file("far.xlsx", buffer.getvalue())
    assert any("spans 5000 rows" in e["message"] for e in parsed.errors)


def test_nan_and_ambiguous_commas_are_not_numbers() -> None:
    sheet = SHEET_BY_NAME["offerings"]
    base = {"external_ref": "EX", "service_ref": "S", "practitioner_ref": "P", "branch_ref": "B", "price_type": "fixed"}
    _, errors = coerce_row(sheet, {**base, "professional_fee_minor": "nan"})
    assert dict(errors)["professional_fee_minor"] == "must be a number"
    _, errors = coerce_row(sheet, {**base, "professional_fee_minor": "12,5"})
    assert "professional_fee_minor" in dict(errors)
    values, errors = coerce_row(sheet, {**base, "professional_fee_minor": "50,000"})
    assert errors == [] and values["professional_fee_minor"] == 50000
