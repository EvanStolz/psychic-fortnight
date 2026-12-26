import { describe, expect, it } from 'vitest';
import { analyse } from '@/lib/engine/analyse';
import type { Store } from '@/lib/engine/types';
import { badList, libraryDb } from './feeds';
import { currentRelease, downloadPackage, fetchListing } from './stores';

// Dark Reader in each store. It should show no warning signs, and every signature should verify.
const CASES: [Store, string][] = [
  ['chrome', 'eimadpbcbfnmbkopoojfekhnkhdbieeh'],
  ['edge', 'ifoakfbpdcdoeenechcleahebpibofpc'],
  ['firefox', 'darkreader'],
];

describe.each(CASES)('%s %s', (store, id) => {
  it('downloads, verifies and scores the current version', async () => {
    const lookup = await currentRelease(store, id);
    if (lookup.status !== 'ok') throw new Error('not in the store');
    const { release } = lookup;
    const [bytes, libraries, list, listing] = await Promise.all([
      downloadPackage(store, release.download, release.sha256),
      libraryDb(),
      badList(),
      release.listing ?? fetchListing(store, release.id),
    ]);
    expect(libraries).not.toBeNull();
    expect(list).not.toBeNull();
    expect(listing.status).toBe('ok');
    const report = await analyse({ bytes, store, id: release.id, libraries, badList: list, listing });
    expect(report.package?.version).toBe(release.version);
    expect(report.signature?.status).toBe(store === 'firefox' ? 'store-delivered' : 'verified');
    expect(report.hardFails).toEqual([]);
    expect([report.axes.code.tier, report.axes.reputation.tier]).toEqual(['low', 'low']);
  });
});

// The stores do not say "gone" alike, and any other answer has to count as no answer. The second in each list was taken down.
it.each<[Store, string]>([
  ['chrome', 'a'.repeat(32)], ['chrome', 'cjpalhdlnbpafiamejdnhcphjbkeiagm'], ['edge', 'a'.repeat(32)],
  ['firefox', 'no-such-add-on-here'], ['firefox', 'bypass-paywalls-clean'],
])('reports what %s no longer has as gone: %s', async (store, id) => {
  expect(await currentRelease(store, id)).toEqual({ status: 'gone' });
  expect(await fetchListing(store, id)).toEqual({ status: 'gone' });
});
