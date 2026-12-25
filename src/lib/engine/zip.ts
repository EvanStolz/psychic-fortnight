// Reads a zip archive the way Chrome does, so what a report covers is what the browser would run. Chrome's rules are in
// zip_reader.cc and minizip's unzip.c. Where two readers could take the same bytes for different files, the archive is
// refused. The caller chooses what inflates each entry, since the server has a native one that is several times quicker.

import { Inflate as InflateStream, inflateSync } from 'fflate';
import { attempt } from './helpers';

/** Returns the unpacked bytes, or null when they are not exactly `size` long or cannot be read. */
export type Inflate = (data: Uint8Array, size: number) => Uint8Array | null;

/** Called as a file turns out larger than counted so far. Throws when that is too large, which stops the reading. */
type Grow = (name: string, size: number, counted: number) => void;

interface ZipEntry {
  name: string;
  /** The size the archive gives, which can be false. A stored file is as long as its data, whatever the archive says. */
  originalSize: number;
}

const b2 = (d: Uint8Array, b: number): number => d[b]! | (d[b + 1]! << 8);
const b4 = (d: Uint8Array, b: number): number => (d[b]! | (d[b + 1]! << 8) | (d[b + 2]! << 16) | (d[b + 3]! << 24)) >>> 0;
const b8 = (d: Uint8Array, b: number): number => b4(d, b) + b4(d, b + 4) * 4294967296;

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64_LOCATOR = 0x07064b50;
const END64 = 0x06064b50;
const MAX32 = 0xffffffff;

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Chrome reads every name as UTF-8. One that is not is read a byte at a time, so no two names turn into the same one. */
function decode(bytes: Uint8Array): string {
  return attempt(() => utf8.decode(bytes)) ?? Array.from(bytes, (b) => String.fromCharCode(b)).join('');
}

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** Where the list of entries starts and ends, and how many it holds. */
function directory(data: Uint8Array): { at: number; end: number; count: number } {
  let end = data.length - 22;
  for (; b4(data, end) !== END; --end) {
    if (!end || data.length - end > 65558) throw new Error('invalid zip data');
  }
  let count = b2(data, end + 8);
  let size = b4(data, end + 12);
  let at = b4(data, end + 16);
  const locator = end - 20;
  if (b4(data, locator) === END64_LOCATOR) {
    end = b8(data, locator + 8);
    if (b4(data, end) !== END64) throw new Error('invalid zip data');
    count = b8(data, end + 32);
    size = b8(data, end + 40);
    at = b8(data, end + 48);
  }
  // Chrome counts back from the end and other readers go by the offset, so these could be two lists of different files.
  if (at + size !== end) throw new Error('its list of files is not where it says');
  return { at, end, count };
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

/** The entries `filter` accepts, unpacked, by name. The last of two with the same name wins, as it does in Chrome. */
export function readZip(data: Uint8Array, filter: (entry: ZipEntry) => boolean, grow: Grow, inflate = inflateHere): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const list = directory(data);
  let { at } = list;
  for (let i = 0; i < list.count; i++) {
    if (at >= list.end || b4(data, at) !== CENTRAL) throw new Error('invalid zip data');
    const method = b2(data, at + 10);
    const rawName = data.subarray(at + 46, at + 46 + b2(data, at + 28));
    let name = decode(rawName);
    let size = b4(data, at + 20);
    let originalSize = b4(data, at + 24);
    let offset = b4(data, at + 42);
    const extra = at + 46 + rawName.length;
    const extraEnd = extra + b2(data, at + 30);
    at = extraEnd + b2(data, at + 32);

    let checksum: number | undefined;
    let sized = size !== MAX32 && originalSize !== MAX32 && offset !== MAX32;
    for (let field = extra; field + 4 < extraEnd; field += 4 + b2(data, field + 2)) {
      const kind = b2(data, field);
      const value = field + 4;
      if (kind === 1 && !sized) {
        // The numbers too big for the header, in this order.
        const bigOriginal = originalSize === MAX32;
        const bigSize = size === MAX32;
        if (offset === MAX32) offset = b8(data, value + 8 * (Number(bigOriginal) + Number(bigSize)));
        if (bigSize) size = b8(data, value + 8 * Number(bigOriginal));
        if (bigOriginal) originalSize = b8(data, value);
        sized = true;
      }
      // A second name, which Chrome uses in place of the first when it holds a matching checksum of it.
      if (kind === 0x7075 && data[value] === 1 && b4(data, value + 1) === (checksum ??= crc32(rawName))) name = decode(data.subarray(value + 5, value + b2(data, field + 2))) || name;
    }
    if (!sized) throw new Error('invalid zip data');
    // Chrome stops reading a name at a zero.
    name = name.replace(/\0[^]*/, '');

    if (!filter({ name, originalSize: method === 0 ? size : originalSize })) continue;
    if (b4(data, offset) !== LOCAL) throw new Error('invalid zip data');
    const start = offset + 30 + b2(data, offset + 26) + b2(data, offset + 28);
    if (start + size > data.length) throw new Error('unexpected EOF');
    const packed = data.subarray(start, start + size);
    if (method === 0) files.set(name, packed.slice());
    else if (method === 8) {
      // The last one throws on broken data, and says why.
      files.set(name, inflate(packed, originalSize) ?? inflateSync(packed, { out: new Uint8Array(measure(name, packed, originalSize, grow)) }));
    } else throw new Error(`unknown compression type ${method}`);
  }
  return files;
}
