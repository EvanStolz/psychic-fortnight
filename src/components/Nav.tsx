'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEvent } from 'react';
import { GITHUB, SOURCE } from '@/lib/site';
import { goTo } from '@/lib/ui/place';
import { sniffing } from '@/lib/ui/shared';
import { LabArt, noseDown } from './LabArt';

const PAGES = [
  { href: '/', label: 'Library' },
  { href: '/privacy', label: 'Privacy' },
];

export function Header() {
  const path = usePathname();
  const noseIsDown = sniffing.use();
  // The library, a check and a saved extension are all views of the home page.
  const home = (e: MouseEvent) => {
    if (path !== '/' || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goTo('/');
  };
  return (
    <header>
      {/* The home page has the big sitting dog, so the small one keeps its space but stays out of sight there. */}
      <Link href="/" className={path === '/' && !noseIsDown ? 'dog off' : 'dog'} onClick={home} aria-label="CRX Sniffer home">
        <LabArt art={noseDown} />
      </Link>
      <nav aria-label="Pages">
        {PAGES.map((p) => (
          <Link key={p.href} href={p.href} onClick={p.href === '/' ? home : undefined} aria-current={path === p.href || (p.href === '/' && path.startsWith('/library/')) ? 'page' : undefined}>
            {p.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer>
      <Link href="/method">Method</Link>
      <Link href="/proof">Proof</Link>
      <a href={SOURCE}>Source code</a>
      <a href={GITHUB}>GitHub</a>
    </footer>
  );
}
