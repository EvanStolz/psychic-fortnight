// Reads a zip archive's directory the way fflate's unzipSync does, with two differences. The caller chooses what inflates
// each entry, since the server has a native one that is several times quicker. And a file that holds more than the archive
// says is read to its end: Chrome unpacks and runs all of it, so cutting it at the stated size would hide code.

import { Inflate as InflateStream, inflateSync } from 'fflate';

/** Returns the unpacked bytes, or null when they are not exactly `size` long or cannot be read. */
export type Inflate = (data: Uint8Array, size: number) => Uint8Array | null;

/** Called as a file turns out larger than counted so far. Throws when that is too large, which stops the reading. */
export type Grow = (name: string, size: number, counted: number) => void;

export interface ZipEntry {
  name: string;
  /** The size the archive gives, which can be false. A stored file is as long as its data, whatever the archive says. */
  originalSize: number;
}

const b2 = (d: Uint8Array, b: number): number => d[b]! | (d[b + 1]! << 8);
const b4 = (d: Uint8Array, b: number): number => (d[b]! | (d[b + 1]! << 8) | (d[b + 2]! << 16) | (d[b + 3]! << 24)) >>> 0;
const b8 = (d: Uint8Array, b: number): number => b4(d, b) + b4(d, b + 4) * 4294967296;

const END = 0x06054b50;
const END64_LOCATOR = 0x07064b50;
const END64 = 0x06064b50;
const MAX32 = 0xffffffff;

const utf8 = new TextDecoder();

/** Names without the UTF-8 flag are read a byte at a time, as fflate does. */
function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 16384) out += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return out;
}

const inflateHere: Inflate = (data, size) => {
  try {
    // The spare byte shows when there is more than `size`.
    const out = inflateSync(data, { out: new Uint8Array(size + 1) });
    return out.length === size ? out : null;
  } catch {
    return null;
  }
};

/** Packed bytes to measure at a time. They can unpack to about 1,000 times as many. */
const STEP = 16 * 1024;

/** How much `packed` really unpacks to. Holds one step at a time, so `grow` can stop a file made to fill the memory. */
function measure(name: string, packed: Uint8Array, stated: number, grow: Grow): number {
  let size = 0;
  let counted = stated;
  const stream = new InflateStream((chunk) => {
    size += chunk.length;
  });
  // fflate keeps this to itself: `f` is set in the last block, and `l` until a block has ended. Pushing on after the end
  // makes it copy all the junk so far at every step, which takes minutes for a file padded to do that.
  const { s: state } = stream as unknown as { s: { f?: number; l?: unknown } };
  for (let i = 0; i < packed.length && !(state.f && !state.l); i += STEP) {
    stream.push(packed.subarray(i, i + STEP));
    if (size <= counted) continue;
    grow(name, size, counted);
    counted = size;
  }
  return size;
}

/** The entries `filter` accepts, unpacked. Names are as the archive writes them. */
export function readZip(data: Uint8Array, filter: (entry: ZipEntry) => boolean, grow: Grow, inflate = inflateHere): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  let end = data.length - 22;
  for (; b4(data, end) !== END; --end) {
    if (!end || data.length - end > 65558) throw new Error('invalid zip data');
  }
  let count = b2(data, end + 8);
  if (!count) return files;
  let at = b4(data, end + 16);
  let zip64 = b4(data, end - 20) === END64_LOCATOR;
  if (zip64) {
    const record = b4(data, end - 12);
    zip64 = b4(data, record) === END64;
    if (zip64) {
      count = b4(data, record + 32);
      at = b4(data, record + 48);
    }
  }
  for (let i = 0; i < count; i++) {
    const method = b2(data, at + 10);
    const nameLength = b2(data, at + 28);
    const extraLength = b2(data, at + 30);
    const rawName = data.subarray(at + 46, at + 46 + nameLength);
    const name = b2(data, at + 8) & 2048 ? utf8.decode(rawName) : latin1(rawName);
    const extra = at + 46 + nameLength;
    let size = b4(data, at + 20);
    let originalSize = b4(data, at + 24);
    let offset = b4(data, at + 42);
    if (zip64 && (size === MAX32 || originalSize === MAX32 || offset === MAX32)) {
      // The sizes too big for the header are in the extra field numbered 1, in this order.
      let found = false;
      for (let field = extra; field + 4 < extra + extraLength; field += 4 + b2(data, field + 2)) {
        if (b2(data, field) !== 1) continue;
        const bigOriginal = originalSize === MAX32;
        const bigSize = size === MAX32;
        if (offset === MAX32) offset = b8(data, field + 4 + 8 * (Number(bigOriginal) + Number(bigSize)));
        if (bigSize) size = b8(data, field + 4 + 8 * Number(bigOriginal));
        if (bigOriginal) originalSize = b8(data, field + 4);
        found = true;
        break;
      }
      if (!found) throw new Error('invalid zip data');
    }
    at = extra + extraLength + b2(data, at + 32);
    if (!filter({ name, originalSize: method === 0 ? size : originalSize })) continue;
    const start = offset + 30 + b2(data, offset + 26) + b2(data, offset + 28);
    if (method === 0) files[name] = data.slice(start, start + size);
    else if (method === 8) {
      const packed = data.subarray(start, start + size);
      // The last one throws on broken data, and says why.
      files[name] = inflate(packed, originalSize) ?? inflateSync(packed, { out: new Uint8Array(measure(name, packed, originalSize, grow)) });
    } else throw new Error(`unknown compression type ${method}`);
  }
  return files;
}
