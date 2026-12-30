"use client";
import { ArrowRight, Check, Maximize, PanelRightOpen } from "lucide-react";
import { Tabs } from "radix-ui";
import { Fragment, type ReactNode } from "react";
import { count, credit, day, percent, plural, SALES } from "@/lib/format";
import { NO_CHANNEL, pathText, rounded } from "@/lib/labels";
import { METHODS, methodName } from "@/lib/methods";
import { leader, spread } from "@/lib/summary";
import { ROWS, type Filter, type Step, type View } from "@/lib/view";
import { ChannelIcon } from "./icons";
import { Tip } from "./ui";

export type List = "channels" | "paths" | "sales";
export const Steps = ({ steps }: { steps: Step[] }) =>
  steps.length ? (
    <span className="path" title={pathText(steps)}>
      {steps.map((s, i) => <Fragment key={i}>{i > 0 && <ArrowRight size={12} strokeWidth={1.75} aria-hidden="true" />}<span>{s.name}{s.times > 1 && <small> ×{s.times}</small>}</span></Fragment>)}
    </span>
  ) : <span className="path soft">{NO_CHANNEL}</span>;

function Tabbed({ label, tabs, value, onValue, onMore, moreLabel, children }: { label: string; tabs: [string, string][]; value: string; onValue: (v: string) => void; onMore?: () => void; moreLabel?: string; children: ReactNode }) {
  return (
    <Tabs.Root className="panel list" value={value} onValueChange={onValue} asChild>
      <section aria-label={label}>
        <div className="tabs">
          <Tabs.List aria-label={label}>{tabs.map(([id, name]) => <Tabs.Trigger key={id} value={id}>{name}</Tabs.Trigger>)}</Tabs.List>
          {onMore && <Tip text={moreLabel}><button type="button" className="icon-button small" aria-label={moreLabel} onClick={onMore}><Maximize size={16} strokeWidth={1.75} /></button></Tip>}
        </div>
        {children}
      </section>
    </Tabs.Root>
  );
}
const More = ({ n, onClick }: { n: number; onClick: () => void }) => (n > 0 ? <button type="button" className="more-link" onClick={onClick}>Show {count(n)} more</button> : null);

export type LeftTab = "channels" | "methods";
type LeftProps = { view: View; method: string; tab: LeftTab; onTab: (t: LeftTab) => void; onMethod: (m: string) => void; onFilter: (f: Filter) => void; onOpen: (name: string) => void; onAll: () => void };
export function LeftPanel({ view, method, tab, onTab, onMethod, onFilter, onOpen, onAll }: LeftProps) {
  const { summary: s, keys } = view.analysis;
  const i = s.methods.indexOf(method);
  const rows = s.channels.map((c, n) => ({ c, key: keys[n]!, r: spread(s, c) })).sort((a, b) => b.c.credit[i]! - a.c.credit[i]!);
  const none = s.noTouch > 0 ? 1 : 0;
  const shown = rows.slice(0, ROWS - none);
  const most = Math.max(1, ...rows.map((x) => x.r.high), (1000 * s.noTouch) / (s.total || 1));
  const width = (tenth: number) => `${(100 * tenth) / most}%`;
  const amount = s.currency === SALES ? "Sales" : "Revenue";
  return (
    <Tabbed label="Who gets the credit" tabs={[["channels", "Channels"], ["methods", "Methods"]]} value={tab} onValue={(t) => onTab(t as LeftTab)} onMore={onAll} moreLabel="Open all channels with every method">
      <Tabs.Content value="channels" tabIndex={-1}>
        <div className="row-head three"><span>Channel</span><span className="num">Share</span><span className="num">{amount}</span></div>
        <ul className="rows">
          {shown.map(({ c, key, r }) => (
            <li key={c.name} className="three">
              <button type="button" className="hit" onClick={() => onFilter({ kind: "channel", not: false, key, name: c.name })} aria-label={`${c.name}, ${percent(c.credit[i]!, s.total)}, ${credit(c.credit[i]!, s.currency)}. Show only sales with this channel`} />
              <span className="cell">
                <i className="fill" style={{ width: width((1000 * c.credit[i]!) / (s.total || 1)) }} />
                {r.high > r.low && <i className="reach" style={{ left: width(r.low), width: width(r.high - r.low) }} />}
                <span className="text"><ChannelIcon name={c.name} /><span>{c.name}</span></span>
              </span>
              <span className="num soft">{percent(c.credit[i]!, s.total)}</span>
              <span className="num strong">{rounded(c.credit[i]!, s.currency)}</span>
              <Tip text="Details"><button type="button" className="icon-button small open" aria-label={`Details for ${c.name}`} onClick={() => onOpen(c.name)}><PanelRightOpen size={16} strokeWidth={1.75} /></button></Tip>
            </li>
          ))}
          {none > 0 && (
            <li className="three still">
              <span className="cell">
                <i className="fill none" style={{ width: width((1000 * s.noTouch) / (s.total || 1)) }} />
                <span className="text"><ChannelIcon name={NO_CHANNEL} /><span>{NO_CHANNEL}</span></span>
              </span>
              <span className="num soft">{percent(s.noTouch, s.total)}</span>
              <span className="num strong">{rounded(s.noTouch, s.currency)}</span>
            </li>
          )}
        </ul>
        <div className="panel-foot">
          <span><i className="k-reach" />Lowest to highest of all {s.methods.length} methods</span>
          <More n={rows.length - shown.length} onClick={onAll} />
        </div>
      </Tabs.Content>
      <Tabs.Content value="methods" tabIndex={-1}>
        <div className="row-head methods"><span>Method</span><span>Top channel</span><span className="num">Share</span></div>
        <ul className="rows" role="radiogroup" aria-label="Method">
          {s.methods.map((m) => {
            const top = leader(s, m);
            const c = top?.credit[s.methods.indexOf(m)] ?? 0;
            return (
              <li key={m} role="presentation" className="methods">
                <button type="button" className="hit" role="radio" aria-checked={m === method} onClick={() => onMethod(m)} aria-label={`${methodName(m)}. ${METHODS[m]!.about} Top channel ${top?.name ?? "none"}, ${percent(c, s.total)}`} title={METHODS[m]!.about} />
                <span className="cell">
                  <i className="fill" style={{ width: width((1000 * c) / (s.total || 1)) }} />
                  <span className="text">{m === method ? <Check className="ch-icon" size={16} strokeWidth={2} /> : <span className="ch-icon" />}<span>{methodName(m)}</span></span>
                </span>
                <span className="cut">{top?.name}</span>
                <span className="num strong">{percent(c, s.total)}</span>
              </li>
            );
          })}
        </ul>
        {view.analysis.leftOut.map((l) => <p key={l.id} className="panel-foot">{methodName(l.id)} is left out: it {l.why}.</p>)}
      </Tabs.Content>
    </Tabbed>
  );
}

export type RightTab = "paths" | "sales";
type RightProps = { view: View; tab: RightTab; onTab: (t: RightTab) => void; onFilter: (f: Filter) => void; onSale: (id: string) => void; onAll: () => void };
export function RightPanel({ view, tab, onTab, onFilter, onSale, onAll }: RightProps) {
  const { summary: s } = view.analysis;
  const pathMost = Math.max(1, ...view.paths.rows.map((r) => r.sales));
  const saleMost = Math.max(1, ...view.sales.rows.map((r) => r.revenue));
  return (
    <Tabbed label="How people came to buy" tabs={[["paths", "Paths"], ["sales", "Sales"]]} value={tab} onValue={(t) => onTab(t as RightTab)} onMore={onAll} moreLabel={tab === "paths" ? "Open all paths" : "Open all sales"}>
      <Tabs.Content value="paths" tabIndex={-1}>
        <div className="row-head two"><span>Channels before the sale</span><span className="num">Sales</span><span className="num">{s.currency === SALES ? "Share" : "Revenue"}</span></div>
        <ul className="rows">
          {view.paths.rows.map((r) => (
            <li key={r.key} className="two">
              <button type="button" className="hit" onClick={() => onFilter({ kind: "path", not: false, key: r.key, name: pathText(r.steps) })} aria-label={`${pathText(r.steps)}, ${plural(r.sales, "sale")}. Show only this path`} />
              <span className="cell"><i className="fill" style={{ width: `${(100 * r.sales) / pathMost}%` }} /><span className="text"><Steps steps={r.steps} /></span></span>
              <span className="num strong">{count(r.sales)}</span>
              <span className="num soft">{s.currency === SALES ? percent(r.revenue, s.total) : rounded(r.revenue, s.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="panel-foot"><span>Repeated contacts with one channel count as one step</span><More n={view.paths.total - view.paths.rows.length} onClick={onAll} /></div>
      </Tabs.Content>
      <Tabs.Content value="sales" tabIndex={-1}>
        <div className="row-head sales"><span>Sale</span><span>Date</span><span className="num">Contacts</span><span className="num">Amount</span></div>
        <ul className="rows">
          {view.sales.rows.map((r) => (
            <li key={r.id} className="sales">
              <button type="button" className="hit" onClick={() => onSale(r.id)} aria-label={`Sale ${r.id}, ${credit(r.revenue, s.currency)}. Open the journey`} />
              <span className="cell"><i className="fill" style={{ width: `${(100 * r.revenue) / saleMost}%` }} /><span className="text"><span>{r.id}</span></span></span>
              <span className="soft date">{r.at === null ? "" : day(r.at)}</span>
              <span className="num soft">{count(r.contacts)}</span>
              <span className="num strong">{rounded(r.revenue, s.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="panel-foot"><span>Largest first</span><More n={view.sales.total - view.sales.rows.length} onClick={onAll} /></div>
      </Tabs.Content>
    </Tabbed>
  );
}
