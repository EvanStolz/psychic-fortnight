import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { analyseCode } from './code';

/** A function long enough to be remembered, with braces a careless reader would trip over. */
const long = (inside = '') => `function lib(a) {
  const text = "} not the end {", re = /[}{]/g, tpl = \`\${a ? "}" : \`{\`}\`; // }
  ${Array.from({ length: 30 }, (_, i) => `if (a === ${i}) { return text + re + tpl + ${i}; }`).join('\n  ')}
  ${inside}
}`;

const run = (files: Record<string, string>) => analyseCode(new Map(Object.entries(files).map(([path, body]) => [path, strToU8(body)])), []);
const lines = (files: Record<string, string>) => run(files).code.findings().flatMap((f) => f.where);

describe('functions that repeat', () => {
  it('still reads what comes after a repeated function, at the right line', () => {
    const file = `${long()}\nfunction next() {\n  eval(x);\n}`;
    const at = file.split('\n').findIndex((l) => l.includes('eval(x)')) + 1;
    expect(lines({ 'a.js': file, 'b.js': `\n${file}` })).toEqual([`a.js:${at}`, `b.js:${at + 1}`]);
  });

  it('reports a finding in every copy of a function', () => {
    const file = long('eval(a);');
    expect(lines({ 'a.js': file, 'b.js': file, 'c.js': file })).toHaveLength(3);
  });

  it('reads a function that only starts like an earlier one', () => {
    expect(lines({ 'a.js': long(), 'b.js': long('new Function(a);') })).toHaveLength(1);
  });

  it('keeps every kind of function working', () => {
    const body = long().slice(long().indexOf('{'));
    const file = `const x = (a) => ${body}; const o = { m(a) ${body}, get g() ${body}, async *n(a) ${body} }; class C { constructor(a) ${body} static s(a) ${body} } export default function (a) ${body}; eval(x);`;
    const out = run({ 'a.js': file, 'b.js': file });
    expect(out.unreadable).toEqual([]);
    expect(out.code.findings()[0]?.where).toHaveLength(2);
  });

  it('remembers that a repeated function talks to the network', () => {
    const names = Array.from({ length: 20 }, (_, i) => `var _0x${(0xa000 + i).toString(16)};`).join('');
    const out = run({ 'a.js': long('fetch(a);'), 'b.js': `${long('fetch(a);')}\n${names}` });
    expect(out.hardFails.map((f) => f.rule)).toEqual(['obfuscated-network']);
    expect(run({ 'a.js': long('fetch(a);'), 'b.js': names }).hardFails).toEqual([]);

    // The first copy has its inner function skipped, so it cannot say what that one does.
    const half = long('const shown = "eval(x)"; function send() { fetch(a); }');
    expect(run({ 'a.js': half, 'b.js': `${half}\n${names}` }).hardFails.map((f) => f.rule)).toEqual(['obfuscated-network']);
  });

  it('remembers a function only for files where the same rules apply', () => {
    // Setting `.src` matters only in a file that makes script elements.
    const sets = long('a.src = "https://a.example/x.js";');
    expect(run({ 'a.js': sets, 'b.js': `${sets}\ndocument.createElement("script");` }).hardFails.map((f) => f.rule)).toEqual(['remote-code']);
  });
});

describe('scripts with a mistake in a function no rule could match in', () => {
  it('count as not read when small', () => {
    expect(run({ 'a.js': 'function f(){ let let = = 3; }' }).unreadable).toEqual(['a.js']);
    expect(run({ 'a.js': 'function f(){ let let = = 3; }\neval(x);' }).unreadable).toEqual(['a.js']);
  });
});
