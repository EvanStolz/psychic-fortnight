import type { ReactNode } from 'react';
import { reachWord } from '@/lib/engine/peers';
import type { Axis, Report } from '@/lib/engine/types';
import { STORE_NAME, summaryParts, tierText } from '@/lib/ui/format';
import { Icon, Level } from './parts';

/** The table that one check and a checked list share. `last` heads the column for a row's button. */
export function ReportTable({ last, children }: { last?: string; children: ReactNode }) {
  return (
    <table className={last ? 't lt one' : 't lt'}>
      <thead>
        <tr>
          <th>Extension</th>
          <th>Reach</th>
          <th>Code warnings</th>
          <th>Reputation warnings</th>
          {last ? <th aria-label={last} /> : null}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/** A report in one row. `link` wraps its name, and `action` is a button at the end. */
export function ReportRow({ report, link, action }: { report: Report; link: (name: string) => ReactNode; action?: ReactNode }) {
  const { store, id, package: pkg, listing, hardFails, axes, pending } = report;
  const name = pkg?.name ?? listing?.name ?? id ?? 'Unreadable package';
  const version = [store && STORE_NAME[store], pkg ? `v${pkg.version}` : 'the package could not be read'].filter(Boolean).join(', ');
  return (
    <tr>
      <td>
        <div className="ex">
          <Icon icon={pkg?.icon} name={name} />
          <div className="who">
            <div className="nm">{link(name)}</div>
            <div className="why">
              {hardFails.length > 0 ? <span className="t5">Hard fail: {hardFails.map((f) => f.label).join(', ')}</span> : null}
              <span className="lg">
                {hardFails.length > 0 ? '. ' : ''}
                {version}
              </span>
              {/* Phones have no room for the other columns, so they get them in words. */}
              {hardFails.length === 0 ? <span className="sm">{pending ? 'Reading the code…' : <Summary report={report} />}</span> : null}
            </div>
          </div>
        </div>
      </td>
      {axes.reach.share === null ? (
        <td className="muted">Not analysed</td>
      ) : (
        <td title={axes.reach.status === 'partial' ? 'Not every check could run' : undefined}>
          <span className="lv">
            <span className="rw">{reachWord(axes.reach.share)}</span>
            <span className="num">
              {axes.reach.points}
              {axes.reach.status === 'partial' ? '+' : ''}
            </span>
          </span>
        </td>
      )}
      {pending ? <td className="muted">Reading…</td> : <Warnings axis={axes.code} />}
      <Warnings axis={axes.reputation} />
      {action ? <td>{action}</td> : null}
    </tr>
  );
}

function Summary({ report }: { report: Report }) {
  return summaryParts(report).map(({ text, tier }, i) => (
    <span key={text}>
      {i > 0 ? ', ' : ''}
      <span className={tier ? tierText(tier) : undefined}>{text}</span>
    </span>
  ));
}

function Warnings({ axis: { status, tier, points } }: { axis: Axis }) {
  if (status === 'not-analysed') return <td className="muted">Not analysed</td>;
  return (
    <td title={status === 'partial' ? 'Not every check could run' : undefined}>
      <span className="lv">
        <Level tier={tier} />
        <span className="num">
          {points}
          {status === 'partial' ? '+' : ''}
        </span>
      </span>
    </td>
  );
}
