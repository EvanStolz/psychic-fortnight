// Decides whether a large script needs parsing at all. Every rule in code.ts matches a shape listed here, so a script
// with none of them, even written with escapes, cannot match one. When a rule is added there, add its shape here.

import { SECRETS } from './rules';

/** Smaller scripts are always parsed: it is quick, and it shows which files are not really scripts. */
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
const shape = (source: string, flags = ''): RegExp => new RegExp(source, flags);

/** `a.b` or `a["b"]`, called when it is the last part. */
function member(a: string, b: string, after = ''): RegExp[][] {
  return [
    [shape(`${a}(?:${QUOTE}\\s*\\])?[\\s)]*(?:\\?\\.|\\.|(?=\\[))\\s*(?:\\[\\s*${QUOTE})?${b}${after}`)],
    [shape(`${a}[\\s)\\].?["'\`]*${COMMENT}`), shape(b)],
  ];
}

/** A script needs parsing when every pattern in one row is found. */
const SHAPES: RegExp[][] = [
  [shape(`\\b(?:eval|Function)${CALLED}(?!${PLAIN_TEXT})`)],
  ...member('management', 'setEnabled', CALLED),
  ...member('proxy', 'settings').map((row) => [...row, shape(`set${CALLED}`)]),
  // Asking for one site's cookies is no finding.
  ...member('cookies', 'getAll', `${CALLED}(?!\\s*(?:[\\w$]|\\{\\s*(?:url|domain|name)\\s*[:,}]))`),
  [/onHeadersReceived|onBeforeSendHeaders/, /blocking/],
  ...member('tabs', 'executeScript', CALLED),
  [shape(`\\bimportScripts${CALLED}`), shape(REMOTE, 'i')],
  [shape(`\\bimport\\s*\\([\\s(]*${REMOTE}`, 'i')],
  [shape(`\\bimport[\\s(]*${COMMENT}`), shape(REMOTE, 'i')],
  [/createElement\(\s*["'`]script["'`]\s*\)/, shape(`src(?:${QUOTE}\\s*\\])?[\\s)]*(?:=[\\s(]*(?:${REMOTE}|${COMMENT})|${COMMENT})`, 'i')],
  [shape(`${QUOTE}(?:content-security-policy|x-frame-options)${QUOTE}`, 'i'), shape(`${QUOTE}remove${QUOTE}`)],
  ...SECRETS.map((s) => [s.re]),
];

/** Fewer than the rule needs, so a miscount here cannot hide a file. */
const ODD_NAMES = 10;

function hasOddNames(source: string): boolean {
  const name = /_0x[0-9a-f]{3}/gi;
  let count = 0;
  while (count < ODD_NAMES && name.test(source)) count++;
  return count === ODD_NAMES;
}

const hit = (source: string): boolean => SHAPES.some((row) => row.every((re) => re.test(source))) || hasOddNames(source);

export function needsParsing(source: string): boolean {
  return source.length <= ALWAYS_PARSE || hit(source) || (source.includes('\\') && hit(unescape(source)));
}

const SPACES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: ' ', f: ' ', v: ' ', '\n': '', '\r': '' };

/** Undoes every escape JavaScript allows in names and strings, so `\x65val` reads as `eval`. */
function unescape(source: string): string {
  return source.replace(/\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|([0-3]?[0-7]{1,2})|(\r\n|[^]))/gi, (_, long, u, x, octal, other: string) => {
    if (other !== undefined) return SPACES[other] ?? (other === '\r\n' ? '' : other);
    const code = octal === undefined ? parseInt(long ?? u ?? x, 16) : parseInt(octal, 8);
    return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
}
