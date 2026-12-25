'use client';

import { useState } from 'react';
import type { Report } from '@/lib/engine/types';
import { canUpdate } from '@/lib/ui/compare';
import type { Entry } from '@/lib/ui/list';
import { keyOf, remove } from '@/lib/ui/list';
import { useList } from '@/lib/ui/useList';
import { useSave } from '@/lib/ui/useSave';
import { Glyph } from './parts';

/** Asks first when there is a history to lose. */
export const mayRemove = (entry: Entry): boolean => entry.history.length < 2 || window.confirm(`Remove ${entry.name} and its history?`);

/** One button: add the extension to the library, mark a newer version as seen, or take it out again. */
export function AddToLibrary({ report }: { report: Report }) {
  const { list, ready, update } = useList();
  const save = useSave();
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!ready || !report.id || !report.package) return null;
  const key = keyOf({ store: report.store, id: report.id });
  const saved = list.find((e) => keyOf(e) === key);

  // Saving needs the whole report. The button holds its place until then.
  if (report.pending) return <Button label={saved ? 'In library' : ADD} disabled />;
  // Without the code there is nothing whole to save.
  if (!saved && !report.snapshot) return null;
  if (saved && !canUpdate(saved, report)) {
    return (
      <button type="button" className="add on" aria-pressed="true" title="Remove from library" onClick={() => mayRemove(saved) && update((l) => remove(l, key))}>
        <Glyph path="M5 12l5 5 9-10" stroke={2.5} />
        <span>
          <span className="lg">In library</span>
          <span className="sm">Added</span>
        </span>
      </button>
    );
  }
  const add = async () => {
    setSaving(true);
    setFailed(await save([{ report, saved }]));
    setSaving(false);
  };
  return (
    <>
      <Button label={saved ? 'Mark as seen' : ADD} disabled={saving} onClick={() => void add()} />
      {failed ? (
        <div className="vwhy t5" role="alert">
          {failed}
        </div>
      ) : null}
    </>
  );
}

const ADD = 'Add to library';

function Button({ label, disabled, onClick }: { label: string; disabled: boolean; onClick?: () => void }) {
  return (
    <button type="button" className="add" disabled={disabled} onClick={onClick}>
      {label === ADD ? (
        <span>
          Add<span className="lg"> to library</span>
        </span>
      ) : (
        label
      )}
    </button>
  );
}
