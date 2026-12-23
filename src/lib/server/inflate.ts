// Node's own inflate, which is several times quicker than the one the browser has to use.

import { inflateRawSync } from 'node:zlib';
import type { Inflate } from '@/lib/engine/zip';

export const inflate: Inflate = (data, size) => {
  try {
    const out = inflateRawSync(data, { chunkSize: Math.max(64, size), maxOutputLength: Math.max(1, size) });
    // A size that does not match the header is left to fflate, which both paths then treat the same way.
    return out.length === size ? new Uint8Array(out.buffer, out.byteOffset, out.length) : null;
  } catch {
    return null;
  }
};
