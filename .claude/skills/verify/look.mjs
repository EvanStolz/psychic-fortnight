// Opens every page at 1280 and 390 pixels wide, saves a screenshot of each, and lists sideways scrolling and console errors.
// Also lists requests that name an extension in their address when the library or a checked list is opened, since web
// addresses are logged.
//
//   node .claude/skills/verify/look.mjs <site address> <folder for screenshots>

import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const [site, folder] = process.argv.slice(2);
if (!site || !folder) throw new Error('Give the site address and a folder for screenshots.');

/** `first` is the home page of someone with nothing saved. The others are opened with a saved library. */
const PAGES = {
  first: '/',
  library: '/',
  saved: '/#chrome%3Aeimadpbcbfnmbkopoojfekhnkhdbieeh',
  check: '/?q=chrome:eimadpbcbfnmbkopoojfekhnkhdbieeh',
  report: '/?q=chrome:eimadpbcbfnmbkopoojfekhnkhdbieeh#report',
  list: '/library/list',
  method: '/method',
  proof: '/proof',
  privacy: '/privacy',
};

/** A saved library, in the shape src/lib/ui/list.ts reads. */
const SAVED = ['eimadpbcbfnmbkopoojfekhnkhdbieeh', 'kbfnbcaeplbcioakkpcpgfkobkghlhen', 'nngceckbapebfimnlniiiahkandclblb'];
/** An older file, without a history, which has to keep opening. */
const entries = SAVED.map((id, i) => ({ store: 'chrome', id, name: `Saved ${i + 1}`, version: '1.0', icon: null, summary: '', date: '2026-01-01T00:00:00Z', rulesVersion: 1, publisher: null, baseline: null }));
const LIBRARY = JSON.stringify({ format: 'crx-sniffer-list', version: 3, entries });

/** Vercel adds its toolbar to previews only, and our Content-Security-Policy blocks it. */
const TOOLBAR = /^Loading the script 'https:\/\/vercel\.live\//;

mkdirSync(folder, { recursive: true });
const away = !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(site);
const proxy = away && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const browser = await chromium.launch({ proxy });

async function look(width) {
  const [empty, full] = await Promise.all([open(width), open(width)]);
  await full.addInitScript((library) => localStorage.setItem('crx-sniffer:list:v1', library), LIBRARY);
  return Promise.all([...Object.entries(PAGES).map(([name, path]) => visit(name === 'first' ? empty : full, name, path, width)), listed(empty, width)]);
}

async function slowly(route) {
  await new Promise((done) => setTimeout(done, 1500));
  await route.continue().catch(() => {});
}

async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  // A share link to a Vercel preview sets its cookie on the first visit.
  const first = await context.newPage();
  await first.goto(site);
  await first.close();
  return context;
}

/** Checks a short list, opens a row, and fails when any request names an extension in its address or its referrer. */
async function listed(context, width) {
  const problems = [];
  const page = await context.newPage();
  const ids = SAVED.slice(0, 2);
  page.on('console', (m) => m.type() === 'error' && !TOOLBAR.test(m.text()) && problems.push(`console: ${m.text()}`));
  page.on('request', (r) => ids.some((id) => `${r.url()} ${r.headers().referer}`.includes(id)) && problems.push(`names a listed extension: ${r.url()}`));
  await page.route((url) => url.pathname === '/' && !url.searchParams.has('q'), slowly);
  await page.goto(new URL('/library/list', site).href);
  await page.getByRole('textbox').fill(ids.join('\n'));
  await page.getByRole('button', { name: 'Check 2' }).click();
  await page.locator('table a').nth(1).waitFor({ timeout: 60_000 }).catch(() => problems.push('the list did not finish after 60 seconds'));
  await page.screenshot({ path: `${folder}/listed-${width}.png`, fullPage: true });
  await page.locator('table a').first().click();
  await page.getByRole('button', { name: 'Findings' }).waitFor({ timeout: 10_000 }).catch(() => problems.push('a row does not open'));
  await page.waitForTimeout(2000);
  // A new tab does not have the list, so there the report is asked for.
  await page.reload();
  await page.getByRole('button', { name: 'Findings' }).waitFor({ timeout: 60_000 }).catch(() => problems.push('a row does not open in a new tab'));
  await page.screenshot({ path: `${folder}/listed-report-${width}.png`, fullPage: true });
  await page.close();
  return { name: 'listed', width, problems };
}

async function visit(context, name, path, width) {
  const problems = [];
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && !TOOLBAR.test(m.text()) && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
  if (name === 'library' || name === 'saved') {
    page.on('request', (r) => SAVED.some((id) => r.url().includes(id)) && problems.push(`names a saved extension: ${r.url()}`));
    // Once the header dog's link to the home page has loaded ahead, Next.js can skip the saved ones, which are the same page with
    // an ID. Holding it back shows every request a slow connection would send.
    await page.route((url) => url.pathname === '/' && !url.searchParams.has('q'), slowly);
  }
  const res = await page.goto(new URL(path, site).href, { waitUntil: 'load' });
  if (!res?.ok()) problems.push(`HTTP ${res?.status()}`);
  if (name === 'check' || name === 'report') {
    await page.waitForFunction(() => document.title.startsWith('Dark Reader'), null, { timeout: 60_000 }).catch(() => problems.push('no report after 60 seconds'));
  }
  if (name === 'library' || name === 'saved') {
    await page.getByText('Saved 1').first().waitFor({ timeout: 10_000 }).catch(() => problems.push('the saved library does not show'));
    // Links are loaded ahead once the page is quiet.
    await page.waitForTimeout(3000);
  }
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (extra > 0) problems.push(`scrolls sideways by ${extra} pixels`);
  await page.screenshot({ path: `${folder}/${name}-${width}.png`, fullPage: true });
  await page.close();
  return { name, width, problems };
}

try {
  const results = (await Promise.all([1280, 390].map(look))).flat();
  for (const { name, width, problems } of results) console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name} ${width}${problems.map((p) => `\n       ${p}`).join('')}`);
  if (results.some((r) => r.problems.length > 0)) process.exitCode = 1;
} finally {
  await browser.close();
}
