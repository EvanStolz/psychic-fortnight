import { afterEach, describe, expect, it, vi } from 'vitest';
import { FetchError, fetchLimited } from './fetch';

afterEach(() => vi.unstubAllGlobals());

const broken = () =>
  new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(3));
        c.error(new TypeError('terminated'));
      },
    }),
  );

describe('fetchLimited', () => {
  it('tries again once when the connection drops, even partway through', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(broken()).mockResolvedValueOnce(new Response('ok'));
    vi.stubGlobal('fetch', fetch);
    expect((await fetchLimited('https://example.test/', 100)).bytes).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gives a plain reason when it drops twice', async () => {
    const fetch = vi.fn(async () => broken());
    vi.stubGlobal('fetch', fetch);
    await expect(fetchLimited('https://example.test/', 100)).rejects.toThrow(new FetchError('The store could not be reached.'));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('stops at the size cap without trying again', async () => {
    const fetch = vi.fn(async () => new Response('too long'));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchLimited('https://example.test/', 4)).rejects.toThrow(/larger than/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
