// The rules, rendered from the same tables the engine scores with, so this page cannot drift from the code.

import type { Metadata } from 'next';
import Link from 'next/link';
import { PEERS, reachBounds } from '@/lib/engine/peers';
import { CHANGE_RULES, CODE_RULES, HARD_FAILS, LIBRARY_POINTS, PERMISSION_POINTS, REACH_RULES, REPUTATION_RULES, TIERS } from '@/lib/engine/rules';
import { RULES_VERSION } from '@/lib/engine/types';
import { day } from '@/lib/ui/format';

export const metadata: Metadata = { title: 'Method · CRX Sniffer' };

type Row = [points: string, text: string];

/** Groups labels that score the same, highest first. */
function byPoints(items: { points: number; label: string }[]): Row[] {
  const groups = new Map<number, string[]>();
  for (const { points, label } of items) {
    const labels = groups.get(points) ?? [];
    if (!labels.includes(label)) labels.push(label);
    groups.set(points, labels);
  }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([p, labels]) => [String(p), sentence(labels)]);
}

function sentence(labels: string[]): string {
  return labels.map((l, i) => (i === 0 || /^[A-Z]{2}/.test(l) ? l : l.charAt(0).toLowerCase() + l.slice(1))).join(', ');
}

function Rows({ rows }: { rows: Row[] }) {
  const half = Math.ceil(rows.length / 2);
  return (
    <div className="cols">
      {[rows.slice(0, half), rows.slice(half)].map((col, i) => (
        <div key={i}>
          {col.map(([p, text]) => (
            <div className="r" key={`${p}${text}`}>
              <span className="p">{p === '?' ? <span className="tag k4">?</span> : p}</span>
              <span>{text}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const range = (bounds: [number, number, number]) => [`0-${bounds[0]}`, `${bounds[0] + 1}-${bounds[1]}`, `${bounds[1] + 1}-${bounds[2]}`, `${bounds[2] + 1}+`];

export default function MethodPage() {
  const reach: Row[] = [
    ...byPoints([...Object.values(PERMISSION_POINTS).filter((p) => p.points > 0), ...Object.values(REACH_RULES)]),
    ['0', 'Storage, alarms, notifications, active tab, menus and other permissions with no reach'],
    ['?', 'Unknown permission shows as not analysed'],
  ];
  const [typical, wide] = reachBounds();
  const libs = Object.values(LIBRARY_POINTS);
  const code: Row[] = [...byPoints(Object.values(CODE_RULES)), [`${Math.min(...libs)}-${Math.max(...libs)}`, 'Library with a known flaw, by its worst flaw']];

  return (
    <div className="wrap">
      <h1>Method</h1>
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
        Percentages compare with {PEERS.count} popular Chrome and Firefox extensions, scored {day(PEERS.date)}. Narrow is the bottom fifth and Wide the top fifth.
      </p>

      <h2>Hard fails</h2>
      <div className="cols">
        {[Object.values(HARD_FAILS).slice(0, 3), Object.values(HARD_FAILS).slice(3)].map((col, i) => (
          <div key={i}>
            {col.map((label) => (
              <div className="r" key={label}>
                <span className="p">
                  <span className="dot f5" aria-hidden="true" />
                </span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <h2>
        Reach <span className="grey">optional permissions count half</span>
      </h2>
      <Rows rows={reach} />

      <h2>Code</h2>
      <Rows rows={code} />

      <h2>
        Reputation <span className="grey">users, ratings and badges never score</span>
      </h2>
      <Rows rows={byPoints(Object.values(REPUTATION_RULES))} />

      <h2>
        Change <span className="grey">against the version in your library</span>
      </h2>
      <Rows rows={[['New', 'Any new finding above, by its own points'], ...byPoints(Object.values(CHANGE_RULES))]} />
      <p className="note">
        Anything removed never scores. Domains are the addresses written in the code; one put together while it runs cannot be seen.
      </p>

      <div className="foot spaced">
        <Link href="/">Back to Check</Link>
        <Link href="/proof">Proof</Link>
        <span>
          Lists: <a href="https://github.com/toborrm9/malicious_extension_sentry">Malicious Extension Sentry</a> (CC BY 4.0)
        </span>
        <span>
          Libraries: <a href="https://github.com/RetireJS/retire.js">retire.js</a>
        </span>
      </div>
    </div>
  );
}
