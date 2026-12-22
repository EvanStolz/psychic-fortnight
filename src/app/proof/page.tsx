// How the checks do on known attacks and on popular extensions. The attacks are scored when the site is built, and the
// totals come from scripts/peers.mjs, so this page cannot say more than the engine does.

import type { Metadata } from 'next';
import Link from 'next/link';
import { AttackRow } from '@/components/AttackRow';
import { TierBar } from '@/components/ReportView';
import type { Attack } from '@/lib/engine/attacks';
import { ATTACKS, checkPackage, checkUpdate } from '@/lib/engine/attacks';
import { PEERS, reachWord, shareBelow } from '@/lib/engine/peers';
import peers from '@/lib/engine/peers.json';
import proof from '@/lib/engine/proof.json';
import { HARD_FAILS, tierFor } from '@/lib/engine/rules';
import type { Report, Tier } from '@/lib/engine/types';
import { AXIS_NAME, compact, day, firstTwo, TIER_NAME, TIER_STEPS, tierText } from '@/lib/ui/format';

export const metadata: Metadata = { title: 'Proof · CRX Sniffer' };

const TIERS = Object.keys(TIER_NAME) as Tier[];

const FAILS: [rule: string, label: string][] = [
  ['malware', HARD_FAILS.malware],
  ['strips-headers', HARD_FAILS.stripsHeaders],
  ['off-store-updates', HARD_FAILS.offStoreUpdates],
  ['remote-code', HARD_FAILS.remoteCode],
  ['obfuscated-network', HARD_FAILS.obfuscatedNetwork],
  ['signature', HARD_FAILS.signature],
];

const MISSES = [
  'Harmful code a server sends after you install',
  'A small bad update, beyond naming any new domain',
  'What compiled (WebAssembly) code does',
  'Whether a wide-reaching extension uses its reach honestly',
];

const percent = (n: number): string => `${((100 * n) / PEERS.count).toFixed(1)}%`;

/** Caught is a hard fail, flagged is any warning sign above Low, and the rest is a miss. */
function resultOf(report: Report): { word: string; tag: string; why: string } {
  const fail = report.hardFails[0];
  if (fail) return { word: 'Caught', tag: 'k2', why: fail.label };
  const { code } = report.axes;
  if (code.tier && code.tier !== 'low') return { word: 'Flagged', tag: 'k3', why: `Code ${TIER_NAME[code.tier]}: ${firstTwo(code.findings.map((f) => f.label)).toLowerCase()}` };
  return { word: 'Missed', tag: 'k5', why: `Code Low, ${reachWord(report.axes.reach.share ?? 0).toLowerCase()} reach` };
}

async function Attacked({ attack }: { attack: Attack }) {
  const [first, update] = await Promise.all([checkPackage(attack.first), checkUpdate(attack.update)]);
  return (
    <AttackRow
      name={attack.name}
      year={attack.year}
      story={attack.story}
      source={attack.source}
      result={resultOf(first)}
      update={
        <>
          As an update in your library: <span className={tierText(update.tier)}>{TIER_NAME[update.tier]}</span>, {update.points} points: {firstTwo(update.findings.map((f) => f.label)).toLowerCase()}.
        </>
      }
    />
  );
}

export default function ProofPage() {
  const fails = FAILS.map(([rule, label]): [number, string] => [(proof.hardFails as Record<string, number>)[rule] ?? 0, label]).sort((a, b) => b[0] - a[0]);
  const inTier = (axis: 'code' | 'reputation', tier: Tier): number => peers[axis].reduce((sum, [points = 0, n = 0]) => sum + (tierFor(points) === tier ? n : 0), 0);
  const figures = [
    ['Checked', String(proof.count)],
    ['Every check ran', percent(proof.complete)],
    ['Hard fail', `${proof.hardFailed} (${percent(proof.hardFailed)})`],
    ['Typical time', `${(proof.medianMs / 1000).toFixed(2)} s`],
  ];

  return (
    <div className="wrap">
      <h1>Proof</h1>
      <div className="meta">
        {proof.count} popular extensions, scored {day(proof.date)} · rules v{proof.rulesVersion}
      </div>

      <h2>
        Known attacks <span className="grey">first check only</span>
      </h2>
      {Object.values(ATTACKS).map((a) => (
        <Attacked key={a.name} attack={a} />
      ))}
      <p className="note">Harmless copies rebuilt from public reports, since the originals are gone from the store.</p>

      <h2>Popular extensions</h2>
      <div className="strip">
        {figures.map(([k, v]) => (
          <div className="fig" key={k}>
            <div className="k">{k}</div>
            <div className="v">{v}</div>
          </div>
        ))}
      </div>
      <table className="tb spaced">
        <thead>
          <tr>
            <th aria-label="Warning sign" />
            {TIERS.map((t) => (
              <th key={t} className={`t${TIER_STEPS[t] + 1}`}>
                {TIER_NAME[t]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(['code', 'reputation'] as const).map((axis) => (
            <tr key={axis}>
              <td>{AXIS_NAME[axis]}</td>
              {TIERS.map((t) => (
                <td key={t}>{percent(inTier(axis, t))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <h2>
        Hard fails <span className="grey">popular extensions with each</span>
      </h2>
      <div className="cols">
        {[fails.slice(0, 3), fails.slice(3)].map((col, i) => (
          <div key={i}>
            {col.map(([n, label]) => (
              <div className="r" key={label}>
                <span className="p">{n}</span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <h2>
        Most used <span className="grey">Chrome</span>
      </h2>
      <table className="tb">
        <thead>
          <tr>
            <th aria-label="Extension" />
            <th className="hide-sm">Users</th>
            <th>Reach</th>
            <th>Code</th>
            <th>Reputation</th>
          </tr>
        </thead>
        <tbody>
          {proof.mostUsed.map((x) => (
            <tr key={x.id}>
              <td className="nm">
                {x.hardFail ? <span className="dot f5" role="img" aria-label="Hard fail" /> : null}
                <Link href={`/?q=chrome:${x.id}`} prefetch={false}>
                  {x.name}
                </Link>
              </td>
              <td className="hide-sm plain">{compact(x.users)}</td>
              <td className="plain">{reachWord(shareBelow('reach', x.reach))}</td>
              {[x.code, x.reputation].map((points, i) => (
                <td key={i}>
                  <span className="g">
                    <span className={`tw ${tierText(tierFor(points))}`}>{TIER_NAME[tierFor(points)]}</span>
                    <TierBar tier={tierFor(points)} />
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">A red dot marks a hard fail. Open an extension to see why.</p>

      <h2>What it misses</h2>
      <ul className="miss">
        {MISSES.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>

      <div className="foot spaced">
        <Link href="/">Back to Check</Link>
        <Link href="/method">Method</Link>
      </div>
    </div>
  );
}
