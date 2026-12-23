import { describe, expect, it, vi } from 'vitest';
import { PackageError } from '@/lib/engine/crx';
import { jsonLines } from '@/lib/ui/reports';
import { twoParts } from './http';

const read = async (res: Response) => {
  const out: unknown[] = [];
  for await (const v of jsonLines(res.body!)) out.push(v);
  return out;
};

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
