import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Footer, Header } from '@/components/Nav';
import { PITCH, SITE, TAGLINE } from '@/lib/site';
import './globals.css';

export const metadata: Metadata = {
  title: { default: SITE, template: `%s · ${SITE}` },
  description: `${TAGLINE}. ${PITCH}`,
  openGraph: { siteName: SITE, type: 'website' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = { themeColor: '#1b1b1b', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="page">
          <Header />
          <main>{children}</main>
          <Footer />
        </div>
      </body>
    </html>
  );
}
