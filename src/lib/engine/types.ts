// Shared result schema. The server returns it as JSON and the UI renders it, so it holds plain data only.

import type { Excerpt } from './excerpt';
import type { Services } from './services';
import type { Snapshot } from './snapshot';

export const RULES_VERSION = 4;

export type Store = 'chrome' | 'edge' | 'firefox';
export type Tier = 'low' | 'medium' | 'high' | 'critical';
export type AxisName = 'reach' | 'code' | 'reputation' | 'change';

/** One line of an axis's math: the points it adds and where it came from. */
export interface Finding {
  rule: string;
  points: number;
  label: string;
  /** Files and lines, or other evidence. Capped so a report stays small. */
  where: string[];
}

export interface Axis {
  name: AxisName;
  /** `scored`: every check on this axis ran. `partial`: some ran. `not-analysed`: none ran. */
  status: 'scored' | 'partial' | 'not-analysed' | 'first-review';
  points: number;
  /** Null on Reach, which is not a fault, and when nothing ran. */
  tier: Tier | null;
  /** Percent of popular extensions with fewer points. Null when nothing ran. */
  share: number | null;
  findings: Finding[];
  /** Why a check could not run, shown in the report. */
  gaps: string[];
}

export interface HardFail {
  rule: string;
  label: string;
  detail: string;
  source?: string;
}

export interface Publisher {
  name: string | null;
  website: string | null;
  email: string | null;
  /** EU trader declaration. Null when the store does not say. */
  trader: boolean | null;
}

/** Store listing facts. Context only: none of these score except the publisher's contact details. */
export interface Listing {
  url: string;
  name: string | null;
  users: number | null;
  rating: number | null;
  ratingCount: number | null;
  updated: string | null;
  featured: boolean | null;
  privacyPolicy: string | null;
  /** False only when the store clearly shows there is none. */
  hasPrivacyPolicy: boolean | null;
  publisher: Publisher;
}

export type ListingResult =
  | { status: 'ok'; listing: Listing }
  | { status: 'gone' }
  | { status: 'error'; reason: string }
  | { status: 'none' };

export interface Signature {
  status: 'verified' | 'failed' | 'unsigned' | 'store-delivered';
  detail: string;
}

interface PackageInfo {
  name: string;
  /** The publisher's one line about it, from the manifest. */
  description: string;
  version: string;
  manifestVersion: number;
  bytes: number;
  /** Of the whole file, so anyone can match it against their own copy. */
  sha256: string;
  files: number;
  /** Scripts the code checks read. */
  scripts: number;
  /** A small data URL of the extension's own icon, or null. */
  icon: string | null;
}

/** Worth knowing, but never points. */
export interface Facts extends Services {
  /** Well-known work and AI sites it can read. `*` stands for every site. */
  work: string[];
  ai: string[];
  /** Scripts not looked through, so a service, a domain or a library could be missing. */
  unread: number;
}

export interface Report {
  /** Set on a report sent before the code was read. Its Code axis and everything else about the code are still empty. */
  pending?: true;
  /** Set on a file someone opened, which may be older or newer than what the store has. */
  uploaded?: true;
  rulesVersion: number;
  store: Store | null;
  id: string | null;
  package: PackageInfo | null;
  signature: Signature | null;
  hardFails: HardFail[];
  axes: Record<AxisName, Axis>;
  /** The lines behind each finding and hard fail, by rule. */
  code: Record<string, Excerpt[]>;
  /** The manifest as text, or null when it is missing or very long. */
  manifest: string | null;
  listing: Listing | null;
  /** Null when the package could not be read. */
  facts: Facts | null;
  /** What a later version is compared with. Null when the package could not be read. */
  snapshot: Snapshot | null;
  analysedAt: string;
}
