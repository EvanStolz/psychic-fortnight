import { tierFor } from '@/lib/engine/rules';
import { AXIS_NAME, shortDay, tierFill } from '@/lib/ui/format';
import type { Look } from '@/lib/ui/history';

const AXES = ['reach', 'code', 'reputation'] as const;

/** Every version looked at, newest first, with what was new and how the points moved. */
export function History({ looks }: { looks: Look[] }) {
  return (
    <div className="hist" role="table" aria-label="History">
      <div className="hrow head" role="row">
        <span role="columnheader">Looked</span>
        <span role="columnheader">Version</span>
        <span role="columnheader">What was new</span>
        {AXES.map((axis) => (
          <span key={axis} role="columnheader" className="pt">
            {AXIS_NAME[axis]}
          </span>
        ))}
      </div>
      {looks.map((look, i) => (
        <Row key={`${look.date}:${look.version}:${looks.length - i}`} look={look} before={looks[i + 1]} />
      ))}
    </div>
  );
}

function Row({ look, before }: { look: Look; before?: Look }) {
  // Points can only be compared when both came from the same rules.
  const moves = AXES.map((axis) => {
    const [now, then] = [look.points[axis], before?.rules === look.rules ? before.points[axis] : null];
    return { axis, now, then: then === now ? null : then };
  });
  const moved = moves.filter((m) => m.then !== null && m.now !== null);
  return (
    <div className="hrow" role="row">
      <span role="cell" className="when">
        {shortDay(look.date)}
      </span>
      <span role="cell" className="muted ver">
        {look.version ? `v${look.version}` : '-'}
      </span>
      <div role="cell" className="what">
        <News look={look} first={!before} sameVersion={before?.version === look.version} />
        {moved.length > 0 ? <p className="sm muted">{moved.map((m) => `${AXIS_NAME[m.axis]} ${m.then} to ${m.now}`).join(', ')} points</p> : null}
      </div>
      {moves.map(({ axis, now, then }) => (
        <span key={axis} role="cell" className="pt muted">
          {then !== null && now !== null ? (
            <>
              {then} to <b>{now}</b>
            </>
          ) : (
            (now ?? '-')
          )}
        </span>
      ))}
    </div>
  );
}

function News({ look: { found, notes }, first, sameVersion }: { look: Look; first: boolean; sameVersion: boolean }) {
  const plain = first ? 'Added to library' : found && !found.length && !sameVersion ? 'New version, nothing scored' : null;
  return (
    <>
      {found?.map(([points, label, where], i) => (
        <p key={i} className="new">
          <span className={`dot ${tierFill(tierFor(points))}`} aria-hidden="true" />
          <span>
            {label} <span className="muted">{where}</span>
          </span>
        </p>
      ))}
      {plain ? <p className="muted">{plain}</p> : null}
      {notes.map((note) => (
        <p key={note} className="muted">
          {note}
        </p>
      ))}
    </>
  );
}
