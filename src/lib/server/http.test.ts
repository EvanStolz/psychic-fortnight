import { describe, expect, it, vi } from 'vitest';
import { crx, zip } from '@/lib/engine/__fixtures__/build';
import { analyse } from '@/lib/engine/analyse';
import { PackageError } from '@/lib/engine/crx';
import { jsonLines } from '@/lib/ui/reports';
import { isAsListed, twoParts } from './http';

const read = async (res: Response) => {
  const out: unknown[] = [];
  for await (const v of jsonLines(res.body!)) out.push(v);
  return out;
};

describe('isAsListed', () => {
  const files = { 'manifest.json': '{"manifest_version":3,"name":"T","version":"1.2"}' };
  const read = (bytes: Uint8Array, id: string) => analyse({ bytes, store: 'edge', id, libraries: null, badList: null, listing: { status: 'none' } });

  it('holds for the listed version, signed by the store', async () => {
    const good = await crx(files);
    expect(isAsListed(await read(good.bytes, good.id), '1.2')).toBe(true);
    expect(isAsListed(await read(good.bytes, good.id), '1.3')).toBe(false);
  });

  it('does not hold for a bad download, whether or not it can be read', async () => {
    const id = 'a'.repeat(32);
    expect(isAsListed(await read(zip(files), id), '1.2')).toBe(false);
    const damaged = await read(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), id);
    expect(damaged).toMatchObject({ package: null, hardFails: [{ rule: 'signature' }] });
    expect(isAsListed(damaged, '1.2')).toBe(false);
  });
});

describe('twoParts', () => {
  it('sends the first part before the second is worked out', async () => {
    let finish: (value: unknown) => void = () => {};
    const work = new Promise<unknown>((done) => (finish = done));
    const res = twoParts({ n: 1 }, () => work);
    const lines = jsonLines(res.body!);
    expect((await lines.next()).value).toEqual({ n: 1 });
    finish({ n: 2 });
    expect((await lines.next()).value).toEqual({ n: 2 });
    expect((await lines.next()).done).toBe(true);
  });

  it('says why the second part failed, and is never cached', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = twoParts(1, () => Promise.reject(new PackageError('Bad zip.')));
    expect(bad.headers.get('cache-control')).toBe('no-store');
    expect(await read(bad)).toEqual([1, { error: 'The package could not be read: Bad zip.' }]);
    expect(log).not.toHaveBeenCalled();
    expect(await read(twoParts(1, () => Promise.reject(new Error('boom'))))).toEqual([1, { error: 'Something went wrong while checking this extension.' }]);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('stops quietly when the reader leaves', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = twoParts(1, async () => 2);
    await res.body!.cancel();
    await new Promise((done) => setTimeout(done, 40));
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
