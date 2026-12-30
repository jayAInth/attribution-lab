import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { CreditChart } from "./CreditChart";
import { DataPanel, type Sample, type Source } from "./DataPanel";
import { Evidence } from "./Evidence";
import { JourneyView } from "./JourneyView";
import { ModelTable } from "./ModelTable";
import { RecordedAnswers } from "./RecordedAnswers";
import { EXAMPLE } from "./lib/example";
import { plain, tenths } from "./lib/format";
import { ImportFailed, parseCsv, type Problem } from "./lib/ingest";
import { attribute, MODEL_INFO, MODELS, shareError } from "./lib/models";
import { netCents, UNATTRIBUTED, type Dataset, type Result } from "./lib/types";

const REPO =
  "https://github.com/jayAInth/attribution-lab";
const LOOKBACKS = [7, 14, 30, 60, 90, 180];

type Parsed = { ds: Dataset; problems: null } | { ds: null; problems: Problem[] };

function parse(text: string, assumeUtc: boolean): Parsed {
  try {
    return { ds: parseCsv(text, { assumeUtc }), problems: null };
  } catch (error) {
    if (error instanceof ImportFailed) return { ds: null, problems: error.problems };
    throw error;
  }
}

/** The channel whose share changes most between models. */
function widest(results: Map<string, Result>, total: number) {
  let best: { channel: string; low: number; high: number } | null = null;
  const names = new Set([...results.values()].flatMap((r) => [...r.channels.keys()]));
  names.delete(UNATTRIBUTED);
  for (const channel of names) {
    const shares = [...results.values()].map((r) => tenths(r.channels.get(channel) ?? 0, total));
    const [low, high] = [Math.min(...shares), Math.max(...shares)];
    if (!best || high - low > best.high - best.low) best = { channel, low, high };
  }
  return best;
}

export function App() {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [source, setSource] = useState<Source>({ kind: "sample", id: "harvest" });
  const [text, setText] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [assumeUtc, setAssumeUtc] = useState(false);
  const [model, setModel] = useState("last_touch");
  const [lookback, setLookback] = useState(90);

  useEffect(() => {
    fetch("samples/index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then(setSamples)
      .catch(() => setLoadError("The sample list could not be loaded. Your own file still works."));
  }, []);

  const sampleId = source.kind === "sample" ? source.id : null;
  useEffect(() => {
    if (!sampleId) return;
    let current = true;
    setText(null);
    setLoadError("");
    fetch(`samples/${sampleId}.csv`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error())))
      .then((body) => current && setText(body))
      .catch(() => current && setLoadError("This sample could not be loaded. Check your connection."));
    return () => {
      current = false;
    };
  }, [sampleId]);

  const choose = (next: Source, body?: string) => {
    setSource(next);
    if (next.kind === "example") setText(EXAMPLE);
    if (next.kind === "upload") setText(body ?? "");
  };

  const settled = useDeferredValue(text);
  const parsed = useMemo(() => (settled === null ? null : parse(settled, assumeUtc)), [settled, assumeUtc]);
  const ds = parsed?.ds ?? null;
  const results = useMemo(
    () => (ds ? new Map(MODELS.map((m) => [m, attribute(ds, m, lookback)])) : null),
    [ds, lookback],
  );
  const total = ds ? ds.deals.reduce((sum, d) => sum + netCents(d), 0) : 0;
  const truth = samples.find((s) => s.id === sampleId) ?? null;
  const causes = truth && Object.values(truth.true_incremental_cents).some(Boolean) ? truth.true_incremental_cents : null;
  const spread = results && total ? widest(results, total) : null;
  const info = MODEL_INFO.find((m) => m.id === model)!;
  const result = results?.get(model);
  const error = result && causes ? shareError(result.channels, causes) : null;

  return (
    <>
      <header className="top">
        <span className="name">Attribution lab</span>
        <a href={REPO}>Source code</a>
      </header>
      <main>
        <section className="intro">
          <h1>The same sales. Nine models. Different answers.</h1>
          <p aria-live="polite">
            {spread && spread.high > spread.low ? (
              <>
                In this data, <strong>{plain(spread.channel)}</strong> earns{" "}
                <strong>{(spread.low / 10).toFixed(1)}%</strong> or{" "}
                <strong>{(spread.high / 10).toFixed(1)}%</strong> of revenue. Only the model changes.
              </>
            ) : (
              "Attribution models share out the credit for each sale between the marketing contacts before it."
            )}
          </p>
        </section>

        <DataPanel
          samples={samples}
          source={source}
          text={text}
          problems={parsed?.problems ?? null}
          dataset={ds}
          loadError={loadError}
          assumeUtc={assumeUtc}
          onAssumeUtc={setAssumeUtc}
          onChoose={choose}
          onEdit={setText}
        />

        {ds && results && result && total > 0 && (
          <>
            <section className="work" aria-label="Credit by channel">
              <fieldset className="models">
                <legend>Model</legend>
                {MODEL_INFO.map((m) => (
                  <label key={m.id}>
                    <input type="radio" name="model" checked={m.id === model} onChange={() => setModel(m.id)} />
                    <span>{m.label}</span>
                  </label>
                ))}
              </fieldset>
              <div className="figure">
                <div className="figure-head">
                  <div>
                    <h2>Credit by channel, {info.label.toLowerCase()}</h2>
                    <p>{info.rule}</p>
                  </div>
                  <label className="lookback">
                    Look-back
                    <select value={lookback} onChange={(e) => setLookback(Number(e.target.value))}>
                      {LOOKBACKS.map((d) => (
                        <option key={d} value={d}>
                          {d} days
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <CreditChart results={results} model={model} total={total} currency={ds.currency} truth={causes} />
                {error !== null && (
                  <p className="verdict">
                    <strong>{error.toFixed(1)} of every 100 credited euros are on the wrong channel</strong> compared
                    with the known truth. This number exists only because the data is made up. With real data nobody
                    knows it.
                  </p>
                )}
                {truth && !causes && (
                  <p className="verdict">
                    <strong>Here no channel caused any sale.</strong> Everyone would have bought anyway, and every model
                    still hands out the full revenue. No model can warn you about this.
                  </p>
                )}
              </div>
            </section>
            <ModelTable results={results} total={total} truth={causes} model={model} onModel={setModel} />
            <JourneyView key={`${source.kind}${sampleId}`} result={result} currency={ds.currency} label={info.label} />
          </>
        )}
        {ds && total === 0 && <p className="notice">This file has no revenue to share out. Add a row with the event “won”.</p>}

        <Evidence />
        <RecordedAnswers />
        <section className="limits">
          <h2>What this cannot tell you</h2>
          <p>
            Attribution shares out credit for sales that happened. It does not show what would have happened without a
            channel. To learn that, switch the channel off for some regions or people and compare. Use a model to
            describe journeys, and an experiment to decide budgets.
          </p>
        </section>
      </main>
      <footer>MIT licence. All sample data is synthetic. No cookies, no tracking.</footer>
    </>
  );
}
