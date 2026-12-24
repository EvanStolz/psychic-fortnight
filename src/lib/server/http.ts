// Response helpers. Reports are cached by the CDN per store, ID and version; nothing about the viewer is kept.

import { ManifestError } from '@/lib/engine/manifest';
import { PackageError } from '@/lib/engine/crx';
import type { Report } from '@/lib/engine/types';
import { FetchError } from './fetch';

/** A version's package never changes, but the malware list and listing do, so reports refresh every few hours. */
export const CACHE_REPORT = 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400';
/** Version lookups and refusals: short, so a new release shows up within minutes. */
export const CACHE_SHORT = 'public, max-age=0, s-maxage=600';
export const NO_STORE = 'no-store';

/**
 * Whether the download was the package the store lists. If not, the report is cached briefly, since the next download may
 * be right: one that failed its signature can be a single bad answer. A store can also list one version and serve another.
 * Redirecting to that version would come straight back, because the store still lists the first one.
 */
export function isAsListed({ signature, package: read }: Report, version: string): boolean {
  return signature?.status !== 'failed' && read?.version === version;
}

export function json(body: unknown, status: number, cache: string): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': cache } });
}

/**
 * Reading code keeps the only processor busy, and whatever has not left by then waits for it. So reading starts once the
 * first line has been taken, and this long after, for the host's own steps between here and the visitor.
 */
const HEAD_START_MS = 100;

/**
 * Sends `early` at once and the result of `finish` when it is ready, each as a line of JSON. The status and headers leave
 * with the first line, so nothing may be cached: the CDN would keep a failure, even one that was cut off.
 */
export function twoParts(early: unknown, finish: () => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  const line = (value: unknown): Uint8Array => encoder.encode(`${JSON.stringify(value)}\n`);
  let sent = false;
  let left = false;
  // With no room to queue, `pull` is called again only after the line before it was taken.
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!sent) {
          sent = true;
          controller.enqueue(line(early));
          return;
        }
        await new Promise((done) => setTimeout(done, HEAD_START_MS));
        const last = await finish().catch((e: unknown) => ({ error: explain(e).message }));
        if (left) return;
        controller.enqueue(line(last));
        controller.close();
      },
      cancel() {
        left = true;
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': NO_STORE } });
}

export function failure(message: string, status: number, cache = NO_STORE): Response {
  return json({ error: message }, status, cache);
}

/** A lookup that found nothing. `where` names the stores that were asked. */
export function gone(where: string): Response {
  return failure(`This extension is not in ${where}. It may have been removed. If you have its file, open that instead.`, 404, CACHE_SHORT);
}

export function redirect(path: string, cache = CACHE_SHORT): Response {
  return new Response(null, { status: 307, headers: { Location: path, 'Cache-Control': cache } });
}

export function analysisPath(store: string, id: string, version: string): string {
  return `/api/analysis/${store}/${encodeURIComponent(id)}/${encodeURIComponent(version)}`;
}

/** Maps errors to responses. Messages never include the client's address, and logs never include the extension. */
export function fromError(e: unknown): Response {
  const { message, status, cache } = explain(e);
  return failure(message, status, cache);
}

function explain(e: unknown): { message: string; status: number; cache?: string } {
  if (e instanceof PackageError || e instanceof ManifestError) return { message: `The package could not be read: ${e.message}`, status: 422, cache: CACHE_SHORT };
  if (e instanceof FetchError) return { message: e.message, status: 502 };
  console.error(`Unexpected error: ${e instanceof Error ? `${e.name}: ${e.message}` : 'unknown'}`);
  return { message: 'Something went wrong while checking this extension.', status: 500 };
}

/** Route parameters arrive percent-encoded in some runtimes and decoded in others. */
export function param(raw: string): string {
  if (!raw.includes('%')) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
