// Which domains a script names, and how hosts shorten to the part someone registered.

import { attempt } from './helpers';
import type { ServiceNames } from './services';

/** Endings where the name in front is the registered part, including hosts that give each customer a subdomain. */
const TWO_PART = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'ne.jp', 'or.jp', 'com.br', 'com.cn', 'com.tr', 'com.mx',
  'com.ar', 'co.in', 'co.kr', 'co.za', 'com.sg', 'com.hk', 'com.tw', 'co.il', 'com.ua', 'com.pl',
  'github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'herokuapp.com', 'workers.dev', 'pages.dev', 'web.app', 'firebaseapp.com', 'appspot.com',
  'azurewebsites.net', 'cloudfront.net', 'onrender.com', 'fly.dev', 'ngrok.io', 'glitch.me', 'supabase.co',
]);

/** `api.example.co.uk` becomes `example.co.uk`. */
export function registeredDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.');
  return parts.slice(TWO_PART.has(parts.slice(-2).join('.')) ? -3 : -2).join('.');
}

/** The registered domain of an address, or null when it is not one. */
export const domainOf = (url: string | null): string | null => attempt(() => (url ? registeredDomain(new URL(url).hostname) : null));

/** An address right after a quote, so most comments do not match. One built while running cannot be seen. */
const ADDRESS = /["'`](?:https?|wss?):(?:\\?\/){2}([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+)(?![a-z0-9.@-])((?:\\?\/[^"'`\\\s<>$?#{}/]{0,80}){0,12})/gi;

export function addDomains(source: string, domains: Set<string>, services?: ServiceNames): void {
  for (const [, host, path = ''] of source.matchAll(ADDRESS)) {
    if (!host) continue;
    const domain = registeredDomain(host);
    domains.add(domain);
    services?.add(host.toLowerCase(), path.replaceAll('\\', ''), domain);
  }
  services?.addSource(source);
}
