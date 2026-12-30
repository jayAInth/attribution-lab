"""Plain data types. Times are integer milliseconds since the epoch, money is integer cents."""

from __future__ import annotations

from dataclasses import dataclass, field

DAY_MS = 86_400_000
UNATTRIBUTED = "(no touch found)"


@dataclass(frozen=True, slots=True)
class Touch:
    at: int
    channel: str
    campaign: str = ""
    source: str = ""
    medium: str = ""

    @property
    def sort_key(self) -> tuple[int, str, str, str, str]:
        """Touches at the same instant are ordered by name, so row order never matters."""
        return (self.at, self.channel, self.campaign, self.source, self.medium)


@dataclass(frozen=True, slots=True)
class Deal:
    deal_id: str
    contact: str
    closed_at: int
    won_cents: int
    refund_cents: int = 0
    opportunity_at: int | None = None

    @property
    def net_cents(self) -> int:
        return self.won_cents - self.refund_cents


@dataclass(frozen=True, slots=True)
class Notice:
    """Something the import accepted but the reader should know about."""

    code: str
    message: str
    count: int = 1


@dataclass(frozen=True, slots=True)
class Dataset:
    touches: dict[str, tuple[Touch, ...]]
    """Contact -> touches in time order."""
    deals: tuple[Deal, ...]
    lead_at: dict[str, int] = field(default_factory=dict)
    currency: str = "EUR"
    notices: tuple[Notice, ...] = ()

    @property
    def net_cents(self) -> int:
        return sum(d.net_cents for d in self.deals)


@dataclass(frozen=True, slots=True)
class Journey:
    """The touches one deal can give credit to."""

    deal: Deal
    touches: tuple[Touch, ...]
    lead_index: int | None
    opportunity_index: int | None


@dataclass(frozen=True, slots=True)
class DealCredit:
    journey: Journey
    cents: tuple[int, ...]
    """Credit per touch, same order as journey.touches. Empty when there is no touch."""


@dataclass(frozen=True, slots=True)
class Result:
    model: str
    lookback_days: int
    channels: dict[str, int]
    """Channel -> cents. Includes UNATTRIBUTED when some deals have no touch."""
    deals: tuple[DealCredit, ...] | None
    """None for the Markov model, which only gives an answer for the whole data set."""

    @property
    def total_cents(self) -> int:
        return sum(self.channels.values())
