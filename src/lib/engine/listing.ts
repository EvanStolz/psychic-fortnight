// Store listing parsers. Pure functions over what the stores return, so they run anywhere and test offline.
// Listing facts are context; only the publisher's contact details and the privacy policy score.

import type { Tally } from './findings';
import type { JsonObject } from './helpers';
import { isRecord } from './helpers';
import { FREE_EMAIL_DOMAINS } from './rules';
import type { Listing, ListingResult, Store } from './types';

export function listingUrl(store: Store, id: string): string {
  if (store === 'chrome') return `https://chromewebstore.google.com/detail/${id}`;
  if (store === 'edge') return `https://microsoftedge.microsoft.com/addons/detail/${id}`;
  return `https://addons.mozilla.org/firefox/addon/${encodeURIComponent(id)}/`;
}

export const edgeDetailsUrl = (id: string): string => `https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${id}`;
export const amoDetailsUrl = (id: string): string => `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(id)}/?lang=en-US`;

/** A Chrome page starts the Developer block with one of these when the name is under "Offered by" instead. */
const PAGE_LABEL = /^(Website|Email|Phone)$/;

/** Null for a page label. Libraries saved before Dec 23, 2026 can hold one as the publisher. */
export function publisherName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed && !PAGE_LABEL.test(trimmed) ? trimmed : null;
}

/** Null for the link to Google's own policy at the foot of every Chrome page, which saved libraries can hold. */
export function developerPolicy(url: string | null): string | null {
  return url?.startsWith('https://myaccount.google.com/privacypolicy') ? null : url;
}

/** Chrome Web Store detail page HTML. Returns null when the page is not this item's listing. */
export function parseChromeListing(html: string, id: string): Listing | null {
  const text = pageText(html);
  const inHtml = (re: RegExp): string | null => re.exec(html)?.[1] ?? null;
  const inText = (re: RegExp): string | null => re.exec(text)?.[1] ?? null;
  const url = inHtml(/<link rel="canonical" href="([^"]+)"/);
  if (!url?.includes(id)) return null;
  // In small letters, as the page writes the developer's. Its last link is to Google's own Privacy Policy.
  const privacyPolicy = inHtml(/<a [^<>]*href="(https?:\/\/[^"<>]+)"[^<>]*>privacy policy<\/a>/);
  const rating = inHtml(/aria-label="Average rating ([\d.]+) out of 5/);
  return {
    url,
    name: decode(inHtml(/<meta property="og:title" content="([^"]+?)(?: - Chrome Web Store)?"/) ?? '') || null,
    users: count(inText(/\n([\d.,]+[KMB]?\+?)\s+users?\n/)),
    rating: rating && Number.isFinite(Number(rating)) ? Number(rating) : null,
    ratingCount: count(inText(/\n([\d.,]+[KM]?) ratings?\n/)),
    updated: isoDate(inText(/\nUpdated\n([^\n]+)\n/)),
    featured: /class="OmOMFc">Featured</.test(html),
    privacyPolicy,
    // A policy is only required when the developer says it collects data.
    hasPrivacyPolicy: hasPolicy(privacyPolicy, /collects and uses the following/i.test(text)),
    publisher: {
      name: publisherName(inText(/\nDeveloper\n([^\n]+)/)) ?? publisherName(inText(/\nOffered by\n([^\n]+)/)),
      website: inHtml(/<a href="(https?:\/\/[^"<>]+)"[^<>]*>(?:\s*<svg(?:(?!<\/svg>)[\s\S]){0,5000}<\/svg>)?\s*Website\s*<\/a>/),
      email: inText(/\nEmail\n([^\s@]+@[^\s@.]+\.[^\s@]+)\n/),
      trader: /has not identified itself as a trader/.test(text) ? false : /has identified itself as a trader/.test(text) || null,
    },
  };
}

/** Null when there is none and the store does not ask for one. */
const hasPolicy = (policy: string | null, required: boolean): boolean | null => (policy ? true : required ? false : null);

/** Edge Add-ons product details JSON. */
export function parseEdgeListing(json: unknown, id: string): Listing | null {
  if (!isRecord(json) || json.crxId !== id) return null;
  const privacyPolicy = string(json.privacyUrl);
  const updated = number(json.lastUpdateDate);
  return {
    url: listingUrl('edge', id),
    name: string(json.name),
    users: number(json.activeInstallCount),
    rating: number(json.averageRating),
    ratingCount: number(json.ratingCount),
    updated: updated === null ? null : new Date(updated * 1000).toISOString().slice(0, 10),
    featured: typeof json.isBadgedAsFeatured === 'boolean' ? json.isBadgedAsFeatured : null,
    privacyPolicy,
    hasPrivacyPolicy: hasPolicy(privacyPolicy, record(json.privacyData).privacyPolicyRequired === true),
    publisher: { name: string(json.developer), website: string(json.publisherWebsiteUri), email: null, trader: null },
  };
}

/** addons.mozilla.org v5 add-on JSON, requested with `lang=en-US` so strings are plain. */
export function parseAmoListing(json: unknown): { listing: Listing; guid: string; version: string; xpi: string; size: number | null } | null {
  if (!isRecord(json) || typeof json.guid !== 'string') return null;
  const current = record(json.current_version);
  const file = record(current.file);
  const version = string(current.version);
  const xpi = string(file.url);
  if (!version || !xpi) return null;
  const authors = Array.isArray(json.authors) ? json.authors.filter(isRecord) : [];
  const ratings = record(json.ratings);
  const rating = number(ratings.average);
  return {
    guid: json.guid,
    version,
    xpi,
    size: number(file.size),
    listing: {
      url: localized(json.url) ?? listingUrl('firefox', typeof json.slug === 'string' ? json.slug : json.guid),
      name: localized(json.name),
      users: number(json.average_daily_users),
      rating: rating === null ? null : Math.round(rating * 10) / 10,
      ratingCount: number(ratings.count),
      updated: typeof json.last_updated === 'string' ? json.last_updated.slice(0, 10) : null,
      featured: Array.isArray(json.promoted) ? json.promoted.length > 0 : isRecord(json.promoted),
      privacyPolicy: null,
      // AMO does not require a policy, so a missing one says nothing.
      hasPrivacyPolicy: json.has_privacy_policy === true || null,
      publisher: {
        name: authors.map((a) => string(a.name)).filter(Boolean).join(', ') || null,
        website: localized(record(json.homepage).url),
        email: localized(json.support_email),
        trader: null,
      },
    },
  };
}

/** Reputation points from the listing. A gone listing scores; a listing that failed to load is a gap. */
export function scoreListing(result: ListingResult, reputation: Tally): void {
  if (result.status === 'gone') reputation.add('gone');
  if (result.status !== 'ok') return;
  const { hasPrivacyPolicy, publisher } = result.listing;
  if (hasPrivacyPolicy === false) reputation.add('no-privacy-policy');
  if (publisher.trader === false) reputation.add('not-trader');
  if (publisher.email && FREE_EMAIL_DOMAINS.has(emailDomain(publisher.email))) reputation.add('free-email', publisher.email);
  if (!publisher.website) reputation.add('no-website');
}

export const emailDomain = (address: string): string => address.split('@')[1]?.trim().toLowerCase() ?? '';

/** Visible text of a page, one block per line. */
function pageText(html: string): string {
  const stripped = html
    .replace(/<(script|style)\b[^<>]*>[\s\S]*?(?:<\/\1>|$)/gi, '')
    .replace(/<[^<>]+>/g, '\n');
  const lines = decode(stripped).split('\n').map((line) => line.trim());
  return `\n${lines.filter(Boolean).join('\n')}\n`;
}

const ENTITIES = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' ']]);

function decode(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]+)|#([0-9a-f]+)|([a-z]+));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name) return ENTITIES.get(name.toLowerCase()) ?? whole;
    const code = hex ? parseInt(hex, 16) : parseInt(decimal ?? '', 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** "7,000,000", "10,000+", "13.3K", "7M" and "10K+" as numbers. */
export function count(s: string | null): number | null {
  const [, digits, unit] = /^([\d.,]+)([KMB])?\+?$/i.exec(s?.trim() ?? '') ?? [];
  if (!digits) return null;
  if (!unit) return finite(Number(digits.replace(/[.,]/g, '')));
  return finite(Math.round(Number(digits.replaceAll(',', '')) * 1000 ** ('KMB'.indexOf(unit.toUpperCase()) + 1)));
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "November 6, 2026" as "2026-11-06". */
export function isoDate(s: string | null): string | null {
  const [, name = '', day = '', year] = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(s?.trim() ?? '') ?? [];
  const month = MONTHS.indexOf(name.toLowerCase()) + 1;
  return month ? `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}` : null;
}

const finite = (n: number): number | null => (Number.isFinite(n) ? n : null);
const record = (v: unknown): JsonObject => (isRecord(v) ? v : {});
const number = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const string = (v: unknown): string | null => (typeof v === 'string' && v.trim()) || null;

/** AMO fields are plain strings with `lang` set, or locale maps without it. */
function localized(v: unknown): string | null {
  return isRecord(v) ? (string(v['en-US']) ?? string(Object.values(v)[0])) : string(v);
}
