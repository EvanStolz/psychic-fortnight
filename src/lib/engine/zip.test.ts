import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { inflate } from '@/lib/server/inflate';
import { readZip } from './zip';

const all = () => true;
const text = 'function a(b){return b}\n'.repeat(5000);
const u16 = (n: number) => [n & 255, (n >> 8) & 255];
const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];

/** A zip64 archive of one stored file, whose sizes are in the extra field with this number. */
function zip64(field: number): Uint8Array {
  const [name, body] = [strToU8('background.js'), strToU8('eval(x)')];
  const long = (n: number) => [...u32(n), ...u32(0)];
  const extra = [...u16(field), ...u16(16), ...long(body.length), ...long(body.length)];
  const local = [...u32(0x04034b50), ...u16(45), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(body.length), ...u32(body.length), ...u16(name.length), ...u16(0), ...name, ...body];
  const entry = [...u32(0x02014b50), ...u16(45), ...u16(45), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(0xffffffff), ...u32(0xffffffff), ...u16(name.length), ...u16(extra.length), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...name, ...extra];
  const end64 = [...u32(0x06064b50), ...long(44), ...u16(45), ...u16(45), ...u32(0), ...u32(0), ...long(1), ...long(1), ...long(entry.length), ...long(local.length)];
  const locator = [...u32(0x07064b50), ...u32(0), ...long(local.length + entry.length), ...u32(1)];
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(1), ...u16(1), ...u32(entry.length), ...u32(local.length), ...u16(0)];
  return new Uint8Array([...local, ...entry, ...end64, ...locator, ...end]);
}

const samples: Record<string, Uint8Array> = {
  mixed: zipSync({ 'manifest.json': strToU8('{}'), 'a.js': strToU8(text), 'stored.js': [strToU8(text), { level: 0 }], '7': strToU8('seven'), 'empty.js': new Uint8Array(), 'naïve/日本.js': strToU8('1') }),
  empty: zipSync({}),
  comment: zipSync({ 'a.js': strToU8('1') }, { comment: 'hello' }),
  zip64: zip64(1),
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
    const broken = [new Uint8Array([1, 2, 3]), new Uint8Array(100_000), patched(zipSync({ 'a.js': strToU8(text) }), 10, 99), zip64(2)];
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
