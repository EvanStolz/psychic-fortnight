// The facts about one version that a later version is compared with. Small, since the library saves one per extension.

import { sha256 } from './hash';
import type { Axis, AxisName, HardFail, Listing } from './types';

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

type Capped = 'permissions' | 'optional' | 'hosts' | 'optionalHosts' | 'domains' | 'libraries';

export const MAX_LIST = 150;
const MAX_TEXT = 200;

export interface SnapshotInput {
  rulesVersion: number;
  name: string;
  version: string;
  lists: Record<Capped, Iterable<string>>;
  axes: Record<AxisName, Axis>;
  hardFails: HardFail[];
  scripts: [path: string, body: Uint8Array][];
  listing: Listing | null;
}

export async function takeSnapshot(input: SnapshotInput): Promise<Snapshot> {
  const cut: Snapshot['cut'] = {};
  const list = async (key: Capped): Promise<string[]> => {
    const all = [...new Set(input.lists[key])].sort();
    if (all.length > MAX_LIST) cut[key] = (await sha256(all.join('\n'))).slice(0, 32);
    return all.slice(0, MAX_LIST).map((s) => s.slice(0, 100));
  };
  const bodies = await Promise.all(input.scripts.map(async ([path, body]) => `${path} ${await sha256(body)}`));
  const { listing } = input;
  return {
    v: 1,
    rulesVersion: input.rulesVersion,
    name: input.name.slice(0, MAX_TEXT),
    version: input.version.slice(0, 64),
    permissions: await list('permissions'),
    optional: await list('optional'),
    hosts: await list('hosts'),
    optionalHosts: await list('optionalHosts'),
    findings: (['reach', 'code', 'reputation'] as const).flatMap((a) => input.axes[a].findings.map((f): [string, number] => [f.rule.slice(0, 100), f.points])).slice(0, MAX_LIST),
    hardFails: input.hardFails.map((f) => f.rule),
    domains: await list('domains'),
    libraries: await list('libraries'),
    scriptBytes: input.scripts.reduce((sum, [, body]) => sum + body.length, 0),
    scriptsHash: (await sha256(bodies.sort().join('\n'))).slice(0, 32),
    listing: listing && {
      publisher: clip(listing.publisher.name),
      email: clip(listing.publisher.email),
      website: clip(listing.publisher.website),
      privacyPolicy: clip(listing.privacyPolicy),
    },
    cut,
  };
}

function clip(s: string | null): string | null {
  return s === null ? null : s.slice(0, MAX_TEXT);
}
