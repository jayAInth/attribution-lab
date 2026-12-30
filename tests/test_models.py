from collections import Counter
from itertools import combinations
from math import factorial

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from attribution_lab import MODELS, Dataset, Deal, Touch, attribute
from attribution_lab.models import allocate, removal_effects
from attribution_lab.types import DAY_MS, UNATTRIBUTED

CHANNELS = ["ads", "email", "search", "social"]
PER_DEAL = [m for m in MODELS if m != "markov"]
times = st.integers(0, 120 * DAY_MS) | st.sampled_from([0, DAY_MS, 90 * DAY_MS, 120 * DAY_MS])
touches = st.builds(Touch, at=times, channel=st.sampled_from(CHANNELS))


@st.composite
def datasets(draw) -> Dataset:
    groups, deals, leads = {}, [], {}
    for n in range(draw(st.integers(1, 6))):
        contact = f"c{n}"
        found = draw(st.lists(touches, max_size=7))
        if found:
            groups[contact] = tuple(sorted(found, key=lambda t: t.sort_key))
        if draw(st.booleans()):
            leads[contact] = draw(times)
        for d in range(draw(st.integers(0, 3))):
            won = draw(st.integers(0, 10**9))
            deals.append(
                Deal(
                    f"{contact}-{d}",
                    contact,
                    draw(times),
                    won,
                    draw(st.sampled_from([0, won, won // 3])),
                    draw(st.none() | times),
                )
            )
    return Dataset(groups, tuple(deals), leads)


@given(datasets(), st.sampled_from(MODELS), st.integers(1, 200))
@settings(max_examples=600)
def test_credit_always_sums_to_net_revenue(ds, model, lookback):
    result = attribute(ds, model, lookback)
    assert result.total_cents == ds.net_cents
    assert all(cents >= 0 for cents in result.channels.values())
    for item in result.deals or ():
        assert len(item.cents) == len(item.journey.touches)
        assert sum(item.cents) == (item.journey.deal.net_cents if item.cents else 0)


@given(datasets(), st.sampled_from(MODELS), st.randoms())
def test_order_of_contacts_and_deals_does_not_matter(ds, model, rng):
    contacts, deals = list(ds.touches), list(ds.deals)
    rng.shuffle(contacts)
    rng.shuffle(deals)
    other = Dataset({c: ds.touches[c] for c in contacts}, tuple(deals), ds.lead_at)
    assert attribute(ds, model).channels == attribute(other, model).channels


@given(datasets(), st.sampled_from(MODELS), st.integers(-(10**10), 10**10))
def test_moving_every_date_by_the_same_time_changes_nothing(ds, model, shift):
    moved = Dataset(
        {
            c: tuple(Touch(t.at + shift, t.channel) for t in group)
            for c, group in ds.touches.items()
        },
        tuple(
            Deal(
                d.deal_id,
                d.contact,
                d.closed_at + shift,
                d.won_cents,
                d.refund_cents,
                None if d.opportunity_at is None else d.opportunity_at + shift,
            )
            for d in ds.deals
        ),
        {c: at + shift for c, at in ds.lead_at.items()},
    )
    assert attribute(ds, model).channels == attribute(moved, model).channels


@given(st.integers(0, 10**12), st.lists(st.integers(0, 2**40), min_size=1, max_size=12))
def test_allocation_is_exact_and_fair_to_one_cent(cents, weights):
    if sum(weights) == 0:
        weights[0] = 1
    shares = allocate(cents, weights)
    total = sum(weights)
    assert sum(shares) == cents
    for share, weight in zip(shares, weights, strict=True):
        assert abs(share * total - cents * weight) < total
        assert weight or not share


@pytest.mark.parametrize(
    ("cents", "weights"), [(100, []), (100, [0, 0]), (100, [1, -1]), (-1, [1])]
)
def test_allocation_refuses_nonsense(cents, weights):
    with pytest.raises(ValueError):
        allocate(cents, weights)


def journey(*days, model, cents=10_000, **deal):
    group = tuple(Touch(int(d * DAY_MS), f"t{i}") for i, d in enumerate(days))
    ds = Dataset({"c": group}, (Deal("D", "c", 90 * DAY_MS, cents, **deal),))
    return attribute(ds, model).deals[0].cents


def test_later_touches_never_get_less_under_time_decay():
    credit = journey(1, 5, 5, 30, 80, model="time_decay")
    assert list(credit) == sorted(credit)


def test_time_decay_with_very_old_touch_does_not_divide_by_zero():
    ds = Dataset(
        {"c": (Touch(0, "old"), Touch(700 * DAY_MS, "new"))},
        (Deal("D", "c", 700 * DAY_MS, 500),),
    )
    assert attribute(ds, "time_decay", 730).channels == {"new": 500, "old": 0}


def test_position_based_small_journeys():
    assert journey(1, 2, model="position_based") == (5000, 5000)
    assert journey(1, 2, 3, model="position_based") == (4000, 2000, 4000)


def test_missing_both_stages_leaves_first_and_rest():
    assert journey(1, 2, 3, model="w_shaped") == (7500, 1250, 1250)


def test_stage_date_after_the_sale_is_ignored():
    late = journey(1, 2, 3, model="w_shaped", opportunity_at=91 * DAY_MS)
    assert late == journey(1, 2, 3, model="w_shaped")


def test_stage_date_before_every_touch_is_ignored():
    early = journey(1, 2, 3, model="w_shaped", opportunity_at=0)
    assert early == journey(1, 2, 3, model="w_shaped")


def test_ties_are_ordered_by_name_not_by_input_order():
    a, b = Touch(5, "alpha"), Touch(5, "beta")
    assert sorted([b, a], key=lambda t: t.sort_key) == [a, b]


@given(datasets())
def test_shapley_matches_the_full_definition(ds):
    """Compare the shortcut with the textbook formula over every coalition of channels."""
    groups = Counter()
    for item in attribute(ds, "shapley").deals:
        if item.cents:
            channels = frozenset(t.channel for t in item.journey.touches)
            groups[channels] += item.journey.deal.net_cents

    def value(coalition):
        return sum(cents for channels, cents in groups.items() if channels <= coalition)

    n = len(CHANNELS)
    got = attribute(ds, "shapley").channels
    for channel in CHANNELS:
        others = [c for c in CHANNELS if c != channel]
        exact = sum(
            factorial(k)
            * factorial(n - k - 1)
            / factorial(n)
            * (value(frozenset(s) | {channel}) - value(frozenset(s)))
            for k in range(n)
            for s in combinations(others, k)
        )
        # Each deal is rounded on its own, by at most one cent per touch.
        assert abs(got.get(channel, 0) - exact) <= 7 * len(ds.deals) + 0.01


def test_markov_matches_a_hand_calculation():
    paths = [(("a", "b"), True), (("a",), False), (("b",), False)]
    assert removal_effects(paths) == pytest.approx({"a": 0.5, "b": 1.0})


def test_markov_repeated_visits_do_not_change_the_effect():
    once = [(("a", "b"), True), (("a",), False), (("b",), False)]
    twice = [(("a", "a", "a", "b"), True), (("a", "a"), False), (("b",), False)]
    assert removal_effects(twice) == pytest.approx(removal_effects(once))


def test_markov_without_any_sale():
    assert removal_effects([(("a",), False)]) == {}
    ds = Dataset({"c": (Touch(1, "a"),)}, (Deal("D", "c", 5, 100, 100),))
    assert attribute(ds, "markov").total_cents == 0


def test_markov_uses_people_who_never_bought():
    sold = {"c": (Touch(1, "a"), Touch(2, "b"))}
    deal = (Deal("D", "c", 5, 9000),)
    lost = {f"x{i}": (Touch(1, "b"),) for i in range(5)}
    assert (
        attribute(Dataset(sold, deal), "markov").channels
        != attribute(Dataset(sold | lost, deal), "markov").channels
    )


@pytest.mark.parametrize("model", MODELS)
def test_no_deals_and_no_touches(model):
    assert attribute(Dataset({}, ()), model).channels == {}
    lonely = Dataset({}, (Deal("D", "c", 5, 700),))
    assert attribute(lonely, model).channels == {UNATTRIBUTED: 700}


@pytest.mark.parametrize(
    "options", [{"model": "magic"}, {"lookback_days": 0}, {"half_life_days": 0}]
)
def test_bad_options_are_refused(options):
    with pytest.raises(ValueError):
        attribute(Dataset({}, ()), **{"model": "linear", **options})
