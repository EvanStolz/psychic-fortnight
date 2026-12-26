// Finds bundled libraries with known flaws, using the retire.js database. Matches on version, so a patched copy
// of a library never scores.

import type { Tally } from './findings';
import type { Grams } from './grams';
import { requiredTexts } from './grams';
import { attempt, fileName, isRecord } from './helpers';
import type { LibraryReading } from './reading';
import { LIBRARY_POINTS } from './rules';

/** Where the database comes from. Served with open CORS, so the browser can fetch it for uploads. */
export const RETIRE_URL = 'https://raw.githubusercontent.com/RetireJS/retire.js/master/repository/jsrepository-v4.json';

const VERSION = '[0-9][0-9.a-z_\\-]+';
const SEVERITY_ORDER = ['low', 'medium', 'high', 'critical'];

interface Vulnerability {
  below: string | null;
  atOrAbove: string | null;
  severity: string;
  summary: string;
  cves: string[];
}

interface Library {
  name: string;
  filename: RegExp[];
  /** `needs` are texts a file must hold for the pattern to match, when known. */
  filecontent: { re: RegExp; needs: string[] }[];
  vulnerabilities: Vulnerability[];
}

export type LibraryDb = Library[];

/** What the report says when there was no database to match against. */
export const NO_LIBRARIES = 'Library check did not run';

export class LibraryDbError extends Error {}

/** Validates and compiles the retire.js JSON. Patterns that do not compile are skipped. */
export function parseRetire(json: unknown): LibraryDb {
  if (!isRecord(json)) throw new LibraryDbError('The library database is not an object.');
  const db = Object.entries(json).flatMap(([name, entry]): Library[] => {
    if (!isRecord(entry) || !isRecord(entry.extractors) || !Array.isArray(entry.vulnerabilities)) return [];
    const vulnerabilities = entry.vulnerabilities.flatMap(readVulnerability);
    if (vulnerabilities.length === 0) return [];
    const filecontent = compile(entry.extractors.filecontent).map((re) => ({ re, needs: requiredTexts(re.source) }));
    return [{ name, filename: compile(entry.extractors.filename), filecontent, vulnerabilities }];
  });
  if (db.length === 0) throw new LibraryDbError('The library database has no libraries.');
  return db;
}

function readVulnerability(v: unknown): Vulnerability[] {
  if (!isRecord(v) || typeof v.severity !== 'string') return [];
  const string = (s: unknown): string | null => (typeof s === 'string' ? s : null);
  const { summary, CVE } = isRecord(v.identifiers) ? v.identifiers : {};
  return [{ below: string(v.below), atOrAbove: string(v.atOrAbove), severity: v.severity, summary: string(summary)?.trim() ?? '', cves: strings(CVE) }];
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s) => typeof s === 'string') : []);
/** Patterns written for another regex engine are skipped. */
const compile = (patterns: unknown): RegExp[] => strings(patterns).flatMap((p) => attempt(() => new RegExp(p.replaceAll('§§version§§', VERSION))) ?? []);

export interface LibraryHit {
  library: string;
  version: string;
  path: string;
  severity: string;
  vulnerabilities: Vulnerability[];
}

/** Looks through one script at a time for bundled library copies. */
export class LibraryFinder {
  /** Those whose version has a known flaw of medium severity or worse. */
  private readonly hits: LibraryHit[] = [];
  /** Every one found, with a known flaw or not. */
  private readonly seen = new Set<string>();

  constructor(private readonly db: LibraryDb) {}

  /** `grams` holds `source`, which is null when the file is too large to look through. Its name is still checked. */
  read(path: string, source: string | null, grams: Grams): void {
    for (const { name, filename, filecontent, vulnerabilities: known } of this.db) {
      const possible = filecontent.filter(({ needs }) => source !== null && needs.every((t) => grams.mayContain(t)));
      const version = firstMatch(filename, fileName(path)) ?? firstMatch(possible.map((p) => p.re), source ?? '');
      if (!version) continue;
      this.seen.add(`${name}@${version}`);
      const vulnerabilities = known.filter((v) => affects(v, version));
      const severity = SEVERITY_ORDER.findLast((s) => vulnerabilities.some((v) => v.severity === s)) ?? 'none';
      if (LIBRARY_POINTS[severity]) this.hits.push({ library: name, version, path, severity, vulnerabilities });
    }
  }

  reading(): LibraryReading {
    return { hits: this.hits, seen: [...this.seen] };
  }
}

/** Adds library hits to the Code axis: one line per library and version, scored by its worst flaw. */
export function scoreLibraries(hits: LibraryHit[], code: Tally): void {
  for (const { library, version, path, severity, vulnerabilities } of hits) {
    const id = `lib:${library}@${version}`;
    const rule = { points: LIBRARY_POINTS[severity] ?? 0, label: `${library} ${version}` };
    // The worst flaw goes first, then each file holding this copy.
    const worst = vulnerabilities.find((v) => v.severity === severity);
    if (worst && !code.has(id)) code.add(id, `${worst.cves[0] ?? severity}: ${worst.summary}`.slice(0, 160), rule);
    code.add(id, path, rule);
  }
}

function firstMatch(patterns: RegExp[], subject: string): string | null {
  for (const re of patterns) {
    // The version pattern is greedy, so a file name like jquery-1.8.3.min.js captures "1.8.3.min".
    const version = re.exec(subject)?.[1]?.replace(/[.-]min$/i, '').replace(/[._-]+$/, '');
    if (version) return version;
  }
  return null;
}

function affects({ atOrAbove, below }: Vulnerability, version: string): boolean {
  if (atOrAbove === null && below === null) return false;
  return (atOrAbove === null || compareVersions(version, atOrAbove) >= 0) && (below === null || compareVersions(version, below) < 0);
}

/** Compares versions the way retire.js does: numeric parts numerically, and a release above its pre-releases. */
export function compareVersions(a: string, b: string): number {
  const isNumeric = (s: string): boolean => /^\d+$/.test(s);
  const [as, bs] = [a.split(/[.-]/), b.split(/[.-]/)];
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    const [x, y] = [as[i], bs[i]];
    if (x === y) continue;
    if (x === undefined) return isNumeric(y as string) ? -1 : 1;
    if (y === undefined) return isNumeric(x) ? 1 : -1;
    if (isNumeric(x) && isNumeric(y)) return Number(x) - Number(y);
    if (isNumeric(x) !== isNumeric(y)) return isNumeric(x) ? 1 : -1;
    return x < y ? -1 : 1;
  }
  return 0;
}
