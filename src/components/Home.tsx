import Link from 'next/link';
import { TAGLINE } from '@/lib/site';
import { classic, LabArt } from './LabArt';

function Example({ q, children }: { q: string; children: string }) {
  return (
    <Link href={`/?q=${encodeURIComponent(q)}`} prefetch={false}>
      {children}
    </Link>
  );
}

interface FormProps {
  value?: string;
  onChange?: (value: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  busy?: boolean;
}

/** Without its handlers it is a plain form, which still works before the page's script has loaded. */
export function SearchForm({ value, onChange, onSubmit, placeholder, busy = false }: FormProps) {
  return (
    <form
      className="search"
      action="/"
      aria-label="Check an extension"
      onSubmit={
        onSubmit &&
        ((e) => {
          e.preventDefault();
          onSubmit();
        })
      }
    >
      <input
        name="q"
        aria-label="Store link or extension ID"
        value={value}
        onChange={onChange && ((e) => onChange(e.target.value))}
        placeholder={placeholder}
        inputMode="url"
        enterKeyHint="go"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
      />
      <button type="submit" className="go" disabled={busy}>
        Check
      </button>
    </form>
  );
}

/** Other ways to add extensions. The list check has its own page. */
export function OtherWays({ onOpen }: { onOpen?: () => void }) {
  return (
    <span>
      Or <Link href="/library/list">paste a list</Link> or{' '}
      <button type="button" className="linkbtn" onClick={onOpen}>
        open a file
      </button>
    </span>
  );
}

/** What someone with nothing in their library sees. */
export function Home({ onOpen, onImport, problem, ...form }: Partial<FormProps> & { onOpen?: () => void; onImport?: () => void; problem?: string | null }) {
  return (
    <div className="first">
      <section className="hero">
        <LabArt art={classic} />
        <div>
          <h1>{TAGLINE}</h1>
          <p className="pitch">
            Add the ones you use, then come back to see what changed. There is no account. Your list stays in <Link href="/privacy">this browser</Link>.
          </p>
          <SearchForm {...form} placeholder="Chrome, Edge or Firefox link" />
          <div className="under">
            <OtherWays onOpen={onOpen} />
            <span>
              Try <Example q="https://addons.mozilla.org/firefox/addon/ublock-origin/">uBlock Origin</Example>,{' '}
              <Example q="chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh">Dark Reader</Example> or{' '}
              <Example q="chromewebstore.google.com/detail/kbfnbcaeplbcioakkpcpgfkobkghlhen">Grammarly</Example>
            </span>
            <button type="button" className="linkbtn" onClick={onImport}>
              Import a saved library
            </button>
          </div>
          {problem ? (
            <p className="error note" role="alert">
              {problem}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
