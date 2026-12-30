/** The strict import: the same rules as src/attribution_lab/ingest.py, tested on the same files. */
import { Collector } from "./collector";
import { readRows } from "./csv";
import { ImportFailed, RowError, type Problem } from "./problems";
import type { Dataset } from "./types";

const REQUIRED = ["contact_id", "timestamp", "event"];
const OPTIONAL = ["channel", "deal_id", "amount", "currency", "utm_source", "utm_medium", "utm_campaign"];
export const EVENTS = ["touch", "lead", "opportunity", "won", "refund"];
const MAX_PROBLEMS = 50;
const TIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(Z|[+-]\d{2}:\d{2})?$/;
const AMOUNT = /^\d{1,12}(?:\.\d{1,2})?$/;

export function parseTime(text: string, assumeUtc: boolean): number {
  const m = TIME.exec(text);
  if (!m) throw new RowError("bad_timestamp", `cannot read the time "${text}". Use 2026-03-01T14:30:00Z`);
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map((v) => Number(v ?? 0)) as [
    number, number, number, number, number, number,
  ];
  const invalid = new RowError("bad_timestamp", `"${text}" is not a real date and time`);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (year < 1 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw invalid;
  if (hour > 23 || minute > 59 || second > 59) throw invalid;
  date.setUTCHours(hour, minute, second);
  let ms = date.getTime();
  const offset = m[8];
  if (offset === undefined) {
    if (!assumeUtc)
      throw new RowError("no_timezone", `the time "${text}" has no time zone. Add Z or an offset like +01:00`);
  } else if (offset !== "Z") {
    const hours = Number(offset.slice(1, 3));
    const minutes = Number(offset.slice(4));
    if (hours > 14 || minutes > 59) throw invalid;
    ms -= (offset[0] === "-" ? -1 : 1) * (hours * 60 + minutes) * 60_000;
  }
  return ms + Number((m[7] ?? "0").padEnd(3, "0").slice(0, 3));
}

export function parseAmount(text: string): number {
  if (text.startsWith("-"))
    throw new RowError("bad_amount", `the amount "${text}" is negative. Use a refund row instead`);
  if (!AMOUNT.test(text))
    throw new RowError("bad_amount", `cannot read the amount "${text}". Use digits and a dot, for example 1234.50`);
  const [whole, cents = ""] = text.split(".");
  return Number(whole) * 100 + Number(cents.padEnd(2, "0"));
}

export function parseCsv(text: string, options: { assumeUtc?: boolean } = {}): Dataset {
  const rows = readRows(text);
  const top = rows[0];
  const refuse = (line: number, code: string, message: string) => new ImportFailed([{ line, code, message }]);
  if (!top) throw refuse(1, "empty_file", "the file is empty");
  const header = top.cells.map((c) => c.toLowerCase());
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length) throw refuse(top.line, "missing_column", `missing column: ${missing.join(", ")}`);
  const twice = [...REQUIRED, ...OPTIONAL].filter((c) => header.indexOf(c) !== header.lastIndexOf(c));
  if (twice.length) throw refuse(top.line, "repeated_column", `column appears twice: ${twice.join(", ")}`);

  const problems: Problem[] = [];
  const all = new Collector();
  for (const { line, cells } of rows.slice(1)) {
    try {
      if (cells.length !== header.length)
        throw new RowError("column_count", `has ${cells.length} values but the header has ${header.length}`);
      const get = (name: string): string => {
        const i = header.indexOf(name);
        return i < 0 ? "" : cells[i]!;
      };
      const event = get("event").toLowerCase();
      if (!EVENTS.includes(event))
        throw new RowError("bad_event", `unknown event "${get("event")}". Use ${EVENTS.join(", ")}`);
      const contact = get("contact_id");
      if (!contact) throw new RowError("missing_contact", "contact_id is empty");
      const at = parseTime(get("timestamp"), options.assumeUtc ?? false);
      if (event === "touch") {
        const [channel, source, medium, campaign] = ["channel", "utm_source", "utm_medium", "utm_campaign"].map(get) as [
          string, string, string, string,
        ];
        all.touch(contact, at, { channel, source, medium, campaign });
      } else if (event === "lead") all.lead(contact, at);
      else {
        const id = all.dealId(get("deal_id"), event);
        if (event === "opportunity") all.opportunity(contact, at, id);
        else {
          const cents = parseAmount(get("amount"));
          all.money(event as "won" | "refund", { line, id, contact, at, cents }, get("currency").toUpperCase() || "EUR");
        }
      }
    } catch (error) {
      if (!(error instanceof RowError)) throw error;
      problems.push({ line, code: error.code, message: error.message });
    }
  }
  const ds = all.finish(problems);
  if (problems.length) throw new ImportFailed(problems.sort((a, b) => a.line - b.line).slice(0, MAX_PROBLEMS));
  const extra = header.filter((c) => !REQUIRED.includes(c) && !OPTIONAL.includes(c)).length;
  if (extra) all.note("columns_dropped", extra);
  return ds;
}
