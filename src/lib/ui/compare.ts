// Compares library entries with what the stores serve now. Everything here runs in the browser.

import type { Change } from '@/lib/engine/change';
import { compareReport, compareStore, isQuiet } from '@/lib/engine/change';
import { unique } from '@/lib/engine/helpers';
import type { Axis, Report } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { day, firstTwo, reportSummary } from './format';
import type { Entry } from './list';

/** A library entry for a report. `icon` is passed in because shrinking it needs a browser canvas. */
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
    // The viewer's own date. The Swedish format is ISO.
    date: new Date().toLocaleDateString('sv'),
    rulesVersion: report.rulesVersion,
    publisher: report.listing?.publisher.name ?? null,
    // When the listing did not load this time, the one saved before is still the one to compare with.
    baseline: snapshot && { ...snapshot, listing: snapshot.listing ?? saved?.baseline?.listing ?? null },
  };
}

/** True when saving again would record something new. */
export function canUpdate(entry: Entry, report: Report): boolean {
  if (entry.version !== report.package?.version || !entry.baseline) return report.snapshot !== null;
  if (!entry.baseline.listing && report.snapshot?.listing) return true;
  const change = compareReport(entry.baseline, report);
  return change !== null && !isQuiet({ ...change, gaps: [] });
}

/** The Change row for a report, when the extension is in the library. */
export function changeRow(entry: Entry, report: Report): { axis: Axis; summary: string; notes: string[] } {
  const axis: Axis = { ...report.axes.change, status: 'not-analysed' };
  const change = entry.baseline && compareReport(entry.baseline, report);
  if (!change) return { axis, summary: entry.baseline ? 'The package could not be read' : 'No earlier details saved', notes: [] };
  const since = `v${entry.version}, saved ${day(entry.date, true)}`;
  const same = entry.version === report.package?.version;
  return {
    axis: { ...axis, status: change.gaps.length > 0 ? 'partial' : 'scored', points: change.points, tier: change.tier, findings: change.findings, gaps: change.gaps },
    summary: change.findings.length > 0 ? firstTwo(change.findings.map((f) => f.label)) : (change.gaps[0] ?? (same ? `Same as ${since}` : `Nothing scored since ${since}`)),
    notes: [...(same ? [] : [`Compared with ${since}`]), ...change.notes],
  };
}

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

/** The grey line on a changed row. */
export function updateLine(u: Extract<Update, { kind: 'changed' | 'unsaved' }>, entry: Entry): string {
  if (u.kind === 'unsaved') return u.alert ?? 'No earlier details saved';
  const { findings, gaps, notes } = u.change;
  if (findings.length > 0) return firstTwo(findings.map((f) => f.label));
  return u.version !== entry.version ? 'New version, nothing scored' : (gaps[0] ?? notes[0] ?? '');
}
