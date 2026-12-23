import type { ReactNode } from 'react';
import type { Listing, Report } from '@/lib/engine/types';
import { day, listLine, megabytes, STORE_SITE, thousands } from '@/lib/ui/format';

type Fact = [name: string, value: ReactNode, mono?: boolean];

/** Plain facts about the package and its listing. Nothing here is a judgement. */
export function Details({ report }: { report: Report }) {
  const { package: pkg, listing, snapshot, signature, facts } = report;
  const listingGap = report.axes.reputation.gaps.find((g) => /store/i.test(g)) ?? 'Not listed in a store';
  const more = (key: 'permissions' | 'optional' | 'hosts' | 'optionalHosts' | 'domains' | 'libraries') => (snapshot?.cut[key] ? ', and more' : '');
  const list = (items: string[], rest = '') => (items.length > 0 ? `${items.map((h) => (h === '*' ? 'All sites' : h)).join(', ')}${rest}` : 'None');

  const sites = (names: string[]) => (names[0] === '*' ? 'All' : list(names));

  return (
    <>
      <Facts
        title="Package"
        facts={[
          ['ID', report.id ?? 'None', true],
          ...(pkg
            ? ([
                ['SHA-256', pkg.sha256, true],
                ['Description', pkg.description || 'None'],
                ['Version', pkg.version],
                ['Manifest', `Version ${pkg.manifestVersion}`],
                ['Size', megabytes(pkg.bytes)],
                ['Files', `${thousands(pkg.files)}${snapshot === null ? '' : `, of which ${thousands(pkg.scripts)} are scripts`}`],
              ] satisfies Fact[])
            : []),
          ['Signature', signature?.detail ?? 'Not analysed'],
          ...(snapshot ? ([['Libraries', list(snapshot.libraries, more('libraries'))]] satisfies Fact[]) : []),
        ]}
      />
      <Facts
        title="Publisher"
        facts={[
          ...(listing
            ? ([
                ['Name', listing.publisher.name ?? 'Not given'],
                ['Website', <Out key="w" url={listing.publisher.website} />],
                ['Email', listing.publisher.email ?? 'Not given'],
                ['Privacy policy', listing.privacyPolicy ? <Out key="p" url={listing.privacyPolicy} /> : policy(listing)],
              ] satisfies Fact[])
            : ([['Name', listingGap]] satisfies Fact[])),
          ['Malware lists', listLine(report)],
        ]}
      />
      {listing ? (
        <Facts
          title="Store listing"
          facts={[
            ['Store', <Out key="s" url={listing.url} label={report.store ? STORE_SITE[report.store] : undefined} />],
            ['Users', listing.users === null ? 'Not shown' : thousands(listing.users)],
            ['Rating', listing.rating === null ? 'Not shown' : `${listing.rating.toFixed(1)}${listing.ratingCount ? ` from ${thousands(listing.ratingCount)} ratings` : ''}`],
            ['Updated', listing.updated ? day(listing.updated) : 'Not shown'],
          ]}
        />
      ) : null}
      {report.pending ? <p className="status muted">Reading the code…</p> : null}
      {snapshot ? (
        <>
          <Facts
            title="Manifest asks for"
            facts={[
              ['Sites', list(snapshot.hosts, more('hosts'))],
              ...(facts
                ? ([
                    ['Work sites', sites(facts.work)],
                    ['AI sites', sites(facts.ai)],
                  ] satisfies Fact[])
                : []),
              ['Permissions', list(snapshot.permissions, more('permissions')), snapshot.permissions.length > 0],
              ['Optional', list([...snapshot.optionalHosts, ...snapshot.optional], more('optional') || more('optionalHosts'))],
            ]}
          />
          {facts ? (
            <Facts
              title="Services named in the code"
              facts={[
                ...(facts.tooLarge ? ([['Not analysed', `${facts.tooLarge === 1 ? '1 script' : `${facts.tooLarge} scripts`}, too large to read`]] satisfies Fact[]) : []),
                ['Usage tracking', list(facts.usage)],
                ['Error reports', list(facts.errors)],
                ['Online settings', list(facts.settings)],
              ]}
            />
          ) : null}
          <section className="d">
            <h2>Domains named in the code</h2>
            {snapshot.domains.length > 0 ? (
              <ul className="domains">
                {snapshot.domains.map((d) => (
                  <li key={d}>{d}</li>
                ))}
                {more('domains') ? <li className="muted">and more</li> : null}
              </ul>
            ) : (
              <p>None</p>
            )}
          </section>
        </>
      ) : null}
    </>
  );
}

function policy(listing: Listing): string {
  return listing.hasPrivacyPolicy === false ? 'None' : listing.hasPrivacyPolicy ? 'Yes' : 'Not shown';
}

function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  return (
    <section className="d">
      <h2>{title}</h2>
      <dl>
        {facts.map(([name, value, mono]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className={mono ? 'mono' : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A link out, shown as its address. Publishers write these, so only web addresses become links. */
function Out({ url, label }: { url: string | null; label?: string }) {
  if (!url) return 'Not given';
  if (!/^https?:\/\//i.test(url)) return url;
  return (
    <a href={url} rel="noopener noreferrer nofollow" target="_blank">
      {label ?? url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
    </a>
  );
}
