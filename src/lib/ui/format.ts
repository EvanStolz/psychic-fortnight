// Turns a report into the short strings the pages show.

import { reachWord } from '@/lib/engine/peers';
import { tierFor } from '@/lib/engine/rules';
import type { Axis, Report, Store, Tier } from '@/lib/engine/types';
import type { Entry } from './list';

export const STORE_NAME: Record<Store, string> = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };
export const TIER_NAME: Record<Tier, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };
export const AXIS_NAME: Record<Axis['name'], string> = { reach: 'Reach', code: 'Code', reputation: 'Reputation', change: 'Change' };

/** Background class for a tier, from the five-step scale. Used only for small marks: dots and bar segments. */
export function tierFill(tier: Tier | null): string {
  return tier === 'low' ? 'f2' : tier === 'medium' ? 'f3' : tier === 'high' ? 'f4' : tier === 'critical' ? 'f5' : 'nofill';
}

/** Text color class for a tier word. */
export function tierText(tier: Tier | null): string {
  return tier === 'low' ? 't2' : tier === 'medium' ? 't3' : tier === 'high' ? 't4' : tier === 'critical' ? 't5' : 'muted';
}

/** How many of the four bar segments a tier fills. */
export const TIER_STEPS: Record<Tier, number> = { low: 1, medium: 2, high: 3, critical: 4 };

/**
 * The tier a single warning sign's points would earn on their own, for its dot. Reach is not a fault, so its
 * findings have none.
 */
export function findingTier(points: number, axis: Axis['name']): Tier | null {
  return axis !== 'reach' && points > 0 ? tierFor(points) : null;
}

export function megabytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
}

export function thousands(n: number): string {
  return n.toLocaleString('en-US');
}

/** "13300" as "13.3K", for rating counts. */
export function compact(n: number): string {
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${trim(n / 1e3)}K`;
  return String(n);
}

function trim(n: number): string {
  return n >= 100 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, '');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-06" as "Nov 6, 2026"; with `short`, "Nov 6". */
export function day(iso: string, short = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m?.[1] || !m[2] || !m[3]) return iso;
  const month = MONTHS[Number(m[2]) - 1] ?? m[2];
  return short ? `${month} ${Number(m[3])}` : `${month} ${Number(m[3])}, ${m[1]}`;
}

/** The grey line under the title: store, version, size, files. */
export function metaLine(report: Report): string {
  const parts = [report.store ? STORE_NAME[report.store] : 'Upload'];
  if (report.package) {
    parts.push(`v${report.package.version}`, megabytes(report.package.bytes), `${thousands(report.package.files)} files`);
  }
  return parts.join(' · ');
}

/** The report in one line, such as "Wide reach, Code High". A check that did not finish is always named. */
export function summaryLine(report: Report): string {
  const { reach, code, reputation } = report.axes;
  const parts = [reach.share === null ? 'Reach not analysed' : `${reachWord(reach.share)} reach`];
  if (reach.status === 'partial') parts.push('unknown permission');
  const signs = [code, reputation].flatMap((a) => [
    ...(a.tier && a.tier !== 'low' ? [`${AXIS_NAME[a.name]} ${TIER_NAME[a.tier]}`] : []),
    ...(a.status === 'not-analysed' ? [`${AXIS_NAME[a.name]} not analysed`] : a.status === 'partial' ? [`${AXIS_NAME[a.name]} partly analysed`] : []),
  ]);
  return [...parts, ...(signs.length > 0 ? signs : ['no warning signs'])].join(', ');
}

/** The grey line beside the title. A hard fail is explained in its own section. */
export function headline(report: Report): string {
  const n = report.hardFails.length;
  return n === 0 ? summaryLine(report) : n === 1 ? 'Hard fail' : `${n} hard fails`;
}

/** The collapsed row's summary: the first findings, or what was checked when nothing was found. */
export function axisSummary(axis: Axis, report: Report): string {
  if (axis.status === 'first-review') return 'First review, nothing to compare yet';
  if (axis.status === 'not-analysed') return axis.gaps[0] ?? 'Not analysed';
  if (axis.findings.length > 0) return firstTwo(axis.findings.map((f) => f.label));
  if (axis.gaps.length > 0) return axis.gaps[0] ?? '';
  if (axis.name === 'reach') return 'No permissions that reach pages or data';
  if (axis.name === 'code') return `Nothing found in ${thousands(report.package?.scripts ?? 0)} scripts`;
  return reputationClean(report);
}

function reputationClean(report: Report): string {
  const parts = ['Not on any list'];
  const p = report.listing?.publisher;
  if (p?.trader) parts.push('trader');
  if (p?.email) parts.push('own-domain email');
  if (report.listing?.hasPrivacyPolicy) parts.push('privacy policy');
  return parts.join(', ');
}

/** Evidence lines for an open row: where each finding came from, then checks that could not run. */
export function axisNotes(axis: Axis): string[] {
  const notes = axis.findings.filter((f) => f.where.length > 0).map((f) => `${f.label}: ${f.where.join(', ')}`);
  return [...notes, ...axis.gaps];
}

/** The short summary saved with a library entry. */
export function reportSummary(report: Report): string {
  return report.hardFails.length > 0 ? report.hardFails.map((f) => f.label).join(', ') : summaryLine(report);
}

/** A library row's grey line: the summary, then the version. */
export function entryLine(e: Entry): string {
  return e.summary ? `${e.summary} · v${e.version}` : `v${e.version}`;
}

/** "All sites, Cookies, +6 more". */
export function firstTwo(labels: string[]): string {
  const head = labels.slice(0, 2).join(', ');
  return labels.length > 2 ? `${head}, +${labels.length - 2} more` : head;
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** "Three extensions, kept only in this browser." */
export function libraryCount(count: number, keep: boolean): string {
  const n = `${WORDS[count] ?? thousands(count)} ${count === 1 ? 'extension' : 'extensions'}`;
  return keep ? `${n}, kept only in this browser.` : `${n}, kept in this tab only.`;
}

/** After an update check: "Two changed since you saved them. One could not be checked." */
export function updateCount(n: { changed: number; unsaved: number; failed: number }): string {
  const word = (count: number) => WORDS[count] ?? thousands(count);
  const parts: string[] = [];
  if (n.changed > 0) parts.push(`${word(n.changed)} changed since you saved ${n.changed === 1 ? 'it' : 'them'}.`);
  if (n.unsaved > 0) parts.push(`${word(n.unsaved)} ${n.unsaved === 1 ? 'has' : 'have'} no earlier details to compare.`);
  if (n.failed > 0) parts.push(`${word(n.failed)} could not be checked.`);
  return parts.length > 0 ? parts.join(' ') : 'Nothing changed.';
}

export const STORAGE_ERROR: Record<'full' | 'blocked', string> = {
  full: 'This browser has no room left for the library. Save it as JSON, then remove some extensions.',
  blocked: 'This browser is blocking storage.',
};
