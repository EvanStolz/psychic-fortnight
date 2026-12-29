'use client';

import { useSyncExternalStore } from 'react';

/** State that every part of the page shares. It lives in this tab's memory. */
export interface Shared<T> {
  get(): T;
  set(next: T): void;
  use(): T;
}

/** `initial` is also what the server renders. `load` reads the first value in the browser, when that is another one. */
export function shared<T>(initial: T, load: () => T = () => initial): Shared<T> {
  let state: { value: T } | null = null;
  const listeners = new Set<() => void>();
  const get = (): T => (state ??= { value: load() }).value;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    get,
    set(value) {
      state = { value };
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(subscribe, get, () => initial),
  };
}

/** Whether the home page needs the header, with its sniffing dog: always, except on the first page. */
export const sniffing = shared(false);
