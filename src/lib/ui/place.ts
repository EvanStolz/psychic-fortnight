'use client';

import { attempt } from '@/lib/engine/helpers';
import { shared } from './shared';

// Which view of the home page is open, kept after the # in the address. Browsers never send that part to a server, so
// opening a saved extension does not tell ours which one it is.

export const REPORT = 'report';

const read = (): string => attempt(() => decodeURIComponent(window.location.hash.slice(1))) ?? '';

const place = shared('', () => {
  window.addEventListener('popstate', syncPlace);
  window.addEventListener('hashchange', syncPlace);
  return read();
});
export const usePlace = place.use;

/** For when Next.js changes the address, which makes no event. */
export function syncPlace(): void {
  if (place.get() !== read()) place.set(read());
}

/** Opens a view of this page without asking the server for anything. */
export function goTo(address: string): void {
  // Next.js follows pushState. A plain # link leaves it an entry it cannot come back to.
  window.history.pushState(null, '', new URL(address, window.location.href).href);
  syncPlace();
  window.scrollTo(0, 0);
}

/** Starts the place of a report opened from a checked list. The extension's key follows. */
export const LISTED = 'list:';
export const listedPlace = (key: string): string => `/#${encodeURIComponent(LISTED + key)}`;

/** The address of a saved extension, by its key. */
export const savedPlace = (key: string): string => `/#${encodeURIComponent(key)}`;
