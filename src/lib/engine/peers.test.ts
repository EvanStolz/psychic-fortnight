import { describe, expect, it } from 'vitest';
import { PEERS, reachBounds, reachWord, shareBelow } from './peers';
import data from './peers.json';
import proof from './proof.json';
import { RULES_VERSION } from './types';

describe('popular extensions', () => {
  it('holds one score per extension on every axis', () => {
    for (const axis of ['reach', 'code', 'reputation'] as const) {
      expect(data[axis].reduce((sum, [, n]) => sum + (n ?? 0), 0)).toBe(PEERS.count);
    }
  });

  it('counts the share with fewer points and stops at 99', () => {
    expect(shareBelow('code', 0)).toBe(0);
    expect(shareBelow('reach', 10_000)).toBe(99);
    expect(shareBelow('reach', 60)).toBeGreaterThan(shareBelow('reach', 30));
  });

  it('names reach by share, with matching point bounds', () => {
    expect([0, 19, 20, 79, 80, 99].map(reachWord)).toEqual(['Narrow', 'Narrow', 'Typical', 'Typical', 'Wide', 'Wide']);
    const [typical, wide] = reachBounds();
    expect([typical - 1, typical, wide - 1, wide].map((p) => reachWord(shareBelow('reach', p)))).toEqual(['Narrow', 'Typical', 'Typical', 'Wide']);
  });

  it('were scored with the current rules, so the Proof page is not out of date', () => {
    expect(proof).toMatchObject({ rulesVersion: RULES_VERSION, count: PEERS.count, date: PEERS.date });
  });
});
