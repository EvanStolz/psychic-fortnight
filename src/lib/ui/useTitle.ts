'use client';

import { useEffect } from 'react';
import { SITE } from '@/lib/site';

/** The tab and the browser's history name the extension on screen. */
export function useTitle(name: string | undefined): void {
  useEffect(() => {
    if (!name) return;
    document.title = `${name} · ${SITE}`;
    return () => {
      document.title = SITE;
    };
  }, [name]);
}
