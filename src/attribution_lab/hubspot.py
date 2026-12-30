"""Read-only HubSpot connector. NOT YET TESTED AGAINST A LIVE HUBSPOT ACCOUNT.

Written from the 2026-09 API reference and tested on synthetic replies in the documented
shape (fixtures/hubspot). It only sends GET requests and never asks for names, email
addresses, phone numbers or any other personal property.

Endpoints: GET /crm/objects/2026-09/deals and GET /crm/objects/2026-09/contacts
Scopes:    crm.objects.deals.read and crm.objects.contacts.read
"""

from __future__ import annotations

import csv
import io
import time
from collections import Counter
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

import httpx

from .ingest import pseudonym
from .synth import CSV_COLUMNS

BASE_URL = "https://api.hubapi.com"
VERSION = "2026-09"
DEAL_PROPERTIES = ("amount", "closedate", "createdate", "hs_is_closed_won", "deal_currency_code")
SOURCE = "hs_latest_source"
STAGE = "lifecyclestage"
HISTORY_LIMIT = 45
"""Users report that HubSpot keeps only the 45 newest values. Not stated in the reference."""

CHANNELS = {
    "EMAIL_MARKETING": "email",
    "SOCIAL_MEDIA": "organic_social",
    "REFERRALS": "referral",
    "DIRECT_TRAFFIC": "direct",
}

_NOTES = {
    "not_won": "deals that are not closed won",
    "no_amount": "won deals without a usable amount",
    "no_close_date": "won deals without a close date",
    "no_contact": "won deals without a contact",
    "several_contacts": "won deals with several contacts (only the one seen first is used)",
    "rounded_amount": "amounts with more than two decimals, rounded",
    "offline_source": "OFFLINE sources (imports and integrations, not marketing touches)",
    "history_may_be_cut": f"contacts with {HISTORY_LIMIT} or more source changes (older ones lost)",
}


class HubSpotError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class Pull:
    csv_text: str
    deals: int
    contacts: int
    touches: int
    notes: tuple[str, ...]


class HubSpotReader:
    def __init__(
        self,
        token: str,
        *,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        requests_per_second: float = 8.0,
        attempts: int = 5,
    ) -> None:
        if not token:
            raise HubSpotError("Set HUBSPOT_ACCESS_TOKEN first. See .env.example.")
        self._sleep = sleep
        self._clock = clock
        self._gap = 1.0 / requests_per_second
        self._next_at = 0.0
        self._attempts = attempts
        self._http = httpx.Client(
            base_url=BASE_URL,
            headers={"Authorization": f"Bearer {token}"},
            timeout=30,
            transport=transport,
        )

    def _get(self, path: str, params: dict[str, str]) -> dict[str, Any]:
        problem = ""
        for attempt in range(self._attempts):
            wait = self._next_at - self._clock()
            if wait > 0:
                self._sleep(wait)
            self._next_at = self._clock() + self._gap
            try:
                response = self._http.get(path, params=params)
            except httpx.TransportError as error:
                problem = f"connection problem ({type(error).__name__})"
                self._sleep(2.0**attempt)
                continue
            if response.status_code == 429:
                if _json(response).get("policyName") == "DAILY":
                    raise HubSpotError(
                        "The HubSpot account has used its daily API limit. Try again tomorrow."
                    )
                problem = "rate limit"
                self._sleep(_retry_after(response))
                continue
            if response.status_code >= 500:
                problem = f"HubSpot answered {response.status_code}"
                self._sleep(2.0**attempt)
                continue
            if response.status_code in (401, 403):
                raise HubSpotError(
                    "HubSpot refused the token. It needs the scopes crm.objects.deals.read and"
                    " crm.objects.contacts.read."
                )
            if response.status_code != 200:
                raise HubSpotError(f"HubSpot answered {response.status_code} for {path}.")
            return _json(response)
        raise HubSpotError(f"Gave up on {path} after {self._attempts} tries: {problem}.")

    def _pages(self, kind: str, params: dict[str, str]) -> Iterator[dict[str, Any]]:
        seen: set[str] = set()
        cursor: str | None = None
        while True:
            query = {**params, "after": cursor} if cursor else params
            page = self._get(f"/crm/objects/{VERSION}/{kind}", query)
            if not isinstance(page.get("results"), list):
                raise HubSpotError(f"The {kind} reply has no results list.")
            yield from page["results"]
            after = ((page.get("paging") or {}).get("next") or {}).get("after")
            if not after:
                return
            if after in seen:
                raise HubSpotError(f"HubSpot repeated a page of {kind}. Stopped to avoid a loop.")
            seen.add(after)
            cursor = str(after)

    def pull(self, key: bytes, *, currency: str = "EUR") -> Pull:
        """Read all contacts and won deals and return them as a journey CSV."""
        notes: Counter[str] = Counter()
        rows: list[dict[str, str]] = []
        first_touch: dict[str, str] = {}
        contacts = touches = 0

        # 50 per page because the list endpoint allows fewer records when history is requested.
        history = f"{SOURCE},{STAGE}"
        for item in self._pages("contacts", {"limit": "50", "propertiesWithHistory": history}):
            contacts += 1
            contact = pseudonym(str(item["id"]), key)
            changes = item.get("propertiesWithHistory") or {}
            if contacts == 1 and SOURCE not in changes:
                raise HubSpotError(f"HubSpot did not return the property {SOURCE!r}.")
            sources = changes.get(SOURCE) or []
            notes["history_may_be_cut"] += len(sources) >= HISTORY_LIMIT
            for change in sources:
                value = str(change.get("value") or "")
                if value == "OFFLINE":
                    notes["offline_source"] += 1
                elif value:
                    at = str(change["timestamp"])
                    channel = CHANNELS.get(value, value.lower())
                    rows.append(
                        {
                            "contact_id": contact,
                            "timestamp": at,
                            "event": "touch",
                            "channel": channel,
                        }
                    )
                    first_touch[contact] = min(at, first_touch.get(contact, at))
                    touches += 1
            stages = changes.get(STAGE) or []
            leads = [str(c["timestamp"]) for c in stages if c.get("value") == "lead"]
            if leads:
                rows.append({"contact_id": contact, "timestamp": min(leads), "event": "lead"})

        deals = 0
        query = {
            "limit": "100",
            "properties": ",".join(DEAL_PROPERTIES),
            "associations": "contacts",
        }
        for item in self._pages("deals", query):
            deal_rows = _deal_rows(item, key, currency, first_touch, notes)
            deals += bool(deal_rows)
            rows.extend(deal_rows)

        out = io.StringIO()
        writer = csv.DictWriter(out, CSV_COLUMNS, restval="", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
        found = tuple(f"{notes[k]} {text}" for k, text in _NOTES.items() if notes[k])
        return Pull(out.getvalue(), deals, contacts, touches, found)


def _deal_rows(
    item: dict[str, Any],
    key: bytes,
    currency: str,
    first_touch: dict[str, str],
    notes: Counter[str],
) -> list[dict[str, str]]:
    values = item.get("properties") or {}
    if str(values.get("hs_is_closed_won")).lower() != "true":
        notes["not_won"] += 1
        return []
    try:
        exact = Decimal(str(values.get("amount") or ""))
        if not exact.is_finite() or exact < 0:
            raise InvalidOperation
    except InvalidOperation:
        notes["no_amount"] += 1
        return []
    amount = exact.quantize(Decimal("0.01"), ROUND_HALF_UP)
    notes["rounded_amount"] += amount != exact
    if not values.get("closedate"):
        notes["no_close_date"] += 1
        return []
    linked = ((item.get("associations") or {}).get("contacts") or {}).get("results") or []
    contacts = sorted({pseudonym(str(c["id"]), key) for c in linked})
    if not contacts:
        notes["no_contact"] += 1
        return []
    notes["several_contacts"] += len(contacts) > 1
    contact = min(contacts, key=lambda c: (first_touch.get(c, "9"), c))
    base = {"contact_id": contact, "deal_id": str(item["id"])}
    rows = []
    if values.get("createdate"):
        rows.append({**base, "timestamp": str(values["createdate"]), "event": "opportunity"})
    rows.append(
        {
            **base,
            "timestamp": str(values["closedate"]),
            "event": "won",
            "amount": str(amount),
            "currency": str(values.get("deal_currency_code") or currency),
        }
    )
    return rows


def _json(response: httpx.Response) -> dict[str, Any]:
    try:
        data = response.json()
    except ValueError:
        data = None
    return data if isinstance(data, dict) else {}


def _retry_after(response: httpx.Response) -> float:
    """Use Retry-After if sent, else wait for one rate-limit window (10 seconds by default)."""
    try:
        return min(60.0, max(0.0, float(response.headers["Retry-After"])))
    except (KeyError, ValueError):
        pass
    try:
        window = float(response.headers["X-HubSpot-RateLimit-Interval-Milliseconds"])
        return min(60.0, max(0.0, window / 1000))
    except (KeyError, ValueError):
        return 10.0
