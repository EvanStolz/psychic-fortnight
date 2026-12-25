import { describe, expect, it } from 'vitest';
import { classic, dozedOff, noseDown } from '@/components/LabArt';
import { ATTACKS, checkPackage } from '@/lib/engine/attacks';
import { explain, PERMISSION_RULES } from '@/lib/engine/rules';
import type { Axis, Report } from '@/lib/engine/types';
import type { UpdateResult } from '@/lib/update';
import { canUpdate, changeRow, checkEntry, entryOf, updateLine } from './compare';
import { toCsv, toMarkdown, toTxt } from './exports';
import { compact, day, entryLine, findingTier, kindStanding, libraryCount, listLine, megabytes, metaLine, standing, summaryLine, updateCount } from './format';
import type { Entry } from './list';
import { keyOf, ListFileError, parseListFile, serialise, upsert } from './list';
import { gapsOf, rowsOf } from './rows';

const entry = (over: Partial<Entry>): Entry => ({
  store: 'chrome', id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', name: 'Dark Reader', version: '4.9.135', icon: null,
  summary: 'All axes Low', date: '2026-11-09', rulesVersion: 1, publisher: 'Dark Reader Ltd', baseline: null, ...over,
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
    const list = [entry({ baseline })];
    expect(baseline).not.toBeNull();
    expect(parseListFile(serialise(list))).toEqual(list);
    const bad = serialise(list).replace('"scriptsHash":"', '"scriptsHash":5,"x":"');
    expect(parseListFile(bad)).toEqual([entry({})]);
  });
});

describe('library lines', () => {
  it('counts extensions in words and builds each row from the engine summary', () => {
    expect(libraryCount(3, true)).toBe('Three extensions, kept only in this browser.');
    expect(libraryCount(1, false)).toBe('One extension, kept in this tab only.');
    expect(libraryCount(12, true)).toMatch(/^12 extensions/);
    expect(libraryCount(0, true)).toMatch(/^No extensions/);
    expect(entryLine(entry({}))).toBe('All axes Low · v4.9.135');
    expect(entryLine(entry({ summary: '' }))).toBe('v4.9.135');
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
    expect(updateLine(u, saved)).toMatch(/, \+\d more$/);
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

  it('fills in the Change row of a report', () => {
    expect(changeRow(saved, now)).toMatchObject({ axis: { status: 'scored', points: 110, tier: 'critical' } });
    expect(changeRow(saved, old).summary).toMatch(/^Same as v1, saved /);
    expect(changeRow({ ...saved, baseline: null }, now)).toMatchObject({ axis: { status: 'not-analysed', tier: null }, summary: 'No earlier details saved' });
  });

  it('offers to save again only when there is something new, and keeps a listing that did not load', () => {
    expect([canUpdate(saved, old), canUpdate(saved, now), canUpdate({ ...saved, baseline: null }, old)]).toEqual([false, true, true]);
    const blind: Report = { ...now, listing: null, snapshot: { ...now.snapshot!, listing: null } };
    expect(entryOf(blind, null, saved)?.baseline?.listing).toEqual(saved.baseline?.listing);
  });

  it('counts the results in words', () => {
    expect(updateCount({ changed: 0, unsaved: 0, failed: 0 })).toBe('Nothing changed.');
    expect(updateCount({ changed: 1, unsaved: 2, failed: 1 })).toBe('One changed since you saved it. Two have no earlier details to compare. One could not be checked.');
  });
});

describe('library exports', () => {
  const list = [entry({}), entry({ store: 'firefox', id: 'addon@darkreader.org', name: '=HYPERLINK("x") | "quoted"', publisher: null })];

  it('writes CSV a spreadsheet opens safely', () => {
    const lines = toCsv(list).replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('"Name","Store","ID","Version","Publisher","Summary","Added","Store link"');
    expect(lines[1]).toBe(
      '"Dark Reader","Chrome","eimadpbcbfnmbkopoojfekhnkhdbieeh","4.9.135","Dark Reader Ltd","All axes Low","2026-11-09","https://chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh"',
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
