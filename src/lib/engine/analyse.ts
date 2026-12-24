// Runs every check on one package and returns the report. Shared by the server route and browser uploads.

import { buildAxes } from './axes';
import { PackageError, readContainer, verifyCrx } from './crx';
import { Evidence, manifestSpot, mask, MAX_MANIFEST, readableManifest } from './excerpt';
import { Tally } from './findings';
import { sha256 } from './hash';
import type { LibraryDb } from './libs';
import { LibraryFinder, scoreLibraries } from './libs';
import type { BadList } from './lists';
import type { ManifestResult } from './manifest';
import { analyseManifest, parseManifest } from './manifest';
import type { CodeReading, LibraryReading, Readings } from './reading';
import { findLibraries, libraryReading, readCode } from './reading';
import { checkReputation } from './reputation';
import { HARD_FAILS } from './rules';
import { AI_SITES, sitesRead, WORK_SITES } from './sites';
import { takeSnapshot } from './snapshot';
import type { HardFail, ListingResult, Report, Signature, Store } from './types';
import { RULES_VERSION } from './types';
import type { Unpacked } from './unzip';
import { LIMITS, text, unpack } from './unzip';
import type { Inflate } from './zip';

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
  /** A quicker inflate than the one in the bundle, where there is one. */
  inflate?: Inflate;
  /** Keeps what the code said for the next check of the same package. */
  readings?: Readings;
  now?: Date;
}

export interface Started {
  /** Everything but the code: reach, reputation and the hard fails known so far. */
  early: Report;
  /** True when the code was read before, so `finish` has next to nothing left to do. */
  ready: boolean;
  /** Reads the code, which is most of the work, and returns the full report. */
  finish(): Promise<Report>;
}

export async function analyse(input: AnalyseInput): Promise<Report> {
  return (await begin(input)).finish();
}

/** What the manifest checks need. The rest of the package can wait. */
const MANIFEST_FILES = /^(?:manifest\.json|_locales\/[^/]+\/messages\.json)$/;

export async function begin(input: AnalyseInput): Promise<Started> {
  const container = readContainer(input.bytes);
  if (container.kind === 'crx2') throw new PackageError('This is an old CRX2 package, which browsers no longer install.');
  const analysedAt = (input.now ?? new Date()).toISOString();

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
    if (input.store === 'firefox') signature = { status: 'store-delivered', detail: 'Downloaded from addons.mozilla.org, which signs every listed add-on.' };
    // Chrome and Edge sign everything they serve, so a zip in place of a package is not the store's own.
    else if (input.store) signature = { status: 'failed', detail: 'The download is a plain zip without the signature this store adds.' };
    else signature = { status: 'unsigned', detail: 'A plain zip has no signature to check.' };
  }
  const signatureFails: HardFail[] = signature.status === 'failed' ? [{ rule: 'signature', label: HARD_FAILS.signature, detail: signature.detail }] : [];
  const unreadable = (): Report => unreadableReport(input, signature, signatureFails, signedId, analysedAt);

  const chromium = container.kind === 'crx3' || input.store === 'chrome' || input.store === 'edge';
  let first: Unpacked;
  let manifest: ManifestResult;
  let manifestText: string;
  let icon: string | null = null;
  try {
    first = unpack(archive, LIMITS, (path) => MANIFEST_FILES.test(path), input.inflate);
    const parsed = parseManifest(first.files);
    manifest = analyseManifest(parsed, first.files, chromium);
    manifestText = readableManifest(text(first.files.get('manifest.json') ?? new Uint8Array()), parsed);
    const iconPath = manifest.info.icon?.path;
    if (iconPath) icon = iconDataUrl(iconPath, unpack(archive, LIMITS, (path) => path === iconPath, input.inflate).files);
  } catch (e) {
    // A package that fails its signature still gets a report, when its contents are unreadable.
    if (signatureFails.length === 0) throw e;
    return { early: unreadable(), ready: true, finish: async () => unreadable() };
  }

  const id = input.id ?? signedId ?? manifest.info.geckoId;
  const hash = await sha256(input.bytes);
  const reputation = checkReputation(input.badList, id, hash, input.listing);
  const unknown = manifest.unknown;
  const reach = { tally: manifest.reach, gaps: unknown.length > 0 ? [`Unknown ${unknown.length > 1 ? 'permissions' : 'permission'}: ${unknown.join(', ')}`] : [] };
  const listing = input.listing.status === 'ok' ? input.listing.listing : null;
  const hardFails = (code: HardFail[]): HardFail[] => dedupe([...signatureFails, ...manifest.hardFails, ...code, ...reputation.hardFails]);
  /** Adds the lines of the manifest behind each finding that came from it. */
  const evidence = (seen: Evidence, failed: HardFail[], axes: Report['axes']): Report['code'] => {
    for (const { rule } of [...failed, ...axes.reach.findings, ...axes.code.findings]) seen.add(rule, 'manifest.json', manifestText, manifestSpot(manifestText, rule));
    return seen.all();
  };
  const shared = {
    rulesVersion: RULES_VERSION,
    store: input.store,
    id,
    signature,
    manifest: manifestText.length > MAX_MANIFEST ? null : mask(manifestText),
    listing,
    analysedAt,
  };
  const packageInfo = (scripts: number): Report['package'] => ({
    name: manifest.info.name,
    description: manifest.info.description,
    version: manifest.info.version,
    manifestVersion: manifest.info.manifestVersion,
    bytes: input.bytes.length,
    sha256: hash,
    files: new Set([...first.files.keys(), ...first.skipped]).size,
    scripts,
    icon,
  });

  const earlyAxes = buildAxes({ reach, code: { tally: new Tally(), gaps: [], none: true }, reputation });
  const earlyFails = hardFails([]);
  const early: Report = {
    ...shared,
    pending: true,
    package: packageInfo(0),
    hardFails: earlyFails,
    axes: earlyAxes,
    code: evidence(new Evidence(), earlyFails, earlyAxes),
    facts: null,
    snapshot: null,
  };

  const { readings, libraries: db } = input;
  const codeKey = `code:${hash}:${chromium}`;
  const libraryKey = `libraries:${hash}:${readings?.database}`;
  const [keptCode, keptLibraries] = (await Promise.all([readings?.get(codeKey), readings?.database ? readings.get(libraryKey) : null])) as [CodeReading | null | undefined, LibraryReading | null];
  const ready = Boolean(keptCode && (keptLibraries || !db));

  const finish = async (): Promise<Report> => {
    let code = keptCode;
    let libraries = keptLibraries;
    // With both kept, the package is never unpacked. With only the library database changed, no script is parsed again.
    if (!code || (db && !libraries)) {
      let unpacked: Unpacked;
      try {
        unpacked = unpack(archive, LIMITS, undefined, input.inflate);
      } catch (e) {
        if (signatureFails.length === 0) throw e;
        return unreadable();
      }
      // The manifest can name any file, so one it names is read whatever its type.
      const named = new Set(manifest.ruleFiles.filter((path) => unpacked.skipped.has(path)));
      if (named.size > 0) for (const [path, bytes] of unpack(archive, LIMITS, (path) => named.has(path), input.inflate).files) unpacked.files.set(path, bytes);
      const finder = db && !libraries ? new LibraryFinder(db) : undefined;
      if (code) {
        if (finder) findLibraries(unpacked.files, finder);
      } else {
        code = await readCode(unpacked.files, manifest, finder);
        // A script can fail to parse because memory ran short, which the next check may not. Its size will not change.
        if (code.unreadable.length === code.tooLarge) readings?.set(codeKey, code);
      }
      if (finder) {
        libraries = libraryReading(finder);
        if (readings?.database) readings.set(libraryKey, libraries);
      }
    }

    // Code: manifest findings and the scripts, then bundled libraries.
    const codeGaps: string[] = [];
    if (code.unreadable.length > 0) codeGaps.push(`${plural(code.unreadable.length, 'script')} could not be read: ${code.unreadable.slice(0, 3).join(', ')}`);
    if (first.unsafePaths.length > 0) codeGaps.push(`${plural(first.unsafePaths.length, 'file')} with unsafe paths skipped`);
    const tally = new Tally(code.code);
    if (libraries) scoreLibraries(libraries.hits, tally);
    else codeGaps.push('Library check did not run');

    const axes = buildAxes({ reach, code: { tally, gaps: codeGaps }, reputation });
    const failed = hardFails(code.hardFails);
    const snapshot = await takeSnapshot({
      rulesVersion: RULES_VERSION,
      name: manifest.info.name,
      version: manifest.info.version,
      lists: { ...manifest.asks, domains: code.domains, libraries: libraries?.seen ?? [] },
      axes,
      hardFails: failed,
      scriptBytes: code.scriptBytes,
      scriptsHash: code.scriptsHash,
      listing,
    });
    return {
      ...shared,
      package: packageInfo(code.scripts),
      hardFails: failed,
      axes,
      code: evidence(new Evidence(code.seen), failed, axes),
      facts: {
        work: sitesRead(manifest.patterns, WORK_SITES),
        ai: sitesRead(manifest.patterns, AI_SITES),
        ...code.services,
        tooLarge: code.tooLarge,
      },
      snapshot,
    };
  };

  return { early, ready, finish };
}

function unreadableReport(input: AnalyseInput, signature: Signature, hardFails: HardFail[], signedId: string | null, analysedAt: string): Report {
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
    analysedAt,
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
