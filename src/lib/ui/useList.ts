'use client';

import type { Entry, SaveResult } from './list';
import { forget, load, save, STORAGE_KEY } from './list';
import { shared } from './shared';

// One shared copy of the library per tab. When the reviewer lets this browser keep it, it is saved to local storage
// and kept in step with other tabs; when they don't, it lives only in this tab's memory and is gone on reload.

interface Library {
  list: Entry[];
  /** Whether this browser remembers it. */
  keep: boolean;
  /** False until the page's script has read what is stored. */
  ready: boolean;
}

/** The only thing stored when keeping is off: the choice itself. */
const KEEP_KEY = 'crx-sniffer:keep';

const library = shared<Library>({ list: [], keep: true, ready: false }, () => {
  window.addEventListener('storage', ({ key }) => {
    if (key === STORAGE_KEY || key === KEEP_KEY) library.set(stored(library.get().list));
  });
  return stored([]);
});

/** What this browser holds. `inTab` is the library when it holds none. */
function stored(inTab: Entry[]): Library {
  const keep = mayKeep();
  return { list: keep ? load() : inTab, keep, ready: true };
}

function mayKeep(): boolean {
  try {
    return window.localStorage.getItem(KEEP_KEY) !== 'off';
  } catch {
    return false;
  }
}

/** Turns keeping on (saves the current library) or off (deletes the stored copy, keeps it in this tab only). */
function setKeep(on: boolean): boolean {
  const current = library.get();
  let ok = true;
  try {
    if (on) {
      window.localStorage.removeItem(KEEP_KEY);
      ok = save(current.list) === 'ok';
    } else {
      window.localStorage.setItem(KEEP_KEY, 'off');
      forget();
    }
  } catch {
    ok = false;
    forget();
  }
  library.set({ ...current, keep: on && ok });
  return ok;
}

/** Changes the library. When it cannot be saved, it stays as it was. */
function update(change: (list: Entry[]) => Entry[]): SaveResult {
  const current = library.get();
  const list = change(current.list);
  const result = current.keep ? save(list) : 'ok';
  if (result === 'ok') library.set({ ...current, list });
  return result;
}

export const useList = () => ({ ...library.use(), setKeep, update });
