/**
 * The same models as src/attribution_lab/models.py. Both are tested on the files in
 * fixtures/golden, so a change on one side only makes a test fail.
 */
import info from "../data/model_info.json";
import {
  compareText,
  DAY_MS,
  netCents,
  UNATTRIBUTED,
  type Dataset,
  type Deal,
  type DealCredit,
  type Result,
  type Touch,
} from "./types";

export const MODEL_INFO = info;
export const MODELS = info.map((m) => m.id);

const SCALE_BITS = 40;
const LN2 = 0.6931471805599453;

/** Largest-remainder split. Always sums to `cents`. */
export function allocate(cents: number, weights: (number | bigint)[]): number[] {
  const w = weights.map(BigInt);
  const total = w.reduce((a, b) => a + b, 0n);
  if (total <= 0n || w.some((x) => x < 0n)) throw new Error("weights must be non-negative and not all zero");
  if (cents < 0) throw new Error("cents must not be negative");
  const c = BigInt(cents);
  const shares = w.map((x) => Number((c * x) / total));
  const rest = w.map((x) => (c * x) % total);
  const spare = cents - shares.reduce((a, b) => a + b, 0);
  const order = weights.map((_, i) => i).sort((a, b) => (rest[a]! === rest[b]! ? a - b : rest[a]! > rest[b]! ? -1 : 1));
  for (const i of order.slice(0, spare)) shares[i]!++;
  return shares;
}

export interface Journey {
  deal: Deal;
  touches: Touch[];
  lead: number | null;
  opportunity: number | null;
}

function stageIndex(touches: Touch[], at: number | null | undefined, closedAt: number): number | null {
  if (at == null || at > closedAt) return null;
  const i = touches.findLastIndex((t) => t.at <= at);
  return i < 0 ? null : i;
}

/** Index of the first touch at or after `at`. Touches are in time order. */
function firstAt(touches: Touch[], at: number): number {
  let [low, high] = [0, touches.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (touches[middle]!.at < at) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function buildJourney(ds: Dataset, deal: Deal, lookbackDays: number): Journey {
  const start = deal.closedAt - lookbackDays * DAY_MS;
  const all = ds.touches.get(deal.contact) ?? [];
  const touches = all.slice(firstAt(all, start), firstAt(all, deal.closedAt + 1));
  return {
    deal,
    touches,
    lead: stageIndex(touches, ds.leadAt.get(deal.contact), deal.closedAt),
    opportunity: stageIndex(touches, deal.opportunityAt, deal.closedAt),
  };
}

function anchored(n: number, anchors: [number | null, number][], rest: number): number[] {
  const points = Array<number>(n).fill(0);
  const keys = new Set<number>();
  for (const [i, value] of anchors) {
    if (i === null) continue;
    points[i]! += value;
    keys.add(i);
  }
  const others = n - keys.size;
  return others === 0 ? points : points.map((p, i) => (keys.has(i) ? p * others : rest));
}

/** 2 ** -x with + - * / only, so Python and every browser get the same bits. */
function halfPower(x: number): number {
  const whole = Math.floor(x);
  if (whole > SCALE_BITS) return 0;
  const y = -(x - whole) * LN2;
  let series = 1;
  for (let k = 20; k > 0; k--) series = 1 + (series * y) / k;
  return Math.floor(series * 2 ** (SCALE_BITS - whole) + 0.5);
}

const gcd = (a: bigint, b: bigint): bigint => (b ? gcd(b, a % b) : a);

const WEIGHTS: Record<string, (j: Journey, halfLifeDays: number) => (number | bigint)[]> = {
  first_touch: ({ touches }) => touches.map((_, i) => (i === 0 ? 1 : 0)),
  last_touch: ({ touches }) => touches.map((_, i) => (i === touches.length - 1 ? 1 : 0)),
  linear: ({ touches }) => touches.map(() => 1),
  time_decay: ({ touches }, half) => touches.map((t) => halfPower((touches.at(-1)!.at - t.at) / (half * DAY_MS))),
  position_based: ({ touches: { length: n } }) => anchored(n, [[0, 400], [n - 1, 400]], 200),
  w_shaped: (j) => anchored(j.touches.length, [[0, 300], [j.lead, 300], [j.opportunity, 300]], 100),
  full_path: (j) =>
    anchored(j.touches.length, [[0, 225], [j.lead, 225], [j.opportunity, 225], [j.touches.length - 1, 225]], 100),
  shapley: ({ touches }) => {
    const counts = new Map<string, number>();
    for (const t of touches) counts.set(t.channel, (counts.get(t.channel) ?? 0) + 1);
    // Big integers: with many channels the common multiple passes the largest exact number.
    const common = [...counts.values()].map(BigInt).reduce((a, b) => (a * b) / gcd(a, b), 1n);
    return touches.map((t) => common / BigInt(counts.get(t.channel)!));
  },
};

export function attribute(ds: Dataset, model: string, lookbackDays = 90, halfLifeDays = 7): Result {
  if (!MODELS.includes(model)) throw new Error(`Unknown model ${model}`);
  const journeys = ds.deals.map((d) => buildJourney(ds, d, lookbackDays));
  const channels = new Map<string, number>();
  const add = (name: string, cents: number) => channels.set(name, (channels.get(name) ?? 0) + cents);
  let deals: DealCredit[] | null = null;

  if (model === "markov") {
    const effects = [...removalEffects(paths(ds, journeys, lookbackDays))];
    const reachable = journeys.reduce((sum, j) => sum + (j.touches.length ? netCents(j.deal) : 0), 0);
    if (effects.length) {
      const weights = effects.map(([, e]) => Math.floor(e * 2 ** SCALE_BITS + 0.5));
      allocate(reachable, weights).forEach((cents, i) => add(effects[i]![0], cents));
    }
  } else {
    deals = journeys.map((j) => {
      const cents = j.touches.length ? allocate(netCents(j.deal), WEIGHTS[model]!(j, halfLifeDays)) : [];
      j.touches.forEach((t, i) => add(t.channel, cents[i]!));
      return { deal: j.deal, touches: j.touches, cents };
    });
  }
  const ordered = new Map([...channels].sort(([a], [b]) => compareText(a, b)));
  const missing = journeys.reduce((sum, j) => sum + (j.touches.length ? 0 : netCents(j.deal)), 0);
  if (missing) ordered.set(UNATTRIBUTED, missing);
  return { channels: ordered, deals };
}

type Path = [channels: string[], converted: boolean];

function paths(ds: Dataset, journeys: Journey[], lookbackDays: number): Path[] {
  const found: Path[] = journeys
    .filter((j) => j.touches.length)
    .map((j) => [j.touches.map((t) => t.channel), netCents(j.deal) > 0]);
  const buyers = new Set(ds.deals.map((d) => d.contact));
  for (const [contact, touches] of ds.touches) {
    if (buyers.has(contact) || !touches.length) continue;
    const start = touches.at(-1)!.at - lookbackDays * DAY_MS;
    found.push([touches.filter((t) => t.at >= start).map((t) => t.channel), false]);
  }
  return found;
}

/** Share of sales a first-order Markov chain loses when a channel is removed. */
export function removalEffects(all: Path[]): Map<string, number> {
  if (!all.some(([, converted]) => converted)) return new Map();
  const names = [...new Set(all.flatMap(([c]) => c))].sort(compareText);
  const n = names.length;
  const index = new Map(names.map((name, i) => [name, i]));
  const zeros = () => Array<number>(n).fill(0);
  const start = zeros();
  const wins = zeros();
  const out = zeros();
  const moves = names.map(zeros);
  for (const [channels, converted] of all) {
    const ids = channels.map((c) => index.get(c)!);
    start[ids[0]!]!++;
    for (let i = 1; i < ids.length; i++) {
      moves[ids[i - 1]!]![ids[i]!]!++;
      out[ids[i - 1]!]!++;
    }
    out[ids.at(-1)!]!++;
    if (converted) wins[ids.at(-1)!]!++;
  }
  const conversion = (removed: number | null): number => {
    const keep = names.map((_, i) => i).filter((i) => i !== removed);
    const matrix = keep.map((a) => keep.map((b) => (a === b ? 1 : 0) - moves[a]![b]! / out[a]!));
    const reach = solve(matrix, keep.map((a) => wins[a]! / out[a]!));
    let total = 0;
    keep.forEach((a, k) => (total += (start[a]! / all.length) * reach[k]!));
    return total;
  };
  const base = conversion(null);
  return new Map(names.map((name, i) => [name, Math.max(0, 1 - conversion(i) / base)]));
}

function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    for (let row = col + 1; row < n; row++) {
      const factor = a[row]![col]! / a[col]![col]!;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) a[row]![k]! -= factor * a[col]![k]!;
      b[row]! -= factor * b[col]!;
    }
  }
  const x = Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let value = b[row]!;
    for (let k = row + 1; k < n; k++) value -= a[row]![k]! * x[k]!;
    x[row] = value / a[row]![row]!;
  }
  return x;
}

/** Percentage points of credit that sit on the wrong channel. Same measure as evals/model_error.py. */
export function shareError(channels: Map<string, number>, truth: Record<string, number>): number | null {
  const credited = [...channels].reduce((sum, [name, c]) => sum + (name === UNATTRIBUTED ? 0 : c), 0);
  const caused = Object.values(truth).reduce((a, b) => a + b, 0);
  if (!credited || !caused) return null;
  const names = new Set([...channels.keys(), ...Object.keys(truth)]);
  names.delete(UNATTRIBUTED);
  let off = 0;
  for (const name of names) off += Math.abs((channels.get(name) ?? 0) / credited - (truth[name] ?? 0) / caused);
  return 50 * off;
}
