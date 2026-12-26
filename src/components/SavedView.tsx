'use client';

import { useEffect, useState } from 'react';
import type { Report } from '@/lib/engine/types';
import { canMark, fromReport, savedFails, standingOf, updateLine, updateLook } from '@/lib/ui/compare';
import { shortDay, STORE_SITE } from '@/lib/ui/format';
import type { Entry } from '@/lib/ui/list';
import { keyOf, remove } from '@/lib/ui/list';
import { goTo } from '@/lib/ui/place';
import { noteResult, resultFor, useUpdates } from '@/lib/ui/updates';
import { useList } from '@/lib/ui/useList';
import { currentReport, useSave } from '@/lib/ui/useSave';
import { mayRemove } from './AddToLibrary';
import { Go } from './Go';
import { History } from './History';
import type { Tab } from './ReportView';
import { Heading, ReportTab } from './ReportView';

/** A saved extension. Its history is in this browser already, so opening it sends nothing. The other tabs ask the store. */
export function SavedView({ entry }: { entry: Entry }) {
  const { update } = useList();
  const found = resultFor(useUpdates(), entry);
  const save = useSave();
  const [tab, setTab] = useState<Tab>('History');
  const [asked, setAsked] = useState<Asked>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const known = found && 'report' in found ? found.report : null;
  const report = known ?? (asked && 'report' in asked ? asked.report : null);
  const look = found ? updateLook(found, entry) : null;

  const wanted = entry.store !== null && tab !== 'History' && !report && !asked;
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    currentReport(entry).then(
      (answer) => {
        if (!here) return;
        setAsked({ report: answer });
        // It may be a newer version, which then belongs in the history and can be marked as seen.
        noteResult(entry, fromReport(entry, answer));
      },
      (e: unknown) => here && setAsked({ error: e instanceof Error ? e.message : 'The check failed' }),
    );
    return () => {
      here = false;
    };
  }, [wanted, entry]);

  const markSeen = async () => {
    setSaving(true);
    setProblem(await save([{ report: known, saved: entry }]));
    setSaving(false);
  };
  const takeOut = () => {
    if (!mayRemove(entry)) return;
    goTo('/');
    update((l) => remove(l, keyOf(entry)));
  };

  return (
    <>
      <Heading
        back={<Go to="/">Library</Go>}
        icon={entry.icon}
        name={entry.name}
        meta={`${entry.store ? STORE_SITE[entry.store] : 'Your file'}, version ${entry.version}, seen ${shortDay(entry.date)}`}
        action={
          <div className="actions">
            {found && canMark(found, entry) ? (
              <button type="button" className="add" disabled={saving} onClick={() => void markSeen()}>
                Mark as seen
              </button>
            ) : null}
            <button type="button" className="add plain" onClick={takeOut}>
              Remove
            </button>
          </div>
        }
        tabs={['History', 'Findings', 'Details']}
        tab={tab}
        onTab={setTab}
      />
      {problem ? (
        <p className="error note" role="alert">
          {problem}
        </p>
      ) : null}
      {tab === 'History' ? (
        <>
          {savedFails(entry).length > 0 ? (
            <div className="fails">
              <p>
                <b>Hard fail: {savedFails(entry).join(', ')}.</b> Seen {shortDay(entry.date)}.
              </p>
            </div>
          ) : null}
          {found && !look && standingOf(found) === 'unknown' ? <p className="note">Could not be compared. {updateLine(found, entry)}.</p> : null}
          <History looks={look ? [look, ...entry.history] : entry.history} />
        </>
      ) : entry.store === null ? (
        <p className="status">This came from a file, which is not kept. Open the file again to see this.</p>
      ) : report ? (
        <ReportTab tab={tab} report={report} before={entry.baseline} onRetry={() => setAsked(null)} />
      ) : (
        <Waiting error={asked && 'error' in asked ? asked.error : null} onRetry={() => setAsked(null)} />
      )}
    </>
  );
}

/** What came back when a tab asked the store for the current report. */
type Asked = { report: Report } | { error: string } | null;

/** Shown until a report that was asked for comes. */
export function Waiting({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (!error) {
    return (
      <p className="status" role="status">
        Reading… Large extensions can take ten seconds.
      </p>
    );
  }
  return (
    <div className="status" role="alert">
      <p className="error">{error}.</p>
      <div className="under">
        <button type="button" className="linkbtn" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}
