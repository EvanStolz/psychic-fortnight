// Temporary: shows what Vercel's CDN does with an answer that is cut off. Removed before merging.

import type { NextRequest } from 'next/server';
import { PackageError } from '@/lib/engine/crx';
import { CACHE_REPORT, twoParts } from '@/lib/server/http';

export function GET(request: NextRequest): Response {
  const kind = request.nextUrl.searchParams.get('kind');
  return twoParts({ axes: {}, hardFails: [], pending: true, at: Date.now(), filler: 'abc def '.repeat(3000) }, async () => {
    await new Promise((done) => setTimeout(done, 1000));
    if (kind === 'package') throw new PackageError('Probe.');
    if (kind === 'crash') throw new Error('Probe.');
    return { axes: {}, hardFails: [], at: Date.now() };
  }, CACHE_REPORT);
}
