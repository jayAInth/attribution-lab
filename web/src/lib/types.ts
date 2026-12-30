export const DAY_MS = 86_400_000;
export const UNATTRIBUTED = "(no touch found)";

export interface Touch {
  at: number;
  channel: string;
  campaign: string;
  source: string;
  medium: string;
}

export interface Deal {
  id: string;
  contact: string;
  closedAt: number;
  wonCents: number;
  refundCents: number;
  opportunityAt: number | null;
}

export interface Dataset {
  touches: Map<string, Touch[]>;
  deals: Deal[];
  leadAt: Map<string, number>;
  currency: string;
  notices: Record<string, number>;
}

export interface DealCredit {
  deal: Deal;
  touches: Touch[];
  cents: number[];
}

export interface Result {
  channels: Map<string, number>;
  /** null for Markov, which only gives an answer for the whole data set. */
  deals: DealCredit[] | null;
}

export const netCents = (d: Deal): number => d.wonCents - d.refundCents;

/** Order by Unicode code point, the way Python compares strings. */
export function compareText(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}

export const compareTouches = (a: Touch, b: Touch): number =>
  a.at - b.at ||
  compareText(a.channel, b.channel) ||
  compareText(a.campaign, b.campaign) ||
  compareText(a.source, b.source) ||
  compareText(a.medium, b.medium);
