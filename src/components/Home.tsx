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

export function OpenFile({ onOpen }: { onOpen?: () => void }) {
  return (
    <span>
      Or{' '}
      <button type="button" className="linkbtn" onClick={onOpen}>
        open a .crx or .xpi file
      </button>
    </span>
  );
}

export function Home({ onOpen, ...form }: Partial<FormProps> & { onOpen?: () => void }) {
  return (
    <>
      <section className="hero">
        <div>
          <h1>{TAGLINE}</h1>
          <SearchForm {...form} placeholder="Chrome, Edge or Firefox link" />
          <div className="under">
            <OpenFile onOpen={onOpen} />
            <span>
              Try{' '}
              <Example q="https://addons.mozilla.org/firefox/addon/ublock-origin/">uBlock Origin</Example>,{' '}
              <Example q="chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh">Dark Reader</Example> or{' '}
              <Example q="chromewebstore.google.com/detail/kbfnbcaeplbcioakkpcpgfkobkghlhen">Grammarly</Example>
            </span>
          </div>
        </div>
        <LabArt art={classic} />
      </section>
      <section className="d yours">
        <h2>Your data</h2>
        <dl>
          <dt>Library</dt>
          <dd>Kept in this browser. There are no accounts.</dd>
          <dt>Files you open</dt>
          <dd>Read on your computer, never uploaded.</dd>
          <dt>Store links</dt>
          <dd>Our server downloads the extension and reads it, but never runs it.</dd>
          <dt>Proof</dt>
          <dd>
            <Link href="/privacy">Check these claims yourself</Link>
          </dd>
        </dl>
      </section>
    </>
  );
}
