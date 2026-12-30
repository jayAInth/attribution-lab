import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST } from "../app/api/ask/route";
import { checkDraft } from "../lib/ask/check";
import { lookUp, type Fact } from "../lib/ask/facts";
import { toSend, type AskResult } from "../lib/ask/input";
import { MISSING } from "../lib/ask/run";
import { Engine } from "../lib/engine";
import { MemoryStore, useStore } from "../lib/live/quota";
import { warnings } from "../lib/summary";
import { fakeLlm, honest, type Handler } from "./fake-llm";

const engine = new Engine();
const file = readFileSync(new URL("../public/samples/harvest.csv", import.meta.url));
const opened = engine.open(file, "UTC");
const built = engine.build(opened.first.mapping, 90, false);
if (!built.ok) throw new Error("sample");
const summary = built.analysis.summary;
const result: AskResult = toSend(summary, warnings(summary));
const none = { channel: null, other_channel: null, method: null, other_method: null };

describe("a figure must stand with its own channel and method", () => {
  const channels = ["Email", "Paid social", "Q4 promo"];
  const fact = (text: string, channel: number | null, methods: string[], than?: Fact["than"]): Fact => ({ text, channel, methods, than, what: "share" });
  const facts = [
    fact("10.0%", 0, ["linear"]), fact("29.8%", 1, ["linear"]), fact("12.0%", 0, ["last_touch"]),
    fact("19.8 percentage points less", 0, ["linear"], { channel: 1 }), fact("2.0 percentage points more", 0, ["last_touch"], { method: "linear" }),
    fact("400 sales", null, []), fact("9.0%", 0, ["markov", "shapley"]),
  ];
  test.each([
    "[[c1]] gets [[f1]] with [[linear]].",
    "With [[linear]], [[c1]] gets [[f1]] and [[c2]] gets [[f2]].",
    "[[f2]] of revenue goes to [[c2]] and [[f1]] to [[c1]] with [[linear]].",
    "[[c1]] gets [[f1]] with [[linear]] and [[f3]] with [[last_touch]].",
    "[[c1]] moves from [[f1]] ([[linear]]) to [[f3]] ([[last_touch]]).",
    "Paid social gets [[f2]] with Equal shares.",
    "With [[linear]], [[c1]] gets [[f4]] than [[c2]].",
    "[[c1]] gets [[f5]] with [[last_touch]] than with [[linear]].",
    "The file has [[f6]]. Q4 promo is not shown.",
    "[[c1]] gets [[f7]] with [[shapley]].",
    "This does not show that [[c1]] caused [[f1]] with [[linear]].",
  ])("accepted: %s", (s) => expect(checkDraft([s], facts, channels).problems).toEqual([]));
  test.each([
    ["wrong channel", "[[c2]] gets [[f1]] with [[linear]]."],
    ["swapped channels", "With [[linear]], [[c1]] gets [[f2]] and [[c2]] gets [[f1]]."],
    ["swapped after the figure", "[[f1]] goes to [[c2]] and [[f2]] to [[c1]] with [[linear]]."],
    ["wrong method", "[[c1]] gets [[f1]] with [[last_touch]]."],
    ["swapped methods", "[[c1]] gets [[f1]] with [[last_touch]] and [[f3]] with [[linear]]."],
    ["no method at all", "[[c1]] gets [[f1]]."],
    ["comparison the wrong way round", "With [[linear]], [[c2]] gets [[f4]] than [[c1]]."],
    ["methods the wrong way round", "[[c1]] gets [[f5]] with [[linear]] than with [[last_touch]]."],
    ["a list, then figures", "[[c1]] and [[c2]] get [[f1]] and [[f2]] with [[linear]]."],
    ["a digit", "[[c1]] gets 10% with [[linear]] and [[f1]]."],
    ["a number word", "[[c1]] gets [[f1]] with [[linear]], about half."],
    ["an unknown tag", "[[c1]] gets [[f99]] with [[linear]]."],
    ["cause", "[[c1]] generated [[f1]] with [[linear]]."],
    ["no figure", "[[c1]] looks good."],
  ])("refused: %s", (_, s) => expect(checkDraft([s], facts, channels).problems.length).toBeGreaterThan(0));
  test("the method carries over to the next sentence", () =>
    expect(checkDraft(["[[c1]] gets [[f1]] with [[linear]].", "[[c2]] gets [[f2]]."], facts, channels).problems).toEqual([]));
  test("a unit written twice is shown once", () => {
    const text = (s: string) => checkDraft([s], facts, channels).sentences[0]!.map((p) => p.text).join("");
    expect(text("The file has [[f6]] sales in total.")).toBe("The file has 400 sales in total.");
    expect(text("With [[linear]], [[c1]] gets [[f4]] less than [[c2]].")).toBe("With “Equal shares”, Email gets 19.8 percentage points less than Paid social.");
  });
  test("a channel name with digits is a name, not a figure", () => {
    const c = checkDraft(["Q4 promo is behind [[c1]] with [[f1]], [[linear]]."], facts, channels);
    expect(c.problems).toEqual([]);
    expect(c.sentences[0]!.map((p) => p.text).join("")).toBe("Q4 promo is behind Email with 10.0%, “Equal shares”.");
  });
});

test("every figure of every tool is a true figure of the result", () => {
  const all = [
    lookUp(result, { ...none, tool: "overview" }), lookUp(result, { ...none, tool: "dependence" }),
    ...result.methods.map((method) => lookUp(result, { ...none, tool: "method", method })),
    lookUp(result, { ...none, tool: "compare_channels", channel: 0, other_channel: 1, method: "linear" }),
    lookUp(result, { ...none, tool: "compare_methods", method: "first_touch", other_method: "last_touch" }),
  ];
  expect(all.every((f) => f.length > 0)).toBe(true);
  for (const f of all.flat().filter((x) => x.what === "share"))
    expect(Math.abs(Number.parseFloat(f.text) - (100 * result.channels[f.channel!]!.credit[result.methods.indexOf(f.methods[0] as "linear")]!) / result.total)).toBeLessThanOrEqual(0.0500001);
  expect(lookUp(result, { ...none, tool: "channel", channel: 99 })).toEqual([]);
  expect(lookUp(result, { ...none, tool: "method", method: "nonsense" })).toEqual([]);
});

describe("the route", () => {
  let server: Server | undefined;
  let bodies: string[];
  const start = async (handler?: Handler) => {
    const fake = await fakeLlm(handler);
    ({ server, bodies } = fake);
    vi.stubEnv("LLM_BASE_URL", fake.url);
    vi.stubEnv("LLM_API_KEY", "k");
    vi.stubEnv("LLM_MODEL", "m");
  };
  beforeEach(() => useStore(new MemoryStore()));
  afterEach(() => {
    vi.unstubAllEnvs();
    server?.close();
  });
  const post = async (body: unknown) => {
    const r = await POST(new Request("http://x/api/ask", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "1.1.1.1" }, body: JSON.stringify(body) }));
    return (await r.text()).trim().split("\n").map((l) => JSON.parse(l)).at(-1);
  };

  test("answers with checked figures", async () => {
    await start();
    const { data } = await post({ question: "What about last touch?", result });
    expect(data.kind).toBe("answer");
    expect(data.sentences[0].map((p: { text: string }) => p.text).join("")).toBe("Paid social gets 29.8% and Email gets 16.2% with “Last touch”.");
    expect(data.figures).toHaveLength(2);
    expect(bodies).toHaveLength(2);
  });
  test("one bad draft is corrected, two give the figures only", async () => {
    const wrong = (n: number): Handler => (c) => (c.user.includes('"figures"') && c.n <= n ? { sentences: ["[[c1]] gets 99% of everything."] } : honest(c));
    await start(wrong(2));
    expect((await post({ question: "What about last touch?", result })).data.kind).toBe("answer");
    expect(bodies[2]).toContain("was refused");
    server!.close();
    await start(wrong(9));
    const { data } = await post({ question: "What about last touch?", result });
    expect(data.kind).toBe("figures");
    expect(data.figures.length).toBeGreaterThan(5);
    expect(bodies).toHaveLength(3);
  });
  test("a question about cost gets our own fixed text", async () => {
    await start();
    expect((await post({ question: "What is my return on ad spend?", result })).data).toEqual({ kind: "cannot", text: MISSING.cost });
    expect(bodies).toHaveLength(1);
  });
  test("rows, people, long questions and results that do not add up are refused", async () => {
    await start();
    for (const bad of [
      { question: "hi there", result: { ...result, rows: [["anna@example.org"]] } },
      { question: "hi there", result: { ...result, channels: [{ name: "Email", credit: result.methods.map(() => result.total * 2) }] } },
      { question: "x".repeat(301), result },
      { question: " ", result },
    ])
      expect((await post(bad)).code).toBe("bad_input");
    expect(bodies).toHaveLength(0);
  });
  test("nothing from the rows is in what leaves the browser", async () => {
    await start();
    await post({ question: "What about last touch?", result });
    expect(JSON.stringify(result) + bodies.join("")).not.toMatch(/synthetic-|D-0\d|spring|always_on/);
  });
});
