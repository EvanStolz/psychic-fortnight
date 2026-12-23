// Which well-known work and AI sites a manifest lets an extension read. Facts only: none of these score.

import { hostReach } from './manifest';

/** A host starting with `*.` gives each customer its own subdomain, so a pattern for any of them counts. */
export const WORK_SITES: Record<string, string[]> = {
  Gmail: ['mail.google.com'],
  'Google Calendar': ['calendar.google.com'],
  'Google Docs': ['docs.google.com'],
  'Google Drive': ['drive.google.com'],
  Outlook: ['outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft'],
  Teams: ['teams.microsoft.com', 'teams.cloud.microsoft'],
  SharePoint: ['*.sharepoint.com'],
  Slack: ['*.slack.com'],
  Salesforce: ['*.salesforce.com', '*.force.com'],
  HubSpot: ['app.hubspot.com'],
  Zendesk: ['*.zendesk.com'],
  ServiceNow: ['*.service-now.com'],
  Workday: ['*.myworkday.com'],
  'Jira and Confluence': ['*.atlassian.net'],
  Notion: ['www.notion.so'],
  GitHub: ['github.com'],
  GitLab: ['gitlab.com'],
  'AWS console': ['console.aws.amazon.com'],
  'Azure portal': ['portal.azure.com'],
};

export const AI_SITES: Record<string, string[]> = {
  ChatGPT: ['chatgpt.com', 'chat.openai.com'],
  Claude: ['claude.ai'],
  Copilot: ['copilot.microsoft.com', 'm365.cloud.microsoft'],
  DeepSeek: ['chat.deepseek.com'],
  Gemini: ['gemini.google.com'],
  Grok: ['grok.com'],
  NotebookLM: ['notebooklm.google.com'],
  Perplexity: ['www.perplexity.ai'],
};

/** The names of the sites the patterns cover, or `*` when they cover every site. */
export function sitesRead(patterns: string[], sites: Record<string, string[]>): string[] {
  if (hostReach(patterns).all) return ['*'];
  const hosts = new Set(patterns.flatMap((p) => /^(?:https?|\*):\/\/([^/:]+)/i.exec(p)?.[1]?.toLowerCase() ?? []));
  return Object.entries(sites).flatMap(([name, of]) => (of.some((site) => [...hosts].some((h) => covers(h, site))) ? [name] : []));
}

function covers(pattern: string, site: string): boolean {
  const base = pattern.replace(/^\*\./, '');
  const home = site.replace(/^\*\./, '');
  if (base === home) return true;
  // `*.google.com` covers Gmail, and `acme.slack.com` is one customer's Slack.
  return (base !== pattern && home.endsWith(`.${base}`)) || (home !== site && base.endsWith(`.${home}`));
}
