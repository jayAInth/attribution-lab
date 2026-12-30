import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { Engine } from "../lib/engine";
import { bucketLabel, choiceText, months, periodLabel, short, ticks } from "../lib/labels";
import { EXAMPLES } from "../lib/site";
import { asText, certainty, headline, warnings } from "../lib/summary";
import { EVERYTHING, nextOf, startOf, type Choice, type Filter, type Page, type PathRow, type SaleRow, type View } from "../lib/view";

const open = (text: string | Uint8Array) => {
  const engine = new Engine();
  const file = engine.open(typeof text === "string" ? new TextEncoder().encode(text) : text, "Europe/Berlin");
  const built = engine.build(file.first.mapping, 90, false);
  if (!built.ok) throw new Error(JSON.stringify(built));
  return { engine, view: built.view };
};
const sample = (id: string) => open(readFileSync(resolve(import.meta.dirname, `../public/samples/${id}.csv`)));
const is = (key: string, not = false): Filter => ({ kind: "channel", key, name: key, not });
const path = (...keys: string[]): Filter => ({ kind: "path", key: keys.join("\u0001"), name: keys.join(" → "), not: false });
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const credited = (v: View, method: string) => v.analysis.summary.channels.reduce((n, c) => n + c.credit[v.analysis.summary.methods.indexOf(method)]!, v.analysis.summary.noTouch);

describe("the example file", () => {
  let engine: Engine;
  let all: View;
  const look = (part: Partial<Choice>) => engine.view({ ...EVERYTHING, ...part });
  beforeAll(() => ({ engine, view: all } = sample("harvest")));

  test("the line adds up to the tiles, for every step", () => {
    for (const interval of all.intervals) {
      const { buckets } = look({ interval });
      expect(buckets.reduce((n, b) => n + b.revenue, 0)).toBe(all.analysis.summary.total);
      expect(buckets.reduce((n, b) => n + b.sales, 0)).toBe(400);
      expect(buckets.reduce((n, b) => n + b.contacts, 0)).toBe(all.contacts);
      for (let i = 1; i < buckets.length; i++) expect(buckets[i]!.start).toBe(buckets[i - 1]!.end);
    }
    expect(all.intervals).toEqual(["day", "week", "month"]);
    expect(all.interval).toBe("week");
  });
  test("a channel filter and its opposite share all sales between them, and every method still adds up", () => {
    const [yes, no] = [look({ filters: [is("email")] }), look({ filters: [is("email", true)] })];
    expect(yes.analysis.summary.sales + no.analysis.summary.sales).toBe(400);
    expect(yes.analysis.summary.total + no.analysis.summary.total).toBe(all.analysis.summary.total);
    expect(yes.analysis.summary.people + no.analysis.summary.people).toBe(all.analysis.summary.people);
    expect(yes.analysis.keys).toContain("email");
    expect(no.analysis.keys).not.toContain("email");
    for (const v of [yes, no]) for (const m of v.analysis.summary.methods) expect(credited(v, m), m).toBe(v.analysis.summary.total);
    expect(yes.analysis.summary.sales).toBe(all.places[all.analysis.keys.indexOf("email")]!.sales);
  });
  test("a path filter keeps exactly the sales the list counted", () => {
    const row = all.paths.rows[0]!;
    const v = look({ filters: [{ kind: "path", key: row.key, name: "", not: false }] });
    expect([v.analysis.summary.sales, v.analysis.summary.total]).toEqual([row.sales, row.revenue]);
    expect(v.paths.total).toBe(1);
    const none = look({ filters: [path()] });
    expect(none.analysis.summary.noTouch).toBe(none.analysis.summary.total);
    expect(certainty(none.analysis.summary).label).toBe("No channel to compare");
    expect(headline(none.analysis.summary, "linear").lead).toContain("None of these sales");
  });
  test("months add up to the whole, and a month knows its weeks and days", () => {
    const parts = months(all.span!).map((m) => look(m));
    expect(parts.reduce((n, v) => n + v.analysis.summary.sales, 0)).toBe(400);
    const march = look({ from: at(2026, 3, 1), to: at(2026, 4, 1) });
    // The clocks change on 29 March, so one day has 23 hours.
    expect(march.buckets).toHaveLength(31);
    expect(march.intervals).toEqual(["day", "week"]);
    const weeks = look({ from: at(2026, 3, 1), to: at(2026, 4, 1), interval: "week" }).buckets;
    expect(weeks.map((b) => b.partial)).toEqual([true, false, false, false, false, true]);
    expect(bucketLabel(weeks[0]!, "week")).toBe("1 Mar 2026");
  });
  test("two filters are both applied", () => {
    const both = look({ filters: [is("email"), is("webinar")] });
    const rows = engine.list({ kind: "sales", search: "", sort: "revenue", down: true, offset: 0, limit: 1000 }) as Page<SaleRow>;
    expect(rows.total).toBe(both.analysis.summary.sales);
    for (const r of rows.rows) expect(r.steps.map((s) => s.name)).toEqual(expect.arrayContaining(["Email", "Webinar"]));
  });
  test("nothing left is an empty view, not an error", () => {
    const v = look({ from: at(1999, 1, 1), to: at(1999, 2, 1) });
    expect([v.analysis.summary.sales, v.analysis.summary.total, v.days, v.paths.total]).toEqual([0, 0, null, 0]);
    expect(warnings(v.analysis.summary)).toEqual([]);
  });
  test("lists search and sort everything, not only the rows on the page", () => {
    look({});
    const get = (q: object) => engine.list({ kind: "sales", search: "", sort: "revenue", down: true, offset: 0, limit: 5, ...q });
    const big = get({}).rows as SaleRow[];
    expect(big.map((r) => r.revenue)).toEqual(big.map((r) => r.revenue).toSorted((a, b) => b - a));
    expect((get({ down: false }).rows[0] as SaleRow).revenue).toBeLessThan(big[0]!.revenue);
    expect(get({ search: big[3]!.id.toLowerCase() })).toMatchObject({ total: 1, rows: [{ id: big[3]!.id }] });
    expect(get({ search: "no known" }).total).toBe(22);
    expect((get({ offset: 5 }).rows[0] as SaleRow).id).not.toBe(big[0]!.id);
    const paths = engine.list({ kind: "paths", search: "", sort: "steps", down: true, offset: 0, limit: 3 }).rows as PathRow[];
    expect(paths[0]!.steps.length).toBeGreaterThanOrEqual(paths[2]!.steps.length);
  });
  test("a method that looks at all sales together shows the journey without credit", () => {
    const id = all.sales.rows[0]!.id;
    const [shared, whole] = [engine.sale(id, "linear", 90)!, engine.sale(id, "markov", 90)!];
    expect(shared.touches.reduce((n, t) => n + t.credit!, 0)).toBe(shared.total);
    expect(whole.touches.map((t) => t.name)).toEqual(shared.touches.map((t) => t.name));
    expect(whole.touches.every((t) => t.credit === null)).toBe(true);
    expect(engine.sale("nobody", "linear", 90)).toBeNull();
  });
});

test("people who did not buy follow the same filter, because one method compares with them", () => {
  // Every buyer saw Ads. The people who saw Mail only never bought, so without the filter Mail changes the map.
  const { engine } = open(
    ["contact_id,timestamp,event,channel,deal_id,amount", "a,2026-01-01T10:00:00Z,touch,ads,,", "a,2026-01-02T10:00:00Z,won,,1,10.00", "b,2026-01-01T10:00:00Z,touch,mail,,", "c,2026-01-03T10:00:00Z,touch,ads,,", "d,2026-01-01T10:00:00Z,touch,mail,,", "d,2026-01-04T10:00:00Z,won,,2,30.00"].join("\n"),
  );
  const v = engine.view({ ...EVERYTHING, filters: [is("ads")] });
  expect([v.analysis.summary.sales, v.analysis.summary.people]).toEqual([1, 2]);
  expect(v.analysis.keys).toEqual(["ads"]);
  // The buyer that was filtered out must not come back as somebody who did not buy.
  expect(engine.view({ ...EVERYTHING, filters: [is("mail")] }).analysis.summary.people).toBe(2);
  expect(engine.view({ ...EVERYTHING, from: at(2026, 1, 4), to: at(2026, 1, 5) }).analysis.summary.people).toBe(1);
});

test("repeated contacts with one channel are one step", () => {
  const { view } = open("Deal,Revenue,Path\nD1,10.00,Email > Email > Ads\nD2,5.00,Email > Ads\nD3,5.00,Email > Ads > Email\n");
  expect(view.paths.rows[0]).toMatchObject({ sales: 2, revenue: 1500, steps: [{ name: "Email", times: 1 }, { name: "Ads", times: 1 }] });
  expect(view.sales.rows[0]!.steps[0]).toEqual({ name: "Email", times: 2 });
  // No dates at all: no line, and no invented days.
  expect([view.span, view.buckets, view.days, view.sales.rows[0]!.at]).toEqual([null, [], null, null]);
});

test("sale dates without contact dates still give a line, but no days to a sale", () => {
  const { view } = sample("deals");
  expect(view.span).not.toBeNull();
  expect(view.buckets.length).toBeGreaterThan(3);
  expect(view.days).toBeNull();
  expect(view.analysis.summary.lookbackDays).toBeNull();
});

test("weeks start on Monday, and steps follow the calendar", () => {
  expect(startOf(at(2026, 3, 1) + 1e6, "week")).toBe(at(2026, 2, 23));
  expect(nextOf(at(2026, 3, 23), "week")).toBe(at(2026, 3, 30));
  expect(nextOf(at(2026, 12, 1), "month")).toBe(at(2027, 1, 1));
  expect(startOf(at(2026, 7, 9), "year")).toBe(at(2026, 1, 1));
});

test("labels", () => {
  expect([short(51_224_355, "EUR"), short(128_061, "EUR"), short(0, "EUR"), short(1_000_000, "EUR"), short(250, "SALES")]).toEqual(["€512.2k", "€1,281", "€0", "€10k", "2.5"]);
  expect(ticks(37_000)).toEqual([0, 10_000, 20_000, 30_000, 40_000]);
  expect(ticks(3, 5, true)).toEqual([0, 1, 2, 3]);
  expect(ticks(0)).toEqual([0, 1]);
  expect(periodLabel({ from: at(2026, 3, 1), to: at(2026, 4, 1) })).toBe("Mar 2026");
  expect(periodLabel({ from: at(2026, 3, 2), to: at(2026, 3, 9) })).toBe("2 Mar to 8 Mar 2026");
  const choice = { ...EVERYTHING, filters: [is("Email"), is("Ads", true)], from: at(2026, 3, 1), to: at(2026, 4, 1) };
  expect(choiceText(choice)).toBe("sales with Email before them and without Ads before them, from Mar 2026");
  expect(choiceText({ ...EVERYTHING, from: at(2026, 3, 1), to: at(2026, 4, 1) })).toBe("sales from Mar 2026");
  expect(choiceText(EVERYTHING)).toBe("");
  expect(asText(sample("deals").view.analysis.summary, "linear", choiceText(choice)).split("\n")[0]).toBe("Only sales with Email before them and without Ads before them, from Mar 2026.");
});

test("every example opens without questions", () => {
  for (const { id } of EXAMPLES) expect(sample(id).view.analysis.summary.sales, id).toBeGreaterThan(20);
});
