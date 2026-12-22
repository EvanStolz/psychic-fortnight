'use client';

import { useState } from 'react';
import { PEERS, reachWord } from '@/lib/engine/peers';
import type { Axis, AxisName, Report, Tier } from '@/lib/engine/types';
import {
  AXIS_NAME,
  axisNotes,
  axisSummary,
  compact,
  day,
  findingTier,
  headline,
  metaLine,
  thousands,
  TIER_NAME,
  TIER_STEPS,
  tierFill,
  tierText,
} from '@/lib/ui/format';
import { AddToLibrary } from './AddToLibrary';

const WARNING_SIGNS: AxisName[] = ['code', 'reputation', 'change'];

export function ReportView({ report }: { report: Report }) {
  const pkg = report.package;

  return (
    <>
      {report.hardFails.length > 0 ? (
        <>
          <h2>Hard fail</h2>
          {report.hardFails.map((f) => (
            <div className="hard" key={f.rule}>
              <span>
                <span className="dot f5" aria-hidden="true" />
              </span>
              <span>
                {f.label}. {f.detail}{' '}
                {f.source ? (
                  <a href={f.source} rel="noopener noreferrer" target="_blank">
                    Source
                  </a>
                ) : null}
              </span>
            </div>
          ))}
        </>
      ) : null}

      <div className="top">
        {/* The icon is a data URL from the package itself; next/image adds nothing for it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {pkg?.icon ? <img className="logo" src={pkg.icon} alt="" /> : <span className="logo blank" />}
        <div>
          <h1>{pkg?.name ?? report.listing?.name ?? report.id ?? 'Unreadable package'}</h1>
          <div className="meta">{metaLine(report)}</div>
        </div>
        <div className="vbox">
          <AddToLibrary report={report} />
          <div className="vwhy">{headline(report)}</div>
        </div>
      </div>

      <h2 className="first">What it can reach</h2>
      <div className="axes">
        <AxisRow axis={report.axes.reach} report={report} />
      </div>

      <h2>Warning signs</h2>
      <div className="axes">
        {WARNING_SIGNS.map((name) => (
          <AxisRow key={name} axis={report.axes[name]} report={report} />
        ))}
      </div>
      <p className="note">
        Percent is the share of {PEERS.count} popular extensions with fewer points, not a safety grade. Wide reach is normal for password managers and ad
        blockers, so it has no color.
      </p>

      <h2>
        Store listing <span className="grey">not scored</span>
      </h2>
      {report.listing ? (
        <div className="strip">
          <Fig k="Users" v={report.listing.users === null ? '-' : thousands(report.listing.users)} />
          <Fig
            k="Rating"
            v={report.listing.rating === null ? '-' : `${report.listing.rating.toFixed(1)}${report.listing.ratingCount ? ` (${compact(report.listing.ratingCount)})` : ''}`}
          />
          <Fig k="Updated" v={report.listing.updated ? day(report.listing.updated) : '-'} />
          <Fig k="Publisher" v={report.listing.publisher.name ?? 'none listed'} />
        </div>
      ) : (
        <p className="note">{report.axes.reputation.gaps.find((g) => g.startsWith('Store listing')) ?? 'Not listed in a store.'}</p>
      )}
      {report.listing ? (
        <div className="foot">
          <a href={report.listing.url} rel="noopener noreferrer" target="_blank">
            Open listing
          </a>
          {report.listing.publisher.website ? (
            <a href={report.listing.publisher.website} rel="noopener noreferrer nofollow" target="_blank">
              Publisher website
            </a>
          ) : null}
          {report.listing.privacyPolicy ? (
            <a href={report.listing.privacyPolicy} rel="noopener noreferrer nofollow" target="_blank">
              Privacy policy
            </a>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** One row with its result. It opens to the points behind it and where each was found. */
function AxisRow({ axis, report }: { axis: Axis; report: Report }) {
  const [open, setOpen] = useState(false);
  const { name, share, tier } = axis;
  const notes = axisNotes(axis);
  const expandable = axis.findings.length > 0 || notes.length > 0;
  const isOpen = expandable && open;
  return (
    <>
      <button
        type="button"
        className={!expandable ? 'ax flat' : isOpen ? 'ax open' : 'ax'}
        onClick={() => expandable && setOpen(!open)}
        aria-expanded={expandable ? isOpen : undefined}
      >
        <span className="name">{AXIS_NAME[name]}</span>
        <span className="tier">
          {name === 'reach' && share !== null ? (
            <>
              <span className="tw">{reachWord(share)}</span>
              <span className="meter" aria-hidden="true">
                <span style={{ width: `${Math.max(share, 3)}%` }} />
              </span>
            </>
          ) : (
            <>
              <span className={`tw ${tierText(tier)}`}>{tier ? TIER_NAME[tier] : '-'}</span>
              <TierBar tier={tier} />
            </>
          )}
        </span>
        <span className="pts">
          <span className="num">{share === null ? '-' : `${share}%`}</span>
        </span>
        <span className="sum">{axisSummary(axis, report)}</span>
        <span className="chev" aria-hidden="true">
          {!expandable ? '' : isOpen ? '−' : '+'}
        </span>
      </button>
      {isOpen ? (
        <div className="detail">
          {axis.findings.map((f) => (
            <div className="li" key={f.rule}>
              <span className="n">
                <span className="num">{f.points}</span>
              </span>
              <span className="l">
                <span className={`dot ${tierFill(findingTier(f.points, name))}`} aria-hidden="true" />
                <span className="lt">{f.label}</span>
              </span>
            </div>
          ))}
          {axis.findings.length > 0 ? (
            <div className="li total">
              <span className="n">
                <span className={tier ? `num ${tierText(tier)}` : 'num'}>{axis.points}</span>
              </span>
              <span className="l">{share === null ? 'Total' : `Total, above ${share}%`}</span>
            </div>
          ) : null}
          {notes.map((n) => (
            <div className="where" key={n}>
              {n}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** Four short segments, filled up to the tier. */
function TierBar({ tier }: { tier: Tier | null }) {
  const filled = tier ? TIER_STEPS[tier] : 0;
  return (
    <span className="bar" aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={i <= filled ? `step ${tierFill(tier)}` : 'step'} />
      ))}
    </span>
  );
}

function Fig({ k, v }: { k: string; v: string }) {
  return (
    <div className="fig">
      <div className="k">{k}</div>
      <div className="v" title={v}>
        {v}
      </div>
    </div>
  );
}
