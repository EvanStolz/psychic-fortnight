'use client';

import { useSyncExternalStore } from 'react';
import type { UpdateResult } from '@/lib/update';
import type { Update } from './compare';
import { checkEntry } from './compare';
import type { Entry } from './list';
import { keyOf } from './list';

// The last update check. It lives in this tab's memory, so opening a report and coming back keeps the results.

const AT_ONCE = 4;

export interface Updates {
  /** Null when no check is running. */
  progress: { done: number; total: number } | null;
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

/** One extension per request, with its ID in the body and never in the address. */
export async function askStore(e: Entry, full: boolean): Promise<UpdateResult> {
  let res: Response;
  try {
    res = await fetch('/api/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: e.store, id: e.id, version: e.version, full }) });
  } catch {
    throw new Error('The server could not be reached');
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok && typeof body === 'object' && body !== null && 'status' in body) return body as UpdateResult;
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') throw new Error(body.error.replace(/\.$/, ''));
  throw new Error('The check failed');
}

export async function checkUpdates(list: Entry[]): Promise<void> {
  if (state.progress) return;
  set({ progress: { done: 0, total: list.length }, results: new Map() });
  const queue = [...list];
  const work = async (): Promise<void> => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const entry = e;
      const update = await checkEntry(entry, (full) => askStore(entry, full));
      const results = new Map(state.results).set(keyOf(entry), { stamp: stamp(entry), update });
      set({ progress: { done: (state.progress?.done ?? 0) + 1, total: list.length }, results });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  set({ ...state, progress: null });
}

/** The result for an entry as it is saved now. */
export function resultFor(updates: Updates, e: Entry): Update | null {
  const hit = updates.results.get(keyOf(e));
  return hit && hit.stamp === stamp(e) ? hit.update : null;
}

export function useUpdates(): Updates {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => NONE,
  );
}
