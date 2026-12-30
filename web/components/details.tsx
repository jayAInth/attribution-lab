"use client";
import { ArrowDown, ArrowUp, Filter as FilterIcon, Search } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { count, credit, day, percent, plural, SALES } from "@/lib/format";
import { NO_CHANNEL } from "@/lib/labels";
import { methodName } from "@/lib/methods";
import { share, spread, type SaleView } from "@/lib/summary";
import type { Filter, Page, PathRow, Query, SaleRow, View } from "@/lib/view";
import { ChannelIcon } from "./icons";
import { Steps, type List } from "./panels";
import { Sheet } from "./ui";

type Col = { id: string; label: string; num?: boolean; wide?: boolean; fixed?: boolean };
const LIMIT = 50;
type TableProps = {
  list: List | undefined; view: View; method: string; onClose: () => void; load: (q: Query) => Promise<Page>;
  onFilter: (f: Filter) => void; onSale: (id: string) => void; onOpen: (name: string) => void;
};
const TITLES: Record<List, string> = { channels: "Channels", paths: "Paths", sales: "Sales" };

/** The full list behind a panel: search, sort by any column, and more rows on demand. */
export function TableSheet({ list, ...p }: TableProps) {
  const [search, setSearch] = useState("");
  const [last, setLast] = useState(list);
  if (list && list !== last) {
    setLast(list);
    setSearch("");
  }
  const at = list ?? last ?? "channels";
  return (
    <Sheet
      kind="modal" wide open={Boolean(list)} onClose={p.onClose} title={TITLES[at]}
      tools={<label className="search"><Search size={16} strokeWidth={1.75} aria-hidden="true" /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label={`Search ${TITLES[at].toLowerCase()}`} /></label>}
    >
      {at === "channels" ? <Channels search={search} {...p} /> : <Rows key={at} kind={at} search={search} {...p} />}
    </Sheet>
  );
}

function Head({ cols, sort, down, onSort }: { cols: Col[]; sort: string; down: boolean; onSort: (id: string) => void }) {
  return (
    <thead>
      <tr>
        {cols.map((c) => (
          <th key={c.id} scope="col" className={c.num ? "num" : undefined} aria-sort={sort === c.id ? (down ? "descending" : "ascending") : undefined}>
            {c.fixed ? c.label : <button type="button" onClick={() => onSort(c.id)}>{c.label}{sort === c.id && (down ? <ArrowDown size={14} aria-hidden="true" /> : <ArrowUp size={14} aria-hidden="true" />)}</button>}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Channels({ view, method, search, onFilter, onOpen }: { search: string } & Omit<TableProps, "list">) {
  const [sort, setSort] = useState(method);
  const [down, setDown] = useState(true);
  const { summary: s, keys } = view.analysis;
  const by = s.methods.indexOf(sort);
  const rows = s.channels
    .map((c, n) => ({ c, key: keys[n]!, place: view.places[n]! }))
    .filter((r) => r.c.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (down ? -1 : 1) * (sort === "name" ? a.c.name.localeCompare(b.c.name) : sort === "sales" ? a.place.sales - b.place.sales : a.c.credit[by]! - b.c.credit[by]!));
  const cols: Col[] = [{ id: "name", label: "Channel" }, ...s.methods.map((m) => ({ id: m, label: methodName(m), num: true })), { id: "sales", label: "In how many sales", num: true }];
  return (
    <>
      <p className="soft">Share of {s.currency === SALES ? "sales" : "revenue"} with every method. The chosen method is marked.</p>
      <div className="scroll" tabIndex={0} role="region" aria-label="All channels">
        <table className="big">
          <Head cols={cols} sort={sort} down={down} onSort={(id) => (id === sort ? setDown(!down) : (setSort(id), setDown(id !== "name")))} />
          <tbody>
            {rows.map(({ c, key, place }) => (
              <tr key={c.name}>
                <th scope="row"><button type="button" className="row-link" onClick={() => onOpen(c.name)}><ChannelIcon name={c.name} />{c.name}</button></th>
                {c.credit.map((x, k) => <td key={s.methods[k]} className={s.methods[k] === method ? "num on" : "num"}>{percent(x, s.total)}</td>)}
                <td className="num">{count(place.sales)}<button type="button" className="icon-button small" aria-label={`Show only sales with ${c.name}`} title="Show only sales with this channel" onClick={() => onFilter({ kind: "channel", not: false, key, name: c.name })}><FilterIcon size={14} strokeWidth={1.75} /></button></td>
              </tr>
            ))}
            {s.noTouch > 0 && !search && <tr><th scope="row"><span className="row-link still"><ChannelIcon name={NO_CHANNEL} />{NO_CHANNEL}</span></th>{s.methods.map((m) => <td key={m} className={m === method ? "num on" : "num"}>{percent(s.noTouch, s.total)}</td>)}<td className="num">{count(s.findings.deals_without_touch ?? 0)}</td></tr>}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="empty">No channel has this name.</p>}
    </>
  );
}

function Rows({ kind, view, search, load, onFilter, onSale }: { kind: "paths" | "sales"; search: string } & Omit<TableProps, "list">) {
  const [sort, setSort] = useState(kind === "paths" ? "sales" : "revenue");
  const [down, setDown] = useState(true);
  const [limit, setLimit] = useState(LIMIT);
  const [page, setPage] = useState<Page>();
  const wanted = useDeferredValue(search);
  const { currency, total } = view.analysis.summary;
  useEffect(() => {
    let current = true;
    load({ kind, search: wanted, sort, down, offset: 0, limit }).then((r) => current && setPage(r), () => {});
    return () => {
      current = false;
    };
    // `view` changes with every filter, and the worker then holds other rows.
  }, [kind, wanted, sort, down, limit, load, view]);
  const cols: Col[] = kind === "paths"
    ? [{ id: "path", label: "Path", fixed: true }, { id: "steps", label: "Steps", num: true }, { id: "sales", label: "Sales", num: true }, { id: "revenue", label: currency === SALES ? "Share" : "Revenue", num: true }]
    : [{ id: "id", label: "Sale", fixed: true }, { id: "at", label: "Date" }, { id: "revenue", label: "Amount", num: true }, { id: "contacts", label: "Contacts", num: true }, { id: "path", label: "Path", fixed: true }];
  const money = (c: number) => (kind === "paths" && currency === SALES ? percent(c, total) : credit(c, currency));
  return (
    <>
      <p className="soft" role="status">{page ? `${plural(page.total, kind === "paths" ? "path" : "sale")}${wanted ? " found" : ""}` : "Loading"}</p>
      <div className="scroll" tabIndex={0} role="region" aria-label={`All ${kind}`}>
        <table className={`big ${kind}`}>
          <Head cols={cols} sort={sort} down={down} onSort={(id) => (id === sort ? setDown(!down) : (setSort(id), setDown(true)))} />
          <tbody>
            {kind === "paths"
              ? (page?.rows as PathRow[] | undefined)?.map((r) => (
                  <tr key={r.key}>
                    <th scope="row"><button type="button" className="row-link" onClick={() => onFilter({ kind: "path", not: false, key: r.key, name: r.steps.map((s) => s.name).join(" → ") || NO_CHANNEL })}><Steps steps={r.steps} /></button></th>
                    <td className="num">{r.steps.length}</td><td className="num on">{count(r.sales)}</td><td className="num">{money(r.revenue)}</td>
                  </tr>
                ))
              : (page?.rows as SaleRow[] | undefined)?.map((r) => (
                  <tr key={r.id}>
                    <th scope="row"><button type="button" className="row-link" onClick={() => onSale(r.id)}>{r.id}</button></th>
                    <td className="date">{r.at === null ? "No date" : day(r.at)}</td><td className="num on">{money(r.revenue)}</td><td className="num">{count(r.contacts)}</td><td><Steps steps={r.steps} /></td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {page && !page.total && <p className="empty">Nothing matches “{wanted}”.</p>}
      {page && page.total > page.rows.length && <button type="button" className="outline center" onClick={() => setLimit(limit + 200)}>Show more ({count(page.total - page.rows.length)} left)</button>}
    </>
  );
}

type SaleProps = { id: string | undefined; method: string; currency: string; onClose: () => void; load: (id: string) => Promise<SaleView | null> };
/** One sale as a timeline, with the credit of every contact. */
export function SaleSheet({ id, method, currency, onClose, load }: SaleProps) {
  const [sale, setSale] = useState<SaleView | null>();
  useEffect(() => {
    let current = true;
    if (id) load(id).then((s) => current && setSale(s), () => current && setSale(null));
    return () => {
      current = false;
    };
  }, [id, load]);
  const ready = sale && sale.id === id ? sale : undefined;
  return (
    <Sheet kind="drawer" open={Boolean(id)} onClose={onClose} title={`Sale ${id ?? ""}`} about={ready ? <>{credit(ready.total, currency)}{ready.closedAt ? `, sold on ${day(ready.closedAt)}` : ""}</> : "Loading"}>
      {ready && (
        <>
          <p className="soft">
            {ready.touches.some((t) => t.credit === null) ? `“${methodName(method)}” looks at all sales together, so it gives no credit for a single one. Choose another method to see how this sale is shared.` : `Shared with “${methodName(method)}”. This stays in your browser.`}
          </p>
          {ready.touches.length === 0 && <p className="empty">No contact was found before this sale.</p>}
          <ol className="timeline">
            {ready.touches.map((t, i) => (
              <li key={i}>
                <span className="node"><ChannelIcon name={t.name} /></span>
                <span className="what"><strong>{t.name}</strong><small>{t.at === null ? `Contact ${i + 1}` : day(t.at)}</small></span>
                {t.credit !== null && <span className="gets"><strong>{credit(t.credit, currency)}</strong><small>{percent(t.credit, ready.total)}</small></span>}
                {t.credit !== null && <span className="meter"><i style={{ width: percent(t.credit, ready.total) }} /></span>}
              </li>
            ))}
            {ready.touches.length > 0 && <li className="end"><span className="node" /><span className="what"><strong>Sale</strong>{ready.closedAt && <small>{day(ready.closedAt)}</small>}</span><span className="gets"><strong>{credit(ready.total, currency)}</strong></span></li>}
          </ol>
        </>
      )}
    </Sheet>
  );
}

type ChannelProps = { name: string | undefined; view: View; method: string; onClose: () => void; onMethod: (m: string) => void; onFilter: (f: Filter) => void };
export function ChannelSheet({ name, view, method, onClose, onMethod, onFilter }: ChannelProps) {
  const { summary: s, keys } = view.analysis;
  const n = s.channels.findIndex((c) => c.name === name);
  const c = s.channels[n];
  const i = s.methods.indexOf(method);
  if (!c) return <Sheet kind="drawer" open={false} onClose={onClose} title="">{null}</Sheet>;
  const r = spread(s, c);
  const p = view.places[n]!;
  const facts: [string, string][] = [
    ["In how many sales", `${count(p.sales)} of ${count(s.sales)}`],
    ...(s.currency === SALES ? [] : [["Worth together", credit(p.revenue, s.currency)] as [string, string]]),
    ["Contacts before a sale", count(p.contacts)],
    ["First contact", plural(p.first, "time")],
    ["Last contact", plural(p.last, "time")],
  ];
  return (
    <Sheet
      kind="drawer" open onClose={onClose} title={<><ChannelIcon name={c.name} />{c.name}</>} about={`${percent(c.credit[i]!, s.total)} with “${methodName(method)}”, ${credit(c.credit[i]!, s.currency)}`}
      foot={<button type="button" className="primary" onClick={() => onFilter({ kind: "channel", not: false, key: keys[n]!, name: c.name })}><FilterIcon size={16} strokeWidth={1.75} />Show only sales with this channel</button>}
    >
      <h3>Share with every method</h3>
      <p className="soft">{r.low === r.high ? "Every method gives the same share." : `Between ${share(r.low)} and ${share(r.high)}. Choose a method to use it on the dashboard.`}</p>
      <ul className="rows inset" role="radiogroup" aria-label="Method">
        {s.methods.map((m, k) => (
          <li key={m} role="presentation" className="one">
            <button type="button" className="hit" role="radio" aria-checked={m === method} aria-label={`${methodName(m)}, ${percent(c.credit[k]!, s.total)}`} onClick={() => onMethod(m)} />
            <span className="cell"><i className={m === method ? "fill on" : "fill"} style={{ width: `${(1000 * c.credit[k]!) / s.total / (r.high || 1) * 100}%` }} /><span className="text"><span>{methodName(m)}</span></span></span>
            <span className="num strong">{percent(c.credit[k]!, s.total)}</span>
          </li>
        ))}
      </ul>
      <h3>In these sales</h3>
      <dl className="facts">{facts.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    </Sheet>
  );
}
