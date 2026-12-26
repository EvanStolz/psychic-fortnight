// The rules, rendered from the same tables the engine scores with, so this page cannot drift from the code.

import type { Metadata } from 'next';
import type { Row } from '@/components/parts';
import { TwoColumns } from '@/components/parts';
import { KIND_COUNTS, PEERS, reachBounds } from '@/lib/engine/peers';
import { CHANGE_RULES, CODE_RULES, HARD_FAILS, LIBRARY_POINTS, PERMISSION_RULES, REACH_RULES, REPUTATION_RULES, TIERS } from '@/lib/engine/rules';
import { RULES_VERSION } from '@/lib/engine/types';
import { day, thousands } from '@/lib/ui/format';

export const metadata: Metadata = { title: 'Method' };

/** Groups labels that score the same, highest first. */
function byPoints(items: { points: number; label: string }[]): Row[] {
  const groups = new Map<number, string[]>();
  for (const { points, label } of items) {
    const labels = groups.get(points) ?? [];
    if (!labels.includes(label)) labels.push(label);
    groups.set(points, labels);
  }
  return [...groups].sort((a, b) => b[0] - a[0]).map(([p, labels]) => [p, sentence(labels)]);
}

function sentence(labels: string[]): string {
  return labels.map((l, i) => (i === 0 || /^[A-Z]{2}/.test(l) ? l : l.charAt(0).toLowerCase() + l.slice(1))).join(', ');
}

const range = (bounds: [number, number, number]) => [`0-${bounds[0]}`, `${bounds[0] + 1}-${bounds[1]}`, `${bounds[1] + 1}-${bounds[2]}`, `${bounds[2] + 1}+`];

export default function MethodPage() {
  const reach: Row[] = [
    ...byPoints([...Object.values(PERMISSION_RULES), ...Object.values(REACH_RULES)]),
    ['0', 'Storage, alarms, notifications, active tab, menus and other permissions with no reach'],
    [<span key="?" className="tag t4">?</span>, 'Unknown permission shows as not analysed'],
  ];
  const [typical, wide] = reachBounds();
  const libs = Object.values(LIBRARY_POINTS);
  const code: Row[] = [...byPoints(Object.values(CODE_RULES)), [`${Math.min(...libs)}-${Math.max(...libs)}`, 'Library with a known flaw, by its worst flaw']];

  return (
    <>
      <h1 className="title-only">Method</h1>
      <div className="meta">Rules v{RULES_VERSION}</div>

      <h2>
        Ratings <span className="grey">by points</span>
      </h2>
      <div className="tiers three">
        <span className="k">Reach</span>
        <span>Narrow 0-{typical - 1}</span>
        <span>
          Typical {typical}-{wide - 1}
        </span>
        <span>Wide {wide}+</span>
      </div>
      <div className="tiers">
        <span className="k">Warning signs</span>
        {range(TIERS).map((v, i) => (
          <span key={v} className={`t${i + 2}`}>
            {v}
          </span>
        ))}
      </div>
      <p className="note">
        Percentages compare with {thousands(PEERS.count)} popular extensions, scored {day(PEERS.date)}: 750 on Chrome with at least 100,000 users each, and the 250 most used on Firefox. Narrow is the bottom fifth and Wide the top fifth.
      </p>

      <h2>Hard fails</h2>
      <TwoColumns rows={Object.values(HARD_FAILS).map(({ label }) => [<span key={label} className="dot f5" aria-hidden="true" />, label])} />
      <p className="note">
        A remote script counts as code it downloads, unless only the extension&apos;s own pages could run it. Chrome blocks outside scripts there, so it scores {CODE_RULES['remote-own'].points} points instead.
      </p>

      <h2>
        Reach <span className="grey">optional permissions count half</span>
      </h2>
      <TwoColumns rows={reach} />

      <h2>Code</h2>
      <TwoColumns rows={code} />

      <h2>
        Reputation <span className="grey">users, ratings and badges never score</span>
      </h2>
      <TwoColumns rows={byPoints(Object.values(REPUTATION_RULES))} />

      <h2>
        Change <span className="grey">against the version in your library</span>
      </h2>
      <TwoColumns rows={[['New', 'Any new finding above, by its own points'], ...byPoints(Object.values(CHANGE_RULES))]} />
      <p className="note">
        Anything removed never scores. Domains are the addresses written in the code; one put together while it runs cannot be seen.
      </p>

      <h2>
        Kinds <span className="grey">popular extensions of each</span>
      </h2>
      <TwoColumns rows={KIND_COUNTS.map(({ label, count }) => [count, label.charAt(0).toUpperCase() + label.slice(1)])} />
      <p className="note">
        Reach is also compared within a kind. The kind comes from words in the extension&apos;s own name, or its description when the name does not say. Without a clear match, or with too few to compare, the report leaves it out. It never changes points.
      </p>

      <h2>
        Facts <span className="grey">never score</span>
      </h2>
      <p className="note">
        Details also lists the work and AI sites an extension can read, and the tracking, error and settings services its code names. A service counts only by the full address data goes to, since ad blockers name trackers to block them. An address shows what the code could contact, not that it does.
      </p>

      <h2>Sources</h2>
      <p className="note">
        Harmful extensions: <a href="https://github.com/toborrm9/malicious_extension_sentry">Malicious Extension Sentry</a> (CC BY 4.0), which covers Chrome and Edge but not Firefox. Library flaws:{' '}
        <a href="https://github.com/RetireJS/retire.js">retire.js</a>.
      </p>
    </>
  );
}
