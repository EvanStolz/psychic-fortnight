'use client';

import { useState } from 'react';
import type { Report } from '@/lib/engine/types';
import { canUpdate, entryOf } from '@/lib/ui/compare';
import { day, STORAGE_ERROR } from '@/lib/ui/format';
import { shrinkIcon } from '@/lib/ui/icon';
import type { SaveResult } from '@/lib/ui/list';
import { keyOf, remove, upsert } from '@/lib/ui/list';
import { useList } from '@/lib/ui/useList';
import { Glyph } from './parts';

/** One button: add the extension to the library, update an older saved version, or take it out again. */
export function AddToLibrary({ report }: { report: Report }) {
  const { list, ready, update } = useList();
  const [failed, setFailed] = useState<Exclude<SaveResult, 'ok'> | null>(null);
  if (!ready || !report.id || !report.package) return null;
  const { id, package: pkg } = report;
  const key = keyOf({ store: report.store, id });
  const saved = list.find((e) => keyOf(e) === key);

  const add = async () => {
    const entry = entryOf(report, await shrinkIcon(pkg.icon), saved);
    const result = entry ? update((l) => upsert(l, entry)) : 'ok';
    setFailed(result === 'ok' ? null : result);
  };

  // Saving needs the whole report. The button holds its place until then.
  if (report.pending) {
    return (
      <button type="button" className="add" disabled>
        {saved ? 'In library' : 'Add to library'}
      </button>
    );
  }
  // Without the code there is nothing whole to save.
  if (!saved && !report.snapshot) return null;
  if (saved && !canUpdate(saved, report)) {
    return (
      <button type="button" className="add on" aria-pressed="true" title="Remove from library" onClick={() => update((l) => remove(l, key))}>
        <Glyph path="M5 12l5 5 9-10" stroke={2.5} />
        In library
      </button>
    );
  }
  return (
    <div className="addwrap">
      <span>
        {saved ? (
          <span className="vwhy">
            v{saved.version} saved {day(saved.date, true)}
          </span>
        ) : null}
        <button type="button" className="add" onClick={() => void add()}>
          <Glyph path="M12 5v14M5 12h14" stroke={2.5} />
          {saved ? 'Update in library' : 'Add to library'}
        </button>
      </span>
      {failed ? (
        <div className="vwhy t5" role="alert">
          {STORAGE_ERROR[failed]}
        </div>
      ) : null}
    </div>
  );
}
