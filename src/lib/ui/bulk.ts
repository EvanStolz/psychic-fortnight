'use client';

import { useSyncExternalStore } from 'react';
import type { Target } from '@/lib/engine/input';
import type { HardFail, Report, Store, Tier } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { askPatiently, forEachOf } from './ask';
import { entryOf } from './compare';
import { toCsv } from './exports';
import { STORE_NAME, STORE_SITE, TIER_STEPS } from './format';
import type { Entry } from './list';
import { keyOf } from './list';

// Checks a pasted list of extensions, one request each. The results live in this tab's memory, so opening a report and
// coming back keeps them.

/** Each one is a download and a full read on the free plan, so a list has an end. */
export const MAX_LIST = 100;

export type Outcome =
  | { kind: 'report'; report: Report }
  /** Not in the store. The malware lists still know some of these. */
  | { kind: 'gone'; stores: Store[]; hardFails: HardFail[] }
  | { kind: 'failed'; reason: string };

export interface Item {
  target: Target;
  /** Null until its turn comes. */
  outcome: Outcome | null;
}

export interface Bulk {
  items: Item[];
  /** Targets past the end of the list, which were not checked. */
  left: number;
  running: boolean;
  waiting: boolean;
}

const EMPTY: Bulk = { items: [], left: 0, running: false, waiting: false };
let state = EMPTY;
const listeners = new Set<() => void>();

function set(next: Bulk): void {
  state = next;
  for (const l of listeners) l();
}

type Ask = (store: Store, id: string) => Promise<UpdateResult>;

/** A bare ID does not say whose it is, so Edge is asked when Chrome does not have it. */
export async function checkTarget({ store, id, assumed }: Target, ask: Ask): Promise<Outcome> {
  const stores: Store[] = assumed ? ['chrome', 'edge'] : [store];
  const hardFails = new Map<string, HardFail>();
  try {
    for (const s of stores) {
      const now = await ask(s, id);
      if (now.status === 'report') return now.report.package ? { kind: 'report', report: now.report } : { kind: 'failed', reason: 'The package could not be read' };
      if (now.status !== 'gone') return { kind: 'failed', reason: 'The check failed' };
      for (const f of now.hardFails) hardFails.set(f.rule, f);
      // Without the malware list, "not in the store" is only half an answer.
      const gap = now.gaps[0];
      if (gap && s === stores.at(-1)) return { kind: 'failed', reason: `Not in ${storeNames(stores)}. ${gap}` };
    }
    return { kind: 'gone', stores, hardFails: [...hardFails.values()] };
  } catch (e) {
    return { kind: 'failed', reason: e instanceof Error ? e.message : 'The check failed' };
  }
}

export async function checkList(targets: Target[]): Promise<void> {
  if (state.running) return;
  const chosen = targets.slice(0, MAX_LIST);
  set({ items: chosen.map((target) => ({ target, outcome: null })), left: targets.length - chosen.length, running: true, waiting: false });
  const onWait = (waiting: boolean) => set({ ...state, waiting });
  const check = async (target: Target): Promise<void> => {
    // Version 0 is never the current one, and the full report is asked for either way.
    const outcome = await checkTarget(target, (store, id) => askPatiently({ store, id, version: '0' }, true, onWait));
    set({ ...state, items: state.items.map((i) => (i.target === target ? { target, outcome } : i)) });
  };
  await forEachOf(chosen, check);
  // In a long list, one store hiccup is likely. Whatever failed gets a second try once the rest are done.
  await forEachOf(state.items.filter((i) => i.outcome?.kind === 'failed').map((i) => i.target), check);
  set({ ...state, running: false, waiting: false });
}

/** Forgets the results, to start another list. */
export function clearList(): void {
  if (!state.running) set(EMPTY);
}

export const currentBulk = (): Bulk => state;

export function useBulk(): Bulk {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    currentBulk,
    () => EMPTY,
  );
}

/** "the Chrome Web Store", or "the Chrome or Edge store" when both were asked. */
export function storeNames(stores: Store[]): string {
  const [only] = stores;
  if (stores.length === 1 && only) return only === 'chrome' ? `the ${STORE_SITE[only]}` : STORE_SITE[only];
  return `the ${stores.map((s) => STORE_NAME[s]).join(' or ')} store`;
}

/**
 * The finished rows in reading order: hard fails, then whatever could not be checked, then the most warnings, then the
 * widest reach. An add-on listed twice, by its short name and its ID, shows once.
 */
export function inOrder(items: Item[]): (Item & { outcome: Outcome })[] {
  const seen = new Set<string>();
  return items
    .filter((i): i is Item & { outcome: Outcome } => {
      if (!i.outcome) return false;
      const key = i.outcome.kind === 'report' ? keyOf({ store: i.outcome.report.store, id: i.outcome.report.id ?? i.target.id }) : keyOf(i.target);
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .sort((a, b) => {
      const x = rank(a.outcome);
      const y = rank(b.outcome);
      return y.group - x.group || y.tier - x.tier || y.points - x.points || y.reach - x.reach;
    });
}

/** What the library does not have yet. A saved one keeps its details, so the update check can still tell what changed. */
export function entriesToAdd(rows: Item[], library: Entry[]): Entry[] {
  const saved = new Set(library.map(keyOf));
  return rows.flatMap(({ outcome }) => {
    if (outcome?.kind !== 'report') return [];
    const entry = entryOf(outcome.report, outcome.report.package?.icon ?? null);
    return entry && !saved.has(keyOf(entry)) ? [entry] : [];
  });
}

/** Every row, with the ones that were not checked and why. */
export function listCsv(rows: Item[]): string {
  return toCsv(
    rows.flatMap(({ target: { store, id }, outcome }) => {
      if (outcome?.kind === 'report') return entryOf(outcome.report, null) ?? [];
      const summary = outcome?.kind === 'gone' ? [...outcome.hardFails.map((f) => f.label), `Not in ${storeNames(outcome.stores)}`].join(', ') : `Not analysed: ${outcome?.reason ?? ''}`;
      return { store, id, name: '', version: '', icon: null, summary, date: '', rulesVersion: 0, publisher: null, baseline: null };
    }),
  );
}

/** The grey line above the table: how far along it is, then what it found. */
export function listCount({ items, left, running, waiting }: Bulk): string {
  const done = items.filter((i) => i.outcome);
  if (running) return `Checked ${done.length} of ${items.length}.${waiting ? ' Pausing at the request limit.' : ''}`;
  const rows = inOrder(items);
  const count = (test: (o: Outcome) => boolean) => rows.filter((r) => test(r.outcome)).length;
  const hard = count((o) => o.kind !== 'failed' && (o.kind === 'gone' ? o.hardFails : o.report.hardFails).length > 0);
  const gone = count((o) => o.kind === 'gone');
  const failed = count((o) => o.kind === 'failed');
  const high = count((o) => o.kind === 'report' && o.report.hardFails.length === 0 && [o.report.axes.code, o.report.axes.reputation].some((a) => steps(a.tier) >= TIER_STEPS.high));
  const found = [
    ...(hard > 0 ? [`${hard} hard ${hard === 1 ? 'fail' : 'fails'}`] : []),
    ...(gone > 0 ? [`${gone} not in a store`] : []),
    ...(failed > 0 ? [`${failed} could not be checked`] : []),
    ...(high > 0 ? [`${high} with High warnings`] : []),
  ];
  return [`${rows.length} ${rows.length === 1 ? 'extension' : 'extensions'}`, ...(found.length > 0 ? [found.join(', ')] : []), ...(left > 0 ? [`${left} past the first ${MAX_LIST} were not checked`] : [])].join('. ') + '.';
}

/** The report behind a row, so opening it does not check the extension again. `q` is the address the row links to. */
export function reportFor(q: string): Report | null {
  for (const { outcome } of state.items) {
    if (outcome?.kind === 'report' && q === `${outcome.report.store}:${outcome.report.id}`) return outcome.report;
  }
  return null;
}

const steps = (tier: Tier | null): number => (tier ? TIER_STEPS[tier] : 0);

function rank(o: Outcome): { group: number; tier: number; points: number; reach: number } {
  const none = { tier: 0, points: 0, reach: 0 };
  if (o.kind === 'gone') return { group: o.hardFails.length > 0 ? 2 : 1, ...none };
  if (o.kind === 'failed') return { group: 1, ...none };
  const { reach, code, reputation } = o.report.axes;
  return {
    group: o.report.hardFails.length > 0 ? 2 : 0,
    tier: Math.max(steps(code.tier), steps(reputation.tier)),
    points: code.points + reputation.points,
    reach: reach.points,
  };
}
