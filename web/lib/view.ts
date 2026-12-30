/** Everything the dashboard shows for one choice of filters, dates and contact window. Runs in the worker. */
import { readable } from "./collector";
import { buildJourney, type Journey } from "./models";
import { analyse, type Analysis, type Source } from "./summary";
import { compareText, DAY_MS, netCents, type Dataset, type Touch } from "./types";

export type Filter = { kind: "channel" | "path"; not: boolean; key: string; name: string };
export type Interval = "day" | "week" | "month" | "year";
export type Choice = {
  lookback: number;
  filters: Filter[];
  /** Local start of the first day and of the day after the last one. */
  from: number | null;
  to: number | null;
  interval: Interval | null;
};
export const EVERYTHING: Choice = { lookback: 90, filters: [], from: null, to: null, interval: null };

export type Bucket = {
  start: number;
  end: number;
  /** The data covers only a part of this week, month or year. */
  partial: boolean;
  revenue: number;
  sales: number;
  contacts: number;
  /** Median days from the first contact to the sale. */
  days: number | null;
};
export type Step = { name: string; times: number };
export type PathRow = { key: string; steps: Step[]; sales: number; revenue: number };
export type SaleRow = { id: string; at: number | null; revenue: number; contacts: number; steps: Step[] };
/** Where a channel stands in the journeys of the sales on the page. Same order as `analysis.summary.channels`. */
export type Place = { sales: number; revenue: number; contacts: number; first: number; last: number };
export type View = {
  analysis: Analysis;
  /** Names of all channels in the file, for the filter menu. */
  channels: { key: string; name: string }[];
  places: Place[];
  contacts: number;
  days: number | null;
  buckets: Bucket[];
  interval: Interval;
  intervals: Interval[];
  /** First and last sale in the whole file. null when sales have no date. */
  span: { first: number; last: number } | null;
  allSales: number;
  /** The rows of the two lists on the page. */
  paths: { rows: PathRow[]; total: number };
  sales: { rows: SaleRow[]; total: number };
};
export type Query = { kind: "paths" | "sales"; search: string; sort: string; down: boolean; offset: number; limit: number };
export type Page<R = PathRow | SaleRow> = { rows: R[]; total: number };
export const ROWS = 9;

/** Rows without a date for the sale are placed long ago so that their order stays. Those times are never shown. */
export const realDate = (ms: number) => ms > 9e11;
const NO_CONTACT = "";

export function startOf(ms: number, by: Interval): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  if (by === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (by === "month" || by === "year") d.setDate(1);
  if (by === "year") d.setMonth(0);
  return d.getTime();
}
export function nextOf(ms: number, by: Interval): number {
  const d = new Date(ms);
  if (by === "day") d.setDate(d.getDate() + 1);
  else if (by === "week") d.setDate(d.getDate() + 7);
  else if (by === "month") d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
  return d.getTime();
}

/** Contacts with the same channel in a row are one step. */
const runs = (touches: Touch[]): { channel: string; times: number }[] => {
  const out: { channel: string; times: number }[] = [];
  for (const { channel } of touches) {
    if (out.at(-1)?.channel === channel) out.at(-1)!.times++;
    else out.push({ channel, times: 1 });
  }
  return out;
};
export const pathKey = (touches: Touch[]): string => runs(touches).map((r) => r.channel).join("\u0001") || NO_CONTACT;

const middle = (values: number[]): number | null => {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const m = values.length >> 1;
  return values.length % 2 ? values[m]! : (values[m - 1]! + values[m]!) / 2;
};

/** The sales and people that match. People who did not buy are filtered by the same rules, because one method uses them. */
export function select(src: Source, c: Choice): { ds: Dataset; journeys: Journey[] } {
  const window = src.dated ? c.lookback : 365;
  const all = src.ds.deals.map((d) => buildJourney(src.ds, d, window));
  const from = c.from ?? -Infinity;
  const to = c.to ?? Infinity;
  if (!c.filters.length && from === -Infinity && to === Infinity) return { ds: src.ds, journeys: all };
  const fits = (touches: Touch[]) => {
    let path: string | undefined;
    return c.filters.every((f) => {
      const hit = f.kind === "channel" ? touches.some((t) => t.channel === f.key) : (path ??= pathKey(touches)) === f.key;
      return hit !== f.not;
    });
  };
  const journeys = all.filter((j) => j.deal.closedAt >= from && j.deal.closedAt < to && fits(j.touches));
  const buyers = new Set(src.ds.deals.map((d) => d.contact));
  const kept = new Set(journeys.map((j) => j.deal.contact));
  const touches = new Map(
    [...src.ds.touches].filter(([contact, group]) => {
      if (buyers.has(contact)) return kept.has(contact);
      const end = group.at(-1)?.at;
      return end !== undefined && end >= from && end < to && fits(group.filter((t) => t.at >= end - window * DAY_MS));
    }),
  );
  return { ds: { ...src.ds, deals: journeys.map((j) => j.deal), touches }, journeys };
}

const DAY_LIMITS: [Interval, number][] = [["day", 370], ["week", 370 * 5], ["month", 370 * 20], ["year", Infinity]];

export class Lens {
  private journeys: Journey[] = [];
  private rows: PathRow[] = [];
  constructor(private readonly src: Source) {}

  private steps(touches: Touch[]): Step[] {
    return runs(touches).map((r) => ({ name: this.nameOf(r.channel), times: r.times }));
  }
  private nameOf(key: string) {
    return this.src.names.get(key) ?? readable(key);
  }

  look(c: Choice, onStep?: (done: number, total: number) => void): View {
    const { src } = this;
    const { ds, journeys } = select(src, c);
    const analysis = analyse({ ...src, ds }, c.lookback, onStep);
    this.journeys = journeys;

    const places = new Map<string, Place>();
    const paths = new Map<string, PathRow>();
    let contacts = 0;
    for (const j of journeys) {
      const revenue = netCents(j.deal);
      contacts += j.touches.length;
      j.touches.forEach((t, i) => {
        const p = places.get(t.channel) ?? { sales: 0, revenue: 0, contacts: 0, first: 0, last: 0 };
        p.contacts++;
        if (i === 0) p.first++;
        if (i === j.touches.length - 1) p.last++;
        places.set(t.channel, p);
      });
      for (const channel of new Set(j.touches.map((t) => t.channel))) {
        const p = places.get(channel)!;
        p.sales++;
        p.revenue += revenue;
      }
      const key = pathKey(j.touches);
      const row = paths.get(key) ?? { key, steps: this.steps(j.touches).map((s) => ({ ...s, times: 1 })), sales: 0, revenue: 0 };
      row.sales++;
      row.revenue += revenue;
      paths.set(key, row);
    }
    this.rows = [...paths.values()];
    const channels = new Set<string>();
    for (const group of src.ds.touches.values()) for (const t of group) channels.add(t.channel);
    return {
      analysis,
      channels: [...channels].map((key) => ({ key, name: this.nameOf(key) })).sort((a, b) => a.name.localeCompare(b.name)),
      places: analysis.keys.map((k) => places.get(k) ?? { sales: 0, revenue: 0, contacts: 0, first: 0, last: 0 }),
      contacts,
      days: middle(journeys.flatMap((j) => this.waited(j))),
      allSales: src.ds.deals.length,
      paths: this.list({ kind: "paths", search: "", sort: "sales", down: true, offset: 0, limit: ROWS }) as Page<PathRow>,
      sales: this.list({ kind: "sales", search: "", sort: "revenue", down: true, offset: 0, limit: ROWS }) as Page<SaleRow>,
      ...this.overTime(c, journeys),
    };
  }

  private waited = (j: Journey): number[] => (this.src.dated && j.touches.length ? [(j.deal.closedAt - j.touches[0]!.at) / DAY_MS] : []);

  private overTime(c: Choice, journeys: Journey[]): Pick<View, "buckets" | "interval" | "intervals" | "span"> {
    let first = Infinity;
    let last = -Infinity;
    for (const { closedAt } of this.src.ds.deals) {
      if (!realDate(closedAt)) return { buckets: [], interval: "day", intervals: [], span: null };
      first = Math.min(first, closedAt);
      last = Math.max(last, closedAt);
    }
    if (first > last) return { buckets: [], interval: "day", intervals: [], span: null };
    const start = c.from ?? startOf(first, "day");
    const end = c.to ?? nextOf(startOf(last, "day"), "day");
    const length = (end - start) / DAY_MS;
    const intervals = DAY_LIMITS.filter(([, most], i) => length <= most && (i === 0 || length > [0, 7, 31, 366][i]!)).map(([by]) => by);
    const auto: Interval = length <= 45 ? "day" : length <= 280 ? "week" : length <= 370 * 6 ? "month" : "year";
    const interval = c.interval && intervals.includes(c.interval) ? c.interval : intervals.includes(auto) ? auto : intervals[0]!;
    const buckets: Bucket[] = [];
    const index = new Map<number, number>();
    for (let at = startOf(start, interval); at < end; at = nextOf(at, interval)) {
      index.set(at, buckets.length);
      const until = nextOf(at, interval);
      buckets.push({ start: Math.max(at, start), end: Math.min(until, end), partial: at < start || until > end, revenue: 0, sales: 0, contacts: 0, days: null });
    }
    const waits = buckets.map((): number[] => []);
    for (const j of journeys) {
      const i = index.get(startOf(j.deal.closedAt, interval))!;
      const b = buckets[i]!;
      b.revenue += netCents(j.deal);
      b.sales++;
      b.contacts += j.touches.length;
      waits[i]!.push(...this.waited(j));
    }
    buckets.forEach((b, i) => (b.days = middle(waits[i]!)));
    return { buckets, interval, intervals, span: { first, last } };
  }

  /** One page of the full lists. Searching and sorting happen here, so nothing is cut off first. */
  list(q: Query): Page {
    const wanted = q.search.trim().toLowerCase();
    const sign = q.down ? -1 : 1;
    const has = (steps: Step[]) => (steps.length ? steps.map((s) => s.name).join(" ") : "no known channel").toLowerCase().includes(wanted);
    if (q.kind === "paths") {
      const by = { sales: (r: PathRow) => r.sales, revenue: (r: PathRow) => r.revenue, steps: (r: PathRow) => r.steps.length }[q.sort] ?? ((r: PathRow) => r.sales);
      const rows = this.rows.filter((r) => !wanted || has(r.steps)).sort((a, b) => sign * (by(a) - by(b)) || b.revenue - a.revenue || compareText(a.key, b.key));
      return { rows: rows.slice(q.offset, q.offset + q.limit), total: rows.length };
    }
    const by = { at: (j: Journey) => j.deal.closedAt, revenue: (j: Journey) => netCents(j.deal), contacts: (j: Journey) => j.touches.length }[q.sort] ?? ((j: Journey) => netCents(j.deal));
    const rows = this.journeys
      .filter((j) => !wanted || j.deal.id.toLowerCase().includes(wanted) || has(this.steps(j.touches)))
      .sort((a, b) => sign * (by(a) - by(b)) || compareText(a.deal.id, b.deal.id));
    return {
      rows: rows.slice(q.offset, q.offset + q.limit).map((j) => ({
        id: j.deal.id, at: realDate(j.deal.closedAt) ? j.deal.closedAt : null, revenue: netCents(j.deal), contacts: j.touches.length, steps: this.steps(j.touches),
      })),
      total: rows.length,
    };
  }
}
