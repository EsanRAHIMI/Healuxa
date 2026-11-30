"""Downloadable templates generated from `spec.SHEETS` (headers only: the template holds no catalogue data)."""

from __future__ import annotations

import csv
import io
import zipfile

from provider_service.domain.catalog_import.spec import SHEETS, WEEKDAYS, Sheet

INSTRUCTIONS_HEADERS = ("sheet", "column", "required", "allowed values", "notes")


def instruction_rows() -> list[tuple[str, str, str, str, str]]:
    rows: list[tuple[str, str, str, str, str]] = []
    for sheet in SHEETS:
        rows.append((sheet.name, "", "optional sheet" if sheet.optional else "sheet", "", sheet.help))
        for column in sheet.columns:
            notes = column.help
            if column.default not in (None, False):
                notes = (notes + " " if notes else "") + f"Default: {column.default}."
            rows.append((sheet.name, column.name, "yes" if column.required else "", column.allowed(), notes))
    return rows


def _csv_bytes(headers, rows=()) -> bytes:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(headers)
    writer.writerows(rows)
    # BOM so Excel opens Arabic text as UTF-8.
    return ("﻿" + buffer.getvalue()).encode("utf-8")


def sheet_csv(sheet: Sheet) -> bytes:
    return _csv_bytes(sheet.headers)


def csv_zip() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("instructions.csv", _csv_bytes(INSTRUCTIONS_HEADERS, instruction_rows()))
        for sheet in SHEETS:
            archive.writestr(f"{sheet.name}.csv", sheet_csv(sheet))
    return buffer.getvalue()


def workbook() -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    book = Workbook()
    guide = book.active
    guide.title = "instructions"
    guide.append(INSTRUCTIONS_HEADERS)
    for row in instruction_rows():
        guide.append(row)
    for cell in guide[1]:
        cell.font = Font(bold=True)
    for letter, width in zip("ABCDE", (16, 26, 14, 40, 90), strict=True):
        guide.column_dimensions[letter].width = width
    for row in guide.iter_rows(min_row=2):
        row[4].alignment = Alignment(wrap_text=True, vertical="top")
        if not row[1].value:
            for cell in row:
                cell.font = Font(bold=True)

    required_fill = PatternFill("solid", fgColor="FFE8D5")
    for sheet in SHEETS:
        page = book.create_sheet(sheet.name)
        page.append(sheet.headers)
        page.freeze_panes = "A2"
        for index, column in enumerate(sheet.columns, start=1):
            cell = page.cell(row=1, column=index)
            cell.font = Font(bold=True)
            if column.required:
                cell.fill = required_fill
            letter = cell.column_letter
            page.column_dimensions[letter].width = max(14, min(40, len(column.name) + 6))
            choices = column.choices or (("yes", "no") if column.kind == "bool" else ())
            if column.kind == "weekday":
                choices = WEEKDAYS
            if choices and len(",".join(choices)) < 250:
                validation = DataValidation(type="list", formula1='"' + ",".join(choices) + '"', allow_blank=True)
                validation.error = "Choose a value from the list."
                validation.add(f"{letter}2:{letter}5001")
                page.add_data_validation(validation)
            if column.kind in ("text", "ref", "phone"):
                # Keep licence numbers, phone numbers and ids as text so Excel does not reformat them.
                for row in range(2, 202):
                    page.cell(row=row, column=index).number_format = "@"
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()
