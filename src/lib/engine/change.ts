// Compares a saved version with the current one and scores what is new. Removals never score.

import { domainOf } from './domains';
import { unique } from './helpers';
import { emailDomain } from './listing';
import { CHANGE_RULES, FREE_EMAIL_DOMAINS, HARD_FAILS, LISTING_RULES, tierFor } from './rules';
import type { Snapshot } from './snapshot';
import { contacts, MAX_LIST } from './snapshot';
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

const SAME_SCRIPTS = 'Scripts are the same';
/** Ends a gap about a contact detail that was there before. Unlike a check that did not run, it can be seen and saved. */
export const NOT_SHOWN = 'is no longer shown';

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
    hardFails: unique([...before.hardFails, ...now.hardFails]),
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
  const add = (rule: keyof typeof CHANGE_RULES, ...where: string[]): void => {
    findings.push({ rule, points: CHANGE_RULES[rule].points, label: CHANGE_RULES[rule].label, where });
  };

  // Rules the extension did not trip before, or trips harder.
  const old = grouped(before);
  let laterRules = false;
  for (const [group, { points, rule }] of grouped(now)) {
    if (LISTING_RULES.has(rule) && !before.listing) continue;
    if ((RULE_SINCE[rule] ?? 0) > before.rulesVersion) {
      laterRules = true;
      continue;
    }
    const earlier = old.get(group);
    const more = points - (earlier?.points ?? 0);
    // A finding both versions have can only move by points changing in the rules, unless its rule moved too.
    const rulesMoved = earlier?.rule === rule && before.rulesVersion !== now.rulesVersion;
    if (more > 0 && !rulesMoved) findings.push({ rule, points: more, label: labels.get(rule) ?? rule, where: [] });
  }
  if (laterRules) notes.push('Some rules are newer than the saved version and were left out');

  const fails = now.hardFails.filter((f) => !before.hardFails.includes(f));
  if (fails.length > 0) add('hardFail', ...fails.map((f) => (HARD_FAILS as Record<string, { label: string }>)[f]?.label ?? f));

  const newCode = before.scriptsHash !== now.scriptsHash;
  const [a, b] = [before.listing, now.listing];
  if (a && b) {
    const moved = (key: 'website' | 'privacyPolicy'): string | null => {
      const [from, to] = [domainOf(a[key]), domainOf(b[key])];
      return from && to && from !== to ? `${from} to ${to}` : null;
    };
    const renamed = differs(a.publisher, b.publisher);
    const newEmail = emailMoved(a.email, b.email);
    const website = moved('website');
    const policy = moved('privacyPolicy');
    if (renamed) add('publisherRenamed', `${a.publisher} to ${b.publisher}`);
    if (newEmail) add('emailMoved', `${a.email} to ${b.email}`);
    else if (differs(a.email, b.email)) notes.push(`Contact email is now ${b.email}`);
    if (newCode && (renamed || newEmail || website)) add('codeAfterPublisher');
    if (website) add('websiteMoved', website);
    if (policy) add('policyMoved', policy);
    for (const [key, name] of Object.entries(CONTACT_NAMES) as [keyof typeof CONTACT_NAMES, string][]) {
      if (a[key] && !b[key]) gaps.push(`${name} ${NOT_SHOWN}`);
    }
  } else if (a && !now.findings.some(([rule]) => rule === 'gone')) gaps.push('Store listing did not load');
  else if (b) gaps.push('No earlier listing saved');

  const added = (key: 'domains' | 'hosts' | 'optionalHosts', name: string): string[] => {
    if (before.cut[key] === now.cut[key]) return now[key].filter((x) => !before[key].includes(x));
    gaps.push(`Too many ${name} to compare`);
    return [];
  };
  const domains = added('domains', 'domains');
  if (domains.length > 0) add('newDomains', ...domains);
  // More sites that reach further already scored above.
  const everywhere = before.hosts.includes('*') || now.hosts.includes('*');
  const hosts = everywhere ? [] : added('hosts', 'sites');
  if (hosts.length > 0 && !findings.some((f) => groupOf(f.rule) === 'host')) add('newSites', ...hosts);
  // Sites it can ask for later score only when they are every site. A new one is still worth a note.
  const later = everywhere || before.optionalHosts.includes('*') ? [] : added('optionalHosts', 'optional sites').filter((h) => h !== '*' && !before.hosts.includes(h));
  if (later.length > 0) notes.push(`Can now ask for ${later.join(', ')}`);
  const grew = now.scriptBytes - before.scriptBytes;
  if (grew >= before.scriptBytes / 2 && grew >= 100 * 1024) add('codeGrew', `${kb(before.scriptBytes)} to ${kb(now.scriptBytes)}`);
  if (differs(before.name, now.name)) add('renamed', `${before.name} to ${now.name}`);

  // Two cut lists say nothing about what was past the cut, unless it is the same package with the same totals.
  const same = !newCode && before.version === now.version && AXES.every((axis) => before.points[axis] === now.points[axis]);
  if (!same && (before.findings.length >= MAX_LIST || now.findings.length >= MAX_LIST)) gaps.push('Too many findings to compare');
  const cut = before.cut.permissions !== now.cut.permissions || before.cut.optional !== now.cut.optional;
  if (cut) gaps.push('Too many permissions to compare');
  const asked = cut ? [] : unique([...before.permissions, ...before.optional]);
  const asks = cut ? [] : [...now.permissions, ...now.optional];
  const unscored = asks.filter((p) => !asked.includes(p) && !labels.has(`perm:${p}`) && !labels.has(`perm:${p}:optional`));
  if (unscored.length > 0) notes.push(`Also asks for ${unscored.join(', ')}`);
  const dropped = asked.filter((p) => !asks.includes(p));
  if (dropped.length > 0) notes.push(`No longer asks for ${dropped.join(', ')}`);
  if (!newCode) notes.push(SAME_SCRIPTS);

  findings.sort((x, y) => y.points - x.points);
  const points = findings.reduce((sum, f) => sum + f.points, 0);
  return { points, tier: tierFor(points), findings, notes, gaps };
}

const AXES = ['reach', 'code', 'reputation'] as const;
const CONTACT_NAMES = { publisher: 'Publisher', email: 'Contact email', website: 'Website', privacyPolicy: 'Privacy policy' };

/** Findings that are the same thing at different strengths: optional and required, some sites and all, old and new copy. */
function groupOf(rule: string): string {
  if (rule.startsWith('host:')) return 'host';
  if (rule.startsWith('lib:')) return rule.replace(/@[^@]*$/, '');
  return rule.replace(/:optional$/, '');
}

/** The strongest finding in each group. */
function grouped(s: Snapshot): Map<string, { rule: string; points: number }> {
  const strongest = new Map<string, { rule: string; points: number }>();
  for (const [rule, points] of s.findings) {
    const group = groupOf(rule);
    if (points > (strongest.get(group)?.points ?? 0)) strongest.set(group, { rule, points });
  }
  return strongest;
}

function differs(a: string | null, b: string | null): boolean {
  const plain = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return a !== null && b !== null && plain(a) !== plain(b);
}

/** A new mailbox at the same company is routine. On a free mail service it is a different person's account. */
function emailMoved(a: string | null, b: string | null): boolean {
  if (a === null || b === null || !differs(a, b)) return false;
  return emailDomain(a) !== emailDomain(b) || FREE_EMAIL_DOMAINS.has(emailDomain(a));
}

function kb(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}
