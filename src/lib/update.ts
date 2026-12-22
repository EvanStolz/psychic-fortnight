// What the update check sends back. Shared by the server route and the library.

import type { Finding, HardFail, Listing, Report } from './engine/types';

export type UpdateResult =
  /** A new version, or the full report was asked for. */
  | { status: 'report'; report: Report }
  /** The saved version is still current, or the store no longer has the extension. */
  | { status: 'same' | 'gone'; listing: Listing | null; findings: Finding[]; hardFails: HardFail[]; gaps: string[] };
