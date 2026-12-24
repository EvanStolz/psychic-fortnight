// Small pieces that several pages share.

import type { ReactNode, RefObject } from 'react';
import type { Tier } from '@/lib/engine/types';
import { TIER_NAME, TIER_STEPS, tierFill, tierText } from '@/lib/ui/format';

export type Row = [value: ReactNode, text: string];

/** A long list of short rows, in two columns where there is room. */
export function TwoColumns({ rows }: { rows: Row[] }) {
  const half = Math.ceil(rows.length / 2);
  return (
    <div className="cols">
      {[rows.slice(0, half), rows.slice(half)].map((column, i) => (
        <div key={i}>
          {column.map(([value, text]) => (
            <div className="r" key={text}>
              <span className="p">{value}</span>
              <span>{text}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** A tier in its color, then four short segments filled up to it. */
export function Level({ tier }: { tier: Tier | null }) {
  const filled = tier ? TIER_STEPS[tier] : 0;
  return (
    <>
      <span className={`tw ${tierText(tier)}`}>{tier ? TIER_NAME[tier] : '-'}</span>
      <span className="bar" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= filled ? `step ${tierFill(tier)}` : 'step'} />
        ))}
      </span>
    </>
  );
}

/** An extension's own icon, or the first letter of its name. */
export function Icon({ icon, name }: { icon: string | null | undefined; name: string }) {
  if (!icon) {
    return (
      <span className="ico letter" aria-hidden="true">
        {name.charAt(0).toUpperCase()}
      </span>
    );
  }
  // The icon is a data URL from the package itself; next/image adds nothing for it.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="ico" src={icon} alt="" />;
}

/** A small line drawing, from an SVG path. */
export function Glyph({ path, stroke = 2 }: { path: string; stroke?: number }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** A link to another site, in a new tab. */
export function Out({ url, children = 'Source' }: { url: string; children?: ReactNode }) {
  return (
    <a href={url} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  );
}

/** A hidden file box, opened by clicking `box` from a button. */
export function FileBox({ box, accept, onPick }: { box: RefObject<HTMLInputElement | null>; accept: string; onPick: (file: File) => void }) {
  return (
    <input
      ref={box}
      type="file"
      accept={accept}
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        // Cleared, so the same file can be picked twice in a row.
        e.target.value = '';
        if (file) onPick(file);
      }}
    />
  );
}
