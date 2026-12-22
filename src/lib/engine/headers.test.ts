import { describe, expect, it } from 'vitest';
import type { Condition } from './headers';
import { limitedTo, OWN_PAGES, PICKED_SITE } from './headers';

const on = (c: Partial<Condition>) => limitedTo({ tabs: false, domains: [], urlFilter: null, regexFilter: null, ...c });

describe('pages a header rule covers', () => {
  it('is limited by tabs, named sites or the extension itself', () => {
    expect(on({ tabs: true })).toEqual([]);
    expect(on({ domains: [['Pie.org', 'pie-staging.org']] })).toEqual(['pie.org', 'pie-staging.org']);
    expect(on({ domains: [['jpkfgepcmmchgfbjblnodjhldacghenp']] })).toEqual([OWN_PAGES]);
    expect(on({ domains: [null, [null]] })).toEqual([PICKED_SITE]);
  });

  it('is limited by a filter that names a site', () => {
    expect(on({ urlFilter: 'https://*.linkedin.com/*' })).toEqual(['linkedin.com']);
    expect(on({ urlFilter: '||example.com^' })).toEqual(['example.com']);
    expect(on({ urlFilter: 'checkerPlusDebugFrame=1' })).toEqual(['addresses with checkerPlusDebugFrame=1']);
    expect(on({ regexFilter: '^https://(chat\\.openai\\.com|chatgpt\\.com)/' })).toEqual(['chat.openai.com', 'chatgpt.com']);
    expect(on({ regexFilter: '^https?:\\/\\/chatgpt\\.com\\/' })).toEqual(['chatgpt.com']);
  });

  it('covers every site when nothing narrows it, or the limit cannot be read', () => {
    expect(on({})).toBeNull();
    expect(on({ domains: [null] })).toBeNull();
    expect(on({ domains: [[]] })).toBeNull();
    expect(on({ domains: [['com']] })).toBeNull();
    for (const urlFilter of ['*', '*/*/*', '|http', 'https://*', '||*', 'https://*/*', '||com^', '.html', '://www.']) expect(on({ urlFilter })).toBeNull();
    for (const regexFilter of ['.*', '^https?://.*', '^https://(chatgpt\\.com|.*)/', '^https://[^/]+/', '^https://chatgpt\\.com|.*', 'chatgpt\\.com']) expect(on({ regexFilter })).toBeNull();
  });
});
