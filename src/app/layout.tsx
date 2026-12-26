import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Footer, Header } from '@/components/Nav';
import { PITCH, SITE, TAGLINE } from '@/lib/site';
import { STORAGE_KEY } from '@/lib/ui/list';
import './globals.css';

export const metadata: Metadata = {
  title: { default: SITE, template: `%s · ${SITE}` },
  description: `${TAGLINE}. ${PITCH}`,
  openGraph: { siteName: SITE, type: 'website' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = { themeColor: '#1b1b1b', width: 'device-width', initialScale: 1 };

/**
 * The server cannot know whether this browser has a library, so every page it sends starts as the one for someone new.
 * This hides that until the page's own script has looked, or it would flash by on each visit.
 */
const HIDE_FIRST = `try{if(location.search||location.hash||/"entries":\\[\\{/.test(localStorage.getItem('${STORAGE_KEY}')))document.documentElement.classList.add('away')}catch{}`;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: HIDE_FIRST }} />
        <div className="page">
          <Header />
          <main>{children}</main>
          <Footer />
        </div>
      </body>
    </html>
  );
}
