'use client';

import type { Report } from '@/lib/engine/types';
import { askPatiently, forEachOf } from './ask';
import { afterSaving, entryOf } from './compare';
import { STORAGE_ERROR } from './format';
import { shrinkIcon } from './icon';
import type { Entry } from './list';
import { keyOf, upsert } from './list';
import { noteResult } from './updates';
import { useList } from './useList';

export interface ToSave {
  /** Null when only the listing was read, so the report has to be asked for. */
  report: Report | null;
  /** What it replaces, when the extension is in the library already. */
  saved?: Entry;
}

/** Saves reports to the library, new or marked as seen. Returns what went wrong, or null. */
export function useSave(): (items: ToSave[]) => Promise<string | null> {
  const { update } = useList();
  return async (items) => {
    const { ready, problem } = await prepare(items);
    // One taken out of the library in the meantime stays out.
    let kept: Ready[] = [];
    const result = update((list) => {
      const here = new Set(list.map(keyOf));
      kept = ready.filter(({ entry, saved }) => !saved || here.has(keyOf(entry)));
      return kept.map((r) => r.entry).reduce(upsert, list);
    });
    if (result !== 'ok') return STORAGE_ERROR[result];
    for (const { entry, now } of kept) if (now) noteResult(entry, now);
    return problem;
  };
}

interface Ready {
  entry: Entry;
  saved?: Entry;
  now: ReturnType<typeof afterSaving>;
}

/** Turns reports into entries, in the order given, asking the store for the ones that are missing. */
export async function prepare(items: ToSave[]): Promise<{ ready: Ready[]; problem: string | null }> {
  const found = new Map<ToSave, Ready>();
  const failed: string[] = [];
  await forEachOf(items, async (item) => {
    const { saved } = item;
    try {
      const report = item.report ?? (saved ? await currentReport(saved) : null);
      // Without a snapshot there is nothing to compare a later version with.
      const entry = report?.snapshot && entryOf(report, await shrinkIcon(report.package?.icon ?? null), saved);
      if (!entry) throw new Error('This version could not be read');
      found.set(item, { entry, saved, now: afterSaving(report, saved) });
    } catch (e) {
      failed.push(`${saved?.name ?? 'It'} was not saved. ${e instanceof Error ? e.message : 'The check failed'}.`);
    }
  });
  return { ready: items.flatMap((item) => found.get(item) ?? []), problem: failed.join(' ') || null };
}

/** The full report on one extension, asked for with its ID in the request body and not in the address. */
export async function currentReport(entry: Pick<Entry, 'store' | 'id' | 'version'>): Promise<Report> {
  const answer = await askPatiently(entry, true, () => {});
  if (answer.status === 'report') return answer.report;
  throw new Error('The store no longer has it');
}
