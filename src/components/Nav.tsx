'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEvent } from 'react';
import { GITHUB, SOURCE } from '@/lib/site';
import { goTo } from '@/lib/ui/place';
import { sniffing } from '@/lib/ui/shared';
import { LabArt, noseDown } from './LabArt';

export function Header() {
  const path = usePathname();
  const noseIsDown = sniffing.use();
  // The library, a check and a saved extension are all views of the home page.
  const home = (e: MouseEvent) => {
    if (path !== '/' || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goTo('/');
  };
  // The first page has the big sitting dog and nowhere to go back to, so it has no header.
  if (path === '/' && !noseIsDown) return null;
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
