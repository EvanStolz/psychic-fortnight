'use client';

import { useState } from 'react';
import type { ScoredAxis } from '@/lib/engine/axes';
import { reachWord, shareBelow, spread } from '@/lib/engine/peers';
import type { Snapshot } from '@/lib/engine/snapshot';
import type { Axis, Report } from '@/lib/engine/types';
import { changeRow } from '@/lib/ui/compare';
import { kindStanding, metaLine, standing, TIER_NAME, tierText } from '@/lib/ui/format';
import type { Entry } from '@/lib/ui/list';
import { keyOf } from '@/lib/ui/list';
import { useList } from '@/lib/ui/useList';
import { AddToLibrary } from './AddToLibrary';
import { Details } from './Details';
import { Findings } from './Findings';

const TABS = ['Findings', 'Details'] as const;

/** `codeError` says why the code could not be read, when the rest of the report could be made. */
export function ReportView({ report, codeError, onRetry }: { report: Report; codeError?: string; onRetry: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Findings');
  const { list } = useList();
  const { id, store, axes, package: pkg } = report;
  const saved = id ? list.find((e) => keyOf(e) === keyOf({ store, id })) : undefined;
  const before = saved?.baseline ?? null;

  return (
    <>
      <div className="title">
        {/* The icon is a data URL from the package itself; next/image adds nothing for it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {pkg?.icon ? <img src={pkg.icon} alt="" /> : null}
        <div>
          <h1>
            <span>Extension report:</span> {pkg?.name ?? report.listing?.name ?? id ?? 'Unreadable package'}
          </h1>
          <p>{metaLine(report)}</p>
        </div>
        <AddToLibrary report={report} />
      </div>

      {report.hardFails.length > 0 ? (
        <div className="fails">
          {report.hardFails.map((f) => (
            <p key={f.rule}>
              <b>Hard fail: {f.label}.</b> {f.detail}{' '}
              {f.source ? (
                <a href={f.source} rel="noopener noreferrer" target="_blank">
                  Source
                </a>
              ) : null}
            </p>
          ))}
        </div>
      ) : null}

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'Details' ? (
        <Details report={report} />
      ) : (
        <>
          <div className="sum">
            <Score title="Reach" name="reach" axis={axes.reach} report={report} before={before} />
            {codeError ? (
              <div>
                <h2>Code warnings</h2>
                <div className="big muted">Not analysed</div>
                <p className="cap" role="alert">
                  {codeError}
                </p>
                <p className="cap">
                  <button type="button" className="linkbtn" onClick={onRetry}>
                    Try again
                  </button>
                </p>
              </div>
            ) : (
              <Score title="Code warnings" name="code" axis={axes.code} report={report} before={before} />
            )}
            <Score title="Reputation warnings" name="reputation" axis={axes.reputation} report={report} before={before} />
          </div>
          {saved && !report.pending ? <Changes saved={saved} report={report} /> : null}
          <Findings report={report} />
        </>
      )}
    </>
  );
}

/** One result with its points, and where they fall among popular extensions. */
function Score({ title, name, axis, report, before }: { title: string; name: ScoredAxis; axis: Axis; report: Report; before: Snapshot | null }) {
  const { points, tier, share } = axis;
  if (report.pending && name === 'code') {
    return (
      <div className="reading">
        <h2>{title}</h2>
        <div className="big muted" role="status">
          Reading…
        </div>
        <div className="bars" />
        <p className="cap">Large extensions can take ten seconds.</p>
      </div>
    );
  }
  if (share === null) {
    return (
      <div>
        <h2>{title}</h2>
        <div className="big muted">Not analysed</div>
      </div>
    );
  }
  const { bars, step, mine } = spread(name, points);
  const most = Math.max(...bars);
  const caption = standing(name, points);
  const kind = name === 'reach' ? kindStanding(report) : null;
  // Shares can only be compared when both were scored by the same rules.
  const then = before?.rulesVersion === report.rulesVersion ? before.points[name] : null;
  const was = then === null || then === points ? '' : `, ${shareBelow(name, then)}% when saved`;
  return (
    <div>
      <h2>{title}</h2>
      <div className="big">
        <span className={name === 'reach' ? undefined : tierText(tier)}>{name === 'reach' ? reachWord(share) : tier ? TIER_NAME[tier] : '-'}</span>
        <small>
          {points} {points === 1 ? 'point' : 'points'}
        </small>
      </div>
      <div className={`bars ${name === 'reach' ? '' : tierText(tier)}`} role="img" aria-label={caption}>
        {bars.map((n, i) => (
          <i
            key={i}
            className={i === mine ? 'me' : undefined}
            style={{ height: `${(100 * n) / most}%` }}
            title={`${i * step}${i === bars.length - 1 ? ' or more' : ` to ${(i + 1) * step - 1}`} points: ${n} extensions`}
          />
        ))}
      </div>
      <p className="cap">
        {caption}
        {was}
        {axis.status === 'partial' ? '. Not every check could run' : ''}
      </p>
      {kind ? <p className="cap">{kind}</p> : null}
    </div>
  );
}

/** What is new since the version in the library. Hidden while it is the same version with nothing to say. */
function Changes({ saved, report }: { saved: Entry; report: Report }) {
  const { axis, summary, notes } = changeRow(saved, report);
  const same = saved.version === report.package?.version;
  if (same && axis.status === 'scored' && axis.findings.length === 0) return null;
  return (
    <table className="t changes">
      <thead>
        <tr>
          <th>Points</th>
          <th>Changed since you saved it</th>
        </tr>
      </thead>
      <tbody>
        {axis.findings.map((f) => (
          <tr key={f.rule}>
            <td>{f.points}</td>
            <td>
              {f.label} <span className="muted">{f.where.join(', ')}</span>
            </td>
          </tr>
        ))}
        {axis.findings.length > 0 ? (
          <tr>
            <td className={tierText(axis.tier)}>
              <b>{axis.points}</b>
            </td>
            <td>
              Total, <span className={tierText(axis.tier)}>{axis.tier ? TIER_NAME[axis.tier] : ''}</span>
            </td>
          </tr>
        ) : (
          <tr>
            <td>{axis.status === 'not-analysed' ? '-' : 0}</td>
            <td>{summary}</td>
          </tr>
        )}
        {[...new Set([...axis.gaps, ...notes])]
          .filter((n) => n !== summary)
          .map((n) => (
            <tr key={n}>
              <td />
              <td className="muted">{n}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}
