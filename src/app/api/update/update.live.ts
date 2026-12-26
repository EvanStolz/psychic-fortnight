import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { LIST_GAPS } from '@/lib/engine/reputation';
import type { UpdateResult } from '@/lib/update';
import { POST } from './route';

async function ask(body: object): Promise<{ status: number; result: UpdateResult }> {
  const res = await POST(new NextRequest('https://app.example/api/update', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, result: (await res.json()) as UpdateResult };
}

describe('update check', () => {
  it.each([['chrome', 'eimadpbcbfnmbkopoojfekhnkhdbieeh'], ['edge', 'ifoakfbpdcdoeenechcleahebpibofpc'], ['firefox', 'addon@darkreader.org']])('%s: reports a new version, and only the listing for the same one', async (store, id) => {
    const { result } = await ask({ store, id, version: '1.0' });
    if (result.status !== 'report') throw new Error(result.status);
    expect(result.report.snapshot?.listing?.publisher).toBeTruthy();
    expect((await ask({ store, id, version: result.report.package?.version })).result).toMatchObject({ status: 'same', gaps: store === 'firefox' ? [LIST_GAPS.firefox] : [], hardFails: [], listing: { name: expect.any(String) } });
  });

  it('gives a Firefox add-on asked for by its short name its real ID', async () => {
    const { result } = await ask({ store: 'firefox', id: 'darkreader', version: '0', full: true });
    expect(result).toMatchObject({ status: 'report', report: { id: 'addon@darkreader.org' } });
  });

  it('says when an extension is gone, and refuses a bad request', async () => {
    expect((await ask({ store: 'chrome', id: 'a'.repeat(32), version: '1.0' })).result).toMatchObject({ status: 'gone', findings: [{ rule: 'gone' }] });
    expect((await ask({ store: 'chrome', id: '../x', version: '1.0' })).status).toBe(400);
  });
});
