// Unzips a package with limits, so a hostile archive cannot exhaust memory or escape its folder.

import { PackageError } from './crx';
import type { Inflate } from './zip';
import { readZip } from './zip';

export const LIMITS = {
  /** Wappalyzer ships about 14,000, mostly small logos. */
  files: 30_000,
  /** Total unpacked size. */
  bytes: 512 * 1024 * 1024,
  /** Largest single file. */
  fileBytes: 128 * 1024 * 1024,
};

/** Types no check reads. Source maps alone can be most of a package. */
const NEVER_READ = /\.(map|css|scss|tsx?|woff2?|ttf|otf|eot|mp4|webm|mp3|ogg|wav|m4a)$/i;

interface Unpacked {
  files: Map<string, Uint8Array>;
  /** Files left packed: no check reads their type, or `only` left them out. */
  skipped: Set<string>;
  /** Entries skipped because their path tried to leave the package. */
  unsafePaths: string[];
}

/** Unpacks every file of a type some check reads, or just the ones `only` picks, whatever their type. */
export function unpack(archive: Uint8Array, limits = LIMITS, only = (path: string): boolean => !NEVER_READ.test(path), inflate?: Inflate): Unpacked {
  let fileCount = 0;
  let total = 0;
  const unsafePaths: string[] = [];
  const skipped = new Set<string>();
  const count = (name: string, size: number, counted = 0): void => {
    if (size > limits.fileBytes) throw new PackageError(`${name} is larger than the size limit.`);
    total += size - counted;
    if (total > limits.bytes) throw new PackageError('Unpacked size is over the limit.');
  };
  const wanted = (name: string, size: number): boolean => {
    if (name.endsWith('/')) return false;
    if (++fileCount > limits.files) throw new PackageError(`More than ${limits.files} files.`);
    count(name, size);
    const path = forwardSlashes(name);
    if (!isSafePath(name)) unsafePaths.push(name);
    else if (only(path)) return true;
    else skipped.add(path);
    return false;
  };
  try {
    const entries = readZip(archive, (file) => wanted(file.name, file.originalSize), count, inflate);
    return { files: new Map(Object.entries(entries).map(([name, data]) => [forwardSlashes(name), data])), skipped, unsafePaths };
  } catch (e) {
    if (e instanceof PackageError) throw e;
    throw new PackageError(`The archive could not be unzipped: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const forwardSlashes = (name: string): string => name.replace(/\\/g, '/');

export function isSafePath(name: string): boolean {
  const path = forwardSlashes(name);
  return !path.startsWith('/') && !/^[a-zA-Z]:/.test(path) && !path.split('/').includes('..');
}

const DECODERS = { utf8: new TextDecoder(), utf16le: new TextDecoder('utf-16le'), utf16be: new TextDecoder('utf-16be') };

/** A byte order mark decides the encoding, as it does in a browser. */
export function text(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf16be' : 'utf8';
  return DECODERS[encoding].decode(bytes).replace(/^\ufeff/, '');
}
