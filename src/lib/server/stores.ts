// Talks to the three stores: the current version, the package download and the listing.

import { sha256 } from '@/lib/engine/hash';
import { attempt, isRecord } from '@/lib/engine/helpers';
import { amoDetailsUrl, edgeDetailsUrl, listingUrl, parseAmoListing, parseChromeListing, parseEdgeListing } from '@/lib/engine/listing';
import type { ListingResult, Store } from '@/lib/engine/types';
import { asJson, asText, FetchError, fetchLimited } from './fetch';

const MAX_PACKAGE_BYTES = 128 * 1024 * 1024;
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const CHROME_VERSION = '150.0.0.0';

export const STORE_TITLE: Record<Store, string> = { chrome: 'the Chrome Web Store', edge: 'Edge Add-ons', firefox: 'Firefox Add-ons' };

export interface Release {
  /** Canonical ID. For Firefox this is the add-on GUID, even when a slug was given. */
  id: string;
  version: string;
  download: string;
  /** Expected hash of the download, when the store says. */
  sha256: string | null;
  /** The listing, when the version lookup already returned it. */
  listing: ListingResult | null;
}

/** An answer in a form we do not know says nothing, least of all that an extension is gone. */
const UNCLEAR = 'The store sent an answer that could not be read.';

type Lookup = { status: 'ok'; release: Release } | typeof GONE;
const GONE = { status: 'gone' } as const;

/** The version the store serves now, and where to download it. */
export async function currentRelease(store: Store, id: string): Promise<Lookup> {
  if (store === 'chrome') {
    const res = await fetchLimited(chromeUpdateUrl(id), 1024 * 1024);
    if (res.status !== 200) throw new FetchError('The Chrome Web Store did not answer the version check.', res.status);
    const update = parseUpdateCheck(asText(res), id);
    return update ? { status: 'ok', release: { id, version: update.version, download: update.codebase, sha256: update.sha256, listing: null } } : GONE;
  }
  if (store === 'edge') {
    const res = await fetchLimited(edgeDetailsUrl(id), MAX_PAGE_BYTES);
    if (res.status === 404) return GONE;
    if (res.status !== 200) throw new FetchError('Edge Add-ons did not answer the version check.', res.status);
    const json = asJson(res);
    const listing = parseEdgeListing(json, id);
    const version = edgeVersion(json);
    if (!listing || !version) throw new FetchError(UNCLEAR, res.status);
    return { status: 'ok', release: { id, version, download: edgeDownloadUrl(id), sha256: null, listing: { status: 'ok', listing } } };
  }
  const res = await fetchLimited(amoDetailsUrl(id), MAX_PAGE_BYTES);
  if (res.status === 404) return GONE;
  const json = attempt(() => asJson(res));
  // One that was taken down is refused, and the store says so. Without that, something else is in the way.
  if ([401, 403].includes(res.status) && isRecord(json) && 'is_disabled_by_mozilla' in json) return GONE;
  if (res.status !== 200) throw new FetchError('Firefox Add-ons did not answer the version check.', res.status);
  // It can have a page and no version to install.
  if (isRecord(json) && typeof json.guid === 'string' && !json.current_version) return GONE;
  const amo = parseAmoListing(json);
  if (!amo) throw new FetchError(UNCLEAR, res.status);
  return { status: 'ok', release: { id: amo.guid, version: amo.version, download: amo.xpi, sha256: null, listing: { status: 'ok', listing: amo.listing } } };
}

/** The package's own version. The listing's `version` can be a display name such as "1.78.0" for 2026.1220.78.0. */
export function edgeVersion(json: unknown): string | null {
  if (!isRecord(json)) return null;
  const manifest = attempt((): unknown => JSON.parse(String(json.manifest)));
  // The listing's own version is the next best.
  const versions = [isRecord(manifest) ? manifest.version : null, json.version];
  return versions.find((v) => typeof v === 'string') ?? null;
}

/** A specific Firefox version. AMO keeps old versions; Chrome and Edge only serve the current one. */
export async function firefoxVersion(id: string, version: string): Promise<{ download: string; sha256: string | null } | null> {
  const res = await fetchLimited(`https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}/`, MAX_PAGE_BYTES);
  if (res.status === 404) return null;
  if (res.status !== 200) throw new FetchError('Firefox Add-ons did not answer.', res.status);
  const json = asJson(res);
  const file = isRecord(json) ? json.file : null;
  if (!isRecord(file) || typeof file.url !== 'string') return null;
  return { download: file.url, sha256: /^sha256:([0-9a-f]{64})$/.exec(String(file.hash))?.[1] ?? null };
}

export async function downloadPackage(store: Store, url: string, hash: string | null): Promise<Uint8Array> {
  let target = url;
  if (store === 'edge') {
    // Edge hands out a plain-http CDN link, and that CDN's https certificate does not match its name. The package is
    // accepted anyway because analyse() verifies every CRX signature and that the signed ID is the one requested, so a
    // tampered download is flagged, never passed.
    const hop = await fetchLimited(url, 64 * 1024, { redirect: 'manual' });
    const location = hop.headers.get('location');
    if (hop.status === 204 || !location) throw new FetchError('Edge Add-ons has no package for this extension.', hop.status);
    target = new URL(location, url).toString();
  }
  if (!isStoreHost(store, target)) throw new FetchError('The store sent the download to an unexpected host.');
  const res = await fetchLimited(target, MAX_PACKAGE_BYTES);
  if (res.status !== 200) throw new FetchError('The package download failed.', res.status);
  if (hash && (await sha256(res.bytes)) !== hash.toLowerCase()) throw new FetchError('The download does not match the hash the store published.');
  return res.bytes;
}

export async function fetchListing(store: Store, id: string): Promise<ListingResult> {
  try {
    if (store === 'chrome') {
      const res = await fetchLimited(listingUrl('chrome', id), MAX_PAGE_BYTES);
      if (res.status === 404) return GONE;
      if (res.status !== 200) return { status: 'error', reason: `the store answered ${res.status}` };
      const html = asText(res);
      const listing = parseChromeListing(html, id);
      if (listing) return { status: 'ok', listing };
      return isEmptyChromePage(html, id) ? GONE : { status: 'error', reason: 'its page could not be read' };
    }
    const lookup = await currentRelease(store, id);
    if (lookup.status === 'gone') return GONE;
    return lookup.release.listing ?? { status: 'error', reason: 'no listing data' };
  } catch (e) {
    return { status: 'error', reason: e instanceof FetchError ? e.message.replace(/\.$/, '').toLowerCase() : 'unexpected error' };
  }
}

function chromeUpdateUrl(id: string): string {
  return `https://clients2.google.com/service/update2/crx?response=updatecheck&prodversion=${CHROME_VERSION}&acceptformat=crx3&x=id%3D${id}%26uc`;
}

function edgeDownloadUrl(id: string): string {
  return `https://edge.microsoft.com/extensionwebstorebase/v1/crx?response=redirect&prod=chromiumcrx&prodchannel=&x=id%3D${id}%26installsource%3Dondemand%26uc`;
}

/** What Chrome shows for an extension it no longer has: its own page around nothing, with the ID in it. */
export const isEmptyChromePage = (html: string, id: string): boolean => html.includes('<title>Chrome Web Store</title>') && html.includes(id);

/** Reads Chrome's update response. Null when the store does not know the ID or has no package. Throws when it says neither. */
export function parseUpdateCheck(xml: string, id: string): { version: string; codebase: string; sha256: string | null } | null {
  const [, status, app] = new RegExp(`<app appid="${id}"[^>]*?\\sstatus="([^"]*)"[^>]*?(?:/>|>([\\s\\S]*?)</app>)`).exec(xml) ?? [];
  if (status === 'restricted' || status === 'error-unknownApplication' || status === 'error-invalidAppId') return null;
  const tag = /<updatecheck\b([^>]*)\/?>/.exec(app ?? '')?.[1];
  if (status !== 'ok' || !tag) throw new FetchError(UNCLEAR);
  const attr = (name: string): string | null => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
  const version = attr('version');
  const codebase = attr('codebase')?.replace(/&amp;/g, '&') ?? null;
  if (attr('status') === 'noupdate') return null;
  if (attr('status') !== 'ok' || !version || !codebase) throw new FetchError(UNCLEAR);
  const hash = attr('hash_sha256');
  return { version, codebase, sha256: hash && /^[0-9a-f]{64}$/i.test(hash) ? hash : null };
}

const DOWNLOAD_HOSTS: Record<Store, RegExp> = {
  chrome: /(^|\.)(googleusercontent\.com|google\.com|gvt1\.com)$/,
  edge: /(^|\.)(microsoft\.com|msecnd\.net|azureedge\.net)$/,
  firefox: /(^|\.)(mozilla\.org|mozilla\.net)$/,
};

const EDGE_HTTP_CDN = /\.dl\.delivery\.mp\.microsoft\.com$/;

function isStoreHost(store: Store, url: string): boolean {
  const { protocol, hostname } = attempt(() => new URL(url)) ?? {};
  if (!protocol || !hostname) return false;
  const secure = protocol === 'https:' || (store === 'edge' && protocol === 'http:' && EDGE_HTTP_CDN.test(hostname));
  return secure && DOWNLOAD_HOSTS[store].test(hostname);
}
