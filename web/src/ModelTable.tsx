import { channelOrder } from "./CreditChart";
import { percent, plain } from "./lib/format";
import { MODEL_INFO, shareError } from "./lib/models";
import type { Result } from "./lib/types";

interface Props {
  results: Map<string, Result>;
  total: number;
  truth: Record<string, number> | null;
  model: string;
  onModel: (id: string) => void;
}

export function ModelTable({ results, total, truth, model, onModel }: Props) {
  const channels = channelOrder(results);
  return (
    <section>
      <h2>All nine side by side</h2>
      <p>Share of revenue. The highest share in each column is bold.</p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Share of revenue by model and channel">
        <table className="matrix">
          <thead>
            <tr>
              <th scope="col">Model</th>
              {channels.map((c) => (
                <th scope="col" key={c}>{plain(c)}</th>
              ))}
              {truth && <th scope="col">Wrong channel</th>}
            </tr>
          </thead>
          <tbody>
            {MODEL_INFO.map((m) => {
              const credit = results.get(m.id)!.channels;
              const error = truth && shareError(credit, truth);
              return (
                <tr key={m.id} className={m.id === model ? "on" : undefined}>
                  <th scope="row">
                    <button type="button" aria-pressed={m.id === model} onClick={() => onModel(m.id)}>
                      {m.label}
                    </button>
                  </th>
                  {channels.map((c) => {
                    const cents = credit.get(c) ?? 0;
                    const shares = [...results.values()].map((r) => r.channels.get(c) ?? 0);
                    const best = cents === Math.max(...shares) && cents > Math.min(...shares);
                    return (
                      <td key={c} className={best ? "num best" : "num"}>{percent(cents, total)}</td>
                    );
                  })}
                  {truth && <td className="num error">{error === null ? "" : `${error!.toFixed(1)}%`}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {truth && <p className="small">“Wrong channel” is the part of the credit that would have to move to match the true effects.</p>}
    </section>
  );
}
