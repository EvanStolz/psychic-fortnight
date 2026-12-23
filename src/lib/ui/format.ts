// Turns a report into the short strings the pages show.

import type { ScoredAxis } from '@/lib/engine/axes';
import { kindOf } from '@/lib/engine/kinds';
import { amongKind, PEERS, reachWord, shareBelow, shareEqual } from '@/lib/engine/peers';
import { tierFor } from '@/lib/engine/rules';
import type { Axis, Report, Store, Tier } from '@/lib/engine/types';
import type { Entry } from './list';

export const STORE_NAME: Record<Store, string> = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };
export const STORE_SITE: Record<Store, string> = { chrome: 'Chrome Web Store', edge: 'Edge Add-ons', firefox: 'Firefox Add-ons' };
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

/** The grey line under the title: store, version and when it was checked, by the viewer's own date. */
export function metaLine(report: Report): string {
  const parts = [report.store ? STORE_SITE[report.store] : 'Your file'];
  if (report.package) parts.push(`version ${report.package.version}`);
  return [...parts, `checked ${day(new Date(report.analysedAt).toLocaleDateString('sv'))}`].join(', ');
}

/** Where the points stand among popular extensions. */
export function standing(axis: ScoredAxis, points: number): string {
  const below = shareBelow(axis, points);
  return `${below > 0 ? `More points than ${below}%` : `Same as ${shareEqual(axis, points)}%`} of ${thousands(PEERS.count)} popular extensions`;
}

/** Where its reach stands among popular extensions of its kind. Null when its kind is unknown or has too few. */
export function kindStanding(report: Report): string | null {
  const kind = report.package && kindOf(report.package.name, report.package.description);
  const { points } = report.axes.reach;
  const among = kind && amongKind(kind, points);
  if (!among) return null;
  const { below, same, count } = among;
  if (below === count) return `More points than all ${count} ${kind.label}`;
  if (below > 0) return `More points than ${below} of ${count} ${kind.label}`;
  return same > 0 ? `Same as ${same} of ${count} ${kind.label}, and none have fewer` : `Fewer points than all ${count} ${kind.label}`;
}

/** The report in one line, such as "Wide reach, Code High". A check that did not finish is always named. */
export function summaryLine(report: Report): string {
  return summaryParts(report)
    .map((p) => p.text)
    .join(', ');
}

/** The same line in pieces, with the tier of each warning for its color. */
export function summaryParts(report: Report): { text: string; tier: Tier | null }[] {
  const { reach, code, reputation } = report.axes;
  const plain = (text: string) => ({ text, tier: null });
  const parts = [plain(reach.share === null ? 'Reach not analysed' : `${reachWord(reach.share)} reach`)];
  if (reach.status === 'partial') parts.push(plain('unknown permission'));
  const signs = [code, reputation].flatMap((a) => [
    ...(a.tier && a.tier !== 'low' ? [{ text: `${AXIS_NAME[a.name]} ${TIER_NAME[a.tier]}`, tier: a.tier }] : []),
    ...(a.status === 'not-analysed' ? [plain(`${AXIS_NAME[a.name]} not analysed`)] : a.status === 'partial' ? [plain(`${AXIS_NAME[a.name]} partly analysed`)] : []),
  ]);
  return [...parts, ...(signs.length > 0 ? signs : [plain('no warning signs')])];
}

/** What the malware lists said, for the facts table. */
export function listLine(report: Report): string {
  const listed = report.axes.reputation.findings.find((f) => f.rule.startsWith('listed-'));
  if (report.hardFails.some((f) => f.rule === 'malware')) return 'Listed as harmful';
  if (listed) return listed.label;
  return report.axes.reputation.status === 'not-analysed' || report.axes.reputation.gaps.includes(LIST_GAP) ? 'Not analysed' : 'Not on any';
}

const LIST_GAP = 'Malware list did not load';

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
