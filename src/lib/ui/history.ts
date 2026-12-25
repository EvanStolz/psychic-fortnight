// What someone has seen of an extension over time: one short line for each version they looked at. Saved with the library,
// so it lives only in the browser and in files they save.

import type { Change } from '@/lib/engine/change';
import { attempt, isRecord, plural } from '@/lib/engine/helpers';
import type { Snapshot } from '@/lib/engine/snapshot';
import type { Finding } from '@/lib/engine/types';

type Points = Snapshot['points'];

export interface Look {
  /** ISO date, by the viewer's own calendar. */
  date: string;
  /** Empty when the store no longer had it. */
  version: string;
  /** The rules that gave the points. Points from other rules cannot be compared. */
  rules: number;
  points: Points;
  /** What was new since the look before. Null when there was nothing to compare with. */
  found: [points: number, label: string, where: string][] | null;
  /** Differences that never score, and what could not be compared. */
  notes: string[];
}

export const NO_POINTS: Points = { reach: null, code: null, reputation: null };

/** The first look is always kept, since it says how long the extension has been tracked. */
export const MAX_LOOKS = 50;
const MAX_FOUND = 20;
export const MAX_NOTES = 8;
const MAX_TEXT = 200;

export function lookOf(change: Pick<Change, 'findings' | 'notes' | 'gaps'> | null, about: Omit<Look, 'found' | 'notes'>): Look {
  const clip = (s: string): string => s.slice(0, MAX_TEXT);
  return {
    ...about,
    found: change && change.findings.slice(0, MAX_FOUND).map(({ rule, points, label, where }) => [points, clip(inFull(rule, label)), clip(some(where))]),
    notes: change ? [...change.gaps, ...change.notes].slice(0, MAX_NOTES).map(clip) : [],
  };
}

export function addLook(look: Look, history: Look[]): Look[] {
  const all = [look, ...history];
  return all.length > MAX_LOOKS ? [...all.slice(0, MAX_LOOKS - 1), ...all.slice(-1)] : all;
}

/** "a.com, b.com, c.com and 9 more". */
function some(where: string[]): string {
  return where.length > 4 ? `${where.slice(0, 3).join(', ')} and ${where.length - 3} more` : where.join(', ');
}

const inFull = (rule: string, label: string): string => (rule.startsWith('lib:') ? `${label}, a library with a known flaw` : label);

/** What changed in a few words, such as "Network rules, 2 new domains". The history names them. */
export function brief(findings: Pick<Finding, 'rule' | 'label' | 'where'>[]): string {
  const words = findings.map(({ rule, label, where }) => {
    if (rule === 'newDomains') return plural(where.length, 'new domain');
    if (rule === 'newSites') return plural(where.length, 'new site');
    if (rule === 'hardFail') return where.join(', ');
    return inFull(rule, label).replace(' (optional)', '');
  });
  return words.length > 3 ? `${words.slice(0, 2).join(', ')} and ${words.length - 2} more` : words.join(', ');
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isFound = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && isCount(v[0]) && isText(v[1]) && isText(v[2]);

function readLook(raw: unknown): Look | null {
  if (!isRecord(raw)) return null;
  const { date, version, rules, points, found, notes } = raw;
  if (!isText(date) || !/^\d{4}-\d{2}-\d{2}/.test(date) || !isText(version) || !isCount(rules) || !isRecord(points)) return null;
  const { reach, code, reputation } = points;
  if (![reach, code, reputation].every((p) => p === null || isCount(p))) return null;
  if (found !== null && !(Array.isArray(found) && found.length <= MAX_FOUND && found.every(isFound))) return null;
  if (!Array.isArray(notes) || notes.length > MAX_NOTES || !notes.every(isText)) return null;
  return { date, version, rules, points: { reach, code, reputation } as Points, found: found as Look['found'], notes };
}

/** Reads the looks in a saved library, which may come from anyone. Null when anything about them is off. */
export function readHistory(raw: unknown): Look[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LOOKS) return null;
  const looks = raw.map((item) => attempt(() => readLook(item)));
  return looks.every((l) => l !== null) ? looks : null;
}
