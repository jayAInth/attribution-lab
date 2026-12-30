/** Puts checked rows together into one data set. Used by the strict import and by the flexible one. */
import rules from "../data/channel_rules.json";
import { RowError, type Problem } from "./problems";
import { compareText, compareTouches, netCents, type Dataset, type Deal, type Touch } from "./types";

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
export const LABEL_LIMIT = 80;
const NOT_TWO_DECIMALS = new Set(
  "BHD BIF CLP DJF GNF IQD ISK JOD JPY KMF KRW KWD LYD OMR PYG RWF TND UGX UYI VND VUV XAF XOF XPF".split(" "),
);

const cut = (text: string): string => [...text].slice(0, LABEL_LIMIT).join("");
export const cleanLabel = (text: string): string =>
  cut(text.normalize("NFC").replace(/[\p{C}\p{Z}]/gu, " ").split(" ").filter(Boolean).join(" "));

function deriveChannel(source: string, medium: string): string {
  const rule = rules.rules.find((r) => r.medium.includes(medium) && (r.source.includes("*") || r.source.includes(source)));
  return rule?.channel ?? rules.fallback;
}

type Raw = { channel: string; source: string; medium: string; campaign: string };
type Refund = { line: number; id: string; contact: string; at: number; cents: number };

export class Collector {
  readonly notices: Record<string, number> = {};
  private touches = new Map<string, Map<string, Touch>>();
  private leadAt = new Map<string, number>();
  private opportunities = new Map<string, { at: number; contact: string }>();
  private won = new Map<string, { line: number; deal: Deal }>();
  private refunds: Refund[] = [];
  private currency = "";
  /** channel key -> how it was written in the file -> how often */
  private spellings = new Map<string, Map<string, number>>();

  note(code: string, n = 1) {
    this.notices[code] = (this.notices[code] ?? 0) + n;
  }

  touch(contact: string, at: number, raw: Raw) {
    const value = (name: keyof Raw): string => {
      let text = raw[name];
      if (EMAIL.test(text)) {
        this.note("email_removed");
        text = "(email removed)";
      }
      if ((name === "source" || name === "medium") && text !== text.toLowerCase()) this.note("utm_upper_case");
      if (name !== "channel" && text.includes(" ") && text !== "(email removed)") this.note("utm_space");
      return cut(cleanLabel(text).toLowerCase());
    };
    let channel = value("channel").replace(/[ -]/g, "_");
    const campaign = value("campaign");
    const source = value("source");
    const medium = value("medium");
    if (channel) {
      const written = EMAIL.test(raw.channel) ? "(email removed)" : cleanLabel(raw.channel);
      const seen = this.spellings.get(channel) ?? new Map<string, number>();
      this.spellings.set(channel, seen.set(written, (seen.get(written) ?? 0) + 1));
    } else {
      channel = deriveChannel(source, medium);
      this.note("channel_derived");
    }
    const key = JSON.stringify([at, channel, campaign, source, medium]);
    const group = this.touches.get(contact) ?? new Map<string, Touch>();
    if (group.has(key)) this.note("duplicate_touch");
    this.touches.set(contact, group.set(key, { at, channel, campaign, source, medium }));
  }

  lead(contact: string, at: number) {
    this.leadAt.set(contact, Math.min(at, this.leadAt.get(contact) ?? at));
  }

  dealId(raw: string, event: string): string {
    const id = cut(raw);
    if (!id) throw new RowError("missing_deal_id", `a ${event} row needs a deal_id`);
    return id;
  }

  opportunity(contact: string, at: number, id: string) {
    const known = this.opportunities.get(id);
    if (known && known.contact !== contact) throw new RowError("contact_mismatch", `deal "${id}" has two contacts`);
    this.opportunities.set(id, { at: Math.min(at, known?.at ?? at), contact });
  }

  money(event: "won" | "refund", row: Refund, unit: string) {
    if (!/^[A-Z]{3}$/.test(unit) || NOT_TWO_DECIMALS.has(unit))
      throw new RowError("bad_currency", `currency "${unit}" is not supported`);
    if (this.currency && unit !== this.currency)
      throw new RowError("mixed_currency", `${unit} and ${this.currency} in one file. Convert first`);
    this.currency = unit;
    const { line, id, contact, at, cents } = row;
    if (event === "refund") this.refunds.push(row);
    else if (this.won.has(id)) throw new RowError("duplicate_deal", `deal "${id}" is won twice`);
    else
      this.won.set(id, { line, deal: { id, contact, closedAt: at, wonCents: cents, refundCents: 0, opportunityAt: null } });
  }

  /** Refunds and opportunity dates come last, because a file does not have to be in time order. */
  finish(problems: Problem[]): Dataset {
    for (const { line, id, contact, at, cents } of this.refunds) {
      const deal = this.won.get(id)?.deal;
      if (!deal) problems.push({ line, code: "refund_without_deal", message: `refund for unknown deal "${id}"` });
      else if (deal.contact !== contact)
        problems.push({ line, code: "contact_mismatch", message: `deal "${id}" has two contacts` });
      else if (at < deal.closedAt)
        problems.push({ line, code: "refund_before_sale", message: "the refund is before the sale" });
      else if (cents > netCents(deal))
        problems.push({ line, code: "refund_too_large", message: `refunds for "${id}" exceed its amount` });
      else deal.refundCents += cents;
    }
    for (const [id, { at, contact }] of this.opportunities) {
      const sale = this.won.get(id);
      if (!sale) continue;
      if (sale.deal.contact !== contact)
        problems.push({ line: sale.line, code: "contact_mismatch", message: `deal "${id}" has two contacts` });
      sale.deal.opportunityAt = at;
    }
    return {
      touches: new Map([...this.touches].map(([c, group]) => [c, [...group.values()].sort(compareTouches)])),
      deals: [...this.won.values()].map((w) => w.deal).sort((a, b) => compareText(a.id, b.id)),
      leadAt: this.leadAt,
      currency: this.currency || "EUR",
      notices: this.notices,
    };
  }

  /** A name to show for every channel: the most common spelling in the file, made readable. */
  names(): Map<string, string> {
    const out = new Map<string, string>();
    for (const [key, seen] of this.spellings) {
      const written = [...seen].sort((a, b) => b[1] - a[1])[0]![0];
      out.set(key, readable(written));
    }
    return out;
  }
}

/** paid_search -> Paid search. "LinkedIn Ads" stays as it is. */
export function readable(name: string): string {
  const spaced = name.includes(" ") ? name : name.replaceAll("_", " ");
  return spaced === spaced.toLowerCase() ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : spaced;
}
