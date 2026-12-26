import { afterEach, describe, expect, it, vi } from 'vitest';
import { crx } from '@/lib/engine/__fixtures__/build';
import { RETIRE_URL } from '@/lib/engine/libs';
import { MALEXT_URL } from '@/lib/engine/lists';
import { analyseUpload } from './upload';

afterEach(() => vi.unstubAllGlobals());

const pack = async () => {
  const pkg = await crx({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'T', version: '1', permissions: ['cookies'] }), 'a.js': 'eval(x)' });
  return { id: pkg.id, file: new File([new Uint8Array(pkg.bytes)], 't.crx') };
};

describe('opening a file', () => {
  // The Privacy page tells people to try this.
  it('still gives a report with no connection, and says which checks did not run', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const { file } = await pack();
    const r = await analyseUpload(file);
    expect(r).toMatchObject({ store: null, listing: null, package: { name: 'T' }, signature: { status: 'verified' } });
    expect(r.axes.reach.findings.map((f) => f.rule)).toEqual(['perm:cookies']);
    expect(r.axes.code.findings.map((f) => f.rule)).toEqual(['built-code']);
    expect(r.axes.code.gaps).toEqual(['Library check did not run']);
    expect(r.axes.reputation).toMatchObject({ status: 'not-analysed', gaps: ['Malware list did not load', 'Store listing did not load: no connection'] });
  });

  it('asks only for its listing and the two public lists, and never sends the file', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(Response.json({ status: 'none' }));
    });
    const { id, file } = await pack();
    expect((await analyseUpload(file)).axes.reputation.gaps).toContain('Not listed in a store');
    expect(calls.map((c) => c.url).sort()).toEqual([`/api/listing/chrome/${id}`, `/api/listing/edge/${id}`, MALEXT_URL, RETIRE_URL].sort());
    // A copy the browser kept may be months old.
    expect(calls.every(({ init }) => init?.cache === undefined)).toBe(true);
    expect(calls.every(({ init }) => init?.body === undefined && (init?.method ?? 'GET') === 'GET')).toBe(true);
  });
});
