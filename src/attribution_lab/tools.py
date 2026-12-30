"""Read-only questions about one data set. Used by the analyst agent and by the MCP server.

Every number is returned already formatted with its unit ("12,345.67 EUR", "23.4%"), so the
model never has to calculate, round or convert, and the number check can compare exact text.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field

from . import quality
from .models import DEFAULT_LOOKBACK_DAYS, MODEL_INFO, MODELS, attribute
from .types import UNATTRIBUTED, Dataset, Result

ModelId = Literal[
    "first_touch",
    "last_touch",
    "linear",
    "time_decay",
    "position_based",
    "w_shaped",
    "full_path",
    "markov",
    "shapley",
]
Lookback = Annotated[int, Field(ge=1, le=730, description="Days before the sale that count.")]
TOP = 15


class ToolFailure(ValueError):
    """The question cannot be answered as asked. The message tells the caller what to change."""


def money(cents: int, currency: str) -> str:
    sign = "-" if cents < 0 else ""
    return f"{sign}{abs(cents) // 100:,}.{abs(cents) % 100:02d} {currency}"


def _tenths(part: int, whole: int) -> int:
    """part / whole in tenths of a percent, halves rounded up, no floating point."""
    return (2000 * part + whole) // (2 * whole) if whole else 0


def percent(part: int, whole: int) -> str:
    tenths = _tenths(part, whole)
    return f"{tenths // 10}.{tenths % 10}%"


def points(tenths: int) -> str:
    sign = "-" if tenths < 0 else "+" if tenths > 0 else ""
    return f"{sign}{abs(tenths) // 10}.{abs(tenths) % 10} points"


class Summary(BaseModel):
    deals: int
    contacts_with_touches: int
    contacts_who_never_bought: int
    touches: int
    net_revenue: str
    refunded: str
    revenue_without_any_touch: str
    first_sale: str | None
    last_sale: str | None
    lookback: str
    channels: list[str]


class ChannelRow(BaseModel):
    rank: int
    channel: str
    credit: str
    share: str


class ChannelCredit(BaseModel):
    model: str
    lookback: str
    total: str
    channels: list[ChannelRow]


class CampaignRow(BaseModel):
    channel: str
    campaign: str
    credit: str
    share: str


class CampaignCredit(BaseModel):
    model: str
    lookback: str
    channel: str | None
    campaigns_in_total: int
    campaigns: list[CampaignRow]


class DifferenceRow(BaseModel):
    channel: str
    credit_model_a: str
    credit_model_b: str
    difference: str
    share_model_a: str
    share_model_b: str
    share_change: str


class Comparison(BaseModel):
    """Differences are model_b minus model_a."""

    model_a: str
    model_b: str
    lookback: str
    revenue_that_changes_channel: str
    share_of_revenue_that_changes_channel: str
    channels: list[DifferenceRow]


class SpreadRow(BaseModel):
    channel: str
    lowest_share: str
    lowest_model: str
    highest_share: str
    highest_model: str
    spread: str


class Sensitivity(BaseModel):
    lookback: str
    models_compared: int
    top_channel_by_model: dict[str, str]
    channels: list[SpreadRow]
    """Largest spread first."""


class TouchRow(BaseModel):
    date: str
    channel: str
    campaign: str
    credit: str


class DealJourney(BaseModel):
    deal_id: str
    model: str
    lookback: str
    closed: str
    net_revenue: str
    refunded: str
    number_of_touches: int
    touches: list[TouchRow]


class Finding(BaseModel):
    code: str
    count: int
    meaning: str


class Quality(BaseModel):
    lookback: str
    findings: list[Finding]


class ModelDescription(BaseModel):
    model: str
    label: str
    rule: str


def _date(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, UTC).strftime("%Y-%m-%d")


class AttributionTools:
    """All tools are pure reads. Nothing here can change data or reach another system."""

    names = (
        "dataset_summary",
        "channel_credit",
        "campaign_credit",
        "compare_models",
        "model_sensitivity",
        "deal_journey",
        "data_quality",
        "describe_model",
    )

    def __init__(self, ds: Dataset) -> None:
        self._ds = ds
        self._run: Callable[[str, int], Result] = lru_cache(maxsize=64)(
            lambda model, lookback: attribute(ds, model, lookback)
        )

    def _money(self, cents: int) -> str:
        return money(cents, self._ds.currency)

    def _channels(self) -> list[str]:
        return sorted({t.channel for group in self._ds.touches.values() for t in group})

    def _check_channel(self, channel: str) -> None:
        if channel not in self._channels():
            raise ToolFailure(f"No channel {channel!r}. Channels: {', '.join(self._channels())}")

    def dataset_summary(self, lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS) -> Summary:
        """Totals: deals, contacts, touches, net revenue, refunds, dates, and channel names."""
        ds = self._ds
        closed = [d.closed_at for d in ds.deals]
        buyers = {d.contact for d in ds.deals}
        return Summary(
            deals=len(ds.deals),
            contacts_with_touches=len(ds.touches),
            contacts_who_never_bought=len(ds.touches.keys() - buyers),
            touches=sum(len(t) for t in ds.touches.values()),
            net_revenue=self._money(ds.net_cents),
            refunded=self._money(sum(d.refund_cents for d in ds.deals)),
            revenue_without_any_touch=self._money(
                self._run("linear", lookback_days).channels.get(UNATTRIBUTED, 0)
            ),
            first_sale=_date(min(closed)) if closed else None,
            last_sale=_date(max(closed)) if closed else None,
            lookback=f"{lookback_days} days",
            channels=self._channels(),
        )

    def channel_credit(
        self, model: ModelId, lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS
    ) -> ChannelCredit:
        """Revenue credit and share of all net revenue for every channel under one model."""
        result = self._run(model, lookback_days)
        total = result.total_cents
        ranked = sorted(result.channels.items(), key=lambda kv: (-kv[1], kv[0]))
        return ChannelCredit(
            model=model,
            lookback=f"{lookback_days} days",
            total=self._money(total),
            channels=[
                ChannelRow(
                    rank=i, channel=name, credit=self._money(cents), share=percent(cents, total)
                )
                for i, (name, cents) in enumerate(ranked, 1)
            ],
        )

    def campaign_credit(
        self,
        model: ModelId,
        channel: str | None = None,
        lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS,
    ) -> CampaignCredit:
        """The 15 campaigns with the most credit, optionally for one channel. Not for markov."""
        if channel is not None:
            self._check_channel(channel)
        result = self._run(model, lookback_days)
        if result.deals is None:
            raise ToolFailure("The markov model works per channel only. Use another model.")
        totals: Counter[tuple[str, str]] = Counter()
        for deal in result.deals:
            for touch, cents in zip(deal.journey.touches, deal.cents, strict=True):
                if channel in (None, touch.channel):
                    totals[touch.channel, touch.campaign or "(no campaign)"] += cents
        ranked = sorted(totals.items(), key=lambda kv: (-kv[1], kv[0]))
        return CampaignCredit(
            model=model,
            lookback=f"{lookback_days} days",
            channel=channel,
            campaigns_in_total=len(ranked),
            campaigns=[
                CampaignRow(
                    channel=c,
                    campaign=name,
                    credit=self._money(cents),
                    share=percent(cents, result.total_cents),
                )
                for (c, name), cents in ranked[:TOP]
            ],
        )

    def compare_models(
        self,
        model_a: ModelId,
        model_b: ModelId,
        lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS,
    ) -> Comparison:
        """Credit per channel under two models, with the difference (model_b minus model_a)."""
        a = self._run(model_a, lookback_days).channels
        b = self._run(model_b, lookback_days).channels
        total = sum(a.values())
        names = sorted(a.keys() | b.keys(), key=lambda n: (-abs(b.get(n, 0) - a.get(n, 0)), n))
        moved = sum(max(0, b.get(n, 0) - a.get(n, 0)) for n in names)
        rows = []
        for n in names:
            x, y = a.get(n, 0), b.get(n, 0)
            rows.append(
                DifferenceRow(
                    channel=n,
                    credit_model_a=self._money(x),
                    credit_model_b=self._money(y),
                    difference=self._money(y - x),
                    share_model_a=percent(x, total),
                    share_model_b=percent(y, total),
                    share_change=points(_tenths(y, total) - _tenths(x, total)),
                )
            )
        return Comparison(
            model_a=model_a,
            model_b=model_b,
            lookback=f"{lookback_days} days",
            revenue_that_changes_channel=self._money(moved),
            share_of_revenue_that_changes_channel=percent(moved, total),
            channels=rows,
        )

    def model_sensitivity(self, lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS) -> Sensitivity:
        """Lowest and highest share of each channel across all models: how much the choice of
        model decides the answer. Also names the top channel under each model."""
        results = {m: self._run(m, lookback_days) for m in MODELS}
        total = self._ds.net_cents
        rows = []
        for name in self._channels():
            shares = [(_tenths(r.channels.get(name, 0), total), m) for m, r in results.items()]
            low = min(shares, key=lambda s: s[0])
            high = max(shares, key=lambda s: s[0])
            rows.append(
                (
                    high[0] - low[0],
                    SpreadRow(
                        channel=name,
                        lowest_share=f"{low[0] // 10}.{low[0] % 10}%",
                        lowest_model=low[1],
                        highest_share=f"{high[0] // 10}.{high[0] % 10}%",
                        highest_model=high[1],
                        spread=points(high[0] - low[0]).lstrip("+"),
                    ),
                )
            )
        rows.sort(key=lambda r: (-r[0], r[1].channel))
        top = {}
        for m, r in results.items():
            real = {k: v for k, v in r.channels.items() if k != UNATTRIBUTED}
            if real:
                top[m] = min(real, key=lambda k: (-real[k], k))
        return Sensitivity(
            lookback=f"{lookback_days} days",
            models_compared=len(MODELS),
            top_channel_by_model=top,
            channels=[row for _, row in rows],
        )

    def deal_journey(
        self, deal_id: str, model: ModelId, lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS
    ) -> DealJourney:
        """Every touch before one sale, with the credit each touch gets. Not for markov."""
        result = self._run(model, lookback_days)
        if result.deals is None:
            raise ToolFailure("The markov model has no result per deal. Use another model.")
        for item in result.deals:
            deal = item.journey.deal
            if deal.deal_id == deal_id:
                return DealJourney(
                    deal_id=deal_id,
                    model=model,
                    lookback=f"{lookback_days} days",
                    closed=_date(deal.closed_at),
                    net_revenue=self._money(deal.net_cents),
                    refunded=self._money(deal.refund_cents),
                    number_of_touches=len(item.cents),
                    touches=[
                        TouchRow(
                            date=_date(t.at),
                            channel=t.channel,
                            campaign=t.campaign,
                            credit=self._money(c),
                        )
                        for t, c in zip(item.journey.touches, item.cents, strict=True)
                    ],
                )
        raise ToolFailure(f"No won deal with the id {deal_id!r}.")

    def data_quality(self, lookback_days: Lookback = DEFAULT_LOOKBACK_DAYS) -> Quality:
        """Problems in the data that limit how far the credit numbers can be trusted."""
        return Quality(
            lookback=f"{lookback_days} days",
            findings=[
                Finding(code=n.code, count=n.count, meaning=n.message)
                for n in quality.check(self._ds, lookback_days)
            ],
        )

    def describe_model(self, model: ModelId) -> ModelDescription:
        """The exact rule a model uses to share out credit."""
        info = next(m for m in MODEL_INFO if m["id"] == model)
        return ModelDescription(model=model, label=info["label"], rule=info["rule"])

    def functions(self) -> dict[str, Callable[..., Any]]:
        return {name: getattr(self, name) for name in self.names}
