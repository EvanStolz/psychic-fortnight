import type { ReactNode } from 'react';
import { plural } from '@/lib/engine/helpers';
import { NO_LIBRARIES } from '@/lib/engine/libs';
import type { Snapshot } from '@/lib/engine/snapshot';
import type { Facts as CodeFacts, Listing, Report } from '@/lib/engine/types';
import { day, listLine, megabytes, STORE_SITE, thousands } from '@/lib/ui/format';

type Fact = [name: string, value: ReactNode, mono?: boolean];

/** Plain facts about the package and its listing. Nothing here is a judgement. */
export function Details({ report }: { report: Report }) {
  const { package: pkg, listing, snapshot, signature, facts } = report;

  const packageFacts: Fact[] = pkg
    ? [
        ['SHA-256', pkg.sha256, true],
        ['Description', pkg.description || 'None'],
        ['Version', pkg.version],
        ['Manifest', `Version ${pkg.manifestVersion}`],
        ['Size', megabytes(pkg.bytes)],
        ['Files', `${thousands(pkg.files)}${snapshot ? `, of which ${thousands(pkg.scripts)} are scripts` : ''}`],
      ]
    : [];
  const publisherFacts: Fact[] = listing
    ? [
        ['Name', listing.publisher.name ?? 'Not given'],
        ['Website', <Web key="w" url={listing.publisher.website} />],
        ['Email', listing.publisher.email ?? 'Not given'],
        ['Privacy policy', listing.privacyPolicy ? <Web key="p" url={listing.privacyPolicy} /> : policy(listing)],
      ]
    : [['Name', report.axes.reputation.gaps.find((g) => /store/i.test(g)) ?? 'Not listed in a store']];

  return (
    <>
      <Facts
        title="Package"
        facts={[['ID', report.id ?? 'None', true], ...packageFacts, ['Signature', signature?.detail ?? 'Not analysed'], ...(snapshot ? [['Libraries', libraries(report, snapshot)] as Fact] : [])]}
      />
      <Facts title="Publisher" facts={[...publisherFacts, ['Malware lists', listLine(report)]]} />
      {listing ? (
        <Facts
          title="Store listing"
          facts={[
            ['Store', <Web key="s" url={listing.url} label={report.store ? STORE_SITE[report.store] : undefined} />],
            ['Users', listing.users === null ? 'Not shown' : thousands(listing.users)],
            ['Rating', listing.rating === null ? 'Not shown' : `${listing.rating.toFixed(1)}${listing.ratingCount ? ` from ${thousands(listing.ratingCount)} ratings` : ''}`],
            ['Updated', listing.updated ? day(listing.updated) : 'Not shown'],
          ]}
        />
      ) : null}
      {report.pending ? <p className="status muted">Reading the code…</p> : null}
      {snapshot && facts ? <FromCode snapshot={snapshot} facts={facts} /> : null}
      {snapshot || report.pending ? null : <p className="status muted">The code was not analysed.</p>}
    </>
  );
}

/** What is only known once the whole package has been read. */
function FromCode({ snapshot, facts }: { snapshot: Snapshot; facts: CodeFacts }) {
  const sites = (names: string[]): string => (names[0] === '*' ? 'All' : inWords(names));
  const { permissions, domains, cut } = snapshot;
  const unread = facts.unread > 0 ? `${plural(facts.unread, 'script')} not looked through` : null;
  const named = (items: string[]): string => (unread && items.length === 0 ? 'Not analysed' : inWords(items));
  return (
    <>
      <Facts
        title="Manifest asks for"
        facts={[
          ['Sites', saved(snapshot, 'hosts')],
          ['Work sites', sites(facts.work)],
          ['AI sites', sites(facts.ai)],
          ['Permissions', saved(snapshot, 'permissions'), permissions.length > 0],
          ['Optional', saved(snapshot, 'optionalHosts', 'optional')],
        ]}
      />
      <Facts
        title="Services named in the code"
        facts={[
          ...(unread ? [['Not analysed', unread] as Fact] : []),
          ['Usage tracking', named(facts.usage)],
          ['Error reports', named(facts.errors)],
          ['Online settings', named(facts.settings)],
        ]}
      />
      <section className="d">
        <h2>Domains named in the code</h2>
        {unread ? <p className="muted">{unread}</p> : null}
        {domains.length > 0 ? (
          <ul className="domains">
            {domains.map((d) => (
              <li key={d}>{d}</li>
            ))}
            {cut.domains ? <li className="muted">and more</li> : null}
          </ul>
        ) : unread ? null : (
          <p>None</p>
        )}
      </section>
    </>
  );
}

const inWords = (items: string[]): string => items.map((item) => (item === '*' ? 'All sites' : item)).join(', ') || 'None';

/** Lists kept with the report. A long one was cut there, and says so. */
function saved(snapshot: Snapshot, ...keys: ('permissions' | 'optional' | 'hosts' | 'optionalHosts' | 'libraries')[]): string {
  return `${inWords(keys.flatMap((key) => snapshot[key]))}${keys.some((key) => snapshot.cut[key]) ? ', and more' : ''}`;
}

/** "None" only when every script was looked through. */
function libraries({ axes, facts }: Report, snapshot: Snapshot): string {
  if (axes.code.gaps.includes(NO_LIBRARIES) || (facts?.unread && snapshot.libraries.length === 0)) return 'Not analysed';
  return saved(snapshot, 'libraries');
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
function Web({ url, label }: { url: string | null; label?: string }) {
  if (!url) return 'Not given';
  if (!/^https?:\/\//i.test(url)) return url;
  return (
    <a href={url} rel="noopener noreferrer nofollow" target="_blank">
      {label ?? url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
    </a>
  );
}
