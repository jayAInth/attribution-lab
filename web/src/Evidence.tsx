import data from "../../evals/results/model_error.json";
import { MODEL_INFO } from "./lib/models";

type Row = { mean_error: number; ci95: number[]; times_best: number };
const scenarios = Object.values(data.scenarios).filter((s) => Object.keys(s.models).length);
const nothing = data.scenarios.no_effect;
const rows = [...MODEL_INFO, { id: "equal_split", label: "No model: equal split" }];

export function Evidence() {
  return (
    <section>
      <h2>Which model came closest to the truth?</h2>
      <p>
        {data.data_sets_per_scenario} synthetic data sets per situation, {data.contacts_per_data_set} people each. The
        number is the average part of the credit on the wrong channel, with its 95% interval. Lower is better.
      </p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Average error by model and situation">
        <table className="matrix evidence">
          <thead>
            <tr>
              <th scope="col">Model</th>
              {scenarios.map((s) => <th scope="col" key={s.title}>{s.title}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className={m.id === "equal_split" ? "none" : undefined}>
                <th scope="row">{m.label}</th>
                {scenarios.map((s) => {
                  const models = s.models as Record<string, Row>;
                  const r = models[m.id]!;
                  const best = r.mean_error === Math.min(...Object.values(models).map((v) => v.mean_error));
                  return (
                    <td key={s.title} className={best ? "num best" : "num"}>
                      {r.mean_error.toFixed(1)}%{" "}
                      <small>{r.ci95[0]!.toFixed(1)} to {r.ci95[1]!.toFixed(1)}</small>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        No model wins everywhere, and the winner follows from how the situation was built. In the fourth situation
        marketing causes {nothing.revenue_caused_by_marketing_percent.toFixed(0)}% of revenue, and the models still credit
        it with {nothing.revenue_credited_to_marketing_percent.toFixed(0)}%. The rest had no touch at all.
      </p>
    </section>
  );
}
