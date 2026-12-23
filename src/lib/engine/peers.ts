// Compares points with 1,000 popular extensions. `scripts/peers.mjs` writes the data; it holds no names.

import type { ScoredAxis } from './axes';
import type { Kind } from './kinds';
import { KINDS } from './kinds';
import data from './peers.json';

/** How many popular extensions there are to compare with, and when they were scored. */
export const PEERS: { count: number; date: string } = { count: data.count, date: data.date };

/** Below the first share is Narrow, from the second up is Wide. */
export const REACH_SHARES: [number, number] = [20, 80];
export type ReachWord = 'Narrow' | 'Typical' | 'Wide';

/** The percent of popular extensions with fewer points. Never 100, since no extension is above itself. */
export function shareBelow(axis: ScoredAxis, points: number): number {
  let below = 0;
  for (const [p, n] of data[axis]) if (p !== undefined && n !== undefined && p < points) below += n;
  return Math.min(99, Math.round((100 * below) / data.count));
}

/** The percent of popular extensions with exactly these points. */
export function shareEqual(axis: ScoredAxis, points: number): number {
  const same = data[axis].find(([p]) => p === points)?.[1] ?? 0;
  return Math.round((100 * same) / data.count);
}

export function reachWord(share: number): ReachWord {
  return share < REACH_SHARES[0] ? 'Narrow' : share < REACH_SHARES[1] ? 'Typical' : 'Wide';
}

/** Reach points of the popular extensions of each kind, for kinds with enough of them. */
const BY_KIND: Record<string, number[][] | undefined> = data.kinds;

/** The kinds there are enough of to compare with, largest first. */
export const KIND_COUNTS: { label: string; count: number }[] = KINDS.flatMap(({ id, label }) => (BY_KIND[id] ? [{ label, count: total(BY_KIND[id]) }] : [])).sort((a, b) => b.count - a.count);

/** How many popular extensions of this kind have fewer reach points, and how many the same. Null when there are too few. */
export function amongKind(kind: Kind, points: number): { below: number; same: number; count: number } | null {
  const rows = BY_KIND[kind.id];
  if (!rows) return null;
  return { below: total(rows.filter(([p = 0]) => p < points)), same: total(rows.filter(([p]) => p === points)), count: total(rows) };
}

function total(rows: number[][]): number {
  return rows.reduce((sum, [, n = 0]) => sum + n, 0);
}

/** Points in each bar of the comparison chart, and how many bars. The last bar holds everything above. */
const BARS: Record<ScoredAxis, { step: number; count: number }> = { reach: { step: 10, count: 15 }, code: { step: 5, count: 16 }, reputation: { step: 5, count: 16 } };

/** Popular extensions by points, for a bar chart, and the bar these points fall in. */
export function spread(axis: ScoredAxis, points: number): { bars: number[]; step: number; mine: number } {
  const { step, count } = BARS[axis];
  const bar = (p: number): number => Math.min(count - 1, Math.floor(p / step));
  const bars = Array<number>(count).fill(0);
  for (const [p = 0, n = 0] of data[axis]) bars[bar(p)] = (bars[bar(p)] ?? 0) + n;
  return { bars, step, mine: bar(points) };
}

/** The lowest points that count as Typical and as Wide, for the Method page. */
export function reachBounds(): [number, number] {
  const from = (share: number): number => {
    let p = 0;
    while (shareBelow('reach', p) < share) p++;
    return p;
  };
  return [from(REACH_SHARES[0]), from(REACH_SHARES[1])];
}
