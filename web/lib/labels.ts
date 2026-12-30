/** Words and numbers for the dashboard. */
import { credit, SALES, day } from "./format";
import type { Bucket, Choice, Filter, Interval, Step } from "./view";

/** `compact` keeps one style on a whole axis. */
export function short(cents: number, currency: string, compact = cents >= 1_000_000): string {
  const value = cents / 100;
  if (currency === SALES) return value.toLocaleString("en-GB", { maximumFractionDigits: 1 });
  if (!compact) return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: value % 1 && value < 100 ? 2 : 0 }).format(value);
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value).replace("K", "k");
}
/** For lists: no cents from 100 up. The exact amount is one click away. */
export const rounded = (cents: number, currency: string): string =>
  currency === SALES || Math.abs(cents) < 10_000 ? credit(cents, currency) : new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);
export const NO_CHANNEL = "No known channel";
export const pathText = (steps: Step[]): string => steps.map((s) => (s.times > 1 ? `${s.name} (${s.times} times)` : s.name)).join(" → ") || NO_CHANNEL;

const MONTH = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });
const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
export const dateRange = (from: number, end: number): string => {
  const last = end - 1;
  if (day(from) === day(last)) return day(from);
  return `${new Date(from).getFullYear() === new Date(last).getFullYear() ? DAY_MONTH.format(from) : day(from)} to ${day(last)}`;
};
export function bucketLabel(b: Bucket, by: Interval): string {
  if (by === "day") return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(b.start);
  if (b.partial || by === "week") return dateRange(b.start, b.end);
  return by === "month" ? MONTH.format(b.start) : String(new Date(b.start).getFullYear());
}
export const tickLabel = (b: Bucket, by: Interval): string => (by === "year" ? String(new Date(b.start).getFullYear()) : by === "month" ? MONTH.format(b.start) : DAY_MONTH.format(b.start));

const isMonth = (from: number, to: number) => {
  const a = new Date(from);
  return a.getDate() === 1 && new Date(a.getFullYear(), a.getMonth() + 1, 1).getTime() === to;
};
export function periodLabel({ from, to }: Pick<Choice, "from" | "to">): string {
  if (from === null || to === null) return "All dates";
  return isMonth(from, to) ? MONTH.format(from) : dateRange(from, to);
}
export type Period = { label: string; from: number; to: number };
export function months(span: { first: number; last: number }): Period[] {
  const out: Period[] = [];
  const end = new Date(span.last);
  for (let y = end.getFullYear(), m = end.getMonth(); out.length < 24; m--) {
    const from = new Date(y, m, 1).getTime();
    const to = new Date(y, m + 1, 1).getTime();
    if (to <= span.first) break;
    out.push({ label: MONTH.format(from), from, to });
  }
  return out;
}

export const filterText = (f: Filter): string =>
  f.kind === "path" ? `sales ${f.not ? "without" : "with"} the path “${f.name}”` : `sales ${f.not ? "without" : "with"} ${f.name} before them`;
/** "" when nothing is filtered. */
export function choiceText(c: Choice): string {
  return [...c.filters.map(filterText), ...(c.from === null ? [] : [`${c.filters.length ? "" : "sales "}from ${periodLabel(c)}`])].join(", ").replaceAll(", sales", " and");
}

/** Round steps for an axis from zero. */
export function ticks(max: number, count = 5, whole = false): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const base = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].find((m) => m * base >= raw)! * base;
  if (whole) step = Math.max(1, Math.ceil(step));
  const out: number[] = [];
  for (let i = 0; i <= Math.ceil(max / step - 1e-9); i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}
