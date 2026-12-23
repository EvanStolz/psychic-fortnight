'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import type { Excerpt } from '@/lib/engine/excerpt';
import type { Report } from '@/lib/engine/types';
import type { Row } from '@/lib/ui/rows';
import { gapsOf, rowsOf } from '@/lib/ui/rows';

/** Every finding in one table. On a wide screen the code sits beside it; on a phone it opens under the row. */
export function Findings({ report }: { report: Report }) {
  const rows = rowsOf(report);
  const gaps = gapsOf(report);
  // Kept by its rule, since more rows arrive once the code has been read.
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  // The first finding with code to show is the one on screen at the start.
  const row = rows.find((r) => r.rule === picked) ?? rows.find((r) => r.excerpts.length > 0) ?? rows[0];

  return (
    <div className="split">
      <div className="list">
        <div className="fh">
          <span>Points</span>
          <span>Finding</span>
          <span>Where</span>
        </div>
        {rows.map((r) => {
          const on = r === row;
          return (
            <Fragment key={r.rule}>
              <button
                type="button"
                className={`f${on ? ' on' : ''}${on && open ? ' open' : ''}`}
                aria-expanded={on && open}
                onClick={() => {
                  setPicked(r.rule);
                  setOpen(!(on && open));
                }}
              >
                <span className={r.points === null ? 't5' : undefined}>{r.points ?? 'Fail'}</span>
                <span className="nm">{r.label}</span>
                <span className="at">{r.where}</span>
              </button>
              {on && open ? <Source row={r} manifest={report.manifest} /> : null}
            </Fragment>
          );
        })}
        {report.pending ? <div className="f still muted"><span>-</span><span>Code</span><span className="at">Reading…</span></div> : null}
        {rows.length === 0 && !report.pending ? <div className="f still"><span>0</span><span>Nothing found</span></div> : null}
        {gaps.map((g) => (
          <div className="f still muted" key={g}>
            <span>-</span>
            <span>{g}</span>
            <span className="at">Not analysed</span>
          </div>
        ))}
      </div>
      {row ? (
        <aside className="pane" aria-label="Source code">
          <Source key={row.rule} row={row} manifest={report.manifest} />
        </aside>
      ) : null}
    </div>
  );
}

/** What a finding means, then the lines it came from. They are shown as text and never run. */
function Source({ row, manifest }: { row: Row; manifest: string | null }) {
  return (
    <div className="src">
      {row.why ? <p className="why">{row.why}</p> : null}
      {row.excerpts.map((e) => (
        <Code key={`${e.path}:${e.hit}`} excerpt={e} manifest={manifest} />
      ))}
      {row.more.length > 0 ? (
        <ul className="also">
          {row.more.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
      {row.source ? (
        <p className="why">
          <a href={row.source} rel="noopener noreferrer" target="_blank">
            Source
          </a>
        </p>
      ) : null}
    </div>
  );
}

function Code({ excerpt: e, manifest }: { excerpt: Excerpt; manifest: string | null }) {
  const box = useRef<HTMLPreElement>(null);
  // The manifest is short enough to show whole.
  const whole = e.path === 'manifest.json' && manifest !== null;
  const lines = whole ? manifest.split(/\r?\n/) : e.lines;
  const from = whole ? 1 : e.from;
  const last = from + lines.length - 1;

  useEffect(() => {
    const pre = box.current;
    const hit = pre?.querySelector<HTMLElement>('.hit');
    if (pre && hit) pre.scrollTop = hit.offsetTop - pre.offsetTop - pre.clientHeight / 3;
  }, [e]);

  return (
    <>
      <div className="path">
        <b>{e.path}</b>
        <span className="muted">{whole ? `${lines.length} lines` : e.mark ? `Part of line ${e.hit}` : `Lines ${from} to ${last}`}</span>
      </div>
      {/* Focusable, so the keyboard can scroll it. */}
      <pre ref={box} className={e.mark && !whole ? 'packed' : undefined} tabIndex={0} aria-label={e.path}>
        {lines.map((text, i) => {
          const n = from + i;
          return (
            <span key={n} className={n === e.hit ? 'l hit' : 'l'} data-n={n}>
              {e.mark && !whole ? (
                <>
                  {text.slice(0, e.mark[0])}
                  <mark>{text.slice(e.mark[0], e.mark[1])}</mark>
                  {text.slice(e.mark[1])}
                </>
              ) : (
                text || ' '
              )}
            </span>
          );
        })}
      </pre>
    </>
  );
}
