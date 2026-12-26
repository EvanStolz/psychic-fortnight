// What the app promises, each one attacked. docs/PROMISES.md lists them all and says where the rest are held.

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crx, zip } from '@/lib/engine/__fixtures__/build';
import type { AnalyseInput } from '@/lib/engine/analyse';
import { analyse } from '@/lib/engine/analyse';
import { MAX_SCRIPT_BYTES } from '@/lib/engine/code';
import { NO_LIBRARIES, parseRetire, RETIRE_URL } from '@/lib/engine/libs';
import { MALEXT_URL, parseMalExt } from '@/lib/engine/lists';
import { checkReputation, LIST_GAPS } from '@/lib/engine/reputation';
import type { Listing, Report } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { afterSaving, checkEntry, entryOf, fromReport, standingOf } from './ui/compare';
import { listLine, summaryLine } from './ui/format';
import { load, parseListFile, serialise } from './ui/list';
import { gapsOf } from './ui/rows';

const ID = 'eimadpbcbfnmbkopoojfekhnkhdbieeh';
const VISITOR = '203.0.113.77';
const HEADER = 'extension_id,name,reason,source,insert_date_fmt,blocklist,store,version,sha256\n';
const LIST = `${HEADER}${'p'.repeat(32)},x,Malware,s,d,,Google Chrome,1,\n`;
const RETIRE = { jquery: { extractors: { filecontent: ['jQuery v(§§version§§)'] }, vulnerabilities: [{ below: '9', severity: 'high' }] } };
const listing: Listing = {
  url: 'https://x', name: 'T', users: 10, rating: 4, ratingCount: 2, updated: '2026-01-01', featured: false, privacyPolicy: 'https://p', hasPrivacyPolicy: true,
  publisher: { name: 'Co', website: 'https://co.example', email: 'a@co.example', trader: true },
};
const base = { manifest_version: 3, name: 'T', version: '1' };

/** A check where everything runs, unless `over` takes something away. */
const check = (manifest: object = {}, files: Record<string, string | Uint8Array> = {}, over: Partial<AnalyseInput> = {}): Promise<Report> =>
  analyse({ bytes: zip({ 'manifest.json': JSON.stringify({ ...base, ...manifest }), ...files }), store: null, id: ID, libraries: parseRetire(RETIRE), badList: parseMalExt(LIST), listing: { status: 'ok', listing }, ...over });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a check that could not run never counts as a pass', () => {
  const script = (js: string[]) => ({ content_scripts: [{ matches: ['https://a.example/*'], js }] });
  const missing: Record<string, [gap: string | RegExp, run: () => Promise<Report>]> = {
    'the malware list did not load': [LIST_GAPS.down, () => check({}, {}, { badList: null })],
    'the malware list has no Firefox add-ons': [LIST_GAPS.firefox, () => check({}, {}, { store: 'firefox', id: 'a@b.example' })],
    'the file has no ID to look up': [LIST_GAPS.noId, () => check({}, {}, { id: null })],
    'the listing did not load': [/^Store listing did not load/, () => check({}, {}, { listing: { status: 'error', reason: 'x' } })],
    'no store lists it': [/^Not listed/, () => check({}, {}, { listing: { status: 'none' } })],
    'the library database did not load': [NO_LIBRARIES, () => check({}, {}, { libraries: null })],
    'a script is too large': [/too large/, () => check({}, { 'a.js': new Uint8Array(MAX_SCRIPT_BYTES + 1).fill(32) })],
    'a script does not parse': [/could not be read: a\.js/, () => check({}, { 'a.js': 'eval(' })],
    'a content script has another ending': [/not read: a\.txt/, () => check(script(['a.txt']), { 'a.txt': 'eval(x)' })],
    'a background script has another ending': [/not read: a\.ts/, () => check({ background: { scripts: ['a.ts'] } }, { 'a.ts': 'eval(x)' })],
    'a service worker has another ending': [/not read: sw/, () => check({ background: { service_worker: 'sw' } }, { sw: 'eval(x)' })],
    'a rule file is missing': [/rule file/, () => check({ declarative_net_request: { rule_resources: [{ path: 'r.json' }] } })],
    'a path leaves the package': [/unsafe path/, () => check({}, { '../a.js': 'eval(x)' })],
    'a permission is unknown': [/newThing/, () => check({ permissions: ['newThing'] })],
    'an unknown permission has settings': [/fileSystem/, () => check({ permissions: [{ fileSystem: ['write'] }] })],
    'an unknown permission is optional': [/newThing/, () => check({ optional_permissions: ['newThing'] })],
  };

  it('starts from a check with nothing missing', async () => {
    const report = await check(script(['a.js', 'b.mjs', 'c.cjs']), { 'a.js': '1', 'b.mjs': '1', 'c.cjs': '1' });
    expect(gapsOf(report)).toEqual([]);
    expect(summaryLine(report)).toMatch(/no warning signs$/);
    expect(listLine(report)).toBe('Not on any');
  });

  it.each(Object.keys(missing))('says so when %s', async (name) => {
    const [gap, run] = missing[name]!;
    const report = await run();
    expect(gapsOf(report)).toContainEqual(expect.stringMatching(gap));
    expect(Object.values(report.axes).filter((a) => a.gaps.length > 0).every((a) => a.status === 'partial' || (a.status === 'not-analysed' && a.tier === null && a.share === null))).toBe(true);
    expect(summaryLine(report)).toMatch(/not analysed|partly analysed|unknown permission/);
    if (Object.values(LIST_GAPS).includes(String(gap))) expect(listLine(report)).toBe('Not analysed');
  });

  it('names a script it did not read again on a new version, whose text may have changed', async () => {
    const files = { 'a.txt': 'eval(x)' };
    const old = { ...(await check(script(['a.txt']), files)), store: 'chrome' as const };
    const saved = entryOf(old, null)!;
    expect(afterSaving(old)).toEqual({ kind: 'same' });
    expect(standingOf(fromReport(saved, old))).toBe('quiet');
    expect(standingOf(fromReport(saved, { ...(await check({ ...script(['a.txt']), version: '2' }, files)), store: 'chrome' }))).toBe('unknown');
  });

  it('gives no reputation when neither the list nor a listing was read', async () => {
    const { reputation } = (await check({}, {}, { id: null, listing: { status: 'none' } })).axes;
    expect(reputation).toMatchObject({ status: 'not-analysed', tier: null, share: null });
  });

  it('asks the malware list about Firefox once it holds an add-on', () => {
    const list = parseMalExt(`${LIST}bad@addon.example,x,Malware,s,d,,Firefox,1,\n`);
    expect(checkReputation(list, 'a@b.example', null, { status: 'ok', listing }).gaps).toEqual([]);
    expect(checkReputation(list, 'Bad@addon.example', null, { status: 'ok', listing }).hardFails).toHaveLength(1);
  });

  it('still flags a file without an ID by its hash', async () => {
    const { package: pkg } = await check({}, {}, { id: null });
    const report = await check({}, {}, { id: null, badList: parseMalExt(`${LIST}${'o'.repeat(32)},x,Malware,s,d,,c,1,${pkg!.sha256}\n`) });
    expect(report.hardFails.map((f) => f.rule)).toEqual(['malware']);
    expect(gapsOf(report)).toEqual([]);
  });

  it('refuses a malware list with a quote left open, which would hide every row after it', () => {
    expect(() => parseMalExt(`${HEADER}${'a'.repeat(32)},"x,Adware,s,d,,c,1,\n${'b'.repeat(32)},x,Malware,s,d,,c,1,\n`)).toThrow('inside a quote');
  });

  it('finds libraries in every kind of script', async () => {
    for (const path of ['a.js', 'a.mjs', 'a.cjs']) expect((await check({}, { [path]: '/* jQuery v1.2.3 */' })).axes.code.findings.map((f) => f.rule)).toEqual(['lib:jquery@1.2.3']);
  });

  it('never files a saved extension under nothing new when a check did not run', async () => {
    const saved = entryOf({ ...(await check()), store: 'chrome' }, null)!;
    const answer = (gaps: string[]): UpdateResult => ({ status: 'same', listing, findings: [], hardFails: [], gaps });
    expect(standingOf(await checkEntry(saved, async () => answer([])))).toBe('quiet');
    for (const gap of [LIST_GAPS.down, 'Store listing did not load: x']) expect(standingOf(await checkEntry(saved, async () => answer([gap])))).toBe('unknown');
    // The same is true every time, and the report says it. It cannot hide a change.
    expect(standingOf(await checkEntry(saved, async () => answer([LIST_GAPS.firefox])))).toBe('quiet');
  });
});

describe('an answer we do not understand never counts as "gone from the store"', () => {
  const answers: Record<string, () => Response> = {
    'a page about traffic': () => new Response('<html><title>Sorry</title>Unusual traffic</html>'),
    'a firewall': () => new Response('Forbidden', { status: 403 }),
    'an empty answer': () => new Response(''),
    'other JSON': () => Response.json({ error: 'busy' }),
    'another extension': () => new Response(`<gupdate><app appid="${'b'.repeat(32)}" status="error-unknownApplication"/></gupdate>`),
    'a fault inside the store': () => new Response(`<gupdate><app appid="${ID}" status="error-internal"/></gupdate>`),
    'half an answer': () => new Response(`<gupdate><app appid="${ID}" status="ok"><updatecheck status="ok" version="1"/></app></gupdate>`),
  };
  it.each(Object.keys(answers))('%s', async (name) => {
    vi.stubGlobal('fetch', async () => answers[name]!());
    const { currentRelease, fetchListing } = await import('@/lib/server/stores');
    for (const [store, id] of [['chrome', ID], ['edge', ID], ['firefox', 'a@b.example']] as const) {
      await expect(currentRelease(store, id)).rejects.toThrow();
      expect(await fetchListing(store, id)).toMatchObject({ status: 'error' });
    }
  });

  it('knows the ways each store says it is gone', async () => {
    const { currentRelease, fetchListing } = await import('@/lib/server/stores');
    const says = async (store: 'chrome' | 'edge' | 'firefox', res: () => Response) => {
      vi.stubGlobal('fetch', async () => res());
      return store;
    };
    for (const status of ['status="error-unknownApplication"/>', 'status="ok"><updatecheck _malware="true" status="noupdate"/></app>']) {
      expect(await currentRelease(await says('chrome', () => new Response(`<gupdate><app appid="${ID}" ${status}</gupdate>`)), ID)).toEqual({ status: 'gone' });
    }
    expect(await fetchListing(await says('chrome', () => new Response(`<title>Chrome Web Store</title><a href="/detail/empty-title/${ID}">`)), ID)).toEqual({ status: 'gone' });
    expect(await currentRelease(await says('edge', () => new Response('', { status: 404 })), ID)).toEqual({ status: 'gone' });
    expect(await currentRelease(await says('firefox', () => Response.json({ is_disabled_by_developer: false, is_disabled_by_mozilla: true }, { status: 401 })), 'a@b.example')).toEqual({ status: 'gone' });
  });
});

describe('nobody can see who checked what', () => {
  let logged: string[] = [];
  let asked: string[] = [];

  /** Every store and list, with `broken` standing in for whatever goes wrong. */
  async function pretend(broken?: () => Response | Promise<Response>) {
    const pkg = await crx({ 'manifest.json': JSON.stringify(base), 'a.js': 'eval(x)' });
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      asked.push(`${url} ${JSON.stringify(init?.headers ?? {})} ${String(init?.body ?? '')}`);
      if (broken) return broken();
      if (String(url) === RETIRE_URL) return Response.json(RETIRE);
      if (String(url) === MALEXT_URL) return new Response(LIST);
      if (String(url).includes('/update2/')) return new Response(`<app appid="${pkg.id}" status="ok"><updatecheck codebase="https://clients2.googleusercontent.com/a.crx" status="ok" version="1"/></app>`);
      return String(url).endsWith('a.crx') ? new Response(new Uint8Array(pkg.bytes)) : new Response(`<title>Chrome Web Store</title>${pkg.id}`);
    });
    return pkg.id;
  }

  beforeEach(() => {
    logged = [];
    asked = [];
    vi.resetModules();
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')));
  });

  /** Asks every route about one extension, as a browser would. */
  async function askAll(id: string): Promise<string[]> {
    const headers = { 'x-forwarded-for': VISITOR, 'x-real-ip': VISITOR, 'user-agent': 'Visitor/1.0', cookie: 'who=visitor' };
    const site = 'https://app.example/api';
    const [check, update, listed, report] = await Promise.all([import('@/app/api/check/route'), import('@/app/api/update/route'), import('@/app/api/listing/[store]/[id]/route'), import('@/app/api/analysis/[store]/[id]/[version]/route')]);
    const get = (path: string) => new NextRequest(`${site}${path}`, { headers });
    const params = { store: 'chrome', id, version: '1' };
    const answers = [
      await check.GET(get(`/check?q=${id}`)),
      await update.POST(new NextRequest(`${site}/update`, { method: 'POST', headers, body: JSON.stringify(params) })),
      await update.POST(new NextRequest(`${site}/update`, { method: 'POST', headers, body: JSON.stringify({ ...params, full: true }) })),
      await listed.GET(get(`/listing/chrome/${id}`), { params: Promise.resolve(params) }),
      await report.GET(get(`/analysis/chrome/${id}/1`), { params: Promise.resolve(params) }),
    ];
    return Promise.all(answers.map(async (res) => `${JSON.stringify([...res.headers])} ${await res.text()}`));
  }

  it('logs nothing when all goes well, and keeps the visitor to itself', async () => {
    const answers = await askAll(await pretend());
    expect(logged).toEqual([]);
    expect(asked.length).toBeGreaterThan(5);
    for (const said of [...asked, ...answers]) for (const secret of [VISITOR, 'Visitor/1.0', 'who=visitor', 'set-cookie']) expect(said).not.toContain(secret);
  });

  it.each<[string, () => Response | Promise<Response>]>([
    ['a store that is down', () => new Response(ID, { status: 500 })],
    ['a connection that names the address', () => Promise.reject(new TypeError(`Failed to parse URL from https://x/${ID}`))],
    ['an answer that is not one', () => new Response(`{"${ID}`)],
  ])('never logs the extension or the visitor: %s', async (_, broken) => {
    await pretend(broken);
    await askAll(ID);
    for (const line of logged) for (const secret of [ID, VISITOR]) expect(line).not.toContain(secret);
  });

  it('says where our own code failed, and not what it was reading', async () => {
    const { fromError } = await import('@/lib/server/http');
    fromError(new SyntaxError(`Unexpected token, "${ID}" is not valid JSON`));
    fromError(new TypeError(`${ID}\n    at ${ID} (${ID}:1:1)`));
    fromError(ID);
    expect(logged).toHaveLength(3);
    expect(logged.join()).not.toContain(ID);
    expect(logged[0]).toMatch(/^Unexpected SyntaxError at .*promises\.test\.ts:\d+/);
  });
});

describe('ratings, user counts and badges never score', () => {
  it.each<Partial<Listing>>([{ users: null }, { users: 0 }, { users: 1e8 }, { rating: 1 }, { rating: null, ratingCount: null }, { featured: true }, { updated: '2001-01-01' }])('%o', async (over) => {
    const { axes, hardFails } = await check({ permissions: ['cookies'] }, { 'a.js': 'eval(x)' });
    const other = await check({ permissions: ['cookies'] }, { 'a.js': 'eval(x)' }, { listing: { status: 'ok', listing: { ...listing, ...over } } });
    expect([other.axes, other.hardFails]).toEqual([axes, hardFails]);
  });

  it('and neither does its kind', async () => {
    const of = async (name: string) => (await check({ name, permissions: ['cookies'] })).axes;
    expect(await of('Password manager')).toEqual(await of('T'));
  });
});

it('never runs a package\'s code', async () => {
  const ran = 'globalThis.ranFromPackage = true;';
  await check(
    { background: { service_worker: 'a.js' }, icons: { 48: 'i.svg' } },
    { 'a.js': `${ran} (() => { ${ran} })(); eval(${JSON.stringify(ran)}); new Function(${JSON.stringify(ran)})();`, 'i.svg': `<svg onload="${ran}"><script>${ran}</script></svg>` },
  );
  expect('ranFromPackage' in globalThis).toBe(false);
});

describe('what is saved in the library can be read again', () => {
  const gecko = (id: unknown) => ({ browser_specific_settings: { gecko: { id } } });
  const odd: Record<string, [object, Record<string, string>?]> = {
    'an icon of no size': [{ icons: { 48: 'i.png' } }, { 'i.png': '' }],
    'a long name and version': [{ name: 'x'.repeat(5000), version: '1'.repeat(5000) }],
    'many permissions and sites': [{ permissions: Array.from({ length: 400 }, (_, i) => `p${i}`), host_permissions: Array.from({ length: 400 }, (_, i) => `https://${'a'.repeat(300)}${i}.example/*`) }],
    'odd text': [{ name: '"\n<b>\0\u2028', version: '1\n2', permissions: ['\0', '"'] }],
  };
  it.each(Object.keys(odd))('%s', async (name) => {
    const [manifest, files] = odd[name]!;
    const report = await check(manifest, files);
    const entry = entryOf({ ...report, store: 'chrome' }, report.package!.icon)!;
    expect(parseListFile(serialise([entry]))).toEqual([entry]);
  });

  it('keeps the others when one saved entry cannot be read', async () => {
    const good = entryOf({ ...(await check()), store: 'chrome' }, null)!;
    const stored = serialise([{ ...good, id: 'not an ID!' }, { ...good, id: 'b'.repeat(32), icon: 'data:image/png;base64,' }, good]);
    vi.stubGlobal('window', { localStorage: { getItem: () => stored } });
    expect(load()).toEqual([{ ...good, id: 'b'.repeat(32) }, good]);
    // A file someone chose is taken whole or not at all.
    expect(() => parseListFile(stored)).toThrow('Entry 1');
  });

  it.each(['my add-on!', 'a b@c', '<b>@x', 'a|b@c', 'é@x', 'x'.repeat(500), `${'x'.repeat(500)}@y`, '', '@', 5, null])('takes no ID that Firefox would refuse: %s', async (id) => {
    expect((await check(gecko(id), {}, { id: null })).id).toBeNull();
  });

  it.each(['a@b.example', '{446900e4-71c2-419f-a6a7-df9c091e268b}', 'jid1-MnnxcxisBPnSXQ@jetpack', '@react-devtools'])('takes one it accepts: %s', async (id) => {
    const report = await check(gecko(id), {}, { id: null });
    const entry = entryOf(report, null)!;
    expect(parseListFile(serialise([entry]))).toEqual([entry]);
    expect(entry.id).toBe(id);
  });
});
