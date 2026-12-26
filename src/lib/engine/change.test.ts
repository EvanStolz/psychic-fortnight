import { describe, expect, it } from 'vitest';
import { compare, compareStore, isQuiet } from './change';
import type { Snapshot } from './snapshot';
import { MAX_LIST } from './snapshot';
import type { Listing } from './types';

const base: Snapshot = {
  v: 1, rulesVersion: 3, name: 'T', version: '1', permissions: ['storage'], optional: [], hosts: ['a.example'], optionalHosts: [],
  points: { reach: 5, code: 0, reputation: 0 }, findings: [['host:some', 5]], hardFails: [], domains: ['a.example'], libraries: [], scriptBytes: 200 * 1024, scriptsHash: 'one',
  listing: { publisher: 'Co', email: 'help@co.example', website: 'https://co.example', privacyPolicy: 'https://co.example/privacy' }, cut: {},
};
const labels = new Map([['perm:tabs', 'Tabs'], ['perm:cookies', 'Cookies']]);
const listing = (over: Partial<NonNullable<Snapshot['listing']>>) => ({ listing: { ...base.listing!, ...over } });
const change = (now: Partial<Snapshot>, before: Partial<Snapshot> = {}) => compare({ ...base, ...before }, { ...base, version: '2', ...now }, labels);
const rules = (now: Partial<Snapshot>, before?: Partial<Snapshot>) => change(now, before).findings.map((f) => [f.rule, f.points]);
const withFindings = (...f: [string, number][]) => ({ findings: [...base.findings, ...f] });

describe('what could be missed', () => {
  it('names a site it can newly ask for, unless it had it already', () => {
    expect(change({ optionalHosts: ['bank.example'] })).toMatchObject({ points: 0, notes: ['Can now ask for bank.example', 'Scripts are the same'] });
    expect(change({ optionalHosts: ['a.example', '*'] }).notes).toEqual(['Scripts are the same']);
    expect(change({ optionalHosts: ['bank.example'] }, { hosts: ['*'] }).notes).toEqual(['Scripts are the same']);
    expect(change({ optionalHosts: ['bank.example'] }, { optionalHosts: ['*'] })).toMatchObject({ notes: ['Scripts are the same'], gaps: [] });
  });

  it('says so when a list was cut before the end', () => {
    const cut = (key: 'permissions' | 'optional' | 'hosts' | 'optionalHosts' | 'domains') => change({ cut: { [key]: 'two' } }, { cut: { [key]: 'one' } }).gaps;
    expect(cut('permissions')).toEqual(['Too many permissions to compare']);
    expect(cut('optional')).toEqual(['Too many permissions to compare']);
    expect(cut('optionalHosts')).toEqual(['Too many optional sites to compare']);
    expect(cut('hosts')).toEqual(['Too many sites to compare']);
    expect(cut('domains')).toEqual(['Too many domains to compare']);
    expect(change({ findings: Array.from({ length: MAX_LIST }, (_, i) => [`lib:x${i}`, 0]) }).gaps).toEqual(['Too many findings to compare']);
  });

  it('knows a package with a great many findings when nothing about it moved', () => {
    const many: Partial<Snapshot> = { version: '1', findings: Array.from({ length: MAX_LIST }, (_, i) => [`lib:x${i}`, 0]) };
    expect(isQuiet(change(many, many))).toBe(true);
    for (const moved of [{ version: '2' }, { scriptsHash: 'two' }, { points: { ...base.points, code: 5 } }]) expect(change({ ...many, ...moved }, many).gaps).toEqual(['Too many findings to compare']);
  });
});

describe('what scores', () => {
  it('gives nothing for a routine fix', () => {
    expect(change({ scriptsHash: 'two' })).toEqual({ points: 0, tier: 'low', findings: [], notes: [], gaps: [] });
  });

  it('scores a new finding by its own points, and only the increase when one grows', () => {
    expect(change(withFindings(['perm:tabs', 5])).findings).toEqual([{ rule: 'perm:tabs', points: 5, label: 'Tabs', where: [] }]);
    expect(rules({ findings: [['host:all', 30]] })).toEqual([['host:all', 25]]);
    expect(rules(withFindings(['perm:cookies', 15]), withFindings(['perm:cookies:optional', 8]))).toEqual([['perm:cookies', 7]]);
    expect(rules(withFindings(['lib:jquery@3.4.1', 10]), withFindings(['lib:jquery@1.8.3', 5]))).toEqual([['lib:jquery@3.4.1', 5]]);
  });

  it('never scores a removal or a lower finding', () => {
    expect(change({ findings: [], hosts: [], domains: [], permissions: [], hardFails: [] }, { hardFails: ['malware'] })).toMatchObject({ points: 0, notes: ['No longer asks for storage', 'Scripts are the same'] });
    expect(rules(withFindings(['perm:cookies:optional', 8]), withFindings(['perm:cookies', 15]))).toEqual([]);
  });

  it('leaves out a rule newer than the saved version', () => {
    const now = { rulesVersion: 4, ...withFindings(['remote-own', 20]) };
    expect(change(now, { hardFails: ['remote-code'] })).toMatchObject({ points: 0, notes: ['Some rules are newer than the saved version and were left out', 'Scripts are the same'] });
    expect(rules(now, { rulesVersion: 4 })).toEqual([['remote-own', 20]]);
  });

  it('scores new hard fails once', () => {
    expect(change({ hardFails: ['malware', 'remote-code'] }).findings).toEqual([{ rule: 'hardFail', points: 50, label: 'New hard fail', where: ['On a known-malware list', 'Runs code it downloads'] }]);
    expect(rules({ hardFails: ['malware'] }, { hardFails: ['malware'] })).toEqual([]);
  });

  it('scores a new publisher, and new code after one', () => {
    expect(rules(listing({ publisher: 'Other' }))).toEqual([['publisherRenamed', 25]]);
    expect(rules(listing({ publisher: ' co ' }))).toEqual([]);
    expect(rules({ ...listing({ website: 'https://other.example' }), scriptsHash: 'two' })).toEqual([['codeAfterPublisher', 25], ['websiteMoved', 15]]);
    expect(rules(listing({ website: 'https://www.co.example/new', privacyPolicy: 'https://docs.other.example/p' }))).toEqual([['policyMoved', 5]]);
  });

  it('treats a new mailbox as routine at a company but not on a free service', () => {
    expect(change(listing({ email: 'team@co.example' }))).toMatchObject({ points: 0, notes: ['Contact email is now team@co.example', 'Scripts are the same'] });
    expect(rules(listing({ email: 'a@other.example' }))).toEqual([['emailMoved', 25]]);
    expect(rules(listing({ email: 'b@gmail.com' }), listing({ email: 'a@gmail.com' }))).toEqual([['emailMoved', 25]]);
  });

  it('scores new domains, new sites, growth and a new name', () => {
    expect(change({ domains: ['a.example', 'b.example'] }).findings).toEqual([{ rule: 'newDomains', points: 5, label: 'New domains', where: ['b.example'] }]);
    expect(rules({ hosts: ['a.example', 'b.example'] })).toEqual([['newSites', 5]]);
    expect(rules({ hosts: ['*'], findings: [['host:all', 30]] })).toEqual([['host:all', 25]]);
    expect(rules({ scriptBytes: 300 * 1024 })).toEqual([['codeGrew', 5]]);
    expect(rules({ scriptBytes: 90 * 1024 }, { scriptBytes: 1024 })).toEqual([]);
    expect(rules({ name: 'U' })).toEqual([['renamed', 5]]);
  });
});

describe('what cannot be compared', () => {
  it('names a listing that did not load, before or now', () => {
    expect(change({ listing: null })).toMatchObject({ points: 0, gaps: ['Store listing did not load'] });
    expect(change(withFindings(['free-email', 5]), { listing: null })).toMatchObject({ points: 0, gaps: ['No earlier listing saved'] });
    expect(change({ listing: null, ...withFindings(['gone', 30]) })).toMatchObject({ points: 30, gaps: [] });
    expect(change(listing({ email: null })).gaps).toEqual(['Contact email is no longer shown']);
  });

  it('compares lists that were cut short only when they are the same', () => {
    expect(change({ cut: { domains: 'x' }, domains: ['z.example'] }, { cut: { domains: 'y' } })).toMatchObject({ points: 0, gaps: ['Too many domains to compare'] });
    expect(change({ cut: { domains: 'x' } }, { cut: { domains: 'x' } }).gaps).toEqual([]);
  });

  it('ignores points that moved because the rules did', () => {
    expect(rules(withFindings(['perm:cookies', 15]), { rulesVersion: 2, ...withFindings(['perm:cookies', 10]) })).toEqual([]);
  });
});

describe('the same version, asked about again', () => {
  const store = (publisher: Partial<Listing['publisher']> = {}): Listing => ({
    url: 'https://store.example', name: 'T', users: 1, rating: null, ratingCount: null, updated: null, featured: null, privacyPolicy: 'https://co.example/privacy', hasPrivacyPolicy: true,
    publisher: { name: 'Co', email: 'help@co.example', website: 'https://co.example', trader: true, ...publisher },
  });

  it('is quiet when nothing moved', () => {
    expect(isQuiet(compareStore(base, { listing: store(), findings: [], hardFails: [] }))).toBe(true);
  });

  it('shows a sale, a removal and a malware listing before any new code ships', () => {
    expect(compareStore(base, { listing: store({ name: 'Buyer' }), findings: [], hardFails: [] })).toMatchObject({ points: 25, tier: 'high' });
    expect(compareStore(base, { listing: null, findings: [{ rule: 'gone', points: 30, label: 'Gone from the store', where: [] }], hardFails: [] })).toMatchObject({ points: 30, gaps: [], findings: [{ label: 'Gone from the store' }] });
    expect(compareStore(base, { listing: store(), findings: [], hardFails: ['malware'] })).toMatchObject({ points: 50, tier: 'critical' });
  });

  it('is not quiet when the listing could not be read', () => {
    expect(isQuiet(compareStore(base, { listing: null, findings: [], hardFails: [] }))).toBe(false);
  });
});
