// Compares points with several hundred popular extensions. `scripts/peers.mjs` writes the data; it holds no names.

import type { ScoredAxis } from './axes';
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

export function reachWord(share: number): ReachWord {
  return share < REACH_SHARES[0] ? 'Narrow' : share < REACH_SHARES[1] ? 'Typical' : 'Wide';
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
