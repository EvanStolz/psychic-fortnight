// GET /api/check?q=<link or ID>: looks up the current version, then redirects to its cached report.

import { waitUntil } from '@vercel/functions';
import type { NextRequest } from 'next/server';
import { InputError, parseTarget } from '@/lib/engine/input';
import type { Store } from '@/lib/engine/types';
import { warmFeeds } from '@/lib/server/feeds';
import { analysisPath, CACHE_SHORT, failure, fromError, gone, redirect } from '@/lib/server/http';
import { currentRelease, STORE_TITLE } from '@/lib/server/stores';

export async function GET(request: NextRequest): Promise<Response> {
  const q = request.nextUrl.searchParams.get('q') ?? '';
  let target;
  try {
    target = parseTarget(q.slice(0, 500));
  } catch (e) {
    if (e instanceof InputError) return failure(e.message, 400, CACHE_SHORT);
    throw e;
  }
  // The report comes next, and a server that has just started has neither list yet.
  waitUntil(warmFeeds());
  try {
    // Chrome and Edge IDs look the same, so a bare one that Chrome does not have may be Edge's.
    const stores: Store[] = target.assumed ? ['chrome', 'edge'] : [target.store];
    for (const store of stores) {
      const lookup = await currentRelease(store, target.id);
      if (lookup.status === 'ok') return redirect(analysisPath(store, lookup.release.id, lookup.release.version));
    }
    return gone(stores.map((s) => STORE_TITLE[s]).join(' or '));
  } catch (e) {
    return fromError(e);
  }
}
