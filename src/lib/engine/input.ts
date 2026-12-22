// Reads what a reviewer pastes: a store link, an extension ID, or a Firefox add-on name.

import type { Store } from './types';

export interface Target {
  store: Store;
  id: string;
  /** True for a bare ID, which does not say whether it is from Chrome or Edge. */
  assumed?: true;
}

const CRX_ID = /^[a-p]{32}$/;
/** Firefox add-on IDs are an email-like string or a braced GUID. */
const GECKO_ID = /^(\{[0-9a-f-]{36}\}|[^\s@/]+@[^\s@/]+)$/i;
/** Firefox allows names in any script. */
const AMO_SLUG = /^[\p{L}\p{M}\p{N}_.~-]{1,200}$/u;
/** What the browsers' own extension pages show in the address bar. */
const BROWSER_PAGE = /^(chrome|edge|chrome-extension|extension):\/\/\S*?([a-p]{32})(?![a-z])/i;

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

  let host: string;
  let parts: string[];
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    host = url.hostname.toLowerCase();
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new InputError(NOT_A_LINK);
  }
  if (!host.includes('.')) throw new InputError(NOT_A_LINK);

  if (host === 'chromewebstore.google.com' || host === 'chrome.google.com') {
    const id = parts.find((p) => CRX_ID.test(p));
    if (id) return { store: 'chrome', id };
  } else if (host === 'microsoftedge.microsoft.com') {
    const id = parts.find((p) => CRX_ID.test(p));
    if (id) return { store: 'edge', id };
  } else if (host === 'addons.mozilla.org') {
    const at = parts.indexOf('addon');
    const slug = at >= 0 ? parts[at + 1] : undefined;
    if (slug) return checked('firefox', slug);
  } else {
    throw new InputError('Only links from the Chrome Web Store, Edge Add-ons and Firefox Add-ons work here.');
  }
  throw new InputError("That link is not an extension's own page. Open the extension in the store and copy the link from there.");
}

function checked(store: Store, id: string): Target {
  if (store === 'firefox') {
    if (GECKO_ID.test(id) || AMO_SLUG.test(id)) return { store, id };
  } else if (CRX_ID.test(id)) {
    return { store, id };
  }
  throw new InputError(`"${id}" is not a valid ${store === 'firefox' ? 'Firefox add-on' : 'extension'} ID.`);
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
