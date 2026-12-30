import { describe, expect, test } from "vitest";
import { Engine, FileProblem, type Built } from "../lib/engine";
import type { Mapping } from "../lib/match";
import { asCsv, certainty, headline, warnings, type Summary } from "../lib/summary";
import { guessDates, guessNumbers, readAmount, readMoment } from "../lib/values";

const bytes = (s: string) => new TextEncoder().encode(s);
function run(file: string | Uint8Array, change: (m: Mapping) => Mapping = (m) => m, skip = false) {
  const engine = new Engine();
  const opened = engine.open(typeof file === "string" ? bytes(file) : file, "Europe/Berlin");
  const checked = engine.check(change(opened.first.mapping));
  const built = checked.gaps.length ? undefined : engine.build(checked.mapping, 90, skip);
  return { opened, checked, built, engine };
}
function summary(built: Built | undefined): Summary {
  if (!built?.ok) throw new Error(JSON.stringify(built));
  return built.analysis.summary;
}
const shares = (s: Summary, method: string) => Object.fromEntries(s.channels.map((c) => [c.name, c.credit[s.methods.indexOf(method)]]));

describe("amounts", () => {
  test.each([
    ["1,234.50", "dot", 123450], ["1.234,50 €", "comma", 123450], ["€ 1.234", "comma", 123400], ["1234", "dot", 123400],
    ["1 234,5", "comma", 123450], ["USD 99.995", "dot", 10000], ["-12,00", "comma", -1200], ["1'234.00", "dot", 123400], ["(5.00)", "dot", -500],
  ] as const)("%s", (text, style, cents) => expect(readAmount(text, style)).toBe(cents));
  test.each([["1.234,50", "dot"], ["12.34", "comma"], ["abc", "dot"], ["", "dot"], ["1,23,456.00", "dot"]] as const)("%s is refused as %s", (text, style) =>
    expect(() => readAmount(text, style)).toThrow());
  test("the column decides, and says when it cannot", () => {
    expect(guessNumbers(["1.234", "99,90"], "dot")).toEqual({ value: "comma", sure: true });
    expect(guessNumbers(["1.234", "2.500"], "comma")).toEqual({ value: "comma", sure: false });
    expect(guessNumbers(["1.234.567"], "dot")).toEqual({ value: "comma", sure: true });
    expect(guessNumbers(["12.5", "12,5"], "dot").sure).toBe(false);
    expect(guessNumbers(["100", "250"], "dot")).toEqual({ value: "dot", sure: true });
  });
});

describe("dates", () => {
  const at = (s: string, order: "dmy" | "mdy" = "dmy", end = false) => new Date(readMoment(s, order, "Europe/Berlin", end).at).toISOString();
  test.each([
    ["2026-03-01T14:30:00Z", "2026-03-01T14:30:00.000Z"], ["2026-03-01 14:30:00+02:00", "2026-03-01T12:30:00.000Z"],
    ["01.03.2026 14:30", "2026-03-01T13:30:00.000Z"], ["01.07.26", "2026-06-30T22:00:00.000Z"], ["1. März 2026", "2026-02-28T23:00:00.000Z"],
    ["Mar 1, 2026 2:30 PM", "2026-03-01T13:30:00.000Z"], ["1772370000", "2026-03-01T13:00:00.000Z"], ["46082", "2026-02-28T23:00:00.000Z"],
    ["2026/03/01", "2026-02-28T23:00:00.000Z"], ["2026-03-01 14:30:00 UTC", "2026-03-01T14:30:00.000Z"],
  ])("%s", (text, iso) => expect(at(text)).toBe(iso));
  test("month first and end of day", () => {
    expect(at("03/01/2026", "mdy")).toBe("2026-02-28T23:00:00.000Z");
    expect(at("01.03.2026", "dmy", true)).toBe("2026-03-01T22:59:59.000Z");
  });
  test.each(["31.02.2026", "13:00", "tomorrow", "2026-13-01", "01.01.1890", "10 Foo 2026"])("%s is refused", (t) => expect(() => at(t)).toThrow());
  test("one 13th settles the order", () => {
    expect(guessDates(["01/02/2026", "03/13/2026"], "dmy")).toEqual({ value: "mdy", sure: true });
    expect(guessDates(["01/02/2026"], "dmy")).toEqual({ value: "dmy", sure: false });
    expect(guessDates(["01.02.2026"], "mdy")).toEqual({ value: "dmy", sure: true });
    expect(guessDates(["13/02/2026", "02/13/2026"], "dmy").sure).toBe(false);
  });
});

const GERMAN = `sep=;
Kundennummer;Datum;Ereignis;Kanal;Auftragsnummer;Umsatz
K1;01.03.2026 09:00;Klick;LinkedIn Ads;;
K1;05.03.2026;Klick;Newsletter Größe;;
K1;07.03.2026;Kauf;;A-1;1.234,50 €
K2;02.03.2026;Besuch;LinkedIn Ads;;
K2;03.03.2026;Kauf;;A-2;500,00 €
K2;04.03.2026;Storno;;A-2;100,00 €
`;
describe("one row per event", () => {
  test("a German export with semicolons, matched without help", () => {
    const { opened, checked, built } = run(GERMAN);
    expect(opened.clear).toBe(false);
    expect(checked.gaps).toEqual([]);
    expect(checked.formats).toEqual({ numbers: "comma", numbersSure: true, dates: "dmy", datesSure: true });
    const s = summary(built);
    expect([s.total, s.refunded, s.sales, s.currency]).toEqual([163450, 10000, 2, "EUR"]);
    expect(shares(s, "first_touch")).toEqual({ "LinkedIn Ads": 163450, "Newsletter Größe": 0 });
    expect(s.methods).not.toContain("w_shaped");
  });
  test("the same file in the old Windows encoding and in UTF-16", () => {
    const old = Uint8Array.from([...GERMAN].map((c) => (c === "€" ? 0x80 : c.charCodeAt(0))));
    const wide = new Uint8Array(2 + GERMAN.length * 2);
    wide.set([0xff, 0xfe]);
    [...GERMAN].forEach((c, i) => wide.set([c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8], 2 + i * 2));
    const want = summary(run(GERMAN).built);
    for (const [data, encoding] of [[old, "Windows-1252"], [wide, "UTF-16"]] as const) {
      const r = run(data);
      expect(r.opened.encoding).toBe(encoding);
      expect(summary(r.built)).toEqual(want);
    }
  });
  test("a sale on a day without a clock time still counts what happened that day", () => {
    const s = summary(run("user id,date,event,channel,revenue\na,2026-03-07 15:00,click,Email,\na,2026-03-07,purchase,,10\n").built);
    expect(s.noTouch).toBe(0);
  });
  test("no event column: a row with an amount is a sale, and its channel counts", () => {
    const { checked, built } = run("user_id\tdate\tchannel\trevenue\na\t2026-01-01\tEmail\t0\na\t2026-01-02\tSearch\t50.00\n");
    expect(checked.mapping.touchOnSale).toBe(true);
    expect(shares(summary(built), "linear")).toEqual({ Email: 2500, Search: 2500 });
  });
  test("unknown words have to be answered", () => {
    const file = "contact_id,timestamp,event,channel,deal_id,amount\na,2026-01-01T00:00:00Z,demo booked,Email,,\na,2026-01-02T00:00:00Z,won,,1,5\n";
    const { opened, checked } = run(file);
    expect(opened.clear).toBe(false);
    expect(checked.gaps.map((g) => g.field)).toEqual(["meanings"]);
    expect(summary(run(file, (m) => ({ ...m, meanings: { ...m.meanings, "demo booked": "touch" } })).built).touches).toBe(1);
  });
  test("no amount column: sales are counted", () => {
    const s = summary(run("contact,date,event,channel\na,2026-01-01,click,Email\na,2026-01-02,click,Ads\na,2026-01-03,won,\n").built);
    expect([s.currency, s.total, shares(s, "linear")]).toEqual(["SALES", 100, { Ads: 50, Email: 50 }]);
  });
  test("bad rows are grouped with row numbers, and can be left out", () => {
    const file = "contact,date,event,channel,order id,amount\na,01.03.2026,click,Email,,\na,99.03.2026,click,Ads,,\na,05.03.2026,won,,1,x\na,06.03.2026,won,,2,7.00\n";
    const { built } = run(file);
    expect(built).toMatchObject({ ok: false, reason: "rows", bad: 2, rows: 4, canSkip: true });
    if (built?.ok === false && built.reason === "rows") expect(built.groups.map((g) => [g.code, g.lines])).toEqual([["bad_timestamp", [3]], ["bad_amount", [4]]]);
    const s = summary(run(file, undefined, true).built);
    expect(s.total).toBe(700);
    expect(warnings(s)[0]!.title).toBe("2 rows left out");
  });
  test("two currencies cannot be skipped away", () => {
    const { built } = run("contact,date,event,channel,order id,amount\na,2026-03-01,click,Email,,\na,2026-03-05,won,,1,€5.00\na,2026-03-06,won,,2,$7.00\n");
    expect(built).toMatchObject({ ok: false, canSkip: false });
  });
  test("no link between contacts and sales is explained", () => {
    expect(run("contact,date,event,channel,amount\na,2026-03-01,click,Email,\nb,2026-03-05,won,,5\n").built).toMatchObject({ ok: false, reason: "result" });
    expect(run("contact,date,event,channel,amount\na,2026-03-01,click,Email,\n", (m) => ({ ...m, meanings: { click: "touch", won: "won" } })).built).toMatchObject({ ok: false, reason: "result" });
  });
});

describe("one row per deal", () => {
  test("a list of channels", () => {
    const { checked, built } = run('Deal,Revenue,Path\nD1,"1,000.00",Webinar > Email > Paid Search\nD2,200.00,Email × 2 > Direct\n');
    expect([checked.mapping.layout, checked.mapping.touchMode, checked.gaps]).toEqual(["deals", "list", []]);
    const s = summary(built);
    expect(s.lookbackDays).toBeNull();
    expect(shares(s, "last_touch")).toMatchObject({ "Paid Search": 100000, Direct: 20000 });
    expect(shares(s, "linear").Email).toBe(33333 + 13334);
    expect(s.methods).toEqual(["first_touch", "last_touch", "linear", "position_based", "markov", "shapley"]);
  });
  test("numbered columns with dates, German names, lost deals", () => {
    const { checked, built } = run(
      "Auftrag;Betrag;Abschlussdatum;Status;Kanal 1;Kanal 1 Datum;Kanal 2;Kanal 2 Datum\n1;1.000,00;10.03.2026;Gewonnen;Messe;01.03.2026;E-Mail;09.03.2026\n2;500,00;;Verloren;Messe;02.03.2026;;\n",
    );
    expect(checked.gaps).toEqual([]);
    const s = summary(built);
    expect([s.sales, s.total, s.findings.deals_not_won]).toEqual([1, 100000, 1]);
    expect(shares(s, "time_decay")["E-Mail"]).toBeGreaterThan(50000);
  });
  test("first and latest source columns are read in order", () => {
    const { checked, built } = run("Deal name,Amount,Latest source,Original source\nX,10.00,Direct,Organic\n");
    expect(checked.gaps).toEqual([]);
    expect(shares(summary(built), "first_touch")).toEqual({ Direct: 0, Organic: 1000 });
  });
});

describe("files that are not tables", () => {
  test.each([
    ["PK\u0003\u0004xx", /Excel/], ["%PDF-1.7", /PDF/], ["", /empty/], ["a,b\n", /no rows/], ["hello\nworld\n", /one column/i], ['a,b\n"x,1\n', /quotation/], ["a\u0000b,c\n1,2\n", /not a text file/],
  ])("%j", (text, message) => {
    expect(() => run(text)).toThrow(FileProblem);
    expect(() => run(text)).toThrow(message);
  });
  test("too many rows", () => expect(() => run(`a,b\n${"1,2\n".repeat(200_001)}`)).toThrow(/200,000/));
});

test("200,000 rows are calculated in one go", () => {
  const rows = ["contact_id,timestamp,event,channel,deal_id,amount"];
  for (let i = 0; rows.length < 200_000; i++) {
    for (let k = 0; k < 7; k++) rows.push(`p${i},2026-03-${String(1 + k).padStart(2, "0")} 10:00,touch,channel ${(i * 7 + k * k) % 11},,`);
    rows.push(`p${i},2026-03-09 10:00,won,,d${i},${i % 900}.50`);
  }
  const start = performance.now();
  const { opened, built } = run(rows.slice(0, 200_001).join("\n"));
  expect(opened.clear).toBe(true);
  expect(summary(built).sales).toBeGreaterThan(24_000);
  console.info(`200,000 rows: ${Math.round(performance.now() - start)} ms`);
});

test("the CSV cannot carry a formula, and the words follow the numbers", () => {
  const s = summary(run("contact,date,event,channel,amount\na,2026-03-01,click,=cmd(),\na,2026-03-05,won,,5\n").built);
  expect(asCsv(s)).toContain("'=cmd()");
  expect(certainty(s).level).toBe("thin");
  expect(headline(s, "linear")).toEqual({ lead: "=cmd() gets 100.0% of revenue with this method.", range: "Every method gives it the same share." });
});
