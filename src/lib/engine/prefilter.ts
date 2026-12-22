// Decides whether a large script needs parsing at all. Every rule in code.ts looks for a word listed here, so a
// script with none of them, even written with escapes, cannot match one. When a rule is added there, add its word here.

/** Smaller scripts are always parsed: it is quick, and it shows which files are not really scripts. */
export const ALWAYS_PARSE = 64 * 1024;

const TRIGGERS: RegExp[][] = [
  [/\beval\b/],
  // `Function` about to be called, or named in brackets. `x instanceof Function` never matters.
  [/(?<!instanceof\s)\bFunction\b(?=["'`]?\s*(?:[()\]]|\?\.|\/[*/]))/],
  [/setEnabled/],
  [/\bproxy\b/, /\bsettings\b/],
  [/getAll\b/, /cookies/],
  [/onHeadersReceived|onBeforeSendHeaders/],
  [/executeScript/],
  [/importScripts/],
  // import() of anything but a path inside the package.
  [/\bimport\s*\((?!\s*["'`]\.{0,2}\/(?!\/))/],
  [/createElement\(\s*["'`]script["'`]\s*\)/],
  [/content-security-policy|x-frame-options/i, /remove/],
  [/_0x[0-9a-f]{3,}/i],
  [/AKIA[0-9A-Z]{16}|PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{36}|xox[abprs]-|sk_live_|\bsk-[A-Za-z0-9_-]{32,}/],
];

const hit = (source: string): boolean => TRIGGERS.some((words) => words.every((re) => re.test(source)));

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
