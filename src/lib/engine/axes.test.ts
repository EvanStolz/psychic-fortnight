import { describe, expect, it } from 'vitest';
import type { AxisInput } from './axes';
import { buildAxes } from './axes';
import { Tally } from './findings';

function input(points: number[], over: Partial<AxisInput> = {}): AxisInput {
  const tally = new Tally();
  points.forEach((p, i) => tally.add(`r${i}`, undefined, { points: p, label: `Rule ${i}` }));
  return { tally, gaps: [], ...over };
}

describe('axes', () => {
  it('gives warning signs a tier and reach only a share', () => {
    const a = buildAxes({ reach: input([100, 30]), code: input([10]), reputation: input([]) });
    expect(a.reach).toMatchObject({ points: 130, tier: null, status: 'scored' });
    expect(a.reach.share).toBeGreaterThan(90);
    expect(a.code).toMatchObject({ points: 10, tier: 'medium' });
    expect(a.reputation).toMatchObject({ tier: 'low', share: 0 });
    expect(a.change).toMatchObject({ status: 'first-review', tier: null, share: null });
  });

  it('never rates a check that did not run', () => {
    const a = buildAxes({ reach: input([]), code: input([], { gaps: ['1 script could not be read: a.js'] }), reputation: input([], { gaps: ['x'], none: true }) });
    expect(a.reputation).toMatchObject({ status: 'not-analysed', tier: null, share: null });
    expect(a.code).toMatchObject({ status: 'partial', tier: 'low' });
  });
});
