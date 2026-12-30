/** The same counts as src/attribution_lab/quality.py. Both are tested on fixtures/golden/parity.json. */
import type { Journey } from "./models";
import { netCents, type Dataset } from "./types";

const PAID = new Set(["paid_search", "paid_social", "display", "affiliate"]);
const SOURCES = new Set(["google", "bing", "facebook", "instagram", "linkedin", "tiktok", "twitter", "x", "meta"]);
export const FEW_SALES = 100;

export function findings(ds: Dataset, journeys: Journey[]): Record<string, number> {
  const seen = journeys.filter((j) => j.touches.length);
  const revenue = ds.deals.reduce((sum, d) => sum + netCents(d), 0);
  const tied = ({ touches: t }: Journey) => t.length > 1 && (t[0]!.at === t[1]!.at || t.at(-1)!.at === t.at(-2)!.at);
  const inTouches = { paid: 0, unknown: 0, swapped: 0 };
  for (const group of ds.touches.values())
    for (const t of group) {
      if (PAID.has(t.channel) && !t.campaign) inTouches.paid++;
      if (t.channel === "unknown") inTouches.unknown++;
      if (SOURCES.has(t.medium)) inTouches.swapped++;
    }
  const all: Record<string, number> = {
    deals_without_touch: journeys.length - seen.length,
    single_touch: seen.filter((j) => j.touches.length === 1).length,
    no_lead_date: seen.filter((j) => j.lead === null).length,
    no_opportunity_date: seen.filter((j) => j.opportunity === null).length,
    tied_key_touch: seen.filter(tied).length,
    paid_without_campaign: inTouches.paid,
    unknown_channel: inTouches.unknown,
    medium_is_source: inTouches.swapped,
    large_deal: ds.deals.filter((d) => revenue > 0 && 4 * netCents(d) > revenue).length,
  };
  const found = Object.fromEntries(Object.entries(all).filter(([, n]) => n));
  const sales = seen.filter((j) => netCents(j.deal) > 0).length;
  if (sales < FEW_SALES) found.few_sales = sales;
  return found;
}
