// Packages, scripts and pages made to hide something, break the reader or keep it busy.

import { parse } from 'acorn';
import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { inflate } from '@/lib/server/inflate';
import type { Entry, Files } from './__fixtures__/build';
import { concat, crx, rawZip, u16, u32, zip } from './__fixtures__/build';
import { analyse } from './analyse';
import { analyseCode } from './code';
import { PackageError } from './crx';
import { parseTargets } from './input';
import { parseChromeListing } from './listing';
import { ManifestError, parseLooseJson } from './manifest';
import type { Inflate } from './zip';

const check = (bytes: Uint8Array, quick?: Inflate) => analyse({ bytes, store: null, id: null, libraries: [], badList: null, listing: { status: 'none' }, inflate: quick });

/** The same numbers on every run. */
function randomFrom(seed: number): (below: number) => number {
  return (below) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % below;
  };
}

describe('a package in disguise', async () => {
  const manifest = JSON.stringify({ manifest_version: 3, name: 'T', version: '1', permissions: ['cookies'], declarative_net_request: { rule_resources: [{ id: 'r', path: '/rules.json' }] } });
  const rules = '[{"id":1,"action":{"type":"modifyHeaders","responseHeaders":[{"header":"x-frame-options","operation":"remove"}]},"condition":{}}]';
  const script = `${'quiet();\n'.repeat(500)}eval(name)`;
  const plain: Files = { 'manifest.json': manifest, 'rules.json': rules, 'js/a.js': script };
  const rest: Entry[] = [{ name: 'manifest.json', body: manifest }, { name: 'rules.json', body: rules }];
  const withScript = (entry: Partial<Entry>, ...more: Entry[]) => rawZip([...rest, { name: 'js/a.js', body: script, ...entry }, ...more]);
  /** The field that gives an entry a second name. It counts only with the checksum of the first. */
  const secondName = (name: string, checksum: number) => new Uint8Array([...u16(0x7075), ...u16(5 + name.length), 1, ...u32(checksum), ...strToU8(name)]);
  const utf16 = (text: string) => new Uint8Array(new Uint16Array(Array.from(`\ufeff${text}`, (c) => c.charCodeAt(0))).buffer);
  const long = 'x'.repeat(9_000_000);

  const same: Record<string, Uint8Array> = {
    'no disguise': zip(plain),
    'a stored script': withScript({ packed: 'stored' }),
    'a size that is too small': withScript({ size: 9 }),
    'a size of nothing': withScript({ size: 0 }),
    'a size that is too large': withScript({ size: 100_000 }),
    'empty blocks before the code': withScript({ packed: concat(...Array.from({ length: 20_000 }, () => new Uint8Array([0, 0, 0, 255, 255])), deflateSync(strToU8(script))) }),
    'junk after the code': withScript({ size: 1, packed: concat(deflateSync(strToU8(script)), new Uint8Array(32 * 1024 * 1024)) }),
    'a name with more after a zero': withScript({ name: 'js/a.js\0.map' }),
    'a second name that counts': withScript({ name: 'a.map', extra: secondName('js/a.js', 0x4e710244) }),
    'a second name that does not': withScript({ extra: secondName('js/a.map', 1) }),
    'a harmless copy first': rawZip([{ name: 'js/a.js', body: '1' }, ...rest, { name: 'js/a.js', body: script }]),
    'a harmless copy under a Windows path': withScript({}, { name: 'js\\a.js', body: '1' }),
    'a harmless copy in capitals': withScript({}, { name: 'JS/A.js', body: '1' }),
    'a harmless copy one name up': withScript({}, { name: '__proto__', body: '1' }, { name: 'js/constructor', body: '1' }),
    'a script in UTF-16': withScript({ body: utf16(script) }),
    'a script after a byte order mark': withScript({ body: `\ufeff${script}` }),
    'a script padded with a long string': withScript({ body: `"${long}";${script}` }),
    'rules in capitals, padded': zip({ 'manifest.json': manifest, 'Rules.JSON': `// "\n[{"pad":"${long}"},${rules.slice(1, -1)},/* ] */]`, 'js/a.js': script }),
    'rules in UTF-16': zip({ ...plain, 'rules.json': utf16(rules) }),
    'a manifest with comments': zip({ ...plain, 'manifest.json': `\ufeff// {}\n${manifest.slice(0, -1)}, /* "permissions": [] */ }` }),
  };
  const refused: Record<string, Uint8Array> = {
    'two lists of files': concat(zip({ ...plain, 'js/a.js': '1' }), zip(plain)),
    'a second manifest in capitals': zip({ ...plain, 'Manifest.JSON': '{}' }),
    'a second manifest with a dot at its end': zip({ ...plain, 'manifest.json.': '{}' }),
    'a stored script cut short': withScript({ packed: 'stored', size: 1 }).subarray(0, -40),
  };

  const seen = async (bytes: Uint8Array, quick?: Inflate) => {
    const { axes, hardFails } = await check(bytes, quick);
    return { hardFails: hardFails.map((f) => f.rule), code: axes.code.findings.map((f) => f.rule), reach: axes.reach.findings.map((f) => f.rule), gaps: axes.code.gaps };
  };

  it.each(Object.keys(same))('still shows what it does: %s', async (name) => {
    for (const quick of [undefined, inflate]) {
      expect(await seen(same[name]!, quick)).toEqual({ hardFails: ['strips-headers'], code: ['built-code'], reach: ['perm:cookies'], gaps: [] });
    }
  });

  it.each(Object.keys(refused))('is refused when browsers would not agree on what is in it: %s', async (name) => {
    for (const quick of [undefined, inflate]) await expect(check(refused[name]!, quick)).rejects.toThrow(PackageError);
  });

  it('names a rule file that is missing or broken', async () => {
    const without = { 'manifest.json': manifest, 'js/a.js': script };
    for (const files of [without, { ...without, 'rules.json': rules.slice(0, -1) }]) {
      expect((await check(zip(files))).axes.code).toMatchObject({ status: 'partial', gaps: ['1 rule file could not be read: /rules.json'] });
    }
  });
});

describe('a script from the internet', () => {
  const remote = 'import("https://a.b/c.js")';
  const inside = (path: string, files: Record<string, string>, webScripts: string[] | null) => {
    const { hardFails, code } = analyseCode(new Map(Object.entries({ [path]: remote, ...files }).map(([name, body]) => [name, strToU8(body)])), [], undefined, webScripts);
    return [...hardFails.map((f) => f.rule), ...code.findings().map((f) => f.rule)];
  };

  it.each(['js/a.js', 'js\\a.js', 'JS/A.js'])('is a hard fail in a file the manifest puts in pages, however the path is written: %s', (path) => {
    expect(inside(path, {}, ['js/a.js'])).toEqual(['remote-code']);
    expect(analyseCode(new Map([[path, strToU8('importScripts("https://a.b/c.js")')], ['manifest.json', strToU8('{"background":{"service_worker":"js/a.js"}}')]]), []).hardFails).toMatchObject([{ rule: 'remote-code' }]);
  });

  it('is not one in files nothing puts there, however many they are', () => {
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`own${i}x.js`, remote]));
    expect(inside('a.js', many, ['js/b.js'])).toEqual(['remote-own']);
    expect(inside('a.js', { ...many, 'b.js': 'load("a.js")' }, ['js/b.js'])).toEqual(['remote-code', 'remote-own']);
  });
});

describe('a damaged package', () => {
  const files = { 'manifest.json': '{"manifest_version":3,"name":"T","version":"1"}', 'a.js': 'eval(name)' };

  it('is never called signed, whichever byte was changed', async () => {
    const { bytes, id } = await crx(files);
    for (let i = 0; i < bytes.length; i++) {
      const broken = bytes.slice();
      broken[i]! ^= 0x55;
      const found = await analyse({ bytes: broken, store: 'chrome', id, libraries: [], badList: null, listing: { status: 'none' } }).catch((e: unknown) => e);
      if (found instanceof PackageError) continue;
      expect({ i, found }).toMatchObject({ i, found: { signature: { status: 'failed' }, hardFails: [{ rule: 'signature' }] } });
    }
  });

  it('is read or refused by name, wherever it was cut or changed', async () => {
    const bytes = zip(files);
    for (let end = 0; end < bytes.length; end++) await expect(check(bytes.subarray(0, end))).rejects.toThrow(PackageError);
    const random = randomFrom(3);
    let read = 0;
    for (let i = 0; i < 1500; i++) {
      const broken = bytes.slice();
      for (let n = random(4); n >= 0; n--) broken[random(broken.length)] = random(3) ? random(256) : 255;
      const found = await check(broken).catch((e: unknown) => e);
      if (found instanceof PackageError || found instanceof ManifestError) continue;
      expect(found).toMatchObject({ axes: { code: { name: 'code' } } });
      read++;
    }
    expect(read).toBeGreaterThan(100);
  });
});

describe('a script nested very deep', () => {
  const open = [
    '[', '(', '{', '!', '-', '${', 'x=>', 'x=', 'x?', 'x:', 'x**', 'x[', 'x(', 'new ', 'if(x)', 'for(;;)', 'function f(){', 'class A{b(){', 'class A extends ', 'async()=>{', '({x:', '`${', 'let [', 'typeof ', 'await ',
    'var {x:', 'import(', '/(', '/(?:', '/(?=', '/[',
  ];

  const long: Record<string, string> = {
    'a sum of 4100 parts': `x=${"'a'+".repeat(4100)}'';eval(x)`,
    '2100 choices in a row': `x=${'a?1:'.repeat(2100)}0;eval(x)`,
    '1400 times else if': `${'if(a){}else '.repeat(1400)}eval(x)`,
    '400 calls in calls': `${'f('.repeat(400)}eval(x)${')'.repeat(400)}`,
    '150 callbacks in callbacks': `${'f(function(){'.repeat(150)}eval(x)${'})'.repeat(150)}`,
  };

  it.each(Object.keys(long))('is still read when a build tool could have written it: %s', (name) => {
    const { unreadable, code } = analyseCode(new Map([['a.js', strToU8(long[name]!)]]), []);
    expect({ unreadable, found: code.findings().map((f) => f.rule) }).toEqual({ unreadable: [], found: ['built-code'] });
  });

  it.each(['a+b*c-d', 'a||b&&c||d', '(a??b)||c', 'a??b??c', 'a**b**c', 'a in b==c<d', '!a+-b', 'a??b||c', 'a||b??c', 'a&&b??c', '-a**b'])('reads operators as the parser does: %s', (sum) => {
    let right: unknown = null;
    try {
      right = parse(sum, { ecmaVersion: 'latest' });
    } catch {
      // Not valid, and neither may it be here.
    }
    expect(analyseCode(new Map([['a.js', strToU8(`${sum};eval(x)`)]]), []).unreadable).toEqual(right ? [] : ['a.js']);
  });

  // Running out of stack in the parser ended the whole process.
  it.each(open)('counts as not read and leaves the next one alone: %s', (piece) => {
    const [, regex, inner] = /^(\/)?(.+)$/.exec(piece)!;
    for (const depth of [1000, 5000, 100_000]) {
      const deep = regex ? `/${inner!.repeat(depth)}a${(inner === '[' ? ']' : ')').repeat(depth)}/v` : piece.repeat(depth);
      const { unreadable, code } = analyseCode(new Map([['deep.js', strToU8(`${deep}\neval(x)`)], ['next.js', strToU8('eval(x)')]]), []);
      if (depth === 100_000) expect(unreadable).toEqual(['deep.js']);
      expect(code.findings()[0]?.where).toContain('next.js:1');
    }
  });

  it('counts labels too, each with its own name', () => {
    const read = Array.from({ length: 37 }, (_, i) => {
      const labels = Array.from({ length: 1000 + 250 * i }, (_, n) => `a${n}:`).join('');
      return analyseCode(new Map([['a.js', strToU8(`${labels};eval(x)`)]]), []).unreadable.length === 0;
    });
    expect([read[0], read.at(-1)]).toEqual([true, false]);
    // About how deep it reads, not how fast. A slow computer needs longer than the usual five seconds.
  }, 30_000);
});

describe('text made to keep the reader busy', async () => {
  const lines = (count: number, line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n');
  const script = (body: string, more: Record<string, string> = {}, rules: string[] = []) => () => {
    analyseCode(new Map(Object.entries({ 'a.js': `${body};eval(x)`, ...more }).map(([path, text]) => [path, strToU8(text)])), rules, undefined, []);
  };
  const manifest = (parts: object, body = '') => () => check(zip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'T', version: '1', ...parts }).replace('"BODY"', body) }));
  const page = (body: string) => () => void parseChromeListing(`<link rel="canonical" href="xx">${body}`, 'xx');
  const strips = (condition: string) => `r({action:{responseHeaders:[{header:"x-frame-options",operation:"remove"}]},condition:${condition}});`;
  const rule = (i: number) => JSON.stringify({ id: i, action: { type: 'modifyHeaders', responseHeaders: [{ header: 'x-frame-options', operation: 'remove' }] }, condition: { requestDomains: [`site${i % 6}.com`] } });
  const many = Array.from({ length: 40_000 }, (_, i) => `p${i}`);

  const slow: Record<string, () => unknown> = {
    'a finding on every line': script(lines(40_000, () => 'eval(x);import("https://a.b/c.js");"AKIAABCDEFGHIJKLMNOP";')),
    'names in one scope': script(lines(100_000, (i) => `let a${i};`)),
    'header rules in code': script(lines(20_000, () => strips('{tabIds:[1]}'))),
    'header rules that name a constant': script(lines(5000, (i) => `var constant${i}="${'x'.repeat(20)}";${strips(`{urlFilter:constant${i}}`)}`)),
    'header rules in a file': script('', { 'rules.json': `[${lines(150_000, (i) => `${rule(i)}${i < 149_999 ? ',' : ''}`)}]` }, ['rules.json']),
    'remote scripts in many files': script('', Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`f${i}.js`, `import("https://a.b/c.js");/*${'x'.repeat(5000)}*/`]))),
    'a long chain of names': script(`a${'.b'.repeat(200_000)}(x)`),
    'permissions': manifest({ permissions: many, optional_permissions: many.map((p) => `o${p}`) }),
    'lists in lists': manifest({ permissions: ['tabs'], x: 'BODY' }, `${'{"permissions":["a",'.repeat(3000)}1${']}'.repeat(3000)}`),
    'a manifest nested deep': manifest({ x: 'BODY' }, `${'['.repeat(20_000)}${']'.repeat(20_000)}`),
    'a page of open links': page('<a href="https://a"'.repeat(20_000)),
    'a page of open scripts': page('<script>'.repeat(50_000)),
    'a page of open drawings': page('<a href="https://a"><svg>'.repeat(5000)),
    'a page of brackets': page('<'.repeat(300_000)),
    'second names for a long name': () => check(rawZip([{ name: 'x'.repeat(65_000), body: '', extra: concat(...Array.from({ length: 7000 }, () => new Uint8Array([...u16(0x7075), ...u16(5), 1, 0, 0, 0, 0]))) }, { name: 'manifest.json', body: '{"manifest_version":3,"name":"T","version":"1"}' }])),
    'pasted text': () => parseTargets('edge://a'.repeat(20_000)),
  };

  it.each(Object.keys(slow))('takes no longer than it should: %s', async (name) => {
    const started = performance.now();
    await slow[name]!();
    // Most took from 3 to 30 seconds once, and now take less than half of one.
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('small print', () => {
  it('reads JSON with comments and trailing commas as if they were not there', () => {
    const random = randomFrom(5);
    const texts = ['a', ',]', ', }', '//', '/* */', '\\', '"', '\n', '', 'https://a.b/*', '\u2028'];
    const pick = <T>(from: T[]): T => from[random(from.length)] as T;
    const make = (depth: number): unknown => {
      const kind = random(depth > 3 ? 3 : 5);
      if (kind < 2) return pick(texts);
      if (kind === 2) return pick([0, -1.5, true, null]);
      const items = Array.from({ length: random(4) }, () => make(depth + 1));
      return kind === 3 ? items : Object.fromEntries(items.map((item, i) => [`${pick(texts)}${i}`, item]));
    };
    const noise = (): string => pick(['', '', ' ', '\n', '// ,]" \n', '/* ,} " */', '/**/']);
    const write = (value: unknown): string => {
      if (typeof value !== 'object' || value === null) return `${noise()}${JSON.stringify(value)}${noise()}`;
      const parts = Array.isArray(value) ? value.map(write) : Object.entries(value).map(([key, item]) => `${noise()}${JSON.stringify(key)}${noise()}:${write(item)}`);
      const [open, close] = Array.isArray(value) ? '[]' : '{}';
      return `${noise()}${open}${parts.join(',')}${parts.length > 0 && random(2) ? `,${noise()}` : ''}${noise()}${close}${noise()}`;
    };
    for (let i = 0; i < 3000; i++) {
      const value = make(0);
      expect(parseLooseJson(write(value))).toEqual(value);
    }
  });

  it('takes a name every object has for a name like any other', async () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    for (const name of names) {
      const r = await check(
        zip({
          'manifest.json': JSON.stringify({ manifest_version: 3, name: `__MSG_${name}__`, version: '1', permissions: [name], icons: { 48: `i.${name}` } }),
          '_locales/en/messages.json': '{}',
          [`i.${name}`]: 'x',
          [`${name}.js`]: `${name}(x); a.${name}(x); eval(${name})`,
        }),
      );
      expect(r).toMatchObject({ package: { name: `__MSG_${name}__`, icon: null, scripts: 1 }, axes: { reach: { points: 0, gaps: [`Unknown permission: ${name}`] }, code: { gaps: [], findings: [{ where: [`${name}.js:1`] }] } } });
      expect(parseChromeListing(`<link rel="canonical" href="xx"><meta property="og:title" content="&${name};"`, 'xx')?.name).toBe(`&${name};`);
    }
  });
});
