// Which pages a rule that removes security headers applies to. Only a rule clearly tied to certain tabs or named sites
// counts as limited. Anything that cannot be read counts as every site.

/** The parts of a declarativeNetRequest condition that narrow it. Null stands for a value worked out while running. */
export interface Condition {
  tabs: boolean;
  /** One entry per domain list. The list itself is null when it cannot be read. */
  domains: ((string | null)[] | null)[];
  urlFilter: string | null;
  regexFilter: string | null;
}

export const DOMAIN_LISTS = ['requestDomains', 'initiatorDomains', 'domains'];

/** Reads the condition of a rule in a JSON file. */
export function conditionFrom(c: Record<string, unknown>): Condition {
  const string = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    tabs: Array.isArray(c.tabIds) && c.tabIds.length > 0,
    domains: DOMAIN_LISTS.map((key) => (Array.isArray(c[key]) ? c[key].map(string) : null)),
    urlFilter: string(c.urlFilter),
    regexFilter: string(c.regexFilter),
  };
}

/** The headers that protect a page. */
export const isSecurityHeader = (name: string): boolean => /^(content-security-policy|x-frame-options)$/i.test(name);

export const OWN_PAGES = 'its own pages';
export const PICKED_SITE = 'a site it picks';

const HOST = '[a-z0-9-]+(?:\\.[a-z0-9-]+)+';
const FILTER_HOST = new RegExp(`^(?:\\|\\||\\|?(?:https?|\\*)://)(?:\\*\\.)?(${HOST})(?:[/^:?]|$)`, 'i');
const REGEX_HOST = '[a-z0-9-]+(?:\\\\\\.[a-z0-9-]+)+';
const REGEX_HOSTS = new RegExp(`^\\^https?\\??:(?:\\\\?/){2}(?:(${REGEX_HOST})|\\((?:\\?:)?(${REGEX_HOST}(?:\\|${REGEX_HOST})*)\\))(?:\\\\?/|\\$)`, 'i');
/** A long unbroken word in a filter, such as a marker the extension adds to its own address. */
const MARKER = /[a-z0-9]{12,}/i;

/** The sites the rule is limited to, empty when it is limited to certain tabs, or null when it is not limited. */
export function limitedTo(c: Condition): string[] | null {
  if (c.tabs) return [];
  for (const list of c.domains) {
    if (!list || list.length === 0) continue;
    const names = list.map(siteName);
    if (names.every((n) => n !== null)) return names;
  }
  if (c.urlFilter !== null) {
    const host = FILTER_HOST.exec(c.urlFilter)?.[1];
    if (host) return [host.toLowerCase()];
    if (MARKER.test(c.urlFilter)) return [`addresses with ${c.urlFilter}`];
  }
  const hosts = c.regexFilter === null ? null : REGEX_HOSTS.exec(c.regexFilter);
  const found = hosts?.[1] ?? hosts?.[2];
  return found ? found.split('|').map((h) => h.replace(/\\/g, '').toLowerCase()) : null;
}

/** Null for a bare ending such as `com`, which matches every site under it. */
function siteName(domain: string | null): string | null {
  if (domain === null) return PICKED_SITE;
  if (domain === OWN_PAGES || /^[a-p]{32}$/.test(domain)) return OWN_PAGES;
  return domain.includes('.') ? domain.toLowerCase() : null;
}
