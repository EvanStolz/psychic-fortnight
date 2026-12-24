import { describe, expect, it } from 'vitest';
import { crx, zip } from './__fixtures__/build';
import { analyse } from './analyse';
import { MAX_SCRIPT_BYTES } from './code';
import { parseRetire } from './libs';
import { parseMalExt } from './lists';
import type { Listing } from './types';

const libraries = parseRetire({
  jquery: {
    extractors: { filecontent: ['/\\*!? jQuery v(§§version§§)'] },
    vulnerabilities: [{ below: '3.5.0', severity: 'medium', identifiers: { summary: 'XSS' } }],
  },
});
const header = 'extension_id,name,reason,source,insert_date_fmt,blocklist,store,version,sha256\n';
const listing: Listing = {
  url: 'https://x', name: 'T', users: 10, rating: 4, ratingCount: 2, updated: '2026-01-01', featured: false,
  privacyPolicy: 'https://p', hasPrivacyPolicy: true,
  publisher: { name: 'Co', website: 'https://co.example', email: 'a@co.example', trader: true },
};
const manifest = JSON.stringify({ manifest_version: 3, name: 'T', version: '1.2', permissions: ['storage'], icons: { 48: 'i.png' } });

describe('analyse', () => {
  it('reports a clean signed package from the store', async () => {
    const pkg = await crx({ 'manifest.json': manifest, 'i.png': new Uint8Array([137, 80, 78, 71]), 'bg.js': 'chrome.storage.local.get()' });
    const r = await analyse({
      bytes: pkg.bytes, store: 'chrome', id: pkg.id, libraries, badList: parseMalExt(`${header}zzzz,x,Malware,s,d,,c,1,\n`),
      listing: { status: 'ok', listing }, now: new Date(0),
    });
    expect(r).toMatchObject({
      id: pkg.id,
      signature: { status: 'verified' },
      package: { name: 'T', version: '1.2', manifestVersion: 3, files: 3, icon: 'data:image/png;base64,iVBORw==' },
      analysedAt: '1970-01-01T00:00:00.000Z',
      listing,
    });
  });

  it('flags a package whose signature or ID does not match', async () => {
    const tampered = await crx({ 'manifest.json': manifest }, { tamper: true });
    const bad = await analyse({ bytes: tampered.bytes, store: 'chrome', id: tampered.id, libraries, badList: null, listing: { status: 'none' } });
    expect(bad).toMatchObject({ package: null, hardFails: [{ rule: 'signature' }], axes: { code: { status: 'not-analysed', tier: null } } });
    const other = await crx({ 'manifest.json': manifest });
    const r = await analyse({ bytes: other.bytes, store: 'chrome', id: 'a'.repeat(32), libraries, badList: null, listing: { status: 'none' } });
    expect(r.hardFails[0]?.rule).toBe('signature');
    expect(r.signature?.detail).toContain(`not ${'a'.repeat(32)}`);
  });

  it.each(['chrome', 'edge'] as const)('flags a plain zip sent in place of a signed %s package', async (store) => {
    const r = await analyse({ bytes: zip({ 'manifest.json': manifest }), store, id: 'a'.repeat(32), libraries, badList: null, listing: { status: 'none' } });
    expect(r).toMatchObject({ package: { name: 'T' }, signature: { status: 'failed' }, hardFails: [{ rule: 'signature' }] });
  });

  it('lists facts without scoring them', async () => {
    const host = { manifest_version: 3, name: 'T', version: '1', host_permissions: ['https://github.com/*'] };
    const run = (js: string) => analyse({ bytes: zip({ 'manifest.json': JSON.stringify(host), 'a.js': js }), store: null, id: null, libraries, badList: null, listing: { status: 'none' } });
    const r = await run('fetch("https://api.mixpanel.com/track"); fetch("https://a.example/config.json")');
    expect(r.facts).toEqual({ work: ['GitHub'], ai: [], usage: ['Mixpanel'], errors: [], settings: ['a.example/config.json'], tooLarge: 0 });
    expect(r.axes.code.points).toBe(0);
    expect(r.axes.reach.points).toBe((await run('1')).axes.reach.points);
    expect((await run(' '.repeat(MAX_SCRIPT_BYTES + 1))).facts?.tooLarge).toBe(1);
  });

  it('finds code past the size the archive gives, which Chrome runs', async () => {
    const bytes = zip({ 'manifest.json': manifest, 'a.js': `${'quiet();\n'.repeat(500)}eval(name)` });
    const run = () => analyse({ bytes, store: null, id: null, libraries, badList: null, listing: { status: 'none' }, now: new Date(0) });
    const honest = await run();
    const view = new DataView(bytes.buffer);
    // The directory entry of a.js is the last one. It gives the unpacked size 24 bytes in.
    let entry = bytes.length - 28;
    while (view.getUint32(entry, true) !== 0x02014b50) entry--;
    view.setUint32(entry + 24, 9, true);
    const { axes } = await run();
    expect(axes.code.findings).not.toEqual([]);
    expect(axes.code).toEqual(honest.axes.code);
  });

  it('names checks that could not run', async () => {
    const bytes = zip({ 'manifest.json': manifest, 'a.js': '/*! jQuery v3.4.1 */' });
    const r = await analyse({ bytes, store: null, id: null, libraries: null, badList: null, listing: { status: 'none' } });
    expect(r.signature?.status).toBe('unsigned');
    expect(r.axes.reputation.status).toBe('not-analysed');
    expect(r.axes.code).toMatchObject({ status: 'partial', gaps: ['Library check did not run'] });
  });

  it('names permissions the rules do not know, and shows an SVG icon', async () => {
    const bytes = zip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'T', version: '1', permissions: ['newThing'], icons: { 48: 'i.svg' } }), 'i.svg': '<svg/>' });
    const r = await analyse({ bytes, store: null, id: null, libraries, badList: null, listing: { status: 'none' } });
    expect(r.axes.reach).toMatchObject({ status: 'partial', gaps: ['Unknown permission: newThing'] });
    expect(r.package?.icon).toBe('data:image/svg+xml;base64,PHN2Zy8+');
  });

  it('scores libraries and the malware list when they load', async () => {
    const pkg = await crx({ 'manifest.json': manifest, 'a.js': '/*! jQuery v3.4.1 */' });
    const r = await analyse({
      bytes: pkg.bytes, store: 'chrome', id: pkg.id, libraries,
      badList: parseMalExt(`${header}${pkg.id},T,Spyware,s,2026-01-01,,c,1,\n`), listing: { status: 'gone' },
    });
    expect(r.axes.code.findings[0]?.label).toBe('jquery 3.4.1');
    expect(r.axes.reputation.findings[0]?.label).toBe('Gone from the store');
    expect(r).toMatchObject({ hardFails: [{ label: 'On a known-malware list' }] });
  });

  it('reads a rule file whatever its type, and counts files it leaves packed', async () => {
    const rules = [{ id: 1, action: { type: 'modifyHeaders', responseHeaders: [{ header: 'Content-Security-Policy', operation: 'remove' }] }, condition: {} }];
    const bytes = zip({
      'manifest.json': JSON.stringify({ manifest_version: 3, name: 'T', version: '1', declarative_net_request: { rule_resources: [{ id: 'r', enabled: true, path: 'rules.map' }] } }),
      'rules.map': JSON.stringify(rules),
      'a.js.map': '{}',
    });
    const r = await analyse({ bytes, store: null, id: null, libraries, badList: null, listing: { status: 'none' } });
    expect(r.hardFails.map((f) => f.rule)).toEqual(['strips-headers']);
    expect(r.package?.files).toBe(3);
  });
});
