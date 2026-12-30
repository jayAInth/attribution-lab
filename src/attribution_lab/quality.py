"""Checks that tell a reader how far to trust the credit numbers."""

from __future__ import annotations

from .models import build_journey
from .types import Dataset, Notice

PAID = frozenset({"paid_search", "paid_social", "display", "affiliate"})
FEW_SALES = 100
_SOURCES = frozenset(
    ["google", "bing", "facebook", "instagram", "linkedin", "tiktok", "twitter", "x", "meta"]
)


def check(ds: Dataset, lookback_days: int) -> list[Notice]:
    """Import notices first, then findings about the journeys in this look-back window."""
    journeys = [build_journey(ds, d, lookback_days) for d in ds.deals]
    seen = [j for j in journeys if j.touches]
    touches = [t for group in ds.touches.values() for t in group]
    revenue = ds.net_cents

    def tied(times: list[int]) -> bool:
        return len(times) > 1 and (times[0] == times[1] or times[-1] == times[-2])

    counts = [
        (
            "deals_without_touch",
            "Sales with no touch in the window. Their revenue is shown as"
            " its own line and is not given to a channel.",
            len(journeys) - len(seen),
        ),
        (
            "single_touch",
            "Sales with one touch. Every model gives the same answer for these.",
            sum(len(j.touches) == 1 for j in seen),
        ),
        (
            "no_lead_date",
            "Sales with no usable lead date. W-shaped and full path leave that part"
            " out and scale up the others.",
            sum(j.lead_index is None for j in seen),
        ),
        (
            "no_opportunity_date",
            "Sales with no usable opportunity date. W-shaped and full path"
            " leave that part out and scale up the others.",
            sum(j.opportunity_index is None for j in seen),
        ),
        (
            "tied_key_touch",
            "Sales whose first or last touch shares its exact time with another"
            " touch. The order between them is by name, so it is arbitrary.",
            sum(tied([t.at for t in j.touches]) for j in seen),
        ),
        (
            "paid_without_campaign",
            "Paid touches with no campaign name.",
            sum(t.channel in PAID and not t.campaign for t in touches),
        ),
        (
            "unknown_channel",
            "Touches whose channel could not be worked out.",
            sum(t.channel == "unknown" for t in touches),
        ),
        (
            "medium_is_source",
            "Touches where utm_medium holds a site name such as google. Source"
            " and medium were probably swapped.",
            sum(t.medium in _SOURCES for t in touches),
        ),
        (
            "large_deal",
            "Sales that are more than a quarter of all revenue on their own. They can"
            " decide the ranking.",
            sum(4 * d.net_cents > revenue > 0 for d in ds.deals),
        ),
    ]
    found = [*ds.notices, *(Notice(code, text, n) for code, text, n in counts if n)]
    sales = sum(j.deal.net_cents > 0 for j in seen)
    if sales < FEW_SALES:
        found.append(
            Notice(
                "few_sales",
                "Sales with a touch. The Markov result is unstable on data sets"
                f" this small (below {FEW_SALES}).",
                sales,
            )
        )
    return found
