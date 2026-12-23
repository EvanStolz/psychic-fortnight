import { describe, expect, it } from 'vitest';
import { KINDS, kindOf, MIN_KIND } from './kinds';
import { amongKind, KIND_COUNTS, PEERS, reachBounds, reachWord, shareBelow, shareEqual, spread } from './peers';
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

  it('counts the share with the same points', () => {
    expect(shareEqual('reputation', 0)).toBeGreaterThan(0);
    expect(shareEqual('code', 10_000)).toBe(0);
  });

  it('puts every extension in one bar of the chart', () => {
    for (const axis of ['reach', 'code', 'reputation'] as const) expect(spread(axis, 0).bars.reduce((a, b) => a + b, 0)).toBe(PEERS.count);
    expect([0, 9, 10, 139, 10_000].map((p) => spread('reach', p).mine)).toEqual([0, 0, 1, 13, 14]);
  });

  it('names reach by share, with matching point bounds', () => {
    expect([0, 19, 20, 79, 80, 99].map(reachWord)).toEqual(['Narrow', 'Narrow', 'Typical', 'Typical', 'Wide', 'Wide']);
    const [typical, wide] = reachBounds();
    expect([typical - 1, typical, wide - 1, wide].map((p) => reachWord(shareBelow('reach', p)))).toEqual(['Narrow', 'Typical', 'Typical', 'Wide']);
  });

  it('compares within a kind, and says nothing when there are too few', () => {
    expect(KIND_COUNTS.length).toBeGreaterThan(5);
    expect(Math.min(...KIND_COUNTS.map((k) => k.count))).toBeGreaterThanOrEqual(MIN_KIND);
    const kind = kindOf('Password Manager', '')!;
    const { count } = amongKind(kind, 0)!;
    expect(amongKind(kind, 10_000)).toEqual({ below: count, same: 0, count });
    expect(amongKind({ ...kind, id: 'none' }, 0)).toBeNull();
    expect(Object.keys(data.kinds).every((id) => KINDS.some((k) => k.id === id))).toBe(true);
  });

  it('were scored with the current rules, so the Proof page is not out of date', () => {
    expect(proof).toMatchObject({ rulesVersion: RULES_VERSION, count: PEERS.count, date: PEERS.date });
  });
});
