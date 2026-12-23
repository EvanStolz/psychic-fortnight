'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';

interface Props {
  name: string;
  year: number;
  result: { word: string; tag: string; why: string };
  story: string;
  source: string;
  /** What the library shows for the same attack. */
  update: ReactNode;
}

/** One known attack. It opens to what happened, and to how the bad update scores against the version before it. */
export function AttackRow({ name, year, result, story, source, update }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={open ? 'at-row open' : 'at-row'} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="nm">
          {name} <span className="grey">{year}</span>
        </span>
        <span>
          <span className={`tag ${result.tag}`}>{result.word}</span>
        </span>
        <span className="short">{result.why}</span>
        <span className="chev" aria-hidden="true">
          {open ? '−' : '+'}
        </span>
      </button>
      {open ? (
        <div className="story">
          <span className="show-sm">{result.why}. </span>
          {story}{' '}
          <a href={source} rel="noopener noreferrer" target="_blank">
            Source
          </a>
          <div>{update}</div>
        </div>
      ) : null}
    </>
  );
}
