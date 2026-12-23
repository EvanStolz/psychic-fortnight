import type { Tier } from '@/lib/engine/types';
import { TIER_STEPS, tierFill } from '@/lib/ui/format';

/** Four short segments, filled up to the tier. */
export function TierBar({ tier }: { tier: Tier | null }) {
  const filled = tier ? TIER_STEPS[tier] : 0;
  return (
    <span className="bar" aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={i <= filled ? `step ${tierFill(tier)}` : 'step'} />
      ))}
    </span>
  );
}
