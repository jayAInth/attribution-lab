/**
 * Read-only questions about one result. Every figure comes back finished, with its unit and with the
 * channel and method it belongs to. The model never calculates and never writes a digit itself.
 */
import { credit, percent, plural, SALES, tenths } from "../format";
import { methodName } from "../methods";
import type { AskResult } from "./input";

export type Fact = {
  text: string;
  /** Index of the channel, or null for figures about the whole file. */
  channel: number | null;
  /** Methods this figure is true for. Empty when it does not depend on one method. */
  methods: string[];
  /** A comparison: the figure is `channel` or `methods` measured against this. */
  than?: { channel?: number; method?: string };
  what: string;
};

export const TOOLS = {
  overview: "Number of sales, total, credit without a known channel, and warnings about the file. No arguments.",
  method: "Share, amount and rank of every channel with one method. Needs method.",
  channel: "Share of one channel with every method, and its lowest and highest share. Needs channel.",
  compare_channels: "Two channels side by side with one method, and the difference. Needs channel, other_channel, method.",
  compare_methods: "What changes for every channel between two methods. Needs method, other_method.",
  dependence: "Lowest and highest share of every channel over all methods, and who comes first with how many methods. No arguments.",
} as const;
export type Tool = keyof typeof TOOLS;
export type Query = { tool: Tool; channel: number | null; other_channel: number | null; method: string | null; other_method: string | null };

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const points = (t: number) => `${(Math.abs(t) / 10).toFixed(1)} percentage points ${t < 0 ? "less" : "more"}`;

export function lookUp(r: AskResult, q: Query): Fact[] {
  const at = (m: string) => r.methods.indexOf(m as AskResult["methods"][number]);
  const valid = (c: number | null): c is number => c !== null && c >= 0 && c < r.channels.length;
  const share = (c: number, m: string) => tenths(r.channels[c]!.credit[at(m)]!, r.total);
  const shareFact = (c: number, m: string): Fact => ({ text: percent(r.channels[c]!.credit[at(m)]!, r.total), channel: c, methods: [m], what: "share" });
  const amountFact = (c: number, m: string): Fact => ({ text: credit(r.channels[c]!.credit[at(m)]!, r.currency), channel: c, methods: [m], what: "credit" });
  const every = r.channels.map((_, c) => c);
  const ends = (c: number): Fact[] => {
    const all = r.methods.map((m) => share(c, m));
    const [low, high] = [Math.min(...all), Math.max(...all)];
    return [["lowest share", low] as const, ["highest share", high] as const].map(([what, t]) => ({
      text: `${(t / 10).toFixed(1)}%`,
      channel: c,
      methods: r.methods.filter((m) => share(c, m) === t),
      what,
    }));
  };
  const unit = r.currency === SALES ? "sales" : "revenue";
  const m = q.method !== null && at(q.method) >= 0 ? q.method : null;
  const n = q.other_method !== null && at(q.other_method) >= 0 ? q.other_method : null;

  switch (q.tool) {
    case "overview":
      return [
        { text: plural(r.sales, "sale"), channel: null, methods: [], what: "sales in the file" },
        { text: `${plural(r.touches, "contact")} with a channel`, channel: null, methods: [], what: "size of the file" },
        { text: credit(r.total, r.currency), channel: null, methods: [], what: `total ${unit} after refunds` },
        { text: `${percent(r.noTouch, r.total)} of ${unit}`, channel: null, methods: [], what: "part without a known channel" },
        ...(r.lookbackDays ? [{ text: plural(r.lookbackDays, "day"), channel: null, methods: [], what: "how long before a sale a contact counts" }] : []),
      ];
    case "method": {
      if (!m) return [];
      const order = [...every].sort((a, b) => r.channels[b]!.credit[at(m)]! - r.channels[a]!.credit[at(m)]!);
      return order.flatMap((c, i) => [shareFact(c, m), amountFact(c, m), { text: ordinal(i + 1), channel: c, methods: [m], what: "rank" }]);
    }
    case "channel":
      return valid(q.channel) ? [...r.methods.map((x) => shareFact(q.channel!, x)), ...ends(q.channel)] : [];
    case "compare_channels": {
      if (!m || !valid(q.channel) || !valid(q.other_channel) || q.channel === q.other_channel) return [];
      const [a, b] = [q.channel, q.other_channel];
      const gap: Fact = { text: points(share(a, m) - share(b, m)), channel: a, methods: [m], than: { channel: b }, what: "difference" };
      return [shareFact(a, m), amountFact(a, m), shareFact(b, m), amountFact(b, m), gap];
    }
    case "compare_methods":
      if (!m || !n || m === n) return [];
      return every.flatMap((c): Fact[] => [shareFact(c, m), shareFact(c, n), { text: points(share(c, n) - share(c, m)), channel: c, methods: [n], than: { method: m }, what: "change" }]);
    case "dependence": {
      const first = new Map<number, string[]>();
      for (const x of r.methods) {
        const top = every.reduce((a, b) => (r.channels[b]!.credit[at(x)]! > r.channels[a]!.credit[at(x)]! ? b : a));
        first.set(top, [...(first.get(top) ?? []), x]);
      }
      return [
        ...every.flatMap((c): Fact[] => {
          const [low, high] = ends(c) as [Fact, Fact];
          const wide = Math.round(Number.parseFloat(high.text) * 10 - Number.parseFloat(low.text) * 10) / 10;
          return [low, high, { text: `a range of ${wide.toFixed(1)} percentage points`, channel: c, methods: [], what: "distance between lowest and highest share" }];
        }),
        ...[...first].map(([c, list]): Fact => ({ text: `first place with ${list.length} of ${r.methods.length} methods`, channel: c, methods: [], what: "gets" })),
      ];
    }
  }
}

export const describeFact = (r: AskResult, f: Fact): string =>
  [
    f.channel === null ? "" : r.channels[f.channel]!.name,
    f.what,
    f.methods.length ? f.methods.map(methodName).join(" / ") : "",
    f.than?.channel !== undefined ? `against ${r.channels[f.than.channel]!.name}` : "",
    f.than?.method ? `against ${methodName(f.than.method)}` : "",
  ].filter(Boolean).join(", ");
