import { z } from "zod";
import { SALES } from "../format";
import { METHODS } from "../methods";
import type { Summary } from "../summary";

export const MAX_CHANNELS = 20;
export const MAX_QUESTION = 300;
const amount = z.number().int().min(0).max(1e14);
const number = z.number().int().min(0).max(1e9);
const ids = Object.keys(METHODS) as [string, ...string[]];

/** Everything the server accepts. Rows, people and sale numbers have no field here, and extra fields are refused. */
export const askInput = z.strictObject({
  question: z.string().trim().min(3, "Write a question first.").max(MAX_QUESTION, `Keep the question under ${MAX_QUESTION} characters.`),
  result: z
    .strictObject({
      currency: z.string().regex(/^[A-Z]{3}$/).or(z.literal(SALES)),
      lookbackDays: z.number().int().min(1).max(730).nullable(),
      sales: number,
      people: number,
      touches: number,
      total: amount.min(1),
      refunded: amount,
      noTouch: amount,
      methods: z.array(z.enum(ids)).min(1).max(ids.length),
      channels: z.array(z.strictObject({ name: z.string().min(1).max(90), credit: z.array(amount).max(ids.length) })).min(1).max(MAX_CHANNELS),
      warnings: z.array(z.string().max(120)).max(10),
    })
    .refine(
      (r) =>
        new Set(r.methods).size === r.methods.length &&
        new Set(r.channels.map((c) => c.name)).size === r.channels.length &&
        r.channels.every((c) => c.credit.length === r.methods.length) &&
        r.methods.every((_, i) => r.channels.reduce((n, c) => n + c.credit[i]!, r.noTouch) <= r.total),
      "These results do not add up. Reload the page and open your file again.",
    ),
});
export type AskInput = z.infer<typeof askInput>;
export type AskResult = AskInput["result"];

/** What leaves the browser. The page shows exactly this object. */
export function toSend(s: Summary, warnings: { title: string }[]): AskResult {
  return {
    currency: s.currency,
    lookbackDays: s.lookbackDays,
    sales: s.sales,
    people: s.people,
    touches: s.touches,
    total: s.total,
    refunded: s.refunded,
    noTouch: s.noTouch,
    methods: s.methods as AskResult["methods"],
    channels: s.channels.slice(0, MAX_CHANNELS).map(({ name, credit }) => ({ name: name.slice(0, 90), credit })),
    warnings: warnings.map((w) => w.title.slice(0, 120)),
  };
}
