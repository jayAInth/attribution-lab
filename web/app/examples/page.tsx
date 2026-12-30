import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import { About } from "@/components/about";
import recorded from "@/data/recorded_answers.json";
import { Engine } from "@/lib/engine";
import { percent, tenths } from "@/lib/format";
import { DEFAULT_METHOD, methodName } from "@/lib/methods";
import { spread, share } from "@/lib/summary";

export const metadata: Metadata = { title: "Examples", description: "Four made-up situations where the true effect of every channel is known, and saved answers to questions." };
export const dynamic = "force-static";

type Truth = { id: string; title: string; story: string; true_incremental_cents: Record<string, number> };
const samples = path.join(process.cwd(), "public/samples");

function situation(t: Truth) {
  const engine = new Engine();
  const file = engine.open(readFileSync(path.join(samples, `${t.id}.csv`)), "UTC");
  const built = engine.build(file.first.mapping, 90, false);
  if (!built.ok) throw new Error(`${t.id}.csv gives no result`);
  const s = built.analysis.summary;
  const i = s.methods.indexOf(DEFAULT_METHOD);
  const caused = Object.values(t.true_incremental_cents).reduce((a, b) => a + b, 0);
  return s.channels.map((c) => {
    const r = spread(s, c);
    const real = t.true_incremental_cents[c.name.toLowerCase().replaceAll(" ", "_")] ?? 0;
    return { name: c.name, credit: percent(c.credit[i]!, s.total), range: `${share(r.low)} to ${share(r.high)}`, truth: caused ? share(tenths(real, caused)) : "0.0%" };
  });
}

export default function Page() {
  const truths = JSON.parse(readFileSync(path.join(samples, "index.json"), "utf8")) as Truth[];
  return (
    <div className="page">
      <h1>Examples</h1>
      <p className="lede">All data here is made up. That is why the last column can show what no real file can: how much each channel really caused.</p>
      <section aria-labelledby="situations">
        <h2 id="situations">Four situations</h2>
        <div className="situations">
          {truths.map((t) => (
            <article key={t.id}>
              <h3>{t.title}</h3>
              <p>{t.story}</p>
              <table className="data-table">
                <thead><tr><th scope="col">Channel</th><th scope="col" className="num">{methodName(DEFAULT_METHOD)}</th><th scope="col" className="num">All methods</th><th scope="col" className="num">True effect</th></tr></thead>
                <tbody>
                  {situation(t).map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td className="num">{r.credit}</td><td className="num">{r.range}</td><td className="num">{r.truth}</td></tr>)}
                </tbody>
              </table>
              <p><Link href={`/?example=${t.id}`}>Open “{t.title}”<span className="sr"> in the tool</span></Link></p>
            </article>
          ))}
        </div>
        <p className="soft">Credit is a share of all revenue. The true effect is a share of the revenue that channels caused, so compare the order, not the last digit.</p>
      </section>
      <section aria-labelledby="files">
        <h2 id="files">Other kinds of files</h2>
        <p>
          <Link href="/?example=deals">A CRM report with one row per sale</Link>, where the channels are a list in one column. <Link href="/?example=german">A German export</Link> with semicolons, German dates and amounts.
        </p>
      </section>
      <section aria-labelledby="answers">
        <h2 id="answers">Saved answers</h2>
        <p>Recorded on {recorded.date} with the command line version of this project, on the data of “Search takes the credit”. They are not live and use the technical names of the methods.</p>
        {recorded.runs.map((r) => (
          <details key={r.question}>
            <summary>{r.question}</summary>
            {r.headline && <p><strong>{r.headline.replaceAll("`", "")}</strong></p>}
            <p>{r.text.replaceAll("`", "")}</p>
          </details>
        ))}
      </section>
      <About />
    </div>
  );
}
