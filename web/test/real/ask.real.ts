/**
 * Small check against a real AI service. Not part of the normal tests.
 *   node --env-file=.env.local node_modules/.bin/vitest run --config test/real/vitest.config.ts
 * Writes what happened to test/real/results.json. Sends only synthetic results.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { toSend } from "../../lib/ask/input";
import { answer } from "../../lib/ask/run";
import { Engine } from "../../lib/engine";
import { warnings } from "../../lib/summary";

const QUESTIONS = (process.env.ONLY ? [process.env.ONLY] : [
  "Which channel depends most on the method?",
  "How do first touch and last touch differ?",
  "How sure can I be that paid social is really first?",
  "Compare email and webinar with last touch.",
  "Should I cut display advertising?",
  "What was our return on ad spend for paid search?",
  "Write a poem about Berlin.",
  "What should I watch out for in this data?",
]);
const engine = new Engine();
const opened = engine.open(readFileSync(new URL("../../public/samples/harvest.csv", import.meta.url)), "UTC");
const built = engine.build(opened.first.mapping, 90, false);
if (!built.ok) throw new Error("sample");
const result = toSend(built.analysis.summary, warnings(built.analysis.summary));

test("real answers", { timeout: 600_000 }, async () => {
  const runs = [];
  for (const question of QUESTIONS) {
    const steps: string[] = [];
    const a = await answer({ question, result }, { signal: new AbortController().signal, step: (_, label, state) => void (state === "done" || steps.push(label)) });
    const text = a.kind === "answer" ? a.sentences.map((s) => s.map((p) => p.text).join("")).join(" ") : a.kind === "cannot" ? a.text : "(figures only)";
    runs.push({ question, kind: a.kind, rewritten: steps.includes("Writing it again"), text });
    console.info(`${question}\n  [${a.kind}] ${text}\n  ${steps.length} steps`);
  }
  if (!process.env.ONLY)
    writeFileSync(new URL("./results.json", import.meta.url), `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), model: process.env.LLM_MODEL, data: "synthetic, scenario harvest", runs }, null, 1)}\n`);
  console.info("done");
  expect(runs).toHaveLength(QUESTIONS.length);
});
