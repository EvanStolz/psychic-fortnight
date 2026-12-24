// Finds the places in a script where a rule could match, so the rest need not be parsed. Every rule in nodes.ts matches a
// shape listed here, so code with none of them, even written with escapes, cannot match one. When a rule is added there,
// add its shape here.

import type { Grams } from './grams';
import { SECRETS } from './rules';

/** Smaller scripts are always parsed in full: it is quick, and it shows which files are not really scripts. */
export const ALWAYS_PARSE = 64 * 1024;

const QUOTE = '["\'`]';
const REMOTE = `${QUOTE}(?:https?:)?//`;
/** A comment can sit between any two parts of a call. One in such a place always counts as a match, unread. */
const COMMENT = '(?:/[*/]|<!--|-->)';
/** What can follow a name before the next part: the rest of `[("name")]`, and closing brackets. */
const CLOSE = '["\'`\\s)\\]]*';
/** After a name: the bracket that calls it, when the arguments are not `except`. */
const called = (except = ''): string => `${CLOSE}(?:\\?\\.\\s*)?(?:\\(${except && `(?!${except})`}|${COMMENT})`;
const CALLED = called();
/** Arguments that are all plain text, as in `Function("return this")`. No rule matches those. */
const PLAIN_TEXT = String.raw`[\s,]*(?:(?:"[^"\\\n]*"|'[^'\\\n]*')[\s,]*)*\)`;

// Every pattern here has to stay quick on text written to slow it down: no repeat may hold another that can match the
// same characters.

/** One shape. A rule could match only where `at` is found, and only in a script that matches `with` too. */
interface Shape {
  at: RegExp;
  with?: RegExp;
  /** The script must hold one text of each list, or `at` cannot match. Upper and lower case differ here. */
  needs: string[][];
}

const shape = (source: string, needs: string[], more: { flags?: string; with?: RegExp } = {}): Shape => ({ at: new RegExp(source, `${more.flags ?? ''}g`), with: more.with, needs: needs.map((n) => n.split('|')) });

/** `a.b` or `a["b"]`, called when it is the last part. With a comment between them, `a` alone is enough. */
function member(a: string, b: string, after = '', rest?: RegExp): Shape {
  const joined = `${CLOSE}(?:\\?\\.|\\.|(?=\\[))\\s*(?:\\[[\\s(]*${QUOTE})?${b}${after}`;
  return shape(`${a}(?:${joined}|[\\s()[\\].?"'\`]*${COMMENT})`, [a, b], { with: rest });
}

/** Setting `.src` to a remote script is a finding only in a file that has this. */
export const CREATES_SCRIPT = /createElement\(\s*["'`]script["'`]\s*\)/;

const SHAPES: Shape[] = [
  shape(`\\b(?:eval|Function)${called(PLAIN_TEXT)}`, ['eval|Function']),
  member('management', 'setEnabled', CALLED),
  member('proxy', 'settings', '', new RegExp(`set${CALLED}`)),
  // Asking for one site's cookies is no finding.
  member('cookies', 'getAll', called('\\s*(?:[\\w$]|\\{\\s*(?:url|domain|name)\\s*[:,}])')),
  member('tabs', 'executeScript', CALLED),
  shape('on(?:HeadersReceived|BeforeSendHeaders)', ['onHeadersReceived|onBeforeSendHeaders', 'blocking']),
  shape(`\\bimportScripts${CALLED}`, ['importScripts'], { with: new RegExp(REMOTE, 'i') }),
  shape(`\\bimport(?:\\s*\\([\\s(]*${REMOTE}|[\\s(]*${COMMENT})`, ['import'], { flags: 'i' }),
  // The element can be made anywhere in the script, and every kind of assignment counts.
  shape(`src${CLOSE}(?:[-+*/%&|^<>?]{0,3}=[\\s(]*(?:${REMOTE}|${COMMENT})|${COMMENT})`, ['createElement(', 'script'], { flags: 'i', with: CREATES_SCRIPT }),
  shape(`${QUOTE}(?:content-security-policy|x-frame-options)${QUOTE}`, ['remove'], { flags: 'i', with: new RegExp(`${QUOTE}remove${QUOTE}`) }),
  ...SECRETS.map((s) => shape(s.re.source, s.starts)),
];

/** Fewer than the rule needs, so a miscount here cannot hide a file. */
const ODD_NAMES = 10;
const ODD_STARTS = [...'0123456789abcdefABCDEF'].flatMap((digit) => [`_0x${digit}`, `_0X${digit}`]);

function hasOddNames(source: string): boolean {
  const name = /_0x[0-9a-f]{3}/gi;
  let count = 0;
  while (count < ODD_NAMES && name.test(source)) count++;
  return count === ODD_NAMES;
}

/** Where in a script a rule could match: the start and end of each place, in order and apart from each other. */
export type Places = number[];

/** Null when the script has odd names, which are counted all over it. `grams` holds `source`, and may gain from this. */
export function findPlaces(source: string, grams: Grams): Places | null {
  const { text, toSource, joins } = undoEscapes(source, grams);
  const mayHold = (t: string): boolean => grams.mayContain(t);
  if (ODD_STARTS.some(mayHold) && hasOddNames(text)) return null;

  const found: [start: number, end: number][] = joins;
  for (const shape of SHAPES) {
    if (!shape.needs.every((texts) => texts.some(mayHold))) continue;
    const inText = matches(text, shape).map(([start, end]): [number, number] => [toSource(start), toSource(end)]);
    // Undoing an escape can hide a match only from a shape that looks at what follows it.
    const inSource = text !== source && shape.at.source.includes('(?!') ? matches(source, shape) : [];
    if (inText.length + inSource.length === 0) continue;
    if (shape.with && !shape.with.test(text) && !shape.with.test(source)) continue;
    for (const place of inText) found.push(place);
    for (const place of inSource) found.push(place);
  }
  found.sort((a, b) => a[0] - b[0]);
  const places: Places = [];
  for (const [start, end] of found) {
    const last = places.length - 1;
    if (last > 0 && start <= (places[last] as number)) places[last] = Math.max(places[last] as number, end);
    else places.push(start, end);
  }
  return places;
}

function matches(source: string, shape: Shape): [start: number, end: number][] {
  return Array.from(source.matchAll(shape.at), (m) => [m.index, m.index + m[0].length]);
}

const SPACES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: ' ', f: ' ', v: ' ' };
/** An escape that gives a character by its number. */
const CODE = /\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|([0-3]?[0-7]{1,2}))/iy;
const isLineEnd = (c: string): boolean => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';

/**
 * Undoes the escapes, so `\x65val` reads as `eval`. Quotes and backslashes keep a backslash, so none can end a string
 * early. The text around each one undone is added to `grams`.
 *
 * `joins` are the places where a line ending in a backslash was joined to the next in the middle of a word. In a string
 * that makes one word, but after a comment it hides where a name starts, so those count as places to parse.
 */
function undoEscapes(source: string, grams: Grams): { text: string; toSource(at: number): number; joins: [start: number, end: number][] } {
  const pieces: string[] = [];
  const joins: [number, number][] = [];
  // Where each undone escape ends, in the text and in the source.
  const ends: number[] = [];
  const sourceEnds: number[] = [];
  let from = 0;
  let length = 0;
  for (let at = source.indexOf('\\'); at >= 0; at = source.indexOf('\\', at)) {
    const c = source[at + 1] ?? '\\';
    let size = 2;
    let out = SPACES[c] ?? c;
    if (isLineEnd(c)) {
      out = '';
      if (c === '\r' && source[at + 2] === '\n') size = 3;
      if (/[\w}]/.test(source[at - 1] ?? '') && /[\w\\]/.test(source[at + size] ?? '')) joins.push([at, at + size]);
    } else if (c === 'u' || c === 'x' || (c >= '0' && c <= '7')) {
      CODE.lastIndex = at;
      const code = CODE.exec(source);
      const value = code ? (code[4] === undefined ? parseInt((code[1] ?? code[2] ?? code[3]) as string, 16) : parseInt(code[4], 8)) : Infinity;
      if (code && value <= 0x10ffff) {
        size = code[0].length;
        out = String.fromCodePoint(value);
      } else out = '\\';
    }
    if (out === '\\' || out === '"' || out === "'" || out === '`') {
      if (size === 2) {
        at += size;
        continue;
      }
      out = `\\${out}`;
    }
    pieces.push(source.slice(from, at), out);
    length += at - from + out.length;
    at += size;
    from = at;
    ends.push(length);
    sourceEnds.push(at);
  }
  if (pieces.length === 0) return { text: source, toSource: (at) => at, joins };
  pieces.push(source.slice(from));

  const toSource = (at: number): number => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ends[middle] as number) <= at) low = middle + 1;
      else high = middle;
    }
    return low === 0 ? at : (sourceEnds[low - 1] as number) + at - (ends[low - 1] as number);
  };
  const text = pieces.join('');
  for (const end of ends) grams.add(text, Math.max(0, end - 4), end + 3);
  return { text, toSource, joins };
}
