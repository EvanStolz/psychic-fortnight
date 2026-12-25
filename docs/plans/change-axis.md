# Change: what is different since you saved it

Status: built. Rewritten 2026-12-21 for the library; the November version, with
approvals and verdicts, is on the branch `claude/elastic-bose-2d7f87`.

## What it does

When an extension in the library has a new version, the app compares it with the version that was saved and scores the
difference as the fourth axis. It shows a tier and the lines behind it. It never says approve or deny.

The baseline is a small snapshot of facts saved with the library entry. It has to be captured when the extension is
saved, because Chrome and Edge only serve the current version. The server never sees it.

## Snapshot

Built. `Report.snapshot`, from `src/lib/engine/snapshot.ts`, copied into `Entry.baseline`. It holds the name,
version, permissions, hosts, points per finding and axis, hard fails, domains the code names, bundled libraries, script size, one
hash over every script, and the listing's contact details.

- **Domains** are quoted addresses in the scripts, cut to the registered part (`example.co.uk`, `name.workers.dev`). Large
  scripts are not always parsed, so this reads the text; a commented-out address in quotes counts too. An address built
  at run time is invisible, and the Method page should say so.
- **Size:** 0.7 KB typical and 3.2 KB at most on 194 real versions. Lists stop at 150 entries. Past that a hash says
  whether the full list changed, and a changed one is a gap.
- **Cost:** under 0.1 seconds on 74 MB of scripts.
- **Storage:** icons are the real cost, so they are redrawn at 72px when an extension is saved. A saved extension then
  takes about 5 KB, so about 1,000 fit where a browser allows 5 MB.
- **Files:** saved libraries are version 3. Version 1 and 2 files still open, without baselines. A malformed baseline is
  dropped and the entry kept.

## Points

Built. `compare(before, now, labels)` in `src/lib/engine/change.ts`. It runs in the browser.

**Findings that are new** score their own points. If a finding's points went up, the increase counts. Examples: Cookies
added, 15. Some sites to all sites, 25. A new vulnerable library, 5 to 15. `perm:x` and `perm:x:optional` are one
finding, so are the three site-reach rules, and libraries match by name.

**Change rules**, a new table in `rules.ts` shown on the Method page:

| Rule | Points | When |
| --- | ---: | --- |
| New hard fail | 50 | A hard fail that was not there before |
| Publisher renamed | 25 | |
| Contact email moved | 25 | The domain differs, or the mailbox on a free service such as Gmail. A new mailbox at a company is a note |
| New code after publisher change | 25 | Publisher name, email or website changed, and so did the scripts |
| Website moved | 15 | The domain differs |
| New domains | 5 | The code names a domain it did not before |
| New sites | 5 | New host names with the same reach rule |
| Code grew by half | 5 | 50% or more, and at least 100 KB |
| Extension renamed | 5 | |
| Privacy policy moved | 5 | The domain differs |

Each rule scores once. Nothing scores negative. Removals, library upgrades, script counts, users and ratings are notes.
Tiers use the existing bands for other axes: Low 0 to 9, Medium 10 to 24, High 25 to 49, Critical 50 and up.

**When something cannot be compared:** a listing field known before and unreadable now is a gap, never "changed" or
"unchanged". An entry with no baseline shows "No earlier details saved".

**Rules version:** snapshots begin with version 3. A `RULE_SINCE` map keeps rules added later from looking like changes in the extension;
those get one grey note.

## Known cases

Rebuilt from public reports, since the packages are gone. The four named attacks are in `attacks.test.ts`.

| Case | Points | Tier |
| --- | ---: | --- |
| Routine bug fix | 0 | Low |
| Adds Tabs | 5 | Low |
| Adds Scripting | 10 | Medium |
| Cyberhaven: new code and one new domain | 5 | Low |
| ShadyPanda: fetches code and builds it | 20 | Medium |
| QuickLens after the sale, before the payload | 25 | High |
| QuickLens payload | 110 | Critical |
| Great Suspender after the sale | 55 | Critical |
| Adds all sites and cookies | 50 | Critical |

**Real updates:** 194 consecutive versions of 52 popular Firefox add-ons, without listings, on 2026-12-21. 187 are Low, 5
Medium and 2 High, so 4% land above Low. The aim was under 20%.

**Known weak spot:** Cyberhaven scores Low, though the row names the new domain. At 10 points for new domains it would be
Medium, and so would many routine updates: 31 of the 194 (16%) would land above Low instead of 7. Evan decides.

## Screens

First built from the mock in `docs/mocks/change.html`, then again on 2026-12-25 with the library as the home page.

- **Library:** a "Check for updates" button. Changed extensions rise to the top, highest points first, with the tier and
  what is new in a few words. Below them come the ones that could not be compared, with the reason, then the rest.
  Saving a report that had a check missing keeps it there, and a red flag from the last save stays in view.
- **A saved extension:** its history, findings and details. "Mark as seen" moves the baseline forward and adds a line to
  the history. "Mark all as seen" does it for every one that still has a version to save.
- **History:** one line for each version looked at: date, version, points, and what was new with its points. The newest 50
  are kept, and always the first. It is saved with the entry, in library file version 4. Older files get one line, for the
  version they hold.
- **Report:** the Change row fills in, and an axis that moved shows the difference beside its points.

## Checking for updates

`POST /api/update` with `{store, id, version}`, one extension per request, 4 at a time. It is a POST because Vercel's
request logs record addresses: with IDs in the path, a library check would leave a list of what one visitor uses. The
cost is that these answers are not cached by the CDN.

- **Same version:** returns the listing and the malware list's answer, with no download. That can catch a sale, a removal
  or a malware listing before new code ships. The full report is fetched only when something looks different.
- **New version:** returns the full report.
- **Gone from the store:** scores as it does on a first check.

The comparison runs in the browser and the results stay in the tab. A check that did not run shows as "Not checked" with
the reason.

## Tests

- **Snapshot:** facts present, domains from code but not comments, caps and hashes, size under 8 KB, stable hash.
- **Compare:** one pair per rule and per kind of finding, the known cases above, removals score 0, unreadable listing is a
  gap, older rules version adds a note.
- **Library:** old files open, a malformed snapshot is rejected, saving a new version moves the baseline.
- **Real updates:** consecutive versions of about 10 popular Firefox add-ons. If more than about 1 in 5 routine updates
  lands above Low, the points are too hot.

## Decided

- "First update in over a year" is dropped. Chrome gives only one date, so it would fire whenever nobody checked.
- New domains score 5, not 10.
- Checking is a button, not automatic.
- Publisher rename and email move stay at 25 each until real data says otherwise.
