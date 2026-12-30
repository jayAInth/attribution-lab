/** Draws the same chart as the page, for a slide or a report. */
import { credit, percent, plural } from "./format";
import { METHODS, methodName } from "./methods";
import { headline, spread, type Summary } from "./summary";

const W = 1600;
const BAR = "#7c83e6";
const LINE = "#18181b";
const INK = "#18181b";
const SOFT = "#5c5c66";

export async function chartImage(s: Summary, method: string, only = ""): Promise<Blob> {
  const i = s.methods.indexOf(method);
  const all = [...s.channels].sort((a, b) => b.credit[i]! - a.credit[i]!);
  const rows = all.slice(0, 12);
  const rowHeight = 58;
  const top = 300;
  const height = top + rows.length * rowHeight + 150;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const c = canvas.getContext("2d")!;
  const family = getComputedStyle(document.body).fontFamily;
  await document.fonts.load(`600 40px ${family}`).catch(() => {});
  const text = (t: string, x: number, y: number, size: number, o: { weight?: number; color?: string; right?: boolean; max?: number } = {}) => {
    c.font = `${o.weight ?? 400} ${size}px ${family}`;
    c.fillStyle = o.color ?? INK;
    c.textAlign = o.right ? "right" : "left";
    let shown = t;
    while (o.max && c.measureText(shown).width > o.max && shown.length > 2) shown = `${shown.slice(0, -2)}…`;
    c.fillText(shown, x, y);
  };
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, W, height);
  const h = headline(s, method);
  text(h.lead, 60, 90, 44, { weight: 600, max: W - 120 });
  text(h.range, 60, 140, 32, { color: SOFT, max: W - 120 });
  text(`Method “${methodName(method)}”: ${METHODS[method]!.about}`, 60, 190, 24, { color: SOFT, max: W - 120 });
  const [left, right] = [360, 1180];
  const most = scaleTop(s);
  const x = (tenth: number) => left + ((right - left) * tenth) / (most * 10);
  c.fillStyle = BAR;
  c.fillRect(left, 224, 28, 16);
  text("This method", left + 40, 240, 22, { color: SOFT });
  c.fillStyle = LINE;
  c.fillRect(left + 220, 230, 36, 5);
  text("Lowest to highest of all methods", left + 268, 240, 22, { color: SOFT });
  for (let t = 0; t <= most; t += most > 50 ? 20 : 10) {
    c.fillStyle = "#e9e9ec";
    c.fillRect(x(t * 10), top - 24, 1, rows.length * rowHeight + 14);
    text(`${t}%`, x(t * 10) + 5, top - 12, 20, { color: SOFT });
  }
  rows.forEach((r, n) => {
    const y = top + n * rowHeight;
    const now = (1000 * r.credit[i]!) / s.total;
    const { low, high } = spread(s, r);
    text(r.name, left - 20, y + 33, 26, { right: true, max: left - 80, weight: 500 });
    c.fillStyle = BAR;
    c.fillRect(left, y + 8, Math.max(1, x(now) - left), 34);
    if (high > low) {
      c.fillStyle = LINE;
      c.fillRect(x(low), y + 23, x(high) - x(low), 4);
      c.fillRect(x(low), y + 16, 4, 18);
      c.fillRect(x(high) - 4, y + 16, 4, 18);
    }
    text(percent(r.credit[i]!, s.total), 1300, y + 33, 26, { right: true, weight: 600 });
    text(credit(r.credit[i]!, s.currency), W - 60, y + 33, 24, { right: true, color: SOFT });
  });
  const end = top + rows.length * rowHeight + 50;
  const extra = [all.length > rows.length ? `${all.length - rows.length} smaller channels not shown.` : "", s.noTouch ? `${percent(s.noTouch, s.total)} has no known channel.` : ""].filter(Boolean).join(" ");
  text(`${only ? `Only ${only}. ` : ""}${plural(s.sales, "sale")}${s.lookbackDays === null ? "" : `, contacts up to ${s.lookbackDays} days before`}. ${extra}`, 60, end, 22, { color: SOFT, max: W - 120 });
  text("Credit is not proof of cause: it shows who was there before a sale, not what would have happened without them.", 60, end + 40, 22, { color: SOFT });
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/png"));
}

/** The end of the scale in percent: the next full ten above the highest share. */
export function scaleTop(s: Summary): number {
  const high = Math.max(...s.channels.map((c) => spread(s, c).high));
  return Math.min(100, Math.max(10, Math.ceil((high + 1) / 100) * 10));
}
