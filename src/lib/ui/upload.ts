'use client';

// Uploaded files are analysed here in the browser and never sent anywhere. Only the extension ID goes to the server,
// to look up its store listing.

import { analyse } from '@/lib/engine/analyse';
import { readContainer } from '@/lib/engine/crx';
import { attempt } from '@/lib/engine/helpers';
import type { Target } from '@/lib/engine/input';
import { parseRetire, RETIRE_URL } from '@/lib/engine/libs';
import { MALEXT_URL, parseMalExt } from '@/lib/engine/lists';
import { geckoId, parseManifest } from '@/lib/engine/manifest';
import type { ListingResult, Report, Store } from '@/lib/engine/types';
import { unpack } from '@/lib/engine/unzip';

const MAX_UPLOAD_BYTES = 128 * 1024 * 1024;

async function feed<T>(url: string, parse: (text: string) => T): Promise<T | null> {
  try {
    // Not from the browser's cache once it is out of date, or a months-old list would pass for today's.
    const res = await fetch(url);
    return res.ok ? parse(await res.text()) : null;
  } catch {
    return null;
  }
}

/** The ID a package claims: the signed CRX ID, or the Firefox add-on ID in its manifest. */
function peekId(bytes: Uint8Array): Target | null {
  // analyse() reports the real problem when the file cannot be read.
  return attempt(() => {
    const container = readContainer(bytes);
    if (container.kind === 'crx3') return container.header.declaredId ? { store: 'chrome', id: container.header.declaredId } : null;
    const id = container.kind === 'zip' ? geckoId(parseManifest(unpack(container.archive).files)) : null;
    return id === null ? null : { store: 'firefox', id };
  });
}

async function listingFor(target: Target | null): Promise<{ store: Store | null; listing: ListingResult }> {
  let listing: ListingResult = { status: 'none' };
  if (!target) return { store: null, listing };
  const stores: Store[] = target.store === 'chrome' ? ['chrome', 'edge'] : [target.store];
  for (const store of stores) {
    try {
      const res = await fetch(`/api/listing/${store}/${encodeURIComponent(target.id)}`);
      const result: ListingResult = res.ok ? ((await res.json()) as ListingResult) : { status: 'error', reason: `HTTP ${res.status}` };
      if (result.status === 'ok') return { store, listing: result };
      if (result.status === 'error') listing = result;
    } catch {
      listing = { status: 'error', reason: 'no connection' };
    }
  }
  // An uploaded file that no store lists is simply unlisted, not removed. A store that did not answer is not an answer.
  return { store: null, listing };
}

export async function analyseUpload(file: File): Promise<Report> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 128 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const target = peekId(bytes);
  const [libraries, badList, found] = await Promise.all([
    feed(RETIRE_URL, (t) => parseRetire(JSON.parse(t))),
    feed(MALEXT_URL, parseMalExt),
    listingFor(target),
  ]);
  // Analysed as an upload (no store signature is assumed), then tagged with the store that lists it.
  const report = await analyse({ bytes, store: null, id: null, libraries, badList, listing: found.listing });
  return { ...report, uploaded: true, store: found.store };
}
