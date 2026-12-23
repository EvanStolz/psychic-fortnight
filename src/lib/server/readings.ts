// Keeps what reading a package's code gave, so no version is read twice while it is remembered. This is Vercel's
// Runtime Cache, not a database: it drops what is asked for least, and when the free plan's monthly share is used up it
// stops answering and packages are read again.
//
// A key holds the package's hash and never an ID, so a changed file is always read afresh.

import { getCache, waitUntil } from '@vercel/functions';
import type { Readings } from '@/lib/engine/reading';

const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** The cache refuses larger entries. */
const MAX_CHARS = 1_900_000;

/** Changes whenever the engine does, so a new rule never meets an old reading. Set in next.config.ts. */
const ENGINE = process.env.ENGINE_PRINT;

/** `database` is the library database's print. Undefined in development and tests, where the engine changes under it. */
export function readings(database: string | null): Readings | undefined {
  if (!ENGINE) return undefined;
  const cache = getCache({ namespace: `reading-${ENGINE}` });
  return {
    database,
    async get(key) {
      try {
        return (await cache.get(key)) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      if (JSON.stringify(value).length > MAX_CHARS) return;
      waitUntil(
        cache.set(key, value, { ttl: YEAR_SECONDS, name: 'reading' }).catch(() => {
          // The next check reads the package again.
        }),
      );
    },
  };
}
