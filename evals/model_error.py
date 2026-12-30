"""How far is each model from the known truth? Many random data sets per scenario.

    uv run python -m evals.model_error            # 200 data sets per scenario
    uv run python -m evals.model_error --check    # fail if saved results are out of date

Error = half the sum of absolute differences between the model's channel shares and the true
incremental shares. It is the share of credit, in percentage points, that sits on the wrong
channel. 0 is perfect.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import statistics
from pathlib import Path
from typing import Any

from attribution_lab import MODELS, attribute
from attribution_lab.synth import SCENARIOS, Scenario, generate
from attribution_lab.types import UNATTRIBUTED

OUT = Path(__file__).parent / "results" / "model_error.json"
CONTACTS = 2000
EQUAL = "equal_split"


def interval(values: list[float], seed: int = 1, draws: int = 1000) -> list[float]:
    """95% bootstrap interval for the mean."""
    rng = random.Random(seed)
    n = len(values)
    means = sorted(math.fsum(rng.choices(values, k=n)) / n for _ in range(draws))
    return [round(means[int(draws * 0.025)], 2), round(means[int(draws * 0.975) - 1], 2)]


def _errors(spec: Scenario, seed: int) -> tuple[dict[str, float], float, float]:
    ds, truth = generate(spec, CONTACTS, seed)
    shares = truth.shares()
    errors: dict[str, float] = {}
    credited = 0
    for model in MODELS:
        channels = {k: v for k, v in attribute(ds, model).channels.items() if k != UNATTRIBUTED}
        credited = sum(channels.values())
        if shares:
            errors[model] = 50 * math.fsum(
                abs(channels.get(c, 0) / credited - s) for c, s in shares.items()
            )
    if shares:
        errors[EQUAL] = 50 * math.fsum(abs(1 / len(shares) - s) for s in shares.values())
    caused = truth.expected_cents - truth.baseline_cents
    return errors, credited / ds.net_cents * 100, caused / truth.expected_cents * 100


def run(seeds: int) -> dict[str, Any]:
    out: dict[str, Any] = {
        "description": "Synthetic data. Error in percentage points of credit on the wrong channel.",
        "contacts_per_data_set": CONTACTS,
        "data_sets_per_scenario": seeds,
        "lookback_days": 90,
        "scenarios": {},
    }
    for spec in SCENARIOS:
        runs = [_errors(spec, seed) for seed in range(seeds)]
        entry: dict[str, Any] = {
            "title": spec.title,
            "story": spec.story,
            "revenue_credited_to_marketing_percent": round(statistics.fmean(r[1] for r in runs), 1),
            "revenue_caused_by_marketing_percent": round(statistics.fmean(r[2] for r in runs), 1),
            "models": {},
        }
        names = [*MODELS, EQUAL] if runs[0][0] else []
        for name in names:
            values = [r[0][name] for r in runs]
            ordered = sorted(values)
            best = sum(min(MODELS, key=lambda m, r=r: r[0][m]) == name for r in runs)  # type: ignore[misc]
            entry["models"][name] = {
                "mean_error": round(statistics.fmean(values), 2),
                "ci95": interval(values),
                "p5_p95": [
                    round(ordered[int(seeds * 0.05)], 2),
                    round(ordered[int(seeds * 0.95) - 1], 2),
                ],
                "times_best": best,
            }
        out["scenarios"][spec.name] = entry
    return out


def same(saved: Any, fresh: Any) -> bool:
    """Equal, apart from last-digit differences between maths libraries on other systems."""
    if isinstance(saved, dict) and isinstance(fresh, dict):
        return saved.keys() == fresh.keys() and all(same(saved[k], fresh[k]) for k in saved)
    if isinstance(saved, list) and isinstance(fresh, list):
        return len(saved) == len(fresh) and all(map(same, saved, fresh))
    if isinstance(saved, int) and isinstance(fresh, int):
        return abs(saved - fresh) <= 1
    if isinstance(saved, float) and isinstance(fresh, float):
        return abs(saved - fresh) <= 0.05
    return bool(saved == fresh)


def table(result: dict[str, Any]) -> str:
    shown = {k: v for k, v in result["scenarios"].items() if v["models"]}
    lines = ["| Model | " + " | ".join(v["title"] for v in shown.values()) + " |"]
    lines.append("|---|" + "---:|" * len(shown))
    for name in [*MODELS, EQUAL]:
        cells = []
        for v in shown.values():
            m = v["models"][name]
            cells.append(f"{m['mean_error']:.1f} ({m['ci95'][0]:.1f} to {m['ci95'][1]:.1f})")
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds", type=int, default=200)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    result = run(args.seeds)
    if args.check:
        if not same(json.loads(OUT.read_text("utf-8")), result):
            raise SystemExit("evals/results/model_error.json is out of date. Run the script again.")
        print("Saved results match.")
        return
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(result, indent=1) + "\n", "utf-8")
    print(table(result))
    for v in result["scenarios"].values():
        print(
            f"{v['title']}: models credit marketing with "
            f"{v['revenue_credited_to_marketing_percent']}% of revenue, "
            f"it caused {v['revenue_caused_by_marketing_percent']}%."
        )


if __name__ == "__main__":
    main()
