// Reputation: the bad-extension list, then the store listing. The library's update check runs this alone when an
// extension still has the version that was saved.

import { Tally } from './findings';
import { isCrxId } from './input';
import type { BadList } from './lists';
import { checkLists } from './lists';
import { scoreListing } from './listing';
import type { HardFail, ListingResult } from './types';

/** Why the malware list was not asked about an extension. */
export const LIST_GAPS = {
  down: 'Malware list did not load',
  firefox: 'The malware list has no Firefox add-ons',
  noId: 'The file has no ID to look for on the malware list',
};

/** True of every check of the same extension, so it cannot hide a change. */
export const isLasting = (gap: string): boolean => gap === LIST_GAPS.firefox;

export interface Reputation {
  tally: Tally;
  hardFails: HardFail[];
  /** Checks that could not run. */
  gaps: string[];
  /** True when no check ran at all. */
  none: boolean;
}

/** `sha256` is the package's hash, or null when only the ID is known. */
export function checkReputation(badList: BadList | null, id: string | null, sha256: string | null, listing: ListingResult): Reputation {
  const tally = new Tally();
  const hardFails = badList ? checkLists(badList, id, sha256, listing.status === 'ok', tally) : [];
  // A package can be on the list by its hash, whatever its ID.
  const found = hardFails.length > 0 || tally.rows().length > 0;
  const listGap = badList && found ? null : listGapFor(badList, id);
  scoreListing(listing, tally);
  const gaps = listGap ? [listGap] : [];
  if (listing.status === 'error') gaps.push(`Store listing did not load: ${listing.reason}`);
  if (listing.status === 'none') gaps.push('Not listed in a store');
  return { tally, hardFails, gaps, none: gaps.length === 2 };
}

function listGapFor(badList: BadList | null, id: string | null): string | null {
  if (!badList) return LIST_GAPS.down;
  if (!id) return LIST_GAPS.noId;
  return isCrxId(id) || badList.firefox ? null : LIST_GAPS.firefox;
}
