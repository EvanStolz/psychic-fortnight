// Scores popular extensions so a report can say how one compares with the rest. Nothing downloaded is run or kept.
//
//   node scripts/peers.mjs list              finds popular extensions in the Chrome and Firefox stores
//   node scripts/peers.mjs score 0/4         scores one share of them; run 0/4 to 3/4 side by side
//   node scripts/peers.mjs save              writes the points the app compares with, and the totals on the Proof page
//
// Results go to .cache/peers, one JSON line per extension, so a stopped run carries on where it left off.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { kindOf, MIN_KIND } from '../src/lib/engine/kinds.ts';
import { RULES_VERSION } from '../src/lib/engine/types.ts';

/** How many of the most used Chrome extensions the Proof page names. */
const NAMED = 15;
/** Chrome extensions need this many users to count as popular. */
const MIN_USERS = 100_000;
/** How many of each store's most used extensions reports compare with. */
const KEEP = { chrome: 750, firefox: 250 };
/** Spares, since a few are always too large or cannot be read. */
const FIREFOX = KEEP.firefox + 20;
/** The store has no list by users, and its pages leave out many big names. One "id name" per line. */
const KNOWN = new URL('known.txt', import.meta.url);
const DIR = fileURLToPath(new URL('../.cache/peers/', import.meta.url));
const LIST = `${DIR}list.json`;
const AGENT = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' };
const CATEGORIES = [
  '', 'category/extensions',
  ...['communication', 'developer', 'education', 'tools', 'workflow'].map((c) => `category/extensions/productivity/${c}`),
  ...['art', 'entertainment', 'games', 'household', 'fun', 'news', 'shopping', 'social', 'travel', 'well_being'].map((c) => `category/extensions/lifestyle/${c}`),
  ...['accessibility', 'functionality', 'privacy'].map((c) => `category/extensions/make_chrome_yours/${c}`),
];

mkdirSync(DIR, { recursive: true });
const [command, share = '0/1'] = process.argv.slice(2);
if (command === 'list') await list();
else if (command === 'score') await score(...share.split('/').map(Number));
else if (command === 'save') save();
else console.log('Use "list", "score 0/4" or "save".');

async function list() {
  const chrome = new Set();
  for (const path of CATEGORIES) {
    const res = await fetch(`https://chromewebstore.google.com/${path}`, { headers: AGENT });
    if (!res.ok) continue;
    for (const m of (await res.text()).matchAll(/detail\/[^/"]+\/([a-p]{32})/g)) chrome.add(m[1]);
    await new Promise((r) => setTimeout(r, 300));
  }
  const shown = chrome.size;
  for (const line of readFileSync(KNOWN, 'utf8').split('\n').filter(Boolean)) chrome.add(line.slice(0, 32));
  const firefox = [];
  for (let page = 1; firefox.length < FIREFOX; page++) {
    const res = await fetch(`https://addons.mozilla.org/api/v5/addons/search/?app=firefox&type=extension&sort=users&page_size=50&page=${page}`);
    firefox.push(...(await res.json()).results.map((r) => r.guid));
  }
  firefox.length = FIREFOX;
  const all = [...[...chrome].map((id) => ['chrome', id]), ...firefox.map((id) => ['firefox', id])];
  writeFileSync(LIST, JSON.stringify(all));
  console.log(`${chrome.size} Chrome (${shown} from the store's pages), ${firefox.length} Firefox`);
}

function save() {
  const all = readdirSync(DIR)
    .filter((f) => f.startsWith('scores-'))
    .flatMap((f) => readFileSync(DIR + f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
    .filter((x) => x.axes);
  const scored = Object.entries(KEEP).flatMap(([store, n]) => all.filter((x) => x.store === store).sort((a, b) => b.users - a.users).slice(0, n));
  // [points, how many extensions have them], lowest first.
  const counts = (axis, from = scored) => {
    const by = new Map();
    for (const x of from) by.set(x.axes[axis].points, (by.get(x.axes[axis].points) ?? 0) + 1);
    return [...by].sort((a, b) => a[0] - b[0]);
  };
  const kinds = {};
  for (const x of scored) {
    const id = kindOf(x.name, x.description)?.id;
    // One that is in both stores counts once.
    if (id && !kinds[id]?.some((y) => y.store !== x.store && title(y.name) === title(x.name))) (kinds[id] ??= []).push(x);
  }
  const byKind = Object.fromEntries(Object.entries(kinds).filter(([, of]) => of.length >= MIN_KIND).sort().map(([id, of]) => [id, counts('reach', of)]));
  const data = { date: new Date().toLocaleDateString('sv'), count: scored.length, reach: counts('reach'), code: counts('code'), reputation: counts('reputation'), kinds: byKind };
  writeFileSync(new URL('../src/lib/engine/peers.json', import.meta.url), `${JSON.stringify(data)}\n`);

  const fails = {};
  for (const x of scored) for (const [rule] of x.hardFails) fails[rule] = (fails[rule] ?? 0) + 1;
  const times = scored.map((x) => x.ms).sort((a, b) => a - b);
  const top = scored.filter((x) => x.store === 'chrome').sort((a, b) => b.users - a.users || a.name.localeCompare(b.name)).slice(0, NAMED);
  const proof = {
    rulesVersion: RULES_VERSION,
    date: data.date,
    count: scored.length,
    complete: scored.filter((x) => Object.values(x.axes).every((a) => a.gaps.length === 0)).length,
    hardFailed: scored.filter((x) => x.hardFails.length > 0).length,
    hardFails: fails,
    medianMs: times[times.length >> 1],
    mostUsed: top.map((x) => ({ id: x.id, name: title(x.name), users: x.users, reach: x.axes.reach.points, code: x.axes.code.points, reputation: x.axes.reputation.points, hardFail: x.hardFails.length > 0 })),
  };
  writeFileSync(new URL('../src/lib/engine/proof.json', import.meta.url), `${JSON.stringify(proof, null, 1)}\n`);
  console.log(`${scored.length} extensions saved`);
}

/** Store names carry a slogan after a dash, a bar or a colon. */
function title(name) {
  return name.split(/ [-–—|] |: /)[0].trim();
}

async function score(index, shares) {
  const out = `${DIR}scores-${index}.jsonl`;
  const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id) : []);
  const todo = JSON.parse(readFileSync(LIST, 'utf8')).filter((_, i) => i % shares === index).filter(([, id]) => !done.has(id));
  const vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } }, appType: 'custom' });
  const { analyse } = await vite.ssrLoadModule('/src/lib/engine/analyse.ts');
  const { badList, libraryDb } = await vite.ssrLoadModule('/src/lib/server/feeds.ts');
  const { isLasting } = await vite.ssrLoadModule('/src/lib/engine/reputation.ts');
  const { currentRelease, downloadPackage, fetchListing } = await vite.ssrLoadModule('/src/lib/server/stores.ts');
  for (const [store, id] of todo) {
    const line = await one(store, id).catch((e) => ({ store, id, error: e instanceof Error ? e.message : String(e) }));
    appendFileSync(out, `${JSON.stringify(line)}\n`);
  }
  await vite.close();

  async function one(store, id) {
    const listing = store === 'chrome' ? await fetchListing(store, id) : null;
    const users = listing?.status === 'ok' ? listing.listing.users : null;
    if (store === 'chrome' && (users === null || users < MIN_USERS)) return { store, id, skipped: listing?.status === 'ok' ? `users ${users}` : `listing ${listing?.status}` };
    const lookup = await currentRelease(store, id);
    if (lookup.status !== 'ok') return { store, id, skipped: lookup.status };
    const { release } = lookup;
    const bytes = await downloadPackage(store, release.download, release.sha256);
    const started = performance.now();
    const report = await analyse({ bytes, store, id: release.id, libraries: await libraryDb(), badList: await badList(), listing: listing ?? release.listing ?? (await fetchListing(store, id)) });
    // The malware list never has Firefox add-ons. The Proof page says so once, apart from the checks that failed.
    const axes = Object.fromEntries(['reach', 'code', 'reputation'].map((n) => {
      const a = report.axes[n];
      return [n, { status: a.status, points: a.points, tier: a.tier, gaps: a.gaps.filter((g) => !isLasting(g)), findings: a.findings.map((f) => [f.rule, f.points, f.label]) }];
    }));
    return {
      store, id: release.id, name: report.package?.name ?? null, description: report.package?.description ?? '', version: release.version, users: report.listing?.users ?? null, manifest: report.package?.manifestVersion ?? null,
      megabytes: +(bytes.length / 1048576).toFixed(2), ms: Math.round(performance.now() - started), hardFails: report.hardFails.map((f) => [f.rule, f.detail]), axes,
    };
  }
}
