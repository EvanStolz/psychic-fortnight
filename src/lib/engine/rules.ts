// The scoring rules in one place. The engine scores with these tables and the Method page renders them.

import type { HardFail, Tier } from './types';

export interface Rule {
  points: number;
  label: string;
  /** What a finding means, whatever extension it is in. */
  why: string | null;
}

const rule = (points: number, label: string, why: string | null = null): Rule => ({ points, label, why });

/** Permissions with reach. One that is neither here nor in `NO_REACH` is unknown and shows as not analysed. */
export const PERMISSION_RULES: Record<string, Rule> = {
  proxy: rule(30, 'Proxy', 'Can send your browsing through another server.'),
  debugger: rule(30, 'Debugger', 'Can control pages the way developer tools do.'),
  vpnProvider: rule(30, 'VPN provider', 'Can act as a VPN for the device.'),
  nativeMessaging: rule(20, 'Native app messaging', 'Can talk to a program installed on the computer.'),
  webAuthenticationProxy: rule(20, 'Sign-in proxy', 'Can answer security key and passkey prompts.'),
  cookies: rule(15, 'Cookies', 'Can read and change cookies on sites it can reach.'),
  management: rule(15, 'Manages extensions', 'Can see your other extensions and turn them off.'),
  privacy: rule(15, 'Privacy settings', 'Can change browser privacy settings.'),
  desktopCapture: rule(15, 'Screen capture', 'Can record the screen after you agree.'),
  userScripts: rule(15, 'User scripts', 'Can run scripts that are not part of the package.'),
  webRequestFilterResponse: rule(15, 'Rewrites responses', 'Can change what sites send back.'),
  scripting: rule(10, 'Scripting', 'Can run its scripts in pages it can reach.'),
  webRequest: rule(10, 'Web requests', 'Can watch the requests pages make.'),
  history: rule(10, 'History', 'Can read and change browsing history.'),
  browsingData: rule(10, 'Browsing data', 'Can clear history, cookies and other browser data.'),
  clipboardRead: rule(10, 'Clipboard read', 'Can read what you copy.'),
  pageCapture: rule(10, 'Page capture', 'Can save whole pages.'),
  tabCapture: rule(10, 'Tab capture', 'Can record what a tab shows and plays.'),
  contentSettings: rule(10, 'Content settings', 'Can change what sites may do, such as use the camera.'),
  certificateProvider: rule(10, 'Certificates', 'Can offer certificates for signing in.'),
  platformKeys: rule(10, 'Platform keys', 'Can use the device certificates.'),
  pkcs11: rule(10, 'Security modules', 'Can manage security modules such as smart cards.'),
  tabs: rule(5, 'Tabs', 'Can see the address and title of open tabs.'),
  identity: rule(5, 'Identity', 'Can ask you to sign in with an account.'),
  'identity.email': rule(5, 'Account email', 'Can see the email address of the browser account.'),
  webNavigation: rule(5, 'Navigation', 'Can see when pages load and move.'),
  downloads: rule(5, 'Downloads', 'Can start and manage downloads.'),
  'downloads.open': rule(5, 'Opens downloads', 'Can open downloaded files.'),
  geolocation: rule(5, 'Location', 'Can ask for your location.'),
  sessions: rule(5, 'Sessions', 'Can see and reopen recently closed tabs.'),
  declarativeNetRequest: rule(5, 'Network rules', 'Can block or change requests by rules.'),
  declarativeNetRequestWithHostAccess: rule(5, 'Network rules', 'Can block or change requests by rules on sites it can reach.'),
  declarativeNetRequestFeedback: rule(5, 'Network rule matches', 'Can see which requests its rules matched.'),
  webRequestAuthProvider: rule(5, 'Answers sign-in prompts', 'Can answer sign-in prompts from sites.'),
  processes: rule(5, 'Processes', 'Can see what the browser is running.'),
  dns: rule(5, 'DNS lookups', 'Can look up site addresses.'),
  find: rule(5, 'Finds page text', 'Can search the text of pages.'),
  browserSettings: rule(5, 'Browser settings', 'Can change browser settings.'),
  'accessibilityFeatures.modify': rule(5, 'Accessibility settings', 'Can change accessibility settings.'),
  bookmarks: rule(3, 'Bookmarks', 'Can read and change bookmarks.'),
  topSites: rule(3, 'Top sites', 'Can see your most visited sites.'),
  readingList: rule(3, 'Reading list', 'Can read and change the reading list.'),
  search: rule(3, 'Search', 'Can search with your default search engine.'),
  tabGroups: rule(3, 'Tab groups', 'Can see and change tab groups.'),
  contextualIdentities: rule(3, 'Containers', 'Can manage Firefox containers.'),
  'accessibilityFeatures.read': rule(3, 'Accessibility settings', 'Can read accessibility settings.'),
};

/** Permissions with no meaningful reach on their own. */
export const NO_REACH = new Set([
  'activeTab', 'alarms', 'audio', 'background', 'captivePortal', 'clipboardWrite', 'commands', 'contextMenus', 'declarativeContent', 'documentScan',
  'downloads.shelf', 'enterprise.deviceAttributes', 'enterprise.hardwarePlatform', 'enterprise.networkingAttributes', 'enterprise.platformKeys', 'favicon',
  'fileBrowserHandler', 'fileSystemProvider', 'fontSettings', 'gcm', 'idle', 'loginState', 'menus', 'menus.overrideContext', 'notifications', 'offscreen',
  'power', 'printerProvider', 'printing', 'printingMetrics', 'publicSuffix', 'runtime', 'sidePanel', 'storage', 'system.cpu', 'system.display',
  'system.memory', 'system.storage', 'tabHide', 'theme', 'tts', 'ttsEngine', 'unlimitedStorage', 'wallpaper', 'webRequestBlocking', 'windows',
]);

export const REACH_RULES = {
  'host:all': rule(30, 'All sites', 'Can read and change any page you open.'),
  'host:many': rule(15, 'Many sites', 'Can read and change pages on these sites.'),
  'host:some': rule(5, 'Some sites', 'Can read and change pages on these sites.'),
  'combo:cookies-all': rule(10, 'Cookies + all sites', 'Together these can read sign-in cookies for any site.'),
  'external-any': rule(10, 'Any site can message it', 'Any website or extension can send it messages.'),
  'early-page-script': rule(5, 'Early page script', 'Runs inside every page before the page itself starts.'),
  mv2: rule(5, 'Manifest V2', 'Uses the older extension format, which Chrome no longer runs.'),
};

/** This many distinct sites count as "many sites", for host patterns and for stripped headers. */
export const MANY_SITES = 5;

export const CODE_RULES = {
  obfuscated: rule(20, 'Obfuscated code', 'Names in the code were scrambled to make it hard to read.'),
  'remote-own': rule(20, 'Blocked remote script', "The code loads a script from the internet, but only the extension's own pages could run it. Chrome blocks outside scripts there, so it may never run. That is why it adds points and is not a hard fail."),
  'built-code': rule(15, 'Code built from data', 'Runs text as code, so the package does not show all that can run.'),
  'disables-extensions': rule(15, 'Turns off extensions', 'Can switch off other extensions.'),
  'strips-some': rule(15, 'Strips headers on a few pages', 'Removes a protection header on a few pages.'),
  'csp-remote': rule(15, 'Allows remote scripts', 'Its own pages may load scripts from the internet.'),
  'sets-proxy': rule(10, 'Sets the proxy', 'Changes where browser traffic is sent.'),
  'reads-all-cookies': rule(10, 'Reads all cookies', 'Asks for every cookie it can reach at once.'),
  'rewrites-headers': rule(10, 'Rewrites headers', 'Can change the headers of pages as they load.'),
  binary: rule(5, 'Binary code', 'Compiled code, which we can find but not read.'),
  secret: rule(5, 'Live secret in code', 'A working-looking key was left in the package. We hide it here.'),
};

/** Points for a vulnerable library by its worst known flaw. Low-severity flaws do not score. */
export const LIBRARY_POINTS: Record<string, number> = { medium: 5, high: 10, critical: 15 };

export const REPUTATION_RULES = {
  /** The store has it gone, or could not be asked. */
  'listed-removed': rule(60, 'Once removed from the store', 'A public list says the store once took it down.'),
  'listed-suspicious': rule(40, 'Listed suspicious', 'On a list of suspicious extensions.'),
  gone: rule(30, 'Gone from the store', 'The store no longer offers it.'),
  /** Reported as `listed-removed`: the list keeps extensions that came back, so a listed one can be in the store today. */
  'listed-returned': rule(20, 'Once removed, now back in the store'),
  'no-privacy-policy': rule(10, 'No privacy policy', 'The store listing has no privacy policy.'),
  'not-trader': rule(5, 'Not a trader', 'The publisher told the store it is not a business.'),
  'free-email': rule(5, 'Free email', 'The contact address is from a free email service.'),
  'no-website': rule(5, 'No website', 'The store listing names no website.'),
};

/** Reputation rules that come from the store listing. */
export const LISTING_RULES = new Set(['no-privacy-policy', 'not-trader', 'free-email', 'no-website']);

/** Compared with the version saved in the library. New findings also score their own points. */
export const CHANGE_RULES = {
  hardFail: rule(50, 'New hard fail'),
  publisherRenamed: rule(25, 'Publisher renamed'),
  emailMoved: rule(25, 'Contact email moved'),
  codeAfterPublisher: rule(25, 'New code after publisher change'),
  websiteMoved: rule(15, 'Website moved'),
  newDomains: rule(5, 'New domains'),
  newSites: rule(5, 'New sites'),
  codeGrew: rule(5, 'Code grew by half'),
  renamed: rule(5, 'Extension renamed'),
  policyMoved: rule(5, 'Privacy policy moved'),
};

export const HARD_FAILS = {
  malware: { label: 'On a known-malware list', why: 'Researchers list this extension as harmful.' },
  'off-store-updates': { label: 'Updates from outside the store', why: 'New versions skip the store and its review.' },
  'remote-code': { label: 'Runs code it downloads', why: 'Loads code from the internet that is not in the package.' },
  'strips-headers': { label: 'Strips page security headers', why: 'Removes headers that protect pages from attack.' },
  'obfuscated-network': { label: 'Obfuscated code with network calls', why: 'Hides its code and contacts servers.' },
  signature: { label: 'Signature fails', why: 'The signature is missing, or does not match the package.' },
};

export const hardFail = (id: keyof typeof HARD_FAILS, detail: string, source?: string): HardFail => ({ rule: id, label: HARD_FAILS[id].label, detail, source });

export const SCORED_RULES = { ...REACH_RULES, ...CODE_RULES, ...REPUTATION_RULES, ...CHANGE_RULES };
export type RuleId = keyof typeof SCORED_RULES;

/** Null for a permission with no reach, or one the rules do not know. The name comes from the package, so it can be anything. */
export const permissionRule = (name: string): Rule | null => (Object.hasOwn(PERMISSION_RULES, name) ? (PERMISSION_RULES[name] ?? null) : null);

/** A permission or site the extension can ask for later counts half. */
export const optional = ({ points, label, why }: Rule): Rule => ({ points: Math.ceil(points / 2), label: `${label} (optional)`, why });

/** One plain line on what a finding means. */
export function explain(id: string): string | null {
  if (id.startsWith('lib:')) return 'A bundled library with a published security flaw.';
  if (id.startsWith('perm:')) return permissionRule(id.slice(5).replace(/:optional$/, ''))?.why ?? null;
  if (id === 'host:all:optional') return 'Can ask later to read and change any page.';
  const rules: Record<string, { why: string | null }> = { ...SCORED_RULES, ...HARD_FAILS };
  return rules[id]?.why ?? null;
}

/** Upper bounds of Low, Medium and High for warning signs. Anything above the last is Critical. */
export const TIERS: [number, number, number] = [9, 24, 49];

export function tierFor(points: number): Tier {
  return (['low', 'medium', 'high'] as const).find((_, i) => points <= (TIERS[i] as number)) ?? 'critical';
}

export const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com',
  'aol.com', 'icloud.com', 'me.com', 'mail.com', 'gmx.com', 'gmx.net', 'gmx.de', 'web.de', 'proton.me',
  'protonmail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'qq.com', '163.com', '126.com', 'zoho.com', 'tutanota.com',
]);

export const STORE_UPDATE_HOSTS = new Set(['clients2.google.com', 'edge.microsoft.com']);

/** Live keys left in the code. `starts` is for prefilter.ts: a script with a key holds one of the texts in each. */
export const SECRETS: { name: string; re: RegExp; starts: string[] }[] = [
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/, starts: ['AKIA'] },
  // The header alone is common in code that reads keys, so key data has to follow it.
  { name: 'private key', re: /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{40,}/, starts: ['PRIVATE KEY-----'] },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36}\b/, starts: ['ghp_|gho_|ghu_|ghs_|ghr_'] },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, starts: ['xoxa-|xoxb-|xoxp-|xoxr-|xoxs-'] },
  { name: 'Stripe live key', re: /\bsk_live_[A-Za-z0-9]{20,}/, starts: ['sk_live_'] },
  { name: 'OpenAI key', re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/, starts: [[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'].map((c) => `sk-${c}`).join('|')] },
  { name: 'Anthropic key', re: /\bsk-ant-[A-Za-z0-9_-]{32,}/, starts: ['sk-ant-'] },
];
