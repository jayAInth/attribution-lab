"""Synthetic journeys whose true channel effects are known.

Each touch independently triggers a purchase with its channel's true probability, and people
can also buy with no marketing at all (the baseline). The purchase comes some days after the
trigger, so other touches slip in between and look responsible. Because the rule is known, the
expected revenue a channel really adds can be calculated: remove it, recalculate, subtract.
"""

from __future__ import annotations

import csv
import io
import random
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime

from .types import DAY_MS, Dataset, Deal, Touch

START_MS = int(datetime(2026, 1, 1, tzinfo=UTC).timestamp()) * 1000
HORIZON_DAYS = 60
SLOTS = 3


@dataclass(frozen=True, slots=True)
class Channel:
    name: str
    effect: float
    """Probability that one touch triggers a purchase."""
    reach: float
    """Chance that each of the 3 possible touches happens."""
    timing: tuple[float, float] = (1.0, 1.0)
    """Beta distribution over the 60 days. (1, 3) is early, (3, 1) is late."""
    intent_boost: float = 1.0
    """How much more often people who already want to buy see this channel."""


@dataclass(frozen=True, slots=True)
class Scenario:
    name: str
    title: str
    story: str
    channels: tuple[Channel, ...]
    baseline: float
    """Chance of buying with no marketing, for people without intent."""
    intent_baseline: float
    """The same chance for the 30% who already want to buy."""
    delay_days: float = 5.0


SCENARIOS: tuple[Scenario, ...] = (
    Scenario(
        "balanced",
        "Fair test",
        "Channels reach everyone equally. Some work better than others.",
        (
            Channel("webinar", 0.12, 0.10),
            Channel("paid_search", 0.08, 0.25),
            Channel("organic_search", 0.06, 0.25),
            Channel("paid_social", 0.04, 0.30),
            Channel("email", 0.03, 0.35),
            Channel("display", 0.01, 0.40),
        ),
        baseline=0.02,
        intent_baseline=0.02,
    ),
    Scenario(
        "harvest",
        "Search takes the credit",
        "People who already want to buy search for the brand just before they do. Paid search"
        " is always there but causes very little. Webinars and social do the work earlier.",
        (
            Channel("webinar", 0.12, 0.12, (1.0, 3.0)),
            Channel("paid_social", 0.07, 0.30, (1.0, 2.0)),
            Channel("email", 0.03, 0.30),
            Channel("display", 0.01, 0.35, (1.0, 2.0)),
            Channel("organic_search", 0.02, 0.15, (2.0, 1.0), 2.0),
            Channel("paid_search", 0.01, 0.15, (3.0, 1.0), 4.0),
        ),
        baseline=0.01,
        intent_baseline=0.35,
    ),
    Scenario(
        "slow",
        "Slow decisions",
        "Early channels start the decision, but the purchase follows about 25 days later."
        " Reminder emails fill the gap.",
        (
            Channel("webinar", 0.14, 0.15, (1.0, 4.0)),
            Channel("organic_search", 0.08, 0.25, (1.0, 3.0)),
            Channel("paid_social", 0.05, 0.25, (1.0, 3.0)),
            Channel("paid_search", 0.04, 0.20),
            Channel("display", 0.01, 0.30),
            Channel("email", 0.01, 0.60, (3.0, 1.0)),
        ),
        baseline=0.02,
        intent_baseline=0.02,
        delay_days=25.0,
    ),
    Scenario(
        "no_effect",
        "Marketing does nothing",
        "No channel causes any sale. Everyone who buys would have bought anyway.",
        (
            Channel("webinar", 0.0, 0.10),
            Channel("paid_search", 0.0, 0.25, (3.0, 1.0), 2.0),
            Channel("organic_search", 0.0, 0.25),
            Channel("paid_social", 0.0, 0.30),
            Channel("email", 0.0, 0.35),
            Channel("display", 0.0, 0.40),
        ),
        baseline=0.08,
        intent_baseline=0.20,
    ),
)


@dataclass(frozen=True, slots=True)
class Truth:
    """Expected values, calculated from the known rules and not from the random outcomes."""

    incremental_cents: dict[str, int]
    """Revenue that would be lost if this one channel were switched off."""
    expected_cents: int
    baseline_cents: int
    """Revenue that would come in with no marketing at all."""

    def shares(self) -> dict[str, float] | None:
        total = sum(self.incremental_cents.values())
        if total == 0:
            return None
        return {name: cents / total for name, cents in self.incremental_cents.items()}


def scenario(name: str) -> Scenario:
    for candidate in SCENARIOS:
        if candidate.name == name:
            return candidate
    raise ValueError(
        f"Unknown scenario {name!r}. Choose one of: " + ", ".join(s.name for s in SCENARIOS)
    )


def generate(spec: Scenario, contacts: int, seed: int) -> tuple[Dataset, Truth]:
    if contacts < 1:
        raise ValueError("contacts must be at least 1")
    rng = random.Random(f"{spec.name}:{seed}")
    touches: dict[str, tuple[Touch, ...]] = {}
    deals: list[Deal] = []
    leads: dict[str, int] = {}
    added = dict.fromkeys((c.name for c in spec.channels), 0.0)
    expected = baseline_total = 0.0

    for number in range(contacts):
        contact = f"synthetic-{number:05d}"
        intent = rng.random() < 0.30
        own_chance = spec.intent_baseline if intent else spec.baseline
        begin = START_MS + rng.randrange(120 * DAY_MS)
        amount = round(rng.lognormvariate(7.0, 0.6) * 100)
        refund = 0
        if rng.random() < 0.04:
            refund = amount if rng.random() < 0.5 else amount // 4

        planned: list[tuple[Touch, bool]] = []
        for channel in spec.channels:
            reach = min(0.95, channel.reach * (channel.intent_boost if intent else 1.0))
            for _ in range(SLOTS):
                if rng.random() < reach:
                    at = begin + int(rng.betavariate(*channel.timing) * HORIZON_DAYS * DAY_MS)
                    campaign = f"{channel.name}_{rng.choice(('spring', 'always_on'))}"
                    works = rng.random() < channel.effect
                    planned.append((Touch(at, channel.name, campaign), works))
        planned.sort(key=lambda p: p[0].sort_key)

        # Known truth: chance of buying with everything, and with one channel removed.
        net = amount - refund
        seen = Counter(t.channel for t, _ in planned)
        miss = 1.0 - own_chance
        for channel in spec.channels:
            miss *= (1.0 - channel.effect) ** seen[channel.name]
        expected += net * (1.0 - miss)
        baseline_total += net * own_chance
        for channel in spec.channels:
            without = miss / (1.0 - channel.effect) ** seen[channel.name]
            added[channel.name] += net * (without - miss)

        triggers = [t.at for t, works in planned if works]
        if rng.random() < own_chance:
            triggers.append(begin + int(rng.random() * HORIZON_DAYS * DAY_MS))
        kept = [t for t, _ in planned]
        if triggers:
            closed = min(triggers) + 60_000
            closed += int(rng.expovariate(1.0 / spec.delay_days) * DAY_MS)
            kept = [t for t in kept if t.at <= closed]
            opportunity = None
            if kept:
                lead = rng.randrange(len(kept))
                if rng.random() < 0.9:
                    leads[contact] = min(kept[lead].at + 60_000, closed)
                if rng.random() < 0.9:
                    later = rng.randrange(lead, len(kept))
                    opportunity = min(kept[later].at + 120_000, closed)
            deals.append(Deal(f"D-{number:05d}", contact, closed, amount, refund, opportunity))
        if kept:
            touches[contact] = tuple(kept)

    truth = Truth(
        {name: round(value) for name, value in sorted(added.items())},
        round(expected),
        round(baseline_total),
    )
    return Dataset(touches, tuple(deals), leads, "EUR"), truth


def _iso(ms: int) -> str:
    moment = datetime.fromtimestamp(ms // 1000, UTC).strftime("%Y-%m-%dT%H:%M:%S")
    return f"{moment}.{ms % 1000:03d}Z"


CSV_COLUMNS = (
    "contact_id",
    "timestamp",
    "event",
    "channel",
    "deal_id",
    "amount",
    "currency",
    "utm_source",
    "utm_medium",
    "utm_campaign",
)


def to_csv(ds: Dataset) -> str:
    """Write a Dataset in the format that ingest.parse_csv reads."""
    rows: list[tuple[int, dict[str, str]]] = []
    for contact, touches in ds.touches.items():
        for t in touches:
            rows.append(
                (
                    t.at,
                    {
                        "contact_id": contact,
                        "event": "touch",
                        "channel": t.channel,
                        "utm_source": t.source,
                        "utm_medium": t.medium,
                        "utm_campaign": t.campaign,
                    },
                )
            )
    for contact, at in ds.lead_at.items():
        rows.append((at, {"contact_id": contact, "event": "lead"}))
    for d in ds.deals:
        base = {"contact_id": d.contact, "deal_id": d.deal_id}
        if d.opportunity_at is not None:
            rows.append((d.opportunity_at, {**base, "event": "opportunity"}))
        money = {**base, "currency": ds.currency}
        rows.append((d.closed_at, {**money, "event": "won", "amount": _plain(d.won_cents)}))
        if d.refund_cents:
            at = d.closed_at + 10 * DAY_MS
            rows.append((at, {**money, "event": "refund", "amount": _plain(d.refund_cents)}))
    rows.sort(key=lambda r: (r[0], r[1]["contact_id"], r[1]["event"]))
    out = io.StringIO()
    writer = csv.DictWriter(out, CSV_COLUMNS, restval="", lineterminator="\n")
    writer.writeheader()
    for at, row in rows:
        writer.writerow({"timestamp": _iso(at), **row})
    return out.getvalue()


def _plain(cents: int) -> str:
    return f"{cents // 100}.{cents % 100:02d}"
