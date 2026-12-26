// The reviewer's library of checked extensions. It lives only in this browser (and only if they allow it) and in
// files they save; the server never sees it.

import { attempt, isRecord } from '@/lib/engine/helpers';
import { publisherName } from '@/lib/engine/listing';
import type { Snapshot } from '@/lib/engine/snapshot';
import { readSnapshot } from '@/lib/engine/snapshot';
import type { Store } from '@/lib/engine/types';
import type { Look } from './history';
import { NO_POINTS, readHistory } from './history';

export const STORAGE_KEY = 'crx-sniffer:list:v1';
const FILE_FORMAT = 'crx-sniffer-list';

export interface Entry {
  store: Store | null;
  id: string;
  name: string;
  version: string;
  icon: string | null;
  /** The summary when the extension was added, such as "Wide reach, Code High". */
  summary: string;
  /** ISO date this version was saved. */
  date: string;
  rulesVersion: number;
  publisher: string | null;
  /** What a later version is compared with. Null for entries saved before the app kept it. */
  baseline: Snapshot | null;
  /** Every version looked at, newest first. */
  history: Look[];
}

/** `full`: the browser has no room left. `blocked`: it does not allow storage at all. */
export type SaveResult = 'ok' | 'full' | 'blocked';

export class ListFileError extends Error {}

const STORES = new Set<unknown>(['chrome', 'edge', 'firefox']);
const MAX_ENTRIES = 5000;

/** Same store and ID means the same extension; adding it again replaces the older copy. */
export const keyOf = ({ store, id }: Pick<Entry, 'store' | 'id'>): string => `${store ?? 'upload'}:${id}`;

export function upsert(list: Entry[], entry: Entry): Entry[] {
  const key = keyOf(entry);
  return list.some((e) => keyOf(e) === key) ? list.map((e) => (keyOf(e) === key ? entry : e)) : [entry, ...list];
}

export const remove = (list: Entry[], key: string): Entry[] => list.filter((e) => keyOf(e) !== key);

export function serialise(list: Entry[]): string {
  return `${JSON.stringify({ format: FILE_FORMAT, version: 4, entries: list })}\n`;
}

/**
 * Reads a saved library file. Every field is checked, since the file may come from anyone. Version 1 files also
 * carried an approve or deny decision; those fields are ignored. Versions 1 and 2 have no baseline, and only version 4 has
 * a history.
 */
export function parseListFile(text: string): Entry[] {
  return entriesIn(text).map((raw, i) => {
    const e = readEntry(raw);
    if (!e) throw new ListFileError(`Entry ${i + 1} in the file is not valid.`);
    return e;
  });
}

function entriesIn(text: string): unknown[] {
  const data = attempt((): unknown => JSON.parse(text));
  if (!isRecord(data) || data.format !== FILE_FORMAT || !Array.isArray(data.entries)) throw new ListFileError('That file is not a saved library.');
  if (data.entries.length > MAX_ENTRIES) throw new ListFileError(`A library can hold up to ${MAX_ENTRIES} extensions.`);
  return data.entries;
}

function readEntry(raw: unknown): Entry | null {
  if (!isRecord(raw)) return null;
  const { store, id, name, version, icon, summary = '', date, rulesVersion, publisher, baseline, history } = raw;
  if (store !== null && !STORES.has(store)) return null;
  if (typeof id !== 'string' || !/^[\w@.{}~-]{1,200}$/.test(id)) return null;
  if (typeof name !== 'string' || typeof version !== 'string' || typeof summary !== 'string' || typeof date !== 'string') return null;
  if (icon !== null && !(typeof icon === 'string' && /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]*$/.test(icon))) return null;
  if (typeof rulesVersion !== 'number' || (publisher !== null && typeof publisher !== 'string') || Number.isNaN(Date.parse(date))) return null;
  const snapshot = readSnapshot(baseline);
  return {
    store: store as Store | null,
    id,
    name: name.slice(0, 200),
    version: version.slice(0, 64),
    // An empty image is no icon. Libraries saved before Dec 26, 2026 can hold one.
    icon: icon?.endsWith(',') ? null : icon,
    summary: summary.slice(0, 300),
    date,
    rulesVersion,
    publisher: publisherName(publisher)?.slice(0, 200) ?? null,
    // A bad baseline costs only the comparison, not the whole library.
    baseline: snapshot,
    history: readHistory(history) ?? [{ date, version: version.slice(0, 64), rules: rulesVersion, points: snapshot?.points ?? NO_POINTS, found: null, notes: [] }],
  };
}

/**
 * Loads the library from this browser. Storage can be missing or blocked, so failures read as an empty library. An entry
 * that does not read is left out, since the next save would lose all the others with it.
 */
export function load(): Entry[] {
  return attempt(() => entriesIn(window.localStorage.getItem(STORAGE_KEY) ?? '').flatMap((raw) => readEntry(raw) ?? [])) ?? [];
}

export function save(list: Entry[]): SaveResult {
  try {
    window.localStorage.setItem(STORAGE_KEY, serialise(list));
    return 'ok';
  } catch (e) {
    return e instanceof DOMException && /quota/i.test(e.name) ? 'full' : 'blocked';
  }
}

/** Deletes the stored library. */
export function forget(): void {
  // When storage is blocked, nothing was kept in the first place.
  attempt(() => window.localStorage.removeItem(STORAGE_KEY));
}
