'use client';

import type { Report } from '@/lib/engine/types';
import { askStore, forEachOf } from './ask';
import { entryOf } from './compare';
import { STORAGE_ERROR } from './format';
import { shrinkIcon } from './icon';
import type { Entry } from './list';
import { upsert } from './list';
import { markCurrent } from './updates';
import { useList } from './useList';

interface Item {
  /** Null when only the listing was read, so the report has to be asked for. */
  report: Report | null;
  /** What it replaces, when the extension is in the library already. */
  saved?: Entry;
}

/** Saves reports to the library, new or marked as seen. Returns what went wrong, or null. */
export function useSave(): (items: Item[]) => Promise<string | null> {
  const { update } = useList();
  return async (items) => {
    const entries: Entry[] = [];
    const failed: string[] = [];
    await forEachOf(items, async ({ report, saved }) => {
      try {
        const now = report ?? (saved ? await currentReport(saved) : null);
        // Without a snapshot there is nothing to compare a later version with.
        const entry = now?.snapshot && entryOf(now, await shrinkIcon(now.package?.icon ?? null), saved);
        if (!entry) throw new Error('This version could not be read');
        entries.push(entry);
      } catch (e) {
        failed.push(`${saved?.name ?? 'It'} was not saved. ${e instanceof Error ? e.message : 'The check failed'}.`);
      }
    });
    if (entries.length > 0) {
      const result = update((list) => entries.reduce(upsert, list));
      if (result !== 'ok') return STORAGE_ERROR[result];
      markCurrent(entries);
    }
    return failed.join(' ') || null;
  };
}

/** The full report on a saved extension, asked for with its ID in the request body and not in the address. */
export async function currentReport(entry: Entry): Promise<Report> {
  const answer = await askStore(entry, true);
  if (answer.status === 'report') return answer.report;
  throw new Error('The store no longer has it');
}
