import { describe, expect, it } from 'vitest';
import { addDomains } from './domains';
import { ServiceNames } from './services';

function named(source: string) {
  const services = new ServiceNames();
  addDomains(source, new Set(), services);
  return services.all();
}

const none = { usage: [], errors: [], settings: [] };

describe('services', () => {
  it('names a service by the address data goes to', () => {
    expect(named('fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${id}`); post("https://api2.amplitude.com/2/httpapi")').usage).toEqual(['Amplitude', 'Google Analytics']);
    expect(named('var ga = "https://www.google-analytics.com" + path').usage).toEqual(['Google Analytics']);
    expect(named('x("https:\\/\\/stats.a.example\\/matomo.php")').usage).toEqual(['Matomo']);
    expect(named('n = "https://notify.bugsnag.com"; s = "https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/42"').errors).toEqual(['Bugsnag', 'Sentry']);
  });

  it('does not mistake a blocked tracker, a link or a comment for one in use', () => {
    expect(named('block = ["google-analytics.com", "www.google-analytics.com", "||mixpanel.com^", "api.segment.io"]')).toEqual(none);
    expect(named('a = "https://mixpanel.com/pricing"; b = "https://docs.datadoghq.com/x"; // https://api.mixpanel.com/track')).toEqual(none);
    expect(named('a = "https://api.mixpanel.com.evil.example/track"')).toEqual(none);
  });

  it('names settings it could load, from a service or a file', () => {
    expect(named('a("https://cdn.growthbook.io"); b("https://app.launchdarkly.com/sdk")').settings).toEqual(['GrowthBook', 'LaunchDarkly']);
    expect(named('a("https://cdn.a.example/ext/extension_config.json?v=1"); b("https://b.example/api/getConfig"); c("https://c.example/v1/remote_config/")').settings).toEqual([
      'b.example/api/getConfig', 'c.example/v1/remote_config', 'cdn.a.example/ext/extension_config.json',
    ]);
    expect(named('a("https://a.example/rules.json"); a("https://a.example/rules.json"); b("https://a.example/config.json"); c("https://cdn.growthbook.io")').settings).toEqual(['GrowthBook', 'a.example (2 files)']);
    expect(named('a("https://a.example/settings"); b("https://github.com/a/b/config.json"); c("https://a.example/config.schema.json"); d(`https://a.example/${id}/config`); e("https://docs.a.example/dev/config"); f("https://api.x.com/1.1/account/settings.json")').settings).toEqual([]);
  });

  it('stays small and quick on a script made to fill it', () => {
    const many = Array.from({ length: 5000 }, (_, i) => `"https://a${i}.example/config.json"`).join();
    const started = performance.now();
    expect(named(many).settings.slice(19)).toEqual([expect.stringMatching(/^a\d+\.example/), 'and 480 more']);
    named(`"https://a.example${'/a'.repeat(400_000)}`);
    named(`"https://${'a.'.repeat(200_000)}`);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
