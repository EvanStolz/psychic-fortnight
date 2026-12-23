// Downloads one release and runs every check on it.

import type { Started } from '@/lib/engine/analyse';
import { begin } from '@/lib/engine/analyse';
import type { Report, Store } from '@/lib/engine/types';
import { badList, libraryDb } from './feeds';
import { inflate } from './inflate';
import { readings } from './readings';
import type { Release } from './stores';
import { downloadPackage, fetchListing } from './stores';

export interface StartedReport extends Started {
  /** False when a feed or the listing failed to load, so a later try may do better. */
  complete: boolean;
}

/** The first results are ready when this returns. `finish` reads the code. */
export async function startReport(store: Store, id: string, release: Pick<Release, 'download' | 'sha256' | 'listing'>): Promise<StartedReport> {
  const [bytes, libraries, list, listing] = await Promise.all([
    downloadPackage(store, release.download, release.sha256),
    libraryDb(),
    badList(),
    release.listing ?? fetchListing(store, id),
  ]);
  const started = await begin({ bytes, store, id, libraries, badList: list, listing, inflate, readings: readings(libraries?.print ?? null) });
  return { ...started, complete: libraries !== null && list !== null && listing.status !== 'error' };
}

export async function reportOn(...args: Parameters<typeof startReport>): Promise<Report> {
  return (await startReport(...args)).finish();
}
