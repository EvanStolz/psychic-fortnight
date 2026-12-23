// Response helpers. Reports are cached by the CDN per store, ID and version; nothing about the viewer is kept.

import { ManifestError } from '@/lib/engine/manifest';
import { PackageError } from '@/lib/engine/crx';
import { FetchError } from './fetch';

/** A version's package never changes, but the malware list and listing do, so reports refresh every few hours. */
export const CACHE_REPORT = 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400';
/** Version lookups and refusals: short, so a new release shows up within minutes. */
export const CACHE_SHORT = 'public, max-age=0, s-maxage=600';
export const NO_STORE = 'no-store';

export function json(body: unknown, status: number, cache: string): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': cache } });
}

/** Lets the first line leave before reading the code keeps the processor busy. */
const HEAD_START_MS = 20;

/** Sends `early` at once and the result of `finish` when it is ready, each as a line of JSON. */
export function twoParts(early: unknown, finish: () => Promise<unknown>, cache: string): Response {
  const encoder = new TextEncoder();
  let left = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: unknown): void => {
        if (!left) controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      };
      send(early);
      await new Promise((done) => setTimeout(done, HEAD_START_MS));
      try {
        send(await finish());
        if (!left) controller.close();
      } catch (e) {
        const known = packageProblem(e);
        if (known) {
          send({ error: known });
          if (!left) controller.close();
        } else {
          logError(e);
          // Cutting the response off keeps a broken one out of the CDN.
          controller.error(e);
        }
      }
    },
    cancel() {
      left = true;
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': cache } });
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
  const known = packageProblem(e);
  if (known) return failure(known, 422, CACHE_SHORT);
  if (e instanceof FetchError) return failure(e.message, 502);
  logError(e);
  return failure('Something went wrong while checking this extension.', 500);
}

function packageProblem(e: unknown): string | null {
  return e instanceof PackageError || e instanceof ManifestError ? `The package could not be read: ${e.message}` : null;
}

function logError(e: unknown): void {
  console.error(`Unexpected error: ${e instanceof Error ? `${e.name}: ${e.message}` : 'unknown'}`);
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
