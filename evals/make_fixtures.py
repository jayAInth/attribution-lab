"""Write the sample files for the website and the shared Python/TypeScript test results.

uv run python -m evals.make_fixtures
uv run python -m evals.make_fixtures --check   # fail if a file is out of date
"""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path

from attribution_lab import MODELS, attribute, parse_csv
from attribution_lab.synth import SCENARIOS, generate, to_csv

ROOT = Path(__file__).parent.parent
SAMPLES = ROOT / "web" / "public" / "samples"
GOLDEN = ROOT / "fixtures" / "golden"
CONTACTS = 1500
SEED = 7


def messy_csv(seed: int = 3) -> str:
    """Random rows in no order: ties, several deals, refunds, missing stages, odd spellings."""
    rng = random.Random(seed)
    channels = [
        "Email",
        "paid-search",
        "Paid Search",
        "webinar",
        "",
        "größe",
        "\U0001f600x",
        "\uff21",
    ]
    rows = []
    for number in range(120):
        who = f"p{number}"
        for _ in range(rng.randrange(9)):
            medium = rng.choice(["cpc", "Email", "organic", "", "google"])
            source = rng.choice(["Google", "linkedin", "", "news letter"])
            hour = rng.randrange(3)
            when = f"2026-0{rng.randint(1, 4)}-{rng.randint(1, 28):02d}T{hour:02d}:30:00"
            zone = rng.choice(["Z", "+02:00", "-05:30"])
            campaign = rng.choice(["", '"Spring, sale"', "x"])
            rows.append(
                f"{who},{when}{zone},touch,{rng.choice(channels)},,,,{source},{medium},{campaign}"
            )
        if rng.random() < 0.6:
            rows.append(f"{who},2026-02-{rng.randint(1, 28):02d}T00:00:00Z,lead,,,,,,,")
        for deal in range(rng.choice([0, 0, 1, 1, 2, 3])):
            key = f"{who}-{deal}"
            cents = rng.randint(0, 999_999)
            amount = f"{cents // 100}.{cents % 100:02d}"
            if rng.random() < 0.6:
                day = rng.randint(1, 28)
                rows.append(f"{who},2026-03-{day:02d}T00:00:00Z,opportunity,,{key},,,,,")
            rows.append(f"{who},2026-04-{rng.randint(1, 28):02d}T12:00:00Z,won,,{key},{amount},,,,")
            if rng.random() < 0.3:
                part = rng.choice([amount, "0.01" if cents else "0"])
                rows.append(f"{who},2026-05-01T00:00:00Z,refund,,{key},{part},,,,")
    rng.shuffle(rows)
    header = (
        "contact_id,timestamp,event,channel,deal_id,amount,currency,"
        "utm_source,utm_medium,utm_campaign"
    )
    return "\n".join([header, *rows]) + "\n"


def build() -> dict[Path, str]:
    out: dict[Path, str] = {GOLDEN / "messy.csv": messy_csv()}
    index = []
    for spec in SCENARIOS:
        ds, truth = generate(spec, CONTACTS, SEED)
        out[SAMPLES / f"{spec.name}.csv"] = to_csv(ds)
        index.append(
            {
                "id": spec.name,
                "title": spec.title,
                "story": spec.story,
                "contacts": CONTACTS,
                "true_incremental_cents": truth.incremental_cents,
                "true_expected_cents": truth.expected_cents,
                "true_baseline_cents": truth.baseline_cents,
            }
        )
    out[SAMPLES / "index.json"] = json.dumps(index, indent=1) + "\n"

    expected = []
    texts = {p.name: (p, t) for p, t in out.items() if p.suffix == ".csv"}
    for name, (path, text) in texts.items():
        ds = parse_csv(text, key=b"fixture")
        for lookback in (90, 14):
            expected.append(
                {
                    "file": str(path.relative_to(ROOT)),
                    "lookback_days": lookback,
                    "deals": len(ds.deals),
                    "net_cents": ds.net_cents,
                    "notices": {n.code: n.count for n in ds.notices},
                    "models": {m: attribute(ds, m, lookback).channels for m in MODELS},
                }
            )
        print(name, len(ds.deals), "deals")
    out[GOLDEN / "parity.json"] = json.dumps(expected, indent=1, ensure_ascii=False) + "\n"
    return out


def main() -> None:
    files = build()
    if "--check" in sys.argv:
        stale = [str(p) for p, t in files.items() if not p.exists() or p.read_text("utf-8") != t]
        if stale:
            raise SystemExit("Out of date: " + ", ".join(stale))
        print("Fixtures are up to date.")
        return
    for path, text in files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, "utf-8")


if __name__ == "__main__":
    main()
