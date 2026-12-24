import { deflateSync, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { inflate } from '@/lib/server/inflate';
import { readZip } from './zip';

const all = () => true;
const grow = () => {};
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
    expect(Object.entries(readZip(zip, all, grow))).toEqual(expected);
    expect(Object.entries(readZip(zip, all, grow, inflate))).toEqual(expected);
  });

  it.each([undefined, inflate])('reads a file to its end when the archive gives a false size', (inflate) => {
    // Bytes that do not compress are packed in a stored block, which fflate throws on instead of cutting.
    let seed = 1;
    const noise = Uint8Array.from({ length: 40_000 }, () => (seed = (seed * 48271) % 2147483647) >> 8);
    for (const body of [strToU8(text), noise, strToU8('x'), new Uint8Array()]) {
      const zip = zipSync({ 'a.js': body });
      for (const size of [0, 10, Math.max(0, body.length - 1), body.length + 1, body.length + 50]) {
        const file = readZip(patched(zip, 24, size), all, grow, inflate)['a.js']!;
        expect(file.length).toBe(body.length);
        expect(file.every((byte, i) => byte === body[i])).toBe(true);
      }
    }
  });

  it('counts every byte past the size given, and stops when told to', () => {
    const lying = patched(zipSync({ 'a.js': new Uint8Array(50_000_000) }), 24, 10);
    let total = 10;
    readZip(lying, all, (_, size, counted) => (total += size - counted));
    expect(total).toBe(50_000_000);
    let seen = 0;
    const stop = (_: string, size: number) => {
      seen = size;
      throw new Error('enough');
    };
    expect(() => readZip(lying, all, stop)).toThrow('enough');
    expect(seen).toBeLessThan(20_000_000);
  });

  it('stops measuring where the packed data ends, not at the junk after it', () => {
    const junk = 32 * 1024 * 1024;
    // Stored, so the junk is inside the entry. Then the directory calls the entry compressed.
    const body = new Uint8Array(junk);
    body.set(deflateSync(strToU8('eval(name)')));
    const zip = patched(patched(zipSync({ 'a.js': [body, { level: 0 }] }), 10, 8), 24, 1);
    const start = performance.now();
    expect(new TextDecoder().decode(readZip(zip, all, grow)['a.js'])).toBe('eval(name)');
    // Reading on through the junk took 20 seconds.
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('reads past blocks that hold nothing', () => {
    // An empty stored block, enough times to fill several steps, then the code.
    const empty = Uint8Array.from({ length: 100_000 }, (_, i) => [0, 0, 0, 255, 255][i % 5]!);
    const code = deflateSync(strToU8('eval(name)'));
    const zip = patched(patched(zipSync({ 'a.js': [new Uint8Array([...empty, ...code]), { level: 0 }] }), 10, 8), 24, 0);
    for (const quick of [undefined, inflate]) expect(new TextDecoder().decode(readZip(zip, all, grow, quick)['a.js'])).toBe('eval(name)');
  });

  it('refuses a file that ends too soon, whatever size the archive gives', () => {
    const zip = zipSync({ 'a.js': strToU8(text) });
    const packed = new DataView(zip.buffer).getUint32(18, true);
    for (const size of [10, text.length]) {
      const short = patched(patched(zip, 20, packed - 5), 24, size);
      expect(() => readZip(short, all, grow)).toThrow();
      expect(() => readZip(short, all, grow, inflate)).toThrow();
    }
  });

  it('refuses what fflate refuses', () => {
    const broken = [new Uint8Array([1, 2, 3]), new Uint8Array(100_000), patched(zipSync({ 'a.js': strToU8(text) }), 10, 99), zip64(2)];
    for (const zip of broken) {
      expect(() => unzipSync(zip)).toThrow();
      expect(() => readZip(zip, all, grow)).toThrow();
      expect(() => readZip(zip, all, grow, inflate)).toThrow();
    }
  });

  it('gives plain arrays that hold only their own file', () => {
    const file = readZip(samples.mixed!, all, grow, inflate)['a.js']!;
    expect(file.constructor).toBe(Uint8Array);
    expect(new TextDecoder().decode(file)).toBe(text);
  });
});
