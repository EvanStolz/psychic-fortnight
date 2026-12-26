'use client';

import { plural } from '@/lib/engine/helpers';
import type { Target } from '@/lib/engine/input';
import { isLasting } from '@/lib/engine/reputation';
import type { HardFail, Report, Store, Tier } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { askPatiently, forEachOf } from './ask';
import { entryOf } from './compare';
import { toCsv } from './exports';
import { gapsOf } from './rows';
import { reportSummary, STORE_NAME, STORE_SITE, TIER_STEPS } from './format';
import type { Entry } from './list';
import { keyOf } from './list';
import { shared } from './shared';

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
const bulk = shared(EMPTY);
export const currentBulk = bulk.get;
export const useBulk = bulk.use;

type Ask = (store: Store, id: string) => Promise<UpdateResult>;

/** A bare ID does not say whose it is, so Edge is asked when Chrome does not have it. */
export async function checkTarget({ store, id, assumed }: Target, ask: Ask): Promise<Outcome> {
  const stores: Store[] = assumed ? ['chrome', 'edge'] : [store];
  const hardFails = new Map<string, HardFail>();
  try {
    for (const s of stores) {
      const now = await ask(s, id);
      if (now.status === 'report') {
        // A red flag still counts when the rest could not be read.
        const { report } = now;
        return report.package || report.hardFails.length > 0 ? { kind: 'report', report } : { kind: 'failed', reason: 'The package could not be read' };
      }
      if (now.status !== 'gone') return { kind: 'failed', reason: 'The check failed' };
      for (const f of now.hardFails) hardFails.set(f.rule, f);
      // Without the malware list, "not in the store" is only half an answer.
      const gap = now.gaps.find((g) => !isLasting(g));
      if (gap && s === stores.at(-1)) return { kind: 'failed', reason: `Not in ${storeNames(stores)}. ${gap}` };
    }
    return { kind: 'gone', stores, hardFails: [...hardFails.values()] };
  } catch (e) {
    return { kind: 'failed', reason: e instanceof Error ? e.message : 'The check failed' };
  }
}

export async function checkList(targets: Target[]): Promise<void> {
  if (bulk.get().running) return;
  const change = (part: Partial<Bulk>) => bulk.set({ ...bulk.get(), ...part });
  const chosen = targets.slice(0, MAX_LIST);
  change({ items: chosen.map((target) => ({ target, outcome: null })), left: targets.length - chosen.length, running: true });
  const check = async (target: Target): Promise<void> => {
    // Version 0 is never the current one, and the full report is asked for either way.
    const outcome = await checkTarget(target, (store, id) => askPatiently({ store, id, version: '0' }, true, (waiting) => change({ waiting })));
    change({ items: bulk.get().items.map((i) => (i.target === target ? { target, outcome } : i)) });
  };
  await forEachOf(chosen, check);
  // In a long list, one store hiccup is likely. Whatever failed gets a second try once the rest are done.
  await forEachOf(bulk.get().items.filter((i) => i.outcome?.kind === 'failed').map((i) => i.target), check);
  change({ running: false, waiting: false });
}

/** Forgets the results, to start another list. */
export function clearList(): void {
  if (!bulk.get().running) bulk.set(EMPTY);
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
      const other = rank(b.outcome);
      return rank(a.outcome).map((n, i) => (other[i] ?? 0) - n).find((difference) => difference !== 0) ?? 0;
    });
}

/** What the library does not have yet. A saved one keeps its details, so the update check can still tell what changed. */
export function reportsToAdd(rows: Item[], library: Entry[]): Report[] {
  const saved = new Set(library.map(keyOf));
  return rows.flatMap(({ outcome }) => {
    // Without a snapshot there is nothing to compare a later version with.
    if (outcome?.kind !== 'report' || !outcome.report.snapshot) return [];
    const { report } = outcome;
    return report.package && report.id && !saved.has(keyOf({ store: report.store, id: report.id })) ? [report] : [];
  });
}

/** What the file says about a row that was not read in full. */
function summaryOf(outcome: Outcome | null): string {
  if (outcome?.kind === 'report') return `${reportSummary(outcome.report)}. The package could not be read`;
  if (outcome?.kind === 'gone') return [...outcome.hardFails.map((f) => f.label), `Not in ${storeNames(outcome.stores)}`].join(', ');
  return `Not analysed: ${outcome?.reason ?? ''}`;
}

/** Every row, with the ones that were not checked and why. */
export function listCsv(rows: Item[]): string {
  return toCsv(
    rows.map(({ target: { store, id }, outcome }) => {
      const entry = outcome?.kind === 'report' ? entryOf(outcome.report, null) : null;
      if (entry?.baseline) return entry;
      return { store, id, name: '', version: '', icon: null, date: '', rulesVersion: 0, publisher: null, baseline: null, history: [], ...entry, summary: summaryOf(outcome) };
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
  const partly = count((o) => o.kind === 'report' && gapsOf(o.report).some((g) => !isLasting(g)));
  const high = count((o) => o.kind === 'report' && o.report.hardFails.length === 0 && [o.report.axes.code, o.report.axes.reputation].some((a) => steps(a.tier) >= TIER_STEPS.high));
  const found = [
    hard > 0 && plural(hard, 'hard fail'),
    gone > 0 && `${gone} not in a store`,
    failed > 0 && `${failed} could not be checked`,
    partly > 0 && `${partly} partly analysed`,
    high > 0 && `${high} with High warnings`,
  ].filter(Boolean);
  const sentences = [plural(rows.length, 'extension'), found.join(', '), left > 0 && `${left} past the first ${MAX_LIST} were not checked`];
  return `${sentences.filter(Boolean).join('. ')}.`;
}

/** The report behind a row, so opening it does not check the extension again. `q` is the address the row links to. */
export function reportFor(q: string): Report | null {
  for (const { outcome } of bulk.get().items) {
    if (outcome?.kind === 'report' && q === `${outcome.report.store}:${outcome.report.id}`) return outcome.report;
  }
  return null;
}

const steps = (tier: Tier | null): number => (tier ? TIER_STEPS[tier] : 0);

/** What the list is sorted by, most telling first: how it ended, warning tier, warning points, reach points. */
function rank(o: Outcome): number[] {
  if (o.kind !== 'report') return [o.kind === 'gone' && o.hardFails.length > 0 ? 2 : 1, 0, 0, 0];
  const { reach, code, reputation } = o.report.axes;
  return [o.report.hardFails.length > 0 ? 2 : 0, Math.max(steps(code.tier), steps(reputation.tier)), code.points + reputation.points, reach.points];
}
