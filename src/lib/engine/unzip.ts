// Unzips a package with limits, so a hostile archive cannot exhaust memory or escape its folder.

import { unzipSync } from 'fflate';
import { PackageError } from './crx';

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

export interface Unpacked {
  files: Map<string, Uint8Array>;
  /** Files left packed because no check reads their type. */
  skipped: Set<string>;
  /** Entries skipped because their path tried to leave the package. */
  unsafePaths: string[];
  bytes: number;
}

/** Files of a type no check reads stay packed, unless `named` lists them. */
export function unpack(archive: Uint8Array, limits = LIMITS, named?: Set<string>): Unpacked {
  let count = 0;
  let total = 0;
  const unsafePaths: string[] = [];
  const skipped = new Set<string>();
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(archive, {
      filter(file) {
        if (file.name.endsWith('/')) return false;
        if (++count > limits.files) throw new PackageError(`More than ${limits.files} files.`);
        if (file.originalSize > limits.fileBytes) throw new PackageError(`${file.name} is larger than the size limit.`);
        total += file.originalSize;
        if (total > limits.bytes) throw new PackageError('Unpacked size is over the limit.');
        if (!isSafePath(file.name)) {
          unsafePaths.push(file.name);
          return false;
        }
        const path = file.name.replace(/\\/g, '/');
        if (named) return named.has(path);
        if (!NEVER_READ.test(path)) return true;
        skipped.add(path);
        return false;
      },
    });
  } catch (e) {
    if (e instanceof PackageError) throw e;
    throw new PackageError(`The archive could not be unzipped: ${e instanceof Error ? e.message : String(e)}`);
  }
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  for (const [name, data] of Object.entries(entries)) {
    files.set(name.replace(/\\/g, '/'), data);
    bytes += data.length;
  }
  return { files, skipped, unsafePaths, bytes };
}

export function isSafePath(name: string): boolean {
  const path = name.replace(/\\/g, '/');
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return false;
  return !path.split('/').includes('..');
}

const decoder = new TextDecoder('utf-8', { fatal: false });
const utf16le = new TextDecoder('utf-16le');
const utf16be = new TextDecoder('utf-16be');

export function text(bytes: Uint8Array): string {
  // A byte order mark decides the encoding, as it does in a browser.
  const from = bytes[0] === 0xff && bytes[1] === 0xfe ? utf16le : bytes[0] === 0xfe && bytes[1] === 0xff ? utf16be : decoder;
  return from.decode(bytes).replace(/^﻿/, '');
}
