// Turns points into axes. Reach is rated only against other extensions; warning signs also get a tier.

import type { Tally } from './findings';
import { shareBelow } from './peers';
import { tierFor } from './rules';
import type { Axis, AxisName } from './types';

export interface AxisInput {
  tally: Tally;
  /** Checks on this axis that could not run, in words for the reader. */
  gaps: string[];
  /** True when no check on this axis ran at all. */
  none?: boolean;
}

export type ScoredAxis = Exclude<AxisName, 'change'>;

function buildAxis(name: ScoredAxis, input: AxisInput): Axis {
  const points = input.tally.total();
  const status: Axis['status'] = input.none ? 'not-analysed' : input.gaps.length > 0 ? 'partial' : 'scored';
  const ran = status !== 'not-analysed';
  return {
    name,
    status,
    points,
    tier: ran && name !== 'reach' ? tierFor(points) : null,
    share: ran ? shareBelow(name, points) : null,
    findings: input.tally.findings(),
    gaps: input.gaps,
  };
}

export function buildAxes(input: Record<ScoredAxis, AxisInput>): Record<AxisName, Axis> {
  return {
    reach: buildAxis('reach', input.reach),
    code: buildAxis('code', input.code),
    reputation: buildAxis('reputation', input.reputation),
    change: { name: 'change', status: 'first-review', points: 0, tier: null, share: null, findings: [], gaps: [] },
  };
}
