"use client";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { bucketLabel, tickLabel, ticks } from "@/lib/labels";
import type { Bucket, Interval } from "@/lib/view";

type Props = {
  label: string; buckets: Bucket[]; interval: Interval; value: (b: Bucket) => number | null; whole?: boolean;
  format: (v: number) => string; axis: (v: number, top: number) => string; onZoom?: (b: Bucket) => void;
};
const [TOP, BOTTOM, HEIGHT] = [14, 30, 360];

export function LineChart({ label, buckets, interval, value, whole, format, axis, onZoom }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number>();
  const fade = useId();
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const values = buckets.map(value);
  const scale = ticks(Math.max(0, ...values.map((v) => v ?? 0)), 6, whole);
  const top = scale.at(-1)!;
  const left = Math.max(...scale.map((t) => axis(t, top).length)) * 7 + 10;
  const plot = Math.max(1, width - left - 8);
  const x = (i: number) => left + (buckets.length > 1 ? (i * plot) / (buckets.length - 1) : plot / 2);
  const y = (v: number) => TOP + (1 - v / top) * (HEIGHT - TOP - BOTTOM);
  // A gap in the data is a gap in the line.
  const parts: number[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    if (i && values[i - 1] !== null) parts.at(-1)!.push(i);
    else parts.push([i]);
  });
  const line = (ids: number[]) => ids.map((i, n) => `${n ? "L" : "M"}${x(i).toFixed(1)},${y(values[i]!).toFixed(1)}`).join("");
  const step = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(plot / (interval === "month" ? 78 : 66)))));
  const near = (clientX: number) => {
    const px = clientX - box.current!.getBoundingClientRect().left - left;
    return Math.max(0, Math.min(buckets.length - 1, Math.round((px / plot) * (buckets.length - 1))));
  };
  const shown = at === undefined ? undefined : buckets[Math.min(at, buckets.length - 1)];
  const i = shown ? Math.min(at!, buckets.length - 1) : 0;
  const say = (n: number) => `${bucketLabel(buckets[n]!, interval)}: ${values[n] === null ? "no sales" : format(values[n]!)}`;
  const flip = shown && x(i) > width / 2;

  return (
    <div
      className="line-chart" ref={box} tabIndex={0} role="slider" aria-label={`${label} over time. Use the arrow keys to move${onZoom ? ", and Enter to show only that time" : ""}.`}
      aria-valuemin={1} aria-valuemax={buckets.length} aria-valuenow={i + 1} aria-valuetext={say(i)}
      onPointerMove={(e) => setAt(near(e.clientX))} onPointerLeave={() => setAt(undefined)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && setAt((a) => a ?? 0)} onBlur={() => setAt(undefined)}
      onClick={(e) => e.detail && onZoom?.(buckets[near(e.clientX)]!)}
      onKeyDown={(e) => {
        const to = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: buckets.length - 1 }[e.key];
        if (e.key === "Enter" && onZoom) onZoom(buckets[i]!);
        else if (to === undefined) return;
        else setAt(Math.max(0, Math.min(buckets.length - 1, to)));
        e.preventDefault();
      }}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true">
          <defs>
            <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--mark)" stopOpacity="0.16" />
              <stop offset="1" stopColor="var(--mark)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {scale.map((t) => (
            <g key={t}>
              <line x1={left} x2={width - 8} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} className={t ? "grid" : "base"} />
              <text x={left - 8} y={y(t) + 4} textAnchor="end">{axis(t, top)}</text>
            </g>
          ))}
          {buckets.map((b, n) => n % step === 0 && (
            <text key={b.start} x={x(n)} y={HEIGHT - 8} textAnchor={buckets.length === 1 ? "middle" : n === 0 ? "start" : x(n) > width - 40 ? "end" : "middle"}>{tickLabel(b, interval)}</text>
          ))}
          {parts.map((p) => <path key={`a${p[0]}`} d={`${line(p)}L${x(p.at(-1)!)},${y(0)}L${x(p[0]!)},${y(0)}Z`} fill={`url(#${fade})`} />)}
          {parts.flatMap((p) => {
            // A week or month that the data covers only in part is dashed.
            const cut = [p[0]!, p.at(-1)!].map((n) => buckets[n]!.partial);
            const inner = p.slice(cut[0] && p.length > 1 ? 1 : 0, cut[1] && p.length > 1 ? -1 : undefined);
            return [
              inner.length > 0 && <path key={`l${p[0]}`} d={line(inner)} className="line" />,
              cut[0] && p.length > 1 && <path key={`s${p[0]}`} d={line(p.slice(0, 2))} className="line cut" />,
              cut[1] && p.length > 2 && <path key={`e${p[0]}`} d={line(p.slice(-2))} className="line cut" />,
              p.length === 1 && <circle key={`c${p[0]}`} cx={x(p[0]!)} cy={y(values[p[0]!]!)} r="4" className="dot" />,
            ];
          })}
          {shown && (
            <>
              <line x1={x(i)} x2={x(i)} y1={TOP} y2={y(0)} className="cross" />
              {values[i] !== null && <circle cx={x(i)} cy={y(values[i]!)} r="4.5" className="dot" />}
            </>
          )}
        </svg>
      )}
      {shown && (
        <div className="chart-tip" style={flip ? { right: width - x(i) + 12 } : { left: x(i) + 12 }}>
          <p>{label}</p>
          <p><i /><span>{bucketLabel(shown, interval)}</span><strong>{values[i] === null ? "no sales" : format(values[i]!)}</strong></p>
          {(shown.partial || onZoom) && <p className="soft">{shown.partial && <>Only part of this {interval} is in the data<br /></>}{onZoom && "Click to show only this time"}</p>}
        </div>
      )}
    </div>
  );
}
