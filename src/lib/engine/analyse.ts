// Runs every check on one package and returns the report. Shared by the server route and browser uploads.

import { buildAxes } from './axes';
import { analyseCode, SCRIPT } from './code';
import { PackageError, readContainer, verifyCrx } from './crx';
import { manifestSpot, mask, MAX_MANIFEST, readableManifest } from './excerpt';
import { Tally } from './findings';
import { sha256 } from './hash';
import type { LibraryDb } from './libs';
import { findLibraries, scoreLibraries } from './libs';
import type { BadList } from './lists';
import type { ManifestResult } from './manifest';
import { analyseManifest, parseManifest } from './manifest';
import { checkReputation } from './reputation';
import { HARD_FAILS } from './rules';
import { AI_SITES, sitesRead, WORK_SITES } from './sites';
import { takeSnapshot } from './snapshot';
import type { HardFail, ListingResult, Report, Signature, Store } from './types';
import { RULES_VERSION } from './types';
import type { Unpacked } from './unzip';
import { text, unpack } from './unzip';

export const MAX_ICON_BYTES = 64 * 1024;

export interface AnalyseInput {
  bytes: Uint8Array;
  /** The store it came from, or null for an upload. */
  store: Store | null;
  /** The ID the store gave, checked against the package's signed ID. */
  id: string | null;
  /** Null when the database could not be loaded; the check then shows as not run. */
  libraries: LibraryDb | null;
  badList: BadList | null;
  listing: ListingResult;
  now?: Date;
}

export async function analyse(input: AnalyseInput): Promise<Report> {
  const hardFails: HardFail[] = [];
  const container = readContainer(input.bytes);
  if (container.kind === 'crx2') throw new PackageError('This is an old CRX2 package, which browsers no longer install.');

  let signature: Signature;
  let archive: Uint8Array;
  let signedId: string | null = null;
  if (container.kind === 'crx3') {
    archive = container.header.archive;
    signedId = container.header.declaredId;
    signature = await verifyCrx(container.header);
    if (signature.status === 'verified' && input.id && signedId !== input.id) {
      signature = { status: 'failed', detail: `The package is signed as ${signedId}, not ${input.id}.` };
    }
  } else {
    archive = container.archive;
    signature =
      input.store === 'firefox'
        ? { status: 'store-delivered', detail: 'Downloaded from addons.mozilla.org, which signs every listed add-on.' }
        : { status: 'unsigned', detail: 'A plain zip has no signature to check.' };
  }
  if (signature.status === 'failed') hardFails.push({ rule: 'signature', label: HARD_FAILS.signature, detail: signature.detail });

  let unpacked: Unpacked;
  let manifest: ManifestResult;
  let manifestText: string;
  try {
    unpacked = unpack(archive);
    const parsed = parseManifest(unpacked.files);
    manifest = analyseManifest(parsed, unpacked.files, container.kind === 'crx3' || input.store === 'chrome' || input.store === 'edge');
    manifestText = readableManifest(text(unpacked.files.get('manifest.json') ?? new Uint8Array()), parsed);
  } catch (e) {
    // A package that fails its signature still gets a report, when its contents are unreadable.
    if (signature.status === 'failed') return unreadableReport(input, signature, hardFails, signedId);
    throw e;
  }
  hardFails.push(...manifest.hardFails);
  // The manifest can name any file, so one it names is read whatever its type.
  const named = new Set([...manifest.ruleFiles, manifest.info.icon?.path ?? ''].filter((path) => unpacked.skipped.has(path)));
  if (named.size > 0) for (const [path, bytes] of unpack(archive, undefined, named).files) unpacked.files.set(path, bytes);
  const fileCount = new Set([...unpacked.files.keys(), ...unpacked.skipped]).size;

  // Code: manifest findings, then the scripts, then bundled libraries.
  const codeGaps: string[] = [];
  const code = analyseCode(unpacked.files, manifest.ruleFiles, manifest.code, manifest.webScripts);
  hardFails.push(...code.hardFails);
  if (code.unreadable.length > 0) codeGaps.push(`${plural(code.unreadable.length, 'script')} could not be read: ${code.unreadable.slice(0, 3).join(', ')}`);
  if (unpacked.unsafePaths.length > 0) codeGaps.push(`${plural(unpacked.unsafePaths.length, 'file')} with unsafe paths skipped`);
  const libraries = new Set<string>();
  if (input.libraries) scoreLibraries(findLibraries(unpacked.files, input.libraries, libraries), code.code);
  else codeGaps.push('Library check did not run');

  const id = input.id ?? signedId ?? manifest.info.geckoId;
  const hash = await sha256(input.bytes);
  const reputation = checkReputation(input.badList, id, hash, input.listing);
  hardFails.push(...reputation.hardFails);

  const unknown = manifest.unknown;
  const axes = buildAxes({
    reach: { tally: manifest.reach, gaps: unknown.length > 0 ? [`Unknown ${unknown.length > 1 ? 'permissions' : 'permission'}: ${unknown.join(', ')}`] : [] },
    code: { tally: code.code, gaps: codeGaps },
    reputation,
  });

  const listing = input.listing.status === 'ok' ? input.listing.listing : null;
  const failed = dedupe(hardFails);
  for (const { rule } of [...failed, ...axes.reach.findings, ...axes.code.findings]) {
    code.seen.add(rule, 'manifest.json', manifestText, manifestSpot(manifestText, rule));
  }
  const snapshot = await takeSnapshot({
    rulesVersion: RULES_VERSION,
    name: manifest.info.name,
    version: manifest.info.version,
    lists: { ...manifest.asks, domains: code.domains, libraries },
    axes,
    hardFails: failed,
    scripts: [...unpacked.files].filter(([path]) => SCRIPT.test(path)),
    listing,
  });

  return {
    rulesVersion: RULES_VERSION,
    store: input.store,
    id,
    package: {
      name: manifest.info.name,
      description: manifest.info.description,
      version: manifest.info.version,
      manifestVersion: manifest.info.manifestVersion,
      bytes: input.bytes.length,
      sha256: hash,
      files: fileCount,
      scripts: code.scripts,
      icon: manifest.info.icon ? iconDataUrl(manifest.info.icon.path, unpacked.files) : null,
    },
    signature,
    hardFails: failed,
    axes,
    code: code.seen.all(),
    manifest: manifestText.length > MAX_MANIFEST ? null : mask(manifestText),
    listing,
    facts: {
      work: sitesRead(manifest.patterns, WORK_SITES),
      ai: sitesRead(manifest.patterns, AI_SITES),
      ...code.services,
      tooLarge: code.tooLarge,
    },
    snapshot,
    analysedAt: (input.now ?? new Date()).toISOString(),
  };
}

function unreadableReport(input: AnalyseInput, signature: Signature, hardFails: HardFail[], signedId: string | null): Report {
  const empty = { tally: new Tally(), gaps: ['The package could not be read'], none: true };
  return {
    rulesVersion: RULES_VERSION,
    store: input.store,
    id: input.id ?? signedId,
    package: null,
    signature,
    hardFails,
    axes: buildAxes({ reach: empty, code: empty, reputation: empty }),
    code: {},
    manifest: null,
    listing: input.listing.status === 'ok' ? input.listing.listing : null,
    facts: null,
    snapshot: null,
    analysedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** Shown only in an <img>, where an SVG cannot run scripts or load anything. */
const ICON_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

function iconDataUrl(path: string, files: Map<string, Uint8Array>): string | null {
  const bytes = files.get(path);
  const type = ICON_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
  if (!bytes || !type || bytes.length > MAX_ICON_BYTES) return null;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(binary)}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function dedupe(fails: HardFail[]): HardFail[] {
  const seen = new Map<string, HardFail>();
  for (const f of fails) if (!seen.has(f.rule)) seen.set(f.rule, f);
  return [...seen.values()];
}
