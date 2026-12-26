# CRX Sniffer

Tracks browser extensions for small IT teams, with no account. Paste a Chrome Web Store, Edge Add-ons or Firefox Add-ons
link (or open a `.crx`, `.zip` or `.xpi` file) and see what it can reach and what its code does, with the math behind it.

Add the ones you use to a library kept in your browser. The library is the home page. "Check for updates" says which of
them changed, "Mark as seen" makes the current version the one to compare with next, and each extension keeps a short
history of the versions you looked at. Save it all as CSV, TXT, JSON or Markdown, or download a calendar reminder to come back.

## How it scores

Reach (permissions and sites) is rated against 1,000 popular extensions: Narrow, Typical or Wide. It has no color, since
wide reach is normal for useful extensions. Warning signs have points and a tier: Code (what the scripts do, read as
syntax trees, plus bundled libraries with known flaws from retire.js), Reputation (the Malicious Extension Sentry list,
which covers Chrome and Edge, and the publisher's contact details) and Change (what is new since the version in your library, such as added
permissions, a new owner or new domains).

Reach is also compared within a kind, such as password managers. `src/lib/engine/kinds.ts` finds the kind from words in the
extension's own name, or its description when the name does not say. Without a clear match, or with fewer than 10 popular
ones to compare with, the report says nothing. The kind never changes points.

Hard fails are flagged in red whatever the points say: known malware, updates from outside the store, running downloaded
code, stripping page security headers on every site, obfuscated code that talks to the network, and a store signature that
is missing or fails. Stripping headers on a few pages scores points instead, and so does a remote script that only the extension's own
pages could run, since Chrome blocks it there. Store ratings, user counts and badges are shown but never
score. A check that could not run is shown as not analysed; it never counts as a pass. The full rules are on the Method
page and in `src/lib/engine/rules.ts`.

## Privacy

- Store lookups are cached by the CDN per store, ID and version. The server keeps no database, but the ID is in the web
  address of a lookup, and the host logs addresses.
- What a package's code says is kept in Vercel's Runtime Cache, so the same version is not read twice. It is filed by the
  package's SHA-256, with no extension ID or anything about who asked. The malware list and the listing are never part of it.
- Your library and its history live only in your browser and in files you save. Turn off "Remember in this browser" and only
  that choice is stored.
- "Check for updates" asks the server about one extension at a time, with its ID in the request body, so the host's
  request logs never hold a list of what you use. The comparison itself runs in your browser.
- Opening a saved extension sends nothing. Its findings are asked for the same way as an update when you open that tab.
- Files you open are analysed in your browser and never sent anywhere. Only the ID is, to find the store listing. It works
  offline too, without the listing and the two public lists.
- A Content-Security-Policy in `next.config.ts` limits the page's requests to this site and those two lists.

## Layout

| Path | What it holds |
| --- | --- |
| `src/lib/engine/` | The analysis: CRX signatures, safe unzip, manifest, code, libraries, lists, listing parsers, comparison data. Pure TypeScript that runs on the server and in the browser. |
| `src/lib/server/` | Store downloads, version lookups and the two data feeds. |
| `src/app/api/` | `check` (link to current version), `analysis/{store}/{id}/{version}` (the report; a version whose code was not read before comes in two parts, everything but the code and then all of it, and is not cached), `listing/{store}/{id}`, `update` (has a saved extension changed?). |
| `src/lib/ui/`, `src/components/` | The home page (library, one check or one saved extension), list check, Privacy, Method and Proof pages. The view on the home page is in the address after `#`, which never reaches the server. |

## Develop

```bash
npm install
npm run dev
```

Before a commit, `npm run typecheck`, `npm run lint` and `npm test` must pass. `npm run test:live` downloads real
extensions from all three stores to check the integration end to end.

`node scripts/peers.mjs` refreshes the popular extensions that reports compare with. Run it again after changing points: it
also writes the totals on the Proof page, and a test fails while they are out of date. The Chrome store has no list by
users and its own pages leave out many big names, so `scripts/known.txt` adds those.

What the app promises, and how each promise was tested: `docs/PROMISES.md`.

Research and design rationale: `docs/research/reports/Browser extension vetting approaches.md`.
