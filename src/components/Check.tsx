'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Report } from '@/lib/engine/types';
import { PITCH, SITE, TAGLINE } from '@/lib/site';
import { setSniffing } from '@/lib/ui/sniff';
import { Foot } from './Nav';
import { ReportView } from './ReportView';

const EXAMPLES = [
  { label: 'Dark Reader', q: 'chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh' },
  { label: 'Grammarly', q: 'chromewebstore.google.com/detail/kbfnbcaeplbcioakkpcpgfkobkghlhen' },
  { label: 'Urban VPN', q: 'chromewebstore.google.com/detail/eppiocemhmnlbhjplcgkofciiegomcon' },
  { label: 'uBlock Origin', q: 'https://addons.mozilla.org/firefox/addon/ublock-origin/' },
];

type State = { kind: 'idle' } | { kind: 'loading'; what: string } | { kind: 'error'; message: string; retry: boolean } | { kind: 'done'; report: Report };

/** After this long, a check says why it is taking a while. */
const SLOW_MS = 4000;

function isReport(v: unknown): v is Report {
  return typeof v === 'object' && v !== null && 'axes' in v && 'hardFails' in v;
}

export function Check() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  // `q` is the lookup a state belongs to, and empty for an opened file.
  const [held, setHeld] = useState<{ q: string; state: State }>({ q: '', state: { kind: 'idle' } });
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const state: State = held.q === q ? held.state : q ? { kind: 'loading', what: 'Checking' } : { kind: 'idle' };

  // Going back, or home, changes the address without touching the box.
  const [shownFor, setShownFor] = useState(q);
  if (shownFor !== q) {
    setShownFor(q);
    setInput(q);
  }

  // The query in the address bar drives the lookup, so a result can be shared as a link.
  useEffect(() => {
    if (!q) return;
    const ticket = ++run.current;
    const controller = new AbortController();
    const setState = (next: State) => setHeld({ q, state: next });
    void (async () => {
      setState({ kind: 'loading', what: 'Checking' });
      try {
        const res = await fetch(`/api/check?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const body: unknown = await res.json().catch(() => null);
        if (ticket !== run.current) return;
        if (res.ok && isReport(body)) setState({ kind: 'done', report: body });
        else setState({ kind: 'error', message: errorText(body, res.status), retry: res.status >= 500 || res.status === 429 });
      } catch (e) {
        if (ticket === run.current && !(e instanceof DOMException && e.name === 'AbortError')) {
          setState({ kind: 'error', message: 'The server could not be reached. Check your connection.', retry: true });
        }
      }
    })();
    return () => controller.abort();
  }, [q, attempt]);

  // The header dog sniffs while a check runs and while its report is on screen.
  const sniffing = state.kind === 'loading' || state.kind === 'done';
  useEffect(() => setSniffing(sniffing), [sniffing]);
  useEffect(() => () => setSniffing(false), []);

  const loading = state.kind === 'loading';
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading, q, attempt]);

  // The tab and the browser's history name the extension.
  const name = state.kind === 'done' ? state.report.package?.name : undefined;
  useEffect(() => {
    if (!name) return;
    document.title = `${name} · ${SITE}`;
    return () => {
      document.title = SITE;
    };
  }, [name]);

  const submit = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setInput(trimmed);
    if (trimmed === q) setAttempt((n) => n + 1);
    // Each check is its own step, so the phone's back button returns to the one before.
    else router.push(`${path}?q=${encodeURIComponent(trimmed)}`, { scroll: false });
  };

  const upload = async (file: File) => {
    const ticket = ++run.current;
    const setState = (next: State) => setHeld({ q: '', state: next });
    if (q) router.push(path, { scroll: false });
    setInput('');
    setState({ kind: 'loading', what: `Reading ${file.name}` });
    try {
      const { analyseUpload } = await import('@/lib/ui/upload');
      const report = await analyseUpload(file);
      if (ticket === run.current) setState({ kind: 'done', report });
    } catch (e) {
      if (ticket === run.current) setState({ kind: 'error', message: e instanceof Error ? e.message : 'That file could not be read.', retry: false });
    }
  };

  return (
    <div className="wrap">
      {state.kind === 'idle' ? (
        <div className="intro">
          <h1>{TAGLINE}</h1>
          <p>{PITCH}</p>
        </div>
      ) : null}
      <form
        className="search"
        aria-label="Check an extension"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <div className="sbox">
          <label htmlFor="q" className="sr">
            Store link or extension ID
          </label>
          <input
            id="q"
            className="input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Store link or extension ID"
            inputMode="url"
            enterKeyHint="go"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <button type="submit" className="btn" disabled={loading}>
          Check
        </button>
        <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>
          Open file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".crx,.zip,.xpi"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
      </form>
      <div className="tryrow">
        <span className="muted">Try</span>
        {EXAMPLES.map((e) => (
          <button key={e.label} type="button" className={q === e.q ? 'try on' : 'try'} aria-pressed={q === e.q} onClick={() => submit(e.q)}>
            {e.label}
          </button>
        ))}
      </div>
      <p className="lock">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        Your data stays in your browser, we don&apos;t keep anything.
      </p>

      {state.kind === 'loading' ? (
        <p className="note" role="status">
          {state.what}… {slow ? 'Large extensions can take ten seconds.' : ''}
        </p>
      ) : null}
      {state.kind === 'error' ? (
        <div role="alert">
          <p className="error">{state.message}</p>
          {q && state.retry ? (
            <button type="button" className="try" onClick={() => submit(q)}>
              Try again
            </button>
          ) : null}
        </div>
      ) : null}
      {state.kind === 'done' ? <ReportView key={`${state.report.id}:${state.report.package?.version}`} report={state.report} /> : null}

      <Foot spaced={state.kind !== 'done'} extra="Uploaded files never leave this browser." />
    </div>
  );
}

function errorText(body: unknown, status: number): string {
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') return body.error;
  if (status === 429) return 'Too many checks in a short time. Try again in a minute.';
  return 'The check failed. Try again in a moment.';
}
