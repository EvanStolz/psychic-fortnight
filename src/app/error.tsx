'use client';

/** Shown when a page itself breaks. A failed check has its own message on the page. */
export default function PageError({ retry }: { retry: () => void }) {
  return (
    <>
      <h1 className="title-only">This page stopped working</h1>
      <p className="note">Your library is still saved in this browser.</p>
      <p>
        <button type="button" className="try" onClick={() => retry()}>
          Try again
        </button>
      </p>
    </>
  );
}
