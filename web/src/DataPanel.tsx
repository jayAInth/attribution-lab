import { useRef, useState } from "react";
import { money } from "./lib/format";
import type { Problem } from "./lib/ingest";
import { netCents, type Dataset } from "./lib/types";

export interface Sample {
  id: string;
  title: string;
  story: string;
  contacts: number;
  true_incremental_cents: Record<string, number>;
}

export type Source = { kind: "sample"; id: string } | { kind: "example" } | { kind: "upload"; name: string };

const MAX_BYTES = 25_000_000;
const EDITABLE = 60_000;

const NOTICES: Record<string, string> = {
  duplicate_touch: "exact copies of a touch, counted once",
  email_removed: "values with an email address, address removed",
  utm_upper_case: "UTM values with capital letters, changed to lower case",
  utm_space: "UTM values with spaces",
  channel_derived: "touches without a channel, worked out from the UTM values",
  columns_dropped: "columns not used",
};

interface Props {
  samples: Sample[];
  source: Source;
  text: string | null;
  problems: Problem[] | null;
  dataset: Dataset | null;
  loadError: string;
  assumeUtc: boolean;
  onAssumeUtc: (value: boolean) => void;
  onChoose: (source: Source, text?: string) => void;
  onEdit: (text: string) => void;
}

export function DataPanel(props: Props) {
  const { samples, source, text, problems, dataset, loadError, assumeUtc } = props;
  const [fileError, setFileError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const sample = source.kind === "sample" ? samples.find((s) => s.id === source.id) : undefined;
  const value = source.kind === "sample" ? source.id : source.kind;

  const open = async (file: File | undefined) => {
    if (!file) return;
    setFileError("");
    if (file.size > MAX_BYTES) {
      setFileError("This file is larger than 25 MB. Export a shorter time range.");
      return;
    }
    try {
      const body = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      props.onChoose({ kind: "upload", name: file.name }, body);
    } catch {
      setFileError("This is not a UTF-8 text file. Export it as CSV (UTF-8) and try again.");
    }
  };

  return (
    <section className="data" aria-label="Choose data">
      <div className="data-row">
        <label>
          Data
          <select
            value={value}
            onChange={(e) => {
              setFileError("");
              if (e.target.value === "example") props.onChoose({ kind: "example" });
              else if (e.target.value !== "upload") props.onChoose({ kind: "sample", id: e.target.value });
            }}
          >
            <optgroup label="Synthetic, true effects known">
              {samples.length ? (
                samples.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))
              ) : (
                <option value="harvest">Loading</option>
              )}
            </optgroup>
            <option value="example">Small example you can edit</option>
            {source.kind === "upload" && <option value="upload">{source.name}</option>}
          </select>
        </label>
        <button type="button" onClick={() => input.current?.click()}>
          Open your CSV
        </button>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          hidden
          aria-label="CSV file"
          onChange={(e) => {
            void open(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <span className="private">Your file is read in this browser and never leaves it.</span>
      </div>

      {(loadError || fileError) && (
        <p className="problem" role="alert">
          {fileError || loadError}
        </p>
      )}
      {sample && <p className="story">{sample.story}</p>}
      {text === null && !loadError && <p className="story">Loading the sample.</p>}

      {problems && (
        <div className="problem" role="alert">
          <strong>Nothing was calculated. Fix {problems.length === 1 ? "this problem" : `these ${problems.length} problems`} first.</strong>
          <ul>
            {problems.slice(0, 8).map((p) => (
              <li key={`${p.line}${p.code}`}>
                Line {p.line}: {p.message}
              </li>
            ))}
          </ul>
          {problems.length > 8 && <p>And {problems.length - 8} more.</p>}
          {problems.some((p) => p.code === "no_timezone") && (
            <button type="button" onClick={() => props.onAssumeUtc(true)}>
              Treat times without a zone as UTC
            </button>
          )}
        </div>
      )}
      {dataset && (
        <p className="facts">
          {dataset.deals.length} sales, {money(dataset.deals.reduce((s, d) => s + netCents(d), 0), dataset.currency)} after
          refunds, {[...dataset.touches.values()].reduce((s, t) => s + t.length, 0)} touches from {dataset.touches.size}{" "}
          people.
          {Object.entries(dataset.notices).map(([code, n]) => (
            <span key={code}>
              {" "}
              {n} {NOTICES[code]}.
            </span>
          ))}
          {assumeUtc && <span> Times without a zone are read as UTC.</span>}
        </p>
      )}

      {source.kind !== "sample" && text !== null && (
        <details open={source.kind === "example" || undefined}>
          <summary>{text.length <= EDITABLE ? "Edit the rows" : "First rows"}</summary>
          <textarea
            aria-label="Journey CSV"
            spellCheck={false}
            rows={12}
            readOnly={text.length > EDITABLE}
            value={text.length > EDITABLE ? text.slice(0, 4000) : text}
            onChange={(e) => props.onEdit(e.target.value)}
          />
          <p>
            Events are touch, lead, opportunity, won and refund. Times need a zone, amounts use a dot. Channel can be left
            empty if utm_source and utm_medium are there.
          </p>
        </details>
      )}
    </section>
  );
}
