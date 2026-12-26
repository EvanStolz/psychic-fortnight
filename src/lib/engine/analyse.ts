// Runs every check on one package and returns the report. Shared by the server route and browser uploads.

import { buildAxes } from './axes';
import { PackageError, readContainer, verifyCrx } from './crx';
import { Evidence, manifestSpot, mask, MAX_MANIFEST, readableManifest } from './excerpt';
import { Tally } from './findings';
import { sha256 } from './hash';
import { oncePerRule, plainPath, plural } from './helpers';
import type { LibraryDb } from './libs';
import { LibraryFinder, NO_LIBRARIES, scoreLibraries } from './libs';
import type { BadList } from './lists';
import { analyseManifest, parseManifest } from './manifest';
import type { CodeReading, LibraryReading, Readings } from './reading';
import { findLibraries, readCode } from './reading';
import { checkReputation } from './reputation';
import { hardFail } from './rules';
import { AI_SITES, sitesRead, WORK_SITES } from './sites';
import { takeSnapshot } from './snapshot';
import type { HardFail, ListingResult, Report, Signature, Store } from './types';
import { RULES_VERSION } from './types';
import { LIMITS, text, unpack } from './unzip';
import type { Inflate } from './zip';

const MAX_ICON_BYTES = 64 * 1024;
/** Permissions named in a gap. A real package has one or two that are unknown. */
const MAX_NAMED = 10;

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
  const { store, listing: listed, libraries: db, readings } = input;
  const hash = await sha256(input.bytes);
  let failure: unknown;
  const outside = await checkSignature(input).catch((e: unknown) => {
    failure = e;
    return null;
  });
  const { signature = null, signedId = null } = outside ?? {};
  const signatureFails = signature?.status === 'failed' ? [hardFail('signature', signature.detail)] : [];
  /** What every report says, starting from one whose package could not be read. */
  const nothing = { tally: new Tally(), gaps: ['The package could not be read'], none: true };
  const known = checkReputation(input.badList, input.id ?? signedId, hash, listed);
  const unreadable: Report = {
    rulesVersion: RULES_VERSION,
    store,
    id: input.id ?? signedId,
    package: null,
    signature,
    hardFails: [...signatureFails, ...known.hardFails],
    axes: buildAxes({ reach: nothing, code: nothing, reputation: known }),
    code: {},
    manifest: null,
    listing: listed.status === 'ok' ? listed.listing : null,
    facts: null,
    snapshot: null,
    analysedAt: (input.now ?? new Date()).toISOString(),
  };
  /** A package with a hard fail still gets a report when its contents are unreadable. */
  const orUnreadable = <T>(hardFails: HardFail[], read: () => T): T | null => {
    try {
      return read();
    } catch (e) {
      if (hardFails.length === 0) throw e;
      return null;
    }
  };
  const chromium = signedId !== null || store === 'chrome' || store === 'edge';
  const unpackOnly = (only?: (path: string) => boolean) => {
    if (!outside) throw failure;
    return unpack(outside.archive, LIMITS, only, input.inflate);
  };

  const opened = orUnreadable(unreadable.hardFails, () => {
    const first = unpackOnly((path) => MANIFEST_FILES.test(path));
    // Windows and macOS would keep only the last of them.
    if ([...first.files.keys(), ...first.skipped].some((path) => path !== 'manifest.json' && /^manifest\.json[. ]*$/.test(plainPath(path)))) {
      throw new PackageError('The package has two files called manifest.json.');
    }
    const parsed = parseManifest(first.files);
    const manifest = analyseManifest(parsed, first.files, chromium);
    const { icon } = manifest.info;
    return {
      first,
      manifest,
      manifestText: readableManifest(text(first.files.get('manifest.json') ?? new Uint8Array()), parsed),
      icon: icon ? iconDataUrl(icon, unpackOnly((path) => path === icon).files.get(icon)) : null,
    };
  });
  if (!opened) return { early: unreadable, ready: true, finish: async () => unreadable };
  const { first, manifest, manifestText, icon } = opened;
  const { info, unknown } = manifest;

  const id = unreadable.id ?? info.geckoId;
  const reputation = id === unreadable.id ? known : checkReputation(input.badList, id, hash, listed);
  const unnamed = unknown.length - MAX_NAMED;
  const reach = {
    tally: manifest.reach,
    gaps: unknown.length > 0 ? [`Unknown ${unknown.length > 1 ? 'permissions' : 'permission'}: ${unknown.slice(0, MAX_NAMED).join(', ')}${unnamed > 0 ? ` and ${unnamed} more` : ''}`] : [],
  };

  /** The report with what is known about the code so far. */
  const reportWith = (code: Parameters<typeof buildAxes>[0]['code'], scripts: number, codeFails: HardFail[], seen: Evidence): Report => {
    const axes = buildAxes({ reach, code, reputation });
    const hardFails = oncePerRule([...signatureFails, ...manifest.hardFails, ...codeFails, ...reputation.hardFails]);
    for (const { rule } of [...hardFails, ...axes.reach.findings, ...axes.code.findings]) seen.add(rule, 'manifest.json', manifestText, manifestSpot(manifestText, rule));
    const { name, description, version, manifestVersion } = info;
    const files = new Set([...first.files.keys(), ...first.skipped]).size;
    return {
      ...unreadable,
      id,
      package: { name, description, version, manifestVersion, bytes: input.bytes.length, sha256: hash, files, scripts, icon },
      hardFails,
      axes,
      code: seen.all(),
      manifest: manifestText.length > MAX_MANIFEST ? null : mask(manifestText),
    };
  };
  const early: Report = { ...reportWith({ tally: new Tally(), gaps: [], none: true }, 0, [], new Evidence()), pending: true };

  const codeKey = `code:${hash}:${chromium}`;
  const libraryKey = readings?.database ? `libraries:${hash}:${readings.database}` : null;
  const [keptCode, keptLibraries] = (await Promise.all([readings?.get(codeKey), libraryKey && readings?.get(libraryKey)])) as [CodeReading | null | undefined, LibraryReading | null | undefined];

  /** With both readings kept, the package is never unpacked. With only the library database changed, no script is parsed again. */
  const readPackage = async (): Promise<{ code: CodeReading; libraries: LibraryReading | null } | null> => {
    if (keptCode && (keptLibraries || !db)) return { code: keptCode, libraries: keptLibraries ?? null };
    const files = orUnreadable(early.hardFails, () => {
      const unpacked = unpackOnly();
      // The manifest can name any file, so one it names is read whatever its type.
      const rules = new Set(manifest.ruleFiles.map(plainPath));
      const named = new Set([...unpacked.skipped].filter((path) => rules.has(plainPath(path))));
      return named.size > 0 ? new Map([...unpacked.files, ...unpackOnly((path) => named.has(path)).files]) : unpacked.files;
    });
    if (!files) return null;
    const finder = db && !keptLibraries ? new LibraryFinder(db) : undefined;
    const code = keptCode ?? (await readCode(files, manifest, finder));
    if (keptCode && finder) findLibraries(files, finder);
    // A script can fail to parse because memory ran short, which the next check may not. Its size will not change.
    if (!keptCode && code.unreadable.length === code.tooLarge) readings?.set(codeKey, code);
    const libraries = finder ? finder.reading() : (keptLibraries ?? null);
    if (finder && libraries && libraryKey) readings?.set(libraryKey, libraries);
    return { code, libraries };
  };

  const finish = async (): Promise<Report> => {
    const read = await readPackage();
    if (!read) return reportWith(nothing, 0, [], new Evidence());
    const { code, libraries } = read;
    const gaps: string[] = [];
    if (code.unreadable.length > 0) gaps.push(`${plural(code.unreadable.length, 'script')} could not be read: ${code.unreadable.slice(0, 3).join(', ')}`);
    if (code.unreadableRules.length > 0) gaps.push(`${plural(code.unreadableRules.length, 'rule file')} could not be read: ${code.unreadableRules.slice(0, 3).join(', ')}`);
    if (first.unsafePaths.length > 0) gaps.push(`${plural(first.unsafePaths.length, 'file')} with unsafe paths skipped`);
    const { unreadScripts } = manifest;
    if (unreadScripts.length > 0) gaps.push(`${plural(unreadScripts.length, 'script')} without a .js ending not read: ${unreadScripts.slice(0, 3).join(', ')}`);
    if (!libraries) gaps.push(NO_LIBRARIES);
    const tally = new Tally(code.code);
    scoreLibraries(libraries?.hits ?? [], tally);

    const report = reportWith({ tally, gaps }, code.scripts, code.hardFails, new Evidence(code.seen));
    const lists = { ...manifest.asks, domains: code.domains, libraries: libraries?.seen ?? [] };
    const facts = { work: sitesRead(manifest.patterns, WORK_SITES), ai: sitesRead(manifest.patterns, AI_SITES), ...code.services, unread: code.tooLarge + unreadScripts.length };
    return { ...report, facts, snapshot: await takeSnapshot(report, info, lists, code) };
  };

  return { early, ready: Boolean(keptCode && (keptLibraries || !db)), finish };
}

/** Checks who signed the package, and that it is the one that was asked for. */
async function checkSignature({ bytes, store, id }: AnalyseInput): Promise<{ signature: Signature; archive: Uint8Array; signedId: string | null }> {
  const container = readContainer(bytes);
  if (container.kind === 'crx2') throw new PackageError('This is an old CRX2 package, which browsers no longer install.');
  if (container.kind === 'crx3') {
    const { archive, declaredId: signedId } = container.header;
    const signature = await verifyCrx(container.header);
    const isOther = signature.status === 'verified' && id && signedId !== id;
    return { signature: isOther ? { status: 'failed', detail: `The package is signed as ${signedId}, not ${id}.` } : signature, archive, signedId };
  }
  const plainZip = (status: Signature['status'], detail: string) => ({ signature: { status, detail }, archive: container.archive, signedId: null });
  if (store === 'firefox') return plainZip('store-delivered', 'Downloaded from addons.mozilla.org, which signs every listed add-on.');
  // Chrome and Edge sign everything they serve, so a zip in place of a package is not the store's own.
  if (store) return plainZip('failed', 'The download is a plain zip without the signature this store adds.');
  return plainZip('unsigned', 'A plain zip has no signature to check.');
}

/** Shown only in an <img>, where an SVG cannot run scripts or load anything. */
const ICON_TYPES = new Map([['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['svg', 'image/svg+xml']]);

function iconDataUrl(path: string, bytes: Uint8Array | undefined): string | null {
  const type = ICON_TYPES.get(path.slice(path.lastIndexOf('.') + 1).toLowerCase());
  if (!bytes?.length || !type || bytes.length > MAX_ICON_BYTES) return null;
  return `data:${type};base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}`;
}
