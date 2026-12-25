// Small tools the rest of the engine shares.

export type JsonObject = Record<string, unknown>;

export function isRecord(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** What `run` returns, or null when it throws. */
export function attempt<T>(run: () => T): T | null {
  try {
    return run();
  } catch {
    return null;
  }
}

/** "1 script" or "2 scripts". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export const unique = <T>(items: Iterable<T>): T[] => [...new Set(items)];

/** Leaves out later items that share a rule with an earlier one. */
export function oncePerRule<T extends { rule: string }>(items: T[]): T[] {
  return items.filter((item, i) => items.findIndex((other) => other.rule === item.rule) === i);
}

/** Two paths that name one file on Windows and macOS, which ignore case, come out the same. */
export const plainPath = (path: string): string =>
  path
    .toLowerCase()
    .split(/[\\/]/)
    .filter((part) => part && part !== '.')
    .join('/');

/** Packages made on Windows may hold `js\a.js`. */
export const fileName = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);

export function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
