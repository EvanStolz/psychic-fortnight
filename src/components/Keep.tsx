'use client';

import { useState } from 'react';
import { useList } from '@/lib/ui/useList';

/** Whether this browser remembers the library. `warn` says what turning it off does, where the library is not on the page. */
export function Keep({ warn = false }: { warn?: boolean }) {
  const { list, keep, ready, setKeep } = useList();
  const [blocked, setBlocked] = useState(false);
  return (
    <>
      <label className="keep">
        <span>Remember in this browser</span>
        <input type="checkbox" role="switch" className="switch" checked={keep} disabled={!ready} onChange={() => setBlocked(!setKeep(!keep))} />
      </label>
      {warn && !keep && list.length > 0 ? <p className="note">Nothing is stored now. Reloading the page clears the library.</p> : null}
      {blocked ? (
        <p className="error" role="alert">
          This browser is blocking storage, so the library stays in this tab only.
        </p>
      ) : null}
    </>
  );
}
