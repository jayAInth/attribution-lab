"""Command line entry point."""

from __future__ import annotations

import argparse
import json
import os
import sys
from importlib.resources import files
from pathlib import Path
from typing import Any

from . import agent, hubspot, quality, synth
from .ingest import ImportFailed, hash_key, parse_csv
from .llm import LLMError, OpenAICompatible
from .models import DEFAULT_LOOKBACK_DAYS, MODEL_INFO, attribute
from .tools import AttributionTools, money, percent
from .types import UNATTRIBUTED, Dataset


def _load(args: argparse.Namespace) -> Dataset:
    text = Path(args.file).read_text("utf-8")
    return parse_csv(text, assume_timezone=args.assume_timezone)


def _sample(args: argparse.Namespace) -> None:
    ds, truth = synth.generate(synth.scenario(args.scenario), args.contacts, args.seed)
    Path(args.out).write_text(synth.to_csv(ds), "utf-8")
    print(f"Wrote {args.out}: synthetic data, {len(ds.deals)} sales, {money(ds.net_cents, 'EUR')}.")
    shares = truth.shares()
    if shares is None:
        print("True effect: no channel causes any sale in this scenario.")
        return
    print("True share of the revenue that marketing really added (known, because it is made up):")
    for name, share in sorted(shares.items(), key=lambda s: -s[1]):
        print(f"  {name:<16}{share:6.1%}")


def _check(args: argparse.Namespace) -> None:
    ds = _load(args)
    print(f"{args.file}: {len(ds.deals)} sales, {money(ds.net_cents, ds.currency)} net.")
    findings = quality.check(ds, args.lookback_days)
    for n in findings:
        print(f"  {n.count:>6}  {n.message}")
    if not findings:
        print("  Nothing to report.")


def _report(args: argparse.Namespace) -> None:
    ds = _load(args)
    results = {m["id"]: attribute(ds, m["id"], args.lookback_days) for m in MODEL_INFO}
    if args.json:
        body = {m: {"channels_cents": r.channels} for m, r in results.items()}
        print(
            json.dumps(
                {"currency": ds.currency, "lookback_days": args.lookback_days, "models": body},
                indent=2,
            )
        )
        return
    total = ds.net_cents
    print(
        f"{len(ds.deals)} sales, {money(total, ds.currency)} net, "
        f"{args.lookback_days}-day look-back. Share of revenue credited to each channel:\n"
    )
    names = sorted({c for r in results.values() for c in r.channels} - {UNATTRIBUTED})
    if any(UNATTRIBUTED in r.channels for r in results.values()):
        names.append(UNATTRIBUTED)
    width = max([len(n) for n in names] + [8])
    heads = [m["label"].replace(" touch", "").replace(" removal", "") for m in MODEL_INFO]
    print(" " * width + "".join(f"{h:>16}" for h in heads))
    for name in names:
        cells = (percent(r.channels.get(name, 0), total) for r in results.values())
        print(f"{name:<{width}}" + "".join(f"{c:>16}" for c in cells))
    print(f"\n{agent.CAVEAT}")


def _ask(args: argparse.Namespace) -> None:
    if args.recorded:
        _recorded(args.question)
        return
    if not args.file or not args.question:
        raise SystemExit('Usage: attribution-lab ask FILE "question"   or   ask --recorded')
    llm = OpenAICompatible.from_env()
    run = agent.ask(args.question, AttributionTools(_load(args)), llm)
    _print_run(run)


def _recorded(question: str | None) -> None:
    data: dict[str, Any] = json.loads(
        files(__package__).joinpath("recorded_answers.json").read_text("utf-8")
    )
    print(f"RECORDED ANSWERS, not live. Model {data['model']}, {data['date']}, synthetic data.\n")
    runs = [agent.AgentRun.model_validate(r) for r in data["runs"]]
    if question:
        runs = [r for r in runs if question.lower() in r.question.lower()]
        if not runs:
            raise SystemExit("No recorded answer matches. Run without a question to see them all.")
    for run in runs:
        _print_run(run)
        print()


def _print_run(run: agent.AgentRun) -> None:
    print(f"Q: {run.question}")
    for call in run.calls:
        given = ", ".join(f"{k}={v}" for k, v in call.arguments.items())
        print(f"   used {call.tool}({given})" + (f" -> {call.error}" if call.error else ""))
    if run.status in ("answered", "cannot_answer"):
        if run.headline:
            print(f"A: {run.headline}")
        print(f"   {run.text}")
        print(f"   Every number above was found in the tool results. {run.caveat}")
    else:
        print(f"A: no answer ({run.status.replace('_', ' ')}). Nothing unchecked is shown.")


def _mcp(args: argparse.Namespace) -> None:
    from .mcp_server import build_server

    build_server(AttributionTools(_load(args))).run()


def _hubspot(args: argparse.Namespace) -> None:
    print(
        "Note: this connector has not yet been tested against a live HubSpot account.",
        file=sys.stderr,
    )
    reader = hubspot.HubSpotReader(os.environ.get("HUBSPOT_ACCESS_TOKEN", "").strip())
    pull = reader.pull(hash_key(), currency=args.currency)
    Path(args.out).write_text(pull.csv_text, "utf-8")
    print(
        f"Wrote {args.out}: {pull.contacts} contacts, {pull.touches} touches, "
        f"{pull.deals} won deals."
    )
    for note in pull.notes:
        print(f"  {note}")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="attribution-lab",
        description="Compare marketing attribution models in exact cents.",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    def add(name: str, run: Any, about: str, *, file: bool | str = True) -> argparse.ArgumentParser:
        sub = commands.add_parser(name, help=about, description=about)
        sub.set_defaults(run=run)
        if file:
            sub.add_argument("file", nargs="?" if file == "optional" else None, help="journey CSV")
            sub.add_argument(
                "--assume-timezone",
                metavar="ZONE",
                help="zone for times without one, for example Europe/Berlin",
            )
        return sub

    sample = add("sample", _sample, "write synthetic journeys with known true effects", file=False)
    sample.add_argument("--scenario", default="harvest", choices=[s.name for s in synth.SCENARIOS])
    sample.add_argument("--contacts", type=int, default=1500)
    sample.add_argument("--seed", type=int, default=7)
    sample.add_argument("--out", default="sample.csv")

    for name, run, about in (
        ("check", _check, "list problems in a journey CSV"),
        ("report", _report, "show every model side by side"),
    ):
        sub = add(name, run, about)
        sub.add_argument("--lookback-days", type=int, default=DEFAULT_LOOKBACK_DAYS)
        if name == "report":
            sub.add_argument("--json", action="store_true", help="print cents as JSON")

    ask = add("ask", _ask, "ask the analyst agent (needs LLM_* settings)", file="optional")
    ask.add_argument("question", nargs="?")
    ask.add_argument("--recorded", action="store_true", help="show recorded answers, no key needed")

    add("mcp", _mcp, "serve the read-only tools over MCP (stdio)")

    pull = add(
        "hubspot-pull",
        _hubspot,
        "read contacts and won deals from HubSpot into a journey CSV",
        file=False,
    )
    pull.add_argument("--out", default="hubspot.csv")
    pull.add_argument("--currency", default="EUR", help="for deals without a currency")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        args.run(args)
    except ImportFailed as error:
        print(f"The file was not imported. {len(error.problems)} problem(s):", file=sys.stderr)
        print(error, file=sys.stderr)
        return 2
    except (LLMError, hubspot.HubSpotError, ValueError, OSError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
