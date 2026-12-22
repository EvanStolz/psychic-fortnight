// Each test states what the engine shows for a known attack today, misses included.

import { describe, expect, it } from 'vitest';
import type { Attack } from './attacks';
import { ATTACKS, checkPackage, checkUpdate, OTHER_UPDATES } from './attacks';

describe('known attacks', () => {
  it('QuickLens, 2026: caught, for removing the headers that would block its payload', async () => {
    const r = await checkPackage(ATTACKS.quickLens.first);
    expect(r.hardFails.map((f) => f.rule)).toEqual(['strips-headers']);
  });

  it('ShadyPanda, 2024: flagged Medium, for running code it fetched', async () => {
    const r = await checkPackage(ATTACKS.shadyPanda.first);
    expect(r.hardFails).toEqual([]);
    expect(r.axes.code).toMatchObject({ tier: 'medium', points: 15 });
  });

  it('Cyberhaven, 2024: missed on a first check, which sees only its wide reach', async () => {
    const r = await checkPackage(ATTACKS.cyberhaven.first);
    expect(r.hardFails).toEqual([]);
    expect(r.axes.code.tier).toBe('low');
    expect(r.axes.reach.share).toBeGreaterThan(50);
  });
});

async function update(u: Attack['update']) {
  const { points, tier, findings } = await checkUpdate(u);
  return { points, tier, labels: findings.map((f) => f.label) };
}

describe('known attacks, compared with the version before', () => {
  it('QuickLens: High once sold, Critical with the payload', async () => {
    expect(await update(OTHER_UPDATES.quickLensSold)).toEqual({ points: 25, tier: 'high', labels: ['Contact email moved'] });
    expect(await update(ATTACKS.quickLens.update)).toMatchObject({ points: 110, tier: 'critical' });
  });

  it('The Great Suspender: Critical once the new owner ships code', async () => {
    expect(await update(OTHER_UPDATES.greatSuspender)).toEqual({ points: 55, tier: 'critical', labels: ['Publisher renamed', 'New code after publisher change', 'New domains'] });
  });

  it('ShadyPanda: Medium, for the code it starts to build and the new domain', async () => {
    expect(await update(ATTACKS.shadyPanda.update)).toEqual({ points: 20, tier: 'medium', labels: ['Code built from data', 'New domains'] });
  });

  it('Cyberhaven: still Low, but it names the new domain', async () => {
    expect(await update(ATTACKS.cyberhaven.update)).toEqual({ points: 5, tier: 'low', labels: ['New domains'] });
  });
});
