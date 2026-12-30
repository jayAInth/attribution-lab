/** Everything the page does with a file. Runs in a worker, so a large file does not freeze the page. */
import { decode, findDelimiter, notText, readRows, type Row } from "./csv";
import {
  describe, formats, gaps, guess, guessMeanings, importTable, meaningColumn, preview,
  type Column, type Formats, type Gap, type Imported, type Mapping, type PreviewRow, type Table,
} from "./match";
import { ImportFailed } from "./problems";
import { oneSale, TooTangled, type Analysis, type SaleView } from "./summary";
import { EVERYTHING, Lens, type Choice, type Page, type Query, type View } from "./view";

export type Checked = { mapping: Mapping; formats: Formats; gaps: Gap[]; preview: PreviewRow[] };
export type Opened = {
  columns: Column[];
  rows: number;
  encoding: string;
  delimiter: string;
  first: Checked;
  /** True when nothing needs a second look, so the result can be shown at once. */
  clear: boolean;
};
export type ProblemGroup = { code: string; title: string; fix: string; count: number; lines: number[]; example: string };
export type Built =
  | { ok: true; analysis: Analysis; view: View }
  | { ok: false; reason: "rows"; groups: ProblemGroup[]; bad: number; rows: number; canSkip: boolean }
  | { ok: false; reason: "result"; message: string };
export type Progress = (label: string, done?: number, total?: number) => void;

export class FileProblem extends Error {}
export const MAX_BYTES = 60_000_000;

const FIXES: Record<string, [title: string, fix: string]> = {
  bad_timestamp: ["Dates that cannot be read", "Use a date such as 2026-03-01 or 01.03.2026. Check the date order below."],
  bad_amount: ["Amounts that cannot be read", "Use plain numbers. Check the number format below."],
  missing_amount: ["Sales without an amount", "Fill in the amount, or set Amount to “Not in this file” to count sales instead."],
  negative_amount: ["Sales with a negative amount", "Record money that was paid back as its own refund row with the same sale number."],
  missing_contact: ["Rows without a person", "Fill in the contact or user number. Without it a contact cannot be linked to a sale."],
  missing_deal_id: ["Rows without a sale number", "Fill in the number, or set that column to “Not in this file”."],
  refund_without_id: ["Refunds without a sale number", "Add the number of the sale that was refunded."],
  bad_event: ["Rows that do not say what happened", "Fill in the empty cells."],
  duplicate_deal: ["The same sale more than once", "Keep one row per sale. If the numbers are not unique, set that column to “Not in this file”."],
  contact_mismatch: ["One sale with two people", "Use the same person for all rows of a sale."],
  refund_without_deal: ["Refunds for a sale that is not in the file", "Add the sale, or remove the refund."],
  refund_before_sale: ["Refunds before their sale", "Check the two dates."],
  refund_too_large: ["Refunds larger than their sale", "Check the amounts."],
  bad_currency: ["Currencies that are not supported", "Use a three-letter code such as EUR. Currencies without cents do not work."],
  mixed_currency: ["More than one currency", "Convert all amounts to one currency first. Adding them up would be wrong."],
  column_count: ["Rows with too many values", "A value probably contains the sign that separates columns. Put that value in quotes."],
  touch_without_channel: ["Dates without a channel", "Fill in the channel next to the date."],
  touch_without_date: ["Channels without a date", "Fill in the date, or remove all date columns below to use only the order."],
};

export class Engine {
  private table?: Table;
  private delimiter = ",";
  private columns: Column[] = [];
  private data?: Imported;
  private lens?: Lens;
  constructor(
    private readonly progress: Progress = () => {},
    private readonly monthFirst = false,
  ) {}

  open(bytes: Uint8Array, zone: string): Opened {
    if (bytes.length > MAX_BYTES) throw new FileProblem("This file is larger than 60 MB. Export a shorter time range and try again.");
    const wrong = notText(bytes);
    if (wrong) throw new FileProblem(wrong);
    this.progress("Reading rows");
    const { text, encoding } = decode(bytes);
    const { delimiter, body, skippedLines } = findDelimiter(text);
    let rows: Row[];
    try {
      rows = readRows(body, delimiter, (n) => this.progress("Reading rows", n));
    } catch (error) {
      if (!(error instanceof ImportFailed)) throw error;
      const p = error.problems[0]!;
      throw new FileProblem(
        p.code === "too_many_rows"
          ? "This file has more than 200,000 rows. Export a shorter time range and try again."
          : `Row ${p.line + skippedLines} has a quotation mark that is never closed, or text right after one. Fix that row or export the file again.`,
      );
    }
    for (const r of rows) r.line += skippedLines;
    const top = rows.shift();
    if (!top) throw new FileProblem("This file is empty. Choose a CSV file with one line of column names and at least one row.");
    if (!rows.length) throw new FileProblem("This file has column names but no rows. Check the export and try again.");
    if (top.cells.length < 2) throw new FileProblem("Only one column was found. Export the table as CSV, with commas, semicolons or tabs between the columns.");
    this.table = { header: top.cells, rows };
    this.delimiter = delimiter;
    this.progress("Matching the columns");
    this.columns = describe(this.table);
    const first = this.check(guess(this.table, this.columns, zone));
    const heads = top.cells.map((x) => x.toLowerCase());
    const standard = ["contact_id", "timestamp", "event"].every((c) => heads.includes(c));
    const clear = standard && !first.gaps.length && first.formats.datesSure && first.formats.numbersSure;
    return { columns: this.columns, rows: rows.length, encoding, delimiter, first, clear };
  }

  /** Called after every change in the matching step. */
  check(mapping: Mapping, previous?: Mapping): Checked {
    const table = this.table!;
    if (previous && (meaningColumn(previous) !== meaningColumn(mapping) || previous.layout !== mapping.layout))
      mapping = { ...mapping, meanings: guessMeanings(mapping, this.columns) };
    const f = formats(table, mapping, this.delimiter, this.monthFirst);
    return { mapping, formats: f, gaps: gaps(mapping, this.columns), preview: preview(table, mapping, f) };
  }

  build(mapping: Mapping, lookbackDays: number, skip: boolean): Built {
    const table = this.table!;
    const f = formats(table, mapping, this.delimiter, this.monthFirst);
    const data = importTable(table, mapping, { formats: f, skip, onRows: (n) => this.progress("Checking rows", n, table.rows.length) });
    if (data.problems.length && !skip) {
      const groups = new Map<string, ProblemGroup>();
      for (const p of data.problems) {
        const [title, fix] = FIXES[p.code] ?? [p.message, ""];
        const g = groups.get(p.code) ?? { code: p.code, title, fix, count: 0, lines: [], example: p.message };
        g.count++;
        if (g.lines.length < 5) g.lines.push(p.line);
        groups.set(p.code, g);
      }
      const bad = new Set(data.problems.map((p) => p.line)).size;
      const canSkip = data.ds.deals.length > 0 && !groups.has("mixed_currency");
      return { ok: false, reason: "rows", groups: [...groups.values()].sort((a, b) => b.count - a.count), bad, rows: data.rows, canSkip };
    }
    const names = table.header.map((h) => h.toLowerCase().trim());
    if (mapping.layout === "deals" && names.some((n) => /^(conversions|key events|transactions|purchases)$/.test(n))) data.ds.notices.rows_as_sales = 1;
    this.data = data;
    this.lens = new Lens(data);
    return this.first(data, lookbackDays);
  }

  /** The first look at a file. What makes the whole file useless is said here, not on an empty dashboard. */
  private first(data: Imported, lookback: number): Built {
    const stop = (message: string): Built => ({ ok: false, reason: "result", message });
    if (!data.ds.deals.length)
      return stop("No row counts as a sale, so there is no credit to share. Check which value means a sale, or which column holds the amount.");
    try {
      const view = this.view({ ...EVERYTHING, lookback });
      const { total, noTouch, channels } = view.analysis.summary;
      if (total <= 0) return stop("All sales together are worth nothing. Check the amount column, or set it to “Not in this file” to count sales instead.");
      if (!channels.length || noTouch === total)
        return stop("No sale has a contact before it. Check that contacts and sales use the same person column and that the dates are read correctly.");
      return { ok: true, analysis: view.analysis, view };
    } catch (error) {
      if (error instanceof TooTangled) return stop(error.message);
      throw error;
    }
  }

  view(choice: Choice): View {
    return this.lens!.look(choice, (done, total) => this.progress("Calculating methods", done, total));
  }

  list(query: Query): Page {
    return this.lens!.list(query);
  }

  sale(id: string, method: string, lookbackDays: number): SaleView | null {
    return this.data ? oneSale(this.data, id, method, lookbackDays) : null;
  }
}
