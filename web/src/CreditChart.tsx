import { money, percent, plain, tenths } from "./lib/format";
import { UNATTRIBUTED, type Result } from "./lib/types";

interface Props {
  results: Map<string, Result>;
  model: string;
  total: number;
  currency: string;
  truth: Record<string, number> | null;
}

/** Channels in a fixed order (by linear credit), so rows do not jump when the model changes. */
export function channelOrder(results: Map<string, Result>): string[] {
  const linear = results.get("linear")!.channels;
  const names = new Set([...results.values()].flatMap((r) => [...r.channels.keys()]));
  names.delete(UNATTRIBUTED);
  const order = [...names].sort((a, b) => (linear.get(b) ?? 0) - (linear.get(a) ?? 0) || (a < b ? -1 : 1));
  return linear.has(UNATTRIBUTED) ? [...order, UNATTRIBUTED] : order;
}

export function CreditChart({ results, model, total, currency, truth }: Props) {
  const current = results.get(model)!.channels;
  const caused = truth ? Object.values(truth).reduce((a, b) => a + b, 0) : 0;
  const missing = current.get(UNATTRIBUTED) ?? 0;
  const rows = channelOrder(results).map((channel) => {
    const all = [...results.values()].map((r) => tenths(r.channels.get(channel) ?? 0, total) / 10);
    return {
      channel,
      cents: current.get(channel) ?? 0,
      low: Math.min(...all),
      high: Math.max(...all),
      // True shares are of marketing-driven revenue, so scale them to the revenue that can be credited.
      truth: truth && channel !== UNATTRIBUTED ? ((truth[channel] ?? 0) / caused) * (100 - (100 * missing) / total) : null,
    };
  });
  const top = Math.max(10, Math.ceil(Math.max(...rows.flatMap((r) => [r.high, r.truth ?? 0])) / 10) * 10);
  const x = (value: number) => `${(100 * value) / top}%`;

  return (
    <div className="chart">
      <ul className="legend" aria-hidden="true">
        <li><i className="key-bar" />This model</li>
        <li><i className="key-range" />Lowest to highest of all nine</li>
        {truth && <li><i className="key-truth" />True effect</li>}
      </ul>
      <table>
        <thead>
          <tr>
            <th scope="col">Channel</th>
            <th scope="col"><span className="sr">Chart</span></th>
            <th scope="col">Share</th>
            <th scope="col">Credit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const same = r.low === r.high;
            const range = same ? `${r.low.toFixed(1)}% under every model` : `${r.low.toFixed(1)}% to ${r.high.toFixed(1)}% across models`;
            const note = r.truth === null ? range : `${range}, true effect ${r.truth.toFixed(1)}%`;
            return (
              <tr key={r.channel} className={r.channel === UNATTRIBUTED ? "none" : undefined}>
                <th scope="row">{plain(r.channel)}</th>
                <td className="plot" title={note}>
                  <span className="sr">{note}</span>
                  <span className="bar" style={{ width: x((100 * r.cents) / total) }} />
                  {!same && <span className="range" style={{ left: x(r.low), width: x(r.high - r.low) }} />}
                  {r.truth !== null && <span className="truth" style={{ left: x(r.truth) }} />}
                </td>
                <td className="num">{percent(r.cents, total)}</td>
                <td className="num">{money(r.cents, currency)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
