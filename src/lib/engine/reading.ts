// What reading one package's code gave. It depends on nothing but the package and these rules, so it can be kept and
// used again. The malware list and the store listing are never part of it.

import type { CodeResult } from './code';
import { analyseCode, openScript, SCRIPT } from './code';
import type { Excerpt } from './excerpt';
import type { Row } from './findings';
import { Grams } from './grams';
import type { LibraryHit } from './libs';
import type { LibraryFinder } from './libs';
import type { ManifestResult } from './manifest';
import { hashScripts } from './snapshot';

export interface CodeReading extends Pick<CodeResult, 'hardFails' | 'scripts' | 'unreadable' | 'services' | 'tooLarge'> {
  /** The code findings, before bundled libraries. */
  code: Row[];
  domains: string[];
  /** The lines behind each finding. */
  seen: Record<string, Excerpt[]>;
  scriptBytes: number;
  scriptsHash: string;
}

/** Kept apart from the reading, since the list of library flaws changes while a package does not. */
export interface LibraryReading {
  hits: LibraryHit[];
  /** Every library found, with a known flaw or not. */
  seen: string[];
}

/** Where readings are kept. Keys name a package by its hash, so nothing here says which extension it is or who asked. */
export interface Readings {
  /** Names the library database in use, or null when it did not load. */
  database: string | null;
  get(key: string): Promise<unknown>;
  set(key: string, value: CodeReading | LibraryReading): void;
}

/** With `libraries`, that looks through the same scripts on the way. */
export async function readCode(files: Map<string, Uint8Array>, manifest: ManifestResult, libraries?: LibraryFinder): Promise<CodeReading> {
  const { code, domains, seen, services, ...rest } = analyseCode(files, manifest.ruleFiles, manifest.code, manifest.webScripts, libraries);
  const scripts = [...files].filter(([path]) => SCRIPT.test(path));
  return {
    code: code.rows(),
    domains: [...domains],
    seen: seen.all(),
    services,
    hardFails: rest.hardFails,
    scripts: rest.scripts,
    unreadable: rest.unreadable,
    tooLarge: rest.tooLarge,
    ...(await hashScripts(scripts)),
  };
}

/** Has every script looked through for libraries, when the code itself was read before. */
export function findLibraries(files: Map<string, Uint8Array>, libraries: LibraryFinder): void {
  const grams = new Grams();
  for (const [path, bytes] of files) if (SCRIPT.test(path)) libraries.read(path, openScript(bytes, grams), grams);
}

export function libraryReading({ hits, seen }: LibraryFinder): LibraryReading {
  return { hits, seen: [...seen] };
}
