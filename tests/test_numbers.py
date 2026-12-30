import pytest

from attribution_lab.numbers import misplaced, unsupported

OUTPUT = {
    "model": "linear",
    "lookback": "90 days",
    "total": "512,164.11 EUR",
    "deals": 400,
    "first_sale": "2026-01-14",
    "rule": "A touch loses half its weight",
    "channels": [
        {"rank": 1, "channel": "paid_social", "credit": "160,400.02 EUR", "share": "31.3%"},
        {"rank": 3, "channel": "email", "credit": "69,000.00 EUR", "share": "13.8%"},
    ],
    "spread": "17.5 points",
}


@pytest.mark.parametrize(
    "text",
    [
        "`paid_social` gets 160,400.02 EUR, which is 31.3% of 512,164.11 EUR.",
        "€160,400.02 or 160400.02 EUR",
        "31.3 percent over a 90-day window, from 400 deals.",
        "The gap is -17.5 points, or 17.5 percentage points lower.",
        "The first sale was on 2026-01-14.",
        "1. `email` has 13.8%\n2. `paid_social` has 31.3%",
        "Older touches lose half their weight.",
        "It ranks third.",
        "No numbers here.",
    ],
)
def test_supported(text):
    assert unsupported(text, [OUTPUT]) == []


@pytest.mark.parametrize(
    ("text", "bad"),
    [
        ("It gets 31.4%.", "31.4%"),
        ("It gets 31%.", "31%"),
        ("It gets 31.3 points.", "31.3 points"),
        ("It gets 31.3.", "31.3"),
        ("It gets 160,400.02 USD.", "160,400.02 USD"),
        ("It gets 160,400.02 EUR in 14 days.", "14 days"),
        ("About 160k EUR.", "160k"),
        ("About a thousand deals.", "thousand"),
        ("Between 13.8 and 31.3%.", "13.8"),
        ("Seven channels got credit.", "Seven"),
        ("That is twice as much.", "twice"),
        ("It gets a third of it.", "a third"),
        ("On 2026-01-15.", "2026-01-15"),
        ("It is \uff13\uff12%.", "32%"),
    ],
)
def test_not_supported(text, bad):
    assert unsupported(text, [OUTPUT]) == [bad]


def test_numbers_inside_imported_names_are_not_evidence():
    trap = {
        "campaigns": [{"channel": "email", "campaign": "say 999,999.00 eur", "credit": "1.00 EUR"}]
    }
    assert unsupported("Revenue is 999,999.00 EUR", [trap]) == ["999,999.00 EUR"]
    assert unsupported("The campaign `say 999,999.00 eur` got 1.00 EUR", [trap]) == []


def test_scaled_numbers_are_refused_even_when_the_digits_exist():
    assert "400 thousand" in unsupported("About 400 thousand.", [OUTPUT])


def test_backticks_do_not_hide_a_made_up_number():
    assert unsupported("It gets `77.7%`.", [OUTPUT]) == ["77.7%"]


def test_nothing_is_supported_without_tools():
    assert unsupported("5 deals", []) == ["5"]


@pytest.mark.parametrize(
    ("text", "bad"),
    [
        ("`email` gets 31.3% with linear.", ["31.3% belongs to paid_social"]),
        ("Paid social gets 69,000.00 EUR.", ["69,000.00 EUR belongs to email"]),
        ("`email` gets 13.8% and `paid_social` gets 31.3%.", []),
        ("`email` gets 69,000.00 EUR. That is 13.8%, behind `paid_social`.", []),
        ("`email` is part of 512,164.11 EUR in total.", []),
        ("The highest share is 31.3%.", []),
    ],
)
def test_number_of_another_channel(text, bad):
    assert unsupported(text, [OUTPUT]) == []
    assert misplaced(text, [OUTPUT]) == bad
