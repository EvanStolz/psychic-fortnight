// Compares a saved version with the current one and scores what is new. Removals never score.

import { domainOf } from './domains';
import type { Snapshot } from './snapshot';
import { contacts } from './snapshot';
import { CHANGE_RULES, FREE_EMAIL_DOMAINS, HARD_FAILS, tierFor } from './rules';
import type { Finding, Listing, Report, Tier } from './types';
import { RULES_VERSION } from './types';

export interface Change {
  points: number;
  tier: Tier;
  findings: Finding[];
  /** Differences worth seeing that never score. */
  notes: string[];
  /** What could not be compared. */
  gaps: string[];
}

/** Rules added after snapshots began, by the rules version that brought them. A new rule is not a new behaviour. */
const RULE_SINCE: Record<string, number> = { 'remote-own': 4 };

/** These come from the store listing, so they say nothing when an earlier listing was not saved. */
const LISTING_RULES = new Set(['no-privacy-policy', 'not-trader', 'free-email', 'no-website']);

const SAME_SCRIPTS = 'Scripts are the same';

/** Compares a report with the version saved earlier. Null when the package could not be read. */
export function compareReport(before: Snapshot, report: Report): Change | null {
  if (!report.snapshot) return null;
  return compare(before, report.snapshot, labelsOf(Object.values(report.axes).flatMap((a) => a.findings)));
}

/** The same version as before, with what the store and the malware list say about it now. */
export function compareStore(before: Snapshot, now: { listing: Listing | null; findings: Finding[]; hardFails: string[] }): Change {
  const fresh = new Set(now.findings.map((f) => f.rule));
  const snapshot: Snapshot = {
    ...before,
    rulesVersion: RULES_VERSION,
    listing: now.listing && contacts(now.listing),
    findings: [...before.findings.filter(([rule]) => !fresh.has(rule)), ...now.findings.map((f): [string, number] => [f.rule, f.points])],
    hardFails: [...new Set([...before.hardFails, ...now.hardFails])],
  };
  const change = compare(before, snapshot, labelsOf(now.findings));
  // The package was not read again, so nothing can be said about its scripts.
  return { ...change, notes: change.notes.filter((n) => n !== SAME_SCRIPTS) };
}

/** True when there is nothing to show: no points, nothing worth a note, and every comparison ran. */
export function isQuiet(change: Change): boolean {
  return change.findings.length === 0 && change.gaps.length === 0 && change.notes.every((n) => n === SAME_SCRIPTS);
}

function labelsOf(findings: Finding[]): Map<string, string> {
  return new Map(findings.map((f) => [f.rule, f.label]));
}

/** `labels` names each current finding, as the report does. */
export function compare(before: Snapshot, now: Snapshot, labels: Map<string, string>): Change {
  const findings: Finding[] = [];
  const notes: string[] = [];
  const gaps: string[] = [];
  const add = (rule: keyof typeof CHANGE_RULES, where: string[] = []): void => {
    findings.push({ rule, points: CHANGE_RULES[rule].points, label: CHANGE_RULES[rule].label, where });
  };

  // Rules the extension did not trip before, or trips harder.
  const old = grouped(before);
  let laterRules = false;
  for (const [group, { points, rule }] of grouped(now)) {
    if (LISTING_RULES.has(rule) && !before.listing) continue;
    if ((RULE_SINCE[rule] ?? 0) > before.rulesVersion) laterRules = true;
    else {
      const more = points - (old.get(group)?.points ?? 0);
      // A finding both versions have can only move by points changing in the rules, unless its rule moved too.
      if (more > 0 && !(old.get(group)?.rule === rule && before.rulesVersion !== now.rulesVersion)) findings.push({ rule, points: more, label: labels.get(rule) ?? rule, where: [] });
    }
  }
  if (laterRules) notes.push('Some rules are newer than the saved version and were left out');

  const fails = now.hardFails.filter((f) => !before.hardFails.includes(f));
  if (fails.length > 0) add('hardFail', fails.map((f) => FAIL_LABEL[f] ?? f));

  const code = before.scriptsHash !== now.scriptsHash;
  const a = before.listing;
  const b = now.listing;
  if (a && b) {
    const moved = (key: 'website' | 'privacyPolicy'): string[] | null => {
      const [x, y] = [domainOf(a[key]), domainOf(b[key])];
      return x && y && x !== y ? [`${x} to ${y}`] : null;
    };
    const renamed = differs(a.publisher, b.publisher) ? [`${a.publisher} to ${b.publisher}`] : null;
    const email = emailMoved(a.email, b.email) ? [`${a.email} to ${b.email}`] : null;
    const website = moved('website');
    const policy = moved('privacyPolicy');
    if (renamed) add('publisherRenamed', renamed);
    if (email) add('emailMoved', email);
    else if (differs(a.email, b.email)) notes.push(`Contact email is now ${b.email}`);
    if (code && (renamed || email || website)) add('codeAfterPublisher');
    if (website) add('websiteMoved', website);
    if (policy) add('policyMoved', policy);
    for (const [key, name] of [['publisher', 'Publisher'], ['email', 'Contact email'], ['website', 'Website'], ['privacyPolicy', 'Privacy policy']] as const) {
      if (a[key] && !b[key]) gaps.push(`${name} is no longer shown`);
    }
  } else if (a && !now.findings.some(([rule]) => rule === 'gone')) gaps.push('Store listing did not load');
  else if (b) gaps.push('No earlier listing saved');

  const added = (key: 'domains' | 'hosts', name: string): string[] => {
    if (before.cut[key] !== now.cut[key]) {
      gaps.push(`Too many ${name} to compare`);
      return [];
    }
    return now[key].filter((x) => !before[key].includes(x));
  };
  const domains = added('domains', 'domains');
  if (domains.length > 0) add('newDomains', domains);
  // More sites that reach further already scored above.
  const everywhere = before.hosts.includes('*') || now.hosts.includes('*');
  const hosts = everywhere ? [] : added('hosts', 'sites');
  if (hosts.length > 0 && !findings.some((f) => groupOf(f.rule) === 'host')) add('newSites', hosts);
  if (now.scriptBytes >= before.scriptBytes * 1.5 && now.scriptBytes - before.scriptBytes >= 100 * 1024) add('codeGrew', [`${kb(before.scriptBytes)} to ${kb(now.scriptBytes)}`]);
  if (differs(before.name, now.name)) add('renamed', [`${before.name} to ${now.name}`]);

  const allowed = new Set([...before.permissions, ...before.optional]);
  const quiet = [...now.permissions, ...now.optional].filter((p) => !allowed.has(p) && !labels.has(`perm:${p}`) && !labels.has(`perm:${p}:optional`));
  if (quiet.length > 0) notes.push(`Also asks for ${quiet.join(', ')}`);
  const dropped = [...allowed].filter((p) => !now.permissions.includes(p) && !now.optional.includes(p));
  if (dropped.length > 0) notes.push(`No longer asks for ${dropped.join(', ')}`);
  if (!code) notes.push(SAME_SCRIPTS);

  findings.sort((x, y) => y.points - x.points);
  const points = findings.reduce((sum, f) => sum + f.points, 0);
  return { points, tier: tierFor(points), findings, notes, gaps };
}

const FAIL_LABEL: Record<string, string> = {
  malware: HARD_FAILS.malware,
  'off-store-updates': HARD_FAILS.offStoreUpdates,
  'remote-code': HARD_FAILS.remoteCode,
  'strips-headers': HARD_FAILS.stripsHeaders,
  'obfuscated-network': HARD_FAILS.obfuscatedNetwork,
  signature: HARD_FAILS.signature,
};

/** Findings that are the same thing at different strengths: optional and required, some sites and all, old and new copy. */
function groupOf(rule: string): string {
  if (rule.startsWith('host:')) return 'host';
  if (rule.startsWith('lib:')) return rule.replace(/@[^@]*$/, '');
  return rule.replace(/:optional$/, '');
}

/** The strongest finding in each group. */
function grouped(s: Snapshot): Map<string, { rule: string; points: number }> {
  const out = new Map<string, { rule: string; points: number }>();
  for (const [rule, points] of s.findings) {
    const group = groupOf(rule);
    if (points > (out.get(group)?.points ?? 0)) out.set(group, { rule, points });
  }
  return out;
}

function differs(a: string | null, b: string | null): boolean {
  const plain = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return a !== null && b !== null && plain(a) !== plain(b);
}

/** A new mailbox at the same company is routine. On a free mail service it is a different person's account. */
function emailMoved(a: string | null, b: string | null): boolean {
  if (!differs(a, b)) return false;
  const domain = (s: string | null): string => s?.split('@')[1]?.trim().toLowerCase() ?? '';
  return domain(a) !== domain(b) || FREE_EMAIL_DOMAINS.has(domain(a));
}

function kb(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}
