// Names what the addresses in a script belong to. Facts only: none of these score.
//
// Ad blockers name trackers in order to block them, so a service counts only by the exact address data goes to or
// settings come from, written in full. An address shows what the code could contact, not that it does.

export interface Services {
  /** Services that record how people use the extension. */
  usage: string[];
  /** Services that collect errors and speed. */
  errors: string[];
  /** Settings it could load without a new version: a service's name, a file's address, or a host with several files. */
  settings: string[];
}

/** By registered domain. `at` is matched against the host and path. */
const SERVICES: Record<string, { kind: keyof Services; name: string; at: RegExp }[]> = {
  'google-analytics.com': [{ kind: 'usage', name: 'Google Analytics', at: /^(?:www|ssl|region1)\.google-analytics\.com(?:\/?$|\/(?:(?:debug\/)?mp\/|[gjr]\/)?collect|\/(?:ga|analytics)\.js)/ }],
  'amplitude.com': [
    { kind: 'usage', name: 'Amplitude', at: /^api2?(?:\.eu)?\./ },
    { kind: 'settings', name: 'Amplitude Experiment', at: /^(?:api|flag)\.lab\./ },
  ],
  'mixpanel.com': [{ kind: 'usage', name: 'Mixpanel', at: /^api(?:-js|-eu)?\./ }],
  'segment.io': [{ kind: 'usage', name: 'Segment', at: /^api\./ }],
  'segment.com': [{ kind: 'usage', name: 'Segment', at: /^(?:api|cdn)\./ }],
  'posthog.com': [{ kind: 'usage', name: 'PostHog', at: /^(?:(?:us|eu)\.i|app)\./ }],
  'heapanalytics.com': [{ kind: 'usage', name: 'Heap', at: /\/api/ }],
  'pendo.io': [{ kind: 'usage', name: 'Pendo', at: /^data\.|^app\.pendo\.io\/data/ }],
  'rudderstack.com': [{ kind: 'usage', name: 'RudderStack', at: /dataplane/ }],
  'yandex.ru': [{ kind: 'usage', name: 'Yandex Metrica', at: /^mc\.yandex\.ru\/(?:collect|watch)/ }],
  'bugsnag.com': [{ kind: 'errors', name: 'Bugsnag', at: /^(?:notify|sessions)\./ }],
  'rollbar.com': [{ kind: 'errors', name: 'Rollbar', at: /^api\./ }],
  'newrelic.com': [{ kind: 'errors', name: 'New Relic', at: /^(?:insights-collector|(?:log|metric)-api)\./ }],
  'visualstudio.com': [{ kind: 'errors', name: 'Azure Monitor', at: /^dc\.services\./ }],
  'datadoghq-browser-agent.com': [{ kind: 'errors', name: 'Datadog', at: /./ }],
  'browser-intake-datadoghq.com': [{ kind: 'errors', name: 'Datadog', at: /./ }],
  'browser-intake-datadoghq.eu': [{ kind: 'errors', name: 'Datadog', at: /./ }],
  'growthbook.io': [{ kind: 'settings', name: 'GrowthBook', at: /^cdn\./ }],
  'launchdarkly.com': [{ kind: 'settings', name: 'LaunchDarkly', at: /^(?:app|clientstream|clientsdk|sdk)\./ }],
  'statsigapi.net': [{ kind: 'settings', name: 'Statsig', at: /./ }],
  'statsigcdn.com': [{ kind: 'settings', name: 'Statsig', at: /./ }],
  'configcat.com': [{ kind: 'settings', name: 'ConfigCat', at: /^cdn-/ }],
  'googleapis.com': [{ kind: 'settings', name: 'Firebase Remote Config', at: /^firebaseremoteconfig\./ }],
};

/** Every Sentry client carries its project's address: a long key, a host and a number. */
const SENTRY = /["'`]https:\/\/[0-9a-f]{32}(?::[0-9a-f]{32})?@[a-z0-9.-]{1,100}\/\d/i;
const MATOMO = /\/(?:matomo|piwik)\.php$/;
/** The last part of an address that holds settings, such as `extension_config.json` or `getConfig`. */
const SETTINGS_FILE = /(?:config|settings|rules|flags|features|rollout|selectors)[\w.-]{0,40}\.json$|^(?:get)?[-_]?(?:remote|extension|client)?[-_]?(?:config|feature[-_]?flags)$/i;
/** Pages about code, X's account settings, a file every Azure Monitor client names, and hosts made up for tests. */
const NOT_SETTINGS = /(?:^|\.)(?:github\.com|schemastore\.org|json-schema\.org|w3\.org|readthedocs\.io|x\.com|twitter\.com|monitor\.azure\.com|example\.com|test)$|^docs\./;
const MAX_FILES = 500;
const MAX_SHOWN = 20;

export class ServiceNames {
  private readonly found: Record<keyof Services, Set<string>> = { usage: new Set(), errors: new Set(), settings: new Set() };
  /** Settings files by host. */
  private readonly files = new Map<string, Set<string>>();
  private fileCount = 0;

  /** One address a script names. `path` starts with a slash or is empty. */
  add(host: string, path: string, domain: string): void {
    const services = SERVICES[domain];
    if (services) {
      const address = host + path;
      for (const s of services) if (s.at.test(address)) this.found[s.kind].add(s.name);
      return;
    }
    if (path.length < 2) return;
    if (MATOMO.test(path)) this.found.usage.add('Matomo');
    const trimmed = path.replace(/\/$/, '');
    if (!SETTINGS_FILE.test(trimmed.slice(trimmed.lastIndexOf('/') + 1)) || NOT_SETTINGS.test(host) || /schema/i.test(path)) return;
    const files = this.files.get(host) ?? new Set();
    if (files.has(trimmed) || this.fileCount >= MAX_FILES) return;
    this.fileCount++;
    this.files.set(host, files.add(trimmed));
  }

  addSource(source: string): void {
    if (!this.found.errors.has('Sentry') && SENTRY.test(source)) this.found.errors.add('Sentry');
  }

  all(): Services {
    const sorted = (names: Iterable<string>): string[] => [...names].sort((a, b) => a.localeCompare(b, 'en'));
    const files = sorted([...this.files].map(([host, paths]) => (paths.size > 1 ? `${host} (${paths.size} files)` : `${host}${[...paths][0]}`.slice(0, 150))));
    const settings = [...sorted(this.found.settings), ...files];
    const more = settings.length - MAX_SHOWN;
    return {
      usage: sorted(this.found.usage),
      errors: sorted(this.found.errors),
      settings: more > 0 ? [...settings.slice(0, MAX_SHOWN), `and ${more} more`] : settings,
    };
  }
}
