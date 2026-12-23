import { describe, expect, it } from 'vitest';
import { AI_SITES, sitesRead, WORK_SITES } from './sites';

const work = (...patterns: string[]) => sitesRead(patterns, WORK_SITES);

describe('sites', () => {
  it('names the sites a pattern covers', () => {
    expect(work('https://mail.google.com/*', '*://github.com/*')).toEqual(['Gmail', 'GitHub']);
    expect(work('*://*.google.com/*')).toEqual(['Gmail', 'Google Calendar', 'Google Docs', 'Google Drive']);
    expect(work('https://acme.slack.com/*')).toEqual(['Slack']);
    expect(work('https://*.atlassian.net/*')).toEqual(['Jira and Confluence']);
    expect(sitesRead(['https://chat.openai.com/*', 'https://claude.ai/chat/*'], AI_SITES)).toEqual(['ChatGPT', 'Claude']);
  });

  it('leaves out sites that only look alike', () => {
    expect(work('https://www.google.com/*', 'https://notgithub.com/*', 'https://gist.github.com/*', 'https://github.com.evil.example/*')).toEqual([]);
    expect(work()).toEqual([]);
  });

  it('marks every site', () => {
    expect(work('<all_urls>')).toEqual(['*']);
    expect(work('https://*/*', 'https://github.com/*')).toEqual(['*']);
  });
});
