import { describe, expect, it } from 'vitest';
import type { Report } from '@/lib/engine/types';
import { readReports } from './reports';

const early = { pending: true, axes: {}, hardFails: [], name: 'é' };
const full = { axes: {}, hardFails: [], name: '日本' };

/** Sends the text a few bytes at a time, so lines and letters are split across chunks. */
function slowly(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3));
      c.close();
    },
  });
}

async function read(text: string) {
  const shown: Report[] = [];
  const problem = await readReports(slowly(text), (r) => shown.push(r));
  return { shown, problem };
}

describe('readReports', () => {
  it('shows both reports as they come', async () => {
    expect(await read(`${JSON.stringify(early)}\n${JSON.stringify(full)}\n`)).toEqual({ shown: [early, full], problem: null });
  });

  it('returns what the server said when there is no full report', async () => {
    expect(await read('{"error":"No."}')).toEqual({ shown: [], problem: { said: { error: 'No.' } } });
    expect(await read(`${JSON.stringify(early)}\n{"error":"No."}\n`)).toEqual({ shown: [early], problem: { said: { error: 'No.' } } });
    // Cut off half way.
    expect((await read(`${JSON.stringify(early)}\n`)).problem).toEqual({ said: null });
    await expect(read(`${JSON.stringify(early)}\n{"axes":`)).rejects.toThrow();
  });
});
