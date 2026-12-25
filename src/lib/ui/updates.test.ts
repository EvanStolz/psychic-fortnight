import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askStore } from './ask';
import type { Entry } from './list';
import { checkUpdates, currentUpdates, resultFor } from './updates';
import { prepare } from './useSave';

const entry = (n: number): Entry => ({ store: 'chrome', id: String.fromCharCode(97 + n).repeat(32), name: `E${n}`, version: '1.0', icon: null, summary: '', date: '2026-12-01', rulesVersion: 3, publisher: null, baseline: null, history: [] });
const same = { status: 'same', listing: null, findings: [], hardFails: [], gaps: [] };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('checking a library', () => {
  it('waits when the request limit is reached, then finishes every extension', async () => {
    let left = 3;
    const fetch = vi.fn(async () => (left-- > 0 ? Response.json(same) : new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '30' } })));
    vi.stubGlobal('fetch', fetch);
    const list = Array.from({ length: 12 }, (_, n) => entry(n));
    const run = checkUpdates(list);

    await vi.advanceTimersByTimeAsync(1000);
    expect(currentUpdates().progress).toEqual({ done: 3, total: 12, waiting: true });
    const asked = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(28_000);
    expect(fetch.mock.calls.length).toBe(asked);

    left = 100;
    await vi.advanceTimersByTimeAsync(2000);
    await run;
    expect(currentUpdates().progress).toBeNull();
    expect(list.map((e) => resultFor(currentUpdates(), e)?.kind)).toEqual(list.map(() => 'unsaved'));
  });

  it('gives up with a reason when the limit never clears', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
    const run = checkUpdates([entry(0)]);
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    await run;
    expect(resultFor(currentUpdates(), entry(0))).toEqual({ kind: 'failed', reason: 'Too many checks in a short time' });
  });

  it('never puts an extension ID in the address', async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => Response.json(same));
    vi.stubGlobal('fetch', fetch);
    await askStore(entry(0), false);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/update');
  });
});

describe('marking a library as seen', () => {
  it('waits at the request limit and keeps the order', async () => {
    let left = 4;
    const fetch = vi.fn(async (_: string, init: RequestInit) => {
      if (left-- <= 0) return new Response('', { status: 429, headers: { 'Retry-After': '30' } });
      const { id } = JSON.parse(String(init.body)) as { id: string };
      const axis = { points: 0, tier: 'low', share: 1, status: 'scored', findings: [], gaps: [] };
      return Response.json({ status: 'report', report: { store: 'chrome', id, package: { name: id, version: '2.0', icon: null }, snapshot: {}, listing: null, hardFails: [], axes: { reach: axis, code: axis, reputation: axis } } });
    });
    vi.stubGlobal('fetch', fetch);
    const items = Array.from({ length: 12 }, (_, n) => ({ report: null, saved: entry(n) }));
    const run = prepare(items);
    await vi.advanceTimersByTimeAsync(1000);
    left = 100;
    await vi.advanceTimersByTimeAsync(30_000);
    const { ready, problem } = await run;
    expect(problem).toBeNull();
    expect(ready.map((r) => r.entry.id)).toEqual(items.map((i) => i.saved.id));
  });
});
