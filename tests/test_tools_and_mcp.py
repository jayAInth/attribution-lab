from typing import get_args

import pytest
from mcp import Client

from attribution_lab import MODELS
from attribution_lab.mcp_server import build_server
from attribution_lab.tools import AttributionTools, ModelId, money, percent, points

from .helpers import load


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def tools():
    return AttributionTools(
        load(
            "a,2026-01-01T00:00:00Z,touch,email,,,,,,news",
            "a,2026-01-02T00:00:00Z,touch,search",
            "a,2026-01-05T00:00:00Z,won,,D1,300",
            "a,2026-01-06T00:00:00Z,refund,,D1,100",
            "b,2026-01-05T00:00:00Z,won,,D2,50",
            "x,2026-01-05T00:00:00Z,touch,email",
        )
    )


def test_formatting():
    assert money(-123456789, "EUR") == "-1,234,567.89 EUR"
    assert money(5, "USD") == "0.05 USD"
    assert (percent(1, 3), percent(1, 2000), percent(1, 2001), percent(0, 0)) == (
        "33.3%",
        "0.1%",
        "0.0%",
        "0.0%",
    )
    assert (points(-5), points(0), points(123)) == ("-0.5 points", "0.0 points", "+12.3 points")


def test_model_list_is_the_same_everywhere():
    assert get_args(ModelId) == MODELS


def test_summary(tools):
    s = tools.dataset_summary()
    assert (s.deals, s.touches, s.contacts_with_touches, s.contacts_who_never_bought) == (
        2,
        3,
        2,
        1,
    )
    assert (s.net_revenue, s.refunded, s.revenue_without_any_touch) == (
        "250.00 EUR",
        "100.00 EUR",
        "50.00 EUR",
    )


def test_comparison_and_sensitivity(tools):
    c = tools.compare_models("first_touch", "last_touch")
    assert c.revenue_that_changes_channel == "200.00 EUR"
    assert c.share_of_revenue_that_changes_channel == "80.0%"
    assert {r.channel: r.share_change for r in c.channels} == {
        "email": "-80.0 points",
        "search": "+80.0 points",
        "(no touch found)": "0.0 points",
    }
    s = tools.model_sensitivity()
    assert s.channels[0].spread == "80.0 points"
    assert s.top_channel_by_model["first_touch"] == "email"


def test_journey_and_campaigns(tools):
    j = tools.deal_journey("D1", "linear")
    assert [(t.channel, t.credit) for t in j.touches] == [
        ("email", "100.00 EUR"),
        ("search", "100.00 EUR"),
    ]
    assert tools.deal_journey("D2", "linear").touches == []
    rows = tools.campaign_credit("linear", "email").campaigns
    assert [(r.campaign, r.credit, r.share) for r in rows] == [("news", "100.00 EUR", "40.0%")]


@pytest.mark.anyio
async def test_mcp_server_offers_the_same_read_only_tools(tools):
    async with Client(build_server(tools), raise_exceptions=True) as client:
        listed = (await client.list_tools()).tools
        assert {t.name for t in listed} == set(AttributionTools.names)
        assert all(t.annotations.read_only_hint for t in listed)
        result = await client.call_tool("channel_credit", {"model": "linear"})
        assert result.structured_content == tools.channel_credit("linear").model_dump()
        bad = await client.call_tool("deal_journey", {"deal_id": "zzz", "model": "linear"})
        assert bad.is_error
        assert "No won deal" in bad.content[0].text
        bad = await client.call_tool("channel_credit", {"model": "magic"})
        assert bad.is_error
