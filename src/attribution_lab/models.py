"""Attribution models.

Every model turns a journey into whole-number weights, and one function turns weights into
cents. That keeps two promises in one place: credit always adds up to the revenue, and the
TypeScript copy in web/src/lib gives the same cents (both are tested on the same fixtures).
"""

from __future__ import annotations

import json
import math
from collections import Counter
from collections.abc import Callable, Sequence
from importlib.resources import files
from itertools import pairwise

from .types import DAY_MS, UNATTRIBUTED, Dataset, Deal, DealCredit, Journey, Result, Touch

MODEL_INFO: list[dict[str, str]] = json.loads(
    files(__package__).joinpath("model_info.json").read_text("utf-8")
)
MODELS: tuple[str, ...] = tuple(m["id"] for m in MODEL_INFO)
DEFAULT_LOOKBACK_DAYS = 90
DEFAULT_HALF_LIFE_DAYS = 7.0

_SCALE_BITS = 40
_LN2 = 0.6931471805599453


def allocate(cents: int, weights: Sequence[int]) -> list[int]:
    """Split cents by weight with the largest-remainder method.

    Always sums to `cents`. No share is more than one cent away from its exact value.
    When remainders are equal, the earlier entry gets the spare cent.
    """
    total = sum(weights)
    if total <= 0 or any(w < 0 for w in weights):
        raise ValueError("weights must be non-negative and not all zero")
    if cents < 0:
        raise ValueError("cents must not be negative")
    shares = [cents * w // total for w in weights]
    remainders = [cents * w % total for w in weights]
    spare = cents - sum(shares)
    for i in sorted(range(len(weights)), key=lambda i: (-remainders[i], i))[:spare]:
        shares[i] += 1
    return shares


def build_journey(ds: Dataset, deal: Deal, lookback_days: int) -> Journey:
    start = deal.closed_at - lookback_days * DAY_MS
    touches = tuple(t for t in ds.touches.get(deal.contact, ()) if start <= t.at <= deal.closed_at)
    return Journey(
        deal,
        touches,
        _stage_index(touches, ds.lead_at.get(deal.contact), deal.closed_at),
        _stage_index(touches, deal.opportunity_at, deal.closed_at),
    )


def _stage_index(touches: Sequence[Touch], stage_at: int | None, closed_at: int) -> int | None:
    """The touch that led to a stage is the last one at or before the stage date."""
    if stage_at is None or stage_at > closed_at:
        return None
    before = [i for i, t in enumerate(touches) if t.at <= stage_at]
    return before[-1] if before else None


def _anchored(n: int, anchors: Sequence[tuple[int | None, int]], rest: int) -> list[int]:
    """Fixed points for key touches, `rest` points shared by all the others.

    A missing stage (index None) is left out, so the remaining parts keep their proportions.
    If one touch has several roles it gets all their points. If no touches are left over,
    the `rest` points are left out too.
    """
    points = [0] * n
    keys = set()
    for index, value in anchors:
        if index is not None:
            points[index] += value
            keys.add(index)
    others = n - len(keys)
    if others == 0:
        return points
    return [points[i] * others if i in keys else rest for i in range(n)]


def _half_power(x: float) -> int:
    """2**-x scaled to a whole number, using only + - * / so every platform agrees.

    math.pow and Math.pow may differ in the last bit, which could move a cent.
    """
    whole = math.floor(x)
    if whole > _SCALE_BITS:
        return 0
    y = -(x - whole) * _LN2
    series = 1.0
    for k in range(20, 0, -1):
        series = 1.0 + series * y / k
    return math.floor(series * float(2 ** (_SCALE_BITS - whole)) + 0.5)


def _first(j: Journey, _: float) -> list[int]:
    return [1] + [0] * (len(j.touches) - 1)


def _last(j: Journey, _: float) -> list[int]:
    return [0] * (len(j.touches) - 1) + [1]


def _linear(j: Journey, _: float) -> list[int]:
    return [1] * len(j.touches)


def _time_decay(j: Journey, half_life_days: float) -> list[int]:
    last = j.touches[-1].at
    return [_half_power((last - t.at) / (half_life_days * DAY_MS)) for t in j.touches]


def _position(j: Journey, _: float) -> list[int]:
    n = len(j.touches)
    return _anchored(n, [(0, 400), (n - 1, 400)], 200)


def _w_shaped(j: Journey, _: float) -> list[int]:
    anchors = [(0, 300), (j.lead_index, 300), (j.opportunity_index, 300)]
    return _anchored(len(j.touches), anchors, 100)


def _full_path(j: Journey, _: float) -> list[int]:
    n = len(j.touches)
    anchors = [(0, 225), (j.lead_index, 225), (j.opportunity_index, 225), (n - 1, 225)]
    return _anchored(n, anchors, 100)


def _shapley(j: Journey, _: float) -> list[int]:
    """Equal split between distinct channels, then equally between a channel's touches.

    Closed form for v(S) = revenue of journeys whose channels are all in S. The test suite
    checks it against the full definition over every coalition.
    """
    counts = Counter(t.channel for t in j.touches)
    common = math.lcm(*counts.values())
    return [common // counts[t.channel] for t in j.touches]


_WEIGHTS: dict[str, Callable[[Journey, float], list[int]]] = {
    "first_touch": _first,
    "last_touch": _last,
    "linear": _linear,
    "time_decay": _time_decay,
    "position_based": _position,
    "w_shaped": _w_shaped,
    "full_path": _full_path,
    "shapley": _shapley,
}


def attribute(
    ds: Dataset,
    model: str,
    lookback_days: int = DEFAULT_LOOKBACK_DAYS,
    half_life_days: float = DEFAULT_HALF_LIFE_DAYS,
) -> Result:
    """Give every cent of net revenue to a channel, or to UNATTRIBUTED if there is no touch."""
    if model not in MODELS:
        raise ValueError(f"Unknown model {model!r}. Choose one of: {', '.join(MODELS)}")
    if lookback_days < 1:
        raise ValueError("The look-back window must be at least 1 day")
    if not half_life_days > 0:
        raise ValueError("The half-life must be more than 0 days")
    journeys = [build_journey(ds, d, lookback_days) for d in ds.deals]
    channels: Counter[str] = Counter()
    unattributed = sum(j.deal.net_cents for j in journeys if not j.touches)
    credits: tuple[DealCredit, ...] | None = None

    if model == "markov":
        effects = removal_effects(_paths(ds, journeys, lookback_days))
        reachable = sum(j.deal.net_cents for j in journeys if j.touches)
        if effects:
            weights = [math.floor(e * float(2**_SCALE_BITS) + 0.5) for e in effects.values()]
            channels.update(dict(zip(effects, allocate(reachable, weights), strict=True)))
    else:
        found = []
        for j in journeys:
            weigh = _WEIGHTS[model]
            cents = allocate(j.deal.net_cents, weigh(j, half_life_days)) if j.touches else []
            found.append(DealCredit(j, tuple(cents)))
            for touch, value in zip(j.touches, cents, strict=True):
                channels[touch.channel] += value
        credits = tuple(found)

    ordered = {name: channels[name] for name in sorted(channels)}
    if unattributed:
        ordered[UNATTRIBUTED] = unattributed
    return Result(model, lookback_days, ordered, credits)


Path = tuple[tuple[str, ...], bool]


def _paths(ds: Dataset, journeys: Sequence[Journey], lookback_days: int) -> list[Path]:
    """One path per deal, plus one per contact who never bought. Fully refunded = not a sale."""
    paths: list[Path] = [
        (tuple(t.channel for t in j.touches), j.deal.net_cents > 0) for j in journeys if j.touches
    ]
    buyers = {d.contact for d in ds.deals}
    for contact, touches in ds.touches.items():
        if contact not in buyers and touches:
            start = touches[-1].at - lookback_days * DAY_MS
            paths.append((tuple(t.channel for t in touches if t.at >= start), False))
    return paths


def removal_effects(paths: Sequence[Path]) -> dict[str, float]:
    """Share of sales a first-order Markov chain loses when a channel is removed."""
    if not any(converted for _, converted in paths):
        return {}
    names = sorted({c for channels, _ in paths for c in channels})
    n = len(names)
    index = {name: i for i, name in enumerate(names)}
    start = [0] * n
    moves = [[0] * n for _ in range(n)]
    wins = [0] * n
    out = [0] * n
    for channels, converted in paths:
        ids = [index[c] for c in channels]
        start[ids[0]] += 1
        for a, b in pairwise(ids):
            moves[a][b] += 1
            out[a] += 1
        out[ids[-1]] += 1
        if converted:
            wins[ids[-1]] += 1

    def conversion(removed: int | None) -> float:
        keep = [i for i in range(n) if i != removed]
        matrix = [[(1.0 if a == b else 0.0) - moves[a][b] / out[a] for b in keep] for a in keep]
        reach = _solve(matrix, [wins[a] / out[a] for a in keep])
        total = 0.0
        for k, a in enumerate(keep):
            total += start[a] / len(paths) * reach[k]
        return total

    base = conversion(None)
    return {name: max(0.0, 1.0 - conversion(i) / base) for i, name in enumerate(names)}


def _solve(a: list[list[float]], b: list[float]) -> list[float]:
    """Gaussian elimination. No pivoting: I - Q of an absorbing chain is diagonally dominant."""
    n = len(b)
    for col in range(n):
        for row in range(col + 1, n):
            factor = a[row][col] / a[col][col]
            if factor == 0.0:
                continue
            for k in range(col, n):
                a[row][k] -= factor * a[col][k]
            b[row] -= factor * b[col]
    x = [0.0] * n
    for row in range(n - 1, -1, -1):
        value = b[row]
        for k in range(row + 1, n):
            value -= a[row][k] * x[k]
        x[row] = value / a[row][row]
    return x
