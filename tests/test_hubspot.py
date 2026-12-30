import json
from pathlib import Path

import httpx
import pytest

from attribution_lab import attribute, parse_csv
from attribution_lab.hubspot import HubSpotError, HubSpotReader

FIXTURES = Path(__file__).parent.parent / "fixtures" / "hubspot"


def page(name):
    return httpx.Response(200, content=(FIXTURES / f"{name}.json").read_bytes())


class Fake:
    """Serves the synthetic pages. `before` replies are sent first, one per request."""

    def __init__(self, *before):
        self.before = list(before)
        self.requests = []
        self.sleeps = []
        self.now = 0.0

    def __call__(self, request):
        self.requests.append(request)
        if self.before:
            reply = self.before.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return reply
        kind = request.url.path.rsplit("/", 1)[1]
        return page(f"{kind}_{2 if 'after' in request.url.params else 1}")

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds

    def reader(self, **options):
        return HubSpotReader(
            "secret-token",
            transport=httpx.MockTransport(self),
            sleep=self.sleep,
            clock=lambda: self.now,
            **options,
        )


def test_pull_reads_every_page_and_feeds_the_importer():
    fake = Fake()
    pull = fake.reader().pull(b"k")
    assert (pull.contacts, pull.deals, pull.touches) == (4, 3, 5)
    assert [r.url.params.get("after") for r in fake.requests] == [None, "103", None, "9004"]
    ds = parse_csv(pull.csv_text)
    # 9001: 1500.50 over three touches. 9002: 100.00 to contact 102, who was seen first.
    # 9006: its contact only has an OFFLINE source, which is not a touch.
    assert attribute(ds, "linear", 120).channels == {
        "direct": 50016,
        "email": 50017,
        "paid_search": 50017,
        "organic_search": 10000,
        "(no touch found)": 25000,
    }
    assert pull.notes == (
        "1 deals that are not closed won",
        "1 won deals without a usable amount",
        "1 won deals without a contact",
        "1 won deals with several contacts (only the one seen first is used)",
        "1 amounts with more than two decimals, rounded",
        "1 OFFLINE sources (imports and integrations, not marketing touches)",
    )


def test_only_get_requests_and_no_personal_properties():
    fake = Fake()
    pull = fake.reader().pull(b"k")
    assert {r.method for r in fake.requests} == {"GET"}
    assert {r.url.path for r in fake.requests} == {
        "/crm/objects/2026-09/contacts",
        "/crm/objects/2026-09/deals",
    }
    asked = " ".join(str(r.url) for r in fake.requests).lower()
    assert not any(word in asked for word in ("email", "firstname", "lastname", "phone"))
    assert ",101," not in pull.csv_text and "\n101," not in pull.csv_text


def test_requests_are_spaced_out():
    fake = Fake()
    fake.reader(requests_per_second=4).pull(b"k")
    assert fake.sleeps == [0.25, 0.25, 0.25]


def test_rate_limit_waits_as_told_then_continues():
    limited = {"policyName": "SECONDLY"}
    fake = Fake(
        httpx.Response(429, json=limited, headers={"Retry-After": "3"}),
        httpx.Response(
            429, json=limited, headers={"X-HubSpot-RateLimit-Interval-Milliseconds": "10000"}
        ),
        httpx.Response(502),
        httpx.ConnectError("down"),
    )
    assert fake.reader().pull(b"k").contacts == 4
    assert [s for s in fake.sleeps if s >= 1] == [3.0, 10.0, 4.0, 8.0]


def test_daily_limit_stops_at_once():
    fake = Fake(httpx.Response(429, json={"policyName": "DAILY"}))
    with pytest.raises(HubSpotError, match="daily"):
        fake.reader().pull(b"k")
    assert len(fake.requests) == 1


@pytest.mark.parametrize(
    ("status", "message"), [(401, "scopes"), (403, "scopes"), (404, "answered 404")]
)
def test_refusals_are_explained_without_the_token(status, message):
    with pytest.raises(HubSpotError, match=message) as error:
        Fake(httpx.Response(status)).reader().pull(b"k")
    assert "secret-token" not in str(error.value)


def test_gives_up_after_the_last_attempt():
    fake = Fake(*[httpx.Response(503)] * 5)
    with pytest.raises(HubSpotError, match="after 5 tries"):
        fake.reader().pull(b"k")


def test_repeated_cursor_does_not_loop_forever():
    data = json.loads((FIXTURES / "contacts_1.json").read_text())
    with pytest.raises(HubSpotError, match="repeated a page"):
        Fake(*[httpx.Response(200, json=data)] * 5).reader().pull(b"k")


def test_missing_source_property_is_an_error_not_an_empty_result():
    data = {"results": [{"id": "1", "properties": {}}]}
    with pytest.raises(HubSpotError, match="hs_latest_source"):
        Fake(httpx.Response(200, json=data)).reader().pull(b"k")


def test_token_is_required():
    with pytest.raises(HubSpotError, match="HUBSPOT_ACCESS_TOKEN"):
        HubSpotReader("")
