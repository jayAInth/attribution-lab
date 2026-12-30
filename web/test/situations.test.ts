import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { type Truth, situation } from "../lib/situations";

// The Examples page shows data/situations.json, because the host has no sample files on disk when it makes the page.
// After a change to the samples or the calculation: UPDATE_SITUATIONS=1 npx vitest run test/situations.test.ts
test("the saved situations match the sample files and the calculation", () => {
  const samples = new URL("../public/samples/", import.meta.url);
  const saved = new URL("../data/situations.json", import.meta.url);
  const truths = JSON.parse(readFileSync(new URL("index.json", samples), "utf8")) as Truth[];
  const now = truths.map((t) => situation(t, readFileSync(new URL(`${t.id}.csv`, samples))));
  if (process.env.UPDATE_SITUATIONS) writeFileSync(saved, `${JSON.stringify(now, null, 2)}\n`);
  expect(JSON.parse(readFileSync(saved, "utf8"))).toEqual(now);
});
