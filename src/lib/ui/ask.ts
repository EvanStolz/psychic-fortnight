// Asks our server about extensions one at a time, and waits when the request limit is reached. Used by the library's
// update check and by the list check.

import type { Store } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';

const AT_ONCE = 4;
/** Waits this long when the host's request limit is reached and does not say how long. */
const PAUSE_SECONDS = 20;
/** A limit still reached after this many waits is reported instead. */
const MAX_PAUSES = 15;

export interface Question {
  store: Store | null;
  id: string;
  /** The version already known. The answer is the full report when the store has another one. */
  version: string;
}

class TooMany extends Error {
  constructor(readonly seconds: number) {
    super('Too many checks in a short time');
  }
}

/** One extension per request, with its ID in the body and never in the address. */
export async function askStore({ store, id, version }: Question, full: boolean): Promise<UpdateResult> {
  let res: Response;
  try {
    res = await fetch('/api/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store, id, version, full }) });
  } catch {
    throw new Error('The server could not be reached');
  }
  if (res.status === 429) throw new TooMany(Math.min(Number(res.headers.get('retry-after')) || PAUSE_SECONDS, 600));
  const body: unknown = await res.json().catch(() => null);
  if (res.ok && typeof body === 'object' && body !== null && 'status' in body) return body as UpdateResult;
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') throw new Error(body.error.replace(/\.$/, ''));
  throw new Error('The check failed');
}

/** The wait every request shares once one of them reaches the limit. */
let pause: Promise<void> | null = null;

/** A long list can pass the host's request limit, so this waits and carries on instead of failing the rest. */
export async function askPatiently(question: Question, full: boolean, onWait: (waiting: boolean) => void): Promise<UpdateResult> {
  for (let tries = 0; ; tries++) {
    if (pause) {
      onWait(true);
      await pause;
      onWait(false);
    }
    try {
      return await askStore(question, full);
    } catch (error) {
      if (!(error instanceof TooMany) || tries >= MAX_PAUSES) throw error;
      pause ??= new Promise<void>((done) => setTimeout(done, error.seconds * 1000)).then(() => {
        pause = null;
      });
    }
  }
}

/** Runs `work` on every item, a few at a time. */
export async function forEachOf<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
