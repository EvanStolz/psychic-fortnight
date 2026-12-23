# CRX Sniffer

Checks browser extensions (Chrome, Edge, Firefox) for small IT teams. `README.md` explains how it works, `ROADMAP.md`
says what is next, and the design rationale is in `docs/research/reports/Browser extension vetting approaches.md`.

crxsniffer.com runs 2.0 from `phase-1`, so branch from there and open pull requests against it. `main` is the old 1.0 and
is left alone.

## Product decisions

- Free to run on Vercel Hobby, so no database or Blob: Hobby resources lock for 30 days when a limit is passed.
- The server never learns whose library holds which extension. Never log extension IDs together with IP addresses.
- The app reports what an extension can do. It does not approve or deny.
- Ratings, user counts and badges are context, never points.
- A reading of a package's code may be kept in Vercel's Runtime Cache, filed by the package's hash and never its ID. The
  malware list and the store listing are checked fresh and never kept with it.
- A check that could not run shows as "not analysed". It never counts as a pass.

## Code

- `src/lib/engine/` runs on the server and in the browser, so no Node-only imports there. Its modules have tests
  next to them.
- `npm run typecheck`, `npm run lint` and `npm test` pass before a commit.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
