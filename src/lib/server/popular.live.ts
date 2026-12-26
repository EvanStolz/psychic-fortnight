import { describe, expect, it } from 'vitest';
import { analyse } from '@/lib/engine/analyse';
import { LIST_GAPS } from '@/lib/engine/reputation';
import type { Store } from '@/lib/engine/types';
import { badList, libraryDb } from './feeds';
import { currentRelease, downloadPackage, fetchListing } from './stores';

// Extensions people are likely to look up. Each must give a complete report: every check ran and the listing was read.
// On Firefox that leaves out the malware list, which has no Firefox add-ons.
const POPULAR: [name: string, store: Store, id: string][] = [
  ['uBlock Origin Lite', 'chrome', 'ddkjiahejlhfcafbddmgiahcphecmpfh'],
  ['Grammarly', 'chrome', 'kbfnbcaeplbcioakkpcpgfkobkghlhen'],
  ['Bitwarden', 'chrome', 'nngceckbapebfimnlniiiahkandclblb'],
  ['LastPass', 'chrome', 'hdokiejnpimakedhajhdlcegeplioahd'],
  ['1Password', 'chrome', 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'],
  ['AdBlock', 'chrome', 'gighmmpiobklfepjocnamgkkbiglidom'],
  ['Adblock Plus', 'chrome', 'cfhdojbkjhnklbpkdaibdccddilifddb'],
  ['Honey', 'chrome', 'bmnlcjabgnpnenekpadlanbbkooimhnj'],
  ['Tampermonkey', 'chrome', 'dhdgffkkebhmkfjojejmpbldmpobfkfo'],
  ['React Developer Tools', 'chrome', 'fmkadmapgofadopljbjfkapdkoienihi'],
  ['Loom', 'chrome', 'liecbddmkiiihnedobmlmillhodjkdmb'],
  ['Zoom', 'chrome', 'kgjfgplpablkjnlkjmjdecgdpfankdle'],
  ['Google Translate', 'chrome', 'aapbdbdomjkkjkaonfhkkikfgjllcleb'],
  ['Google Docs Offline', 'chrome', 'ghbmnnjooekpmoecnnnilnnbdlolhkhi'],
  ['Urban VPN', 'chrome', 'eppiocemhmnlbhjplcgkofciiegomcon'],
  ['MetaMask', 'chrome', 'nkbihfbeogaeaoehlefnkodbefgpgknn'],
  ['ColorZilla', 'chrome', 'bhlhnicpbhignbdhedgjhgdocnmhomnp'],
  ['Wappalyzer', 'chrome', 'gppongmhjkpfnbhagpmjfkannfbllamg'],
  ['uBlock Origin', 'firefox', 'uBlock0@raymondhill.net'],
  ['Privacy Badger', 'firefox', 'jid1-MnnxcxisBPnSXQ@jetpack'],
];

/** The store shows no user count for these. */
const NO_COUNT = new Set(['Google Docs Offline']);

describe('popular extensions', () => {
  it.each(POPULAR)('%s gives a complete report', async (name, store, id) => {
    const lookup = await currentRelease(store, id);
    if (lookup.status !== 'ok') throw new Error('not in the store');
    const { release } = lookup;
    const [bytes, libraries, list, listing] = await Promise.all([
      downloadPackage(store, release.download, release.sha256),
      libraryDb(),
      badList(),
      release.listing ?? fetchListing(store, release.id),
    ]);
    const report = await analyse({ bytes, store, id: release.id, libraries, badList: list, listing });
    expect(report.package).not.toBeNull();
    for (const axis of ['reach', 'code'] as const) expect(report.axes[axis]).toMatchObject({ status: 'scored', gaps: [] });
    expect(report.axes.reputation.gaps).toEqual(store === 'firefox' ? [LIST_GAPS.firefox] : []);
    expect(report.listing).toMatchObject({ users: NO_COUNT.has(name) ? null : expect.any(Number), rating: expect.any(Number), updated: expect.any(String) });
    // The store shows only the website for some publishers. A page label is never a name.
    expect(report.listing?.publisher.name ?? report.listing?.publisher.website).toBeTruthy();
    expect(['Email', 'Website', 'Phone']).not.toContain(report.listing?.publisher.name);
  });
});
