/** The computed result. This, and nothing else about a file, may be sent to the server. */
import { readable } from "./collector";
import { count, credit, percent, plural, SALES, tenths } from "./format";
import { DEFAULT_METHOD, methodName } from "./methods";
import { attribute, buildJourney, MODELS } from "./models";
import { findings } from "./quality";
import { netCents, UNATTRIBUTED, type Dataset } from "./types";

export type Channel = { name: string; credit: number[] };
export type Summary = {
  currency: string;
  /** null when the file has no dates for the touches. */
  lookbackDays: number | null;
  sales: number;
  people: number;
  touches: number;
  total: number;
  refunded: number;
  noTouch: number;
  methods: string[];
  /** Ordered by equal shares, so rows do not jump when the method changes. `credit` follows `methods`. */
  channels: Channel[];
  findings: Record<string, number>;
};
export type LeftOut = { id: string; why: string };
/** `keys` are the internal channel names, in the order of `summary.channels`. They stay in the browser. */
export type Analysis = { summary: Summary; keys: string[]; leftOut: LeftOut[] };

/** Markov solves one system per channel, so the work grows with the fourth power of their number. */
const MARKOV_CHANNELS = 60;
const MAX_JOURNEY_TOUCHES = 3_000_000;
export class TooTangled extends Error {}

export type Source = { ds: Dataset; names: Map<string, string>; dated: boolean; hasMoney: boolean };

export function analyse(src: Source, lookbackDays: number, onStep?: (done: number, total: number) => void): Analysis {
  const { ds, names, dated } = src;
  const window = dated ? lookbackDays : 365;
  let load = 0;
  for (const d of ds.deals) load += ds.touches.get(d.contact)?.length ?? 0;
  if (load > MAX_JOURNEY_TOUCHES)
    throw new TooTangled("One person has a very large number of sales and contacts. The column that tells people apart is probably not the right one.");
  const journeys = ds.deals.map((d) => buildJourney(ds, d, window));
  const channels = new Set<string>();
  for (const group of ds.touches.values()) for (const t of group) channels.add(t.channel);

  const leftOut: LeftOut[] = [];
  const stages = journeys.some((j) => j.lead !== null || j.opportunity !== null);
  const use = MODELS.filter((id) => {
    const why =
      id === "time_decay" && !dated
        ? "needs a date for every contact"
        : (id === "w_shaped" || id === "full_path") && !stages
          ? "needs the dates when people became a lead or a deal was opened"
          : id === "markov" && channels.size > MARKOV_CHANNELS
            ? `works with up to ${MARKOV_CHANNELS} different channels`
            : null;
    if (why) leftOut.push({ id, why });
    return !why;
  });
  const results = use.map((id, i) => {
    onStep?.(i, use.length);
    return attribute(ds, id, window).channels;
  });
  onStep?.(use.length, use.length);
  const base = use.indexOf(DEFAULT_METHOD);
  const keys = [...new Set(results.flatMap((r) => [...r.keys()]))].filter((k) => k !== UNATTRIBUTED);
  const rows = keys
    .map((key) => ({ key, name: names.get(key) ?? readable(key), credit: results.map((r) => r.get(key) ?? 0) }))
    .sort((a, b) => b.credit[base]! - a.credit[base]! || (a.name < b.name ? -1 : 1));
  // Two spellings may be shown the same way. Every row needs its own name.
  const seen = new Map<string, number>();
  for (const r of rows) {
    const n = (seen.get(r.name) ?? 0) + 1;
    seen.set(r.name, n);
    if (n > 1) r.name = `${r.name} (${n})`;
  }
  return {
    summary: {
      currency: src.hasMoney ? ds.currency : SALES,
      lookbackDays: dated ? lookbackDays : null,
      sales: ds.deals.length,
      people: ds.touches.size,
      touches: [...ds.touches.values()].reduce((n, t) => n + t.length, 0),
      total: ds.deals.reduce((n, d) => n + netCents(d), 0),
      refunded: ds.deals.reduce((n, d) => n + d.refundCents, 0),
      noTouch: journeys.reduce((n, j) => n + (j.touches.length ? 0 : netCents(j.deal)), 0),
      methods: use,
      channels: rows.map(({ name, credit }) => ({ name, credit })),
      findings: { ...ds.notices, ...findings(ds, journeys) },
    },
    keys: rows.map((r) => r.key),
    leftOut,
  };
}

export type SaleView = { id: string; closedAt: number | null; total: number; touches: { at: number | null; name: string; credit: number | null }[] };
/** One sale, step by step. A method that looks at all sales together gives no credit for a single one. Stays in the browser. */
export function oneSale(src: Source, id: string, method: string, lookbackDays: number): SaleView | null {
  const deal = src.ds.deals.find((d) => d.id === id);
  if (!deal) return null;
  const window = src.dated ? lookbackDays : 365;
  const item = attribute({ ...src.ds, deals: [deal] }, method, window).deals?.[0];
  const touches = item?.touches ?? buildJourney(src.ds, deal, window).touches;
  return {
    id,
    closedAt: deal.closedAt > 9e11 ? deal.closedAt : null,
    total: netCents(deal),
    touches: touches.map((t, i) => ({ at: src.dated ? t.at : null, name: src.names.get(t.channel) ?? readable(t.channel), credit: item ? item.cents[i]! : null })),
  };
}

export type Spread = { low: number; high: number; lowMethod: string; highMethod: string };
/** Lowest and highest share in tenths of a percent. */
export function spread(s: Summary, c: Channel): Spread {
  const shares = c.credit.map((x) => tenths(x, s.total));
  const low = Math.min(...shares);
  const high = Math.max(...shares);
  return { low, high, lowMethod: s.methods[shares.indexOf(low)]!, highMethod: s.methods[shares.indexOf(high)]! };
}
export const leader = (s: Summary, method: string): Channel | undefined => {
  const i = s.methods.indexOf(method);
  return s.channels.reduce<Channel | undefined>((a, b) => (!a || b.credit[i]! > a.credit[i]! ? b : a), undefined);
};

export type Certainty = { level: "steady" | "depends" | "thin"; label: string; text: string };
const THIN = 30;
export function certainty(s: Summary): Certainty {
  const withTouch = s.sales - (s.findings.deals_without_touch ?? 0);
  if (!s.channels.length) return { level: "thin", label: "No channel to compare", text: "None of these sales has a contact with a channel." };
  if (withTouch < THIN)
    return { level: "thin", label: "Too few sales for a firm picture", text: `Only ${plural(withTouch, "sale")} can be traced to a channel. One more sale could change the order.` };
  const wins = new Map<string, number>();
  for (const m of s.methods) {
    const top = leader(s, m)!.name;
    wins.set(top, (wins.get(top) ?? 0) + 1);
  }
  const order = [...wins].sort((a, b) => b[1] - a[1]);
  if (order.length === 1)
    return { level: "steady", label: "The leader is steady", text: `${order[0]![0]} comes first with every method. The size of its share still changes.` };
  return {
    level: "depends",
    label: "The leader depends on the method",
    text: `${order.map(([name, n], i) => `${name} comes first with ${n}${i ? "" : ` of ${s.methods.length} methods`}`).join(", ")}.`,
  };
}

export const share = (tenth: number): string => `${(tenth / 10).toFixed(1)}%`;
/** The first thing a visitor reads. */
export function headline(s: Summary, method: string): { lead: string; range: string } {
  const top = leader(s, method);
  if (!top) return { lead: "None of these sales has a contact with a channel.", range: "" };
  const i = s.methods.indexOf(method);
  const r = spread(s, top);
  const of = s.currency === SALES ? "sales" : "revenue";
  return {
    lead: `${top.name} gets ${percent(top.credit[i]!, s.total)} of ${of} with this method.`,
    range: r.low === r.high ? "Every method gives it the same share." : `Across all ${s.methods.length} methods it is between ${share(r.low)} and ${share(r.high)}.`,
  };
}

export type Warning = { code: string; title: string; text: string };
/** Only what can change the answer. Everything else is listed under "How we read your file". */
export function warnings(s: Summary): Warning[] {
  const f = s.findings;
  const out: Warning[] = [];
  const add = (code: string, title: string, text: string) => out.push({ code, title, text });
  const part = (n: number, of: number) => (of ? n / of : 0);
  if (f.rows_skipped) add("rows_skipped", `${plural(f.rows_skipped, "row")} left out`, "They could not be read, so their sales and contacts are missing here.");
  if (part(s.noTouch, s.total) >= 0.05)
    add("no_touch", `${percent(s.noTouch, s.total)} of ${s.currency === SALES ? "sales have" : "revenue has"} no known channel`,
      `${s.lookbackDays === null ? "These sales list no channel." : `No contact was found in the ${s.lookbackDays} days before the sale.`} It has its own line and is given to no channel.`);
  if (f.large_deal)
    add("large_deal", f.large_deal === 1 ? "One sale is more than a quarter of the total" : `${f.large_deal} sales are each more than a quarter of the total`,
      "The channels before it can lead because of that one sale.");
  if (part(f.unknown_channel ?? 0, s.touches) >= 0.05)
    add("unknown_channel", `${percent(f.unknown_channel!, s.touches)} of contacts have no recognisable channel`, "They are grouped as “Unknown”. Fill in the channel column, or check the UTM columns.");
  if (part(f.medium_is_source ?? 0, s.touches) >= 0.05)
    add("medium_is_source", "Source and medium may be swapped", `${plural(f.medium_is_source!, "contact")} have a site name such as google as the medium.`);
  if (part(f.tied_key_touch ?? 0, s.sales) >= 0.1)
    add("tied_key_touch", `${plural(f.tied_key_touch!, "sale")} with two contacts at the same time`, "The file does not say which came first, so first touch and last touch are partly arbitrary.");
  if (f.rows_as_sales) add("rows_as_sales", "Each row counts as one sale", "This looks like a report with several sales per row. The shares are right, the number of sales is not.");
  if (s.channels.length > 40) add("many_channels", `${count(s.channels.length)} different channels`, "This may be the campaign column. Fewer, broader channels are easier to compare.");
  return out;
}

const NOTES: Record<string, (n: number) => string> = {
  duplicate_touch: (n) => `${plural(n, "exact copy", "exact copies")} of a contact counted once`,
  email_removed: (n) => `${plural(n, "email address", "email addresses")} removed from channel or campaign names`,
  utm_upper_case: (n) => `${plural(n, "UTM value")} changed to lower case`,
  channel_derived: (n) => `${plural(n, "contact")} got a channel from the UTM values`,
  rows_ignored: (n) => `${plural(n, "row")} left out because of what they record`,
  touch_on_sale: (n) => `${plural(n, "sale")} named a channel, which counts as the last contact`,
  deals_not_won: (n) => `${plural(n, "deal")} without a sale, used only to compare paths`,
  single_touch: (n) => `${plural(n, "sale")} with a single contact. Every method gives the same answer for these`,
  no_lead_date: (n) => `${plural(n, "sale")} without a date for the lead`,
  no_opportunity_date: (n) => `${plural(n, "sale")} without a date when the deal was opened`,
  paid_without_campaign: (n) => `${plural(n, "paid contact")} without a campaign name`,
};
export const notes = (s: Summary): string[] => Object.entries(NOTES).flatMap(([code, text]) => (s.findings[code] ? [text(s.findings[code])] : []));

export const CAUTION =
  "Credit is not proof of cause. It shows who was there before a sale, not what would have happened without them. Before you move budget, pause a channel in one region and compare.";

/** `only` names the filters, so that a copied part is never taken for the whole. */
export function asText(s: Summary, method: string, only = ""): string {
  const h = headline(s, method);
  const i = s.methods.indexOf(method);
  const rows = [...s.channels].sort((a, b) => b.credit[i]! - a.credit[i]!).slice(0, 12);
  return [
    ...(only ? [`Only ${only}.`] : []),
    `${h.lead.replace("this method", `the method “${methodName(method)}”`)} ${h.range}`,
    "",
    ...rows.map((c) => {
      const r = spread(s, c);
      return `${c.name}: ${percent(c.credit[i]!, s.total)}, ${credit(c.credit[i]!, s.currency)} (${share(r.low)} to ${share(r.high)} across methods)`;
    }),
    ...(s.noTouch ? [`No known channel: ${percent(s.noTouch, s.total)}, ${credit(s.noTouch, s.currency)}`] : []),
    "",
    `Based on ${plural(s.sales, "sale")}${s.lookbackDays === null ? "" : ` and contacts up to ${s.lookbackDays} days before`}. ${certainty(s).label}.`,
    CAUTION,
  ].join("\n");
}

/** A cell that starts like a formula would run in a spreadsheet. */
const cell = (v: string | number) => {
  const text = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
export function asCsv(s: Summary): string {
  const lines: (string | number)[][] = [["channel", ...s.methods.flatMap((m) => [`${methodName(m)}: share in %`, `${methodName(m)}: ${s.currency === SALES ? "sales" : s.currency}`])]];
  const row = (name: string, values: number[]) =>
    lines.push([name, ...values.flatMap((c) => [(tenths(c, s.total) / 10).toFixed(1), (c / 100).toFixed(2)])]);
  for (const c of s.channels) row(c.name, c.credit);
  if (s.noTouch) row("No known channel", s.methods.map(() => s.noTouch));
  return `\ufeff${lines.map((l) => l.map(cell).join(",")).join("\r\n")}\r\n`;
}
