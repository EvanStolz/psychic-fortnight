import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { inflate } from '@/lib/server/inflate';
import { readZip } from './zip';

const all = () => true;
const text = 'function a(b){return b}\n'.repeat(5000);
const samples: Record<string, Uint8Array> = {
  mixed: zipSync({ 'manifest.json': strToU8('{}'), 'a.js': strToU8(text), 'stored.js': [strToU8(text), { level: 0 }], '7': strToU8('seven'), 'empty.js': new Uint8Array(), 'naïve/日本.js': strToU8('1') }),
  empty: zipSync({}),
  comment: zipSync({ 'a.js': strToU8('1') }, { comment: 'hello' }),
};

/** Overwrites four bytes of the first directory entry. */
function patched(zip: Uint8Array, field: number, value: number): Uint8Array {
  const out = zip.slice();
  const view = new DataView(out.buffer);
  const directory = view.getUint32(out.length - 6, true);
  view.setUint32(directory + field, value, true);
  return out;
}

describe('readZip', () => {
  it.each(Object.keys(samples))('reads the same files in the same order as fflate: %s', (name) => {
    const zip = samples[name]!;
    const expected = Object.entries(unzipSync(zip));
    expect(Object.entries(readZip(zip, all))).toEqual(expected);
    expect(Object.entries(readZip(zip, all, inflate))).toEqual(expected);
  });

  it('treats a size that is not true the same way with either inflate', () => {
    const zip = zipSync({ 'a.js': strToU8(text) });
    for (const size of [10, text.length - 1, text.length + 50]) {
      const lying = patched(zip, 24, size);
      const expected = unzipSync(lying);
      expect(readZip(lying, all)).toEqual(expected);
      expect(readZip(lying, all, inflate)).toEqual(expected);
    }
  });

  it('refuses what fflate refuses', () => {
    const broken = [new Uint8Array([1, 2, 3]), new Uint8Array(100_000), patched(zipSync({ 'a.js': strToU8(text) }), 10, 99)];
    for (const zip of broken) {
      expect(() => unzipSync(zip)).toThrow();
      expect(() => readZip(zip, all)).toThrow();
      expect(() => readZip(zip, all, inflate)).toThrow();
    }
  });

  it('gives plain arrays that hold only their own file', () => {
    const file = readZip(samples.mixed!, all, inflate)['a.js']!;
    expect(file.constructor).toBe(Uint8Array);
    expect(new TextDecoder().decode(file)).toBe(text);
  });
});
