import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/update/route';
import { parseTargets } from '@/lib/engine/input';
import { checkList, currentBulk } from './bulk';

// A small company's worth of extensions, two of them no longer in any store. The whole list has to finish inside the
// host's limit of 120 requests a minute.
const LIST = `Extension ID
ddkjiahejlhfcafbddmgiahcphecmpfh, kbfnbcaeplbcioakkpcpgfkobkghlhen, nngceckbapebfimnlniiiahkandclblb
hdokiejnpimakedhajhdlcegeplioahd, aeblfdkhhhdcdjpifhhbdiojplfjncoa, gighmmpiobklfepjocnamgkkbiglidom
bmnlcjabgnpnenekpadlanbbkooimhnj, dhdgffkkebhmkfjojejmpbldmpobfkfo, fmkadmapgofadopljbjfkapdkoienihi
liecbddmkiiihnedobmlmillhodjkdmb, kgjfgplpablkjnlkjmjdecgdpfankdle, aapbdbdomjkkjkaonfhkkikfgjllcleb
ghbmnnjooekpmoecnnnilnnbdlolhkhi, eppiocemhmnlbhjplcgkofciiegomcon, bhlhnicpbhignbdhedgjhgdocnmhomnp
gppongmhjkpfnbhagpmjfkannfbllamg, eimadpbcbfnmbkopoojfekhnkhdbieeh, efaidnbmnnnibpcajpcglclefindmkaj
gbkeegbaiigmenfmjfclcdgdpimamgkj, odfafepnkmbhccpbejgmiehpchacaeak, cfhdojbkjhnklbpkdaibdccddilifddb
nkbihfbeogaeaoehlefnkodbefgpgknn, lpcaedmchfhocbbapmcbpinfpgnhiddi, jldhpllghnbhlbpcmnajkpdmadaolakh
https://microsoftedge.microsoft.com/addons/detail/ifoakfbpdcdoeenechcleahebpibofpc
https://addons.mozilla.org/firefox/addon/privacy-badger17/
https://addons.mozilla.org/firefox/addon/ublock-origin/
${'a'.repeat(32)}
${'b'.repeat(32)}
${'c'.repeat(32)}`;

const real = globalThis.fetch;
afterEach(() => vi.unstubAllGlobals());

it('finishes 30 extensions well inside the request limit', async () => {
  let requests = 0;
  vi.stubGlobal('fetch', (url: string | URL | Request, init?: RequestInit) => {
    if (url !== '/api/update') return real(url, init);
    requests++;
    return POST(new NextRequest('https://app.example/api/update', { method: 'POST', body: String(init?.body) }));
  });
  const { targets } = parseTargets(LIST);
  expect(targets).toHaveLength(30);
  await checkList(targets);
  expect(currentBulk().items.filter((i) => i.outcome?.kind === 'failed')).toEqual([]);
  const kinds = currentBulk().items.map((i) => i.outcome?.kind);
  expect(kinds.filter((k) => k === 'report')).toHaveLength(27);
  expect(kinds.filter((k) => k === 'gone')).toHaveLength(3);
  expect(requests).toBeLessThan(60);
});
