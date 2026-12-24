// Reads every script as a syntax tree and scores what the code does. Strings and comments never match a rule.

import type { AnyNode, Expression, Node, ObjectExpression, SpreadElement, Super } from 'acorn';
import { addDomains } from './domains';
import { Evidence, lineOf } from './excerpt';
import { Tally } from './findings';
import { Grams } from './grams';
import type { Condition } from './headers';
import { limitedTo, OWN_PAGES } from './headers';
import type { LibraryFinder } from './libs';
import { isObject, parseLooseJson } from './manifest';
import { ALWAYS_PARSE, CREATES_SCRIPT, findPlaces } from './prefilter';
import { CODE_RULES, HARD_FAILS, MANY_SITES, SECRETS } from './rules';
import type { CleanBodies, Reader } from './script';
import { readScript } from './script';
import type { Services } from './services';
import { ServiceNames } from './services';
import type { HardFail } from './types';
import { text } from './unzip';

/** Scripts larger than this are not parsed and count as not analysed. */
export const MAX_SCRIPT_BYTES = 12 * 1024 * 1024;
/** This many `_0x1a2b`-style names in one file marks it as machine-obfuscated. */
export const OBFUSCATED_NAMES = 20;

export interface CodeResult {
  code: Tally;
  hardFails: HardFail[];
  scripts: number;
  /** Scripts that could not be parsed or were too large. */
  unreadable: string[];
  /** Domains the scripts name. */
  domains: Set<string>;
  services: Services;
  /** Scripts too large to look through at all. */
  tooLarge: number;
  /** The lines behind each finding and hard fail. */
  seen: Evidence;
}

export const SCRIPT = /\.(m|c)?js$/i;
const NETWORK = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource']);
const SECURITY_HEADERS = /^(content-security-policy|x-frame-options)$/i;
const REMOTE_URL = /^(https?:)?\/\//i;

/**
 * Adds to `code` when given, so manifest and code findings share one Code axis. `webScripts` is from the manifest: a
 * list when only those scripts reach web pages and Chrome keeps outside scripts off the extension's own pages.
 * `libraries` gets to read each script too, so none is opened twice.
 */
export function analyseCode(files: Map<string, Uint8Array>, ruleFiles: string[], code = new Tally(), webScripts: string[] | null = null, libraries?: LibraryFinder): CodeResult {
  const hardFails: HardFail[] = [];
  const unreadable: string[] = [];
  let scripts = 0;
  const imports: RemoteCode[] = [];
  const loads: RemoteCode[] = [];
  const removals: Removal[] = [];
  const domains = new Set<string>();
  const services = new ServiceNames();
  let tooLarge = 0;
  const seen = new Evidence();
  const bodies: CleanBodies = new Map();
  const grams = new Grams();

  for (const [path, bytes] of files) {
    if (/\.wasm$/i.test(path)) code.add('binary', CODE_RULES.binaryCode.points, CODE_RULES.binaryCode.label, path);
    if (!SCRIPT.test(path)) continue;
    const source = openScript(bytes, grams);
    libraries?.read(path, source, grams);
    if (isMacLeftover(bytes)) continue;
    scripts++;
    if (source === null) {
      unreadable.push(`${path} (too large)`);
      tooLarge++;
      continue;
    }
    addDomains(source, domains, services);
    const places = source.length > ALWAYS_PARSE ? findPlaces(source, grams) : null;
    if (places?.length === 0) continue;
    const script = readScript(source, () => scriptReader(path, source), bodies, places);
    if (script) script.score({ code, hardFails, imports, loads, removals, seen });
    // JSON saved as .js is a syntax error in a browser too, so it can only be read as data.
    else if (!isJson(source)) unreadable.push(path);
  }

  // Firebase's push worker is often left in the package. Nothing runs it unless another file names it.
  for (const { path, detail, show } of imports) {
    if (!isNamedElsewhere(path, files)) continue;
    hardFails.push({ rule: 'remote-code', label: HARD_FAILS.remoteCode, detail });
    show('remote-code');
  }

  for (const { path, detail, place, show } of loads) {
    if (webScripts && !reachesWebPages(path, webScripts, files)) {
      code.add('remote-own', CODE_RULES.remoteOwn.points, CODE_RULES.remoteOwn.label, place);
      show('remote-own');
    } else {
      hardFails.push({ rule: 'remote-code', label: HARD_FAILS.remoteCode, detail });
      show('remote-code');
    }
  }

  for (const path of ruleFiles) {
    const raw = files.get(path);
    if (raw) scanRuleFile(path, text(raw), removals, seen);
  }
  scoreRemovals(removals, code, hardFails);

  return { code, hardFails: dedupe(hardFails), scripts, unreadable, domains, services: services.all(), tooLarge, seen };
}

/** The text of a script, which `grams` then holds, or null when it is too large to look through. */
export function openScript(bytes: Uint8Array, grams: Grams): string | null {
  if (bytes.length > MAX_SCRIPT_BYTES) return null;
  const source = text(bytes);
  grams.load(source);
  return source;
}

/** One place that removes a page security header. */
interface Removal {
  header: string;
  where: string;
  /** From `limitedTo`: null when it covers every site or cannot be read. */
  sites: string[] | null;
  show: Show;
}

/** Keeps the lines at one place as evidence for a rule. */
type Show = (rule: string) => void;

/** A hard fail on every site or on many of them, and points when it stays on a few. */
function scoreRemovals(removals: Removal[], code: Tally, hardFails: HardFail[]): void {
  const everywhere = removals.find((r) => r.sites === null);
  const sites = new Set(removals.flatMap((r) => r.sites ?? []));
  if (everywhere) {
    hardFails.push({ rule: 'strips-headers', label: HARD_FAILS.stripsHeaders, detail: `Removes ${everywhere.header} ${everywhere.where}.` });
    everywhere.show('strips-headers');
  } else if (sites.size >= MANY_SITES) {
    hardFails.push({ rule: 'strips-headers', label: HARD_FAILS.stripsHeaders, detail: `Removes them on ${sites.size} sites.` });
    for (const { show } of removals) show('strips-headers');
  } else {
    for (const { header, where, sites: on, show } of removals) {
      code.add('strips-some', CODE_RULES.stripsSome.points, CODE_RULES.stripsSome.label, `${header} on ${on?.join(', ') || 'chosen tabs'} ${where}`);
      show('strips-some');
    }
  }
}

/** Where a script's findings go. */
interface Scores {
  code: Tally;
  hardFails: HardFail[];
  imports: RemoteCode[];
  loads: RemoteCode[];
  removals: Removal[];
  seen: Evidence;
}

/** One place that runs a script from the internet: `imports` in a worker, `loads` in a page. */
interface RemoteCode {
  path: string;
  detail: string;
  place: string;
  show: Show;
}

/** macOS adds `._name.js` files that hold folder settings, marked by these four bytes. */
function isMacLeftover(bytes: Uint8Array): boolean {
  return bytes[0] === 0 && bytes[1] === 5 && bytes[2] === 0x16 && bytes[3] === 7;
}

function isJson(source: string): boolean {
  try {
    parseLooseJson(source);
    return true;
  } catch {
    return false;
  }
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function isNamedElsewhere(path: string, files: Map<string, Uint8Array>, by = /\.(m?js|cjs|json|html?)$/i): boolean {
  const base = baseName(path);
  for (const [other, bytes] of files) if (other !== path && by.test(other) && text(bytes).includes(base)) return true;
  return false;
}

/** True when a page the user visits could get this script: the manifest puts it there, or another script names it and might. */
function reachesWebPages(path: string, webScripts: string[], files: Map<string, Uint8Array>): boolean {
  return webScripts.some((s) => baseName(s) === baseName(path)) || isNamedElsewhere(path, files, /\.(m?js|cjs|json)$/i);
}

/** Collects what one script does. Nothing is scored until `score`, since a script may be read twice. */
function scriptReader(path: string, source: string): Reader & { score(out: Scores): void } {
  const at = (node: Node): string => `${path}:${lineOf(source, node.start)}`;
  let obfuscatedNames = 0;
  const events: ((out: Scores) => void)[] = [];
  const add = (rule: string, { points, label }: { points: number; label: string }, node: Node, what?: string): void => {
    events.push(({ code, seen }) => {
      code.add(rule, points, label, what ? `${what} at ${at(node)}` : at(node));
      seen.add(rule, path, source, node.start, node.end);
    });
  };
  const load = (node: Node, detail: () => string): void => {
    events.push(({ loads, seen }) => loads.push({ path, detail: detail(), place: at(node), show: (rule) => seen.add(rule, path, source, node.start, node.end) }));
  };
  const removed: { node: Node; header: string }[] = [];
  const rules: { node: Node; sites: string[] }[] = [];
  const createsScript = CREATES_SCRIPT.test(source);

  const countName = (name: string): void => {
    // Every identifier comes through here, so most should cost one look at their first character.
    if (name.charCodeAt(0) === 95) {
      if (/^_0x[0-9a-f]{3,}$/i.test(name)) obfuscatedNames++;
    } else if (NETWORK.has(name)) reader.network = true;
  };

  const builtCode = (node: Node, args: (Expression | SpreadElement)[]): void => {
    const last = args[args.length - 1];
    if (last && !isStaticString(last)) add('built-code', CODE_RULES.builtCode, node);
  };

  const call = (node: Node, callee: Expression | Super, args: (Expression | SpreadElement)[]): void => {
    const name = chain(callee);
    if (name === 'eval' || name === 'window.eval' || name === 'globalThis.eval' || name === 'self.eval') builtCode(node, args.slice(0, 1));
    else if (name === 'Function' || name === 'window.Function' || name === 'globalThis.Function') builtCode(node, args);
    else if (name.endsWith('management.setEnabled')) add('disables-extensions', CODE_RULES.disablesExtensions, node);
    else if (name.endsWith('proxy.settings.set')) add('sets-proxy', CODE_RULES.setsProxy, node);
    else if (name.endsWith('cookies.getAll') && readsEveryCookie(args[0])) add('reads-all-cookies', CODE_RULES.readsAllCookies, node);
    else if (/on(HeadersReceived|BeforeSendHeaders)\.addListener$/.test(name) && args.some((a) => a.type === 'ArrayExpression' && a.elements.some((e) => e?.type === 'Literal' && e.value === 'blocking'))) {
      add('rewrites-headers', CODE_RULES.rewritesHeaders, node);
    } else if (/tabs\.executeScript$/.test(name)) {
      const details = args.find((a): a is ObjectExpression => a.type === 'ObjectExpression');
      const codeProp = details && property(details, 'code');
      if (codeProp && !isStaticString(codeProp)) add('built-code', CODE_RULES.builtCode, node);
    } else if (name === 'importScripts' && args.some((a) => isRemoteUrl(a))) {
      events.push(({ imports, seen }) => imports.push({ path, detail: `importScripts of a remote URL at ${at(node)}.`, place: at(node), show: (rule) => seen.add(rule, path, source, node.start, node.end) }));
    }
  };

  const visit = (node: AnyNode): void => {
    switch (node.type) {
      case 'CallExpression':
      case 'NewExpression':
        call(node, node.callee, node.arguments);
        break;
      case 'ImportExpression':
        if (isRemoteUrl(node.source)) load(node, () => `import() of a remote URL at ${at(node)}.`);
        break;
      case 'AssignmentExpression':
        if (createsScript && node.left.type === 'MemberExpression' && chain(node.left).endsWith('.src') && isRemoteUrl(node.right) && /\.m?js([?#]|$)/i.test(staticString(node.right) ?? '')) {
          load(node, () => `Loads a remote script at ${at(node)}.`);
        }
        break;
      case 'ObjectExpression': {
        const header = property(node, 'header');
        const operation = property(node, 'operation');
        const name = header && staticString(header);
        if (name && operation && SECURITY_HEADERS.test(name) && staticString(operation) === 'remove') removed.push({ node, header: name });
        const condition = property(node, 'condition');
        const sites = condition?.type === 'ObjectExpression' && property(node, 'action') ? limitedTo(readCondition(condition, source)) : null;
        if (sites) rules.push({ node, sites });
        break;
      }
      case 'Identifier':
        countName(node.name);
        break;
      case 'Literal':
        if (typeof node.value !== 'string') break;
        if (NETWORK.has(node.value)) reader.network = true;
        if (node.value.length < 20) break;
        for (const s of SECRETS) {
          if (s.re.test(node.value)) add('secret', CODE_RULES.secret, node, s.name);
        }
        break;
    }
  };

  const score = (out: Scores): void => {
    for (const event of events) event(out);
    for (const { node, header } of removed) {
      const rule = rules.find((r) => r.node.start <= node.start && node.end <= r.node.end);
      out.removals.push({ header, where: `at ${at(node)}`, sites: rule?.sites ?? null, show: (name) => out.seen.add(name, path, source, node.start, node.end) });
    }
    if (obfuscatedNames < OBFUSCATED_NAMES) return;
    const name = source.search(/_0x[0-9a-f]{3,}/i);
    out.code.add('obfuscated', CODE_RULES.obfuscated.points, CODE_RULES.obfuscated.label, path);
    out.seen.add('obfuscated', path, source, name);
    if (!reader.network) return;
    out.hardFails.push({ rule: 'obfuscated-network', label: HARD_FAILS.obfuscatedNetwork, detail: `${path} hides its code and talks to the network.` });
    out.seen.add('obfuscated-network', path, source, name);
  };

  const reader = { visit, marks: () => events.length + removed.length + rules.length + obfuscatedNames, network: false, createsScript, score };
  return reader;
}

/** declarativeNetRequest rule files that remove page security headers. */
function scanRuleFile(path: string, source: string, removals: Removal[], seen: Evidence): void {
  // Ad blockers ship many megabytes of rules, and few name a header.
  if (!/content-security-policy|x-frame-options|\\u/i.test(source)) return;
  let rules;
  try {
    rules = parseLooseJson(source);
  } catch {
    return;
  }
  if (!Array.isArray(rules)) return;
  for (const rule of rules) {
    if (!isObject(rule) || !isObject(rule.action) || rule.action.type !== 'modifyHeaders') continue;
    const headers = rule.action.responseHeaders;
    if (!Array.isArray(headers)) continue;
    for (const h of headers) {
      if (isObject(h) && typeof h.header === 'string' && SECURITY_HEADERS.test(h.header) && h.operation === 'remove') {
        removals.push({ header: h.header, where: `in ${path}`, sites: isObject(rule.condition) ? limitedTo(conditionFrom(rule.condition)) : null, show: (name) => seen.add(name, path, source, source.indexOf(`"${h.header}"`)) });
      }
    }
  }
}

const DOMAIN_LISTS = ['requestDomains', 'initiatorDomains', 'domains'];

function conditionFrom(c: Record<string, unknown>): Condition {
  const string = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    tabs: Array.isArray(c.tabIds) && c.tabIds.length > 0,
    domains: DOMAIN_LISTS.map((k) => (Array.isArray(c[k]) ? c[k].map(string) : null)),
    urlFilter: string(c.urlFilter),
    regexFilter: string(c.regexFilter),
  };
}

function readCondition(c: ObjectExpression, source: string): Condition {
  const tabs = property(c, 'tabIds');
  const string = (key: string): string | null => {
    const value = property(c, key);
    return value && (staticString(value) ?? constant(value, source));
  };
  return {
    tabs: tabs !== null && !(tabs.type === 'ArrayExpression' && tabs.elements.length === 0),
    domains: DOMAIN_LISTS.map((k) => {
      const list = property(c, k);
      if (list?.type !== 'ArrayExpression' || list.elements.some((e) => !e || e.type === 'SpreadElement')) return null;
      return list.elements.map((e) => (e && e.type !== 'SpreadElement' && chain(e).endsWith('runtime.id') ? OWN_PAGES : e && staticString(e)));
    }),
    urlFilter: string('urlFilter'),
    regexFilter: string('regexFilter'),
  };
}

/** The text of a constant set once in the same file. Short names are skipped, since minified code reuses them. */
function constant(node: Expression, source: string): string | null {
  if (node.type !== 'Identifier' || !/^\w{6,}$/.test(node.name)) return null;
  const set = [...source.matchAll(new RegExp(`\\b${node.name}\\s*=(?![=>])\\s*(?:(["'])([^"'\\\\\\n]*)\\1)?`, 'g'))];
  return set.length === 1 ? (set[0]?.[2] ?? null) : null;
}

/** `chrome.cookies.getAll({})` or with only a store ID reads every cookie in the browser. */
function readsEveryCookie(arg: Expression | SpreadElement | undefined): boolean {
  if (!arg) return true;
  if (arg.type !== 'ObjectExpression') return false;
  return !['url', 'domain', 'name'].some((k) => property(arg, k));
}

/** A dotted name for a callee, such as `chrome.proxy.settings.set`. Unknown parts become `?`. */
export function chain(node: Expression | Super): string {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') {
    const object = node.object.type === 'Super' ? 'super' : chain(node.object);
    if (!node.computed && node.property.type === 'Identifier') return `${object}.${node.property.name}`;
    if (node.computed && node.property.type === 'Literal' && typeof node.property.value === 'string') return `${object}.${node.property.value}`;
    return `${object}.?`;
  }
  if (node.type === 'ChainExpression') return chain(node.expression);
  return '?';
}

function property(obj: ObjectExpression, key: string): Expression | null {
  for (const p of obj.properties) {
    if (p.type !== 'Property') continue;
    const name = p.key.type === 'Identifier' && !p.computed ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
    if (name === key) return p.value;
  }
  return null;
}

function staticString(node: AnyNode): string | null {
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis.map((q) => q.value.cooked ?? '').join('');
  return null;
}

function isStaticString(node: AnyNode): boolean {
  return staticString(node) !== null;
}

function isRemoteUrl(node: AnyNode): boolean {
  const s = staticString(node);
  return s !== null && REMOTE_URL.test(s);
}

function dedupe(fails: HardFail[]): HardFail[] {
  const seen = new Map<string, HardFail>();
  for (const f of fails) if (!seen.has(f.rule)) seen.set(f.rule, f);
  return [...seen.values()];
}
