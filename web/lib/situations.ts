import { Engine } from "./engine";
import { percent, tenths } from "./format";
import { DEFAULT_METHOD } from "./methods";
import { share, spread } from "./summary";

export type Truth = { id: string; title: string; story: string; true_incremental_cents: Record<string, number> };

/** One example file with the result of the default method beside the true effect of each channel. */
export function situation(t: Truth, csv: Uint8Array) {
  const engine = new Engine();
  const file = engine.open(csv, "UTC");
  const built = engine.build(file.first.mapping, 90, false);
  if (!built.ok) throw new Error(`${t.id}.csv gives no result`);
  const s = built.analysis.summary;
  const i = s.methods.indexOf(DEFAULT_METHOD);
  const caused = Object.values(t.true_incremental_cents).reduce((a, b) => a + b, 0);
  const rows = s.channels.map((c) => {
    const r = spread(s, c);
    const real = t.true_incremental_cents[c.name.toLowerCase().replaceAll(" ", "_")] ?? 0;
    return { name: c.name, credit: percent(c.credit[i]!, s.total), range: `${share(r.low)} to ${share(r.high)}`, truth: caused ? share(tenths(real, caused)) : "0.0%" };
  });
  return { id: t.id, title: t.title, story: t.story, rows };
}
