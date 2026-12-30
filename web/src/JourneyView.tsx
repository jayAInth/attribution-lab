import { useState } from "react";
import { day, money, percent, plain } from "./lib/format";
import { netCents, type Result } from "./lib/types";

export function JourneyView({ result, currency, label }: { result: Result; currency: string; label: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  if (!result.deals)
    return (
      <section>
        <h2>One sale, step by step</h2>
        <p>The Markov model looks at all journeys together, so it has no result for a single sale. Pick another model.</p>
      </section>
    );
  const longest = result.deals.reduce((a, b) => (b.touches.length > a.touches.length ? b : a));
  const item = result.deals.find((d) => d.deal.id === picked) ?? longest;
  const net = netCents(item.deal);
  return (
    <section>
      <div className="figure-head">
        <div>
          <h2>One sale, step by step</h2>
          <p>
            {money(net, currency)}
            {item.deal.refundCents > 0 && ` after a refund of ${money(item.deal.refundCents, currency)}`}, closed{" "}
            {day(item.deal.closedAt)}. Credit under {label.toLowerCase()}.
          </p>
        </div>
        <label className="lookback">
          Sale
          <select value={item.deal.id} onChange={(e) => setPicked(e.target.value)}>
            {result.deals.map((d) => (
              <option key={d.deal.id} value={d.deal.id}>
                {d.deal.id} ({d.touches.length} {d.touches.length === 1 ? "touch" : "touches"})
              </option>
            ))}
          </select>
        </label>
      </div>
      {item.touches.length === 0 ? (
        <p>No touch was found in the look-back window. The revenue stays visible as its own line and no channel gets it.</p>
      ) : (
        <ol className="journey">
          {item.touches.map((t, i) => (
            <li key={`${t.at}${t.channel}${t.campaign}`} className={item.cents[i] ? undefined : "zero"}>
              <span className="when">{day(t.at)}</span>
              <span className="what">{plain(t.channel)}</span>
              <span className="fill"><i style={{ width: `${net ? (100 * item.cents[i]!) / net : 0}%` }} /></span>
              <span className="num">{percent(item.cents[i]!, net)}</span>
              <span className="num">{money(item.cents[i]!, currency)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
