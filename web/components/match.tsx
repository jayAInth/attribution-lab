"use client";
import { useEffect, useRef } from "react";
import type { Built, Checked, Opened } from "@/lib/engine";
import { count, plural } from "@/lib/format";
import { FIELD_LABELS, FIELDS, KIND_LABELS, meaningColumn, type EventKind, type Field, type Mapping } from "@/lib/match";

export type Failure = Extract<Built, { ok: false }>;
const HELP: Partial<Record<Field, string>> = {
  contact: "Tells people apart, such as a contact or user number",
  event: "Says whether a row is a contact with a channel or a sale",
  channel: "Such as Email or Paid search",
  deal: "Needed for refunds and for people who buy more than once",
  amount: "Without it, sales are counted instead of money",
  status: "Without it, every row counts as a sale",
  source: "Used when there is no channel",
  medium: "Used when there is no channel",
};
const MAIN: Record<Mapping["layout"], Field[]> = { events: ["contact", "time", "event", "channel", "amount"], deals: ["amount", "closed", "status"] };
const DELIMITERS: Record<string, string> = { ",": "commas", ";": "semicolons", "\t": "tabs", "|": "vertical bars" };
const KINDS: Record<Mapping["layout"], EventKind[]> = { events: ["touch", "lead", "opportunity", "won", "refund", "ignore"], deals: ["won", "ignore"] };

type Props = {
  name: string; opened: Opened; checked: Checked; failure?: Failure;
  onChange: (m: Mapping) => void; onBuild: (skip: boolean) => void;
};

export function Match({ name, opened, checked, failure, onChange, onBuild }: Props) {
  const { columns } = opened;
  const { mapping: m, formats, gaps, preview } = checked;
  const trouble = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure) trouble.current?.focus();
  }, [failure]);

  const gap = (field: string) => gaps.find((g) => g.field === field)?.text;
  const set = (part: Partial<Mapping>) => onChange({ ...m, ...part });
  const setColumn = (field: Field, value: string) => {
    const next = { ...m.columns };
    if (value === "") delete next[field];
    else next[field] = Number(value);
    set({ columns: next });
  };
  const options = (
    <>
      <option value="">Not in this file</option>
      {columns.map((c, i) => <option key={i} value={i}>{c.name}</option>)}
    </>
  );
  const row = (field: Field) => {
    const i = m.columns[field];
    const wrong = gap(field);
    return (
      <div className={wrong ? "field wrong" : "field"} key={field}>
        <label htmlFor={`f-${field}`}>
          {FIELD_LABELS[field]}
          {HELP[field] && <small>{HELP[field]}</small>}
        </label>
        <div>
          <select id={`f-${field}`} value={i ?? ""} onChange={(e) => setColumn(field, e.target.value)} aria-invalid={wrong ? true : undefined} aria-describedby={`d-${field}`}>
            {options}
          </select>
          <small id={`d-${field}`} className={wrong ? "error" : "sample"}>{wrong ?? (i === undefined ? "" : columns[i]!.samples.length ? `For example ${columns[i]!.samples.slice(0, 2).join(", ")}` : "This column is empty")}</small>
        </div>
      </div>
    );
  };
  const more = FIELDS[m.layout].filter((f) => !MAIN[m.layout].includes(f));
  const i = meaningColumn(m);
  const values = i === undefined ? null : columns[i]?.values;
  const dateColumns = m.columns.time !== undefined || m.columns.closed !== undefined || m.touchColumns.some((t) => t.date !== null);
  const unsure = [!formats.datesSure && dateColumns && "the order of day and month", !formats.numbersSure && m.columns.amount !== undefined && "the number format"].filter(Boolean);

  return (
    <div className="match">
      <p className="soft">
        {name}: {plural(opened.rows, "row")}, separated by {DELIMITERS[opened.delimiter] ?? "a sign"}{opened.encoding === "UTF-8" ? "" : `, ${opened.encoding} text`}. This is how we read it. Change what is wrong.
      </p>

      {failure && (
        <div className="trouble" ref={trouble} tabIndex={-1} role="alert">
          {failure.reason === "result" ? (
            <p><strong>No result yet.</strong> {failure.message}</p>
          ) : (
            <>
              <h2>{count(failure.bad)} of {plural(failure.rows, "row")} cannot be used</h2>
              <ul>
                {failure.groups.map((g) => (
                  <li key={g.code}>
                    <strong>{g.title}</strong>, {g.count > g.lines.length ? `${count(g.count)} rows, starting with ` : ""}{g.lines.length === 1 ? "row" : "rows"} {g.lines.join(", ")}.
                    <br />{g.lines.length > 1 && `Row ${g.lines[0]}: `}{g.example.charAt(0).toUpperCase() + g.example.slice(1)}. <em>{g.fix}</em>
                  </li>
                ))}
              </ul>
              {failure.canSkip && <button type="button" className="outline" onClick={() => onBuild(true)}>Leave {failure.bad === 1 ? "this row" : "these rows"} out and go on</button>}
            </>
          )}
        </div>
      )}

      <div className="match-grid">
        <section className="preview" aria-labelledby="preview">
          <h2 id="preview">How we understand the first rows</h2>
          <table className="stack">
            <thead>
              <tr><th scope="col">Row</th><th scope="col">{m.layout === "events" ? "Person" : "Sale"}</th><th scope="col">Date</th><th scope="col">What</th><th scope="col">Channel</th><th scope="col" className="num">Amount</th></tr>
            </thead>
            <tbody>
              {preview.map((r) => (
                <tr key={r.line}>
                  <th scope="row" data-label="Row">{r.line}</th>
                  {r.problem ? (
                    <td colSpan={5} className="error">{r.problem}</td>
                  ) : (
                    <>
                      <td data-label={m.layout === "events" ? "Person" : "Sale"}>{r.who}</td>
                      <td data-label="Date">{r.when}</td>
                      <td data-label="What">{r.what}</td>
                      <td data-label="Channel">{r.channels}</td>
                      <td data-label="Amount" className="num">{r.amount}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <div className="fields">
          <fieldset className="layout">
            <legend>One row in your file is</legend>
            <label><input type="radio" name="layout" checked={m.layout === "events"} onChange={() => set({ layout: "events" })} /> one event, such as a click or a sale</label>
            <label><input type="radio" name="layout" checked={m.layout === "deals"} onChange={() => set({ layout: "deals" })} /> one sale, with its channels beside it</label>
          </fieldset>

          <h2>Your columns</h2>
          {m.layout === "deals" && (
            <Touches m={m} columns={columns} options={options} wrong={gap("list") ?? gap("touches")} set={set} />
          )}
          {MAIN[m.layout].map(row)}
          {values && values.length > 0 && (
            <fieldset className="meanings">
              <legend>What the values in “{columns[i!]!.name}” mean</legend>
              {gap("meanings") && <p className="error">{gap("meanings")}</p>}
              {values.map((v) => (
                <div className={m.meanings[v] ? "field" : "field wrong"} key={v}>
                  <label htmlFor={`v-${v}`}>{v}</label>
                  <select id={`v-${v}`} value={m.meanings[v] ?? ""} onChange={(e) => set({ meanings: { ...m.meanings, [v]: e.target.value as EventKind } })}>
                    {!m.meanings[v] && <option value="">Choose</option>}
                    {KINDS[m.layout].map((k) => <option key={k} value={k}>{m.layout === "deals" && k === "ignore" ? "Not a sale" : KIND_LABELS[k]}</option>)}
                  </select>
                </div>
              ))}
            </fieldset>
          )}
          <details open={more.some((f) => m.columns[f] !== undefined || gap(f)) || undefined}>
            <summary>More columns</summary>
            {more.map(row)}
            {m.layout === "events" && (
              <label className="check">
                <input type="checkbox" checked={m.touchOnSale} onChange={(e) => set({ touchOnSale: e.target.checked })} />
                If a sale row names a channel, count it as the last contact
              </label>
            )}
          </details>

          <h2>Dates and numbers</h2>
          {unsure.length > 0 && <p className="hint"><strong>Please check</strong> {unsure.join(" and ")}. The values in your file fit both.</p>}
          <div className="field">
            <label htmlFor="dates">Order of day and month</label>
            <select id="dates" value={formats.dates} onChange={(e) => set({ dates: e.target.value as "dmy" })}>
              <option value="dmy">Day first: 31.12.2026</option>
              <option value="mdy">Month first: 12/31/2026</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="numbers">Number format</label>
            <select id="numbers" value={formats.numbers} onChange={(e) => set({ numbers: e.target.value as "dot" })}>
              <option value="dot">1,234.50</option>
              <option value="comma">1.234,50</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="zone">Time zone of the file<small>Only for times that do not name one</small></label>
            <select id="zone" value={m.zone} onChange={(e) => set({ zone: e.target.value })}>
              {[...new Set([m.zone, Intl.DateTimeFormat().resolvedOptions().timeZone, "UTC"])].map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

const SEPARATORS = [[" > ", ">"], ["→", "→"], ["|", "|"], [";", ";"], [",", ","], ["/", "/"]] as const;
type TouchProps = { m: Mapping; columns: Opened["columns"]; options: React.ReactNode; wrong?: string; set: (p: Partial<Mapping>) => void };

function Touches({ m, columns, options, wrong, set }: TouchProps) {
  const list = m.columns.list;
  const change = (n: number, part: Partial<Mapping["touchColumns"][number]>) => set({ touchColumns: m.touchColumns.map((t, k) => (k === n ? { ...t, ...part } : t)) });
  const separator = SEPARATORS.find(([s]) => s.trim() === m.separator.trim())?.[0] ?? m.separator;
  return (
    <fieldset className="layout">
      <legend>The channels are in</legend>
      <label><input type="radio" name="touches" checked={m.touchMode === "list"} onChange={() => set({ touchMode: "list" })} /> one column, as a list</label>
      <label><input type="radio" name="touches" checked={m.touchMode === "columns"} onChange={() => set({ touchMode: "columns" })} /> several columns, first to last</label>
      {m.touchMode === "list" ? (
        <>
          <div className={wrong ? "field wrong" : "field"}>
            <label htmlFor="f-list">Channels in order</label>
            <select id="f-list" value={list ?? ""} onChange={(e) => {
              const next = { ...m.columns };
              if (e.target.value === "") delete next.list;
              else next.list = Number(e.target.value);
              set({ columns: next });
            }}>{options}</select>
          </div>
          <div className="field">
            <label htmlFor="separator">Separated by</label>
            <select id="separator" value={separator} onChange={(e) => set({ separator: e.target.value })}>
              {!SEPARATORS.some(([s]) => s === separator) && <option value={separator}>{separator}</option>}
              {SEPARATORS.map(([s, shown]) => <option key={s} value={s}>{shown}</option>)}
            </select>
          </div>
          {list !== undefined && columns[list]!.samples[0] && <small className="sample">For example {columns[list]!.samples[0]}</small>}
        </>
      ) : (
        <>
          {m.touchColumns.map((t, n) => (
            <div className="field" key={n}>
              <label htmlFor={`t-${n}`}>Channel {n + 1}</label>
              <div className="pair">
                <select id={`t-${n}`} value={t.channel} onChange={(e) => (e.target.value === "" ? set({ touchColumns: m.touchColumns.filter((_, k) => k !== n) }) : change(n, { channel: Number(e.target.value) }))}>{options}</select>
                <select aria-label={`Date of channel ${n + 1}`} value={t.date ?? ""} onChange={(e) => change(n, { date: e.target.value === "" ? null : Number(e.target.value) })}>
                  <option value="">No date</option>
                  {columns.map((c, i) => <option key={i} value={i}>{c.name}</option>)}
                </select>
              </div>
            </div>
          ))}
          <button type="button" className="outline" onClick={() => {
            const used = new Set(m.touchColumns.flatMap((t) => [t.channel, t.date]));
            const free = columns.findIndex((_, i) => !used.has(i));
            set({ touchColumns: [...m.touchColumns, { channel: Math.max(0, free), date: null }] });
          }}>Add a channel column</button>
        </>
      )}
      {wrong && <p className="error">{wrong}</p>}
    </fieldset>
  );
}
