"""Ask the agent 30 questions and compare its headline with the computed answer.

    uv run python -m evals.agent_eval             # needs LLM_* settings, uses the cache
    uv run python -m evals.agent_eval --replay    # no key: recheck and regrade saved answers

Grading is exact text matching on the headline, so there is no judge model.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from attribution_lab.agent import AgentRun, ask
from attribution_lab.llm import OpenAICompatible, Reply
from attribution_lab.numbers import unsupported
from attribution_lab.tools import AttributionTools
from evals.questions import Question, dataset, questions

ROOT = Path(__file__).parent.parent
OUT = ROOT / "evals" / "results" / "agent_eval.json"
CACHE = ROOT / ".llm_cache"
RECORDED = ROOT / "src" / "attribution_lab" / "recorded_answers.json"
SHOWN = ("q06", "q19", "q22", "q25", "q29", "q30")


class Cached:
    """Stores each reply on disk so a rerun costs nothing."""

    def __init__(self, inner: OpenAICompatible, label: str) -> None:
        self.name = label
        self._inner = inner

    def complete(self, messages: list[dict[str, str]], schema: dict[str, Any]) -> Reply:
        body = json.dumps([self.name, messages, schema], sort_keys=True)
        path = CACHE / (hashlib.sha256(body.encode()).hexdigest() + ".json")
        if path.exists():
            return Reply(**json.loads(path.read_text("utf-8")))
        reply = self._inner.complete(messages, schema)
        CACHE.mkdir(exist_ok=True)
        path.write_text(
            json.dumps({"text": reply.text, "input_tokens": reply.input_tokens,
                        "output_tokens": reply.output_tokens}), "utf-8",
        )  # fmt: skip
        return reply


def clean(headline: str) -> str:
    """Ignore backticks, letter case, a sign, and "percentage points" versus "points"."""
    text = headline.replace("`", "").strip().rstrip(".").lower()
    text = text.replace("percentage points", "points").removesuffix(" touches")
    return text.removesuffix(" sales").removesuffix(" contacts").lstrip("+-")


def grade(question: Question, run: AgentRun) -> str:
    if not question.expected:
        return "correct" if run.status == "cannot_answer" else "wrong"
    if run.status != "answered":
        return "no_answer"
    return "correct" if clean(run.headline) == clean(question.expected) else "wrong"


def wilson(hits: int, n: int) -> list[float]:
    z = 1.96
    p = hits / n
    middle = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(100 * (middle - half), 1), round(100 * (middle + half), 1)]


def summarise(items: list[Question], runs: list[AgentRun]) -> dict[str, Any]:
    grades = [grade(q, r) for q, r in zip(items, runs, strict=True)]
    correct = grades.count("correct")
    return {
        "questions": len(items),
        "correct": correct,
        "wrong": grades.count("wrong"),
        "no_answer": grades.count("no_answer"),
        "correct_ci95_percent": wilson(correct, len(items)),
        "answers_rejected_by_number_check": sum(len(r.rejections) for r in runs),
        "shown_answers_with_unsupported_number": sum(
            bool(unsupported(f"{r.headline}\n{r.text}", [c.output for c in r.calls if c.output]))
            for r in runs
        ),
        "model_calls": sum(r.model_calls for r in runs),
        "input_tokens": sum(r.input_tokens for r in runs),
        "output_tokens": sum(r.output_tokens for r in runs),
    }


def replay() -> None:
    """Recompute every saved tool call and regrade. Fails if anything no longer holds."""
    saved = json.loads(OUT.read_text("utf-8"))
    tools = AttributionTools(dataset())
    items = questions(tools)
    runs = [AgentRun.model_validate(r["run"]) for r in saved["results"]]
    for run in runs:
        for call in run.calls:
            if call.output is not None:
                fresh = tools.functions()[call.tool](**call.arguments).model_dump()
                if fresh != call.output:
                    raise SystemExit(f"{call.tool} now returns something else. Run the eval again.")
    if [q.text for q in items] != [r["question"] for r in saved["results"]]:
        raise SystemExit("The questions changed. Run the eval again.")
    if summarise(items, runs) != saved["summary"]:
        raise SystemExit("The grades changed. Run the eval again.")
    print(json.dumps(saved["summary"], indent=1))
    print("Saved answers still match the computed results.")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--replay", action="store_true")
    parser.add_argument("--only", help="comma-separated question ids, prints and saves nothing")
    parser.add_argument("--label", help="model name to record, if the endpoint uses an alias")
    args = parser.parse_args()
    if args.replay:
        replay()
        return
    inner = OpenAICompatible.from_env()
    llm = Cached(inner, args.label or inner.name)
    tools = AttributionTools(dataset())
    items = questions(tools)
    if args.only:
        items = [q for q in items if q.id in args.only.split(",")]
    with ThreadPoolExecutor(2) as pool:
        runs = list(pool.map(lambda q: ask(q.text, tools, llm), items))
    summary = summarise(items, runs)
    for q, run in zip(items, runs, strict=True):
        print(f"{q.id} {grade(q, run):<9} {run.headline!r} expected {q.expected!r}"
              f" [{run.status}, {run.model_calls} calls]")  # fmt: skip
    print(json.dumps(summary, indent=1))
    if args.only:
        return
    today = datetime.now(UTC).strftime("%Y-%m-%d")
    results = [
        {"id": q.id, "kind": q.kind, "question": q.text, "expected": q.expected,
         "grade": grade(q, r), "run": r.model_dump()}
        for q, r in zip(items, runs, strict=True)
    ]  # fmt: skip
    head = {"model": llm.name, "date": today, "data": "synthetic, scenario harvest, seed 7"}
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(
        json.dumps({**head, "summary": summary, "results": results}, indent=1) + "\n", "utf-8"
    )
    shown = {**head, "runs": [r["run"] for r in results if r["id"] in SHOWN]}
    RECORDED.write_text(json.dumps(shown, indent=1) + "\n", "utf-8")


if __name__ == "__main__":
    main()
