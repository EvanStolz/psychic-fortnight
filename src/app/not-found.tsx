import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <>
      <h1 className="title-only">Page not found</h1>
      <p className="note">
        <Link href="/">Go to the home page</Link>
      </p>
    </>
  );
}
