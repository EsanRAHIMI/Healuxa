"""The catalogue import template: one declarative schema for every sheet and column.

The parser, the row validator, the downloadable `.xlsx` / `.csv` templates and the instructions sheet
are all generated from `SHEETS`, so the template and the importer cannot drift apart. The human
documentation (`docs/catalog-import.md`) is checked against it by a test.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time
from typing import Any, get_args

from provider_service.domain.schemas import LANGUAGE_TAGS, FacilityType, ProviderType

FACILITY_TYPES: tuple[str, ...] = get_args(FacilityType)
PROVIDER_TYPES: tuple[str, ...] = get_args(ProviderType)
# UAE health regulators: Dubai Health Authority, Department of Health Abu Dhabi, Ministry of Health and Prevention.
LICENCE_AUTHORITIES = ("DHA", "DOH", "MOHAP")
EMIRATES = ("Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah")
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")  # 0 = Monday, as stored
PRICE_TYPES = ("fixed", "from", "on_request")
MODES = ("in_person", "home_visit")
OFFERING_STATUSES = ("active", "draft", "retired")
BRANCH_STATUSES = ("active", "closed")
AFFILIATION_STATUSES = ("active", "ended")
YES = {"yes", "y", "true", "1"}
NO = {"no", "n", "false", "0"}

REF_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$")
CATEGORY_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{1,79}$")
PHONE_PATTERN = re.compile(r"^\+?[0-9 ()-]{6,32}$")
TIME_PATTERN = re.compile(r"^([01]?[0-9]|2[0-3]):([0-5][0-9])$|^(24):(00)$")
MAX_TEXT = 4000


class CellError(ValueError):
    """A cell value that does not satisfy its column's rules; the message is shown to the operator."""


@dataclass(frozen=True)
class Column:
    name: str
    kind: str  # text | ref | enum | bool | int | float | date | time | weekday | list | category | phone | url
    required: bool = False
    help: str = ""
    max_length: int = 200
    choices: tuple[str, ...] = ()
    minimum: float | None = None
    maximum: float | None = None
    default: Any = None
    item_choices: tuple[str, ...] = ()

    def allowed(self) -> str:
        """Short human rule for the instructions sheet and the docs."""
        if self.kind == "enum":
            return " | ".join(self.choices)
        if self.kind == "bool":
            return "yes | no"
        if self.kind == "weekday":
            return " | ".join(WEEKDAYS)
        if self.kind in ("int", "float"):
            low = "" if self.minimum is None else f"{self.minimum:g}"
            high = "" if self.maximum is None else f"{self.maximum:g}"
            return f"number {low}–{high}".strip()
        if self.kind == "date":
            return "YYYY-MM-DD"
        if self.kind == "time":
            return "HH:MM (24h)"
        if self.kind == "list":
            return "; separated" + (f" ({' | '.join(self.item_choices)})" if self.item_choices else "")
        if self.kind == "ref":
            return "letters, digits . _ : / - (max 100)"
        if self.kind == "category":
            return "lowercase slug, e.g. consultation"
        return f"text (max {self.max_length})"


@dataclass(frozen=True)
class Sheet:
    name: str
    help: str
    columns: tuple[Column, ...]
    optional: bool = False
    key: tuple[str, ...] = ("external_ref",)
    by_name: dict[str, Column] = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "by_name", {c.name: c for c in self.columns})

    @property
    def headers(self) -> list[str]:
        return [c.name for c in self.columns]

    @property
    def required(self) -> list[str]:
        return [c.name for c in self.columns if c.required]


def _ref(name: str, help_: str, required: bool = True) -> Column:
    return Column(name, "ref", required=required, help=help_, max_length=100)


_VERIFIED = Column(
    "verified",
    "bool",
    default=False,
    help="yes only after staff checked the licence with the regulator; needs verification_ref. "
    "An import never revokes verification.",
)
_VERIFICATION_REF = Column(
    "verification_ref",
    "text",
    max_length=200,
    help="Where the check is recorded (regulator register entry, ticket or document id). Required when verified = yes.",
)
_CONTENT_LICENSE = Column(
    "content_license",
    "bool",
    default=False,
    help="yes when the facility or practitioner has granted Healuxa the content publication licence "
    "(signed agreement). Required for public listing. An import never withdraws it.",
)

SHEETS: tuple[Sheet, ...] = (
    Sheet(
        "facilities",
        "Clinics, hospitals and centres. One row per licensed facility.",
        (
            _ref("external_ref", "Your stable id for this facility. Re-importing the same id updates it."),
            Column("name", "text", required=True, max_length=200, help="Public name."),
            Column("type", "enum", required=True, choices=FACILITY_TYPES),
            Column("license_authority", "enum", required=True, choices=LICENCE_AUTHORITIES, help="Facility licence regulator."),
            Column("license_number", "text", required=True, max_length=64, help="Facility licence number as issued."),
            Column("description_en", "text", max_length=MAX_TEXT, help="Public description in English."),
            Column("description_ar", "text", max_length=MAX_TEXT, help="Public description in Arabic."),
            Column("website", "url", max_length=300, help="https:// address."),
            Column("phone", "phone", help="International format, e.g. +971 4 000 0000."),
            _CONTENT_LICENSE,
            _VERIFIED,
            _VERIFICATION_REF,
        ),
    ),
    Sheet(
        "branches",
        "Physical locations of a facility. Bookings happen at a branch.",
        (
            _ref("external_ref", "Your stable id for this branch."),
            _ref("facility_ref", "external_ref of the facility (this file or an earlier import)."),
            Column("name", "text", required=True, max_length=200),
            Column("address_line", "text", required=True, max_length=300),
            Column("city", "text", required=True, max_length=100),
            Column("emirate", "enum", choices=EMIRATES),
            Column("country", "text", default="AE", max_length=2, help="ISO country code; default AE."),
            Column("timezone", "text", default="Asia/Dubai", max_length=64, help="IANA zone; default Asia/Dubai."),
            Column("latitude", "float", minimum=-90, maximum=90),
            Column("longitude", "float", minimum=-180, maximum=180),
            Column("phone", "phone"),
            Column("status", "enum", choices=BRANCH_STATUSES, default="active"),
        ),
    ),
    Sheet(
        "opening_hours",
        "Optional. Branch opening hours; a branch listed here has all its hours replaced by these rows.",
        (
            _ref("branch_ref", "external_ref of the branch."),
            Column("weekday", "weekday", required=True),
            Column("open", "time", required=True),
            Column("close", "time", required=True, help="24:00 allowed for midnight."),
        ),
        optional=True,
        key=("branch_ref", "weekday", "open"),
    ),
    Sheet(
        "practitioners",
        "Doctors, therapists and other practitioners. Imported profiles are unclaimed until the practitioner signs up.",
        (
            _ref("external_ref", "Your stable id for this practitioner."),
            Column("display_name", "text", required=True, max_length=160, help="Public name, e.g. Dr. First Last."),
            Column("type", "enum", required=True, choices=PROVIDER_TYPES),
            Column("title", "text", max_length=160, help="Professional title, e.g. Consultant Dermatologist."),
            Column("specialties", "list", required=True, max_length=80, help="1–20 items."),
            Column("languages", "list", required=True, max_length=16, item_choices=tuple(sorted(LANGUAGE_TAGS))),
            Column("bio_en", "text", max_length=MAX_TEXT),
            Column("bio_ar", "text", max_length=MAX_TEXT),
            Column("license_authority", "enum", choices=LICENCE_AUTHORITIES, help="Professional licence regulator. Required when verified = yes."),
            Column("license_number", "text", max_length=64, help="Professional licence number. Required when verified = yes."),
            Column("license_valid_from", "date"),
            Column("license_valid_until", "date", help="Expiry. An expired licence cannot be imported as verified."),
            _CONTENT_LICENSE,
            _VERIFIED,
            _VERIFICATION_REF,
        ),
    ),
    Sheet(
        "services",
        "What can be booked, described once and reused by offerings (name, category, default duration).",
        (
            _ref("external_ref", "Your stable id for this service, used by offerings.service_ref."),
            Column("name", "text", required=True, max_length=200, help="Public service name."),
            Column("category", "category", required=True, max_length=80),
            Column("description_en", "text", max_length=MAX_TEXT),
            Column("description_ar", "text", max_length=MAX_TEXT),
            Column("duration_minutes", "int", required=True, minimum=5, maximum=720),
            Column("mode", "enum", choices=MODES, default="in_person"),
        ),
    ),
    Sheet(
        "offerings",
        "A service delivered by a practitioner at a branch, with its price. This is what customers book.",
        (
            _ref("external_ref", "Your stable id for this offering."),
            _ref("service_ref", "external_ref from the services sheet of this file."),
            _ref("practitioner_ref", "external_ref of the practitioner who delivers it."),
            _ref("branch_ref", "external_ref of the branch where it is delivered."),
            Column("price_type", "enum", required=True, choices=PRICE_TYPES),
            Column(
                "professional_fee_minor",
                "int",
                minimum=0,
                maximum=100_000_000,
                help="AED in fils (1 AED = 100). Required unless price_type = on_request.",
            ),
            Column("facility_fee_minor", "int", minimum=0, maximum=100_000_000, help="AED in fils; default 0. Empty for on_request."),
            Column("duration_minutes", "int", minimum=5, maximum=720, help="Overrides the service's duration."),
            Column("buffer_minutes", "int", minimum=0, maximum=240, default=0),
            Column("status", "enum", choices=OFFERING_STATUSES, default="active"),
        ),
    ),
    Sheet(
        "affiliations",
        "Optional. Practitioner ↔ branch links. Offerings and availability create the link automatically; "
        "use this sheet to add a link without offerings or to end one.",
        (
            _ref("practitioner_ref", "external_ref of the practitioner."),
            _ref("branch_ref", "external_ref of the branch."),
            Column("status", "enum", choices=AFFILIATION_STATUSES, default="active"),
        ),
        optional=True,
        key=("practitioner_ref", "branch_ref"),
    ),
    Sheet(
        "availability",
        "Optional. Weekly working hours of a practitioner at a branch. A practitioner + branch pair listed here "
        "has all its weekly rules replaced by these rows.",
        (
            _ref("practitioner_ref", "external_ref of the practitioner."),
            _ref("branch_ref", "external_ref of the branch."),
            Column("weekday", "weekday", required=True),
            Column("start", "time", required=True),
            Column("end", "time", required=True),
            Column("effective_from", "date", help="Default: the import day."),
            Column("effective_until", "date"),
        ),
        optional=True,
        key=("practitioner_ref", "branch_ref", "weekday", "start"),
    ),
)
SHEET_BY_NAME: dict[str, Sheet] = {s.name: s for s in SHEETS}
# Sheets the parser skips silently (the generated instructions sheet, common readme tabs).
IGNORED_SHEETS = {"instructions", "readme", "read_me"}


def normalise_header(value: Any) -> str:
    text = "" if value is None else str(value)
    text = text.strip().rstrip("*").strip().lower()
    return re.sub(r"[\s-]+", "_", text)


# ── Cell coercion ────────────────────────────────────────────────────────────────────────────


def _text(column: Column, value: Any) -> str:
    text = str(value).strip() if not isinstance(value, float) or not value.is_integer() else str(int(value))
    if len(text) > column.max_length:
        raise CellError(f"must be at most {column.max_length} characters")
    return text


def _bool(column: Column, value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in YES:
        return True
    if text in NO:
        return False
    raise CellError("must be yes or no")


def _number(column: Column, value: Any, *, integer: bool) -> int | float:
    if isinstance(value, bool):
        raise CellError("must be a number")
    if isinstance(value, int | float):
        number = float(value)
    else:
        text = str(value).strip()
        if re.fullmatch(r"-?\d{1,3}(,\d{3})+(\.\d+)?", text):
            text = text.replace(",", "")  # thousands separators only; "12,5" stays an error
        try:
            number = float(text)
        except ValueError as exc:
            raise CellError("must be a number") from exc
    if math.isnan(number) or math.isinf(number):
        raise CellError("must be a number")
    if integer:
        if not number.is_integer():
            raise CellError("must be a whole number")
        number = int(number)
    if column.minimum is not None and number < column.minimum:
        raise CellError(f"must be at least {column.minimum:g}")
    if column.maximum is not None and number > column.maximum:
        raise CellError(f"must be at most {column.maximum:g}")
    return number


def _date(column: Column, value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()[:10]
    try:
        return date.fromisoformat(text)
    except ValueError as exc:
        raise CellError("must be a date as YYYY-MM-DD") from exc


def _time(column: Column, value: Any) -> int:
    """Minutes since midnight (0–1440)."""
    if isinstance(value, time):
        return value.hour * 60 + value.minute
    if isinstance(value, datetime):
        return value.hour * 60 + value.minute
    text = str(value).strip()
    if len(text) == 8 and text.endswith(":00"):  # 09:00:00 from a time-formatted CSV export
        text = text[:5]
    match = TIME_PATTERN.match(text)
    if not match:
        raise CellError("must be a time as HH:MM (24h)")
    hours, minutes = (match.group(1), match.group(2)) if match.group(1) else (match.group(3), match.group(4))
    return int(hours) * 60 + int(minutes)


def _weekday(column: Column, value: Any) -> int:
    text = str(value).strip().lower()[:3]
    if text not in WEEKDAYS:
        raise CellError("must be one of " + ", ".join(WEEKDAYS))
    return WEEKDAYS.index(text)


def _enum(column: Column, value: Any) -> str:
    text = str(value).strip()
    for choice in column.choices:
        if text.lower() == choice.lower():
            return choice
    raise CellError("must be one of " + ", ".join(column.choices))


def _list(column: Column, value: Any) -> list[str]:
    items = [item.strip() for item in re.split(r"[;\n]", str(value)) if item.strip()]
    if not items:
        raise CellError("needs at least one item")
    if len(items) > 20:
        raise CellError("at most 20 items")
    out: list[str] = []
    for item in items:
        item = item.lower()
        if len(item) > column.max_length:
            raise CellError(f"each item must be at most {column.max_length} characters")
        if column.item_choices and item not in column.item_choices:
            raise CellError(f"'{item}' is not one of " + ", ".join(column.item_choices))
        out.append(item)
    return sorted(set(out))


def _pattern(pattern: re.Pattern[str], message: str) -> Callable[[Column, Any], str]:
    def coerce(column: Column, value: Any) -> str:
        text = _text(column, value)
        if not pattern.match(text):
            raise CellError(message)
        return text

    return coerce


def _url(column: Column, value: Any) -> str:
    text = _text(column, value)
    if not re.match(r"^https://[^\s/$.?#].[^\s]*$", text, re.IGNORECASE):
        raise CellError("must be an https:// address")
    return text


_COERCE: dict[str, Callable[[Column, Any], Any]] = {
    "text": _text,
    "ref": _pattern(REF_PATTERN, "must be 1–100 letters, digits or . _ : / - and start with a letter or digit"),
    "category": lambda c, v: _pattern(CATEGORY_PATTERN, "must be a lowercase slug (a-z, 0-9, _ or -)")(c, str(v).strip().lower()),
    "phone": _pattern(PHONE_PATTERN, "must be a phone number such as +971 4 000 0000"),
    "url": _url,
    "enum": _enum,
    "bool": _bool,
    "int": lambda c, v: _number(c, v, integer=True),
    "float": lambda c, v: _number(c, v, integer=False),
    "date": _date,
    "time": _time,
    "weekday": _weekday,
    "list": _list,
}


def is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and value.strip() == "")


def coerce_row(sheet: Sheet, raw: dict[str, Any]) -> tuple[dict[str, Any], list[tuple[str, str]]]:
    """Typed values for every column of ``sheet`` plus (column, message) errors. Blank → default."""
    values: dict[str, Any] = {}
    errors: list[tuple[str, str]] = []
    for column in sheet.columns:
        value = raw.get(column.name)
        if is_blank(value):
            if column.required:
                errors.append((column.name, "is required"))
            values[column.name] = column.default
            continue
        try:
            values[column.name] = _COERCE[column.kind](column, value)
        except CellError as exc:
            errors.append((column.name, str(exc)))
            values[column.name] = None
    return values, errors
