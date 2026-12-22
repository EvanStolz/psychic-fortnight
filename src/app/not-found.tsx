import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className="wrap">
      <h1>Page not found</h1>
      <p className="note">
        <Link href="/">Check an extension</Link> or open <Link href="/library">your library</Link>.
      </p>
    </div>
  );
}
