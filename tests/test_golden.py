"""The same files are tested by web/src/lib/golden.test.ts."""

import json
from pathlib import Path

import pytest

from attribution_lab import ImportFailed, attribute, parse_csv

ROOT = Path(__file__).parent.parent
GOLDEN = ROOT / "fixtures" / "golden"


def cases(name):
    items = json.loads((GOLDEN / name).read_text("utf-8"))["cases"]
    return [pytest.param(c, id=c["name"]) for c in items]


@pytest.mark.parametrize("case", cases("hand_cases.json"))
def test_hand_worked_results(case):
    ds = parse_csv(case["csv"])
    for model, expected in case["expected"].items():
        got = attribute(ds, model, case["lookback_days"]).channels
        assert {k: v for k, v in got.items() if v} == expected, model


@pytest.mark.parametrize("case", cases("invalid_cases.json"))
def test_bad_files_are_refused_with_line_and_code(case):
    with pytest.raises(ImportFailed) as failure:
        parse_csv(case["csv"])
    assert [[p.line, p.code] for p in failure.value.problems] == case["problems"]


@pytest.mark.parametrize("entry", json.loads((GOLDEN / "parity.json").read_text("utf-8")))
def test_saved_results(entry):
    ds = parse_csv((ROOT / entry["file"]).read_text("utf-8"))
    assert len(ds.deals) == entry["deals"]
    assert {n.code: n.count for n in ds.notices} == entry["notices"]
    for model, expected in entry["models"].items():
        result = attribute(ds, model, entry["lookback_days"])
        assert result.channels == expected
        assert result.total_cents == entry["net_cents"]
