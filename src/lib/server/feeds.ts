// The two public data feeds, cached in memory per function instance. A feed that fails to load returns null, and
// the report shows that check as not run instead of passing it.

import { sha256 } from '@/lib/engine/hash';
import type { LibraryDb } from '@/lib/engine/libs';
import { parseRetire, RETIRE_URL } from '@/lib/engine/libs';
import type { BadList } from '@/lib/engine/lists';
import { MALEXT_URL, parseMalExt } from '@/lib/engine/lists';
import { asJson, asText, fetchLimited } from './fetch';

const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_FEED_BYTES = 32 * 1024 * 1024;

interface Entry<T> {
  value: T;
  expires: number;
}

const cache = new Map<string, Entry<unknown>>();
/** Loads under way, so checks that start together share one. */
const loading = new Map<string, Promise<unknown>>();

function cached<T>(key: string, load: () => Promise<T>): Promise<T | null> {
  const hit = cache.get(key) as Entry<T> | undefined;
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
  const under = loading.get(key) as Promise<T | null> | undefined;
  if (under) return under;
  const fresh = refresh(key, load, hit).finally(() => loading.delete(key));
  loading.set(key, fresh);
  return fresh;
}

async function refresh<T>(key: string, load: () => Promise<T>, hit: Entry<T> | undefined): Promise<T | null> {
  try {
    const value = await load();
    cache.set(key, { value, expires: Date.now() + TTL_MS });
    return value;
  } catch (e) {
    console.error(`Feed ${key} failed to load: ${e instanceof Error ? e.message : 'unknown error'}`);
    // A stale copy beats no check at all.
    return hit ? hit.value : null;
  }
}

/** `print` names this copy of the database, so what was matched against another one is not used. */
export function libraryDb(): Promise<(LibraryDb & { print: string }) | null> {
  return cached('retire', async () => {
    const res = await fetchLimited(RETIRE_URL, MAX_FEED_BYTES);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return Object.assign(parseRetire(asJson(res)), { print: await sha256(res.bytes) });
  });
}

export function badList(): Promise<BadList | null> {
  return cached('malext', async () => {
    const res = await fetchLimited(MALEXT_URL, MAX_FEED_BYTES);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return parseMalExt(asText(res));
  });
}

/** Starts loading both, for the report that is about to be asked for. */
export async function warmFeeds(): Promise<void> {
  await Promise.all([libraryDb(), badList()]);
}
