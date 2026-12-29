'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEvent } from 'react';
import { GITHUB, SOURCE } from '@/lib/site';
import { goTo } from '@/lib/ui/place';
import { LabArt, noseDown } from './LabArt';

/** Always sent, so nothing jumps as a page loads. The styles hide it on the first page, which has the big sitting dog. */
export function Header() {
  const path = usePathname();
  // The library, a check and a saved extension are all views of the home page.
  const home = (e: MouseEvent) => {
    if (path !== '/' || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goTo('/');
  };
  return (
    <header>
      <Link href="/" className="dog" onClick={home} aria-label="CRX Sniffer home">
        <LabArt art={noseDown} />
      </Link>
    </header>
  );
}

export function Footer() {
  return (
    <footer>
      <Link href="/method">Method</Link>
      <Link href="/proof">Proof</Link>
      <Link href="/privacy">Privacy</Link>
      <a href={SOURCE}>Source code</a>
      <a href={GITHUB}>GitHub</a>
    </footer>
  );
}
