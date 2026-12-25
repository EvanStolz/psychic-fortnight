import type { Metadata } from 'next';
import { Keep } from '@/components/Keep';
import { SOURCE } from '@/lib/site';

export const metadata: Metadata = { title: 'Privacy' };

const SENT = [
  ['Check a store link', "That extension's ID. Our host, Vercel, logs the web address of the request, which includes the ID."],
  ['Open a file', 'Its extension ID, to find the store listing. Never the file. Your browser also downloads two public lists from GitHub to check it against.'],
  ['Save to your library, or look at an extension\'s history', 'Nothing'],
  ['Open the findings of a saved extension', 'Its ID, kept out of the web address so it is not in those logs.'],
  ['Add a reminder', 'Nothing. The file goes from this page to your own calendar.'],
  ['Check a list', 'The extension IDs in it, one at a time, kept out of the web address so they are not in those logs. Nothing else you paste.'],
  ['Check your library for updates', 'One ID and version at a time, kept out of the web address so they are not in those logs.'],
];

export default function PrivacyPage() {
  return (
    <>
      <h1 className="title-only">Privacy</h1>
      <section className="d">
        <h2>Your data</h2>
        <dl>
          <dt>Library</dt>
          <dd>
            Kept in this browser, with its history. There are no accounts.
            <Keep warn />
          </dd>
          <dt>Files you open</dt>
          <dd>Read on your computer, never uploaded.</dd>
          <dt>Store links</dt>
          <dd>Our server downloads the extension and reads it, but never runs it.</dd>
        </dl>
      </section>
      <table className="t stack">
        <thead>
          <tr>
            <th>When you</th>
            <th>What leaves your browser</th>
          </tr>
        </thead>
        <tbody>
          {SENT.map(([when, what]) => (
            <tr key={when}>
              <td>{when}</td>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="d">
        <h2>Check it yourself</h2>
        <dl>
          <dt>Go offline</dt>
          <dd>Load the home page, turn off your internet, then open a .crx file. You still get a report, without the store listing and the public lists.</dd>
          <dt>Watch it</dt>
          <dd>Press F12 and open the Network tab. Every request the site makes is listed there.</dd>
          <dt>See the limit</dt>
          <dd>
            The site tells your browser to block its requests to anywhere but us and those two lists.{' '}
            <a href="https://developer.mozilla.org/en-US/observatory/analyze?host=crxsniffer.com">Test it with Mozilla Observatory</a>
          </dd>
          <dt>Read the code</dt>
          <dd>
            <a href={SOURCE}>All of it is on GitHub</a>
          </dd>
        </dl>
      </section>

      <section className="d">
        <h2>What you cannot check</h2>
        <p>
          What our server does with an ID after you send it. The code on GitHub does not store it, but you are trusting us to run that code. To avoid that, open the
          extension&apos;s file while you are offline.
        </p>
        <p>
          The server does keep what it read in an extension&apos;s code, so the next check is faster. That is filed by the file&apos;s fingerprint, with no extension ID and
          nothing about who asked.
        </p>
      </section>
    </>
  );
}
