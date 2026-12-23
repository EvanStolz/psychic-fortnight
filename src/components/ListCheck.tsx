'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { parseTargets } from '@/lib/engine/input';
import { reachWord } from '@/lib/engine/peers';
import type { Axis, Report } from '@/lib/engine/types';
import type { Bulk, Item, Outcome } from '@/lib/ui/bulk';
import { checkList, clearList, entriesToAdd, inOrder, listCount, listCsv, MAX_LIST, storeNames, useBulk } from '@/lib/ui/bulk';
import { download } from '@/lib/ui/download';
import { STORAGE_ERROR, STORE_NAME, summaryParts, TIER_NAME, tierText } from '@/lib/ui/format';
import { shrinkIcon } from '@/lib/ui/icon';
import { upsert } from '@/lib/ui/list';
import { useList } from '@/lib/ui/useList';
import { TierBar } from './TierBar';

/** Pastes many extensions, checks them all, and adds them to the library. */
export function ListCheck() {
  const bulk = useBulk();
  return bulk.items.length > 0 ? <Results bulk={bulk} /> : <Paste />;
}

function Paste() {
  const [text, setText] = useState('');
  const { targets, skipped } = parseTargets(text);
  const count = Math.min(targets.length, MAX_LIST);
  const found = [
    `${targets.length} ${targets.length === 1 ? 'extension' : 'extensions'} found`,
    ...(targets.length > MAX_LIST ? [`Only the first ${MAX_LIST} will be checked`] : []),
    ...(skipped > 0 ? [`${skipped} ${skipped === 1 ? 'line has' : 'lines have'} no ID and will be skipped`] : []),
  ];
  return (
    <>
      <Back />
      <h1>Check a list</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          window.scrollTo(0, 0);
          void checkList(targets);
        }}
      >
        <textarea
          className="paste"
          aria-label="Extension IDs or store links"
          placeholder="Paste extension IDs or store links, an exported spreadsheet, or a browser policy"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
        />
        <div className="run">
          <button type="submit" className="go" disabled={count === 0}>
            {count > 0 ? `Check ${count}` : 'Check'}
          </button>
          <span className="muted" role="status">
            {text.trim() ? found.join('. ') : `Up to ${MAX_LIST} at a time`}
          </span>
        </div>
      </form>
      <p className="lock">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="4" y="11" width="16" height="10" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        <span>Our server sees each extension ID, so it can download that extension. Nothing else you paste leaves this browser.</span>
      </p>
    </>
  );
}

function Back() {
  return (
    <p className="back">
      <Link href="/library">Library</Link>
    </p>
  );
}

function Results({ bulk }: { bulk: Bulk }) {
  const router = useRouter();
  const { list, ready, update } = useList();
  const [error, setError] = useState<string | null>(null);
  const rows = inOrder(bulk.items);
  const adding = ready && !bulk.running ? entriesToAdd(rows, list) : [];

  const add = async () => {
    const entries = await Promise.all(adding.map(async (e) => ({ ...e, icon: await shrinkIcon(e.icon) })));
    // Added from the bottom up, so the library keeps this order.
    const result = update((l) => entries.reduceRight(upsert, l));
    if (result === 'ok') router.push('/library');
    else setError(STORAGE_ERROR[result]);
  };

  return (
    <>
      <Back />
      <h1>{bulk.running ? 'Checking your list' : 'Your list'}</h1>
      <div className="meta" role="status">
        {listCount(bulk)}
      </div>
      {bulk.running ? null : (
        <div className="libtools">
          <div className="saveas">
            <button type="button" className="try" disabled={adding.length === 0} onClick={() => void add()}>
              {adding.length > 0 ? `Add ${adding.length} to library` : 'All in library'}
            </button>
            <button type="button" className="try" onClick={() => download('crx-sniffer-list.csv', listCsv(rows), 'text/csv')}>
              Save as CSV
            </button>
            <button type="button" className="try" onClick={clearList}>
              New list
            </button>
          </div>
          <span className="vwhy">Hard fails first, then anything not checked, then the most warnings.</span>
        </div>
      )}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {rows.length > 0 ? (
        <table className="t lt">
          <thead>
            <tr>
              <th>Extension</th>
              <th>Reach</th>
              <th>Code warnings</th>
              <th>Reputation warnings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Row key={`${r.target.store}:${r.target.id}`} item={r} />
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}

function Row({ item: { target, outcome } }: { item: Item & { outcome: Outcome } }) {
  if (outcome.kind === 'report') return <Checked report={outcome.report} />;
  const fails = outcome.kind === 'gone' ? outcome.hardFails : [];
  const why = outcome.kind === 'gone' ? `Not in ${storeNames(outcome.stores)}` : outcome.reason;
  return (
    <tr>
      <td>
        <div className="ex">
          <span className="ico letter" aria-hidden="true">
            ?
          </span>
          <div className="who">
            <div className="nm mono">{target.id}</div>
            <div className="why" title={why}>
              {fails.length > 0 ? <span className="t5">Hard fail: {fails.map((f) => f.label).join(', ')}. </span> : null}
              {why}
            </div>
          </div>
        </div>
      </td>
      <td colSpan={3} className="muted">
        Not analysed
      </td>
    </tr>
  );
}

function Checked({ report }: { report: Report }) {
  const { store, id, package: pkg, hardFails, axes } = report;
  const name = pkg?.name ?? id ?? '';
  const version = `${store ? `${STORE_NAME[store]}, ` : ''}v${pkg?.version ?? '?'}`;
  return (
    <tr>
      <td>
        <div className="ex">
          {pkg?.icon ? (
            // The icon is a data URL from the package itself; next/image adds nothing for it.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="ico" src={pkg.icon} alt="" />
          ) : (
            <span className="ico letter" aria-hidden="true">
              {name.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="who">
            <div className="nm">
              <Link href={`/?q=${encodeURIComponent(`${store}:${id}`)}`} prefetch={false}>
                {name}
              </Link>
            </div>
            <div className="why">
              {hardFails.length > 0 ? <span className="t5">Hard fail: {hardFails.map((f) => f.label).join(', ')}</span> : null}
              <span className="lg">
                {hardFails.length > 0 ? '. ' : ''}
                {version}
              </span>
              {/* Phones have no room for the other columns, so they get them in words. */}
              {hardFails.length === 0 ? (
                <span className="sm">
                  {summaryParts(report).map(({ text, tier }, i) => (
                    <span key={text}>
                      {i > 0 ? ', ' : ''}
                      <span className={tier ? tierText(tier) : undefined}>{text}</span>
                    </span>
                  ))}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </td>
      <td title={axes.reach.status === 'partial' ? 'Not every check could run' : undefined}>
        <span className="lv">
          <span className="rw">{axes.reach.share === null ? '-' : reachWord(axes.reach.share)}</span>
          <span className="num">{axes.reach.points}</span>
        </span>
      </td>
      <Level axis={axes.code} />
      <Level axis={axes.reputation} />
    </tr>
  );
}

function Level({ axis: { status, tier, points } }: { axis: Axis }) {
  if (status === 'not-analysed') return <td className="muted">Not analysed</td>;
  return (
    <td title={status === 'partial' ? 'Not every check could run' : undefined}>
      <span className="lv">
        <span className={`tw ${tierText(tier)}`}>{tier ? TIER_NAME[tier] : '-'}</span>
        <TierBar tier={tier} />
        <span className="num">
          {points}
          {status === 'partial' ? '+' : ''}
        </span>
      </span>
    </td>
  );
}
