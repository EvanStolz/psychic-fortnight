import { describe, expect, it } from 'vitest';
import { crx, zip } from './__fixtures__/build';
import type { AnalyseInput } from './analyse';
import { analyse, begin } from './analyse';
import { MAX_SCRIPT_BYTES } from './code';
import type { LibraryDb } from './libs';
import { parseRetire } from './libs';
import { parseMalExt } from './lists';
import type { Readings } from './reading';

const database = (below: string): LibraryDb =>
  parseRetire({ jquery: { extractors: { filecontent: ['/\\*!? jQuery v(§§version§§)'] }, vulnerabilities: [{ below, severity: 'medium', identifiers: { summary: 'XSS' } }] } });
const listed = (id: string) => parseMalExt(`extension_id,name,reason,source,insert_date_fmt,blocklist,store,version,sha256\n${id},x,Malware,s,d,,c,1,\n`);
const files = {
  'manifest.json': JSON.stringify({ manifest_version: 3, name: '__MSG_n__', default_locale: 'en', version: '1.2', permissions: ['cookies'], host_permissions: ['<all_urls>'], icons: { 48: 'i.png' } }),
  '_locales/en/messages.json': '{"n":{"message":"Tester"}}',
  'i.png': new Uint8Array([137, 80, 78, 71]),
  'a.js': '/*! jQuery v3.4.1 */ eval(x); fetch("https://api.example.com/v1");',
  'b.js': 'rule({ header: "X-Frame-Options", operation: "remove" })',
};

/** Keeps what it is given as JSON, as the real cache does. */
function memory(name: string | null) {
  const kept = new Map<string, string>();
  const readings: Readings = {
    database: name,
    get: async (key) => (kept.has(key) ? JSON.parse(kept.get(key)!) : null),
    set: (key, value) => void kept.set(key, JSON.stringify(value)),
  };
  return { kept, readings };
}

async function input(more: Partial<AnalyseInput> = {}): Promise<AnalyseInput> {
  const { bytes, id } = await crx(files);
  return { bytes, id, store: 'chrome', libraries: database('3.5.0'), badList: parseMalExt('extension_id,name,reason,source,insert_date_fmt,blocklist,store,version,sha256\nzzzz,x,Malware,s,d,,c,1,\n'), listing: { status: 'none' }, now: new Date(0), ...more };
}

describe('the first results', () => {
  it('hold everything but the code, and never call it clean', async () => {
    const asked = await input();
    const { early, ready, finish } = await begin(asked);
    expect(ready).toBe(false);
    const full = await finish();
    expect(early).toMatchObject({ pending: true, snapshot: null, facts: null, axes: { code: { status: 'not-analysed', tier: null, share: null } } });
    expect(early.axes.reach).toEqual(full.axes.reach);
    expect(early.axes.reputation).toEqual(full.axes.reputation);
    expect(early.package).toEqual({ ...full.package, scripts: 0 });
    expect(early.package).toMatchObject({ name: 'Tester', files: 5, icon: 'data:image/png;base64,iVBORw==' });
    expect(full.pending).toBeUndefined();
    expect(full.hardFails.map((f) => f.rule)).toEqual(['strips-headers']);
  });

  it('already say when the malware list names it', async () => {
    const asked = await input();
    const { early } = await begin({ ...asked, badList: listed(asked.id!) });
    expect(early.hardFails.map((f) => f.rule)).toEqual(['malware']);
  });

  it('come before a script that cannot be unpacked is reached', async () => {
    const bytes = zip(files);
    const at = new TextDecoder('latin1').decode(bytes).indexOf('b.js') + 4;
    bytes.fill(0xff, at, at + 20);
    const { early, finish } = await begin({ ...(await input()), bytes, id: null, store: null });
    expect(early.package?.name).toBe('Tester');
    await expect(finish()).rejects.toThrow('could not be unzipped');
  });
});

describe('a kept reading', () => {
  it('gives the same report without reading the code again', async () => {
    const { kept, readings } = memory('one');
    const asked = await input({ readings });
    const first = await analyse(asked);
    expect(kept.size).toBe(2);
    let unpacked = 0;
    const { ready, finish } = await begin({ ...asked, inflate: (_, size) => ((unpacked += size), null) });
    expect(ready).toBe(true);
    const second = await finish();
    expect(second).toEqual(first);
    expect(first).toEqual(await analyse({ ...asked, readings: undefined }));
    // Only the manifest, its messages and the icon.
    expect(unpacked).toBeLessThan(files['manifest.json'].length + 60);
  });

  it('still checks the malware list and the listing every time', async () => {
    const { readings } = memory('one');
    const asked = await input({ readings });
    expect((await analyse(asked)).hardFails.map((f) => f.rule)).toEqual(['strips-headers']);
    const later = await analyse({ ...asked, badList: listed(asked.id!), listing: { status: 'gone' } });
    expect(later.hardFails.map((f) => f.rule)).toEqual(['strips-headers', 'malware']);
    expect(later.axes.reputation.findings.map((f) => f.rule)).toContain('gone');
  });

  it('matches libraries again when their database changes', async () => {
    const { kept, readings } = memory('one');
    const asked = await input({ readings });
    const has = (r: Awaited<ReturnType<typeof analyse>>) => r.axes.code.findings.some((f) => f.rule.startsWith('lib:'));
    expect(has(await analyse(asked))).toBe(true);
    expect(has(await analyse({ ...asked, libraries: database('3.0.0'), readings: { ...readings, database: 'two' } }))).toBe(false);
    expect(kept.size).toBe(3);
  });

  it('never hides that the library check did not run', async () => {
    const { kept, readings } = memory(null);
    const r = await analyse(await input({ libraries: null, readings }));
    expect(r.axes.code.gaps).toContain('Library check did not run');
    expect(kept.size).toBe(1);
  });

  it('is not kept when a script could not be read, which may have been a passing fault', async () => {
    const { kept, readings } = memory('one');
    const { bytes, id } = await crx({ ...files, 'c.js': 'eval(' });
    const asked = await input({ bytes, id, readings });
    expect((await analyse(asked)).axes.code.gaps).toEqual(['1 script could not be read: c.js']);
    expect([...kept.keys()].filter((key) => key.startsWith('code:'))).toEqual([]);
    const large = await crx({ ...files, 'c.js': new Uint8Array(MAX_SCRIPT_BYTES + 1).fill(32) });
    await analyse({ ...asked, bytes: large.bytes, id: large.id });
    expect([...kept.keys()].filter((key) => key.startsWith('code:'))).toHaveLength(1);
  });

  it('is kept by the package, with no ID or name in the key', async () => {
    const { kept, readings } = memory('one');
    const asked = await input({ readings });
    await analyse(asked);
    for (const key of kept.keys()) expect(key).toMatch(/^(code|libraries):[0-9a-f]{64}:\w+$/);
    expect([...kept].join()).not.toContain(asked.id!);
    const other = await crx({ ...files, 'b.js': '1' });
    expect((await analyse({ ...asked, bytes: other.bytes, id: other.id })).hardFails).toEqual([]);
  });
});
