"""Read a journey CSV. Rejects anything it would have to guess, with the line number."""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta, timezone
from importlib.resources import files
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .types import Dataset, Deal, Notice, Touch

REQUIRED = ("contact_id", "timestamp", "event")
OPTIONAL = ("channel", "deal_id", "amount", "currency", "utm_source", "utm_medium", "utm_campaign")
EVENTS = ("touch", "lead", "opportunity", "won", "refund")
MAX_ROWS = 200_000
MAX_PROBLEMS = 50
LABEL_LIMIT = 80

# Amounts are read as hundredths. These currencies do not have two decimals.
NOT_TWO_DECIMALS = frozenset(
    [
        "BHD",
        "BIF",
        "CLP",
        "DJF",
        "GNF",
        "IQD",
        "ISK",
        "JOD",
        "JPY",
        "KMF",
        "KRW",
        "KWD",
        "LYD",
        "OMR",
        "PYG",
        "RWF",
        "TND",
        "UGX",
        "UYI",
        "VND",
        "VUV",
        "XAF",
        "XOF",
        "XPF",
    ]
)

_BLANK = " \t\r\n\u00a0\ufeff"
_TIME = re.compile(
    r"(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?"
    r"(Z|[+-]\d{2}:\d{2})?",
    re.ASCII,
)
_AMOUNT = re.compile(r"\d{1,12}(?:\.\d{1,2})?", re.ASCII)
_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_RULES = json.loads(files(__package__).joinpath("channel_rules.json").read_text("utf-8"))


@dataclass(frozen=True, slots=True)
class Problem:
    line: int
    code: str
    message: str

    def __str__(self) -> str:
        return f"Line {self.line}: {self.message}"


class ImportFailed(ValueError):
    def __init__(self, problems: list[Problem]) -> None:
        self.problems = problems
        super().__init__("\n".join(str(p) for p in problems))


class _RowError(Exception):
    def __init__(self, code: str, message: str) -> None:
        self.code = code
        super().__init__(message)


def pseudonym(contact_id: str, key: bytes) -> str:
    """Keyed hash of a contact id. Without the key the id cannot be guessed and checked."""
    return "c_" + hmac.new(key, contact_id.encode(), hashlib.sha256).hexdigest()[:24]


def hash_key() -> bytes:
    configured = os.environ.get("ATTRIBUTION_HASH_KEY", "")
    return configured.encode() if configured else secrets.token_bytes(32)


def derive_channel(source: str, medium: str) -> str:
    for rule in _RULES["rules"]:
        if medium in rule["medium"] and ("*" in rule["source"] or source in rule["source"]):
            return str(rule["channel"])
    return str(_RULES["fallback"])


def parse_time(text: str, assume: ZoneInfo | None = None) -> int:
    match = _TIME.fullmatch(text)
    if not match:
        raise _RowError("bad_timestamp", f"cannot read the time {text!r}. Use 2026-03-01T14:30:00Z")
    year, month, day, hour, minute, second, fraction, offset = match.groups()
    try:
        naive = datetime(  # noqa: DTZ001 - the zone is added just below
            int(year), int(month), int(day), int(hour or 0), int(minute or 0), int(second or 0)
        )
        if offset is None:
            if assume is None:
                raise _RowError(
                    "no_timezone",
                    f"the time {text!r} has no time zone. Add Z or an offset like +01:00",
                )
            aware = naive.replace(tzinfo=assume)
            if aware.astimezone(UTC).astimezone(assume).replace(tzinfo=None) != naive:
                raise _RowError(
                    "bad_timestamp", f"{text!r} does not exist in {assume.key} (clock change)"
                )
        elif offset == "Z":
            aware = naive.replace(tzinfo=UTC)
        else:
            hours, minutes = int(offset[1:3]), int(offset[4:6])
            if hours > 14 or minutes > 59:
                raise ValueError("offset out of range")
            delta = timedelta(hours=hours, minutes=minutes)
            aware = naive.replace(tzinfo=timezone(-delta if offset[0] == "-" else delta))
        whole = (aware - datetime(1970, 1, 1, tzinfo=UTC)) // timedelta(seconds=1)
    except (ValueError, OverflowError) as error:
        raise _RowError("bad_timestamp", f"{text!r} is not a real date and time") from error
    return whole * 1000 + int((fraction or "0").ljust(3, "0")[:3])


def parse_amount(text: str) -> int:
    if text.startswith("-"):
        raise _RowError("bad_amount", f"the amount {text!r} is negative. Use a refund row instead")
    if not _AMOUNT.fullmatch(text):
        raise _RowError(
            "bad_amount",
            f"cannot read the amount {text!r}. Use digits and a dot, for example 1234.50",
        )
    whole, _, cents = text.partition(".")
    return int(whole) * 100 + int(cents.ljust(2, "0") or 0)


def _label(text: str) -> str:
    """Lower-case, one line, no control characters, limited length."""
    text = unicodedata.normalize("NFC", text).lower()
    text = "".join(" " if unicodedata.category(c)[0] in "CZ" else c for c in text)
    return " ".join(p for p in text.split(" ") if p)[:LABEL_LIMIT]


def _lines(text: str) -> tuple[list[tuple[int, list[str]]], str]:
    text = text.removeprefix("\ufeff")
    first = text.split("\n", 1)[0]
    delimiter = ";" if ";" in first and "," not in first else ","
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    rows = []
    try:
        for row in reader:
            if any(cell.strip(_BLANK) for cell in row):
                rows.append((reader.line_num, [cell.strip(_BLANK) for cell in row]))
            if len(rows) > MAX_ROWS + 1:
                raise ImportFailed(
                    [Problem(reader.line_num, "too_many_rows", f"more than {MAX_ROWS} rows")]
                )
    except csv.Error as error:
        message = f"broken CSV quoting ({error})"
        raise ImportFailed([Problem(reader.line_num, "bad_csv", message)]) from error
    return rows, delimiter


def _header(rows: list[tuple[int, list[str]]]) -> list[str]:
    if not rows:
        raise ImportFailed([Problem(1, "empty_file", "the file is empty")])
    line, header = rows[0]
    header = [name.lower() for name in header]
    missing = [name for name in REQUIRED if name not in header]
    if missing:
        names = ", ".join(missing)
        raise ImportFailed([Problem(line, "missing_column", f"missing column: {names}")])
    twice = sorted(n for n, k in Counter(header).items() if k > 1 and n in REQUIRED + OPTIONAL)
    if twice:
        names = ", ".join(twice)
        raise ImportFailed([Problem(line, "repeated_column", f"column appears twice: {names}")])
    return header


def parse_csv(
    text: str, *, assume_timezone: str | None = None, key: bytes | None = None
) -> Dataset:
    """Turn CSV text into a Dataset, or raise ImportFailed listing every problem found."""
    zone = None
    if assume_timezone:
        try:
            zone = ZoneInfo(assume_timezone)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError(f"Unknown time zone {assume_timezone!r}") from error
    key = key or hash_key()
    rows, _ = _lines(text)
    header = _header(rows)

    problems: list[Problem] = []
    notices: Counter[str] = Counter()
    touches: defaultdict[str, set[Touch]] = defaultdict(set)
    leads: dict[str, int] = {}
    opportunities: dict[str, tuple[int, str]] = {}
    won: dict[str, tuple[int, Deal]] = {}
    refunds: list[tuple[int, str, str, int, int]] = []
    currency = ""

    for line, cells in rows[1:]:
        try:
            if len(cells) != len(header):
                raise _RowError(
                    "column_count", f"has {len(cells)} values but the header has {len(header)}"
                )
            row = dict(zip(header, cells, strict=True))
            event = row["event"].lower()
            if event not in EVENTS:
                raise _RowError(
                    "bad_event", f"unknown event {row['event']!r}. Use {', '.join(EVENTS)}"
                )
            if not row["contact_id"]:
                raise _RowError("missing_contact", "contact_id is empty")
            contact = pseudonym(row["contact_id"], key)
            at = parse_time(row["timestamp"], zone)

            if event == "touch":
                touch = _touch(row, at, notices)
                if touch in touches[contact]:
                    notices["duplicate_touch"] += 1
                touches[contact].add(touch)
                continue
            if event == "lead":
                leads[contact] = min(at, leads.get(contact, at))
                continue

            deal_id = row.get("deal_id", "")[:LABEL_LIMIT]
            if not deal_id:
                raise _RowError("missing_deal_id", f"a {event} row needs a deal_id")
            if event == "opportunity":
                known = opportunities.get(deal_id)
                if known and known[1] != contact:
                    raise _RowError("contact_mismatch", f"deal {deal_id!r} has two contacts")
                opportunities[deal_id] = (min(at, known[0]) if known else at, contact)
                continue

            cents = parse_amount(row.get("amount", ""))
            row_currency = row.get("currency", "").upper() or "EUR"
            if not re.fullmatch(r"[A-Z]{3}", row_currency) or row_currency in NOT_TWO_DECIMALS:
                raise _RowError("bad_currency", f"currency {row_currency!r} is not supported")
            if currency and row_currency != currency:
                raise _RowError(
                    "mixed_currency", f"{row_currency} and {currency} in one file. Convert first"
                )
            currency = row_currency
            if event == "won":
                if deal_id in won:
                    raise _RowError("duplicate_deal", f"deal {deal_id!r} is won twice")
                won[deal_id] = (line, Deal(deal_id, contact, at, cents))
            else:
                refunds.append((line, deal_id, contact, at, cents))
        except _RowError as error:
            problems.append(Problem(line, error.code, str(error)))

    # Refunds are applied last because a file does not have to be in time order.
    for line, deal_id, contact, at, cents in refunds:
        if deal_id not in won:
            problems.append(
                Problem(line, "refund_without_deal", f"refund for unknown deal {deal_id!r}")
            )
            continue
        won_line, deal = won[deal_id]
        if deal.contact != contact:
            problems.append(Problem(line, "contact_mismatch", f"deal {deal_id!r} has two contacts"))
        elif at < deal.closed_at:
            problems.append(Problem(line, "refund_before_sale", "the refund is before the sale"))
        elif deal.refund_cents + cents > deal.won_cents:
            problems.append(
                Problem(line, "refund_too_large", f"refunds for {deal_id!r} exceed its amount")
            )
        else:
            won[deal_id] = (won_line, replace(deal, refund_cents=deal.refund_cents + cents))
    for deal_id, (_, contact) in opportunities.items():
        if deal_id in won and won[deal_id][1].contact != contact:
            problems.append(
                Problem(won[deal_id][0], "contact_mismatch", f"deal {deal_id!r} has two contacts")
            )

    if problems:
        problems.sort(key=lambda p: p.line)
        raise ImportFailed(problems[:MAX_PROBLEMS])

    deals = tuple(
        replace(deal, opportunity_at=opportunities[i][0] if i in opportunities else None)
        for i, (_, deal) in sorted(won.items())
    )
    return Dataset(
        touches={c: tuple(sorted(t, key=lambda t: t.sort_key)) for c, t in touches.items()},
        deals=deals,
        lead_at=leads,
        currency=currency or "EUR",
        notices=_notices(notices, header),
    )


def _touch(row: Mapping[str, str], at: int, notices: Counter[str]) -> Touch:
    values = {}
    for name in ("channel", "utm_campaign", "utm_source", "utm_medium"):
        raw = row.get(name, "")
        if _EMAIL.search(raw):
            notices["email_removed"] += 1
            raw = "(email removed)"
        if name in ("utm_source", "utm_medium") and raw != raw.lower():
            notices["utm_upper_case"] += 1
        if name.startswith("utm_") and " " in raw and raw != "(email removed)":
            notices["utm_space"] += 1
        values[name] = _label(raw)
    channel = values["channel"].replace(" ", "_").replace("-", "_")
    if not channel:
        channel = derive_channel(values["utm_source"], values["utm_medium"])
        notices["channel_derived"] += 1
    return Touch(at, channel, values["utm_campaign"], values["utm_source"], values["utm_medium"])


_MESSAGES = {
    "duplicate_touch": "Touch rows that were exact copies and were counted once.",
    "email_removed": "Values that contained an email address. The address was removed.",
    "utm_upper_case": "UTM values with capital letters. They were changed to lower case.",
    "utm_space": "UTM values with spaces. Links with spaces often break.",
    "channel_derived": "Touches with no channel. It was worked out from the UTM values.",
}


def _notices(counts: Counter[str], header: list[str]) -> tuple[Notice, ...]:
    found = [Notice(code, _MESSAGES[code], counts[code]) for code in _MESSAGES if counts[code]]
    extra = sorted(n for n in header if n not in REQUIRED + OPTIONAL)
    if extra:
        names = ", ".join(n[:40] or "(no name)" for n in extra)
        found.append(
            Notice(
                "columns_dropped", f"Columns that are not used were dropped: {names}", len(extra)
            )
        )
    return tuple(found)
