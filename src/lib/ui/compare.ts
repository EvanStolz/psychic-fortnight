// Compares library entries with what the stores serve now. Everything here runs in the browser.

import type { Change } from '@/lib/engine/change';
import { compareReport, compareStore, isQuiet } from '@/lib/engine/change';
import { unique } from '@/lib/engine/helpers';
import type { Report } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { reportSummary, today } from './format';
import type { Look } from './history';
import { addLook, brief, lookOf, NO_POINTS } from './history';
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
  return change !== null && !isQuiet({ ...change, gaps: [] });
}

/** A report as a line in an extension's history. `change` is null when there is nothing earlier to compare with. */
const lookAt = (report: Report, version: string, change: Change | null): Look =>
  lookOf(change, { date: today(), version, rules: report.rulesVersion, points: report.snapshot?.points ?? NO_POINTS });

function historyWith(report: Report, version: string, saved?: Entry): Look[] {
  const change = saved?.baseline ? compareReport(saved.baseline, report) : null;
  const look = lookAt(report, version, change);
  if (!saved) return [look];
  const [last, ...rest] = saved.history;
  // The same version with nothing new only fills in what an older save left out.
  if (last && version === saved.version && (!change || isQuiet({ ...change, gaps: [] }))) return [{ ...last, rules: look.rules, points: look.points }, ...rest];
  return addLook(change ? look : { ...look, notes: [NOTHING_SAVED] }, saved.history);
}

/** What saving a report again would add to the history. Null when there is nothing new. */
export function newLook(entry: Entry, report: Report): Look | null {
  const [look] = report.package && canUpdate(entry, report) ? historyWith(report, report.package.version, entry) : [];
  return look && look !== entry.history[0] ? look : null;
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
    if (now.gaps.length > 0) {
      if (change.findings.length === 0) return { kind: 'failed', reason: now.gaps.join('. ') };
      return { kind: 'changed', version, change: { ...change, gaps: unique([...change.gaps, ...now.gaps]) }, report: null };
    }
    if (isQuiet(change)) return { kind: 'same' };
    const full = version ? await ask(true).catch(() => null) : null;
    return full?.status === 'report' && full.report.snapshot ? fromReport(entry, full.report) : { kind: 'changed', version, change, report: null };
  } catch (e) {
    return { kind: 'failed', reason: e instanceof Error ? e.message : 'The check failed' };
  }
}

const UNREADABLE = 'The new version could not be read';

function fromReport(entry: Entry, report: Report): Update {
  const version = report.package?.version ?? entry.version;
  if (!report.snapshot && report.hardFails.length === 0) return { kind: 'failed', reason: UNREADABLE };
  if (!entry.baseline) return { kind: 'unsaved', version, alert: report.hardFails.map((f) => f.label).join(', ') || null, report };
  const change = compareReport(entry.baseline, report);
  if (!change) {
    // A red flag still counts when the rest could not be read.
    const known = compareStore(entry.baseline, { listing: report.listing, findings: report.axes.reputation.findings, hardFails: report.hardFails.map((f) => f.rule) });
    if (known.findings.length === 0) return { kind: 'failed', reason: UNREADABLE };
    return { kind: 'changed', version, change: { ...known, gaps: unique([UNREADABLE, ...known.gaps]) }, report };
  }
  if (version === entry.version && isQuiet(change)) return { kind: 'same' };
  // A listing that did not load is already named by the comparison.
  const gaps = Object.values(report.axes).flatMap((a) => a.gaps).filter((g) => !g.startsWith('Store listing'));
  return { kind: 'changed', version, change: { ...change, gaps: unique([...change.gaps, ...gaps]) }, report };
}

/** Where an update belongs in the library. A comparison that did not run in full is `unknown`, never `quiet`. */
export function standingOf(u: Update): 'news' | 'unknown' | 'quiet' {
  if (u.kind === 'same') return 'quiet';
  if (u.kind === 'failed') return 'unknown';
  if (u.kind === 'unsaved') return u.alert ? 'news' : 'unknown';
  if (u.change.findings.length > 0) return 'news';
  return u.change.gaps.length > 0 ? 'unknown' : 'quiet';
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
  const points = u.report?.snapshot?.points ?? (u.version === entry.version ? entry.history[0]?.points : null) ?? NO_POINTS;
  const about = { date: today(), version: u.version ?? '', rules: u.report?.rulesVersion ?? entry.rulesVersion, points };
  if (u.kind === 'changed') return lookOf(u.change, about);
  return { ...lookOf(null, about), notes: [...(u.alert ? [u.alert] : []), NOTHING_SAVED] };
}
