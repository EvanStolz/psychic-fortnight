// The facts about one version that a later version is compared with. Small, since the library saves one per extension.

import { sha256 } from './hash';
import { publisherName } from './listing';
import type { Axis, AxisName, HardFail, Listing } from './types';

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
  listing: { publisher: string | null; email: string | null; website: string | null; privacyPolicy: string | null } | null;
  /** Hashes of full lists that were too long to keep. */
  cut: Partial<Record<Capped, string>>;
}

const CAPPED = ['permissions', 'optional', 'hosts', 'optionalHosts', 'domains', 'libraries'] as const;
const LISTS = [...CAPPED, 'hardFails'] as const;
type Capped = (typeof CAPPED)[number];

export const MAX_LIST = 150;
const MAX_TEXT = 200;

export interface SnapshotInput {
  rulesVersion: number;
  name: string;
  version: string;
  lists: Record<Capped, Iterable<string>>;
  axes: Record<AxisName, Axis>;
  hardFails: HardFail[];
  scriptBytes: number;
  scriptsHash: string;
  listing: Listing | null;
}

export async function takeSnapshot(input: SnapshotInput): Promise<Snapshot> {
  const cut: Snapshot['cut'] = {};
  const list = async (key: Capped): Promise<string[]> => {
    const all = [...new Set(input.lists[key])].sort();
    if (all.length > MAX_LIST) cut[key] = (await sha256(all.join('\n'))).slice(0, 32);
    return all.slice(0, MAX_LIST).map((s) => s.slice(0, 100));
  };
  const { listing } = input;
  const total = (axis: Scored): number | null => (input.axes[axis].status === 'not-analysed' ? null : input.axes[axis].points);
  return {
    v: 1,
    rulesVersion: input.rulesVersion,
    name: input.name.slice(0, MAX_TEXT),
    version: input.version.slice(0, 64),
    permissions: await list('permissions'),
    optional: await list('optional'),
    hosts: await list('hosts'),
    optionalHosts: await list('optionalHosts'),
    points: { reach: total('reach'), code: total('code'), reputation: total('reputation') },
    findings: (['reach', 'code', 'reputation'] as const).flatMap((a) => input.axes[a].findings.map((f): [string, number] => [f.rule.slice(0, 100), f.points])).slice(0, MAX_LIST),
    hardFails: input.hardFails.map((f) => f.rule),
    domains: await list('domains'),
    libraries: await list('libraries'),
    scriptBytes: input.scriptBytes,
    scriptsHash: input.scriptsHash,
    listing: listing && contacts(listing),
    cut,
  };
}

export async function hashScripts(scripts: [path: string, body: Uint8Array][]): Promise<Pick<Snapshot, 'scriptBytes' | 'scriptsHash'>> {
  const bodies = await Promise.all(scripts.map(async ([path, body]) => `${path} ${await sha256(body)}`));
  return {
    scriptBytes: scripts.reduce((sum, [, body]) => sum + body.length, 0),
    scriptsHash: (await sha256(bodies.sort().join('\n'))).slice(0, 32),
  };
}

/** The listing facts worth comparing. */
export function contacts(listing: Listing): NonNullable<Snapshot['listing']> {
  return {
    publisher: clip(listing.publisher.name),
    email: clip(listing.publisher.email),
    website: clip(listing.publisher.website),
    privacyPolicy: clip(listing.privacyPolicy),
  };
}

/** Reads a snapshot from a saved library file, which may come from anyone. Null when anything about it is off. */
export function readSnapshot(raw: unknown): Snapshot | null {
  if (!isRecord(raw) || raw.v !== 1) return null;
  const { rulesVersion, name, version, points, findings, scriptBytes, scriptsHash, listing, cut } = raw;
  if (!isCount(rulesVersion) || !isText(name) || !isText(version) || !isCount(scriptBytes) || !isText(scriptsHash)) return null;
  if (!isRecord(points) || !isRecord(cut) || !Array.isArray(findings) || findings.length > MAX_LIST) return null;
  const totals = [points.reach, points.code, points.reputation];
  if (!totals.every((p) => p === null || isCount(p))) return null;
  if (!findings.every((f) => Array.isArray(f) && f.length === 2 && isText(f[0]) && isCount(f[1]))) return null;
  const [reach, code, reputation] = totals as (number | null)[];

  const lists: Partial<Record<(typeof LISTS)[number], string[]>> = {};
  for (const key of LISTS) {
    const list = raw[key];
    if (!Array.isArray(list) || list.length > MAX_LIST || !list.every(isText)) return null;
    lists[key] = list;
  }
  const hashes: Snapshot['cut'] = {};
  for (const key of CAPPED) {
    if (cut[key] === undefined) continue;
    if (!isText(cut[key])) return null;
    hashes[key] = cut[key];
  }
  let kept: Snapshot['listing'] = null;
  if (listing !== null) {
    if (!isRecord(listing)) return null;
    const fields = [listing.publisher, listing.email, listing.website, listing.privacyPolicy];
    if (!fields.every((f) => f === null || isText(f))) return null;
    const [publisher = null, email = null, website = null, privacyPolicy = null] = fields as (string | null)[];
    kept = { publisher: publisherName(publisher), email, website, privacyPolicy };
  }
  return {
    v: 1, rulesVersion, name, version, ...(lists as Record<(typeof LISTS)[number], string[]>),
    points: { reach: reach ?? null, code: code ?? null, reputation: reputation ?? null },
    findings: findings as [string, number][], scriptBytes, scriptsHash, listing: kept, cut: hashes,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_TEXT;
}

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function clip(s: string | null): string | null {
  return s === null ? null : s.slice(0, MAX_TEXT);
}
