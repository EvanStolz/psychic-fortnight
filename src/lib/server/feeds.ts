// The two public data feeds, cached in memory per function instance. A feed that fails to load returns null, and
// the report shows that check as not run instead of passing it.

import { sha256 } from '@/lib/engine/hash';
import type { LibraryDb } from '@/lib/engine/libs';
import { parseRetire, RETIRE_URL } from '@/lib/engine/libs';
import { MALEXT_URL, parseMalExt } from '@/lib/engine/lists';
import type { Fetched } from './fetch';
import { asJson, asText, fetchLimited } from './fetch';

const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_FEED_BYTES = 32 * 1024 * 1024;

/** Returns a function that loads the feed once and then keeps it. Checks that start together share one load. */
function feed<T>(name: string, url: string, parse: (answer: Fetched) => T | Promise<T>): () => Promise<T | null> {
  let kept: { value: T; expires: number } | null = null;
  let loading: Promise<T | null> | null = null;
  const load = async (): Promise<T | null> => {
    try {
      const answer = await fetchLimited(url, MAX_FEED_BYTES);
      if (answer.status !== 200) throw new Error(`HTTP ${answer.status}`);
      kept = { value: await parse(answer), expires: Date.now() + TTL_MS };
    } catch (e) {
      console.error(`Feed ${name} failed to load: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    loading = null;
    // A stale copy beats no check at all.
    return kept && kept.value;
  };
  return async () => (kept && kept.expires > Date.now() ? kept.value : (loading ??= load()));
}

/** `print` names this copy of the database, so what was matched against another one is not used. */
export const libraryDb = feed('retire', RETIRE_URL, async (answer): Promise<LibraryDb & { print: string }> =>
  Object.assign(parseRetire(asJson(answer)), { print: await sha256(answer.bytes) }),
);

export const badList = feed('malext', MALEXT_URL, (answer) => parseMalExt(asText(answer)));

/** Starts loading both, for the report that is about to be asked for. */
export async function warmFeeds(): Promise<void> {
  await Promise.all([libraryDb(), badList()]);
}
