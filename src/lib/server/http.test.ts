import { describe, expect, it, vi } from 'vitest';
import { PackageError } from '@/lib/engine/crx';
import { jsonLines, readReports } from '@/lib/ui/reports';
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
    const res = twoParts({ n: 1 }, () => work, 'public');
    expect(res.headers.get('cache-control')).toBe('public');
    const lines = jsonLines(res.body!);
    expect((await lines.next()).value).toEqual({ n: 1 });
    finish({ n: 2 });
    expect((await lines.next()).value).toEqual({ n: 2 });
    expect((await lines.next()).done).toBe(true);
  });

  it('says why a package could not be read, then cuts off so the CDN does not keep it', async () => {
    const bad = () => twoParts({}, () => Promise.reject(new PackageError('Bad zip.')), '');
    await expect(read(bad())).rejects.toThrow('could not be read');
    expect(await readReports(bad().body, () => {})).toEqual({ said: { error: 'The package could not be read: Bad zip.' } });
  });

  it('cuts off an unexpected failure, so it is not kept as an answer', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(read(twoParts(1, () => Promise.reject(new Error('boom')), ''))).rejects.toThrow('boom');
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('stops quietly when the reader leaves', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = twoParts(1, async () => 2, '');
    await res.body!.cancel();
    await new Promise((done) => setTimeout(done, 40));
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
