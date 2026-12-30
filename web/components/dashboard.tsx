"use client";
import { CircleAlert, LoaderCircle, TriangleAlert, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chartImage } from "@/lib/chart-image";
import { EngineClient, Stopped, type Busy } from "@/lib/client";
import type { Built, Opened } from "@/lib/engine";
import { plural } from "@/lib/format";
import { choiceText } from "@/lib/labels";
import { DEFAULT_METHOD } from "@/lib/methods";
import { EXAMPLES } from "@/lib/site";
import { asCsv, asText, type SaleView } from "@/lib/summary";
import { usePanel } from "@/lib/use-panel";
import { EVERYTHING, type Choice, type Filter, type Page, type Query, type View } from "@/lib/view";
import { Ask } from "./ask";
import { ChannelSheet, SaleSheet, TableSheet } from "./details";
import { ImportDialog, openCall, type Loaded, type Source } from "./import-dialog";
import { Overview, type Tile } from "./overview";
import { LeftPanel, RightPanel, type LeftTab, type RightTab } from "./panels";
import { Chips, DataMenu, FilterMenu, MethodMenu, MoreMenu, PeriodMenu } from "./toolbar";
import { alertCount, Trust } from "./trust";
import { Tip } from "./ui";

type State = Loaded & { choice: Choice; method: string; tile: Tile; own?: Source };
/** Kept while the visitor reads another page of the app, so that a file is not lost on the way back. */
let kept: State | undefined;

const example = (id: string): Source => ({
  id,
  name: EXAMPLES.find((e) => e.id === id)!.title,
  load: async () => {
    const r = await fetch(`/samples/${id}.csv`);
    if (!r.ok) throw new Error("The example could not be loaded. Check your connection and try again.");
    return r.arrayBuffer();
  },
});
async function read(source: Source): Promise<Loaded> {
  const client = new EngineClient();
  const bytes = await source.load();
  const opened = await client.call<Opened>(openCall(bytes), undefined, [bytes]);
  const mapping = source.mapping ?? opened.first.mapping;
  const built = await client.call<Built>({ do: "build", args: [mapping, EVERYTHING.lookback, source.skip ?? false] });
  if (!built.ok) throw new Error(built.reason === "result" ? built.message : "This file has rows that cannot be used.");
  return { source: { ...source, mapping }, client, view: built.view };
}
function download(blob: Blob, file: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: file }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function Dashboard() {
  const [state, setState] = useState<State | undefined>(() => kept);
  const [loading, setLoading] = useState<string>();
  const [busy, setBusy] = useState<Busy>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [said, setSaid] = useState("");
  const [left, setLeft] = useState<LeftTab>("channels");
  const [right, setRight] = useState<RightTab>("paths");
  const [start, setStart] = useState<{ source: Source; match: boolean }>();
  const { panel, open, close, closeAll } = usePanel();
  const run = useRef(0);
  const now = useRef(state);

  const put = useCallback((next: State) => {
    now.current = next;
    kept = next;
    setState(next);
  }, []);

  /** Another data set replaces the one on the page, with the method and the figure the visitor was looking at. */
  const replace = useCallback((l: Loaded) => {
    const old = now.current;
    if (old && old.client !== l.client) old.client.stop();
    l.client.onBusy = setBusy;
    const own = l.source.id === "own" ? l.source : old?.own;
    put({ ...l, own, choice: EVERYTHING, method: old?.method ?? DEFAULT_METHOD, tile: old?.tile ?? "revenue" });
    setError("");
    setNotice("");
    setBusy(undefined);
    history.replaceState({ ...history.state, own: l.source.id === "own" }, "", l.source.id === "own" || l.source.id === EXAMPLES[0]!.id ? "/" : `/?example=${l.source.id}`);
  }, [put]);

  const load = useCallback(async (source: Source) => {
    const mine = ++run.current;
    setLoading(source.name);
    setError("");
    try {
      const l = await read(source);
      if (mine === run.current) replace(l);
      else l.client.stop();
    } catch (e) {
      if (mine === run.current) setError(e instanceof Error ? e.message : "The data could not be loaded.");
    } finally {
      if (mine === run.current) setLoading(undefined);
    }
  }, [replace]);

  useEffect(() => {
    const asked = new URLSearchParams(location.search).get("example");
    const id = EXAMPLES.some((e) => e.id === asked) ? asked! : undefined;
    const lost = !kept && history.state?.own === true;
    if (kept && (!id || id === kept.source.id)) {
      kept.client.onBusy = setBusy;
      return;
    }
    void load(example(id ?? EXAMPLES[0]!.id)).then(() => lost && setNotice("The page was reloaded. Your file is not kept, so please open it again. This is example data."));
  }, [load]);

  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(""), 4000);
    return () => clearTimeout(t);
  }, [said]);

  // A file can be dropped anywhere. Without this the browser would leave the page and show the file.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      setStart({ source: { id: "own", name: f.name, load: () => f.arrayBuffer() }, match: false });
      if (!history.state?.entry) open({ type: "import" });
    };
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, [open]);

  const choose = useCallback(async (part: Partial<Choice>) => {
    const before = now.current;
    if (!before) return;
    const mine = ++run.current;
    const choice = { ...before.choice, ...part };
    put({ ...before, choice });
    setError("");
    try {
      const view = await before.client.call<View>({ do: "view", args: [choice] }, "Calculating");
      if (mine === run.current && now.current?.client === before.client) put({ ...now.current, choice, view });
    } catch (e) {
      if (e instanceof Stopped || mine !== run.current) return;
      put({ ...now.current!, choice: before.choice });
      setError(e instanceof Error ? e.message : "This could not be calculated.");
    }
  }, [put]);

  const addFilter = useCallback((f: Filter) => {
    closeAll();
    const filters = now.current!.choice.filters.filter((x) => x.kind !== f.kind || x.key !== f.key);
    void choose({ filters: [...filters, f] });
  }, [choose, closeAll]);
  const client = state?.client;
  const method = state && state.view.analysis.summary.methods.includes(state.method) ? state.method : DEFAULT_METHOD;
  const lookback = state?.choice.lookback ?? 90;
  const list = useCallback((q: Query) => client!.call<Page>({ do: "list", args: [q] }), [client]);
  const sale = useCallback((id: string) => client!.call<SaleView | null>({ do: "sale", args: [id, method, lookback] }), [client, method, lookback]);
  const done = useCallback((l: Loaded) => {
    run.current++;
    setLoading(undefined);
    closeAll();
    replace(l);
  }, [closeAll, replace]);
  const upload = useCallback(() => {
    setStart(undefined);
    open({ type: "import" });
  }, [open]);
  const importer = <ImportDialog open={panel?.type === "import"} start={start} onClose={close} onDone={done} />;
  const only = useMemo(() => (state ? choiceText(state.choice) : ""), [state]);

  if (!state)
    return (
      <div className="wrap dash">
        <div className="toolbar"><h1 className="data">{error ? "No data yet" : "Loading example data"}</h1><button type="button" className="primary" onClick={upload}><Upload size={16} strokeWidth={1.75} />Open CSV</button></div>
        {error ? (
          <div className="panel"><div className="empty"><p role="alert">{error}</p><button type="button" className="outline" onClick={() => void load(example(EXAMPLES[0]!.id))}>Load the example again</button></div></div>
        ) : (
          <Skeleton />
        )}
        {importer}
      </div>
    );

  const { view, choice, source } = state;
  const s = view.analysis.summary;
  const setMethod = (m: string) => put({ ...now.current!, method: m });
  // In a file with one row per sale nobody is named, so there are no people to count.
  const people = source.mapping?.layout !== "deals";
  const nothing = s.sales === 0;
  const waiting = Boolean(busy || loading);
  const suffix = only ? "-filtered" : "";
  return (
    <div className="wrap dash" aria-busy={waiting}>
      <div className="toolbar">
        <DataMenu
          data={source} own={state.own?.name} onExample={(id) => void load(example(id))} onOwn={() => state.own && void load(state.own)} onUpload={upload}
          onColumns={() => (setStart({ source, match: true }), open({ type: "import", match: true }))}
        />
        {choice.filters.length === 0 && <span className="status soft">{loading ? <><LoaderCircle className="spin" size={14} aria-hidden="true" />Loading {loading}</> : `${plural(s.sales, "sale")}${people ? `, ${plural(s.people, "person", "people")}` : ""}`}</span>}
        {!nothing && alertCount(view) > 0 && <a className="alerts" href="#trust" onClick={(e) => (e.preventDefault(), document.getElementById("trust")?.scrollIntoView({ block: "start" }))}><TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />{plural(alertCount(view), "thing")} to check</a>}
        <Chips choice={choice} view={view} onChange={(filters) => void choose({ filters })} load={list} />
        <div className="tools">
          {choice.filters.length === 0 && <FilterMenu view={view} onAdd={addFilter} load={list} />}
          {view.span && <PeriodMenu choice={choice} span={view.span} onPick={(from, to) => void choose({ from, to, interval: null })} />}
          <MethodMenu view={view} method={method} lookback={lookback} onMethod={setMethod} onLookback={(days) => void choose({ lookback: days })} />
          <MoreMenu
            disabled={nothing}
            onUpload={upload}
            onCopy={() => navigator.clipboard.writeText(asText(s, method, only)).then(() => setSaid("Summary copied."), () => setSaid("Your browser did not allow copying. Use Download CSV instead."))}
            onCsv={() => (download(new Blob([asCsv(s)], { type: "text/csv;charset=utf-8" }), `credit-by-channel${suffix}.csv`), setSaid("CSV downloaded."))}
            onImage={() => void chartImage(s, method, only).then((b) => (download(b, `credit-by-channel${suffix}.png`), setSaid("Image downloaded.")), () => setSaid("The image could not be made. Use Download CSV instead."))}
          />
          <Tip text="Your file stays in this browser" side="bottom"><button type="button" className="primary" onClick={upload}><Upload size={16} strokeWidth={1.75} />Open CSV</button></Tip>
        </div>
      </div>
      {(error || notice) && (
        <p className={error ? "banner error" : "banner"} role={error ? "alert" : "status"}><CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" /><span>{error || notice}</span><button type="button" className="icon-button small" aria-label="Close this message" onClick={() => (setError(""), setNotice(""))}><X size={16} strokeWidth={1.75} /></button></p>
      )}
      <div className={waiting ? "board wait" : "board"}>
        {nothing ? (
          <section className="panel" aria-label="No result">
            <div className="empty"><p><strong>No sales match.</strong> There is nothing for {only}.</p><button type="button" className="outline" onClick={() => void choose({ filters: [], from: null, to: null, interval: null })}>Show everything again</button></div>
          </section>
        ) : (
          <>
            <Overview
              view={view} method={method} tile={state.tile} onTile={(tile) => put({ ...now.current!, tile })} onInterval={(interval) => void choose({ interval })}
              onZoom={(b) => void choose({ from: b.start, to: b.end, interval: null })} onChannel={(name) => open({ type: "channel", name })} onAll={() => open({ type: "table", list: "channels" })}
            />
            <div className="columns">
              <LeftPanel view={view} method={method} tab={left} onTab={setLeft} onMethod={setMethod} onFilter={addFilter} onOpen={(name) => open({ type: "channel", name })} onAll={() => open({ type: "table", list: "channels" })} />
              <RightPanel view={view} tab={right} onTab={setRight} onFilter={addFilter} onSale={(id) => open({ type: "sale", id })} onAll={() => open({ type: "table", list: right })} />
              <Trust view={view} people={people} filters={choice.filters} />
              <Ask view={view} only={only} onSaid={setSaid} />
            </div>
          </>
        )}
      </div>
      <p className={said ? "toast on" : "toast"} role="status">{said}</p>
      {importer}
      <TableSheet list={panel?.type === "table" ? panel.list : undefined} view={view} method={method} onClose={close} load={list} onFilter={addFilter} onSale={(id) => open({ type: "sale", id })} onOpen={(name) => open({ type: "channel", name })} />
      <SaleSheet id={panel?.type === "sale" ? panel.id : undefined} method={method} currency={s.currency} onClose={close} load={sale} />
      <ChannelSheet name={panel?.type === "channel" ? panel.name : undefined} view={view} method={method} onClose={close} onMethod={setMethod} onFilter={addFilter} />
    </div>
  );
}

function Skeleton() {
  return (
    <div className="board" aria-hidden="true">
      <div className="panel overview skeleton"><div className="tiles">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div><div className="chart-area" /></div>
      <div className="columns">{[0, 1].map((i) => <div key={i} className="panel list skeleton">{Array.from({ length: 8 }, (_, n) => <i key={n} style={{ width: `${70 - n * 8}%` }} />)}</div>)}</div>
    </div>
  );
}
