'use client';

import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import type { Update } from '@/lib/ui/compare';
import { standingOf, updateLine } from '@/lib/ui/compare';
import { download } from '@/lib/ui/download';
import { EXPORTS, exportText } from '@/lib/ui/exports';
import { extensions, headline, shortDay, STORAGE_ERROR, today } from '@/lib/ui/format';
import { shrinkIcon } from '@/lib/ui/icon';
import type { Entry } from '@/lib/ui/list';
import { keyOf, ListFileError, parseListFile } from '@/lib/ui/list';
import { savedPlace } from '@/lib/ui/place';
import { checkUpdates, resultFor, useUpdates } from '@/lib/ui/updates';
import { useList } from '@/lib/ui/useList';
import { useSave } from '@/lib/ui/useSave';
import { Go } from './Go';
import { FileBox, Icon, Level } from './parts';
import { RemindMe } from './RemindMe';

interface Item {
  entry: Entry;
  /** Null until it is checked. */
  update: Update | null;
}

const added = (e: Entry): string => e.history.at(-1)?.date ?? e.date;

/** The home page of anyone with extensions in their library: what changed, then everything else. */
export function LibraryView() {
  const { list, keep, setKeep, update } = useList();
  const updates = useUpdates();
  const save = useSave();
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [reminding, setReminding] = useState(false);
  const [saving, setSaving] = useState(false);

  // Newest first. The sort is stable, so extensions added the same day keep the order they were added in.
  const rows = [...list].sort((a, b) => added(b).localeCompare(added(a)));
  const items = rows.map((entry): Item => ({ entry, update: resultFor(updates, entry) }));
  const at = (standing: ReturnType<typeof standingOf>) => items.filter((i) => i.update && standingOf(i.update) === standing);
  const news = at('news').sort((a, b) => rank(b.update) - rank(a.update));
  const unknown = at('unknown');
  const waiting = items.filter((i) => !i.update);
  // Anything gone from its store has no new version to save.
  const savable = (from: Item[]) =>
    from.flatMap(({ entry, update: u }) => ((u?.kind === 'changed' || u?.kind === 'unsaved') && u.version !== null ? [{ saved: entry, report: u.report }] : []));
  const unseen = savable(items);
  const { progress, ran } = updates;

  const say = (text: string, bad = true) => setMessage({ text, bad });

  const open = async (file: File) => {
    try {
      if (file.size > 20 * 1024 * 1024) throw new ListFileError('That file is too large to be a saved library.');
      const entries = parseListFile(await file.text());
      // A file replaces the library only after the reviewer agrees.
      if (!window.confirm(`Replace your library of ${list.length} with the ${entries.length} in this file?`)) return;
      const small = await Promise.all(entries.map(async (e) => ({ ...e, icon: await shrinkIcon(e.icon) })));
      const result = update(() => small);
      if (result === 'ok') say(`Imported ${entries.length} from ${file.name}.`, false);
      else say(STORAGE_ERROR[result]);
    } catch (e) {
      say(e instanceof ListFileError ? e.message : 'That file could not be read.');
    }
  };

  const toggleKeep = () => {
    if (setKeep(!keep)) setMessage(null);
    else say('This browser is blocking storage, so the library stays in this tab only.');
  };

  const markAll = async () => {
    setSaving(true);
    const problem = await save(unseen);
    setSaving(false);
    if (problem) say(problem);
    else setMessage(null);
  };

  const status = progress
    ? `Checked ${progress.done} of ${progress.total}.${progress.waiting ? ' Pausing at the request limit.' : ''}`
    : `${ran ? `${extensions(list.length)}, tracked` : 'Tracked'} since ${shortDay(rows.map(added).reduce((a, b) => (a < b ? a : b), today()))}`;

  const markSeen =
    unseen.length > 0 && !progress ? (
      <p className="note">
        <button type="button" className="linkbtn" disabled={saving} onClick={() => void markAll()}>
          Mark all as seen
        </button>
      </p>
    ) : null;
  // It sits under the first group it does something for.
  const inNews = savable(news).length > 0;

  return (
    <>
      <div className="libhead">
        <div>
          <h1>{ran && !progress ? headline(news.map((i) => i.entry.date), unknown.length + waiting.length) : extensions(list.length)}</h1>
          <div className="meta" role="status">
            {status}
          </div>
        </div>
        <div className="actions">
          <button type="button" className="try" disabled={progress !== null} onClick={() => void checkUpdates(rows)}>
            {progress ? 'Checking' : ran ? 'Check again' : 'Check for updates'}
          </button>
          <button type="button" className="try" aria-expanded={reminding} onClick={() => setReminding(!reminding)}>
            Remind me
          </button>
        </div>
      </div>
      {reminding ? <RemindMe /> : null}
      {message ? (
        <p className={message.bad ? 'error note' : 'note'} role="status">
          {message.text}
        </p>
      ) : null}

      <Group items={news} loud />
      {inNews ? markSeen : null}
      {ran ? (
        <>
          <Group title="Could not be compared" items={unknown} />
          {inNews ? null : markSeen}
          <Group title="Nothing to report" items={at('quiet')} />
          <Group title="Not checked yet" items={waiting} />
        </>
      ) : (
        <Group items={items} />
      )}

      <details className="files">
        <summary>Save, import and storage</summary>
        <div className="libtools">
          <div className="saveas">
            <span className="muted">Save as</span>
            {EXPORTS.map((x) => (
              <button key={x.kind} type="button" className="try" onClick={() => download(x.file, exportText(x.kind, rows), x.type)}>
                {x.label}
              </button>
            ))}
            <button type="button" className="try" onClick={() => fileRef.current?.click()}>
              Import
            </button>
          </div>
          <label className="keep">
            <span>Remember in this browser</span>
            <input type="checkbox" role="switch" className="switch" checked={keep} onChange={toggleKeep} />
          </label>
        </div>
      </details>
      <FileBox box={fileRef} accept=".json,application/json" onPick={(file) => void open(file)} />
      {keep ? null : <p className="note">Nothing is stored. Reloading the page clears the library.</p>}
    </>
  );
}

/** Highest points first. One gone from the store with no details saved comes first too. */
function rank(u: Update | null): number {
  if (u?.kind === 'changed') return u.change.points;
  return u?.kind === 'unsaved' && u.alert ? 1000 : -1;
}

function Group({ title, items, loud = false }: { title?: string; items: Item[]; loud?: boolean }) {
  if (items.length === 0) return null;
  return (
    <section>
      {title ? <h2 className="grp">{title}</h2> : null}
      <div className={loud ? 'libcard' : 'libcard still'}>
        {items.map((item) => (
          <Row key={keyOf(item.entry)} item={item} loud={loud} />
        ))}
      </div>
    </section>
  );
}

function Row({ item: { entry, update: u }, loud }: { item: Item; loud: boolean }): ReactNode {
  const saved = `${entry.date === added(entry) ? 'Added' : 'Seen'} ${entry.date === today() ? 'today' : shortDay(entry.date)}`;
  const line = u && !(u.kind === 'same' && entry.date === today()) ? updateLine(u, entry) : saved;
  return (
    <Go to={savedPlace(keyOf(entry))} className="lib">
      <Icon icon={entry.icon} name={entry.name} />
      <span className="who">
        <span className="nm">{entry.name}</span>
        {loud ? <span className="why sm">{line}</span> : null}
      </span>
      <span className={loud ? 'line lg' : 'line'}>{line}</span>
      {loud ? (
        <span className="lv">
          {u?.kind === 'changed' ? <Level tier={u.change.tier} /> : null}
        </span>
      ) : null}
    </Go>
  );
}
