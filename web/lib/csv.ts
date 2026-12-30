/** Reads CSV text into rows. The same quoting rules as Python's csv module in strict mode. */
import { ImportFailed } from "./problems";

export const MAX_ROWS = 200_000;
export type Row = { line: number; cells: string[] };

export const strip = (s: string): string => s.replace(/^[ \t\r\n\u00a0\ufeff]+|[ \t\r\n\u00a0\ufeff]+$/g, "");

/** `onRows` is called now and then with the number of rows read, so a page can show progress. */
export function readRows(input: string, delimiter?: string, onRows?: (rows: number) => void): Row[] {
  const text = input.replace(/^\ufeff/, "");
  const first = text.split("\n", 1)[0]!;
  const comma = delimiter ?? (first.includes(";") && !first.includes(",") ? ";" : ",");
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = "";
  let line = 1;
  let state: "start" | "plain" | "quoted" | "closed" = "start";

  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => strip(c))) rows.push({ line, cells: cells.map(strip) });
    if (rows.length > MAX_ROWS + 1)
      throw new ImportFailed([{ line, code: "too_many_rows", message: `more than ${MAX_ROWS} rows` }]);
    if (onRows && rows.length % 20_000 === 0) onRows(rows.length);
    cells = [];
    cell = "";
    state = "start";
  };
  const broken = (why: string) =>
    new ImportFailed([{ line, code: "bad_csv", message: `broken CSV quoting (${why})` }]);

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
    } else if (c === comma) {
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

/** UTF-8 first, then UTF-16 with a mark, then the old Windows encoding that Excel still writes. */
export function decode(bytes: Uint8Array): { text: string; encoding: string } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes), encoding: "UTF-16" };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes), encoding: "UTF-16" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "Windows-1252" };
  }
}

/** Why these bytes are not a text table, in words for the person who chose the file. */
export function notText(bytes: Uint8Array): string | null {
  const starts = (...b: number[]) => b.every((x, i) => bytes[i] === x);
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0xd0, 0xcf, 0x11, 0xe0))
    return "This is an Excel workbook. Open it in Excel, choose Save as, pick “CSV UTF-8”, and choose that file here.";
  if (starts(0x25, 0x50, 0x44, 0x46)) return "This is a PDF. Export the table as a CSV file and choose that instead.";
  if (starts(0x1f, 0x8b)) return "This file is compressed. Unpack it first and choose the CSV inside.";
  const utf16 = starts(0xff, 0xfe) || starts(0xfe, 0xff);
  if (!utf16 && bytes.subarray(0, 4000).includes(0)) return "This is not a text file. Export the table as a CSV file and choose that instead.";
  return null;
}

/** Excel may write "sep=;" as the first line. Otherwise the sign that splits the first lines most evenly wins. */
export function findDelimiter(text: string): { delimiter: string; body: string; skippedLines: number } {
  const clean = text.replace(/^\ufeff/, "");
  const hint = /^sep=(.)\r?\n/i.exec(clean);
  if (hint) return { delimiter: hint[1]!, body: clean.slice(hint[0].length), skippedLines: 1 };
  const lines = clean
    .slice(0, 20_000)
    .split(/\r?\n|\r/)
    .filter((l) => l.trim())
    .slice(0, 10)
    .map((l) => l.replace(/"[^"]*"/g, ""));
  let best = { delimiter: ",", score: 0 };
  for (const delimiter of [";", "\t", ",", "|"]) {
    const counts = lines.map((l) => l.split(delimiter).length - 1);
    const header = counts[0] ?? 0;
    const same = counts.filter((n) => n === header).length / (counts.length || 1);
    const score = header ? same * 10 + Math.min(header, 9) / 10 : 0;
    if (score > best.score) best = { delimiter, score };
  }
  return { delimiter: best.delimiter, body: clean, skippedLines: 0 };
}
