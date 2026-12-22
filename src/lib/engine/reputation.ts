// Reputation: the bad-extension list, then the store listing. The library's update check runs this alone when an
// extension still has the version that was saved.

import { Tally } from './findings';
import type { BadList } from './lists';
import { checkLists } from './lists';
import { scoreListing } from './listing';
import type { HardFail, ListingResult } from './types';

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
  const hardFails: HardFail[] = [];
  const gaps: string[] = [];
  let checks = 0;
  if (badList) {
    checkLists(badList, id, sha256, listing.status === 'ok', tally, hardFails);
    checks++;
  } else {
    gaps.push('Malware list did not load');
  }
  if (listing.status === 'ok' || listing.status === 'gone') {
    scoreListing(listing, tally);
    checks++;
  } else {
    gaps.push(listing.status === 'error' ? `Store listing did not load: ${listing.reason}` : 'Not listed in a store');
  }
  return { tally, hardFails, gaps, none: checks === 0 };
}
