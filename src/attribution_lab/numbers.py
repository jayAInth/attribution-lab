"""Find every number in an answer and check that a tool really returned it.

`unsupported` compares value and unit: 23.4% does not match 23.4 points or 23.4 EUR.
`misplaced` then looks for a real number in a sentence that names only other channels.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from decimal import Decimal
from typing import Any, NamedTuple

LABEL_FIELDS = frozenset(
    [
        "model",
        "model_a",
        "model_b",
        "channel",
        "channels",
        "campaign",
        "deal_id",
        "lowest_model",
        "highest_model",
        "top_channel_by_model",
        "code",
        "label",
    ]
)
_SYMBOLS = {"€": "EUR", "$": "USD", "£": "GBP"}
_WORDS = {
    w: i
    for i, w in enumerate(
        [
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
            "ten",
            "eleven",
            "twelve",
            "thirteen",
            "fourteen",
            "fifteen",
            "sixteen",
            "seventeen",
            "eighteen",
            "nineteen",
            "twenty",
        ],
        2,
    )
}
_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
_NUMBER = re.compile(
    r"(?P<sign>(?<![\w.,])[-+\u2212])?(?P<symbol>[€$£])?\s?"
    r"(?P<value>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
    r"(?:\s?(?P<unit>%|[€$£]|percentage points?\b|points?\b|pp\b|percent\b|(?-i:[A-Z]{3})\b)"
    r"|[\s-]?(?P<days>days?\b)"
    r"|\s?(?P<scaled>(?:k|m|bn|thousand|million|billion|hundred)\b))?",
    re.IGNORECASE,
)
_WORD = re.compile(
    r"\b((?:a|one|two) thirds?|"
    + "|".join(_WORDS)
    + r"|half(?!-life|\slife)|halves|twice|doubled?|tripled?|dozens?"
    r"|hundreds?|thousands?|millions?|billions?|third|quarters? of)\b",
    re.IGNORECASE,
)
_LIST_MARKER = re.compile(r"^\s*\d{1,2}[.)]\s+", re.MULTILINE)
_QUOTED = re.compile(r"`([^`\n]+)`")


class Number(NamedTuple):
    value: Decimal
    unit: str
    text: str

    @property
    def key(self) -> tuple[Decimal, str]:
        """The sign is ignored: "3.1 points lower" and "-3.1 points" are both fine."""
        return (abs(self.value), self.unit)


def extract(text: str) -> list[Number]:
    text = unicodedata.normalize("NFKC", text)
    found: list[Number] = []

    def take_date(match: re.Match[str]) -> str:
        found.append(Number(Decimal(match[0].replace("-", "")), "date", match[0]))
        return " "

    text = _DATE.sub(take_date, text)
    for m in _NUMBER.finditer(text):
        value = Decimal(m["value"].replace(",", ""))
        if m["sign"] in ("-", "\u2212"):
            value = -value
        unit = (m["unit"] or "").lower()
        if m["scaled"]:
            kind = "rounded"
        elif unit in ("%", "percent"):
            kind = "%"
        elif unit.startswith(("point", "percentage", "pp")):
            kind = "points"
        elif m["days"]:
            kind = "days"
        elif unit:
            kind = _SYMBOLS.get(unit, unit.upper())
        else:
            kind = _SYMBOLS.get(m["symbol"] or "", "")
        found.append(Number(value, kind, m[0].strip()))
    for m in _WORD.finditer(text):
        word = m[1].lower()
        if word == "third":
            found.append(Number(Decimal(3), "", m[0]))
        elif word in _WORDS:
            found.append(Number(Decimal(_WORDS[word]), "", m[0]))
        else:
            found.append(Number(Decimal(0), f"word {word}", m[0]))
    return found


def _walk(value: Any, field: str, numbers: set[tuple[Decimal, str]], labels: set[str]) -> None:
    if isinstance(value, dict):
        for key, inner in value.items():
            _walk(inner, field if field in LABEL_FIELDS else str(key), numbers, labels)
    elif isinstance(value, list):
        for inner in value:
            _walk(inner, field, numbers, labels)
    elif isinstance(value, bool) or value is None:
        return
    elif isinstance(value, int):
        numbers.add((Decimal(abs(value)), ""))
    elif isinstance(value, str):
        # Names come from imported data. A campaign called "999 EUR" must not count as evidence.
        if field in LABEL_FIELDS:
            labels.add(value)
        else:
            numbers.update(n.key for n in extract(value))


def unsupported(answer: str, tool_outputs: Iterable[dict[str, Any]]) -> list[str]:
    """Numbers in `answer` that no tool returned. Empty means the answer passes."""
    numbers: set[tuple[Decimal, str]] = set()
    labels: set[str] = set()
    for output in tool_outputs:
        # `channels` is a list of names in one tool and a list of rows in the others.
        for key, value in output.items():
            rows = isinstance(value, list) and value and isinstance(value[0], dict)
            _walk(value, "rows" if rows else key, numbers, labels)
    text = _QUOTED.sub(lambda m: " " if m[1] in labels else m[1], answer)
    text = _LIST_MARKER.sub("", text)
    return [n.text for n in extract(text) if n.key not in numbers]


_SENTENCE = re.compile(r"(?<=[.!?])\s+|\n+")


def _rows(value: Any) -> Iterable[dict[str, Any]]:
    """Every object that belongs to one channel, at any depth."""
    if isinstance(value, dict):
        if isinstance(value.get("channel"), str):
            yield value
        for inner in value.values():
            yield from _rows(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from _rows(inner)


def misplaced(answer: str, tool_outputs: Iterable[dict[str, Any]]) -> list[str]:
    """Numbers that belong to one channel but stand in a sentence that names only others.

    A sentence may go on about the channel of the one before ("That is 15.0% of ..."), so that
    channel counts too. Two numbers swapped inside one sentence still pass.
    """
    owners: dict[tuple[Decimal, str], set[str]] = {}
    shared: set[tuple[Decimal, str]] = set()
    channels: set[str] = set()
    for output in tool_outputs:
        for row in _rows(output):
            channels.add(row["channel"])
            own: set[tuple[Decimal, str]] = set()
            _walk(row, "", own, set())
            for key in own:
                owners.setdefault(key, set()).add(row["channel"])
        # Totals and counts belong to no channel and may stand anywhere.
        if "channel" not in output:
            _walk(
                {k: v for k, v in output.items() if not isinstance(v, (list, dict))},
                "",
                shared,
                set(),
            )
    found = []
    before: set[str] = set()
    for sentence in _SENTENCE.split(answer):
        plain = sentence.lower().replace("_", " ")
        named = {
            c
            for c in channels
            if re.search(rf"\b{re.escape(c.lower().replace('_', ' '))}\b", plain)
        }
        about = named | before
        before = named or before
        if not named:
            continue
        bare = _QUOTED.sub(" ", sentence)
        for number in extract(bare):
            of = owners.get(number.key)
            if number.unit and of and number.key not in shared and not of & about:
                found.append(f"{number.text} belongs to {', '.join(sorted(of))}")
    return found
