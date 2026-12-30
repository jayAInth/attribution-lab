/** The same rules as src/attribution_lab/ingest.py, tested on the same files. */
import rules from "../../../src/attribution_lab/channel_rules.json";
import { compareText, compareTouches, netCents, type Dataset, type Deal, type Touch } from "./types";

const REQUIRED = ["contact_id", "timestamp", "event"];
const OPTIONAL = ["channel", "deal_id", "amount", "currency", "utm_source", "utm_medium", "utm_campaign"];
const EVENTS = ["touch", "lead", "opportunity", "won", "refund"];
const MAX_ROWS = 200_000;
const MAX_PROBLEMS = 50;
const LABEL_LIMIT = 80;
const NOT_TWO_DECIMALS = new Set(
  "BHD BIF CLP DJF GNF IQD ISK JOD JPY KMF KRW KWD LYD OMR PYG RWF TND UGX UYI VND VUV XAF XOF XPF".split(" "),
);
const TIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(Z|[+-]\d{2}:\d{2})?$/;
const AMOUNT = /^\d{1,12}(?:\.\d{1,2})?$/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

export interface Problem {
  line: number;
  code: string;
  message: string;
}

export class ImportFailed extends Error {
  constructor(readonly problems: Problem[]) {
    super(problems.map((p) => `Line ${p.line}: ${p.message}`).join("\n"));
  }
}

class RowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const strip = (s: string): string => s.replace(/^[ \t\r\n\u00a0\ufeff]+|[ \t\r\n\u00a0\ufeff]+$/g, "");

function readRows(input: string): { line: number; cells: string[] }[] {
  const text = input.replace(/^\ufeff/, "");
  const first = text.split("\n", 1)[0]!;
  const delimiter = first.includes(";") && !first.includes(",") ? ";" : ",";
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let line = 1;
  let state: "start" | "plain" | "quoted" | "closed" = "start";

  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => strip(c))) rows.push({ line, cells: cells.map(strip) });
    if (rows.length > MAX_ROWS + 1) throw new ImportFailed([{ line, code: "too_many_rows", message: `more than ${MAX_ROWS} rows` }]);
    cells = [];
    cell = "";
    state = "start";
  };
  const broken = (why: string) => new ImportFailed([{ line, code: "bad_csv", message: `broken CSV quoting (${why})` }]);

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const newline = c === "\n" || c === "\r";
    if (newline && c === "\r" && text[i + 1] === "\n") i++;
    if (state === "quoted") {
      if (c === '"') state = "closed";
      else if (newline) {
        cell += "\n";
        line++;
      } else cell += c;
    } else if (newline) {
      endRow();
      line++;
    } else if (c === delimiter) {
      cells.push(cell);
      cell = "";
      state = "start";
    } else if (state === "closed") {
      if (c !== '"') throw broken("text after a closing quote");
      cell += '"';
      state = "quoted";
    } else if (c === '"' && state === "start") state = "quoted";
    else {
      cell += c;
      state = "plain";
    }
  }
  if (state === "quoted") {
    if (text.endsWith("\n") || text.endsWith("\r")) line--;
    throw broken("a quote is never closed");
  }
  if (cell || cells.length || state === "closed") endRow();
  return rows;
}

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

function label(text: string): string {
  const clean = text.normalize("NFC").toLowerCase().replace(/[\p{C}\p{Z}]/gu, " ");
  return [...clean.split(" ").filter(Boolean).join(" ")].slice(0, LABEL_LIMIT).join("");
}

function deriveChannel(source: string, medium: string): string {
  const rule = rules.rules.find((r) => r.medium.includes(medium) && (r.source.includes("*") || r.source.includes(source)));
  return rule?.channel ?? rules.fallback;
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
  const notices: Record<string, number> = {};
  const note = (code: string, n = 1) => (notices[code] = (notices[code] ?? 0) + n);
  const touches = new Map<string, Map<string, Touch>>();
  const leadAt = new Map<string, number>();
  const opportunities = new Map<string, { at: number; contact: string }>();
  const won = new Map<string, { line: number; deal: Deal }>();
  const refunds: { line: number; id: string; contact: string; at: number; cents: number }[] = [];
  let currency = "";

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
        const value = (name: string): string => {
          let raw = get(name);
          if (EMAIL.test(raw)) {
            note("email_removed");
            raw = "(email removed)";
          }
          if ((name === "utm_source" || name === "utm_medium") && raw !== raw.toLowerCase()) note("utm_upper_case");
          if (name.startsWith("utm_") && raw.includes(" ") && raw !== "(email removed)") note("utm_space");
          return label(raw);
        };
        let channel = value("channel").replace(/[ -]/g, "_");
        const campaign = value("utm_campaign");
        const source = value("utm_source");
        const medium = value("utm_medium");
        if (!channel) {
          channel = deriveChannel(source, medium);
          note("channel_derived");
        }
        const key = JSON.stringify([at, channel, campaign, source, medium]);
        const group = touches.get(contact) ?? new Map<string, Touch>();
        if (group.has(key)) note("duplicate_touch");
        touches.set(contact, group.set(key, { at, channel, campaign, source, medium }));
        continue;
      }
      if (event === "lead") {
        leadAt.set(contact, Math.min(at, leadAt.get(contact) ?? at));
        continue;
      }
      const id = [...get("deal_id")].slice(0, LABEL_LIMIT).join("");
      if (!id) throw new RowError("missing_deal_id", `a ${event} row needs a deal_id`);
      if (event === "opportunity") {
        const known = opportunities.get(id);
        if (known && known.contact !== contact) throw new RowError("contact_mismatch", `deal "${id}" has two contacts`);
        opportunities.set(id, { at: Math.min(at, known?.at ?? at), contact });
        continue;
      }
      const cents = parseAmount(get("amount"));
      const unit = get("currency").toUpperCase() || "EUR";
      if (!/^[A-Z]{3}$/.test(unit) || NOT_TWO_DECIMALS.has(unit))
        throw new RowError("bad_currency", `currency "${unit}" is not supported`);
      if (currency && unit !== currency)
        throw new RowError("mixed_currency", `${unit} and ${currency} in one file. Convert first`);
      currency = unit;
      if (event === "refund") refunds.push({ line, id, contact, at, cents });
      else if (won.has(id)) throw new RowError("duplicate_deal", `deal "${id}" is won twice`);
      else
        won.set(id, { line, deal: { id, contact, closedAt: at, wonCents: cents, refundCents: 0, opportunityAt: null } });
    } catch (error) {
      if (!(error instanceof RowError)) throw error;
      problems.push({ line, code: error.code, message: error.message });
    }
  }

  // Refunds are applied last because a file does not have to be in time order.
  for (const { line, id, contact, at, cents } of refunds) {
    const deal = won.get(id)?.deal;
    if (!deal) problems.push({ line, code: "refund_without_deal", message: `refund for unknown deal "${id}"` });
    else if (deal.contact !== contact)
      problems.push({ line, code: "contact_mismatch", message: `deal "${id}" has two contacts` });
    else if (at < deal.closedAt)
      problems.push({ line, code: "refund_before_sale", message: "the refund is before the sale" });
    else if (cents > netCents(deal))
      problems.push({ line, code: "refund_too_large", message: `refunds for "${id}" exceed its amount` });
    else deal.refundCents += cents;
  }
  for (const [id, { at, contact }] of opportunities) {
    const sale = won.get(id);
    if (!sale) continue;
    if (sale.deal.contact !== contact)
      problems.push({ line: sale.line, code: "contact_mismatch", message: `deal "${id}" has two contacts` });
    sale.deal.opportunityAt = at;
  }
  if (problems.length) throw new ImportFailed(problems.sort((a, b) => a.line - b.line).slice(0, MAX_PROBLEMS));

  const extra = header.filter((c) => !REQUIRED.includes(c) && !OPTIONAL.includes(c)).length;
  if (extra) note("columns_dropped", extra);
  return {
    touches: new Map([...touches].map(([c, group]) => [c, [...group.values()].sort(compareTouches)])),
    deals: [...won.values()].map((w) => w.deal).sort((a, b) => compareText(a.id, b.id)),
    leadAt,
    currency: currency || "EUR",
    notices,
  };
}
