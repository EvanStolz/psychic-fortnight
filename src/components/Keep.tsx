'use client';

import { useState } from 'react';
import { useList } from '@/lib/ui/useList';

/** Whether this browser remembers the library. */
export function Keep() {
  const { keep, ready, setKeep } = useList();
  const [blocked, setBlocked] = useState(false);
  return (
    <>
      <label className="keep">
        <span>Remember in this browser</span>
        <input type="checkbox" role="switch" className="switch" checked={keep} disabled={!ready} onChange={() => setBlocked(!setKeep(!keep))} />
      </label>
      {blocked ? (
        <p className="error" role="alert">
          This browser is blocking storage, so the library stays in this tab only.
        </p>
      ) : null}
    </>
  );
}
