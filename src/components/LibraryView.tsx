'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { askStore } from '@/lib/ui/ask';
import { download } from '@/lib/ui/download';
import { EXPORTS, exportText } from '@/lib/ui/exports';
import type { Update } from '@/lib/ui/compare';
import { entryOf, updateLine } from '@/lib/ui/compare';
import { day, entryLine, findingTier, libraryCount, STORAGE_ERROR, TIER_NAME, tierFill, tierText, updateCount } from '@/lib/ui/format';
import { shrinkIcon } from '@/lib/ui/icon';
import type { Entry } from '@/lib/ui/list';
import { keyOf, ListFileError, parseListFile, remove, upsert } from '@/lib/ui/list';
import { checkUpdates, resultFor, useUpdates } from '@/lib/ui/updates';
import { useList } from '@/lib/ui/useList';
import { dozedOff, LabArt } from './LabArt';
import { TierBar } from './TierBar';

type News = Extract<Update, { kind: 'changed' | 'unsaved' }>;

export function LibraryView() {
  const { list, ready, keep, setKeep, update } = useList();
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const updates = useUpdates();
  // Newest first. The sort is stable, so extensions added the same day keep the order they were added in.
  const rows = [...list].sort((a, b) => b.date.localeCompare(a.date));
  const checked = rows.map((entry) => ({ entry, update: resultFor(updates, entry) }));
  // What changed goes first, highest points at the top.
  const news = checked.flatMap(({ entry, update: u }) => (u?.kind === 'changed' || u?.kind === 'unsaved' ? [{ entry, update: u }] : [])).sort((a, b) => rank(b.update) - rank(a.update));
  const quiet = checked.filter(({ update: u }) => u?.kind !== 'changed' && u?.kind !== 'unsaved');
  const failures = quiet.filter(({ update: u }) => u?.kind === 'failed').length;
  const changes = news.filter(({ update: u }) => u.kind === 'changed').length;
  const status = updates.progress
    ? `Checked ${updates.progress.done} of ${updates.progress.total}.${updates.progress.waiting ? ' Pausing at the request limit.' : ''}`
    : checked.some((c) => c.update)
      ? updateCount({ changed: changes, unsaved: news.length - changes, failed: failures })
      : '';

  const open = async (file: File) => {
    try {
      if (file.size > 20 * 1024 * 1024) throw new ListFileError('That file is too large to be a saved library.');
      const entries = parseListFile(await file.text());
      // A file replaces the library only after the reviewer agrees, when there is something to lose.
      if (list.length > 0 && !window.confirm(`Replace your library of ${list.length} with the ${entries.length} in this file?`)) return;
      const small = await Promise.all(entries.map(async (e) => ({ ...e, icon: await shrinkIcon(e.icon) })));
      const result = update(() => small);
      setMessage(result === 'ok' ? { text: `Imported ${entries.length} from ${file.name}.`, bad: false } : { text: STORAGE_ERROR[result], bad: true });
    } catch (e) {
      setMessage({ text: e instanceof ListFileError ? e.message : 'That file could not be read.', bad: true });
    }
  };

  const toggleKeep = () => {
    if (!setKeep(!keep)) setMessage({ text: 'This browser is blocking storage, so the library stays in this tab only.', bad: true });
    else setMessage(null);
  };

  const saveNew = async (entry: Entry, found: News) => {
    try {
      const report = found.report ?? (await askStore(entry, true).then((r) => (r.status === 'report' ? r.report : null)));
      const next = report && entryOf(report, await shrinkIcon(report.package?.icon ?? null), entry);
      if (!next) throw new Error('This version could not be read');
      const result = update((l) => upsert(l, next));
      setMessage(result === 'ok' ? null : { text: STORAGE_ERROR[result], bad: true });
    } catch (e) {
      setMessage({ text: `${entry.name} was not saved. ${e instanceof Error ? e.message : 'The check failed'}.`, bad: true });
    }
  };

  return (
    <>
      <div className="libhead">
        <div>
          <h1>Your library</h1>
          <div className="meta" role={updates.progress ? undefined : 'status'}>
            {ready ? `${libraryCount(list.length, keep)} ${status}` : ' '}
          </div>
        </div>
        <div className="actions">
          <button type="button" className="try" disabled={list.length === 0 || updates.progress !== null} onClick={() => void checkUpdates(rows)}>
            {updates.progress ? 'Checking' : 'Check for updates'}
          </button>
          <Link className="try" href="/library/list">
            Check a list
          </Link>
          <button type="button" className="try" onClick={() => fileRef.current?.click()}>
            Import
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void open(file);
          }}
        />
      </div>

      <div className="libtools">
        <div className="saveas">
          <span className="muted">Save as</span>
          {EXPORTS.map((x) => (
            <button key={x.kind} type="button" className="try" disabled={list.length === 0} onClick={() => download(x.file, exportText(x.kind, rows), x.type)}>
              {x.label}
            </button>
          ))}
        </div>
        <label className="keep">
          <span>Remember in this browser</span>
          <input type="checkbox" role="switch" className="switch" checked={keep} onChange={toggleKeep} />
        </label>
      </div>
      {message ? (
        <p className={message.bad ? 'error' : 'note'} role="status">
          {message.text}
        </p>
      ) : null}

      <section className="card libcard" aria-label="Saved extensions">
        {ready && rows.length === 0 ? (
          <div className="empty">
            <LabArt art={dozedOff} size={3.5} />
            <p>
              Nothing here yet. <Link href="/">Check an extension</Link>, or <Link href="/library/list">a whole list</Link>, to add it.
            </p>
          </div>
        ) : (
          <>
            {news.map(({ entry, update: u }) => (
              <NewsRow key={keyOf(entry)} entry={entry} found={u} onSave={() => saveNew(entry, u)} onRemove={() => update((l) => remove(l, keyOf(entry)))} />
            ))}
            {quiet.map(({ entry, update: u }) => (
              <Row key={keyOf(entry)} entry={entry} failed={u?.kind === 'failed' ? u.reason : null} onRemove={() => update((l) => remove(l, keyOf(entry)))} />
            ))}
          </>
        )}
      </section>

      {keep ? null : <p className="note">Nothing is stored. Reloading the page clears the library.</p>}
    </>
  );
}

/** An extension gone from the store with no details saved still belongs above one with nothing to report. */
function rank(u: News): number {
  return u.kind === 'changed' ? u.change.points : u.alert ? 1000 : -1;
}

/** Links to it need `prefetch={false}`, or opening the library sends saved IDs in web addresses, which the host logs. */
function reportLink(e: Entry): string | null {
  return e.store ? `/?q=${encodeURIComponent(`${e.store}:${e.id}`)}` : null;
}

function Icon({ entry: e }: { entry: Entry }) {
  if (!e.icon) {
    return (
      <span className="ico letter" aria-hidden="true">
        {e.name.charAt(0).toUpperCase()}
      </span>
    );
  }
  // The icon is a data URL saved with the extension; next/image adds nothing for it.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="ico" src={e.icon} alt="" />;
}

/** A row that changed. It opens to the math and what to do about it. */
function NewsRow({ entry: e, found, onSave, onRemove }: { entry: Entry; found: News; onSave: () => Promise<void>; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const change = found.kind === 'changed' ? found.change : null;
  const tier = change?.tier ?? null;
  const href = reportLink(e);
  const moved = found.version !== null && found.version !== e.version;
  const facts = [
    `${moved ? `v${e.version} to v${found.version}` : `v${e.version}`}, saved ${day(e.date, true)}`,
    ...(change ? [...change.gaps, ...change.notes] : ['No earlier details saved, so there is nothing to compare']),
  ];
  return (
    <>
      <button type="button" className={open ? 'lib open' : 'lib'} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon entry={e} />
        <span className="who">
          <span className="nm">{e.name}</span>
          <span className="why">{updateLine(found, e)}</span>
        </span>
        <span className="chg">
          <span className={`tw ${tierText(tier)}`}>{tier ? TIER_NAME[tier] : '-'}</span>
          <TierBar tier={tier} />
          <span className="num">{change ? change.points : '-'}</span>
        </span>
        <span className="chev2" aria-hidden="true">
          {open ? '−' : '+'}
        </span>
      </button>
      {open ? (
        <div className="more">
          {change?.findings.map((f) => (
            <div className="ln" key={f.rule}>
              <span className="num">{f.points}</span>
              <span className={`dot ${tierFill(findingTier(f.points, 'change'))}`} aria-hidden="true" />
              <span>
                {f.label} <span className="grey">{f.where.join(', ')}</span>
              </span>
            </div>
          ))}
          {change && change.findings.length > 0 ? (
            <div className="ln sumln">
              <span className={`num ${tierText(tier)}`}>{change.points}</span>
              <span>Total</span>
            </div>
          ) : null}
          <div className="facts">
            {facts.map((f) => (
              <div key={f}>{f}</div>
            ))}
          </div>
          <div className="saveas">
            {href && found.version !== null ? (
              <Link className="try" href={href} prefetch={false}>
                Open report
              </Link>
            ) : null}
            {found.version !== null ? (
              <button
                type="button"
                className="try"
                disabled={saving}
                onClick={() => {
                  setSaving(true);
                  void onSave().finally(() => setSaving(false));
                }}
              >
                {moved ? 'Save new version' : 'Save details'}
              </button>
            ) : null}
            <button type="button" className="try" onClick={onRemove}>
              Remove
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Row({ entry: e, failed, onRemove }: { entry: Entry; failed: string | null; onRemove: () => void }) {
  const href = reportLink(e);
  const line = failed ? `Not checked: ${failed}` : entryLine(e);
  return (
    <div className="lib">
      <Icon entry={e} />
      <div className="who">
        <div className="nm">{href ? <Link href={href} prefetch={false}>{e.name}</Link> : e.name}</div>
        <div className="why" title={line}>
          {line}
        </div>
      </div>
      <span className="when">{day(e.date, true)}</span>
      <button type="button" className="x" onClick={onRemove} aria-label={`Remove ${e.name}`} title="Remove">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
