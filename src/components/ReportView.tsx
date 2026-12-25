'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import type { ScoredAxis } from '@/lib/engine/axes';
import { plural } from '@/lib/engine/helpers';
import { reachWord, shareBelow, spread } from '@/lib/engine/peers';
import type { Snapshot } from '@/lib/engine/snapshot';
import type { Report } from '@/lib/engine/types';
import { newLook } from '@/lib/ui/compare';
import { kindStanding, metaLine, standing, TIER_NAME, tierText } from '@/lib/ui/format';
import { keyOf } from '@/lib/ui/list';
import { useList } from '@/lib/ui/useList';
import { AddToLibrary } from './AddToLibrary';
import { Details } from './Details';
import { Findings } from './Findings';
import { History } from './History';
import { Out } from './parts';

export type Tab = 'History' | 'Findings' | 'Details';

/** The top of an extension's page: where it came from, its name, a button and the tabs. */
export function Heading({ back, icon, name, meta, action, tabs, tab, onTab }: { back: ReactNode; icon?: string | null; name: string; meta: string; action: ReactNode; tabs: Tab[]; tab: Tab; onTab: (tab: Tab) => void }) {
  return (
    <>
      <p className="back">{back}</p>
      <div className="title">
        {/* The icon is a data URL from the package itself; next/image adds nothing for it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {icon ? <img src={icon} alt="" /> : null}
        <div>
          <h1>{name}</h1>
          <p>{meta}</p>
        </div>
        {action}
      </div>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => onTab(t)}>
            {t}
          </button>
        ))}
      </div>
    </>
  );
}

interface Problem {
  /** Why the code could not be read, when the rest of the report could be made. */
  codeError?: string;
  onRetry: () => void;
}

/** The report on a check, in full. */
export function ReportView({ report, back, ...problem }: { report: Report; back: ReactNode } & Problem) {
  const { list } = useList();
  const { id, store, package: pkg } = report;
  const saved = id ? list.find((e) => keyOf(e) === keyOf({ store, id })) : undefined;
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = picked === 'History' && !saved ? 'Findings' : (picked ?? 'Findings');
  const fresh = saved && !report.pending ? newLook(saved, report) : null;

  return (
    <>
      <Heading
        back={back}
        icon={pkg?.icon}
        name={pkg?.name ?? report.listing?.name ?? id ?? 'Unreadable package'}
        meta={metaLine(report)}
        action={<AddToLibrary report={report} />}
        tabs={saved ? ['History', 'Findings', 'Details'] : ['Findings', 'Details']}
        tab={tab}
        onTab={setPicked}
      />
      {tab === 'History' && saved ? <History looks={fresh ? [fresh, ...saved.history] : saved.history} /> : null}
      {tab !== 'History' ? <ReportTab tab={tab} report={report} before={saved?.baseline ?? null} {...problem} /> : null}
    </>
  );
}

/** One of the two tabs that need the report itself. `before` is the saved version. */
export function ReportTab({ tab, report, before, codeError, onRetry }: { tab: 'Findings' | 'Details'; report: Report; before: Snapshot | null } & Problem) {
  return (
    <>
      <HardFails report={report} />
      {tab === 'Details' ? (
        <Details report={report} />
      ) : (
        <>
          <div className="sum">
            <Score title="Reach" name="reach" report={report} before={before} />
            {codeError ? (
              <Unscored title="Code warnings">
                <p className="cap" role="alert">
                  {codeError}
                </p>
                <p className="cap">
                  <button type="button" className="linkbtn" onClick={onRetry}>
                    Try again
                  </button>
                </p>
              </Unscored>
            ) : (
              <Score title="Code warnings" name="code" report={report} before={before} />
            )}
            <Score title="Reputation warnings" name="reputation" report={report} before={before} />
          </div>
          <Findings report={report} />
        </>
      )}
    </>
  );
}

export function HardFails({ report }: { report: Report }) {
  if (report.hardFails.length === 0) return null;
  return (
    <div className="fails">
      {report.hardFails.map((f) => (
        <p key={f.rule}>
          <b>Hard fail: {f.label}.</b> {f.detail} {f.source ? <Out url={f.source} /> : null}
        </p>
      ))}
    </div>
  );
}

/** One result with its points, and where they fall among popular extensions. */
function Score({ title, name, report, before }: { title: string; name: ScoredAxis; report: Report; before: Snapshot | null }) {
  const { points, tier, share, status } = report.axes[name];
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
  if (share === null) return <Unscored title={title} />;
  const { bars, step, mine } = spread(name, points);
  const most = Math.max(...bars);
  const caption = standing(name, points);
  const isReach = name === 'reach';
  const kind = isReach ? kindStanding(report) : null;
  // Shares can only be compared when both were scored by the same rules.
  const then = before?.rulesVersion === report.rulesVersion ? before.points[name] : null;
  const was = then === null || then === points ? '' : `, ${shareBelow(name, then)}% when saved`;
  return (
    <div>
      <h2>{title}</h2>
      <div className="big">
        <span className={isReach ? undefined : tierText(tier)}>{isReach ? reachWord(share) : tier ? TIER_NAME[tier] : '-'}</span>
        <small>
          {plural(points, 'point')}
        </small>
      </div>
      <div className={`bars ${isReach ? '' : tierText(tier)}`} role="img" aria-label={caption}>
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
        {status === 'partial' ? '. Not every check could run' : ''}
      </p>
      {kind ? <p className="cap">{kind}</p> : null}
    </div>
  );
}

function Unscored({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h2>{title}</h2>
      <div className="big muted">Not analysed</div>
      {children}
    </div>
  );
}
