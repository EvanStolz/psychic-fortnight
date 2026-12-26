'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Target } from '@/lib/engine/input';
import type { Report } from '@/lib/engine/types';
import { reportFor } from '@/lib/ui/bulk';
import { useTitle } from '@/lib/ui/useTitle';
import { currentReport } from '@/lib/ui/useSave';
import { ReportView } from './ReportView';
import { Waiting } from './SavedView';

/** A report opened from a checked list. A new tab does not have the list, so there it is asked for, as the list check does. */
export function ListedView({ target: { store, id } }: { target: Target }) {
  const [asked, setAsked] = useState<{ report: Report } | { error: string } | null>(null);
  const report = reportFor(`${store}:${id}`) ?? (asked && 'report' in asked ? asked.report : null);
  useTitle(report?.package?.name);

  const wanted = !report && !asked;
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    currentReport({ store, id, version: '0' }).then(
      (answer) => here && setAsked({ report: answer }),
      (e: unknown) => here && setAsked({ error: e instanceof Error ? e.message : 'The check failed' }),
    );
    return () => {
      here = false;
    };
  }, [wanted, store, id]);

  const back = <Link href="/library/list">Your list</Link>;
  if (report) return <ReportView report={report} back={back} onRetry={() => setAsked(null)} />;
  return (
    <>
      <p className="back">{back}</p>
      <Waiting error={asked && 'error' in asked ? asked.error : null} onRetry={() => setAsked(null)} />
    </>
  );
}
