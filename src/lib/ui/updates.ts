'use client';

import { useSyncExternalStore } from 'react';
import { askPatiently, forEachOf } from './ask';
import type { Update } from './compare';
import { checkEntry } from './compare';
import type { Entry } from './list';
import { keyOf } from './list';

// The last update check. It lives in this tab's memory, so opening a report and coming back keeps the results.

export interface Updates {
  /** Null when no check is running. */
  progress: { done: number; total: number; waiting: boolean } | null;
  results: Map<string, { stamp: string; update: Update }>;
}

let state: Updates = { progress: null, results: new Map() };
const NONE: Updates = { progress: null, results: new Map() };
const listeners = new Set<() => void>();

function set(next: Updates): void {
  state = next;
  for (const l of listeners) l();
}

/** Changes when the entry is saved again, so an old result is not shown against a new baseline. */
function stamp(e: Entry): string {
  return JSON.stringify([e.version, e.date, e.baseline?.scriptsHash, e.baseline?.listing]);
}

export async function checkUpdates(list: Entry[]): Promise<void> {
  if (state.progress) return;
  set({ progress: { done: 0, total: list.length, waiting: false }, results: new Map() });
  const onWait = (waiting: boolean) => {
    if (state.progress) set({ ...state, progress: { ...state.progress, waiting } });
  };
  await forEachOf(list, async (entry) => {
    const update = await checkEntry(entry, (full) => askPatiently(entry, full, onWait));
    const results = new Map(state.results).set(keyOf(entry), { stamp: stamp(entry), update });
    set({ progress: { done: (state.progress?.done ?? 0) + 1, total: list.length, waiting: state.progress?.waiting ?? false }, results });
  });
  set({ ...state, progress: null });
}

/** The result for an entry as it is saved now. */
export function resultFor(updates: Updates, e: Entry): Update | null {
  const hit = updates.results.get(keyOf(e));
  return hit && hit.stamp === stamp(e) ? hit.update : null;
}

export const currentUpdates = (): Updates => state;

export function useUpdates(): Updates {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    currentUpdates,
    () => NONE,
  );
}
