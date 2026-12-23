import { describe, expect, it } from 'vitest';
import { zip } from './__fixtures__/build';
import { analyse } from './analyse';
import { addDomains, domainOf, registeredDomain } from './domains';
import type { Snapshot } from './snapshot';
import { MAX_LIST, readSnapshot } from './snapshot';

async function snap(manifest: object, files: Record<string, string>): Promise<Snapshot> {
  const bytes = zip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'T', version: '1', ...manifest }), ...files });
  const r = await analyse({ bytes, store: null, id: null, libraries: [], badList: null, listing: { status: 'none' } });
  if (!r.snapshot) throw new Error('no snapshot');
  return r.snapshot;
}

const named = (source: string) => {
  const out = new Set<string>();
  addDomains(source, out);
  return [...out];
};

describe('domains', () => {
  it('shortens hosts to the registered part', () => {
    expect(registeredDomain('Api.Example.com')).toBe('example.com');
    expect(registeredDomain('a.b.example.co.uk')).toBe('example.co.uk');
    expect(registeredDomain('evil.workers.dev')).toBe('evil.workers.dev');
    expect(domainOf('https://www.example.com/x')).toBe('example.com');
    expect(domainOf('not a url')).toBeNull();
  });

  it('reads quoted addresses, not comments or addresses built while running', () => {
    expect(named('fetch("https://api.a.example/x"); new WebSocket(`wss://b.example`); x = "https:\\/\\/c.example\\/p"')).toEqual(['a.example', 'b.example', 'c.example']);
    expect(named('// see https://docs.example/x\nfetch("https://" + host); fetch(`https://${host}/x`); fetch("https://api.exa" + rest); "http://127.0.0.1"')).toEqual(['api.exa']);
  });
});

describe('snapshot', () => {
  it('holds the facts to compare later', async () => {
    const s = await snap(
      { permissions: ['tabs', 'storage'], optional_permissions: ['cookies'], host_permissions: ['https://*.b.example/*', 'https://a.example/*'] },
      { 'a.js': 'fetch("https://api.c.example")', 'b.css': 'x' },
    );
    expect(s).toMatchObject({
      name: 'T', version: '1', permissions: ['storage', 'tabs'], optional: ['cookies'], hosts: ['a.example', 'b.example'], domains: ['c.example'],
      points: { reach: 18, code: 0, reputation: null },
      findings: [['perm:cookies:optional', 8], ['perm:tabs', 5], ['host:some', 5]], hardFails: [], scriptBytes: 30, listing: null, cut: {},
    });
    expect((await snap({ content_scripts: [{ matches: ['<all_urls>'] }] }, {})).hosts).toEqual(['*']);
  });

  it('changes its script hash with a body or a path, and nothing else', async () => {
    const hash = async (files: Record<string, string>) => (await snap({}, files)).scriptsHash;
    const one = await hash({ 'a.js': '1', 'b.js': '2' });
    expect(await hash({ 'b.js': '2', 'a.js': '1', 'c.css': 'x' })).toBe(one);
    expect(await hash({ 'a.js': '1', 'b.js': '3' })).not.toBe(one);
    expect(await hash({ 'a.js': '1', 'c.js': '2' })).not.toBe(one);
  });

  it('stays small however much a package lists', async () => {
    const many = Array.from({ length: 5000 }, (_, i) => `https://site-with-a-long-name-${i}.example/*`);
    const s = await snap({ host_permissions: many, permissions: many.map((_, i) => `made-up-permission-${i}`) }, { 'a.js': many.map((m) => `"${m}"`).join(';') });
    expect(s.hosts).toHaveLength(MAX_LIST);
    expect(Object.keys(s.cut).sort()).toEqual(['domains', 'hosts', 'permissions']);
    expect(JSON.stringify(s).length).toBeLessThan(20_000);
  });

  it('reads itself back from a file, and refuses anything malformed', async () => {
    const s = await snap({ permissions: ['tabs'] }, { 'a.js': 'fetch("https://a.example")' });
    const raw = (): Record<string, unknown> => JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
    expect(readSnapshot(raw())).toEqual(s);
    const bad: Record<string, unknown>[] = [{ v: 2 }, { domains: 'x' }, { domains: [1] }, { findings: [['a']] }, { points: null }, { scriptBytes: -1 }, { listing: { publisher: 1 } }, { cut: { hosts: 5 } }, { hosts: Array(MAX_LIST + 1).fill('a') }];
    for (const over of bad) expect(readSnapshot({ ...raw(), ...over })).toBeNull();
    expect(readSnapshot(null)).toBeNull();
    const listing = { email: null, website: null, privacyPolicy: null };
    expect(readSnapshot({ ...raw(), listing: { ...listing, publisher: 'Email' } })?.listing?.publisher).toBeNull();
    expect(readSnapshot({ ...raw(), listing: { ...listing, publisher: 'Co' } })?.listing?.publisher).toBe('Co');
  });
});
