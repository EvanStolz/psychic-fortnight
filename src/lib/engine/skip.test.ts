import type { FunctionDeclaration, Program } from 'acorn';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { blockEnd, QuietBlocks } from './skip';

/** Where the parser says the function that `source` starts with ends its body, or null when it is not a script. */
function parsedEnd(source: string): number | null {
  for (const sourceType of ['script', 'module'] as const) {
    let program: Program;
    try {
      program = parse(source, { ecmaVersion: 'latest', sourceType });
    } catch {
      continue;
    }
    return (program.body[0] as FunctionDeclaration).body.end;
  }
  return null;
}

const skip = (source: string, limit = source.length): number => blockEnd(source, source.indexOf('{'), limit);
const wrap = (body: string): string => `async function* f(a, b, g) {${body}}\n"}"; /}/g;`;

describe('finding the end of a function', () => {
  it.each([
    '"}"', "'\\'}'", '`}`', '`${"}"}}`', '`${`${{ a }.a}}`}}`', '// }\n', '/* } */', 'a = /}/', 'a = /[/}]/g', 'a = /\\/}/', 'return /}/', 'return a / b / g', 'a.return / b; "}/"',
    'if (a) /}/.test(b)', 'a[0] / b; "/}"', 'a = b ? /}/ : 1. / 2', 'a = 1..toFixed() / 2; "}/"', 'a = 1.\nreturn /}/', 'typeof /}/', 'a = { if: 1 }', 'for (const c of [/}/]) b', 'case_ / 2; "}/"',
    'class C { #in = 1; m() { return this.#in / 2; } }', 'a = [...b, /}/]', 'a = (b) => /}/', 'a?.b / g; "}/"', 'a = é / 2; "}/"', '({ a }) / 2', 'a\u2028/}/', '// \u2028"}"',
  ])('agrees with the parser on %s', (body) => {
    const source = wrap(body);
    const end = parsedEnd(source.replace('é', 'a')) ?? NaN;
    // Not being sure is fine. A wrong end is not.
    expect([-1, end]).toContain(skip(source));
  });

  it.each(['"}"', '`${`${{ a }.a}}`}}`', 'a = /[/}]/g', 'return /}/', 'a.return / b; "}/"', 'if (a) /}/.test(b)', 'a = 1..toFixed() / 2; "}/"'])('is sure about %s', (body) => {
    expect(skip(wrap(body))).toBe(parsedEnd(wrap(body)));
  });

  it.each(['{} /}/g', 'while (a) /}/g', 'a++ /b/ g', 'yield /}/', 'await /}/', 'x = 1\n<!-- }\n', 'x\n--> }\n', '\\u0061 = 1', 'return\u00a0/}/', '"a\n"', '/a\n/', '(]'])('gives up on %s', (body) => {
    expect(skip(wrap(body))).toBe(-1);
  });

  it('never looks past the limit', () => {
    const source = '{ a; { b } } c';
    expect(skip(source, 12)).toBe(12);
    for (let limit = 0; limit < 12; limit++) expect(skip(source, limit)).toBe(-1);
  });

  it('never disagrees with the parser on code made of random pieces', () => {
    const pieces = [
      'a', 'b', '1', '1.', '.5', 'if', 'while', 'for', 'else', 'do', 'return', 'typeof', 'in', 'of', 'yield', 'await', 'new', 'this', 'get', '(', ')', '(a)', '[', ']', '{', '}', '{}', '/', '/', '/}/', '/[/]/', '/=', '//', '/*', '*/', '\n', ' ', ' ',
      '"', "'", '`', '${', '\\', '.', '...', '?.', '#a', '=', '=>', '==', '+', '++', '--', '-->', '<!--', '<', '>', '!', '?', ':', ';', ';', ',', '*', 'class', 'function', 'g', '\u00a0', '\u2028',
    ];
    // The same numbers on every run.
    let seed = 7;
    const random = (n: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    let compared = 0;
    for (let i = 0; i < 60_000; i++) {
      const source = wrap(Array.from({ length: 1 + random(7) }, () => pieces[random(pieces.length)]).join(random(2) ? ' ' : ''));
      const found = skip(source);
      const end = found < 0 ? null : parsedEnd(source);
      if (end === null) continue;
      compared++;
      if (found !== end) expect({ source, found }).toEqual({ source, found: end });
    }
    expect(compared).toBeGreaterThan(1000);
  });
});

describe('functions that can be skipped', () => {
  it('are the ones with no place in them', () => {
    const inner = `{ ${'a;'.repeat(50)} }`;
    const source = `{ ${inner} { eval(x); } ${inner} }`;
    const at = source.indexOf('eval(');
    const blocks = new QuietBlocks(source, [at, at + 5]);
    const second = source.lastIndexOf('{');
    expect([0, 2, source.indexOf('{ eval'), second].map((start) => blocks.endOf(start))).toEqual([-1, 2 + inner.length, -1, second + inner.length]);
  });

  it('are found quickly however deep they are', () => {
    const deep = 200_000;
    const source = `${'{'.repeat(deep)} eval(x) ${'}'.repeat(deep)}`;
    const blocks = new QuietBlocks(source, [deep + 1, deep + 6]);
    const started = performance.now();
    for (let i = 0; i < deep; i++) if (blocks.endOf(i) !== -1) throw new Error(`skipped ${i}`);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
