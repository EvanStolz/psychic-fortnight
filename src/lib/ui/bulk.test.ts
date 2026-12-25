import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Target } from '@/lib/engine/input';
import type { Report, Tier } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import type { Item, Outcome } from './bulk';
import { checkList, checkTarget, currentBulk, inOrder, listCount, listCsv, MAX_LIST, reportFor, reportsToAdd } from './bulk';
import { entryOf } from './compare';

const id = (n: number): string => String.fromCharCode(97 + (n >> 4)) + String.fromCharCode(97 + (n & 15)).repeat(31);
const bare = (n: number): Target => ({ store: 'chrome', id: id(n), assumed: true });
const axis = (points: number, tier: Tier | null) => ({ points, tier, gaps: [] });
const report = (store: string, itsId: string, reach = 0, code = 0, tier: Tier = 'low', hard = false) =>
  ({ store, id: itsId, package: { name: itsId, version: '1.0', icon: null }, listing: null, snapshot: {}, rulesVersion: 4, hardFails: hard ? [{ rule: 'x', label: 'X', detail: '' }] : [], axes: { reach: { ...axis(reach, null), share: 50, status: 'scored' }, code: axis(code, tier), reputation: axis(0, 'low') } }) as unknown as Report;
const gone = (rule?: string): UpdateResult => ({ status: 'gone', listing: null, findings: [], hardFails: rule ? [{ rule, label: 'Listed as harmful', detail: '' }] : [], gaps: [] });

describe('checking one extension from a list', () => {
  it('asks Edge about a bare ID that Chrome does not have', async () => {
    const ask = vi.fn(async (store: string, itsId: string): Promise<UpdateResult> => (store === 'edge' ? { status: 'report', report: report(store, itsId) } : gone()));
    expect(await checkTarget(bare(1), ask)).toMatchObject({ kind: 'report', report: { store: 'edge' } });
    expect(await checkTarget({ store: 'chrome', id: id(1) }, ask)).toMatchObject({ kind: 'gone', stores: ['chrome'] });
  });

  it('keeps what the malware list says about an extension that is gone', async () => {
    expect(await checkTarget(bare(1), async () => gone('malware'))).toMatchObject({ kind: 'gone', stores: ['chrome', 'edge'], hardFails: [{ rule: 'malware' }] });
  });

  it('never shows a check that could not finish as an answer', async () => {
    expect(await checkTarget(bare(1), async () => ({ ...gone(), gaps: ['Malware list did not load'] }) as UpdateResult)).toMatchObject({ kind: 'failed' });
    expect(await checkTarget(bare(1), async () => ({ status: 'report', report: { ...report('chrome', id(1)), package: null } }))).toMatchObject({ kind: 'failed' });
    expect(await checkTarget(bare(1), async () => ({ status: 'report', report: { ...report('chrome', id(1), 0, 0, 'low', true), package: null } }))).toMatchObject({ kind: 'report', report: { hardFails: [{ rule: 'x' }] } });
    expect(
      await checkTarget(bare(1), async () => {
        throw new Error('The server could not be reached');
      }),
    ).toEqual({ kind: 'failed', reason: 'The server could not be reached' });
  });
});

describe('checking a list', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits at the request limit, stops at the most a list can hold, and keeps every ID out of the address', async () => {
    let left = 50;
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      if (left-- <= 0) return new Response('', { status: 429, headers: { 'Retry-After': '30' } });
      const asked = JSON.parse(String(init.body)) as { store: string; id: string };
      return Response.json({ status: 'report', report: report(asked.store, asked.id) });
    });
    vi.stubGlobal('fetch', fetch);
    const run = checkList(Array.from({ length: MAX_LIST + 5 }, (_, n) => bare(n)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(currentBulk()).toMatchObject({ running: true, waiting: true, left: 5 });
    expect(currentBulk().items.filter((i) => i.outcome)).toHaveLength(50);
    left = 1000;
    await vi.advanceTimersByTimeAsync(30_000);
    await run;
    expect(currentBulk()).toMatchObject({ running: false, waiting: false });
    expect(currentBulk().items.every((i) => i.outcome?.kind === 'report')).toBe(true);
    expect(new Set(fetch.mock.calls.map((c) => c[0]))).toEqual(new Set(['/api/update']));
  });
});

describe('a check that fails', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gets one more try after the rest, and then says why', async () => {
    const tries: Record<string, number> = {};
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const asked = JSON.parse(String(init.body)) as { store: string; id: string };
      const n = (tries[asked.id] = (tries[asked.id] ?? 0) + 1);
      if (asked.id === id(3) || (asked.id === id(2) && n === 1)) return Response.json({ error: 'The store could not be reached.' }, { status: 502 });
      return Response.json({ status: 'report', report: report(asked.store, asked.id) });
    });
    await checkList([bare(1), bare(2), bare(3)]);
    expect(currentBulk().items.map((i) => i.outcome)).toMatchObject([{ kind: 'report' }, { kind: 'report' }, { kind: 'failed', reason: 'The store could not be reached' }]);
    expect(tries).toEqual({ [id(1)]: 1, [id(2)]: 2, [id(3)]: 2 });
  });
});

describe('the order of a finished list', () => {
  const item = (name: string, outcome: Outcome | null): Item => ({ target: { store: 'chrome', id: name }, outcome });
  const done = (name: string, ...rest: [number, number, Tier, boolean?]): Item => item(name, { kind: 'report', report: report('chrome', name, ...rest) });

  it('puts hard fails first, then what was not checked, then warnings, then reach', () => {
    const rows = inOrder([
      done('quiet', 5, 0, 'low'),
      done('wide', 90, 0, 'low'),
      item('waiting', null),
      done('warned', 1, 40, 'high'),
      item('missing', { kind: 'gone', stores: ['chrome'], hardFails: [] }),
      done('failed', 1, 0, 'low', true),
      item('harmful', { kind: 'gone', stores: ['chrome'], hardFails: [{ rule: 'malware', label: 'Listed as harmful', detail: '' }] }),
    ]);
    expect(rows.map((r) => r.target.id)).toEqual(['failed', 'harmful', 'missing', 'warned', 'wide', 'quiet']);
  });

  it('shows an add-on given by both its short name and its ID once', () => {
    const same: Outcome = { kind: 'report', report: report('firefox', 'a@b') };
    expect(inOrder([item('slug', same), item('a@b', same)])).toHaveLength(1);
  });
});

describe('using a finished list', () => {
  const done = (name: string, tier: Tier = 'low', hard = false): Item => ({ target: { store: 'chrome', id: name }, outcome: { kind: 'report', report: report('chrome', name, 1, 1, tier, hard) } });
  const missing: Item = { target: { store: 'chrome', id: 'missing' }, outcome: { kind: 'gone', stores: ['chrome', 'edge'], hardFails: [{ rule: 'malware', label: 'On a known-malware list', detail: '' }] } };
  /** A package that could not be read, though the malware list names it. */
  const flagged: Item = { target: { store: 'chrome', id: 'flagged' }, outcome: { kind: 'report', report: { ...report('chrome', 'flagged', 0, 0, 'low', true), package: null } } };
  const failed: Item = { target: { store: 'edge', id: 'broken' }, outcome: { kind: 'failed', reason: 'The store took too long to answer' } };

  it('adds only what was read and is not in the library, so saved details stay', () => {
    const saved = entryOf(report('chrome', 'a'), null);
    if (!saved) throw new Error('no entry');
    expect(reportsToAdd([done('a'), done('b'), missing, flagged, failed], [saved]).map((e) => e.id)).toEqual(['b']);
  });

  it('names what was not checked in the file, with the reason', () => {
    const csv = listCsv([done('a'), missing, flagged, failed]);
    expect(csv.trim().split('\r\n')).toHaveLength(5);
    expect(csv).toContain('"flagged","","","X. The package could not be read"');
    expect(csv).toContain('"missing","","","On a known-malware list, Not in the Chrome or Edge store"');
    expect(csv).toContain('"broken","","","Not analysed: The store took too long to answer"');
  });

  it('counts what stands out', () => {
    const bulk = { items: [done('a'), done('b', 'high'), done('c', 'low', true), missing, failed], left: 5, running: false, waiting: false };
    expect(listCount(bulk)).toBe('5 extensions. 2 hard fails, 1 not in a store, 1 could not be checked, 1 with High warnings. 5 past the first 100 were not checked.');
    expect(listCount({ ...bulk, items: [done('a')], left: 0 })).toBe('1 extension.');
    expect(listCount({ ...bulk, items: [done('a'), { ...failed, outcome: null }], running: true })).toBe('Checked 1 of 2.');
  });

  it('opens a report it already has', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ status: 'report', report: report('chrome', id(1)) }));
    await checkList([bare(1)]);
    vi.unstubAllGlobals();
    expect(reportFor(`chrome:${id(1)}`)?.id).toBe(id(1));
    expect(reportFor(`edge:${id(1)}`)).toBeNull();
    expect(reportFor('')).toBeNull();
  });
});
