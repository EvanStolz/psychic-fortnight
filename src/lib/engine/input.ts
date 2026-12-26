// Reads what a reviewer pastes: a store link, an extension ID, or a Firefox add-on name.

import { attempt } from './helpers';
import type { Store } from './types';

export interface Target {
  store: Store;
  id: string;
  /** True for a bare ID, which does not say whether it is from Chrome or Edge. */
  assumed?: true;
}

const CRX_ID = /^[a-p]{32}$/;
export const isCrxId = (id: string): boolean => CRX_ID.test(id);
/** Firefox add-on IDs are a braced GUID or an email-like string, which may have nothing before the @. */
export const GECKO_ID = /^(\{[0-9a-f-]{36}\}|[^\s@/]*@[^\s@/]+)$/i;
/** Firefox allows names in any script. */
const AMO_SLUG = /^[\p{L}\p{M}\p{N}_.~-]{1,200}$/u;
/** What the browsers' own extension pages show in the address bar. */
const BROWSER_PAGE = /^(chrome|edge|chrome-extension|extension):\/\/\S*?([a-p]{32})(?![a-z])/i;

const STORE_HOSTS = new Map<string, Store>([
  ['chromewebstore.google.com', 'chrome'],
  ['chrome.google.com', 'chrome'],
  ['microsoftedge.microsoft.com', 'edge'],
  ['addons.mozilla.org', 'firefox'],
]);

export class InputError extends Error {}

const NOT_A_LINK = "That is not a store link or an extension ID. Names do not work here, so copy the link from the extension's store page.";

/**
 * A bare 32-letter ID is assumed to be Chrome, and the server tries Edge when Chrome does not have it.
 * Firefox add-ons need a link, an add-on ID, or `firefox:<slug>`.
 */
export function parseTarget(raw: string): Target {
  // Sharing from a phone often puts the extension's name in front of its link.
  const input = (/https?:\/\/\S+/i.exec(raw)?.[0] ?? raw).trim();
  if (!input) throw new InputError('Paste a store link or an extension ID.');

  const page = BROWSER_PAGE.exec(input);
  if (page?.[2]) return page[1]?.toLowerCase() === 'edge' ? { store: 'edge', id: page[2] } : { store: 'chrome', id: page[2], assumed: true };
  const prefixed = /^(chrome|edge|firefox):(?!\/\/)(.+)$/i.exec(input);
  if (prefixed?.[1] && prefixed[2]) return checked(prefixed[1].toLowerCase() as Store, prefixed[2].trim());

  if (CRX_ID.test(input)) return { store: 'chrome', id: input, assumed: true };
  if (GECKO_ID.test(input)) return { store: 'firefox', id: input };

  const url = attempt(() => new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`));
  const parts = attempt(() => url?.pathname.split('/').filter(Boolean).map(decodeURIComponent));
  if (!url?.hostname.includes('.') || !parts) throw new InputError(NOT_A_LINK);

  const store = STORE_HOSTS.get(url.hostname);
  if (!store) throw new InputError('Only links from the Chrome Web Store, Edge Add-ons and Firefox Add-ons work here.');
  if (store === 'firefox') {
    // The second form is the download link that Firefox policies use.
    const at = parts.findIndex((p, i) => p === 'addon' || (p === 'latest' && parts[i - 1] === 'downloads'));
    const slug = at >= 0 && parts[at + 1];
    if (slug) return checked(store, slug);
  } else {
    const id = parts.find((p) => CRX_ID.test(p));
    if (id) return { store, id };
  }
  throw new InputError("That link is not an extension's own page. Open the extension in the store and copy the link from there.");
}

function checked(store: Store, id: string): Target {
  if (isValidTarget(store, id)) return { store, id };
  throw new InputError(`"${id}" is not a valid ${store === 'firefox' ? 'Firefox add-on' : 'extension'} ID.`);
}

const LINK = String.raw`(?:https?:\/\/)?(?:chromewebstore\.google|chrome\.google|microsoftedge\.microsoft|addons\.mozilla)\.(?:com|org)\/[^\s"'<>;,|]+`;
const PREFIXED = String.raw`(?<![\w-])(?:chrome|edge|firefox):(?!\/\/)[^\s"'<>;,|]+`;
const EDGE_PAGE = String.raw`edge:\/\/[^\s"'<>;,|]{0,200}?[a-p]{32}(?![a-z0-9])`;
const BARE = '(?<![a-z0-9])[a-p]{32}(?![a-z0-9])';

/** Null for text that names no extension. */
export function parseLink(text: string): Target | null {
  try {
    return parseTarget(text);
  } catch (e) {
    if (e instanceof InputError) return null;
    throw e;
  }
}

/**
 * Finds every extension in pasted text: a column of IDs, a spreadsheet export, or a browser policy such as
 * `<ID>;<update address>`. `skipped` counts lines with none. A Firefox ID on its own is skipped, because it looks just
 * like an email address or a device ID, and those must never be sent anywhere.
 */
export function parseTargets(text: string): { targets: Target[]; skipped: number } {
  const found = new Map<string, Target>();
  let skipped = 0;
  for (const line of text.split(/[\r\n]+/)) {
    if (!line.trim()) continue;
    const hits = [...line.matchAll(new RegExp([LINK, PREFIXED, EDGE_PAGE, BARE].join('|'), 'gi'))];
    const targets = hits.flatMap((hit, i): Target | [] => {
      const target = parseLink(hit[0]);
      if (!target?.assumed) return target ?? [];
      // A policy gives the update address after the ID, which says whose store it is.
      const after = line.slice(hit.index + hit[0].length, hits[i + 1]?.index);
      if (/edge\.microsoft\.com\/extensionwebstorebase/i.test(after)) return { store: 'edge' as const, id: target.id };
      if (/clients2\.google\.com\/service\/update2/i.test(after)) return { store: 'chrome' as const, id: target.id };
      return target;
    });
    if (targets.length === 0) skipped++;
    for (const t of targets) {
      const key = `${t.assumed ? '' : t.store}:${t.id}`;
      if (!found.has(key)) found.set(key, t);
    }
  }
  // The same ID, once bare and once with its store, is one extension.
  const targets = [...found.values()].filter((t) => !t.assumed || !(found.has(`chrome:${t.id}`) || found.has(`edge:${t.id}`)));
  return { targets, skipped };
}

/** Validates route parameters, which arrive from the URL and are untrusted. */
export function isValidTarget(store: string, id: string): store is Store {
  if (store === 'chrome' || store === 'edge') return CRX_ID.test(id);
  if (store === 'firefox') return GECKO_ID.test(id) || AMO_SLUG.test(id);
  return false;
}

export function isValidVersion(version: string): boolean {
  return /^[0-9][0-9a-z.+-]{0,63}$/i.test(version);
}
