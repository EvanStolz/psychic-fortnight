// Opens every page at 1280 and 390 pixels wide, saves a screenshot of each, and lists sideways scrolling and console errors.
//
//   node .claude/skills/verify/look.mjs <site address> <folder for screenshots>

import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const [site, folder] = process.argv.slice(2);
if (!site || !folder) throw new Error('Give the site address and a folder for screenshots.');

const PAGES = {
  home: '/',
  report: '/?q=chrome:eimadpbcbfnmbkopoojfekhnkhdbieeh',
  library: '/library',
  list: '/library/list',
  method: '/method',
  proof: '/proof',
  privacy: '/privacy',
};

mkdirSync(folder, { recursive: true });
const away = !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(site);
const proxy = away && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const browser = await chromium.launch({ proxy });

async function look(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  // A share link to a Vercel preview sets its cookie on the first visit.
  const first = await context.newPage();
  await first.goto(site);
  await first.close();
  return Promise.all(Object.entries(PAGES).map(([name, path]) => visit(context, name, path, width)));
}

async function visit(context, name, path, width) {
  const problems = [];
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
  const res = await page.goto(new URL(path, site).href, { waitUntil: 'load' });
  if (!res?.ok()) problems.push(`HTTP ${res?.status()}`);
  if (name === 'report') {
    await page.waitForFunction(() => document.title.startsWith('Dark Reader'), null, { timeout: 60_000 }).catch(() => problems.push('no report after 60 seconds'));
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
