import { describe, expect, it } from 'vitest';
import { classic, dozedOff, noseDown } from '@/components/LabArt';
import { ATTACKS, checkPackage } from '@/lib/engine/attacks';
import { explain, PERMISSION_RULES } from '@/lib/engine/rules';
import type { Axis, Report } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { afterSaving, canMark, canUpdate, checkEntry, entryOf, fromReport, newLook, savedFails, standingOf, updateLine, updateLook } from './compare';
import { toCsv, toMarkdown, toTxt } from './exports';
import { compact, day, extensions, findingTier, headline, kindStanding, listLine, megabytes, metaLine, standing, summaryLine } from './format';
import type { Look } from './history';
import { addLook, brief, MAX_LOOKS, NO_POINTS } from './history';
import type { Entry } from './list';
import { keyOf, ListFileError, parseListFile, serialise, upsert } from './list';
import { reminderFile } from './reminder';
import { gapsOf, rowsOf } from './rows';

const look = (over: Partial<Look> = {}): Look => ({ date: '2026-11-09', version: '4.9.135', rules: 1, points: NO_POINTS, found: null, notes: [], ...over });
const entry = (over: Partial<Entry>): Entry => ({
  store: 'chrome', id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', name: 'Dark Reader', version: '4.9.135', icon: null,
  summary: 'All axes Low', date: '2026-11-09', rulesVersion: 1, publisher: 'Dark Reader Ltd', baseline: null, history: [look()], ...over,
});

describe('library file', () => {
  it('round-trips through a saved file and replaces an older copy', () => {
    const list = upsert([entry({})], entry({ version: '4.9.136' }));
    expect(list).toHaveLength(1);
    expect(parseListFile(serialise(list))).toEqual(list);
    expect(keyOf(entry({ store: null, id: 'x' }))).toBe('upload:x');
  });

  it('rejects files that are not libraries or hold bad entries', () => {
    expect(() => parseListFile('nope')).toThrow(ListFileError);
    expect(() => parseListFile('{"format":"other","entries":[]}')).toThrow(ListFileError);
    const bad = JSON.parse(serialise([entry({})])) as { entries: Record<string, unknown>[] };
    const first = bad.entries[0];
    if (first) first.icon = 'javascript:alert(1)';
    expect(() => parseListFile(JSON.stringify(bad))).toThrow('Entry 1');
  });

  it('reads version 1 files, which had decisions and no summary', () => {
    const v1 = { format: 'crx-sniffer-list', version: 1, entries: [{ ...entry({}), decision: 'approved', verdict: 'approve', reason: 'Dark mode', summary: undefined }] };
    expect(parseListFile(JSON.stringify(v1))).toEqual([entry({ summary: '' })]);
  });

  it('keeps the details to compare with, and drops bad ones without losing the entry', async () => {
    const { snapshot: baseline } = await checkPackage(ATTACKS.quickLens.update.before);
    const list = [entry({ baseline, history: [look({ points: baseline!.points })] })];
    expect(baseline).not.toBeNull();
    expect(parseListFile(serialise(list))).toEqual(list);
    const bad = serialise(list).replace('"scriptsHash":"', '"scriptsHash":5,"x":"');
    expect(parseListFile(bad)).toEqual([entry({ history: list[0]!.history })]);
  });

  it('starts a history for libraries saved before there was one, and for one that does not read', () => {
    const old = { format: 'crx-sniffer-list', version: 3, entries: [{ ...entry({}), history: undefined }] };
    expect(parseListFile(JSON.stringify(old))).toEqual([entry({})]);
    for (const history of [[], 'x', [look({ version: 'x'.repeat(5000) })], [{ ...look(), points: { reach: '1' } }], [{ ...look(), found: [[1, 2, 3]] }], [null]]) {
      expect(parseListFile(JSON.stringify({ ...old, entries: [{ ...entry({}), history }] }))).toEqual([entry({})]);
    }
  });

  it('keeps the place of an extension that is saved again', () => {
    const list = [entry({ id: 'a' }), entry({ id: 'b' })];
    expect(upsert(list, entry({ id: 'b', version: '5' })).map((e) => [e.id, e.version])).toEqual([['a', '4.9.135'], ['b', '5']]);
    expect(upsert(list, entry({ id: 'c' })).map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('library lines', () => {
  it('counts in words, and says "nothing new" only when every extension was checked', () => {
    expect([extensions(3), extensions(1), extensions(12)]).toEqual(['Three extensions', 'One extension', '12 extensions']);
    const year = new Date().getFullYear();
    expect(headline([`${year}-10-01`, `${year}-10-01`], 0)).toBe('Two changed since Oct 1');
    expect(headline([`${year}-10-01`, `${year}-11-01`], 0)).toBe('Two changed since you last looked');
    expect(headline(['2020-10-01'], 3)).toBe('One changed since Oct 1, 2020');
    expect(headline([], 2)).toBe('Two not compared');
    expect(headline([], 0)).toBe('Nothing new');
  });

  it('puts what changed in a few words', () => {
    const f = (rule: string, label: string, ...where: string[]) => ({ rule, label, where });
    expect(brief([f('perm:x', 'Network rules'), f('newDomains', 'New domains', 'a.com', 'b.com')])).toBe('Network rules, 2 new domains');
    expect(brief([f('hardFail', 'New hard fail', 'On a known-malware list')])).toBe('On a known-malware list');
    expect(brief(['A', 'B', 'C', 'D'].map((label) => f('perm:x', label)))).toBe('A, B and 2 more');
  });

  it('gives each finding the tier its points would earn on its axis', () => {
    expect(findingTier(61, 'reach')).toBeNull();
    expect([9, 10, 25, 50].map((p) => findingTier(p, 'code'))).toEqual(['low', 'medium', 'high', 'critical']);
    expect(findingTier(0, 'reputation')).toBeNull();
  });
});

describe('update check', async () => {
  const { before, after } = ATTACKS.quickLens.update;
  const old: Report = { ...(await checkPackage(before)), store: 'chrome', id: 'a'.repeat(32) };
  const now: Report = { ...(await checkPackage({ ...after, manifest: { ...after.manifest, version: '2' } })), store: 'chrome', id: 'a'.repeat(32) };
  const saved = entryOf(old, null)!;
  const same = (over: object = {}): UpdateResult => ({ status: 'same', listing: old.listing, findings: old.axes.reputation.findings, hardFails: [], gaps: [], ...over });

  it('says so when nothing changed, without fetching the report', async () => {
    const asked: boolean[] = [];
    expect(await checkEntry(saved, async (full) => (asked.push(full), same()))).toEqual({ kind: 'same' });
    expect(asked).toEqual([false]);
  });

  it('scores a new version and names both', async () => {
    const u = await checkEntry(saved, async () => ({ status: 'report', report: now }));
    if (u.kind !== 'changed') throw new Error(u.kind);
    expect(u).toMatchObject({ version: '2', change: { points: 110, tier: 'critical' } });
    expect(standingOf(u)).toBe('news');
    expect(updateLine(u, saved)).toMatch(/ and \d more$/);
    expect(updateLook(u, saved)).toMatchObject({ version: '2', points: now.snapshot!.points });
    expect(updateLook(u, saved)?.found?.reduce((sum, [points]) => sum + points, 0)).toBe(110);
  });

  it('fetches the full report when only the listing changed, and copes without it', async () => {
    const sold = { ...old, listing: now.listing, snapshot: { ...old.snapshot!, listing: now.snapshot!.listing } };
    const news = same({ listing: now.listing });
    expect(await checkEntry(saved, async (full) => (full ? { status: 'report', report: sold } : news))).toMatchObject({ kind: 'changed', version: '1', change: { points: 25 }, report: sold });
    expect(await checkEntry(saved, async (full) => (full ? Promise.reject(new Error('x')) : news))).toMatchObject({ kind: 'changed', change: { points: 25 }, report: null });
  });

  it('never reads a check that did not run as unchanged', async () => {
    const failed = 'Store listing did not load: x';
    expect(await checkEntry(saved, async () => same({ listing: null, findings: [], gaps: [failed] }))).toEqual({ kind: 'failed', reason: failed });
    expect(await checkEntry(saved, async () => same({ gaps: ['Malware list did not load'] }))).toMatchObject({ kind: 'failed' });
    expect(await checkEntry(saved, async () => Promise.reject(new Error('down')))).toEqual({ kind: 'failed', reason: 'down' });
    expect(await checkEntry({ ...saved, store: null }, async () => same())).toMatchObject({ kind: 'failed' });
    expect(await checkEntry({ ...saved, baseline: null }, async () => same())).toMatchObject({ kind: 'unsaved', alert: null });
  });

  it('keeps a red flag on a new version that could not be read', async () => {
    const unreadable = (hardFails: Report['hardFails']): UpdateResult => ({ status: 'report', report: { ...old, package: null, snapshot: null, hardFails } });
    const flag = { rule: 'malware', label: 'On a known-malware list', detail: '' };
    const u = await checkEntry(saved, async () => unreadable([flag]));
    expect(u).toMatchObject({ kind: 'changed', version: '1', change: { findings: [{ rule: 'hardFail', where: [flag.label] }], gaps: ['The new version could not be read'] } });
    expect(await checkEntry({ ...saved, baseline: null }, async () => unreadable([flag]))).toMatchObject({ kind: 'unsaved', alert: flag.label });
    expect(await checkEntry(saved, async () => unreadable([]))).toEqual({ kind: 'failed', reason: 'The new version could not be read' });
  });

  it('shows an extension that left the store, with details saved or not', async () => {
    const gone = same({ status: 'gone', listing: null, findings: [{ rule: 'gone', points: 30, label: 'Gone from the store', where: [] }] });
    expect(await checkEntry(saved, async () => gone)).toMatchObject({ kind: 'changed', version: null, change: { points: 30, tier: 'high' } });
    expect(await checkEntry({ ...saved, baseline: null }, async () => gone)).toMatchObject({ kind: 'unsaved', alert: 'Gone from the store' });
  });

  it('adds a line to the history for each version seen, and none for the same one', () => {
    expect(saved.history).toMatchObject([{ version: '1', found: null, points: old.snapshot!.points }]);
    expect(newLook(saved, old)).toBeNull();
    expect(entryOf(old, null, saved)?.history).toEqual(saved.history);
    const next = entryOf(now, null, saved)!;
    expect(next.history).toEqual([newLook(saved, now), ...saved.history]);
    expect(next.history[0]).toMatchObject({ version: '2', points: now.snapshot!.points });
    expect(parseListFile(serialise([next]))).toEqual([next]);
  });

  it('says so in the history when there was nothing to compare with', () => {
    const blank = { ...saved, baseline: null };
    expect(newLook(blank, now)).toMatchObject({ version: '2', found: null, notes: [expect.stringMatching(/^No earlier details saved/), 'Strips page security headers'] });
    expect(entryOf(old, null, blank)?.history).toEqual(saved.history);
  });

  const gappy = (report: Report, gap: string): Report => ({ ...report, axes: { ...report.axes, reputation: { ...report.axes.reputation, gaps: [gap] } } });
  const listDown = 'Malware list did not load';

  it('keeps what did not run in the history and does not call it nothing new', async () => {
    const report = gappy(now, listDown);
    expect(updateLook(fromReport(saved, report), saved)?.notes).toContain(listDown);
    expect(entryOf(report, null, saved)?.history[0]?.notes).toContain(listDown);
    expect(afterSaving(report, saved)).toEqual({ kind: 'failed', reason: listDown });
    expect(afterSaving(now, saved)).toEqual({ kind: 'same' });
    expect(afterSaving({ ...now, uploaded: true }, saved)).toBeNull();
    // The same version with the malware list missing is not the same answer.
    const u = fromReport(saved, gappy(old, listDown));
    expect([standingOf(u), updateLine(u, saved), canMark(u, saved), updateLook(u, saved)]).toEqual(['unknown', listDown, false, null]);
  });

  it('names a script that cannot be read only when the code is new', () => {
    const unread = (report: Report): Report => ({ ...report, axes: { ...report.axes, code: { ...report.axes.code, gaps: ['1 script could not be read: a.js'] } } });
    expect(fromReport(saved, unread(old))).toEqual({ kind: 'same' });
    expect(standingOf(fromReport({ ...saved, baseline: { ...saved.baseline!, scriptsHash: 'x' } }, unread(old)))).toBe('unknown');
  });

  it('names every check that did not run on a new version, even with the same scripts', () => {
    const next = (gap: string): Report => ({ ...old, package: { ...old.package!, version: '2' }, axes: { ...old.axes, code: { ...old.axes.code, gaps: [gap] } } });
    for (const gap of ['Library check did not run', '1 rule file could not be read: rules.json']) {
      const u = fromReport(saved, next(gap));
      expect([standingOf(u), updateLine(u, saved), updateLook(u, saved)?.notes.includes(gap)]).toEqual(['unknown', gap, true]);
      expect(afterSaving(next(gap), saved)).toEqual({ kind: 'failed', reason: gap });
    }
    expect(standingOf(fromReport(saved, next('2 scripts could not be read: a.js, b.js')))).toBe('quiet');
  });

  it('lets a contact detail that is gone be marked as seen', () => {
    const before = { ...saved, baseline: { ...saved.baseline!, listing: { publisher: 'P', email: 'a@b.com', website: null, privacyPolicy: null } } };
    const report: Report = { ...old, snapshot: { ...old.snapshot!, listing: { ...before.baseline.listing, email: null } } };
    const u = fromReport(before, report);
    expect([standingOf(u), updateLine(u, before), canMark(u, before)]).toEqual(['unknown', 'Contact email is no longer shown', true]);
    const after = entryOf(report, null, before)!;
    expect(after.history[0]?.notes).toContain('Contact email is no longer shown');
    expect(fromReport(after, report)).toEqual({ kind: 'same' });
  });

  it('keeps a red flag in view once it is saved', () => {
    const flagged: Report = { ...old, hardFails: [{ rule: 'malware', label: 'On a known-malware list', detail: '' }], snapshot: { ...old.snapshot!, hardFails: ['malware'] } };
    const entry = entryOf(flagged, null)!;
    expect(savedFails(entry)).toEqual(['On a known-malware list']);
    expect(entry.history[0]?.notes).toContain('On a known-malware list');
  });

  it('offers to mark only what would save something', async () => {
    expect(canMark(fromReport(saved, now), saved)).toBe(true);
    expect(canMark(await checkEntry(saved, async () => same({ status: 'gone', listing: null, findings: [{ rule: 'gone', points: 30, label: 'Gone', where: [] }] })), saved)).toBe(false);
  });

  it('shows a version once when saving only fills in what was missing', () => {
    const blank = { ...saved, baseline: null };
    expect(canUpdate(blank, old)).toBe(true);
    expect(newLook(blank, old)).toBeNull();
  });

  it('keeps the newest looks and the first one', () => {
    let history: Look[] = [look({ version: 'first' })];
    for (let n = 0; n < MAX_LOOKS + 5; n++) history = addLook(look({ version: String(n) }), history);
    expect(history).toHaveLength(MAX_LOOKS);
    expect([history[0]?.version, history.at(-1)?.version]).toEqual([String(MAX_LOOKS + 4), 'first']);
  });

  it('never files a comparison that did not finish under nothing to report', () => {
    const change = { points: 0, tier: 'low' as const, findings: [], notes: [], gaps: ['Store listing did not load'] };
    const u = { kind: 'changed' as const, version: '2', change, report: null };
    expect([standingOf(u), updateLine(u, saved)]).toEqual(['unknown', 'Store listing did not load']);
    const quiet = { ...u, change: { ...change, gaps: [] } };
    expect([standingOf(quiet), updateLine(quiet, saved)]).toEqual(['quiet', 'New version']);
  });

  it('offers to save again only when there is something new, and keeps a listing that did not load', () => {
    expect([canUpdate(saved, old), canUpdate(saved, now), canUpdate({ ...saved, baseline: null }, old)]).toEqual([false, true, true]);
    const blind: Report = { ...now, listing: null, snapshot: { ...now.snapshot!, listing: null } };
    expect(entryOf(blind, null, saved)?.baseline?.listing).toEqual(saved.baseline?.listing);
  });
});

describe('library exports', () => {
  const list = [entry({}), entry({ store: 'firefox', id: 'addon@darkreader.org', name: '=HYPERLINK("x") | "quoted"', publisher: null })];

  it('writes CSV a spreadsheet opens safely', () => {
    const lines = toCsv(list).replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('"Name","Store","ID","Version","Publisher","Summary","Added","Last seen","Store link"');
    expect(lines[1]).toBe(
      '"Dark Reader","Chrome","eimadpbcbfnmbkopoojfekhnkhdbieeh","4.9.135","Dark Reader Ltd","All axes Low","2026-11-09","2026-11-09","https://chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh"',
    );
    expect(lines[2]).toMatch(/^"'=HYPERLINK\(""x""\) \| ""quoted""","Firefox"/);
  });

  it('writes one ID per line and a Markdown table', () => {
    expect(toTxt(list)).toBe('eimadpbcbfnmbkopoojfekhnkhdbieeh\naddon@darkreader.org\n');
    expect(toTxt([])).toBe('');
    const md = toMarkdown(list).split('\n');
    expect(md[2]).toBe('| [Dark Reader](https://chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh) | Chrome | 4.9.135 | `eimadpbcbfnmbkopoojfekhnkhdbieeh` | All axes Low |');
    expect(md[3]).toContain('\| "quoted"');
  });
});

describe('reminder', () => {
  it('repeats from next month, on a day every month has', () => {
    const file = reminderFile(3, 'https://crxsniffer.com', new Date(2026, 11, 31, 12));
    expect(file.split('\r\n')).toEqual(expect.arrayContaining(['BEGIN:VCALENDAR', 'DTSTART;VALUE=DATE:20270328', 'RRULE:FREQ=MONTHLY;INTERVAL=3', 'END:VCALENDAR']));
    expect(file).toMatch(/\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
  });
});

describe('lab art', () => {
  it('keeps the drawings intact', () => {
    for (const [art, lines] of [[classic, 30], [noseDown, 18], [dozedOff, 20]] as const) {
      expect(art).toMatch(/^[ ░▒▓█\n]+$/);
      expect(art.split('\n')).toHaveLength(lines);
    }
  });
});

describe('format', () => {
  const axis = (over: Partial<Axis>): Axis => ({ name: 'code', status: 'scored', points: 0, tier: 'low', share: 0, findings: [], gaps: [], ...over });
  const report = {
    store: 'chrome', hardFails: [], analysedAt: '2026-11-09T12:00:00Z',
    package: { name: 'Dark Reader', description: 'Dark mode for every website.', version: '4.9.135', manifestVersion: 3, bytes: 858_730, files: 90, scripts: 9, icon: null },
    listing: { publisher: { name: 'x', website: 'w', email: 'a@b.org', trader: true }, hasPrivacyPolicy: true },
  } as unknown as Report;

  it('writes the meta line and numbers', () => {
    expect(metaLine(report)).toMatch(/^Chrome Web Store, version 4\.9\.135, checked Nov (9|10), 2026$/);
    expect(metaLine({ ...report, store: null, package: null })).toMatch(/^Your file, checked /);
    expect([compact(13_300), compact(1_200_000), compact(950)]).toEqual(['13.3K', '1.2M', '950']);
    expect([day('2026-11-06'), day('2026-11-06', true)]).toEqual(['Nov 6, 2026', 'Nov 6']);
    expect(megabytes(19.04 * 1024 * 1024)).toBe('19.0 MB');
  });

  it('sums a report up in one line and always names a check that did not finish', () => {
    const line = (code: Partial<Axis>, reputation: Partial<Axis> = {}, reach: Partial<Axis> = {}) =>
      summaryLine({ ...report, axes: { reach: axis({ name: 'reach', tier: null, share: 98, ...reach }), code: axis(code), reputation: axis({ name: 'reputation', ...reputation }) } } as unknown as Report);
    expect(line({})).toBe('Wide reach, no warning signs');
    expect(line({ tier: 'high' }, { tier: 'medium' }, { share: 45 })).toBe('Typical reach, Code High, Reputation Medium');
    expect(line({ status: 'partial' }, {}, { share: 4 })).toBe('Narrow reach, Code partly analysed');
    expect(line({}, { status: 'not-analysed', tier: null, share: null })).toBe('Wide reach, Reputation not analysed');
    expect(line({}, {}, { status: 'partial' })).toBe('Wide reach, unknown permission, no warning signs');
  });

  it('says where reach stands among its kind, or nothing', () => {
    const among = (name: string, points: number) => kindStanding({ ...report, package: { ...report.package, name, description: '' }, axes: { reach: axis({ name: 'reach', points }) } } as unknown as Report);
    expect(among('Some Password Manager', 10_000)).toMatch(/^More points than all \d+ password managers$/);
    expect(among('Some Password Manager', 60)).toMatch(/^More points than \d+ of \d+ password managers$/);
    expect(among('Some Password Manager', -1)).toMatch(/^Fewer points than all \d+ password managers$/);
    expect(among('Something else', 60)).toBeNull();
    expect(kindStanding({ ...report, package: null, axes: { reach: axis({ name: 'reach' }) } } as unknown as Report)).toBeNull();
  });

  it('says where points stand, and never that more than none have fewer', () => {
    expect(standing('code', 0)).toMatch(/^Same as \d+% of [\d,]+ popular extensions$/);
    expect(standing('code', 60)).toMatch(/^More points than \d+% of /);
  });

  it('never reads a malware list that did not load as clean', () => {
    const on = (reputation: Partial<Axis>) => listLine({ ...report, axes: { reputation: axis({ name: 'reputation', ...reputation }) } } as unknown as Report);
    expect(on({})).toBe('Not on any');
    expect(on({ status: 'partial', gaps: ['Malware list did not load'] })).toBe('Not analysed');
    expect(on({ findings: [{ rule: 'listed-removed', points: 60, label: 'Once removed from the store', where: [] }] })).toBe('Once removed from the store');
  });
});

describe('findings table', async () => {
  const report = await checkPackage(ATTACKS.quickLens.update.after);

  it('lists hard fails first, then every finding by points, with the code behind it', () => {
    const rows = rowsOf(report);
    const { reach, code, reputation } = report.axes;
    expect(rows).toHaveLength(report.hardFails.length + reach.findings.length + code.findings.length + reputation.findings.length);
    const points = rows.map((r) => r.points ?? Infinity);
    expect(points).toEqual([...points].sort((a, b) => b - a));
    const sites = rows.find((r) => r.rule === 'host:all');
    expect(sites?.where).toMatch(/^manifest\.json:\d+$/);
    expect(sites?.excerpts[0]?.lines.join('\n')).toContain('<all_urls>');
  });

  it('names the place of findings that have no code, and keeps every gap', () => {
    const f = (rule: string, where: string[] = []) => ({ rule, points: 5, label: rule, where });
    const axes = { ...report.axes, reach: { ...report.axes.reach, findings: [] }, code: { ...report.axes.code, findings: [f('binary', ['lib/a.wasm']), f('lib:x', ['CVE-1: bad thing', 'js/x.min.js'])], gaps: ['a', 'b'] }, reputation: { ...report.axes.reputation, findings: [f('no-website'), f('listed-removed')], gaps: ['b'] } };
    const other: Report = { ...report, hardFails: [], code: {}, axes };
    expect(rowsOf(other).map((r) => r.where)).toEqual(['a.wasm', 'x.min.js', 'Store listing', 'Malware list']);
    expect(gapsOf(other)).toEqual(['a', 'b']);
  });

  it('explains every permission that scores', () => {
    expect(Object.keys(PERMISSION_RULES).filter((name) => !explain(`perm:${name}`))).toEqual([]);
  });
});
