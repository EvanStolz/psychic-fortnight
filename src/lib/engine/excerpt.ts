// The lines of source behind a finding. They are plain text for the page to show, and are never run.

import { hostReach, isHostPattern } from './manifest';
import { SECRETS, STORE_UPDATE_HOSTS } from './rules';

/** Excerpts kept for one finding. */
export const MAX_EXCERPTS = 3;
const AROUND = 8;
const MAX_LINE = 240;
/** A longer line is minified code, so only the part around the finding is kept. */
const MINIFIED = 400;
const PART = 160;
const MAX_MARK = 320;
/** Masking looks this far past an excerpt, so a key cut off by its edge is still caught. */
const MARGIN = 400;
export const MAX_MANIFEST = 60_000;

export interface Excerpt {
  path: string;
  /** Line number of the first line. */
  from: number;
  lines: string[];
  /** Line number of the finding. */
  hit: number;
  /** Where the finding is in its line. Set only for minified code, where the line is a part of a longer one. */
  mark?: [number, number];
}

/** Excerpts by rule. */
export class Evidence {
  private readonly byRule: Map<string, Excerpt[]>;

  constructor(from: Record<string, Excerpt[]> = {}) {
    this.byRule = new Map(Object.entries(from));
  }

  add(rule: string, path: string, source: string, start: number, end = start): void {
    const list = this.byRule.get(rule) ?? [];
    if (start < 0 || list.length >= MAX_EXCERPTS) return;
    const next = excerptAt(path, source, start, end);
    if (list.some((e) => e.path === path && e.hit === next.hit)) return;
    this.byRule.set(rule, [...list, next]);
  }

  all(): Record<string, Excerpt[]> {
    return Object.fromEntries(this.byRule);
  }
}

export function excerptAt(path: string, source: string, start: number, end: number): Excerpt {
  const hit = lineOf(source, start);
  const lineStart = start === 0 ? 0 : source.lastIndexOf('\n', start - 1) + 1;
  const newline = source.indexOf('\n', start);
  const lineEnd = newline < 0 ? source.length : newline;

  if (lineEnd - lineStart > MINIFIED) {
    const stop = Math.max(start + 1, Math.min(end, start + MAX_MARK, lineEnd));
    const a = Math.max(lineStart, start - PART);
    const b = Math.min(lineEnd, stop + PART);
    return { path, from: hit, lines: [masked(source, a, b)], hit, mark: [start - a, stop - a] };
  }

  let a = lineStart;
  let from = hit;
  for (; from > 1 && hit - from < AROUND; from--) a = a < 2 ? 0 : source.lastIndexOf('\n', a - 2) + 1;
  let b = lineEnd;
  for (let i = 0; i < AROUND && b < source.length; i++) {
    const next = source.indexOf('\n', b + 1);
    b = next < 0 ? source.length : next;
  }
  // A neighbour can be minified, and masking a long stretch would be slow, so far lines are cut before masking.
  const lines: string[] = [];
  for (let at = a; at <= b; ) {
    const n = source.indexOf('\n', at);
    const stop = n < 0 || n > b ? b : n;
    lines.push(clip(masked(source, at, Math.min(stop, at + MAX_LINE + 1))));
    at = stop + 1;
  }
  return { path, from, lines, hit };
}

function clip(line: string): string {
  const clean = line.replace(/\r$/, '');
  return clean.length > MAX_LINE ? `${clean.slice(0, MAX_LINE)}…` : clean;
}

/** A slice of the source with keys hidden. The length never changes, so positions still match. */
function masked(source: string, a: number, b: number): string {
  const from = Math.max(0, a - MARGIN);
  return mask(source.slice(from, b + MARGIN)).slice(a - from, b - from);
}

const KEYS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END|$)/g, ...SECRETS.map((s) => new RegExp(s.re.source, 'g'))];
/** A long run with both cases and digits is probably key data. This also covers the later lines of a key. */
const KEY_DATA = /[A-Za-z0-9+/=]{40,}/g;

/** Hides keys and tokens, since a report is public. Keeps the first four characters. */
export function mask(source: string): string {
  const hide = (m: string): string => m.slice(0, 4) + m.slice(4).replace(/[^\r\n]/g, '•');
  let out = source;
  for (const re of KEYS) out = out.replace(re, hide);
  return out.replace(KEY_DATA, (m) => (/[a-z]/.test(m) && /[A-Z]/.test(m) && /\d/.test(m) ? hide(m) : m));
}

export function lineOf(source: string, offset: number): number {
  let line = 1;
  for (let i = source.indexOf('\n'); i >= 0 && i < offset; i = source.indexOf('\n', i + 1)) line++;
  return line;
}

/** The manifest as shown: its own text, or laid out over lines when it was packed into a few. */
export function readableManifest(raw: string, parsed: unknown): string {
  return raw.split('\n', 5).length < 5 ? JSON.stringify(parsed, null, 2) : raw;
}

/** Where a manifest asks for what a rule scored, or -1. */
export function manifestSpot(manifest: string, rule: string): number {
  const everySite = (s: string): boolean => isHostPattern(s) && hostReach([s]).all;
  if (rule.startsWith('perm:')) {
    const optional = rule.endsWith(':optional');
    const name = rule.slice(5, optional ? -9 : undefined);
    return inList(manifest, optional ? 'optional_permissions' : 'permissions', (s) => s === name);
  }
  switch (rule) {
    case 'host:all':
    case 'host:many':
    case 'host:some': {
      const test = rule === 'host:all' ? everySite : isHostPattern;
      for (const key of ['host_permissions', 'permissions']) {
        const at = inList(manifest, key, test);
        if (at >= 0) return at;
      }
      return inList(manifest, 'matches', test, Math.max(0, manifest.indexOf('"content_scripts"')));
    }
    case 'host:all:optional': {
      const at = inList(manifest, 'optional_host_permissions', everySite);
      return at >= 0 ? at : inList(manifest, 'optional_permissions', everySite);
    }
    case 'combo:cookies-all':
      return inList(manifest, 'permissions', (s) => s === 'cookies');
    case 'early-page-script':
      return manifest.indexOf('"MAIN"');
    case 'external-any':
      return manifest.indexOf('"externally_connectable"');
    case 'mv2':
      return manifest.indexOf('"manifest_version"');
    case 'csp-remote':
      return manifest.indexOf('"content_security_policy"');
    case 'off-store-updates':
      return offStoreUpdate(manifest);
    default:
      return -1;
  }
}

/** The first update address that is not a store's. */
function offStoreUpdate(manifest: string): number {
  for (const m of manifest.matchAll(/"update_url"\s*:\s*"([^"]*)"/g)) {
    if (![...STORE_UPDATE_HOSTS].some((host) => m[1]?.includes(`//${host}/`))) return m.index;
  }
  return -1;
}

/** The first text that passes in any list with this key. */
function inList(manifest: string, key: string, test: (s: string) => boolean, from = 0): number {
  const lists = new RegExp(`"${key}"\\s*:\\s*\\[`, 'g');
  lists.lastIndex = from;
  for (let list = lists.exec(manifest); list; list = lists.exec(manifest)) {
    const item = /"((?:[^"\\]|\\.)*)"|\]/g;
    item.lastIndex = lists.lastIndex;
    for (let m = item.exec(manifest); m && m[1] !== undefined; m = item.exec(manifest)) if (test(m[1])) return m.index;
  }
  return -1;
}
