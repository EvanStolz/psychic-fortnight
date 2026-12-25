// Reads every script as a syntax tree and scores what the code does. Strings and comments never match a rule.

import { addDomains } from './domains';
import type { Spot } from './excerpt';
import { Evidence, lineOf } from './excerpt';
import { Tally } from './findings';
import { Grams } from './grams';
import { conditionFrom, isSecurityHeader, limitedTo } from './headers';
import { attempt, fileName, isRecord, oncePerRule, plainPath } from './helpers';
import type { LibraryFinder } from './libs';
import { parseLooseJson } from './manifest';
import type { ScriptFacts } from './nodes';
import { ODD_NAME, ScriptReader } from './nodes';
import { ALWAYS_PARSE, findPlaces } from './prefilter';
import { hardFail, MANY_SITES } from './rules';
import type { CleanBodies } from './script';
import { readScript } from './script';
import type { Services } from './services';
import { ServiceNames } from './services';
import type { HardFail } from './types';
import { text } from './unzip';

/** Scripts larger than this are not parsed and count as not analysed. */
export const MAX_SCRIPT_BYTES = 12 * 1024 * 1024;
/** This many `_0x1a2b`-style names in one file marks it as machine-obfuscated. */
export const OBFUSCATED_NAMES = 20;

export interface CodeResult {
  code: Tally;
  hardFails: HardFail[];
  scripts: number;
  /** Scripts that could not be parsed or were too large. */
  unreadable: string[];
  /** Header rule files the manifest names that are missing or could not be parsed. */
  unreadableRules: string[];
  /** Domains the scripts name. */
  domains: Set<string>;
  services: Services;
  /** Scripts too large to look through at all. */
  tooLarge: number;
  /** The lines behind each finding and hard fail. */
  seen: Evidence;
}

export const SCRIPT = /\.(m|c)?js$/i;

type Files = Map<string, Uint8Array>;

/**
 * Adds to `code` when given, so manifest and code findings share one Code axis. `webScripts` is from the manifest: a
 * list when only those scripts reach web pages and Chrome keeps outside scripts off the extension's own pages.
 * `libraries` gets to read each script too, so none is opened twice.
 */
export function analyseCode(files: Files, ruleFiles: string[], code = new Tally(), webScripts: string[] | null = null, libraries?: LibraryFinder): CodeResult {
  const scores = new Scores(code);
  const unreadable: string[] = [];
  let scripts = 0;
  let tooLarge = 0;
  const domains = new Set<string>();
  const services = new ServiceNames();
  const bodies: CleanBodies = new Map();
  const grams = new Grams();

  for (const [path, bytes] of files) {
    if (/\.wasm$/i.test(path)) code.add('binary', path);
    if (!SCRIPT.test(path)) continue;
    const source = openScript(bytes, grams);
    libraries?.read(path, source, grams);
    if (isMacLeftover(bytes)) continue;
    scripts++;
    if (source === null) {
      unreadable.push(`${path} (too large)`);
      tooLarge++;
      continue;
    }
    addDomains(source, domains, services);
    const places = source.length > ALWAYS_PARSE ? findPlaces(source, grams) : null;
    if (places?.length === 0) continue;
    const script = readScript(source, () => new ScriptReader(source), bodies, places);
    if (script) scores.addScript(path, source, script.facts());
    // JSON saved as .js is a syntax error in a browser too, so it can only be read as data.
    else if (!attempt(() => parseLooseJson(source) !== undefined)) unreadable.push(path);
  }

  scores.addRemoteCode(files, webScripts, grams);
  const rules = new Map(ruleFiles.map((path) => [plainPath(path), path]));
  const unread = new Map(rules);
  for (const [path, bytes] of files) {
    const plain = plainPath(path);
    if (rules.has(plain) && scores.addRuleFile(path, text(bytes))) unread.delete(plain);
  }
  scores.addRemovals();
  return { code, hardFails: oncePerRule(scores.hardFails), scripts, unreadable, unreadableRules: [...unread.values()], domains, services: services.all(), tooLarge, seen: scores.seen };
}

/** The text of a script, which `grams` then holds, or null when it is too large to look through. */
export function openScript(bytes: Uint8Array, grams: Grams): string | null {
  if (bytes.length > MAX_SCRIPT_BYTES) return null;
  const source = text(bytes);
  grams.load(source);
  return source;
}

/** macOS adds `._name.js` files that hold folder settings, marked by these four bytes. */
const isMacLeftover = (bytes: Uint8Array): boolean => [0, 5, 0x16, 7].every((b, i) => bytes[i] === b);

const placeOf = ([path, source, start]: Spot): string => `${path}:${lineOf(source, start)}`;

/** Turns what the scripts and rule files do into findings. Some can only be scored once every file has been read. */
class Scores {
  readonly hardFails: HardFail[] = [];
  readonly seen = new Evidence();
  private readonly imports: { path: string; spot: Spot }[] = [];
  private readonly loads: { path: string; how: string; spot: Spot }[] = [];
  private readonly removals: { header: string; where: string; sites: string[] | null; spot: Spot }[] = [];

  constructor(private readonly code: Tally) {}

  addScript(path: string, source: string, { found, imports, loads, removals, oddNames, network }: ScriptFacts): void {
    const spotOf = (node: { start: number; end: number }): Spot => [path, source, node.start, node.end];
    for (const { rule, node, what } of found) {
      const spot = spotOf(node);
      this.code.add(rule, what ? `${what} at ${placeOf(spot)}` : placeOf(spot));
      this.seen.add(rule, ...spot);
    }
    for (const node of imports) this.imports.push({ path, spot: spotOf(node) });
    for (const { node, how } of loads) this.loads.push({ path, how, spot: spotOf(node) });
    for (const { node, header, sites } of removals) this.removals.push({ header, where: `at ${placeOf(spotOf(node))}`, sites, spot: spotOf(node) });
    if (oddNames < OBFUSCATED_NAMES) return;
    const first = source.search(ODD_NAME);
    this.code.add('obfuscated', path);
    this.seen.add('obfuscated', path, source, first);
    if (network) this.fail('obfuscated-network', `${path} hides its code and talks to the network.`, [[path, source, first]]);
  }

  /** Scripts from the internet: a hard fail, unless nothing runs them or Chrome would block them. */
  addRemoteCode(files: Files, webScripts: string[] | null, grams: Grams): void {
    // Firebase's push worker is often left in the package. Nothing runs it unless another file names it.
    const imported = namedElsewhere(this.imports.map(({ path }) => path), files, /\.(m?js|cjs|json|html?)$/i, grams);
    for (const { path, spot } of this.imports) {
      if (imported.has(path)) this.fail('remote-code', `importScripts of a remote URL at ${placeOf(spot)}.`, [spot]);
    }
    // A page the visitor opens can get a script when the manifest puts it there, or another script names it and might.
    const inPages = new Set(webScripts?.map(plainName));
    const reachesPages = (path: string): boolean => !webScripts || inPages.has(plainName(path));
    const loaded = namedElsewhere(this.loads.flatMap(({ path }) => (reachesPages(path) ? [] : path)), files, /\.(m?js|cjs|json)$/i, grams);
    for (const { path, how, spot } of this.loads) {
      if (reachesPages(path) || loaded.has(path)) this.fail('remote-code', `${how} at ${placeOf(spot)}.`, [spot]);
      else {
        this.code.add('remote-own', placeOf(spot));
        this.seen.add('remote-own', ...spot);
      }
    }
  }

  /** declarativeNetRequest rule files that remove page security headers. False when one could not be read. */
  addRuleFile(path: string, source: string): boolean {
    // Ad blockers ship many megabytes of rules, and few name a header.
    if (!/content-security-policy|x-frame-options|\\u/i.test(source)) return true;
    const rules = attempt(() => parseLooseJson(source));
    if (!Array.isArray(rules)) return false;
    for (const rule of rules) {
      if (!isRecord(rule) || !isRecord(rule.action) || rule.action.type !== 'modifyHeaders') continue;
      const sites = isRecord(rule.condition) ? limitedTo(conditionFrom(rule.condition)) : null;
      for (const h of list(rule.action.responseHeaders)) {
        if (!isRecord(h) || typeof h.header !== 'string' || !isSecurityHeader(h.header) || h.operation !== 'remove') continue;
        this.removals.push({ header: h.header, where: `in ${path}`, sites, spot: [path, source, source.indexOf(`"${h.header}"`)] });
      }
    }
    return true;
  }

  /** Removing security headers is a hard fail on every site or on many of them, and points when it stays on a few. */
  addRemovals(): void {
    const everywhere = this.removals.find((r) => r.sites === null);
    const sites = new Set(this.removals.flatMap((r) => r.sites ?? []));
    if (everywhere) this.fail('strips-headers', `Removes ${everywhere.header} ${everywhere.where}.`, [everywhere.spot]);
    else if (sites.size >= MANY_SITES) this.fail('strips-headers', `Removes them on ${sites.size} sites.`, this.removals.map((r) => r.spot));
    else {
      for (const { header, where, sites: on, spot } of this.removals) {
        this.code.add('strips-some', `${header} on ${on?.join(', ') || 'chosen tabs'} ${where}`);
        this.seen.add('strips-some', ...spot);
      }
    }
  }

  private fail(rule: Parameters<typeof hardFail>[0], detail: string, spots: Spot[]): void {
    this.hardFails.push(hardFail(rule, detail));
    for (const spot of spots) this.seen.add(rule, ...spot);
  }
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Windows and macOS ignore case, so `SW.js` in the manifest starts `sw.js`. */
const plainName = (path: string): string => fileName(path).toLowerCase();

/** How many characters to look through, about a second's worth. Only a package made to keep this busy needs more. */
const MAX_LOOK = 1e9;
/** What asking `grams` about a name costs, in characters looked through. */
const ASK = 20;

/** Those of `paths` that another file names, or might when there was too much to look through. */
function namedElsewhere(paths: string[], files: Files, by: RegExp, grams: Grams): Set<string> {
  const named = new Set(paths);
  const left = new Map([...named].map((path) => [path, plainName(path)]));
  let looked = 0;
  for (const [other, bytes] of files) {
    if (left.size === 0) break;
    if (!by.test(other)) continue;
    const source = text(bytes).toLowerCase();
    grams.load(source);
    for (const [path, name] of left) {
      if (looked > MAX_LOOK) return named;
      looked += ASK;
      if (other === path || !grams.mayContain(name)) continue;
      looked += source.length;
      if (source.includes(name)) left.delete(path);
    }
  }
  for (const path of left.keys()) named.delete(path);
  return named;
}
