import pytest

from attribution_lab import ImportFailed, attribute, parse_csv
from attribution_lab.ingest import derive_channel, pseudonym
from attribution_lab.quality import check
from attribution_lab.synth import SCENARIOS, generate, to_csv

from .helpers import load


def codes(items):
    return {n.code: n.count for n in items}


def test_personal_data_is_not_kept():
    text = (
        "Contact_ID,email,First Name,timestamp,event,channel,utm_campaign\n"
        "zoe@example.com,zoe@example.com,Zoe,2026-01-01T00:00:00Z,touch,email,for zoe@example.com\n"
    )
    ds = parse_csv(text)
    assert "zoe" not in repr(ds).lower()
    assert codes(ds.notices) == {"columns_dropped": 2, "email_removed": 1}


def test_pseudonyms_need_the_key(monkeypatch):
    assert pseudonym("ann", b"1") == pseudonym("ann", b"1") != pseudonym("ann", b"2")
    row = "ann,2026-01-01T00:00:00Z,touch,email"
    assert load(row).touches.keys() != load(row).touches.keys()
    monkeypatch.setenv("ATTRIBUTION_HASH_KEY", "fixed")
    assert load(row).touches.keys() == load(row).touches.keys()


def test_row_order_does_not_matter():
    rows = [
        "c,2026-01-01T00:00:00Z,touch,b",
        "c,2026-01-01T00:00:00Z,touch,a",
        "c,2026-01-03T00:00:00Z,refund,,D,1",
        "c,2026-01-02T00:00:00Z,won,,D,10",
    ]
    one, two = load(*rows, key=b"k"), load(*reversed(rows), key=b"k")
    assert one == two
    assert attribute(one, "first_touch").channels == {"a": 900, "b": 0}


def test_exact_copies_of_a_touch_count_once():
    row = "c,2026-01-01T00:00:00Z,touch,email"
    ds = load(row, row, row)
    assert sum(map(len, ds.touches.values())) == 1
    assert codes(ds.notices) == {"duplicate_touch": 2}


def test_times_without_zone_need_an_explicit_choice():
    row = "c,2026-07-01 12:00,touch,email"
    with pytest.raises(ImportFailed, match="no time zone"):
        load(row)
    berlin = load(row, assume_timezone="Europe/Berlin", key=b"k")
    assert berlin == load("c,2026-07-01T10:00:00Z,touch,email", key=b"k")


def test_time_that_the_clock_change_skipped():
    with pytest.raises(ImportFailed, match="does not exist"):
        load("c,2026-03-29T02:30:00,touch,email", assume_timezone="Europe/Berlin")


def test_unknown_time_zone():
    with pytest.raises(ValueError, match="Unknown time zone"):
        load("c,2026-01-01,touch,email", assume_timezone="Mars/Base")


def test_semicolon_file_with_byte_order_mark():
    ds = parse_csv(
        "\ufeffcontact_id;timestamp;event;channel\r\nc;2026-01-01T00:00:00Z;touch;Paid Search\r\n"
    )
    assert [t.channel for g in ds.touches.values() for t in g] == ["paid_search"]


@pytest.mark.parametrize(
    ("source", "medium", "channel"),
    [
        ("google", "cpc", "paid_search"),
        ("linkedin", "cpc", "paid_social"),
        ("news", "email", "email"),
        ("google", "organic", "organic_search"),
        ("", "", "unknown"),
        ("google", "weird", "unknown"),
    ],
)
def test_channel_from_utm(source, medium, channel):
    assert derive_channel(source, medium) == channel


def test_utm_notices():
    ds = load(
        "c,2026-01-01T00:00:00Z,touch,,,,,Google,cpc,spring sale",
        "c,2026-01-02T00:00:00Z,touch,,,,,cpc,google,",
    )
    found = codes(ds.notices)
    assert found == {"utm_upper_case": 1, "utm_space": 1, "channel_derived": 2}
    more = codes(check(ds, 90))
    assert more["medium_is_source"] == 1
    assert more["unknown_channel"] == 1


def test_quality_findings_about_journeys():
    ds = load(
        "a,2026-01-01T00:00:00Z,touch,display",
        "a,2026-01-01T00:00:00Z,touch,email",
        "a,2026-01-05T00:00:00Z,won,,A,100",
        "b,2026-01-05T00:00:00Z,won,,B,1",
        "c,2026-01-01T00:00:00Z,touch,email",
        "c,2026-01-01T00:00:00Z,lead",
        "c,2026-01-02T00:00:00Z,opportunity,,C",
        "c,2026-01-05T00:00:00Z,won,,C,1",
    )
    assert codes(check(ds, 90)) == {
        "deals_without_touch": 1,
        "single_touch": 1,
        "no_lead_date": 1,
        "no_opportunity_date": 1,
        "tied_key_touch": 1,
        "paid_without_campaign": 1,
        "large_deal": 1,
        "few_sales": 2,
    }


def test_long_and_odd_labels_are_cleaned():
    ds = load('c,2026-01-01T00:00:00Z,touch,email,,,,,,"A\x07 B\n' + "x" * 200 + '"')
    (touch,) = next(iter(ds.touches.values()))
    assert touch.campaign.startswith("a b xxx")
    assert len(touch.campaign) == 80


@pytest.mark.parametrize("spec", SCENARIOS, ids=lambda s: s.name)
def test_generated_data_survives_a_round_trip(spec):
    ds, truth = generate(spec, 200, 1)
    again = parse_csv(to_csv(ds))
    assert again.net_cents == ds.net_cents
    for model in ("w_shaped", "markov"):
        assert attribute(again, model).channels == attribute(ds, model).channels
    assert 0 <= truth.baseline_cents <= truth.expected_cents
    assert (truth.shares() is None) == (spec.name == "no_effect")


def test_known_truth_matches_the_simulated_sales():
    """The calculated expectation must agree with what the random generator really does."""
    spec = SCENARIOS[1]
    real = expected = 0
    for seed in range(20):
        ds, truth = generate(spec, 1000, seed)
        real += ds.net_cents
        expected += truth.expected_cents
    assert real == pytest.approx(expected, rel=0.03)
