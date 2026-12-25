'use client';

import { askPatiently, forEachOf } from './ask';
import type { Update } from './compare';
import { checkEntry } from './compare';
import type { Entry } from './list';
import { keyOf } from './list';
import { shared } from './shared';

// The last update check. It lives in this tab's memory, so opening a report and coming back keeps the results.

export interface Updates {
  /** Null when no check is running. */
  progress: { done: number; total: number; waiting: boolean } | null;
  results: Map<string, { stamp: string; update: Update }>;
  /** Whether the library was checked since the page was opened. */
  ran: boolean;
}

const updates = shared<Updates>({ progress: null, results: new Map(), ran: false });
export const currentUpdates = updates.get;
export const useUpdates = updates.use;

/** Changes when the entry is saved again, so an old result is not shown against a new baseline. */
function stamp(e: Entry): string {
  return JSON.stringify([e.version, e.date, e.baseline?.scriptsHash, e.baseline?.listing]);
}

export async function checkUpdates(list: Entry[]): Promise<void> {
  if (updates.get().progress) return;
  let progress = { done: 0, total: list.length, waiting: false };
  updates.set({ progress, results: new Map(), ran: true });
  await forEachOf(list, async (entry) => {
    const update = await checkEntry(entry, (full) =>
      askPatiently(entry, full, (waiting) => {
        progress = { ...progress, waiting };
        updates.set({ ...updates.get(), progress });
      }),
    );
    progress = { ...progress, done: progress.done + 1 };
    updates.set({ ...updates.get(), progress, results: new Map(updates.get().results).set(keyOf(entry), { stamp: stamp(entry), update }) });
  });
  updates.set({ ...updates.get(), progress: null });
}

/** Records that entries were just saved from what the store has now, so they do not show as unchecked. */
export function markCurrent(list: Entry[]): void {
  const results = new Map(updates.get().results);
  for (const entry of list) results.set(keyOf(entry), { stamp: stamp(entry), update: { kind: 'same' } });
  updates.set({ ...updates.get(), results });
}

/** The result for an entry as it is saved now. */
export function resultFor({ results }: Updates, e: Entry): Update | null {
  const hit = results.get(keyOf(e));
  return hit?.stamp === stamp(e) ? hit.update : null;
}
