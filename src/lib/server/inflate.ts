// Node's own inflate, which is several times quicker than the one the browser has to use.

import { inflateRawSync } from 'node:zlib';
import { attempt } from '@/lib/engine/helpers';
import type { Inflate } from '@/lib/engine/zip';

export const inflate: Inflate = (data, size) => {
  const out = attempt(() => inflateRawSync(data, { chunkSize: Math.max(64, size), maxOutputLength: Math.max(1, size) }));
  // A size that does not match the header is left to `readZip`, which finds the real one.
  return out?.length === size ? new Uint8Array(out.buffer, out.byteOffset, out.length) : null;
};
