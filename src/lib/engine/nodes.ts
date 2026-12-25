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
  private readonly removals: ScriptFacts['removals'] = [];
  /** Those not yet inside a header rule that only covers some sites. */
  private readonly unlimited: ScriptFacts['removals'] = [];
  private limits = 0;
  private oddNames = 0;
  private readonly constants: Constants;

  constructor(source: string) {
    this.createsScript = CREATES_SCRIPT.test(source);
    this.constants = new Constants(source);
  }

  marks(): number {
    return this.found.length + this.imports.length + this.loads.length + this.removals.length + this.limits + this.oddNames;
  }

  facts(): ScriptFacts {
    const { found, imports, loads, removals, oddNames, network } = this;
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
    if (header && isSecurityHeader(header) && plainText(property(node, 'operation')) === 'remove') {
      const removal = { node, header, sites: null };
      this.removals.push(removal);
      this.unlimited.push(removal);
    }
    const condition = property(node, 'condition');
    const sites = condition?.type === 'ObjectExpression' && property(node, 'action') ? limitedTo(readCondition(condition, this.constants)) : null;
    if (!sites) return;
    this.limits++;
    // Objects come innermost first, so the ones inside this rule are the last.
    while ((this.unlimited.at(-1)?.node.start ?? -1) >= node.start) (this.unlimited.pop() as ScriptFacts['removals'][number]).sites = sites;
  }

  private text(node: Node, value: string): void {
    this.network ||= NETWORK.has(value);
    if (value.length < 20) return;
    for (const { re, name } of SECRETS) if (re.test(value)) this.found.push({ rule: 'secret', node, what: name });
  }
}

/** A dotted name for a callee, such as `chrome.proxy.settings.set`. Unknown parts become `?`. */
function chain(node: Expression | Super): string {
  const names: string[] = [];
  let at = node;
  while (at.type === 'MemberExpression' || at.type === 'ChainExpression') {
    if (at.type === 'ChainExpression') {
      at = at.expression;
      continue;
    }
    const { object, property: last, computed } = at;
    names.push(!computed && last.type === 'Identifier' ? last.name : computed && last.type === 'Literal' && typeof last.value === 'string' ? last.value : '?');
    at = object;
  }
  names.push(at.type === 'Identifier' ? at.name : at.type === 'Super' ? 'super' : '?');
  return names.reverse().join('.');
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

function readCondition(node: ObjectExpression, constants: Constants): Condition {
  const tabs = property(node, 'tabIds');
  const string = (key: string): string | null => {
    const value = property(node, key);
    return value && (plainText(value) ?? constants.textOf(value));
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

/** The constants of one file. Short names are skipped, since minified code reuses them. */
class Constants {
  /** The text each name is set to, or null when it is not plain or is set twice. */
  private byName: Map<string, string | null> | null = null;

  constructor(private readonly source: string) {}

  textOf(node: Expression): string | null {
    if (node.type !== 'Identifier') return null;
    if (!this.byName) {
      this.byName = new Map();
      for (const [, name = '', , value = null] of this.source.matchAll(/\b(\w{6,})(?=\s*=(?![=>])\s*(?:(["'])([^"'\\\n]*)\2)?)/g)) {
        this.byName.set(name, this.byName.has(name) ? null : value);
      }
    }
    return this.byName.get(node.name) ?? null;
  }
}
