// Downloads one release and runs every check on it.

import { analyse } from '@/lib/engine/analyse';
import type { Report, Store } from '@/lib/engine/types';
import { badList, libraryDb } from './feeds';
import type { Release } from './stores';
import { downloadPackage, fetchListing } from './stores';

/** `complete` is false when a feed or the listing failed to load, so a later try may do better. */
export async function reportOn(store: Store, id: string, release: Pick<Release, 'download' | 'sha256' | 'listing'>): Promise<{ report: Report; complete: boolean }> {
  const [bytes, libraries, list, listing] = await Promise.all([
    downloadPackage(store, release.download, release.sha256),
    libraryDb(),
    badList(),
    release.listing ?? fetchListing(store, id),
  ]);
  const report = await analyse({ bytes, store, id, libraries, badList: list, listing });
  return { report, complete: libraries !== null && list !== null && listing.status !== 'error' };
}
