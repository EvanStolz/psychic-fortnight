// Reads every script as a syntax tree and scores what the code does. Strings and comments never match a rule.

import type { AnyNode, Expression, Node, ObjectExpression, Options, SpreadElement, Super } from 'acorn';
import { Parser } from 'acorn';
import { addDomains } from './domains';
import { Tally } from './findings';
import type { Condition } from './headers';
import { limitedTo, OWN_PAGES } from './headers';
import { isObject, parseLooseJson } from './manifest';
import { needsParsing } from './prefilter';
import { CODE_RULES, HARD_FAILS, MANY_SITES } from './rules';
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
}

export const SCRIPT = /\.(m|c)?js$/i;
const NETWORK = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource']);
const SECURITY_HEADERS = /^(content-security-policy|x-frame-options)$/i;
const REMOTE_URL = /^(https?:)?\/\//i;

const SECRETS: { name: string; re: RegExp }[] = [
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  // The header alone is common in code that reads keys, so key data has to follow it.
  { name: 'private key', re: /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{40,}/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36}\b/ },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'Stripe live key', re: /\bsk_live_[A-Za-z0-9]{20,}/ },
  { name: 'OpenAI key', re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/ },
  { name: 'Anthropic key', re: /\bsk-ant-[A-Za-z0-9_-]{32,}/ },
];

/** Adds to `code` when given, so manifest and code findings share one Code axis. */
export function analyseCode(files: Map<string, Uint8Array>, ruleFiles: string[], code = new Tally()): CodeResult {
  const hardFails: HardFail[] = [];
  const unreadable: string[] = [];
  let scripts = 0;
  const imports: RemoteImport[] = [];
  const removals: Removal[] = [];
  const domains = new Set<string>();

  for (const [path, bytes] of files) {
    if (/\.wasm$/i.test(path)) code.add('binary', CODE_RULES.binaryCode.points, CODE_RULES.binaryCode.label, path);
    if (!SCRIPT.test(path) || isMacLeftover(bytes)) continue;
    scripts++;
    if (bytes.length > MAX_SCRIPT_BYTES) {
      unreadable.push(`${path} (too large)`);
      continue;
    }
    const source = text(bytes);
    addDomains(source, domains);
    if (!needsParsing(source)) continue;
    const nodes = parseScript(source);
    if (nodes) scanScript(path, source, nodes, code, hardFails, imports, removals);
    // JSON saved as .js is a syntax error in a browser too, so it can only be read as data.
    else if (!isJson(source)) unreadable.push(path);
  }

  // Firebase's push worker is often left in the package. Nothing runs it unless another file names it.
  for (const { path, detail } of imports) {
    if (isNamedElsewhere(path, files)) hardFails.push({ rule: 'remote-code', label: HARD_FAILS.remoteCode, detail });
  }

  for (const path of ruleFiles) {
    const raw = files.get(path);
    if (raw) scanRuleFile(path, text(raw), removals);
  }
  scoreRemovals(removals, code, hardFails);

  return { code, hardFails: dedupe(hardFails), scripts, unreadable, domains };
}

/** One place that removes a page security header. */
interface Removal {
  header: string;
  where: string;
  /** From `limitedTo`: null when it covers every site or cannot be read. */
  sites: string[] | null;
}

/** A hard fail on every site or on many of them, and points when it stays on a few. */
function scoreRemovals(removals: Removal[], code: Tally, hardFails: HardFail[]): void {
  const everywhere = removals.find((r) => r.sites === null);
  const sites = new Set(removals.flatMap((r) => r.sites ?? []));
  if (everywhere) hardFails.push({ rule: 'strips-headers', label: HARD_FAILS.stripsHeaders, detail: `Removes ${everywhere.header} ${everywhere.where}.` });
  else if (sites.size >= MANY_SITES) hardFails.push({ rule: 'strips-headers', label: HARD_FAILS.stripsHeaders, detail: `Removes them on ${sites.size} sites.` });
  else for (const { header, where, sites: on } of removals) code.add('strips-some', CODE_RULES.stripsSome.points, CODE_RULES.stripsSome.label, `${header} on ${on?.join(', ') || 'chosen tabs'} ${where}`);
}

interface RemoteImport {
  path: string;
  detail: string;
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

function isNamedElsewhere(path: string, files: Map<string, Uint8Array>): boolean {
  const base = path.slice(path.lastIndexOf('/') + 1);
  for (const [other, bytes] of files) {
    if (other !== path && /\.(m?js|cjs|json|html?)$/i.test(other) && text(bytes).includes(base)) return true;
  }
  return false;
}

/** The node types a rule reads. */
const WANTED = new Set(['CallExpression', 'NewExpression', 'ImportExpression', 'AssignmentExpression', 'ObjectExpression', 'Identifier', 'Literal']);

/** What acorn's parser has but its types leave out: the steps that complete a node. */
interface NodeFinisher {
  finishNode(node: Node, type: string): Node;
  finishNodeAt(node: Node, type: string, pos: number, loc: unknown): Node;
}

let found: AnyNode[] = [];

/** Collects nodes while acorn parses, which saves walking the whole tree again. */
const CollectingParser = Parser.extend((Base) => {
  const base = Base.prototype as unknown as NodeFinisher;
  class Collecting extends Base {
    finishNode(node: Node, type: string): Node {
      const done = base.finishNode.call(this, node, type);
      if (WANTED.has(type)) found.push(done as AnyNode);
      return done;
    }
    finishNodeAt(node: Node, type: string, pos: number, loc: unknown): Node {
      const done = base.finishNodeAt.call(this, node, type, pos, loc);
      if (WANTED.has(type)) found.push(done as AnyNode);
      return done;
    }
  }
  return Collecting;
});

/** The nodes the rules read, or null when the source is not a script. */
function parseScript(source: string): AnyNode[] | null {
  const base: Options = { ecmaVersion: 'latest', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true };
  for (const sourceType of ['module', 'script'] as const) {
    found = [];
    try {
      CollectingParser.parse(source, { ...base, sourceType });
      return found;
    } catch {
      // Try the other source type.
    } finally {
      found = [];
    }
  }
  return null;
}

function scanScript(path: string, source: string, nodes: AnyNode[], code: Tally, hardFails: HardFail[], imports: RemoteImport[], removals: Removal[]): void {
  const at = (node: Node): string => `${path}:${lineOf(source, node.start)}`;
  let obfuscatedNames = 0;
  let network = false;
  const removed: { node: Node; header: string }[] = [];
  const rules: { node: Node; sites: string[] }[] = [];
  const createsScript = /createElement\(\s*["'`]script["'`]\s*\)/.test(source);

  const countName = (name: string): void => {
    if (/^_0x[0-9a-f]{3,}$/i.test(name)) obfuscatedNames++;
    if (NETWORK.has(name)) network = true;
  };

  const builtCode = (node: Node, args: (Expression | SpreadElement)[]): void => {
    const last = args[args.length - 1];
    if (last && !isStaticString(last)) code.add('built-code', CODE_RULES.builtCode.points, CODE_RULES.builtCode.label, at(node));
  };

  const call = (node: Node, callee: Expression | Super, args: (Expression | SpreadElement)[]): void => {
    const name = chain(callee);
    if (name === 'eval' || name === 'window.eval' || name === 'globalThis.eval' || name === 'self.eval') builtCode(node, args.slice(0, 1));
    else if (name === 'Function' || name === 'window.Function' || name === 'globalThis.Function') builtCode(node, args);
    else if (name.endsWith('management.setEnabled')) code.add('disables-extensions', CODE_RULES.disablesExtensions.points, CODE_RULES.disablesExtensions.label, at(node));
    else if (name.endsWith('proxy.settings.set')) code.add('sets-proxy', CODE_RULES.setsProxy.points, CODE_RULES.setsProxy.label, at(node));
    else if (name.endsWith('cookies.getAll') && readsEveryCookie(args[0])) code.add('reads-all-cookies', CODE_RULES.readsAllCookies.points, CODE_RULES.readsAllCookies.label, at(node));
    else if (/on(HeadersReceived|BeforeSendHeaders)\.addListener$/.test(name) && args.some((a) => a.type === 'ArrayExpression' && a.elements.some((e) => e?.type === 'Literal' && e.value === 'blocking'))) {
      code.add('rewrites-headers', CODE_RULES.rewritesHeaders.points, CODE_RULES.rewritesHeaders.label, at(node));
    } else if (/tabs\.executeScript$/.test(name)) {
      const details = args.find((a): a is ObjectExpression => a.type === 'ObjectExpression');
      const codeProp = details && property(details, 'code');
      if (codeProp && !isStaticString(codeProp)) code.add('built-code', CODE_RULES.builtCode.points, CODE_RULES.builtCode.label, at(node));
    } else if (name === 'importScripts' && args.some((a) => isRemoteUrl(a))) {
      imports.push({ path, detail: `importScripts of a remote URL at ${at(node)}.` });
    }
  };

  for (const node of nodes) {
    switch (node.type) {
      case 'CallExpression':
      case 'NewExpression':
        call(node, node.callee, node.arguments);
        break;
      case 'ImportExpression':
        if (isRemoteUrl(node.source)) hardFails.push({ rule: 'remote-code', label: HARD_FAILS.remoteCode, detail: `import() of a remote URL at ${at(node)}.` });
        break;
      case 'AssignmentExpression':
        if (createsScript && node.left.type === 'MemberExpression' && chain(node.left).endsWith('.src') && isRemoteUrl(node.right) && /\.m?js([?#]|$)/i.test(staticString(node.right) ?? '')) {
          hardFails.push({ rule: 'remote-code', label: HARD_FAILS.remoteCode, detail: `Loads a remote script at ${at(node)}.` });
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
        if (NETWORK.has(node.value)) network = true;
        if (node.value.length < 20) break;
        for (const s of SECRETS) {
          if (s.re.test(node.value)) code.add('secret', CODE_RULES.secret.points, CODE_RULES.secret.label, `${s.name} at ${at(node)}`);
        }
        break;
    }
  }

  for (const { node, header } of removed) {
    const rule = rules.find((r) => r.node.start <= node.start && node.end <= r.node.end);
    removals.push({ header, where: `at ${at(node)}`, sites: rule?.sites ?? null });
  }

  if (obfuscatedNames >= OBFUSCATED_NAMES) {
    code.add('obfuscated', CODE_RULES.obfuscated.points, CODE_RULES.obfuscated.label, path);
    if (network) hardFails.push({ rule: 'obfuscated-network', label: HARD_FAILS.obfuscatedNetwork, detail: `${path} hides its code and talks to the network.` });
  }
}

/** declarativeNetRequest rule files that remove page security headers. */
function scanRuleFile(path: string, source: string, removals: Removal[]): void {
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
        removals.push({ header: h.header, where: `in ${path}`, sites: isObject(rule.condition) ? limitedTo(conditionFrom(rule.condition)) : null });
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

function lineOf(source: string, offset: number): number {
  let line = 1;
  for (let i = source.indexOf('\n'); i >= 0 && i < offset; i = source.indexOf('\n', i + 1)) line++;
  return line;
}

function dedupe(fails: HardFail[]): HardFail[] {
  const seen = new Map<string, HardFail>();
  for (const f of fails) if (!seen.has(f.rule)) seen.set(f.rule, f);
  return [...seen.values()];
}
