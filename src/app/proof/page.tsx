// How the checks do on known attacks and on popular extensions. The attacks are scored when the site is built, and the
// totals come from scripts/peers.mjs, so this page cannot say more than the engine does.

import type { Metadata } from 'next';
import Link from 'next/link';
import { AttackRow } from '@/components/AttackRow';
import type { Row } from '@/components/parts';
import { Level, TwoColumns } from '@/components/parts';
import type { Attack } from '@/lib/engine/attacks';
import { ATTACKS, checkPackage, checkUpdate } from '@/lib/engine/attacks';
import { PEERS, reachWord, shareBelow } from '@/lib/engine/peers';
import peers from '@/lib/engine/peers.json';
import proof from '@/lib/engine/proof.json';
import { HARD_FAILS, tierFor } from '@/lib/engine/rules';
import type { Report, Tier } from '@/lib/engine/types';
import { AXIS_NAME, compact, day, firstTwo, thousands, TIER_NAME, TIER_STEPS, tierText } from '@/lib/ui/format';

export const metadata: Metadata = { title: 'Proof' };

const TIERS = Object.keys(TIER_NAME) as Tier[];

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
  if (fail) return { word: 'Caught', tag: 't2', why: fail.label };
  const { code } = report.axes;
  if (code.tier && code.tier !== 'low') return { word: 'Flagged', tag: 't3', why: `Code ${TIER_NAME[code.tier]}: ${firstTwo(code.findings.map((f) => f.label)).toLowerCase()}` };
  return { word: 'Missed', tag: 't5', why: `Code Low, ${reachWord(report.axes.reach.share ?? 0).toLowerCase()} reach` };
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
  const failed: Record<string, number | undefined> = proof.hardFails;
  const fails = Object.entries(HARD_FAILS).map(([rule, { label }]): Row => [failed[rule] ?? 0, label]).sort((a, b) => Number(b[0]) - Number(a[0]));
  const inTier = (axis: 'code' | 'reputation', tier: Tier): number => peers[axis].reduce((sum, [points = 0, n = 0]) => sum + (tierFor(points) === tier ? n : 0), 0);
  const figures = [
    ['Checked', thousands(proof.count)],
    ['Every check ran', percent(proof.complete)],
    ['Hard fail', `${proof.hardFailed} (${percent(proof.hardFailed)})`],
    ['Typical time', `${(proof.medianMs / 1000).toFixed(2)} s`],
  ];

  return (
    <>
      <h1 className="title-only">Proof</h1>
      <div className="meta">
        {thousands(proof.count)} popular extensions, scored {day(proof.date)} · rules v{proof.rulesVersion}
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
      <p className="note">The malware list has no Firefox add-ons, so none of those were looked for on it. The figures leave that out.</p>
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
      <TwoColumns rows={fails} />

      <h2>
        Most used <span className="grey">Chrome, of those checked</span>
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
                    <Level tier={tierFor(points)} />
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
    </>
  );
}
