/** Reads the dates and amounts that real exports contain, not only the strict format. */
import { RowError } from "./problems";

export type NumberStyle = "dot" | "comma";
export type DateOrder = "dmy" | "mdy";
/** `sure: false` means that the values fit both readings and a person should look. */
export type Guess<T> = { value: T; sure: boolean };

const SYMBOLS: Record<string, string> = { "€": "EUR", $: "USD", "£": "GBP" };
const bare = (s: string) => s.replace(/[\s\u00a0\u202f'’]/g, "").replace(/^\((.*)\)$/, "-$1");

/** Splits "1.234,50 €" into its number and its currency. */
export function splitMoney(text: string): { number: string; currency: string } {
  const t = bare(text);
  const m = /^([-+]?)([A-Za-z]{3}|[€$£])?([-+]?)([\d.,]+)([€$£]|[A-Za-z]{3})?([-]?)$/.exec(t);
  if (!m) return { number: t, currency: "" };
  const unit = m[2] ?? m[5] ?? "";
  return { number: `${[m[1], m[3], m[6]].includes("-") ? "-" : ""}${m[4]}`, currency: SYMBOLS[unit] ?? unit.toUpperCase() };
}

export function guessNumbers(values: string[], hint: NumberStyle): Guess<NumberStyle> {
  let dot = 0;
  let comma = 0;
  let open = 0;
  for (const v of values) {
    const { number } = splitMoney(v);
    const [d, c] = [number.lastIndexOf("."), number.lastIndexOf(",")];
    if (d < 0 && c < 0) continue;
    const vote = (point: string) => (point === "." ? dot++ : comma++);
    if (d >= 0 && c >= 0) vote(d > c ? "." : ",");
    else {
      const sign = d >= 0 ? "." : ",";
      const parts = number.replace("-", "").split(sign);
      // 1.234.567 groups thousands. 12.5 is a decimal. 1.234 can be either.
      if (parts.length > 2) vote(sign === "." ? "," : ".");
      else if (parts[1]!.length !== 3 || parts[0]!.length > 3 || parts[0] === "0") vote(sign);
      else open++;
    }
  }
  if (dot || comma) return { value: comma > dot ? "comma" : "dot", sure: !(dot && comma) };
  return { value: hint, sure: open === 0 };
}

/** Whole cents. More than two decimals are rounded, half away from zero. */
export function readAmount(text: string, style: NumberStyle): number {
  const { number } = splitMoney(text);
  const [group, point] = style === "dot" ? [",", "."] : [".", ","];
  const [whole = "", decimals = "", more] = number.replace(/^-/, "").split(point);
  const wrong = () =>
    new RowError("bad_amount", `cannot read the amount "${text}" with the number format ${style === "dot" ? "1,234.50" : "1.234,50"}`);
  if (more !== undefined || !/^\d*$/.test(decimals)) throw wrong();
  const parts = whole.split(group);
  if (!parts.every((p, i) => /^\d+$/.test(p) && (i === 0 || p.length === 3))) throw wrong();
  const digits = parts.join("");
  if (digits.length > 12) throw wrong();
  const rest = decimals.padEnd(3, "0");
  const cents = Number(digits) * 100 + Number(rest.slice(0, 2)) + (rest[2]! >= "5" ? 1 : 0);
  return number.startsWith("-") ? -cents : cents;
}

const MONTHS: Record<string, number> = {};
["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].forEach((m, i) => (MONTHS[m] = i + 1));
Object.assign(MONTHS, { mär: 3, mrz: 3, mae: 3, mai: 5, okt: 10, dez: 12 });

const CLOCK = String.raw`(?:[T,\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*([ap]\.?m\.?)?\s*(?:Uhr)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?)?`;
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${CLOCK}$`, "i");
const YEAR_LAST = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})${CLOCK}$`, "i");
const DAY_NAME = new RegExp(String.raw`^(?:\p{L}+,\s*)?(\d{1,2})\.?[\s-]+(\p{L}{3,9})\.?,?[\s-]+(\d{4})${CLOCK}$`, "iu");
const NAME_DAY = new RegExp(String.raw`^(?:\p{L}+,\s*)?(\p{L}{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})${CLOCK}$`, "iu");

export function guessDates(values: string[], hint: DateOrder): Guess<DateOrder> {
  let day = 0;
  let month = 0;
  let open = 0;
  for (const v of values) {
    const m = YEAR_LAST.exec(v);
    if (!m) continue;
    if (Number(m[1]) > 12) day++;
    else if (Number(m[2]) > 12) month++;
    // Dots are only used for day first.
    else if (v.includes(".")) day++;
    else if (m[1] !== m[2]) open++;
  }
  if (day || month) return { value: month > day ? "mdy" : "dmy", sure: !(day && month) };
  return { value: hint, sure: open === 0 };
}

/** Offset of a time zone at a moment, kept per hour because asking the browser is slow. */
const offsets = new Map<string, number>();
const clocks = new Map<string, Intl.DateTimeFormat>();
function offsetAt(zone: string, utc: number): number {
  const key = `${zone}${Math.floor(utc / 3_600_000)}`;
  const known = offsets.get(key);
  if (known !== undefined) return known;
  let clock = clocks.get(zone);
  if (!clock)
    clocks.set(zone, (clock = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    })));
  const p = Object.fromEntries(clock.formatToParts(utc).map((x) => [x.type, Number(x.value)]));
  const minute = Math.floor(utc / 60_000) * 60_000;
  const offset = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - minute;
  offsets.set(key, offset);
  return offset;
}
function fromZone(local: number, zone: string): number {
  if (zone === "UTC") return local;
  const first = local - offsetAt(zone, local);
  return local - offsetAt(zone, first);
}

export type Moment = { at: number; dateOnly: boolean };

/** `endOfDay` decides what a date without a clock time means: the start or the end of that day. */
export function readMoment(text: string, order: DateOrder, zone: string, endOfDay = false): Moment {
  const wrong = () => new RowError("bad_timestamp", `cannot read the date "${text}"`);
  const plain = Number(text);
  if (/^\d{10}(\.\d+)?$/.test(text)) return { at: Math.round(plain * 1000), dateOnly: false };
  if (/^\d{13}$/.test(text)) return { at: plain, dateOnly: false };
  // Excel stores a date as days since 1900.
  if (/^\d{5}([.,]\d+)?$/.test(text)) {
    const days = Number(text.replace(",", "."));
    const local = Math.round((days - 25_569) * 86_400) * 1000;
    const dateOnly = Number.isInteger(days);
    return { at: fromZone(local + (dateOnly && endOfDay ? 86_399_000 : 0), zone), dateOnly };
  }
  let y: number, mo: number, d: number;
  let m = YEAR_FIRST.exec(text);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = YEAR_LAST.exec(text))) {
    y = Number(m[3]) + (m[3]!.length === 2 ? 2000 : 0);
    [d, mo] = order === "dmy" ? [Number(m[1]), Number(m[2])] : [Number(m[2]), Number(m[1])];
  } else if ((m = DAY_NAME.exec(text))) [d, mo, y] = [Number(m[1]), MONTHS[m[2]!.toLowerCase().slice(0, 3)] ?? 0, Number(m[3])];
  else if ((m = NAME_DAY.exec(text))) [mo, d, y] = [MONTHS[m[1]!.toLowerCase().slice(0, 3)] ?? 0, Number(m[2]), Number(m[3])];
  else throw wrong();
  let hour = Number(m[4] ?? 0);
  const minute = Number(m[5] ?? 0);
  const second = Number(m[6] ?? 0);
  const half = m[7]?.toLowerCase()[0];
  if (half) {
    if (hour < 1 || hour > 12) throw wrong();
    hour = (hour % 12) + (half === "p" ? 12 : 0);
  }
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || hour > 23 || minute > 59 || second > 59 || y < 1990 || y > 2100)
    throw wrong();
  const dateOnly = m[4] === undefined;
  const local = Date.UTC(y, mo - 1, d, hour, minute, second) + (dateOnly && endOfDay ? 86_399_000 : 0);
  const mark = m[8]?.toUpperCase();
  if (!mark) return { at: fromZone(local, zone), dateOnly };
  if (!/^[+-]/.test(mark)) return { at: local, dateOnly };
  const digits = mark.replace(":", "");
  return { at: local - (digits[0] === "-" ? -1 : 1) * (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3))) * 60_000, dateOnly };
}

export const looksLikeDate = (v: string): boolean => {
  for (const order of ["dmy", "mdy"] as const)
    try {
      readMoment(v, order, "UTC");
      return true;
    } catch {
      /* try the other order */
    }
  return false;
};
export const looksLikeNumber = (v: string): boolean => /^-?\d[\d.,]*$/.test(splitMoney(v).number);
