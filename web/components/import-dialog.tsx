"use client";
import { FileSpreadsheet, LoaderCircle, LockKeyhole, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { EngineClient, Stopped, type Busy } from "@/lib/client";
import type { Built, Checked, Opened } from "@/lib/engine";
import { count } from "@/lib/format";
import type { Mapping } from "@/lib/match";
import { MAX_FILE_BYTES } from "@/lib/site";
import type { View } from "@/lib/view";
import { Match, type Failure } from "./match";
import { Sheet } from "./ui";

export type Source = { id: string; name: string; load: () => Promise<ArrayBuffer>; mapping?: Mapping; skip?: boolean };
export type Loaded = { source: Source; client: EngineClient; view: View };
/** `source` starts with a known file: one that was dropped on the page, or the current one to change its columns. */
type Props = { open: boolean; start?: { source: Source; match: boolean }; onClose: () => void; onDone: (l: Loaded) => void };

const LOOKBACK = 90;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const openCall = (bytes: ArrayBuffer) => ({ do: "open", bytes, zone: zone(), monthFirst: navigator.language === "en-US" }) as const;

export function ImportDialog({ open, start, onClose, onDone }: Props) {
  const client = useRef<EngineClient>(undefined);
  const file = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source>();
  const [opened, setOpened] = useState<Opened>();
  const [checked, setChecked] = useState<Checked>();
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState<Busy>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [over, setOver] = useState(false);
  const run = useRef(0);

  const clear = useCallback(() => {
    run.current++;
    client.current?.stop();
    client.current = undefined;
    setOpened(undefined);
    setChecked(undefined);
    setFailure(undefined);
    setBusy(undefined);
    setError("");
    setNotice("");
  }, []);

  const build = useCallback(async (from: Source, mapping: Mapping, skip: boolean) => {
    const c = client.current!;
    setFailure(undefined);
    try {
      const built = await c.call<Built>({ do: "build", args: [mapping, LOOKBACK, skip] }, "Checking rows");
      if (c !== client.current) return;
      if (!built.ok) return setFailure(built);
      client.current = undefined; // The dashboard keeps this worker.
      onDone({ source: { ...from, mapping, skip }, client: c, view: built.view });
    } catch (e) {
      if (e instanceof Stopped || c !== client.current) return;
      setError(e instanceof Error ? e.message : "Something went wrong. Choose the file again.");
      setOpened(undefined);
    }
  }, [onDone]);

  const take = useCallback(async (from: Source, match = false) => {
    clear();
    const mine = run.current;
    const c = new EngineClient();
    client.current = c;
    c.onBusy = (b) => client.current === c && setBusy(b);
    setSource(from);
    try {
      setBusy({ label: "Reading the file" });
      const bytes = await from.load();
      if (mine !== run.current) return;
      const result = await c.call<Opened>(openCall(bytes), "Reading the file", [bytes]);
      const first = from.mapping ? await c.call<Checked>({ do: "check", args: [from.mapping] }) : result.first;
      if (mine !== run.current) return;
      setOpened(result);
      setChecked(first);
      if (result.clear && !match) await build(from, first.mapping, false);
    } catch (e) {
      if (e instanceof Stopped || mine !== run.current) return;
      setBusy(undefined);
      setError(e instanceof Error ? e.message : "This file could not be read.");
    }
  }, [build, clear]);

  useEffect(() => {
    if (open && start) void take(start.source, start.match);
    if (!open) clear();
  }, [open, start, take, clear]);

  const pick = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      clear();
      return setError("This file is larger than 60 MB. Export a shorter time range and try again.");
    }
    void take({ id: "own", name: f.name, load: () => f.arrayBuffer() }).then(() => files.length > 1 && setNotice("Only the first file is used. Put several exports into one file first."));
  };
  const change = async (mapping: Mapping) => {
    const c = client.current;
    if (!c || !checked) return;
    setFailure(undefined);
    setChecked({ ...checked, mapping });
    const next = await c.call<Checked>({ do: "check", args: [mapping, checked.mapping] }).catch(() => undefined);
    if (next && c === client.current) setChecked(next);
  };
  const stop = () => {
    clear();
    setNotice("Stopped. Choose the file again to start over.");
  };
  const matching = Boolean(opened && checked && source);
  const working = busy && (
    <div className="working">
      <p role="status"><LoaderCircle className="spin" size={16} strokeWidth={2} aria-hidden="true" /><strong>{busy.label}</strong>{busy.done !== undefined && <span className="num soft">{count(busy.done)}{busy.total ? ` of ${count(busy.total)}` : ""}</span>}</p>
      <progress aria-label={busy.label} {...(busy.done !== undefined && busy.total ? { value: busy.done, max: busy.total } : {})} />
      <button type="button" className="outline" onClick={stop}>Stop</button>
    </div>
  );

  return (
    <Sheet
      kind="modal" wide={matching} open={open} onClose={onClose} title={matching ? "Match the columns" : "Open a CSV file"}
      about={matching ? undefined : "An export from a CRM, a shop or an analytics tool"}
      foot={matching ? (
        working || (
          <>
            {checked!.gaps.length > 0 && <ul className="error" aria-label="Still open">{checked!.gaps.map((g) => <li key={g.field + g.text}>{g.text}</li>)}</ul>}
            <button type="button" className="outline" onClick={clear}>Choose another file</button>
            <button type="button" className="primary" disabled={checked!.gaps.length > 0} onClick={() => void build(source!, checked!.mapping, false)}>Show the result</button>
          </>
        )
      ) : undefined}
    >
      {matching ? (
        <Match name={source!.name} opened={opened!} checked={checked!} failure={failure} onChange={change} onBuild={(skip) => void build(source!, checked!.mapping, skip)} />
      ) : (
        <>
          <div
            className={over ? "drop over" : "drop"}
            onDragEnter={() => setOver(true)} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
            onDrop={(e) => (e.preventDefault(), e.stopPropagation(), setOver(false), !busy && pick(e.dataTransfer.files))}
          >
            {working || (
              <>
                <Upload size={24} strokeWidth={1.5} aria-hidden="true" />
                <button type="button" className="primary" onClick={() => file.current?.click()} aria-describedby="stays">Choose a file</button>
                <p className="soft">or drop it here. Up to 60 MB and 200,000 rows</p>
              </>
            )}
            <input
              ref={file} type="file" hidden aria-label="CSV file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
              onChange={(e) => (pick(e.target.files), (e.target.value = ""))}
            />
          </div>
          {error && <p className="error boxed" role="alert">{error}</p>}
          {!error && notice && <p className="boxed" role="status">{notice}</p>}
          <p id="stays" className="with-icon"><LockKeyhole size={16} strokeWidth={1.75} aria-hidden="true" />Your file stays in this browser. It is not uploaded.</p>
          <div className="formats">
            <h3>What the file should contain</h3>
            <p><FileSpreadsheet size={16} strokeWidth={1.75} aria-hidden="true" /><span><strong>One row per event</strong>: person, date, what happened, channel, amount. <a href="/samples/harvest.csv" download="sample-one-row-per-event.csv">Sample file</a></span></p>
            <p><FileSpreadsheet size={16} strokeWidth={1.75} aria-hidden="true" /><span><strong>One row per sale</strong>: amount and the channels before it, in one column or several. <a href="/samples/deals.csv" download="sample-one-row-per-sale.csv">Sample file</a></span></p>
            <p className="soft">Column names do not have to match. You can check them in the next step.</p>
          </div>
        </>
      )}
    </Sheet>
  );
}
