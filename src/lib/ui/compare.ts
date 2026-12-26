// Compares library entries with what the stores serve now. Everything here runs in the browser.

import type { Change } from '@/lib/engine/change';
import { compareReport, compareStore, isQuiet, NOT_SHOWN } from '@/lib/engine/change';
import { unique } from '@/lib/engine/helpers';
import { isLasting } from '@/lib/engine/reputation';
import { HARD_FAILS } from '@/lib/engine/rules';
import type { Snapshot } from '@/lib/engine/snapshot';
import type { Report } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { reportSummary, today } from './format';
import type { Look } from './history';
import { addLook, brief, lookOf, MAX_NOTES, NO_POINTS } from './history';
import type { Entry } from './list';

/** A library entry for a report. `icon` is passed in because shrinking it needs a browser canvas. `saved` is what it replaces. */
export function entryOf(report: Report, icon: string | null, saved?: Entry): Entry | null {
  const { id, package: pkg, snapshot } = report;
  if (!id || !pkg) return null;
  return {
    store: report.store,
    id,
    name: pkg.name,
    version: pkg.version,
    icon,
    summary: reportSummary(report),
    date: today(),
    rulesVersion: report.rulesVersion,
    publisher: report.listing?.publisher.name ?? null,
    // When the listing did not load this time, the one saved before is still the one to compare with.
    baseline: snapshot && { ...snapshot, listing: snapshot.listing ?? saved?.baseline?.listing ?? null },
    history: historyWith(report, pkg.version, saved),
  };
}

/** True when saving again would record something new. */
export function canUpdate(entry: Entry, report: Report): boolean {
  if (entry.version !== report.package?.version || !entry.baseline) return report.snapshot !== null;
  if (!entry.baseline.listing && report.snapshot?.listing) return true;
  const change = compareReport(entry.baseline, report);
  return change !== null && !nothingNew(change);
}

/** True when the parts that could be compared are the same. */
const nothingNew = (change: Change): boolean => isQuiet({ ...change, gaps: change.gaps.filter((g) => g.endsWith(NOT_SHOWN)) });

/** A gap that comes back with every report on the same scripts. */
const UNREAD = /^\d+ scripts? could not be read/;
/** One about a script whose text is not part of the comparison, so it may have changed. */
const UNNAMED = /^\d+ scripts? without a \.js ending/;

/**
 * What a report did not check, leaving out what cannot have changed since the save. In the same version that is the whole
 * package. In a new one with the same scripts, it is only a script that could not be read either time.
 */
function gapsIn({ axes: { reach, code, reputation }, package: pkg, snapshot }: Report, saved?: Entry): string[] {
  const reputed = saved ? reputation.gaps.filter((g) => !isLasting(g)) : reputation.gaps;
  const sameScripts = Boolean(saved?.baseline) && saved?.baseline?.scriptsHash === snapshot?.scriptsHash;
  if (sameScripts && saved?.version === pkg?.version) return unique(reputed);
  return unique([...reach.gaps, ...code.gaps.filter((g) => !sameScripts || !UNREAD.test(g)), ...reputed]);
}

const hasBaseline = (e: Entry): e is Entry & { baseline: Snapshot } => e.baseline !== null;

/** Compares a report with what was saved, and names every check that did not run. Null when the package could not be read. */
function changeSince(entry: Entry & { baseline: Snapshot }, report: Report): Change | null {
  const change = compareReport(entry.baseline, report);
  if (!change) return null;
  const named = change.gaps.some((g) => g.startsWith(LISTING_GAP));
  const gaps = gapsIn(report, entry).filter((g) => !named || !g.startsWith(LISTING_GAP));
  return { ...change, gaps: unique([...change.gaps, ...gaps]) };
}

const LISTING_GAP = 'Store listing did not load';

/** The line a report adds to the history. Null when it is the version already there, with nothing new. */
function lineFor(report: Report, version: string, saved?: Entry): Look | null {
  const change = saved && hasBaseline(saved) ? changeSince(saved, report) : null;
  if (saved && saved.history.length > 0 && version === saved.version && (!change || nothingNew(change))) return null;
  const look = lookOf(change, { date: today(), version, rules: report.rulesVersion, points: report.snapshot?.points ?? NO_POINTS });
  if (change) return look;
  return { ...look, notes: [...(saved ? [NOTHING_SAVED] : []), ...report.hardFails.map((f) => f.label), ...gapsIn(report)].slice(0, MAX_NOTES) };
}

function historyWith(report: Report, version: string, saved?: Entry): Look[] {
  const line = lineFor(report, version, saved);
  if (line) return addLook(line, saved?.history ?? []);
  // An older save may have left the points out.
  return (saved?.history ?? []).map((look, i) => (i === 0 ? { ...look, rules: report.rulesVersion, points: report.snapshot?.points ?? look.points } : look));
}

/** What saving a report again would add to the history. Null when there is nothing new. */
export function newLook(entry: Entry, report: Report): Look | null {
  return report.package && canUpdate(entry, report) ? lineFor(report, report.package.version, entry) : null;
}

/** The red flags an extension had when it was saved. */
export const savedFails = (entry: Entry): string[] => (entry.baseline?.hardFails ?? []).map((f) => (HARD_FAILS as Record<string, { label: string }>)[f]?.label ?? f);

/** How an entry stands right after a report was saved to it. Null for an opened file, which says nothing about the store. */
export function afterSaving(report: Report, saved?: Entry): Update | null {
  if (report.uploaded) return null;
  // On a first save there is no earlier code, so a script that cannot be read hides no change.
  const gaps = gapsIn(report, saved).filter((g) => saved || !(UNREAD.test(g) || UNNAMED.test(g) || isLasting(g)));
  return gaps.length > 0 ? { kind: 'failed', reason: gaps.join('. ') } : { kind: 'same' };
}

const NOTHING_SAVED = 'No earlier details saved, so there is nothing to compare';

export type Update =
  | { kind: 'same' }
  | { kind: 'changed'; version: string | null; change: Change; report: Report | null }
  /** Saved before the app kept details, so there is nothing to compare with. */
  | { kind: 'unsaved'; version: string | null; alert: string | null; report: Report | null }
  | { kind: 'failed'; reason: string };

export type Ask = (full: boolean) => Promise<UpdateResult>;

/** Asks the store about one entry. The full report is fetched only when something looks different. */
export async function checkEntry(entry: Entry, ask: Ask): Promise<Update> {
  if (!entry.store) return { kind: 'failed', reason: 'Uploaded file, not in a store' };
  try {
    const now = await ask(false);
    if (now.status === 'report') return fromReport(entry, now.report);

    const version = now.status === 'gone' ? null : entry.version;
    if (!entry.baseline) {
      const alerts = [...now.hardFails.map((f) => f.label), ...(version ? [] : ['Gone from the store'])];
      return { kind: 'unsaved', version, alert: alerts.join(', ') || null, report: null };
    }
    const change = compareStore(entry.baseline, { listing: now.listing, findings: now.findings, hardFails: now.hardFails.map((f) => f.rule) });
    const gaps = now.gaps.filter((g) => !isLasting(g));
    if (gaps.length > 0) {
      if (change.findings.length === 0) return { kind: 'failed', reason: gaps.join('. ') };
      return { kind: 'changed', version, change: { ...change, gaps: unique([...change.gaps, ...gaps]) }, report: null };
    }
    if (isQuiet(change)) return { kind: 'same' };
    const full = version ? await ask(true).catch(() => null) : null;
    return full?.status === 'report' && full.report.snapshot ? fromReport(entry, full.report) : { kind: 'changed', version, change, report: null };
  } catch (e) {
    return { kind: 'failed', reason: e instanceof Error ? e.message : 'The check failed' };
  }
}

const UNREADABLE = 'The new version could not be read';

/** What a full report says about an entry. */
export function fromReport(entry: Entry, report: Report): Update {
  const version = report.package?.version ?? entry.version;
  if (!report.snapshot && report.hardFails.length === 0) return { kind: 'failed', reason: UNREADABLE };
  if (!hasBaseline(entry)) return { kind: 'unsaved', version, alert: report.hardFails.map((f) => f.label).join(', ') || null, report };
  const change = changeSince(entry, report);
  if (!change) {
    // A red flag still counts when the rest could not be read.
    const known = compareStore(entry.baseline, { listing: report.listing, findings: report.axes.reputation.findings, hardFails: report.hardFails.map((f) => f.rule) });
    if (known.findings.length === 0) return { kind: 'failed', reason: UNREADABLE };
    return { kind: 'changed', version, change: { ...known, gaps: unique([UNREADABLE, ...known.gaps]) }, report };
  }
  if (version === entry.version && isQuiet(change)) return { kind: 'same' };
  return { kind: 'changed', version, change, report };
}

/** Where an update belongs in the library. A comparison that did not run in full is `unknown`, never `quiet`. */
export function standingOf(u: Update): 'news' | 'unknown' | 'quiet' {
  if (u.kind === 'same') return 'quiet';
  if (u.kind === 'failed') return 'unknown';
  if (u.kind === 'unsaved') return u.alert ? 'news' : 'unknown';
  if (u.change.findings.length > 0) return 'news';
  return u.change.gaps.length > 0 ? 'unknown' : 'quiet';
}

/** True when marking an update as seen would save something. One gone from its store has nothing left to save. */
export function canMark(u: Update, entry: Entry): u is Extract<Update, { kind: 'changed' | 'unsaved' }> {
  if ((u.kind !== 'changed' && u.kind !== 'unsaved') || u.version === null) return false;
  return u.report ? canUpdate(entry, u.report) : u.kind === 'unsaved' || !nothingNew(u.change);
}

/** The words beside an extension in the library. */
export function updateLine(u: Update, entry: Entry): string {
  if (u.kind === 'same') return 'Same version';
  if (u.kind === 'failed') return u.reason;
  if (u.kind === 'unsaved') return u.alert ?? 'No earlier details saved';
  const { findings, gaps, notes } = u.change;
  if (findings.length > 0) return brief(findings);
  return gaps[0] ?? (u.version === entry.version ? notes[0] : undefined) ?? 'New version';
}

/** An update as a line in the history, before it is marked as seen. */
export function updateLook(u: Update, entry: Entry): Look | null {
  if (u.kind !== 'changed' && u.kind !== 'unsaved') return null;
  if (u.kind === 'changed' && u.version === entry.version && nothingNew(u.change)) return null;
  const points = u.report?.snapshot?.points ?? (u.version === entry.version ? entry.history[0]?.points : null) ?? NO_POINTS;
  const about = { date: today(), version: u.version ?? '', rules: u.report?.rulesVersion ?? entry.rulesVersion, points };
  if (u.kind === 'changed') return lookOf(u.change, about);
  return { ...lookOf(null, about), notes: [...(u.alert ? [u.alert] : []), NOTHING_SAVED] };
}
