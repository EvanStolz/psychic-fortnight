// Reads manifest.json and scores what the extension is allowed to do.

import { Tally } from './findings';
import type { JsonObject } from './helpers';
import { attempt, isRecord, unique } from './helpers';
import { hardFail, MANY_SITES, NO_REACH, optional, permissionRule, REACH_RULES, STORE_UPDATE_HOSTS } from './rules';
import type { HardFail } from './types';
import { text } from './unzip';

export interface ManifestResult {
  info: {
    name: string;
    /** Empty when there is none. */
    description: string;
    version: string;
    manifestVersion: number;
    /** Firefox add-on ID, when declared. */
    geckoId: string | null;
    /** The path of the best icon for a report. */
    icon: string | null;
  };
  reach: Tally;
  code: Tally;
  hardFails: HardFail[];
  /** Permissions the rules do not know. */
  unknown: string[];
  /** Scripts it names that are not read, since their names do not say they are scripts. Browsers may run them all the same. */
  unreadScripts: string[];
  /** Files holding declarativeNetRequest rules, to check for header stripping. */
  ruleFiles: string[];
  /**
   * The scripts put into web pages, when those are the only way its code gets there and Chrome keeps outside scripts off
   * the extension's own pages. Null otherwise.
   */
  webScripts: string[] | null;
  /** What the manifest asks for, with hosts as names and `*` for every site. */
  asks: { permissions: string[]; optional: string[]; hosts: string[]; optionalHosts: string[] };
  /** The host patterns it is given at install, as written. */
  patterns: string[];
}

/** The stores allow 132 characters, and Firefox a few more. */
const MAX_DESCRIPTION = 300;
/** The stores allow 75 characters, and the library keeps this many. */
const MAX_NAME = 200;
const MAX_VERSION = 64;
/** The IDs Firefox accepts, which is stricter than what someone may paste. */
const VALID_ID = /^(\{[0-9a-f-]{36}\}|[a-z0-9._-]{0,99}@[a-z0-9._-]{1,99})$/i;

export const SCRIPT = /\.(m|c)?js$/i;

export class ManifestError extends Error {}

export function parseManifest(files: Map<string, Uint8Array>): JsonObject {
  const raw = files.get('manifest.json');
  if (!raw) throw new ManifestError('The package has no manifest.json.');
  const parsed = parseLooseJson(text(raw));
  if (!isRecord(parsed)) throw new ManifestError('manifest.json is not an object.');
  return parsed;
}

/** Chrome accepts comments and trailing commas in manifests, so this does too. */
export function parseLooseJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    try {
      return JSON.parse(strictJson(source));
    } catch {
      throw new ManifestError('manifest.json is not valid JSON.');
    }
  }
}

/**
 * Without comments and trailing commas. Reads one character at a time, since a pattern that repeats a group runs out of
 * stack on a string of a few megabytes.
 */
function strictJson(source: string): string {
  let out = '';
  let inString = false;
  /** A comma that is kept only when something follows it. */
  let comma = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (inString) {
      out += c;
      if (c === '\\') out += source[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (c === '/' && source[i + 1] === '*') {
      i = source.indexOf('*/', i + 2);
      if (i < 0) break;
      i++;
    } else if (c === ',') {
      out += comma;
      comma = c;
    } else {
      if (c === '"') inString = true;
      if (!/\s/.test(c as string)) {
        if (c !== '}' && c !== ']') out += comma;
        comma = '';
      }
      out += c;
    }
  }
  return out;
}

/** `chromium` is for a package known to be for Chrome or Edge, which ignore the settings meant for Firefox. */
export function analyseManifest(manifest: JsonObject, files: Map<string, Uint8Array>, chromium = false): ManifestResult {
  const mv = typeof manifest.manifest_version === 'number' ? manifest.manifest_version : 2;
  const contentScripts = records(manifest.content_scripts);
  // Host patterns also hide in the permission lists of Manifest V2.
  const asked = permissionNames(manifest.permissions);
  const askedLater = permissionNames(manifest.optional_permissions);
  const permissions = asked.filter((p) => !isHostPattern(p));
  const atInstall = new Set(permissions);
  const later = askedLater.filter((p) => !isHostPattern(p));
  const hosts = [...strings(manifest.host_permissions), ...asked.filter(isHostPattern), ...contentScripts.flatMap((cs) => strings(cs.matches))];
  const hostsLater = [...strings(manifest.optional_host_permissions), ...askedLater.filter(isHostPattern)];

  const reach = new Tally();
  const everyPermission = [...permissions, ...later.filter((p) => !atInstall.has(p))];
  for (const p of everyPermission) {
    const rule = permissionRule(p);
    if (rule && atInstall.has(p)) reach.add(`perm:${p}`, undefined, rule);
    else if (rule) reach.add(`perm:${p}:optional`, undefined, optional(rule));
  }

  const { all: everySite, count: sites } = hostReach(hosts);
  if (everySite) reach.add('host:all');
  else if (sites > 0) reach.add(sites >= MANY_SITES ? 'host:many' : 'host:some', `${sites} sites`);
  if (!everySite && hostReach(hostsLater).all) reach.add('host:all:optional', undefined, optional(REACH_RULES['host:all']));
  if (everySite && permissions.includes('cookies')) reach.add('combo:cookies-all');
  for (const cs of contentScripts) {
    if (cs.world === 'MAIN' && cs.run_at === 'document_start' && hostReach(strings(cs.matches)).all) reach.add('early-page-script', strings(cs.js).join(', '));
  }
  const external = manifest.externally_connectable;
  if (isRecord(external) && (strings(external.ids).includes('*') || hostReach(strings(external.matches)).all)) reach.add('external-any');
  if (mv < 3) reach.add('mv2');

  const background = isRecord(manifest.background) ? manifest.background : {};
  const scripts = [...contentScripts.flatMap((cs) => strings(cs.js)), ...strings(background.scripts), ...strings([background.service_worker])];

  const code = new Tally();
  const remote = remoteScriptSources(manifest.content_security_policy);
  if (remote.length > 0) code.add('csp-remote', `manifest.json: ${remote.join(' ')}`);

  // Manifest V3 lets the extension's own pages run only packaged scripts, except sandboxed ones.
  const injects = ['scripting', 'userScripts', 'debugger'].some((p) => permissions.includes(p) || later.includes(p));
  const ownPagesAreSafe = chromium && mv >= 3 && manifest.sandbox === undefined && !injects;
  const network = manifest.declarative_net_request;
  const message = (value: string): string => resolveMessage(value, manifest, files);
  const description = message(string(manifest.description) ?? '');

  return {
    info: {
      name: message(string(manifest.name) ?? 'Unnamed').slice(0, MAX_NAME),
      description: description.startsWith('__MSG_') ? '' : description.trim().slice(0, MAX_DESCRIPTION),
      version: (string(manifest.version) ?? '0').slice(0, MAX_VERSION),
      manifestVersion: mv,
      geckoId: geckoId(manifest),
      icon: pickIcon(manifest.icons),
    },
    reach,
    code,
    hardFails: offStoreUpdates(manifest, chromium),
    unknown: unique(everyPermission).filter((p) => !permissionRule(p) && !NO_REACH.has(p)),
    unreadScripts: unique(scripts).filter((path) => !SCRIPT.test(path)),
    ruleFiles: isRecord(network) ? records(network.rule_resources).flatMap((r) => string(r.path) ?? []) : [],
    webScripts: ownPagesAreSafe ? contentScripts.flatMap((cs) => strings(cs.js)) : null,
    asks: { permissions, optional: later, hosts: hostNames(hosts), optionalHosts: hostNames(hostsLater) },
    patterns: hosts,
  };
}

/** A few permissions are written with their settings, such as `{"fileSystem": ["write"]}`. */
function permissionNames(list: unknown): string[] {
  return Array.isArray(list) ? list.flatMap((p) => (typeof p === 'string' ? p : isRecord(p) ? Object.keys(p) : [])) : [];
}

export function isHostPattern(p: string): boolean {
  return p === '<all_urls>' || p.includes('://');
}

function hostNames(patterns: string[]): string[] {
  return hostReach(patterns).all ? ['*'] : patterns.flatMap((p) => /^[a-z*-]+:\/\/(?:\*\.)?([^/]+)/i.exec(p)?.[1]?.toLowerCase() ?? []);
}

/** How far a set of match patterns reaches: everywhere, or how many distinct hosts. */
export function hostReach(patterns: string[]): { all: boolean; count: number } {
  const hosts = new Set<string>();
  for (const p of patterns) {
    const [, scheme, host] = p === '<all_urls>' ? [p, '*', '*'] : (/^([a-z*-]+):\/\/([^/]*)/i.exec(p) ?? []);
    if (scheme === undefined || host === undefined || scheme === 'file') continue;
    if (host === '*' || host === '') return { all: true, count: 0 };
    hosts.add(host.toLowerCase().replace(/^\*\./, ''));
  }
  return { all: false, count: hosts.size };
}

/** Firefox settings, under either name they go by. */
function geckoSettings(manifest: JsonObject): JsonObject[] {
  return [manifest.browser_specific_settings, manifest.applications].flatMap((s) => (isRecord(s) && isRecord(s.gecko) ? [s.gecko] : []));
}

export function geckoId(manifest: JsonObject): string | null {
  return strings(geckoSettings(manifest).map((gecko) => gecko.id)).find((id) => VALID_ID.test(id)) ?? null;
}

/** Updates served from anywhere but the store let the publisher ship unreviewed code. */
function offStoreUpdates(manifest: JsonObject, chromium: boolean): HardFail[] {
  const urls = strings([manifest.update_url, ...(chromium ? [] : geckoSettings(manifest).map((gecko) => gecko.update_url))]);
  const hosts = urls.map((url) => attempt(() => new URL(url).hostname) ?? url);
  return hosts.filter((host) => !STORE_UPDATE_HOSTS.has(host)).map((host) => hardFail('off-store-updates', `Updates come from ${host}.`));
}

/** Script sources in the extension's own CSP that load code from the network. */
export function remoteScriptSources(csp: unknown): string[] {
  return strings(isRecord(csp) ? Object.values(csp) : [csp]).flatMap((policy) =>
    policy.split(';').flatMap((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/);
      if (name !== 'script-src' && name !== 'default-src') return [];
      return sources.filter((s) => /^(https?:|\*|wss?:)/i.test(s) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(s));
    }),
  );
}

/** The largest icon a report can show well, or else the largest. */
function pickIcon(icons: unknown): string | null {
  const score = (size: number): number => (size >= 48 && size <= 128 ? 1000 + size : size);
  let best: { path: string; score: number } | null = null;
  for (const [size, path] of isRecord(icons) ? Object.entries(icons) : []) {
    const mine = score(Number(size));
    if (typeof path === 'string' && Number.isFinite(mine) && (!best || mine > best.score)) best = { path, score: mine };
  }
  return best && best.path.replace(/^\//, '');
}

/** Resolves `__MSG_name__` from the default locale. */
function resolveMessage(value: string, manifest: JsonObject, files: Map<string, Uint8Array>): string {
  const key = /^__MSG_(.+)__$/.exec(value)?.[1]?.toLowerCase();
  const raw = files.get(`_locales/${string(manifest.default_locale) ?? 'en'}/messages.json`) ?? files.get('_locales/en/messages.json');
  if (!key || !raw) return value;
  const messages = attempt(() => parseLooseJson(text(raw)));
  const entries = isRecord(messages) ? Object.entries(messages) : [];
  return strings(entries.map(([k, v]) => k.toLowerCase() === key && isRecord(v) && v.message))[0] ?? value;
}

const string = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const records = (v: unknown): JsonObject[] => (Array.isArray(v) ? v.filter(isRecord) : []);
