'use client';

import type { ReactNode } from 'react';
import { goTo } from '@/lib/ui/place';

/** A link to another view of the home page. It never asks the server for anything. An empty `to` is the page itself. */
export function Go({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        goTo(to);
      }}
    >
      {children}
    </a>
  );
}
