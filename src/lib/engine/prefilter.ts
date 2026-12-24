// Finds the places in a script where a rule could match, so the rest need not be parsed. Every rule in code.ts matches a
// shape listed here, so code with none of them, even written with escapes, cannot match one. When a rule is added there,
// add its shape here.

import type { Grams } from './grams';
import { SECRETS } from './rules';

/** Smaller scripts are always parsed, whatever is in them: it is quick, and it shows which files are not really scripts. */
export const ALWAYS_PARSE = 64 * 1024;

const QUOTE = '["\'`]';
const REMOTE = `${QUOTE}(?:https?:)?//`;
/** A comment can sit between any two parts of a call. One in such a place always counts as a match, unread. */
const COMMENT = '(?:/[*/]|<!--)';
/** After a name: the rest of `["name"]`, closing brackets, then the bracket that calls it. */
const CALLED = `(?:${QUOTE}\\s*(?:\\]|(?=${COMMENT})))?[\\s)]*(?:\\?\\.\\s*)?(?:\\(|${COMMENT})`;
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
  const joined = `(?:${QUOTE}\\s*\\])?[\\s)]*(?:\\?\\.|\\.|(?=\\[))\\s*(?:\\[\\s*${QUOTE})?${b}${after}`;
  return shape(`${a}(?:${joined}|[\\s)\\].?["'\`]*${COMMENT})`, [a, b], { with: rest });
}

const SHAPES: Shape[] = [
  shape(`\\b(?:eval|Function)${CALLED}(?!${PLAIN_TEXT})`, ['eval|Function']),
  member('management', 'setEnabled', CALLED),
  member('proxy', 'settings', '', new RegExp(`set${CALLED}`)),
  // Asking for one site's cookies is no finding.
  member('cookies', 'getAll', `${CALLED}(?!\\s*(?:[\\w$]|\\{\\s*(?:url|domain|name)\\s*[:,}]))`),
  member('tabs', 'executeScript', CALLED),
  shape('on(?:HeadersReceived|BeforeSendHeaders)', ['onHeadersReceived|onBeforeSendHeaders', 'blocking']),
  shape(`\\bimportScripts${CALLED}`, ['importScripts'], { with: new RegExp(REMOTE, 'i') }),
  shape(`\\bimport(?:\\s*\\([\\s(]*${REMOTE}|[\\s(]*${COMMENT})`, ['import'], { flags: 'i' }),
  // The element can be made anywhere in the script.
  shape(`src(?:${QUOTE}\\s*\\])?[\\s)]*(?:=[\\s(]*(?:${REMOTE}|${COMMENT})|${COMMENT})`, ['createElement(', 'script'], { flags: 'i', with: /createElement\(\s*["'`]script["'`]\s*\)/ }),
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
  const { text, toSource } = undoEscapes(source, grams);
  const mayHold = (t: string): boolean => grams.mayContain(t);
  if (ODD_STARTS.some(mayHold) && hasOddNames(text)) return null;

  const found: [start: number, end: number][] = [];
  for (const shape of SHAPES) {
    if (!shape.needs.every((texts) => texts.some(mayHold))) continue;
    for (const [start, end] of matches(text, shape)) found.push([toSource(start), toSource(end)]);
    // Undoing an escape can hide a match only from a shape that looks at what follows it.
    if (text !== source && shape.at.source.includes('(?!')) found.push(...matches(source, shape));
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
  const found = Array.from(source.matchAll(shape.at), (m): [number, number] => [m.index, m.index + m[0].length]);
  return found.length > 0 && shape.with && !shape.with.test(source) ? [] : found;
}

const SPACES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: ' ', f: ' ', v: ' ' };
/** An escape for a plain ASCII character. */
const CODE = /\\(?:u\{0*([0-7]?[0-9a-f])\}|u00([0-7][0-9a-f])|x([0-7][0-9a-f])|([0-3]?[0-7]{1,2}))/iy;

/**
 * Undoes the escapes that could spell a shape, so `\x65val` reads as `eval`. Escaped quotes and backslashes stay, and so
 * does anything outside ASCII: no shape has them. The text around each one undone is added to `grams`.
 */
function undoEscapes(source: string, grams: Grams): { text: string; toSource(at: number): number } {
  const pieces: string[] = [];
  // Where each undone escape ends, in the text and in the source.
  const ends: number[] = [];
  const sourceEnds: number[] = [];
  let from = 0;
  let length = 0;
  for (let at = source.indexOf('\\'); at >= 0; at = source.indexOf('\\', at)) {
    const c = source[at + 1] ?? '\\';
    let size = 2;
    let out = SPACES[c] ?? c;
    if (c === '\n' || c === '\r') {
      out = '';
      if (c === '\r' && source[at + 2] === '\n') size = 3;
    } else if (c === 'u' || c === 'x' || (c >= '0' && c <= '7')) {
      CODE.lastIndex = at;
      const code = c === 'u' && source[at + 2] !== '0' && source[at + 2] !== '{' ? null : CODE.exec(source);
      if (code) {
        size = code[0].length;
        out = String.fromCharCode(code[4] === undefined ? parseInt((code[1] ?? code[2] ?? code[3]) as string, 16) : parseInt(code[4], 8));
      } else out = '\\';
    }
    if (out === '\\' || out === '"' || out === "'" || out === '`') {
      at += size;
      continue;
    }
    pieces.push(source.slice(from, at), out);
    length += at - from + out.length;
    at += size;
    from = at;
    ends.push(length);
    sourceEnds.push(at);
  }
  if (pieces.length === 0) return { text: source, toSource: (at) => at };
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
  return { text, toSource };
}
