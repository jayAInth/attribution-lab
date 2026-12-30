"use client";
import { ArrowLeft, Calendar, Check, ChevronDown, ChevronRight, Columns3, Copy, Download, Ellipsis, FileUp, FlaskConical, Image as Picture, ListFilter, Plus, Route, Scale, Tag, Trash2, X } from "lucide-react";
import { DropdownMenu as Menu, Popover } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import { plural } from "@/lib/format";
import { months, pathText, periodLabel } from "@/lib/labels";
import { METHODS, methodName } from "@/lib/methods";
import { EXAMPLES } from "@/lib/site";
import { nextOf, startOf, type Choice, type Filter, type Page, type PathRow, type Query, type View } from "@/lib/view";
import { ChannelIcon } from "./icons";
import { Tip } from "./ui";

export type DataName = { id: string; name: string };
const icon = { size: 16, strokeWidth: 1.75 } as const;

export function DataMenu({ data, own, onExample, onOwn, onUpload, onColumns }: { data: DataName; own?: string; onExample: (id: string) => void; onOwn: () => void; onUpload: () => void; onColumns: () => void }) {
  return (
    <Menu.Root modal={false}>
      <h1 className="data">
        <Menu.Trigger className="ghost">
          <span className="cut">{data.name}</span>
          {data.id !== "own" && <span className="badge">Example</span>}
          <span className="sr">Change the data</span>
          <ChevronDown {...icon} />
        </Menu.Trigger>
      </h1>
      <Menu.Portal>
        <Menu.Content className="menu wide" align="start" sideOffset={6} collisionPadding={8}>
          <Menu.Label>Your data</Menu.Label>
          {own && <Menu.Item onSelect={onOwn}><FileUp {...icon} /><span className="cut">{own}</span>{data.id === "own" && <Check {...icon} className="end" />}</Menu.Item>}
          <Menu.Item onSelect={onUpload}><Plus {...icon} />{own ? "Open another CSV file" : "Open a CSV file"}</Menu.Item>
          <Menu.Item onSelect={onColumns}><Columns3 {...icon} />Check or change the columns</Menu.Item>
          <Menu.Separator />
          <Menu.Label>Example data, all made up</Menu.Label>
          {EXAMPLES.map((e) => (
            <Menu.Item key={e.id} onSelect={() => onExample(e.id)}>
              <FlaskConical {...icon} /><span className="two-lines">{e.title}<small>{e.about}</small></span>{data.id === e.id && <Check {...icon} className="end" />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

type FilterProps = { view: View; onAdd: (f: Filter) => void; load: (q: Query) => Promise<Page>; compact?: boolean };
export function FilterMenu({ view, onAdd, load, compact }: FilterProps) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Filter["kind"]>();
  const [search, setSearch] = useState("");
  const [paths, setPaths] = useState<PathRow[]>([]);
  useEffect(() => {
    let current = true;
    if (open && kind === "path") load({ kind: "paths", search, sort: "sales", down: true, offset: 0, limit: 40 }).then((p) => current && setPaths(p.rows as PathRow[]), () => {});
    return () => {
      current = false;
    };
  }, [open, kind, search, load]);
  const wanted = search.trim().toLowerCase();
  const options: { key: string; name: string; note?: string; icon?: ReactNode }[] =
    kind === "path"
      ? paths.map((p) => ({ key: p.key, name: pathText(p.steps), note: plural(p.sales, "sale") }))
      : view.channels.filter((c) => c.name.toLowerCase().includes(wanted)).map((c) => ({ ...c, icon: <ChannelIcon name={c.name} /> }));
  const pick = (key: string, name: string) => {
    onAdd({ kind: kind!, not: false, key, name });
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={(o) => (setOpen(o), o && (setKind(undefined), setSearch("")))}>
      {compact ? <Popover.Trigger className="icon-button" aria-label="Add a filter"><Plus {...icon} /></Popover.Trigger> : <Popover.Trigger className="ghost"><ListFilter {...icon} />Filter</Popover.Trigger>}
      <Popover.Portal>
        <Popover.Content className={kind ? "menu wide" : "menu"} align={compact ? "start" : "end"} sideOffset={6} collisionPadding={8} aria-label="Filter">
          {!kind ? (
            <>
              <button type="button" className="item" onClick={() => setKind("channel")}><Tag {...icon} />Channel<ChevronRight {...icon} className="end" /></button>
              <button type="button" className="item" onClick={() => setKind("path")}><Route {...icon} />Path<ChevronRight {...icon} className="end" /></button>
            </>
          ) : (
            <>
              <div className="menu-search">
                <button type="button" className="icon-button small" aria-label="Back" onClick={() => (setKind(undefined), setSearch(""))}><ArrowLeft {...icon} /></button>
                <input autoFocus type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={kind === "path" ? "Find a path" : "Find a channel"} aria-label={kind === "path" ? "Find a path" : "Find a channel"} />
              </div>
              <div className="options">
                {options.map((o) => <button type="button" className="item" key={o.key} onClick={() => pick(o.key, o.name)}>{o.icon}<span className="cut">{o.name}</span>{o.note && <small className="end">{o.note}</small>}</button>)}
                {!options.length && <p className="empty">Nothing found.</p>}
              </div>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Chips({ choice, view, onChange, load }: { choice: Choice; view: View; onChange: (f: Filter[]) => void; load: (q: Query) => Promise<Page> }) {
  const { filters } = choice;
  if (!filters.length) return null;
  return (
    <div className="chips" role="group" aria-label="Filters">
      {filters.map((f, n) => (
        <span className="chip" key={`${f.kind}${f.key}`}>
          <span>{f.kind === "channel" ? "Channel" : "Path"}</span>
          <Tip text={f.not ? "Change to “is”" : "Change to “is not”"} side="bottom">
            <button type="button" onClick={() => onChange(filters.map((x, k) => (k === n ? { ...x, not: !x.not } : x)))}>{f.not ? "is not" : "is"}</button>
          </Tip>
          <span className="cut" title={f.name}>{f.name}</span>
          <button type="button" aria-label={`Remove the filter ${f.name}`} onClick={() => onChange(filters.filter((_, k) => k !== n))}><X size={16} strokeWidth={1.75} /></button>
        </span>
      ))}
      <FilterMenu view={view} onAdd={(f) => onChange([...filters.filter((x) => x.kind !== f.kind || x.key !== f.key), f])} load={load} compact />
      <span className="rule" />
      <Tip text="Remove all filters" side="bottom"><button type="button" className="icon-button" aria-label="Remove all filters" onClick={() => onChange([])}><Trash2 {...icon} /></button></Tip>
    </div>
  );
}

const iso = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const local = (text: string) => new Date(`${text}T00:00`).getTime();
export function PeriodMenu({ choice, span, onPick }: { choice: Choice; span: { first: number; last: number }; onPick: (from: number | null, to: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const end = nextOf(startOf(span.last, "day"), "day");
  const back = (days: number) => {
    const d = new Date(end);
    d.setDate(d.getDate() - days);
    return d.getTime();
  };
  const all = [{ label: "All dates", from: null, to: null }, { label: "Last 30 days in the data", from: back(30), to: end }, { label: "Last 90 days in the data", from: back(90), to: end }, ...months(span)];
  const wrong = from && to && local(from) > local(to);
  const pick = (a: number | null, b: number | null) => (onPick(a, b), setOpen(false));
  return (
    <Popover.Root open={open} onOpenChange={(o) => (setOpen(o), o && (setFrom(iso(choice.from ?? span.first)), setTo(iso((choice.to ?? end) - 1))))}>
      <Popover.Trigger className="ghost" aria-label={`Dates of the sales: ${periodLabel(choice)}`}><Calendar {...icon} />{periodLabel(choice)}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu" align="end" sideOffset={6} collisionPadding={8} aria-label="Dates of the sales">
          <div className="options">
            {all.map((p) => <button type="button" className="item" key={p.label} aria-pressed={p.from === choice.from && p.to === choice.to} onClick={() => pick(p.from, p.to)}>{p.label}{p.from === choice.from && p.to === choice.to && <Check {...icon} className="end" />}</button>)}
          </div>
          <form className="custom" onSubmit={(e) => (e.preventDefault(), from && to && !wrong && pick(local(from), nextOf(local(to), "day")))}>
            <label>From<input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>To<input type="date" required value={to} onChange={(e) => setTo(e.target.value)} /></label>
            {wrong && <p className="error" role="alert">The first day is after the last day.</p>}
            <button type="submit" className="outline">Use these dates</button>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const WINDOWS = [7, 14, 30, 60, 90, 180, 365];
export function MethodMenu({ view, method, lookback, onMethod, onLookback }: { view: View; method: string; lookback: number; onMethod: (m: string) => void; onLookback: (days: number) => void }) {
  const [open, setOpen] = useState(false);
  const { summary: s, leftOut } = view.analysis;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="ghost" aria-label={`Method: ${methodName(method)}`}><Scale {...icon} /><span className="cut">{methodName(method)}</span></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu wide" align="end" sideOffset={6} collisionPadding={8} aria-label="Method">
          <p className="menu-label">How credit is shared between channels</p>
          <div className="options tall" role="radiogroup" aria-label="Method">
            {s.methods.map((m) => (
              <button type="button" className="item" key={m} role="radio" aria-checked={m === method} onClick={() => (onMethod(m), setOpen(false))}>
                <span className="two-lines">{methodName(m)}<small>{METHODS[m]!.about}</small></span>{m === method && <Check {...icon} className="end" />}
              </button>
            ))}
            {leftOut.map((l) => <p key={l.id} className="item off"><span className="two-lines">{methodName(l.id)}<small>Not for this file: it {l.why}.</small></span></p>)}
          </div>
          {s.lookbackDays !== null && (
            <label className="custom inline">Contacts count for
              <select value={lookback} onChange={(e) => onLookback(Number(e.target.value))}>{WINDOWS.map((d) => <option key={d} value={d}>{d} days before a sale</option>)}</select>
            </label>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function MoreMenu({ onCopy, onCsv, onImage, onUpload, disabled }: { onCopy: () => void; onCsv: () => void; onImage: () => void; onUpload: () => void; disabled: boolean }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="icon-button" aria-label="Copy and download"><Ellipsis size={18} strokeWidth={1.75} /></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" align="end" sideOffset={6} collisionPadding={8}>
          <Menu.Item disabled={disabled} onSelect={onCopy}><Copy {...icon} />Copy summary</Menu.Item>
          <Menu.Item disabled={disabled} onSelect={onCsv}><Download {...icon} />Download CSV</Menu.Item>
          <Menu.Item disabled={disabled} onSelect={onImage}><Picture {...icon} />Download image</Menu.Item>
          <Menu.Separator />
          <Menu.Item onSelect={onUpload}><FileUp {...icon} />Open a CSV file</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
