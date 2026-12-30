/** Tenths of a percent, halves rounded up, like `percent` in src/attribution_lab/tools.py. */
export const tenths = (part: number, whole: number): number =>
  whole ? Math.floor((2000 * part + whole) / (2 * whole)) : 0;
export const percent = (part: number, whole: number): string => `${(tenths(part, whole) / 10).toFixed(1)}%`;

/** `SALES` is used when the file has no amounts: every sale then counts as 100 hundredths. */
export const SALES = "SALES";
export function credit(cents: number, currency: string): string {
  if (currency !== SALES) return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(cents / 100);
  const n = (cents / 100).toLocaleString("en-GB", { maximumFractionDigits: 1 });
  return `${n} ${n === "1" ? "sale" : "sales"}`;
}
export const count = (n: number): string => n.toLocaleString("en-GB");
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const day = (ms: number): string => DAY.format(ms);
export const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
