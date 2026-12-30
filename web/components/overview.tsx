"use client";
import { ChartNoAxesColumn, Check, ChevronDown, Table2 } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import { useState } from "react";
import { count, credit, percent, plural, SALES } from "@/lib/format";
import { bucketLabel, short } from "@/lib/labels";
import { leader, share, spread } from "@/lib/summary";
import type { Bucket, Interval, View } from "@/lib/view";
import { LineChart } from "./line-chart";
import { RangeChart } from "./range-chart";
import { Tip } from "./ui";

export type Tile = "revenue" | "sales" | "average" | "contacts" | "days" | "leader";
type Metric = { id: Tile; label: string; value: string; full?: string; note?: string; off?: string; whole?: boolean; of?: (b: Bucket) => number | null; format: (v: number) => string; axis: (v: number, top: number) => string };
const one = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });

function metrics({ analysis: { summary: s }, ...v }: View, method: string): Metric[] {
  const money = (c: number) => credit(Math.round(c), s.currency);
  const axis = (c: number, top: number) => short(c, s.currency, top >= 1_000_000);
  const out: Metric[] = [];
  if (s.currency !== SALES) out.push({ id: "revenue", label: "Revenue", value: short(s.total, s.currency), full: `${money(s.total)}${s.refunded ? `, after ${money(s.refunded)} in refunds` : ""}`, of: (b) => b.revenue, format: money, axis });
  out.push({ id: "sales", label: "Sales", value: count(s.sales), note: s.sales < v.allSales ? `of ${count(v.allSales)}` : undefined, of: (b) => b.sales, whole: true, format: (n) => plural(n, "sale"), axis: (n) => count(n) });
  if (s.currency !== SALES) out.push({ id: "average", label: "Average sale", value: s.sales ? short(s.total / s.sales, s.currency) : "None", full: s.sales ? money(s.total / s.sales) : undefined, of: (b) => (b.sales ? b.revenue / b.sales : null), format: money, axis });
  out.push(
    { id: "contacts", label: "Contacts per sale", value: s.sales ? one(v.contacts / s.sales) : "None", of: (b) => (b.sales ? b.contacts / b.sales : null), format: one, axis: (n) => one(n) },
    {
      id: "days", label: "Days to a sale", value: v.days === null ? "Unknown" : one(v.days), note: v.days === null ? undefined : "median",
      off: s.lookbackDays === null ? "The contacts in this file have no dates." : undefined, of: (b) => b.days, format: (n) => `${one(n)} days`, axis: (n) => one(n),
    },
  );
  const top = leader(s, method);
  const r = top && spread(s, top);
  out.push({ id: "leader", label: "Top channel", value: top ? percent(top.credit[s.methods.indexOf(method)]!, s.total) : "None", note: top?.name, full: r ? `${share(r.low)} to ${share(r.high)} depending on the method` : undefined, format: String, axis: String });
  return out;
}
const BY: Record<Interval, string> = { day: "Days", week: "Weeks", month: "Months", year: "Years" };

type Props = {
  view: View; method: string; tile: Tile; onTile: (t: Tile) => void; onInterval: (i: Interval) => void; onZoom: (b: Bucket) => void;
  onChannel: (name: string) => void; onAll: () => void;
};
export function Overview({ view, method, tile, onTile, onInterval, onZoom, onChannel, onAll }: Props) {
  const [table, setTable] = useState(false);
  const all = metrics(view, method);
  const usable = (m?: Metric) => m && !m.off && (m.id === "leader" || view.span);
  const m = [all.find((x) => x.id === tile), ...all].find(usable) ?? all.at(-1)!;
  return (
    <section className="panel overview" aria-label="Key figures">
      <div className="tiles">
        {all.map((x) => {
          const off = usable(x) ? undefined : (x.off ?? "The sales in this file have no dates, so there is no course over time.");
          const button = (
            <button type="button" key={x.id} aria-pressed={x === m} aria-disabled={off ? true : undefined} onClick={() => !off && onTile(x.id)}>
              <span className="label">{x.label}</span>
              <span className="value">{x.value}{x.note && <small>{x.note}</small>}</span>
            </button>
          );
          return off || x.full ? <Tip key={x.id} text={off ?? x.full} side="bottom">{button}</Tip> : button;
        })}
      </div>
      <div className="chart-area">
        {m.id === "leader" ? (
          <RangeChart s={view.analysis.summary} method={method} onOpen={onChannel} onAll={onAll} />
        ) : (
          <>
            <div className="chart-tools">
              <Menu.Root modal={false}>
                <Menu.Trigger className="ghost small" aria-label={`Points: ${BY[view.interval]}`}>{BY[view.interval]}<ChevronDown size={14} strokeWidth={1.75} /></Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="menu narrow" align="end" sideOffset={4}>
                    <Menu.RadioGroup value={view.interval} onValueChange={(v) => onInterval(v as Interval)}>
                      {view.intervals.map((i) => <Menu.RadioItem key={i} value={i}>{BY[i]}<Menu.ItemIndicator><Check size={16} strokeWidth={2} /></Menu.ItemIndicator></Menu.RadioItem>)}
                    </Menu.RadioGroup>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>
              <Tip text={table ? "Show as chart" : "Show as table"}>
                <button type="button" className="icon-button small" aria-label={table ? "Show as chart" : "Show as table"} onClick={() => setTable(!table)}>
                  {table ? <ChartNoAxesColumn size={16} strokeWidth={1.75} /> : <Table2 size={16} strokeWidth={1.75} />}
                </button>
              </Tip>
            </div>
            {table ? (
              <div className="chart-table" tabIndex={0} role="region" aria-label={`${m.label} over time`}>
                <table>
                  <thead><tr><th scope="col">Time</th>{all.filter((x) => x.of && !x.off).map((x) => <th scope="col" key={x.id} className="num">{x.label}</th>)}</tr></thead>
                  <tbody>{view.buckets.map((b) => <tr key={b.start}><th scope="row">{bucketLabel(b, view.interval)}</th>{all.filter((x) => x.of && !x.off).map((x) => <td key={x.id} className="num">{x.of!(b) === null ? "" : x.format(x.of!(b)!)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            ) : (
              <LineChart label={m.label} buckets={view.buckets} interval={view.interval} value={m.of!} whole={m.whole} format={m.format} axis={m.axis} onZoom={view.interval === "day" ? undefined : onZoom} />
            )}
          </>
        )}
      </div>
    </section>
  );
}
