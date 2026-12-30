"use client";
import type { CSSProperties } from "react";
import { scaleTop } from "@/lib/chart-image";
import { credit, percent } from "@/lib/format";
import { NO_CHANNEL } from "@/lib/labels";
import { methodName } from "@/lib/methods";
import { headline, share, spread, type Summary } from "@/lib/summary";
import { Tip } from "./ui";

const MOST = 8;
/** One bar per channel for the chosen method, and a thin line from the lowest to the highest share over all methods. */
export function RangeChart({ s, method, onOpen, onAll }: { s: Summary; method: string; onOpen: (name: string) => void; onAll: () => void }) {
  const i = s.methods.indexOf(method);
  const rows = [...s.channels].sort((a, b) => b.credit[i]! - a.credit[i]!);
  const top = scaleTop(s);
  const x = (tenth: number) => `${Math.min(100, tenth / top / 0.1)}%`;
  const step = top > 50 ? 20 : top > 20 ? 10 : 5;
  const scale = Array.from({ length: Math.floor(top / step) + 1 }, (_, n) => n * step);
  const h = headline(s, method);
  if (!rows.length) return <p className="empty">{h.lead}</p>;
  return (
    <div className="range-chart" style={{ "--row": `${Math.max(34, Math.min(46, Math.floor(276 / (Math.min(rows.length, MOST) + (s.noTouch ? 1 : 0)))))}px` } as CSSProperties}>
      <p className="finding"><strong>{h.lead}</strong> {h.range}</p>
      <ul>
        {rows.slice(0, MOST).map((c) => {
          const r = spread(s, c);
          const now = (1000 * c.credit[i]!) / s.total;
          return (
            <li key={c.name}>
              <Tip
                text={<><strong>{percent(c.credit[i]!, s.total)}</strong> {methodName(method)}<br /><strong>{share(r.low)}</strong> lowest, {methodName(r.lowMethod)}<br /><strong>{share(r.high)}</strong> highest, {methodName(r.highMethod)}</>}
              >
                <button type="button" onClick={() => onOpen(c.name)}>
                  <span className="name">{c.name}</span>
                  <span className="plot">
                    {scale.map((t) => <i key={t} className="grid" style={{ left: x(t * 10) }} />)}
                    <span className="bar" style={{ width: x(now) }} />
                    {r.high > r.low && <span className="whisker" style={{ left: x(r.low), width: x(r.high - r.low) }} />}
                  </span>
                  <span className="num strong">{percent(c.credit[i]!, s.total)}</span>
                  <span className="num amount">{credit(c.credit[i]!, s.currency)}</span>
                  <span className="sr">Between {share(r.low)} and {share(r.high)} over all methods. Open details</span>
                </button>
              </Tip>
            </li>
          );
        })}
        {s.noTouch > 0 && (
          <li className="none">
            <span className="name">{NO_CHANNEL}</span>
            <span className="plot">
              {scale.map((t) => <i key={t} className="grid" style={{ left: x(t * 10) }} />)}
              <span className="bar" style={{ width: x((1000 * s.noTouch) / s.total) }} />
            </span>
            <span className="num strong">{percent(s.noTouch, s.total)}</span>
            <span className="num amount">{credit(s.noTouch, s.currency)}</span>
          </li>
        )}
        <li className="scale" aria-hidden="true"><span /><span className="plot">{scale.map((t) => <span key={t} style={{ left: x(t * 10) }}>{t}%</span>)}</span></li>
      </ul>
      <p className="legend">
        <span><i className="k-bar" />{methodName(method)}</span>
        <span><i className="k-whisker" />Lowest to highest of all {s.methods.length} methods</span>
        {rows.length > MOST && <button type="button" className="link" onClick={onAll}>{rows.length - MOST} more channels</button>}
      </p>
    </div>
  );
}
