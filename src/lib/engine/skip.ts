// Finds where a function ends without parsing it, so one in which no rule could match can be skipped. JavaScript only has
// one hard part here: a slash can divide or start a pattern, and which one depends on what came before. Where that is not
// certain this gives up, and the function is parsed.

import type { Places } from './prefilter';

/** What a slash would mean after the last piece read. */
const DIVIDES = 0;
const STARTS_PATTERN = 1;
const UNSURE = 2;
/** After a word, it depends on the word, which is looked up only when a slash or a bracket follows. */
const WORD = 3;
/** The same, after a dot, where any word is a plain name. */
const DOT = 4;

const PATTERN_AFTER = new Set(['return', 'typeof', 'instanceof', 'in', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else']);
const UNSURE_AFTER = new Set([
  'await', 'yield', 'of', 'break', 'continue', 'debugger', 'default', 'extends', 'if', 'for', 'while', 'with', 'finally', 'try', 'catch', 'class', 'const',
  'var', 'function', 'import', 'export', 'switch', 'enum',
]);

/** Open brackets on the stack. A round one is kept as what a slash means after it closes. */
const CURLY = 10;
const SQUARE = 11;
const TEMPLATE = 12;

/** What each plain character is. Zero for those that need a closer look. */
const KIND = new Uint8Array(128);
const NAME = 1;
const SPACE = 2;
const OPERATOR = 3;
for (const [kind, chars] of [[NAME, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$_'], [SPACE, ' \n\r\t\v\f'], [OPERATOR, '!%&*,:;=>?^|~']] as const) {
  for (const c of chars) KIND[c.charCodeAt(0)] = kind;
}
const ODD_SPACE = /[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;

const isWideName = (c: number): boolean => c > 127 && !ODD_SPACE.test(String.fromCharCode(c));
const isDigit = (c: number): boolean => c >= 48 && c <= 57;

/** Past the name or number that `at` is in. */
function nameEnd(source: string, at: number): number {
  for (let i = at; ; i++) {
    const c = source.charCodeAt(i);
    if (c < 128 ? KIND[c] !== NAME : !isWideName(c)) return i;
  }
}

/** Blocks shorter than this are quicker to look through again than to remember. */
const WORTH_KEEPING = 64;

/** The functions of one script that can be skipped. */
export class QuietBlocks {
  /** Where blocks end that were passed while looking for the end of a larger one, or -1 for those that cannot be skipped. */
  private readonly known = new Map<number, number>();

  constructor(
    private readonly source: string,
    private readonly places: Places,
  ) {}

  /** Just past the last brace of the block that opens at `start`, or -1 when a rule could match in it or its end is not certain. */
  endOf(start: number): number {
    const known = this.known.get(start);
    if (known !== undefined) return known;
    const { source, places } = this;
    // The first place that ends after the block starts.
    let low = 0;
    let high = places.length / 2;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((places[middle * 2 + 1] as number) <= start) low = middle + 1;
      else high = middle;
    }
    const passed: number[] = [];
    const end = blockEnd(source, start, places[low * 2] ?? source.length, passed);
    // Every block is looked through once, however deep it is.
    if (end < 0) for (let i = 0; i < passed.length; i += 2) this.known.set(passed[i] as number, passed[i + 1] as number);
    return end;
  }
}

/**
 * Just past the last brace of the block that opens at `start`, or -1 when that is past `limit` or not certain. Adds the
 * start and end of the blocks inside to `passed`, with an end of -1 for those still open where it stopped.
 */
export function blockEnd(source: string, start: number, limit: number, passed: number[] = []): number {
  const starts: number[] = [];
  const end = scan(source, start, limit, starts, passed);
  if (end < 0) for (const at of starts) passed.push(at, -1);
  return end;
}

function scan(source: string, start: number, limit: number, starts: number[], passed: number[]): number {
  const open: number[] = [];
  let last = STARTS_PATTERN;
  let wordStart = 0;
  let wordEnd = 0;

  const word = (): string => source.slice(wordStart, wordEnd);
  let i = start;
  while (i < limit) {
    const c = source.charCodeAt(i);
    const kind = c < 128 ? KIND[c] : isWideName(c) ? NAME : 0;
    if (kind === NAME) {
      const from = i;
      i = nameEnd(source, i + 1);
      if (isDigit(c)) {
        // The dot in `1.` or `1.5` is part of the number.
        if (source.charCodeAt(i) === 46) i = nameEnd(source, i + 1);
        last = DIVIDES;
      } else if (last === DOT) last = DIVIDES;
      else {
        last = WORD;
        wordStart = from;
        wordEnd = i;
      }
      continue;
    }
    if (kind === OPERATOR) {
      i++;
      last = STARTS_PATTERN;
      continue;
    }
    if (kind === SPACE) {
      i++;
      continue;
    }
    switch (c) {
      case 34: case 39: {
        i = stringEnd(source, i + 1, c, limit);
        if (i < 0) return -1;
        last = DIVIDES;
        break;
      }
      case 47: {
        const next = source.charCodeAt(i + 1);
        if (next === 47) {
          i += 2;
          while (i < limit && !isLineEnd(source.charCodeAt(i))) i++;
          i++;
          break;
        }
        if (next === 42) {
          const end = source.indexOf('*/', i + 2);
          if (end < 0) return -1;
          i = end + 2;
          break;
        }
        if (last === WORD) last = PATTERN_AFTER.has(word()) ? STARTS_PATTERN : UNSURE_AFTER.has(word()) ? UNSURE : DIVIDES;
        if (last === DIVIDES) {
          i++;
          last = STARTS_PATTERN;
        } else if (last === STARTS_PATTERN) {
          i = patternEnd(source, i + 1, limit);
          if (i < 0) return -1;
          last = DIVIDES;
        } else return -1;
        break;
      }
      case 40: {
        const name = last === WORD ? word() : '';
        open.push(name === 'if' || name === 'for' || name === 'with' ? STARTS_PATTERN : name === 'while' || name === 'await' ? UNSURE : DIVIDES);
        i++;
        last = STARTS_PATTERN;
        break;
      }
      case 41: {
        const before = open.pop();
        if (before === undefined || before > UNSURE) return -1;
        i++;
        last = before;
        break;
      }
      case 91:
        open.push(SQUARE);
        i++;
        last = STARTS_PATTERN;
        break;
      case 93:
        if (open.pop() !== SQUARE) return -1;
        i++;
        last = DIVIDES;
        break;
      case 123:
        open.push(CURLY);
        starts.push(i);
        i++;
        last = STARTS_PATTERN;
        break;
      case 96: case 125: {
        i++;
        if (c === 125) {
          const opened = open.pop();
          if (opened === CURLY) {
            const from = starts.pop() as number;
            if (open.length === 0) return i;
            if (i - from >= WORTH_KEEPING) passed.push(from, i);
            last = UNSURE;
            break;
          }
          if (opened !== TEMPLATE) return -1;
        }
        // Text of a template, from its start or from the end of a value inside it.
        for (;;) {
          if (i >= limit) return -1;
          const t = source.charCodeAt(i);
          if (t === 92) i += 2;
          else if (t === 96) {
            i++;
            last = DIVIDES;
            break;
          } else if (t === 36 && source.charCodeAt(i + 1) === 123) {
            i += 2;
            open.push(TEMPLATE);
            last = STARTS_PATTERN;
            break;
          } else i++;
        }
        break;
      }
      case 46:
        if (source.charCodeAt(i + 1) === 46) {
          i += 3;
          last = STARTS_PATTERN;
        } else {
          i++;
          last = DOT;
        }
        break;
      case 35:
        i++;
        last = DOT;
        break;
      case 43: case 45:
        if (source.charCodeAt(i + 1) === c) {
          // `-->` after a line break is a comment in old scripts.
          if (c === 45 && source.charCodeAt(i + 2) === 62 && nameEnd(source, i - 1) < i) return -1;
          i += 2;
          last = UNSURE;
        } else {
          i++;
          last = STARTS_PATTERN;
        }
        break;
      case 60:
        if (source.startsWith('!--', i + 1)) return -1;
        i++;
        last = STARTS_PATTERN;
        break;
      default:
        // An escape in a name, an unusual space, or something that is not JavaScript.
        return -1;
    }
  }
  return -1;
}

const isLineEnd = (c: number): boolean => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;

function stringEnd(source: string, from: number, quote: number, limit: number): number {
  for (let i = from; i < limit; i++) {
    const c = source.charCodeAt(i);
    if (c === quote) return i + 1;
    if (c === 92) i++;
    else if (c === 10 || c === 13) return -1;
  }
  return -1;
}

/** Past the slash that ends a pattern. Its flags are left to be read as a word. */
function patternEnd(source: string, from: number, limit: number): number {
  let inClass = false;
  for (let i = from; i < limit; i++) {
    let c = source.charCodeAt(i);
    const escaped = c === 92;
    if (escaped) c = source.charCodeAt(++i);
    if (isLineEnd(c)) return -1;
    if (escaped) continue;
    if (c === 91) inClass = true;
    else if (c === 93) inClass = false;
    else if (c === 47 && !inClass) {
      return nameEnd(source, i + 1);
    }
  }
  return -1;
}
