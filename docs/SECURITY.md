# Security

CRX Sniffer opens files that may be hostile, and people trust it with what their company uses. This page says how it
handles both, and where it falls short.

## Report a problem

[Report it privately on GitHub](https://github.com/EvanStolz/psychic-fortnight/security/advisories/new). Say which part it is
in and how to reproduce it. Please do not open a public issue for it.

A wrong result, such as a missed warning or a false alarm, is not a secret. Report it in full.

## What we do not trust

Extension packages, store listings, the two public lists, pasted text and saved library files.

| Risk | What stops it | Where |
| --- | --- | --- |
| An extension's code runs | Scripts are read as text and syntax trees. Nothing in a package is ever run. | `src/lib/engine/code.ts`, `nodes.ts` |
| A zip that unpacks to a huge size | At most 30,000 files, 128 MB for one file and 512 MB in total. A file that gives a false size cannot unpack past these. | `src/lib/engine/unzip.ts` |
| Code hidden behind a false size | A file that holds more than the archive says is read to its end, because Chrome unpacks and runs all of it. | `src/lib/engine/zip.ts` |
| A zip that browsers and other tools read differently | We follow Chrome's own rules for names, sizes and places. A zip that could be read as two different packages is refused. | `src/lib/engine/zip.ts`, `analyse.ts` |
| A script nested so deep that reading it crashes | It counts as not analysed once little of the memory for nesting is left, well before it runs out. | `src/lib/engine/script.ts` |
| A path that leaves the package | The file is skipped and the report says so. Nothing is written to disk. | `src/lib/engine/unzip.ts` |
| A changed Chrome or Edge package | Every signature is checked, and the signed ID must be the one asked for. A failure, or a download with no signature, is a red flag on the report. | `src/lib/engine/crx.ts` |
| A slow or endless download | 128 MB and 25 seconds at most. | `src/lib/server/fetch.ts` |
| Our server being sent to other addresses | Lookups only go to fixed store addresses, with an ID in a known format. A package download must start at the store's own hosts. | `src/lib/server/stores.ts` |
| Text or links that attack the page | React escapes text. Only web addresses become links. Icons are shown as images, where an SVG cannot run scripts. | `src/components/` |
| The page contacting someone else | A Content-Security-Policy allows this site and the two lists. | `next.config.ts` |
| A name that runs as a spreadsheet formula | CSV export turns it into plain text. | `src/lib/ui/exports.ts` |

A check that could not run shows as not analysed. It never counts as a pass. [PROMISES.md](PROMISES.md) lists what we rely on
and how each was tested.

## What we know about visitors

- No accounts, cookies, analytics or database.
- The library and its history stay in the visitor's browser. Files they open are read there and never uploaded.
- Reports are cached by store, ID and version, with nothing about who asked.
- What the server read in a package's code (findings, short excerpts, domains and library matches) is kept in Vercel's
  Runtime Cache for up to a year. It is filed by the package's SHA-256, with no extension ID and nothing about who asked.
- Checking a store link or opening a file puts its ID in a web address, which our host, Vercel, logs. Checking a list or
  the library, and opening the findings of a saved extension, send one ID at a time in the request body, which is not in
  those logs. Opening the library or an extension's history sends no ID: the page address names it only after `#`, which
  browsers do not send.
- Our own log lines say that a public list failed to load, or where our code met an unexpected error. They leave out the
  error's message, which could quote the extension, and never hold the visitor's address.
- The site sends no `Referer` header, which would repeat the ID of a checked link.

The [Privacy page](https://crxsniffer.com/privacy) says the same for visitors and shows how to check it.

## Known limits

- Reading code is not running it. Well-hidden behavior can be missed, so a low rating is not proof that an extension is safe.
- Every script is searched in full for the shapes our rules look for, but in scripts over 64 KB only functions that hold one
  are parsed. A mistake in the grammar of a skipped function goes unnoticed, though a browser would refuse the whole script.
- A package can be written to take very long to read, with hundreds of megabytes of script or text that the retire.js patterns
  are slow on. It then gets no report, never a clean one.
- Firefox packages come over HTTPS from Mozilla, and we rely on Mozilla's signing. We do not check that signature ourselves.
- Edge sends packages over plain HTTP. The signature check catches a changed one, but not an older signed version sent in
  its place. The report names the version it read.
- A download's host is checked at the start, but not again if the store redirects it.
- The malware list holds no Firefox add-ons. Reports on them say it was not analysed.
- The two public lists, retire.js and MalExt Sentry, are taken as they are. A mistake there becomes a mistake here.
- Opening a file asks GitHub for those two lists, so GitHub sees the visitor's IP address, but not the file or its ID.
- Next.js needs inline scripts, so the Content-Security-Policy allows them.
