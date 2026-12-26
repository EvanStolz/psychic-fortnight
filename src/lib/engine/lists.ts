// Checks an extension against the MalExt Sentry list of removed and malicious extensions.

import type { Tally } from './findings';
import { GECKO_ID } from './input';
import { hardFail, REPUTATION_RULES } from './rules';
import type { HardFail } from './types';

/** Served with open CORS, so the browser can fetch it for uploads. */
export const MALEXT_URL = 'https://raw.githubusercontent.com/toborrm9/malicious_extension_sentry/main/malicious_extensions_detailed.csv';
const MALEXT_SOURCE = 'MalExt Sentry';

/** Reasons that mean the extension itself is hostile. Anything else scores on Reputation. */
const HOSTILE = new Set(['malware', 'spyware']);

interface ListEntry {
  reason: string;
  source: string;
  date: string;
}

export interface BadList {
  byId: Map<string, ListEntry>;
  bySha256: Map<string, ListEntry>;
  /** Whether it holds any Firefox add-on. As of December 2026 it holds none. */
  firefox: boolean;
}

export class ListError extends Error {}

export function parseMalExt(csv: string): BadList {
  const [header, ...rows] = parseCsv(csv.replace(/^\ufeff/, ''));
  if (!header) throw new ListError('The malware list is empty.');
  const [idAt, reasonAt, sourceAt, dateAt, shaAt] = ['extension_id', 'reason', 'source', 'insert_date_fmt', 'sha256'].map((name) => {
    if (!header.includes(name)) throw new ListError(`The malware list has no ${name} column.`);
    return header.indexOf(name);
  }) as [number, number, number, number, number];
  const list: BadList = { byId: new Map(), bySha256: new Map(), firefox: false };
  for (const row of rows) {
    const cell = (at: number): string => (row[at] ?? '').trim();
    const id = cell(idAt).toLowerCase();
    if (!id) continue;
    const entry = { reason: cell(reasonAt), source: cell(sourceAt), date: row[dateAt] ?? '' };
    // Keep the most serious entry when an ID is listed twice.
    const existing = list.byId.get(id);
    if (!existing || (isHostile(entry) && !isHostile(existing))) list.byId.set(id, entry);
    const sha256 = cell(shaAt).toLowerCase();
    if (/^[0-9a-f]{64}$/.test(sha256)) list.bySha256.set(sha256, entry);
  }
  if (list.byId.size === 0) throw new ListError('The malware list has no entries.');
  list.firefox = [...list.byId.keys()].some((id) => GECKO_ID.test(id));
  return list;
}

const isHostile = (e: ListEntry): boolean => HOSTILE.has(e.reason.toLowerCase());

/**
 * Looks the extension up by ID and by package hash. Returns a hard fail or adds reputation points. `inStore` is true only
 * when the store showed a listing for this ID.
 */
export function checkLists(list: BadList, id: string | null, sha256: string | null, inStore: boolean, reputation: Tally): HardFail[] {
  const byId = list.byId.get(id?.toLowerCase() ?? '');
  const entry = byId ?? list.bySha256.get(sha256?.toLowerCase() ?? '');
  if (!entry) return [];
  const { reason, source, date } = entry;
  if (isHostile(entry)) return [hardFail('malware', `${MALEXT_SOURCE} lists it as ${reason.toLowerCase()}.`, source.startsWith('https://') ? source : undefined)];
  const where = `${reason}${date ? `, listed ${date}` : ''}`;
  if (/^in store but/i.test(reason)) reputation.add('listed-suspicious', where);
  else reputation.add('listed-removed', where, REPUTATION_RULES[byId && inStore ? 'listed-returned' : 'listed-removed']);
  return [];
}

/** RFC 4180 CSV: quoted fields, doubled quotes, and line breaks inside quotes. A quote left open would hide every row after it. */
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && csv[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new ListError('The malware list ends inside a quote.');
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}
