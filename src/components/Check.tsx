'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { InputError, parseLink, parseTarget } from '@/lib/engine/input';
import type { Report } from '@/lib/engine/types';
import { errorIn, readReports, withoutCode } from '@/lib/ui/reports';
import { sniffing } from '@/lib/ui/shared';
import { keyOf } from '@/lib/ui/list';
import { goTo, LISTED, REPORT, syncPlace, usePlace } from '@/lib/ui/place';
import { useImport } from '@/lib/ui/useImport';
import { useList } from '@/lib/ui/useList';
import { useTitle } from '@/lib/ui/useTitle';
import { AddToLibrary } from './AddToLibrary';
import { Go } from './Go';
import { Home, OtherWays, SearchForm } from './Home';
import { LibraryView } from './LibraryView';
import { ListedView } from './ListedView';
import { FileBox } from './parts';
import { ReportRow, ReportTable } from './ReportRow';
import { ReportView } from './ReportView';
import { SavedView } from './SavedView';

type State = { kind: 'idle' } | { kind: 'loading'; what: string } | { kind: 'error'; message: string; retry: boolean } | { kind: 'done'; report: Report; codeError?: string };

/** After this long, a check says why it is taking a while. */
const SLOW_MS = 4000;

const uploader = () => import('@/lib/ui/upload');

/** Why this cannot be looked up, or null when it can. */
function problemWith(text: string): string | null {
  try {
    parseTarget(text);
    return null;
  } catch (e) {
    if (e instanceof InputError) return e.message;
    throw e;
  }
}

/** The home page: the library, one check, or one saved extension. Someone new sees how to start. */
export function Check() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get('q') ?? '';
  const file = params.get('file');
  // What the address points at: a lookup, an opened file, or the home page.
  const key = file ? `file:${file}` : q;
  const [input, setInput] = useState(q);
  const [held, setHeld] = useState<{ key: string; state: State }>({ key: '', state: { kind: 'idle' } });
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  /** Shown by the search box: what was typed there, or a library file, could not be used. */
  const [problem, setProblem] = useState<string | null>(null);
  const importLibrary = useImport((text, bad) => setProblem(bad ? text : null));
  const run = useRef(0);
  const place = usePlace();
  const { list, ready } = useList();
  useEffect(syncPlace, [q, file]);
  // An opened file is gone after a reload, so its address then shows the home page.
  const state: State = key && held.key === key ? held.state : q ? { kind: 'loading', what: 'Checking' } : { kind: 'idle' };

  // Going back, or home, changes the address without touching the box.
  const [shownFor, setShownFor] = useState(q);
  if (shownFor !== q) {
    setShownFor(q);
    setInput(q);
    setProblem(null);
  }

  // Loaded ahead of time, so a file can be opened with the internet off.
  useEffect(() => {
    uploader().catch(() => {
      // Opening a file tries again.
    });
  }, []);

  // The query in the address bar drives the lookup, so a result can be shared as a link.
  useEffect(() => {
    if (!q) return;
    const ticket = ++run.current;
    const controller = new AbortController();
    const setState = (next: State) => setHeld({ key: q, state: next });
    void (async () => {
      const typo = problemWith(q);
      if (typo) {
        setState({ kind: 'error', message: typo, retry: false });
        return;
      }
      setState({ kind: 'loading', what: 'Checking' });
      try {
        const res = await fetch(`/api/check?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        let early: Report | null = null;
        const problem = await readReports(res.body, (report) => {
          early = report;
          if (ticket === run.current) setState({ kind: 'done', report });
        }).catch((e: unknown) => {
          if (controller.signal.aborted) throw e;
          return { said: null };
        });
        if (!problem || ticket !== run.current) return;
        const limited = res.status === 429;
        const message = errorIn(problem.said) ?? (limited ? 'Too many checks in a short time. Try again in a minute.' : 'The check failed. Try again in a moment.');
        // What was found before the code still counts, above all a hard fail.
        if (early) setState({ kind: 'done', report: withoutCode(early), codeError: message });
        else setState({ kind: 'error', message, retry: res.ok || res.status >= 500 || limited });
      } catch (e) {
        if (ticket === run.current && !(e instanceof DOMException && e.name === 'AbortError')) {
          setState({ kind: 'error', message: 'The server could not be reached. Check your connection.', retry: true });
        }
      }
    })();
    return () => controller.abort();
  }, [q, attempt]);

  const idle = state.kind === 'idle';
  const opened = idle ? list.find((e) => keyOf(e) === place) : undefined;
  const listed = idle && place.startsWith(LISTED) ? parseLink(place.slice(LISTED.length)) : null;
  const isNew = idle && !listed && list.length === 0;

  // The header shows whenever the first page, with its sitting dog, does not. Set before the browser paints, or the page
  // would jump down as the header comes in.
  useLayoutEffect(() => sniffing.set(!isNew), [isNew]);
  useLayoutEffect(() => () => sniffing.set(false), []);

  const loading = state.kind === 'loading';
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading, key, attempt]);

  // The layout hides the first page until it is known whether there is a library to show instead.
  useEffect(() => {
    if (ready) document.documentElement.classList.remove('away');
  }, [ready]);

  useTitle(state.kind === 'done' ? state.report.package?.name : opened?.name);

  const submit = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    // Said here, so what was pasted by mistake never leaves the browser.
    const typo = problemWith(trimmed);
    setProblem(typo);
    if (typo) return;
    setInput(trimmed);
    window.scrollTo(0, 0);
    if (trimmed === q) setAttempt((n) => n + 1);
    // Each check is its own step, so the phone's back button returns to the one before.
    else router.push(`/?q=${encodeURIComponent(trimmed)}`);
  };

  const upload = async (chosen: File) => {
    const ticket = ++run.current;
    const step = String(Date.now());
    const setState = (next: State) => setHeld({ key: `file:${step}`, state: next });
    // Changes the address without asking the server for anything, so this works offline.
    goTo(`/?file=${step}`);
    setInput('');
    setProblem(null);
    setState({ kind: 'loading', what: `Reading ${chosen.name}` });
    try {
      const { analyseUpload } = await uploader();
      const report = await analyseUpload(chosen);
      if (ticket === run.current) setState({ kind: 'done', report });
    } catch (e) {
      if (ticket === run.current) setState({ kind: 'error', message: e instanceof Error ? e.message : 'That file could not be read.', retry: false });
    }
  };

  const type = (value: string) => {
    setInput(value);
    setProblem(null);
  };
  const form = { value: input, onChange: type, onSubmit: () => submit(input), busy: loading };
  const openFile = () => fileRef.current?.click();

  const box = <FileBox box={fileRef} accept=".crx,.zip,.xpi" onPick={(chosen) => void upload(chosen)} />;

  if (opened) return <SavedView key={place} entry={opened} />;
  if (listed) return <ListedView key={place} target={listed} />;
  if (state.kind === 'done' && place === REPORT) {
    return <ReportView key={`${key}:${state.report.package?.version}`} report={state.report} back={<Go to="">Back</Go>} codeError={state.codeError} onRetry={() => submit(q)} />;
  }
  if (isNew) {
    return (
      <>
        <Home {...form} onOpen={openFile} onImport={() => libraryRef.current?.click()} problem={problem} />
        {box}
        <FileBox box={libraryRef} accept=".json,application/json" onPick={(chosen) => void importLibrary(chosen)} />
      </>
    );
  }
  return (
    <>
      <div className="top">
        <SearchForm {...form} placeholder={idle ? 'Add an extension' : 'Check another extension'} />
        {problem ? (
          <p className="error note" role="alert">
            {problem}
          </p>
        ) : null}
        {idle ? (
          <div className="under">
            <OtherWays onOpen={openFile} />
          </div>
        ) : null}
      </div>
      {box}
      {idle ? <LibraryView /> : null}
      {state.kind === 'loading' ? (
        <p className="status" role="status">
          {state.what}… {slow ? 'Large extensions can take ten seconds.' : ''}
        </p>
      ) : null}
      {state.kind === 'error' ? (
        <div className="status" role="alert">
          <p className="error">{state.message}</p>
          <div className="under">
            {q && state.retry ? (
              <button type="button" className="linkbtn" onClick={() => submit(q)}>
                Try again
              </button>
            ) : null}
            <OtherWays onOpen={openFile} />
          </div>
        </div>
      ) : null}
      {state.kind === 'done' ? <Checked report={state.report} codeError={state.codeError} onRetry={() => submit(q)} /> : null}
    </>
  );
}

/** A finished check in one row, with the button beside it. The report opens from its name. */
function Checked({ report, codeError, onRetry }: { report: Report; codeError?: string; onRetry: () => void }) {
  const { list } = useList();
  const { store, id } = report;
  const saved = id !== null && list.some((e) => keyOf(e) === keyOf({ store, id }));
  return (
    <>
      <ReportTable last="Library">
        <ReportRow report={report} link={(name) => <Go to={`#${REPORT}`}>{name}</Go>} action={<AddToLibrary report={report} />} />
      </ReportTable>
      {codeError ? (
        <p className="note" role="alert">
          {codeError}{' '}
          <button type="button" className="linkbtn" onClick={onRetry}>
            Try again
          </button>
        </p>
      ) : null}
      <p className="note">{saved ? <Go to="/">See your library</Go> : 'Open it to see what it can reach and what its code does.'}</p>
    </>
  );
}
