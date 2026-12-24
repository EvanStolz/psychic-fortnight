// The rules for one script: what each piece of its syntax tree means. When a rule is added here, add its shape to
// prefilter.ts, or it will be skipped in large scripts.

import type { AnyNode, Expression, Node, ObjectExpression, SpreadElement, Super } from 'acorn';
import type { Condition } from './headers';
import { DOMAIN_LISTS, isSecurityHeader, limitedTo, OWN_PAGES } from './headers';
import { CREATES_SCRIPT } from './prefilter';
import type { RuleId } from './rules';
import { SECRETS } from './rules';
import type { Reader } from './script';

const NETWORK = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource']);
const REMOTE_URL = /^(https?:)?\/\//i;
/** Machine-made names such as `_0x1a2b`. */
export const ODD_NAME = /_0x[0-9a-f]{3,}/i;

type Arg = Expression | SpreadElement;

/** Calls that count, by the last part of their name. `when` looks at the arguments. */
const CALLS = new Map<string, { rule: RuleId; name: RegExp; when?: (args: Arg[]) => boolean }>([
  ['eval', { rule: 'built-code', name: /^(?:(?:window|globalThis|self)\.)?eval$/, when: ([code]) => isWorkedOut(code) }],
  ['Function', { rule: 'built-code', name: /^(?:(?:window|globalThis)\.)?Function$/, when: (args) => isWorkedOut(args.at(-1)) }],
  ['executeScript', { rule: 'built-code', name: /tabs\.executeScript$/, when: (args) => isWorkedOut(property(args.find((a) => a.type === 'ObjectExpression'), 'code')) }],
  ['setEnabled', { rule: 'disables-extensions', name: /management\.setEnabled$/ }],
  ['set', { rule: 'sets-proxy', name: /proxy\.settings\.set$/ }],
  ['getAll', { rule: 'reads-all-cookies', name: /cookies\.getAll$/, when: ([filter]) => readsEveryCookie(filter) }],
  ['addListener', { rule: 'rewrites-headers', name: /on(?:HeadersReceived|BeforeSendHeaders)\.addListener$/, when: (args) => args.some(isBlocking) }],
]);

/** What one script does. Nothing is scored here, since a script may be read twice. */
export interface ScriptFacts {
  found: { rule: RuleId; node: Node; what?: string }[];
  /** Where a worker runs a script from the internet. */
  imports: Node[];
  /** Where a page does, and how. */
  loads: { node: Node; how: string }[];
  /** Where it removes a security header. `sites` is from `limitedTo`. */
  removals: { node: Node; header: string; sites: string[] | null }[];
  oddNames: number;
  network: boolean;
}

/** Collects what one script does as its nodes are read. */
export class ScriptReader implements Reader {
  network = false;
  readonly createsScript: boolean;
  private readonly found: ScriptFacts['found'] = [];
  private readonly imports: Node[] = [];
  private readonly loads: ScriptFacts['loads'] = [];
  private readonly removed: { node: Node; header: string }[] = [];
  /** Header rules that only cover some sites. */
  private readonly limited: { node: Node; sites: string[] }[] = [];
  private oddNames = 0;

  constructor(private readonly source: string) {
    this.createsScript = CREATES_SCRIPT.test(source);
  }

  marks(): number {
    return this.found.length + this.imports.length + this.loads.length + this.removed.length + this.limited.length + this.oddNames;
  }

  facts(): ScriptFacts {
    const { found, imports, loads, oddNames, network } = this;
    const removals = this.removed.map(({ node, header }) => {
      const rule = this.limited.find((r) => r.node.start <= node.start && node.end <= r.node.end);
      return { node, header, sites: rule?.sites ?? null };
    });
    return { found, imports, loads, removals, oddNames, network };
  }

  visit(node: AnyNode): void {
    switch (node.type) {
      case 'CallExpression':
      case 'NewExpression':
        return this.call(node, chain(node.callee), node.arguments);
      case 'ImportExpression':
        if (isRemoteUrl(node.source)) this.loads.push({ node, how: 'import() of a remote URL' });
        return;
      case 'AssignmentExpression':
        if (this.createsScript && node.left.type === 'MemberExpression' && chain(node.left).endsWith('.src') && isRemoteUrl(node.right) && /\.m?js([?#]|$)/i.test(plainText(node.right) ?? '')) {
          this.loads.push({ node, how: 'Loads a remote script' });
        }
        return;
      case 'ObjectExpression':
        return this.object(node);
      case 'Identifier':
        // Every identifier comes through here, so most should cost one look at their first character.
        if (node.name.charCodeAt(0) !== 95) this.network ||= NETWORK.has(node.name);
        else if (/^_0x[0-9a-f]{3,}$/i.test(node.name)) this.oddNames++;
        return;
      case 'Literal':
        if (typeof node.value === 'string') this.text(node, node.value);
    }
  }

  private call(node: Node, name: string, args: Arg[]): void {
    if (name === 'importScripts' && args.some(isRemoteUrl)) this.imports.push(node);
    const call = CALLS.get(name.slice(name.lastIndexOf('.') + 1));
    if (call?.name.test(name) && (call.when?.(args) ?? true)) this.found.push({ rule: call.rule, node });
  }

  private object(node: ObjectExpression): void {
    const header = plainText(property(node, 'header'));
    if (header && isSecurityHeader(header) && plainText(property(node, 'operation')) === 'remove') this.removed.push({ node, header });
    const condition = property(node, 'condition');
    const sites = condition?.type === 'ObjectExpression' && property(node, 'action') ? limitedTo(readCondition(condition, this.source)) : null;
    if (sites) this.limited.push({ node, sites });
  }

  private text(node: Node, value: string): void {
    this.network ||= NETWORK.has(value);
    if (value.length < 20) return;
    for (const { re, name } of SECRETS) if (re.test(value)) this.found.push({ rule: 'secret', node, what: name });
  }
}

/** A dotted name for a callee, such as `chrome.proxy.settings.set`. Unknown parts become `?`. */
function chain(node: Expression | Super): string {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Super') return 'super';
  if (node.type === 'ChainExpression') return chain(node.expression);
  if (node.type !== 'MemberExpression') return '?';
  const { object, property: last, computed } = node;
  const name = !computed && last.type === 'Identifier' ? last.name : computed && last.type === 'Literal' && typeof last.value === 'string' ? last.value : '?';
  return `${chain(object)}.${name}`;
}

function property(node: AnyNode | undefined, key: string): Expression | null {
  if (node?.type !== 'ObjectExpression') return null;
  for (const p of node.properties) {
    if (p.type !== 'Property') continue;
    const name = p.key.type === 'Identifier' && !p.computed ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
    if (name === key) return p.value;
  }
  return null;
}

/** The text of a string or a template with nothing filled in, or null. */
function plainText(node: AnyNode | null): string | null {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis.map((q) => q.value.cooked ?? '').join('');
  return null;
}

/** True for a value that is only known while the code runs. */
const isWorkedOut = (node: Arg | null | undefined): boolean => Boolean(node) && plainText(node as AnyNode) === null;
const isRemoteUrl = (node: AnyNode): boolean => REMOTE_URL.test(plainText(node) ?? '');
const isBlocking = (node: Arg): boolean => node.type === 'ArrayExpression' && node.elements.some((e) => e?.type === 'Literal' && e.value === 'blocking');

/** `chrome.cookies.getAll({})` or with only a store ID reads every cookie in the browser. */
function readsEveryCookie(filter: Arg | undefined): boolean {
  return !filter || (filter.type === 'ObjectExpression' && !['url', 'domain', 'name'].some((key) => property(filter, key)));
}

function readCondition(node: ObjectExpression, source: string): Condition {
  const tabs = property(node, 'tabIds');
  const string = (key: string): string | null => {
    const value = property(node, key);
    return value && (plainText(value) ?? constant(value, source));
  };
  return {
    tabs: tabs !== null && !(tabs.type === 'ArrayExpression' && tabs.elements.length === 0),
    domains: DOMAIN_LISTS.map((key) => {
      const list = property(node, key);
      if (list?.type !== 'ArrayExpression' || list.elements.some((e) => !e || e.type === 'SpreadElement')) return null;
      return (list.elements as Expression[]).map((e) => (chain(e).endsWith('runtime.id') ? OWN_PAGES : plainText(e)));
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
