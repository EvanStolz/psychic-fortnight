import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zip } from '@/lib/engine/__fixtures__/build';
import { analyse } from '@/lib/engine/analyse';
import { MAX_SCRIPT_BYTES } from '@/lib/engine/code';
import { parseRetire } from '@/lib/engine/libs';
import { Details } from './Details';

const libraries = parseRetire({ jquery: { extractors: { filecontent: ['jQuery v(§§version§§)'] }, vulnerabilities: [{ below: '9', severity: 'high' }] } });

/** What Details shows for a package with one content script, as `Name=value` for each fact. */
async function shown(path: string, body: string): Promise<string> {
  const manifest = JSON.stringify({ manifest_version: 3, name: 'T', version: '1', content_scripts: [{ matches: ['https://a.example/*'], js: [path] }] });
  const report = await analyse({ bytes: zip({ 'manifest.json': manifest, [path]: body }), store: null, id: null, libraries, badList: null, listing: { status: 'none' } });
  return renderToStaticMarkup(createElement(Details, { report })).replace(/<\/dt><dd[^>]*>/g, '=').replace(/<[^>]+>/g, '\n');
}

describe('"None" means every script was looked through', () => {
  it('says None when it was', async () => {
    const text = await shown('a.js', '1');
    for (const name of ['Libraries', 'Usage tracking', 'Error reports', 'Online settings']) expect(text).toContain(`${name}=None`);
    expect(text).toMatch(/Domains named in the code\s+None/);
  });

  it.each([
    ['has another ending', 'a.txt', 'fetch("https://b.example")'],
    ['is too large', 'a.js', ' '.repeat(MAX_SCRIPT_BYTES + 1)],
  ])('says not analysed when the only script %s', async (_, path, body) => {
    const text = await shown(path, body);
    for (const name of ['Libraries', 'Usage tracking', 'Error reports', 'Online settings']) expect(text).toContain(`${name}=Not analysed`);
    expect(text).toMatch(/Domains named in the code\s+1 script not looked through/);
    expect(text).not.toMatch(/Domains named in the code[^]*None/);
  });
});
