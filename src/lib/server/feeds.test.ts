import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

const retire = JSON.stringify({ jquery: { extractors: { filecontent: ['jQuery v(§§version§§)'] }, vulnerabilities: [{ below: '9', severity: 'high' }] } });

it('loads a list once for checks that start together, and tries again after a failure', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let status = 500;
  const fetched = vi.fn(async () => new Response(retire, { status }));
  vi.stubGlobal('fetch', fetched);
  const { libraryDb } = await import('./feeds');
  expect(await Promise.all([libraryDb(), libraryDb()])).toEqual([null, null]);
  expect(fetched).toHaveBeenCalledTimes(1);
  status = 200;
  const [a, b] = await Promise.all([libraryDb(), libraryDb()]);
  expect(a?.[0]?.name).toBe('jquery');
  expect(b).toBe(a);
  await libraryDb();
  expect(fetched).toHaveBeenCalledTimes(2);
});
