/** The Python tests in tests/test_golden.py read the same files. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { ImportFailed, parseCsv } from "./ingest";
import { allocate, attribute, MODELS, removalEffects, shareError } from "./models";
import { compareText, netCents } from "./types";

const read = (path: string): string => readFileSync(resolve(import.meta.dirname, "../../..", path), "utf-8");
const golden = (name: string) => JSON.parse(read(`fixtures/golden/${name}`));

describe("results worked out by hand", () => {
  for (const c of golden("hand_cases.json").cases) {
    test(c.name, () => {
      const ds = parseCsv(c.csv);
      for (const [model, expected] of Object.entries(c.expected)) {
        const got = [...attribute(ds, model, c.lookback_days).channels].filter(([, cents]) => cents);
        expect(Object.fromEntries(got), model).toEqual(expected);
      }
    });
  }
});

describe("bad files are refused with line and code", () => {
  for (const c of golden("invalid_cases.json").cases) {
    test(c.name, () => {
      let problems: unknown;
      try {
        parseCsv(c.csv);
      } catch (error) {
        problems = (error as ImportFailed).problems.map((p) => [p.line, p.code]);
      }
      expect(problems).toEqual(c.problems);
    });
  }
});

describe("same cents as the Python library", () => {
  for (const entry of golden("parity.json")) {
    test(`${entry.file}, ${entry.lookback_days} days`, () => {
      const ds = parseCsv(read(entry.file));
      expect(ds.deals.length).toBe(entry.deals);
      expect(ds.notices).toEqual(entry.notices);
      expect(ds.deals.reduce((sum, d) => sum + netCents(d), 0)).toBe(entry.net_cents);
      expect(Object.keys(entry.models)).toEqual(MODELS);
      for (const model of MODELS) {
        expect(Object.fromEntries(attribute(ds, model, entry.lookback_days).channels), model).toEqual(entry.models[model]);
      }
    });
  }
});

test("allocation is exact and refuses nonsense", () => {
  expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
  expect(allocate(0, [1, 2])).toEqual([0, 0]);
  expect(allocate(999_999_999_999, [2 ** 40, 1]).reduce((a, b) => a + b)).toBe(999_999_999_999);
  for (const bad of [[], [0, 0], [1, -1]]) expect(() => allocate(1, bad)).toThrow();
});

test("names are ordered by code point, not by UTF-16 unit", () => {
  expect(["\u{1f600}", "\uff21"].sort(compareText)).toEqual(["\uff21", "\u{1f600}"]);
});

test("no sale means no removal effect", () => {
  expect(removalEffects([[["a"], false]]).size).toBe(0);
});

test("share error", () => {
  const credit = new Map([["a", 100], ["(no touch found)", 900]]);
  expect(shareError(credit, { a: 1, b: 1 })).toBe(50);
  expect(shareError(credit, { a: 7 })).toBe(0);
  expect(shareError(credit, { a: 0 })).toBeNull();
});

test("times without a zone are refused unless UTC is chosen", () => {
  const csv = "contact_id,timestamp,event\nc,2026-01-01 10:00,touch\n";
  expect(() => parseCsv(csv)).toThrow(/no time zone/);
  expect(parseCsv(csv, { assumeUtc: true }).touches.get("c")![0]!.at).toBe(Date.UTC(2026, 0, 1, 10));
});
