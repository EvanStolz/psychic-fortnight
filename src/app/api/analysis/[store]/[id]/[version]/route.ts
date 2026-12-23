// GET /api/analysis/{store}/{id}/{version}: the report for one version. When its code still has to be read, it comes
// as two lines of JSON: first everything but the code, then the full report. Later checks get one report, which the CDN keeps.

import type { NextRequest } from 'next/server';
import { isValidTarget, isValidVersion } from '@/lib/engine/input';
import { analysisPath, CACHE_REPORT, CACHE_SHORT, failure, fromError, gone, json, param, redirect, twoParts } from '@/lib/server/http';
import { startReport } from '@/lib/server/report';
import { currentRelease, firefoxVersion, STORE_TITLE } from '@/lib/server/stores';

export const maxDuration = 60;

export async function GET(_request: NextRequest, ctx: RouteContext<'/api/analysis/[store]/[id]/[version]'>): Promise<Response> {
  const raw = await ctx.params;
  const store = raw.store;
  const id = param(raw.id);
  const version = param(raw.version);
  if (!isValidTarget(store, id) || !isValidVersion(version)) return failure('Not a valid store, extension ID or version.', 400, CACHE_SHORT);

  try {
    const lookup = await currentRelease(store, id);
    if (lookup.status === 'gone') return gone(STORE_TITLE[store]);
    const release = lookup.release;
    if (release.id !== id) return redirect(analysisPath(store, release.id, version));

    let download = release.download;
    let sha256 = release.sha256;
    if (release.version !== version) {
      // Chrome and Edge only serve the current version. Firefox keeps old ones.
      if (store !== 'firefox') return redirect(analysisPath(store, id, release.version));
      const old = await firefoxVersion(id, version);
      if (!old) return failure(`Version ${version} is not on Firefox Add-ons.`, 404, CACHE_SHORT);
      ({ download, sha256 } = old);
    }

    const { early, ready, finish, complete } = await startReport(store, id, { download, sha256, listing: release.listing });

    if (!ready) return twoParts(early, finish);

    // A store can list one version and serve another. The report names the version it read, and is cached briefly.
    // Redirecting to that version instead would come straight back here, because the store still lists the first one.
    const asListed = !early.package || early.package.version === version;
    // When a feed or the listing failed to load, cache briefly so the next lookup can complete the report.
    return json(await finish(), 200, complete && asListed ? CACHE_REPORT : CACHE_SHORT);
  } catch (e) {
    return fromError(e);
  }
}
