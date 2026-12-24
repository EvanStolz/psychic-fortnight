// A quick "could this text be in there?" index over a file, so slow patterns only run where they might match.

/** Enough that a file of several megabytes leaves most of them empty. */
const SLOTS = 1 << 22;

/** Set on every letter, so upper and lower case look the same. */
const CASE = 0x20;

/** Remembers every run of four characters in one text at a time. It can say yes wrongly, but never no. */
export class Grams {
  private readonly seen = new Uint16Array(SLOTS);
  private file = 0;
  private readonly fold: number;

  constructor({ ignoreCase = false } = {}) {
    this.fold = ignoreCase ? CASE : 0;
  }

  load(source: string): void {
    // Each file marks slots with its own number, so the table is cleared only when the numbers run out.
    if (++this.file > 0xffff) {
      this.seen.fill(0);
      this.file = 1;
    }
    const { seen, file, fold } = this;
    let gram = 0;
    for (let i = 0; i < source.length; i++) {
      gram = (gram << 8) | source.charCodeAt(i) | fold;
      seen[slot(gram)] = file;
    }
  }

  /** `literal` is plain ASCII. One shorter than four characters always might be there. */
  mayContain(literal: string): boolean {
    let gram = 0;
    for (let i = 0; i < literal.length; i++) {
      gram = (gram << 8) | literal.charCodeAt(i) | this.fold;
      if (i >= 3 && this.seen[slot(gram)] !== this.file) return false;
    }
    return true;
  }
}

function slot(gram: number): number {
  return Math.imul(gram, 0x9e3779b1) >>> 10;
}

/** The plain ASCII texts every match of a pattern must contain, longest first. None when that is not certain. */
export function requiredTexts(pattern: string): string[] {
  const texts = new Set<string>();
  let run = '';
  const end = (): void => {
    if (run.length >= 4) texts.add(run);
    run = '';
  };
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] as string;
    let literal: string | null = null;
    if (c === '|') return [];
    if (c === '(') i = closing(pattern, i);
    else if (c === '[') i = classEnd(pattern, i);
    else if (c === '\\') {
      const next = pattern[++i] ?? '';
      if (/[^A-Za-z0-9]/.test(next)) literal = next;
      // Escapes such as \x41 take more characters than this reads.
      else if (!/[bBdDsSwWnrt]/.test(next)) return [];
    } else if (!'^$.'.includes(c)) literal = c;

    // A brace that is not a repeat count is ordinary text.
    const repeat = /^(?:[?*+]|\{\d+(?:,\d*)?\})\??/.exec(pattern.slice(i + 1, i + 24))?.[0] ?? '';
    if (literal !== null && /[ -~]/.test(literal) && (repeat === '' || repeat.startsWith('+'))) run += literal;
    else end();
    if (repeat) {
      end();
      i += repeat.length;
    }
  }
  end();
  return [...texts].sort((a, b) => b.length - a.length);
}

function classEnd(pattern: string, from: number): number {
  for (let i = from + 1; i < pattern.length; i++) {
    if (pattern[i] === '\\') i++;
    else if (pattern[i] === ']') return i;
  }
  return pattern.length;
}

function closing(pattern: string, from: number): number {
  let depth = 0;
  for (let i = from; i < pattern.length; i++) {
    if (pattern[i] === '\\') i++;
    else if (pattern[i] === '[') i = classEnd(pattern, i);
    else if (pattern[i] === '(') depth++;
    else if (pattern[i] === ')' && --depth === 0) return i;
  }
  return pattern.length;
}
