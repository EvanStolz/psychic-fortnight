# Change: what is different since you saved it

Status: ready to build once the mock is approved. Rewritten 2026-12-21 for the library; the November version, with
approvals and verdicts, is on the branch `claude/elastic-bose-2d7f87`.

## What it does

When an extension in the library has a new version, the app compares it with the version that was saved and scores the
difference as the fourth axis. It shows a tier and the lines behind it. It never says approve or deny.

The baseline is a small snapshot of facts saved with the library entry. It has to be captured when the extension is
saved, because Chrome and Edge only serve the current version. The server never sees it.

## Snapshot

`Report.snapshot`, built by the engine and copied into `Entry.baseline`.

```ts
export interface Snapshot {
  v: 1;
  rulesVersion: number;
  version: string;
  permissions: string[];      // required, sorted
  optional: string[];
  hosts: string[];            // from host permissions and content scripts; "*" for all sites
  optionalHosts: string[];
  findings: [rule: string, points: number][];   // capability, code, reputation
  hardFails: string[];
  domains: string[];          // domains the code names
  libraries: string[];        // "jquery@3.4.1", with or without a known flaw
  scripts: number;
  scriptBytes: number;
  scriptsHash: string;        // over every script path and body
  listing: { name; publisher; email; website; privacyPolicy: string | null } | null;
  truncated: ('hosts' | 'domains')[];
  hostsHash?: string;         // of the full set, when truncated
  domainsHash?: string;
}
```

- **Domains** come from string literals and templates in the syntax tree, plus `connect-src` in the manifest. Comments
  never match. Hosts are cut to their domain with a short list of two-part suffixes such as `co.uk`. A domain built at
  run time is invisible, and the Method page says so.
- **Size:** 0.7 to 5.1 KB on five real packages (Dark Reader to uBlock Origin Lite). Hosts and domains are capped at 150
  each, which keeps the worst case under 8 KB. Over the cap, equal hashes mean no change; different hashes are a gap.
- **Storage:** browsers allow about 5 MB. Icons are the real cost at about 10 KB each. Shrinking them to 48px and saving
  compact JSON should fit about 1,000 extensions instead of 520 (the icon size is an estimate; measure it).
- **Files:** saved libraries go to version 3. Version 1 and 2 files still open, without baselines.

## Points

`diff(baseline, current)` in `src/lib/engine/change.ts`. It runs in the browser.

**Findings that are new** score their own points. If a finding's points went up, the increase counts. Examples: Cookies
added, 15. Some sites to all sites, 25. A new vulnerable library, 5 to 15. `perm:x` and `perm:x:optional` are one
finding, so are the three site-reach rules, and libraries match by name.

**Change rules**, a new table in `rules.ts` shown on the Method page:

| Rule | Points | When |
| --- | ---: | --- |
| New hard fail | 50 | A hard fail that was not there before |
| Publisher renamed | 25 | |
| Contact email moved | 25 | The domain differs. A new mailbox on the same domain is a note |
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

**Rules version:** goes to 2. A `RULE_SINCE` map keeps rules added later from looking like changes in the extension;
those get one grey note.

## Known cases

Estimated from public reports, since the packages are gone. These become test fixtures.

| Case | Points | Tier |
| --- | ---: | --- |
| Routine bug fix | 0 | Low |
| Adds Tabs | 5 | Low |
| Adds Scripting | 10 | Medium |
| Cyberhaven: new code and one new domain | 5 | Low |
| ShadyPanda: fetches code and builds it | 20 | Medium |
| QuickLens after the sale, before the payload | 25 | High |
| QuickLens payload | 105 | Critical |
| Great Suspender after the sale | 55 | Critical |
| Adds all sites and cookies | 50 | Critical |

**Known weak spot:** Cyberhaven scores Low. New domains stay at 5 because filter lists and similar strings trip the rule
on routine updates. The row still names the new domain. The recreated attacks in the roadmap are the chance to do better.

## Screens

Mock: `docs/mocks/change.html`, with six real Firefox updates.

- **Library:** a "Check for updates" button. Changed extensions rise to the top, highest points first, with tier, points
  and the first lines. Opening one shows the math, "Open report", "Save new version" and "Remove". Saving moves the
  baseline forward. Unchanged rows look the way they do today.
- **Report:** the Change row fills in, and an axis that moved shows the difference beside its points.

## Checking for updates

`GET /api/release/{store}/{id}` returns the current version and listing, cached for 10 minutes. No download.

The button checks the library's store entries, 4 at a time. Same version: compare the listing only, which can catch a
sale before new code ships. New version: fetch the normal cached report and compare. Results stay in the browser.

Before building this, look at what Vercel's own request logs record, since the lookups name extension IDs.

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
