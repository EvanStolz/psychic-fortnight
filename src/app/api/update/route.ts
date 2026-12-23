// POST /api/update {store, id, version}: has a saved extension changed? The list check uses it too, asking for the full
// report. One extension per request, with the ID in the body: the host's request logs record addresses, and a library's worth of IDs there would show who uses what.

import type { NextRequest } from 'next/server';
import { isValidTarget, isValidVersion } from '@/lib/engine/input';
import { checkReputation } from '@/lib/engine/reputation';
import { badList } from '@/lib/server/feeds';
import { failure, fromError, json, NO_STORE } from '@/lib/server/http';
import { reportOn } from '@/lib/server/report';
import { currentRelease, fetchListing } from '@/lib/server/stores';
import type { UpdateResult } from '@/lib/update';

export const maxDuration = 60;

const MAX_BODY = 1000;

export async function POST(request: NextRequest): Promise<Response> {
  const asked = readBody(await request.text());
  if (!asked) return failure('Not a valid store, extension ID or version.', 400);
  const { store, id, version, full } = asked;
  try {
    const lookup = await currentRelease(store, id);
    const release = lookup.status === 'ok' ? lookup.release : null;
    // A Firefox add-on can be asked for by its short name. The lists and the report need its real ID.
    const known = release?.id ?? id;
    if (release && (full || release.version !== version)) return json({ status: 'report', report: (await reportOn(store, known, release)).report } satisfies UpdateResult, 200, NO_STORE);

    // The same version, or none: only the listing and the malware list can have news.
    const [list, listing] = await Promise.all([badList(), release ? (release.listing ?? fetchListing(store, id)) : ({ status: 'gone' } as const)]);
    const { tally, hardFails, gaps } = checkReputation(list, known, release?.sha256 ?? null, listing);
    const result: UpdateResult = { status: release ? 'same' : 'gone', listing: listing.status === 'ok' ? listing.listing : null, findings: tally.findings(), hardFails, gaps };
    return json(result, 200, NO_STORE);
  } catch (e) {
    return fromError(e);
  }
}

function readBody(text: string) {
  if (text.length > MAX_BODY) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { store, id, version, full } = raw as Record<string, unknown>;
  if (typeof store !== 'string' || typeof id !== 'string' || typeof version !== 'string') return null;
  return isValidTarget(store, id) && isValidVersion(version) ? { store, id, version, full: full === true } : null;
}
