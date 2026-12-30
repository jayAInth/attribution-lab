/** Tenths of a percent, halves rounded up, like `percent` in src/attribution_lab/tools.py. */
export const tenths = (part: number, whole: number): number =>
  whole ? Math.floor((2000 * part + whole) / (2 * whole)) : 0;

export const percent = (part: number, whole: number): string => `${(tenths(part, whole) / 10).toFixed(1)}%`;

export const money = (cents: number, currency: string): string =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(cents / 100);

const DAY = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
export const day = (ms: number): string => DAY.format(ms);

/** paid_search -> paid search */
export const plain = (name: string): string => name.replaceAll("_", " ");
