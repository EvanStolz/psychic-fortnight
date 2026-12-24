// The facts about one version that a later version is compared with. Small, since the library saves one per extension.

import { sha256 } from './hash';
import { isRecord, unique } from './helpers';
import { developerPolicy, publisherName } from './listing';
import type { AxisName, Listing, Report } from './types';

type Scored = Exclude<AxisName, 'change'>;

export interface Snapshot {
  v: 1;
  rulesVersion: number;
  name: string;
  version: string;
  /** Sorted. Host patterns are in `hosts`. */
  permissions: string[];
  optional: string[];
  /** `*` stands for every site. */
  hosts: string[];
  optionalHosts: string[];
  /** Each axis's total. Null when nothing on it ran. */
  points: Record<Scored, number | null>;
  findings: [rule: string, points: number][];
  hardFails: string[];
  /** Domains the code names. */
  domains: string[];
  /** Every bundled library found, with a known flaw or not. */
  libraries: string[];
  scriptBytes: number;
  scriptsHash: string;
  /** Null when the listing could not be read. */
  listing: Record<(typeof CONTACTS)[number], string | null> | null;
  /** Hashes of full lists that were too long to keep. */
  cut: Partial<Record<Capped, string>>;
}

const SCORED = ['reach', 'code', 'reputation'] as const;
const CONTACTS = ['publisher', 'email', 'website', 'privacyPolicy'] as const;
const CAPPED = ['permissions', 'optional', 'hosts', 'optionalHosts', 'domains', 'libraries'] as const;
type Capped = (typeof CAPPED)[number];
type Scripts = Pick<Snapshot, 'scriptBytes' | 'scriptsHash'>;

export const MAX_LIST = 150;
const MAX_TEXT = 200;

/** `lists` are in full. Long ones are cut here, and a hash of the whole list still shows whether it changed. */
export async function takeSnapshot(report: Report, { name, version }: { name: string; version: string }, lists: Record<Capped, string[]>, { scriptBytes, scriptsHash }: Scripts): Promise<Snapshot> {
  const cut: Snapshot['cut'] = {};
  const kept = { ...lists };
  for (const key of CAPPED) {
    const all = unique(lists[key]).sort();
    if (all.length > MAX_LIST) cut[key] = (await sha256(all.join('\n'))).slice(0, 32);
    kept[key] = all.slice(0, MAX_LIST).map((s) => s.slice(0, 100));
  }
  const { axes, hardFails, listing, rulesVersion } = report;
  const total = (axis: Scored): number | null => (axes[axis].status === 'not-analysed' ? null : axes[axis].points);
  return {
    v: 1,
    rulesVersion,
    name: name.slice(0, MAX_TEXT),
    version: version.slice(0, 64),
    ...kept,
    points: { reach: total('reach'), code: total('code'), reputation: total('reputation') },
    findings: SCORED.flatMap((axis) => axes[axis].findings.map((f): [string, number] => [f.rule.slice(0, 100), f.points])).slice(0, MAX_LIST),
    hardFails: hardFails.map((f) => f.rule),
    scriptBytes,
    scriptsHash,
    listing: listing && contacts(listing),
    cut,
  };
}

export async function hashScripts(scripts: [path: string, body: Uint8Array][]): Promise<Scripts> {
  const bodies = await Promise.all(scripts.map(async ([path, body]) => `${path} ${await sha256(body)}`));
  return {
    scriptBytes: scripts.reduce((sum, [, body]) => sum + body.length, 0),
    scriptsHash: (await sha256(bodies.sort().join('\n'))).slice(0, 32),
  };
}

/** The listing facts worth comparing. */
export function contacts({ publisher: { name, email, website }, privacyPolicy }: Listing): NonNullable<Snapshot['listing']> {
  const clip = (s: string | null): string | null => s && s.slice(0, MAX_TEXT);
  return { publisher: clip(name), email: clip(email), website: clip(website), privacyPolicy: clip(privacyPolicy) };
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isList = (v: unknown, test: (item: unknown) => boolean): boolean => Array.isArray(v) && v.length <= MAX_LIST && v.every(test);
const isFinding = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && isText(v[0]) && isCount(v[1]);

/** What each part of a saved snapshot must look like. */
const SHAPE: Record<keyof Snapshot, (v: unknown) => boolean> = {
  v: (v) => v === 1,
  rulesVersion: isCount,
  name: isText,
  version: isText,
  permissions: (v) => isList(v, isText),
  optional: (v) => isList(v, isText),
  hosts: (v) => isList(v, isText),
  optionalHosts: (v) => isList(v, isText),
  points: (v) => isRecord(v) && SCORED.every((key) => v[key] === null || isCount(v[key])),
  findings: (v) => isList(v, isFinding),
  hardFails: (v) => isList(v, isText),
  domains: (v) => isList(v, isText),
  libraries: (v) => isList(v, isText),
  scriptBytes: isCount,
  scriptsHash: isText,
  listing: (v) => v === null || (isRecord(v) && CONTACTS.every((key) => v[key] === null || isText(v[key]))),
  cut: (v) => isRecord(v) && CAPPED.every((key) => v[key] === undefined || isText(v[key])),
};

/** Reads a snapshot from a saved library file, which may come from anyone. Null when anything about it is off. */
export function readSnapshot(raw: unknown): Snapshot | null {
  const keys = Object.keys(SHAPE) as (keyof Snapshot)[];
  if (!isRecord(raw) || !keys.every((key) => SHAPE[key](raw[key]))) return null;
  // Only the parts named here are kept.
  const { points, listing, cut, ...rest } = pick(raw as unknown as Snapshot, keys);
  return {
    ...rest,
    points: pick(points, SCORED),
    listing: listing && { ...pick(listing, CONTACTS), publisher: publisherName(listing.publisher), privacyPolicy: developerPolicy(listing.privacyPolicy) },
    cut: pick(cut, CAPPED.filter((key) => cut[key] !== undefined)),
  };
}

function pick<T extends object, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, from[key]])) as Pick<T, K>;
}
