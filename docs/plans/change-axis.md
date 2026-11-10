# Change axis plan

Status: draft for approval. Nothing here is built. Written 2026-11-09 against `phase-1` (56caeb3).

## Summary

When a new version of an approved extension appears, the browser compares it with what the team approved and
scores the difference on the fourth axis. The server stays stateless: it never learns what was approved.

- The baseline is a small **snapshot** of facts saved in the List entry at approval. Measured on five real
  packages it is 0.7 to 5.1 KB, less than the icon the entry already stores (4.4 to 15.8 KB).
- Change points use two sources: any finding that is **new since approval** scores its own existing points, plus
  11 change-only rules (publisher moved, new endpoints, and so on). Tiers reuse the existing `other` bands.
- The List page gets one new column, "Since review", and leads with the count of changed extensions.
- There is no background watcher. Without server storage nobody but the browser knows the list, so checks run
  when the List page is open.

## What exists today

| Fact | Where | Effect on this plan |
|---|---|---|
| Change axis is always `first-review`, 0 points, no tier | `verdict.ts`, `analyse.ts` | The slot and the UI row already exist |
| Chrome and Edge serve only the current version; the route redirects an old version to the current one | `api/analysis/.../route.ts` | An old report cannot be rebuilt later |
| Reports are CDN cached 6 h, stale for 24 h more | `http.ts` `CACHE_REPORT` | An old report is gone about a day after a new version ships |
| The report holds findings, not raw facts. Zero-point permissions and exact host patterns are dropped | `manifest.ts` `scorePermission` | The diff needs a new facts block |
| The engine does not extract endpoints | `code.ts` | New extractor needed |
| Library check returns only vulnerable copies | `libs.ts` `findLibraries` | Must also return clean ones, to show upgrades |
| List entry: store, id, name, version, icon, decision, verdict, reason, date, rulesVersion, publisher name | `ui/list.ts` | Publisher name is the only baseline today |
| The Decide links already notice "approved at an older version" | `Decide.tsx` `stale` | Hook for the report page |

So for Chrome and Edge the baseline must be captured at approval time. Re-fetching works only for Firefox, where
addons.mozilla.org keeps old versions.

## 1. The snapshot

One new block on the report, built by the engine, copied into the List entry when the reviewer decides.

```ts
/** Raw facts a later diff needs. Raw where possible, so a rules change does not spoil an old baseline. */
export interface Snapshot {
  v: 1;
  rulesVersion: number;
  version: string;
  permissions: string[];      // required API permissions, sorted
  optional: string[];         // optional API permissions
  hosts: string[];            // host names from host_permissions and content-script matches; "*" for all sites
  optionalHosts: string[];
  findings: [rule: string, points: number][];   // capability, code and reputation findings
  hardFails: string[];        // rule names
  endpoints: string[];        // domains the code names, see below
  libraries: string[];        // "jquery@3.4.1", vulnerable or not
  scripts: number;
  scriptBytes: number;
  scriptsHash: string;        // 16 hex chars over every script path and body
  manifestHash: string;       // 16 hex chars
  listing: {                  // null when the listing did not load
    name: string | null;
    publisher: string | null;
    email: string | null;
    website: string | null;
    trader: boolean | null;
    privacyPolicy: string | null;
    updated: string | null;
  } | null;
  truncated: ('hosts' | 'endpoints')[];   // sets over the cap, see sizing
  hostsHash?: string;         // present when truncated, hash of the full set
  endpointsHash?: string;
}
```

`Report.snapshot: Snapshot | null` and `Report.unknownPermissions: string[]` are added. `Entry.baseline?: Snapshot`
is added to the list entry. The list file format goes to version 2; version 1 files still open, without baselines.

### Endpoints

New extractor in `code.ts`: every string literal and template chunk in the syntax tree is scanned for
`http(s)://` and `ws(s)://` URLs, plus `connect-src` in the manifest CSP. Comments never match, which matters:
on uBlock Origin Lite a plain text scan finds 1,574 hosts, the syntax tree finds 304. Hosts are reduced to their
domain (`api.grammarly.com` becomes `grammarly.com`) with a short built-in list of two-part suffixes such as
`co.uk`.

Limit to state on the Method page: a host built at run time or delivered by remote config is invisible. "No new
endpoints" is weak evidence; "new endpoint" is strong.

### Measured sizes

Five current Chrome packages, downloaded 2026-11-09 and run through a scratch version of the extractor:

| Extension | Scripts | Script MB | Permissions | Host patterns | Endpoint hosts | Endpoint domains | Snapshot KB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Dark Reader 4.9.135 | 9 | 1.3 | 4 | 2 | 9 | 7 | 0.7 |
| Urban VPN 5.15.0 | 31 | 26.1 | 10 | 4 | 34 | 21 | 1.0 |
| Bitwarden 2026.10.2 | 29 | 17.1 | 16 | 4 | 55 | 26 | 1.2 |
| Grammarly 14.1346.0 | 717 | 42.3 | 8 | 117 | 78 | 32 | 4.0 |
| uBlock Origin Lite 2026.1103 | 343 | 5.9 | 8 | 1 | 304 | 289 | 5.1 |

Snapshot KB is with endpoint domains and raw host patterns, before the caps below. Findings were left empty in
the scratch run; real reports carry 3 to 14 of them, about 0.06 to 0.3 KB.

Caps: 150 hosts and 150 endpoint domains. Over the cap the snapshot stores the first 150 sorted, the full count
and a hash of the full set. If the hashes match later, nothing changed. If they differ, the diff names what it
can and adds the gap "Too many endpoints to compare (289)", which routes to Review like any check that could
not run. With caps the worst case is about 7 KB (150 x 2 names at about 20 bytes, plus 0.7 for the rest). Four of the five samples are far under.

### localStorage budget

Browsers give an origin about 5 MB (5.2 million characters).

| Per entry | KB | Entries in 5 MB |
|---|---:|---:|
| Today: fields 0.4 + icon 9.6 (mean of 4 measured, range 4.4 to 15.8) | 10.0 | about 520 |
| Plus snapshot, typical 1.5 | 11.5 | about 450 |
| Plus snapshot, icon shrunk to 48 px (about 3 KB, estimate, not measured) | 4.9 | about 1,060 |
| Worst case today: one icon at the 64 KB cap is 87 KB as a data URL | 87 | 60 |

A team doing 20 requests a month adds 240 entries a year, so the snapshot fits. The icon is the real cost, not
the snapshot. Two cheap fixes belong in this work:

1. Shrink the icon to 48 px on a canvas when an entry is saved.
2. Write compact JSON to localStorage (the pretty-printed form stays for the exported file).

Found on the way, not caused by this plan: `MAX_ENTRIES` is 5,000 but about 520 fit, and a full quota shows
"This browser is blocking storage", which is the wrong message.

### Alternatives considered

| Option | Verdict |
|---|---|
| Re-fetch the approved version's report | Chrome and Edge cannot serve it. Works for Firefox only; used there as a backfill |
| Store the whole report in the entry (1.4 to 2.7 KB measured without icon) | Similar size but holds scored findings, not raw permissions, hosts or endpoints |
| Store packages in IndexedDB for a true code diff | 0.9 to 26 MB each. Later, opt in |
| Any server-side store | Ruled out by the product rules |

## 2. What is compared and what it scores

New pure module `src/lib/engine/change.ts`: `diff(baseline: Snapshot, current: Snapshot): AxisInput`. It runs in
the browser, because only the browser has the baseline.

### Carried findings

A finding on Capability, Code or Reputation that is new since approval scores **its own points** on Change. A
finding whose points went up scores the increase. Nothing ever scores negative; removals are shown in grey.

| Change | Example | Points |
|---|---|---:|
| New permission | Cookies added | 15 |
| Optional permission became required | Scripting, 5 to 10 | 5 |
| Host reach widened | Some sites (5) to All sites (30) | 25 |
| New combination | Cookies + all sites | 10 |
| New code rule hit | Obfuscated code | 20 |
| New vulnerable library, or worse flaw in the same library | jquery 3.4.1, medium | 5 |
| New reputation finding | Now a free email, no website | 5 each |
| Gone or removed from the store since approval | Gone | 30 |

Keys are normalised so a rename is not a new finding: `perm:x:optional` and `perm:x` are one key, the three host
reach rules are one key, and libraries are keyed by name without the version. This reuses every number already in
`rules.ts` and gives the line the research asked for: `+cookies, +all sites; Capability 22 to 77`.

### Change-only rules

New table `CHANGE_RULES` in `rules.ts`, rendered on the Method page like the others.

| Rule | Points | Fires when |
|---|---:|---|
| New hard fail | 50 | A hard-fail rule fires that did not at approval |
| Publisher renamed | 25 | Listing publisher name differs |
| Contact email moved | 25 | Email domain differs. Same domain, new mailbox: 0, shown grey |
| New code after publisher change | 25 | Any of the three publisher rules fired and `scriptsHash` differs |
| Website moved | 15 | Publisher website domain differs |
| First update in over a year | 10 | Listing "updated" date at approval is 365+ days before the new one |
| New endpoints | 5 | The code names a domain it did not before. Evidence lists up to 5 |
| New sites | 5 | New host names while the reach rule is unchanged |
| Code grew by half | 5 | Script bytes up 50% or more, and by at least 100 KB |
| Extension renamed | 5 | Listing name differs |
| Privacy policy moved | 5 | Policy URL domain differs |

As everywhere in the engine, a rule scores once however many times it fires.

Shown, never scored: permissions and hosts removed, libraries upgraded or added without a known flaw, endpoints
removed, Manifest V2 to V3, script count and size change, users, rating and Featured badge (product rule: context,
never points).

Comparisons need a value on both sides. A field that was known at approval and cannot be read now is a gap
("Publisher not readable"), so a broken store scraper sends rows to Review instead of reading as "unchanged" or
"publisher changed".

### Tiers and verdict

Change uses the existing `TIERS.other`: Low 0 to 9, Medium 10 to 24, High 25 to 49, Critical 50+.

| Tier | Meaning | Verdict effect |
|---|---|---|
| Low | Same thing the team approved, or one small change | None. One click keeps the approval |
| Medium | One notable change | Review |
| High | Publisher moved, or several changes | Review |
| Critical | Full publisher swap, new hard fail, or a big reach jump | Review (recommended) |

Recommendation: Change tops out at Review. Deny stays with hard fails and with Critical on Code or Reputation,
which the new version is scored on anyway. A company rebrand changes name, email and website (65 points) and is
not proof of anything. Capability is already an exception in `verdict.ts`, so this is a second line in the same
spot. The alternative, Critical denies like Code and Reputation, is open question 1.

Statuses, using the existing four:

| Status | When | Shown as |
|---|---|---|
| `first-review` | Not on the list | "First review" (today's behaviour) |
| `scored` | Baseline and current both complete | Tier and points |
| `partial` | A set was over the cap, or a listing field was unreadable | Tier, points, gap. Review |
| `not-analysed` | On the list with no baseline, and the version has moved on | "No baseline". Review |

### Rules version

`RULES_VERSION` goes to 2. A baseline taken under older rules would make every rule added since look like a new
finding. `rules.ts` gets a small `RULE_SINCE` map (rule to the version that introduced it); the diff skips
findings from rules newer than the baseline and adds one grey note, "2 findings from rules added since approval".
Those findings still count on their own axis.

### How it would have scored known cases

Estimates from public reporting, not from the packages (they are gone from the stores). The fixtures in section 5
encode these.

| Case | What changed | Lines | Points | Tier |
|---|---|---|---:|---|
| Routine bug-fix release | Code only | none | 0 | Low |
| Adds the Tabs permission | One permission | 5 | 5 | Low |
| Adds Scripting | One permission | 10 | 10 | Medium |
| Cyberhaven 24.10.4, phished account | New code, new exfiltration domain | 5 | 5 | Low |
| ShadyPanda 2024 update | Remote fetch then eval | 5 + 15 | 20 | Medium |
| QuickLens after transfer, before the payload | New `.top` contact email | 25 | 25 | High |
| QuickLens payload | Plus code, endpoint, header stripping | 25 + 25 + 5 + 50 | 105 | Critical, Deny by hard fail |
| Great Suspender after sale | New owner, new code, new tracker host | 25 + 25 + 5 | 55 | Critical |
| Adds all sites and cookies | Reach jump | 25 + 15 + 10 | 50 | Critical |

Cyberhaven lands at Low. With "New endpoints" at 5 (decided 2026-11-09, to stop filter-list strings sending
routine updates to Review), a compromised account that adds no permissions and trips no code rule shows as a
Low row with one line, "New endpoints". It is left out of "Keep all" (decided 2026-11-09), so the reviewer has
to open that row, where the new domain is listed, and keep it on its own. Nothing forces a full review.

## 3. Verdict plumbing

The server cannot compute Change (it has no baseline), so the browser finishes the verdict.

1. `verdict.ts`: split `decide` into building the axes and `verdictFrom(axes, hardFails, unknown)`. Add
   `withChange(report, change: AxisInput): Report`, which swaps the Change axis in and re-runs `verdictFrom`.
2. Server reports are unchanged in meaning: Change is `first-review` and the snapshot rides along. CDN keys stay
   store, ID and version. Nothing about the baseline is ever sent.
3. Report page: if the extension is on the list with a baseline at another version, show
   `withChange(report, diff(entry.baseline, report.snapshot))`.
4. Uploads work the same way, since `analyse` already runs in the browser.

## 4. Finding new versions, and the List page

### Checking

New light route `GET /api/release/{store}/{id}` returning `{ id, version, listing }`, cached 10 minutes like
`/api/check`. It reuses `currentRelease` and `fetchListing`: one upstream request for Edge and Firefox, two for
Chrome. No download, no analysis.

When the List page opens, the browser checks approved store entries not checked in the last 6 hours, 4 at a time.

- Version unchanged: compare the listing only. This is what catches a transfer before the payload (QuickLens:
  transfer 1 Feb, payload 17 Feb).
- Version changed: fetch `/api/analysis/...` for the new version (the same cached report any first check
  uses), then diff.

Results go in a second localStorage key, `crx-sniffer:watch:v1`: per entry the time checked, version seen, and the
Change axis (about 0.3 KB each). It is a cache and is not part of the exported list.

Cost for a 100-entry list opened daily: 100 light lookups a day, about 3,000 a month, less whatever the CDN
absorbs. Full analyses only run for versions nobody has checked yet. Confirm against current Hobby limits before
building; active CPU for the analysis of a 26 MB package is the number to measure.

Entries approved before this ships have no baseline. If the store still serves the approved version (or always,
on Firefox), the baseline is backfilled silently. Otherwise the row reads "No baseline" until it is reviewed again.

### List page

One new column between Decision and Reason. The colored tier sits next to the plain points, as on the report.
Changed rows sort to the top, highest points first. The grey line under the title leads with the count.

```
Your list
2 changed since review · 12 approved · 3 denied · checked 9:14

Extension                          Decision   Since review                              Reason      Date
QuickLens     v1.4.0 > 1.5.2       Approved   Critical 105  Contact email moved, +3     Design      Nov 2
Grammarly     v14.1340 > 14.1346   Approved   Low        5  New endpoints               Marketing   Oct 20
Dark Reader   v4.9.135 > 4.9.140   Approved   Low        0  New version, nothing scored Everyone    Oct 12
Bitwarden     v2026.10.2           Approved   -             Same version                IT          Sep 30
Old Tool      v2.1.0 > 2.3.0       Approved   -             No baseline                 Sales       Aug 4
Bad Thing     v3.0.1               Denied     -                                         Hard fail   Jul 19
```

(Layout sketch with made-up rows. The mock uses real data.)

Clicking a changed row opens the math, one line per item, total highlighted, same `.li` rows as the report:

```
   25  Contact email moved               quicklens.app > doodlebuggle.top
   25  New code after publisher change
    5  New endpoints                     doodlebuggle.top
   50  New hard fail                     Strips page security headers
  105  Critical                          Review v1.5.2
```

- "Review v1.5.2" opens the report page with the Change row filled in, where Approve and Deny already live.
- A Low row shows "Keep approval" instead. It moves the entry's version, baseline and date forward. Nothing is
  ever kept automatically.
- "Keep all" in the grey line covers only new versions with nothing scored (0 points, no lines). A Low row with
  a scored line, such as one new endpoint, is counted separately ("1 low") and needs its own click.
- Fills follow the existing scale: f2 Low, f3 Medium, f4 High, f5 Critical, no fill for "-".
- Phone (390 px): the tier cell stays at 84 px beside Decision; points, summary, Reason and Date hide, as the
  axis rows already do. The version pair moves under the name in the existing small grey style.

Report page: the Change row stops saying "First review" and shows tier, points and the same lines. The grey line
under the Decide links already reads "Approved Nov 2 at v1.4.0".

Per Evan's process, step one of the build is a static mock of both views, desktop and phone, for approval.

## 5. Test plan

All engine tests sit next to the module, run offline, and use `__fixtures__/build.ts` to make packages.

**Snapshot (`analyse.test.ts`, `code.test.ts`, `libs.test.ts`)**
- Snapshot lists zero-point permissions, optional ones, and host names from content scripts.
- Endpoints: found in literals and template strings; not in comments; subdomains collapse; `co.uk` handled.
- 151 endpoint domains: truncated flag set, hash present. Both sets at the cap: serialised size under 8 KB.
- Libraries include a clean copy, not just vulnerable ones.
- `scriptsHash` is stable across file order and changes when one byte of one script changes.

**Diff (`change.test.ts`)**, built from a small `snapshot()` helper with overrides:

| Fixture pair | Expect |
|---|---|
| Identical | 0, Low, no findings |
| Code changed only | 0, Low |
| + `tabs` | 5, Low |
| + `scripting` | 10, Medium |
| Optional `cookies` becomes required | 7 (15 less the 8 it already scored) |
| Some sites to all sites, with cookies | 25 + 10 |
| New host, same reach rule | 5, once for three hosts |
| Permission removed | 0, listed as removed |
| New `_0x` obfuscated file | 20, plus New hard fail 50 when it calls the network |
| jquery 3.4.1 to 3.5.0, both flawed, same severity | 0 |
| New vulnerable library | its severity points |
| New endpoint domain | 5; new subdomain of a known domain: 0 |
| Publisher renamed | 25 |
| Email mailbox changed, same domain | 0 |
| Email domain changed and scripts changed | 25 + 25 |
| Publisher null on one side | no points, gap, `partial` |
| Listing updated 400 days after baseline | 10 |
| Scripts 200 KB to 320 KB | 5; 20 KB to 60 KB: 0 |
| Baseline rules v1, current v2 with a v2-only rule | not counted, note added |
| Truncated set, hashes equal / differ | no gap / gap and `partial` |
| The nine cases in the table in section 2 | the points and tiers shown there |

**End to end (`analyse.test.ts`)**: build v1 and v2 packages, analyse both, diff the two snapshots, assert the
axis. One pair per carried-finding kind.

**Verdict (`verdict.test.ts`)**: `withChange` Medium turns Approve into Review; Low leaves it; Critical is Review,
not Deny; a hard fail still denies; `first-review` output is byte-for-byte what it is today.

**List (`ui.test.ts`)**: v1 file opens with no baselines; v2 round-trips; a malformed snapshot rejects the entry;
oversize arrays are rejected; keeping an approval moves version, baseline and date; "Keep all" skips a Low row
that has a scored line; sort puts changed rows first;
summary strings for each state.

**Route (`stores.test.ts`)**: `/api/release` shapes for the three stores, gone, and upstream error.

**Live (`vitest.live.config.ts`, not in CI)**: Firefox keeps old versions, so diff two real uBlock Origin
versions end to end.

**Calibration, once, before shipping**: run the diff over consecutive real versions of about 10 popular Firefox
add-ons. If more than about 1 in 5 routine updates lands above Low, the points are too hot and get tuned before
release. The threshold is a proposal.

## 6. Build order

Each step ships on its own.

1. Static mock of the List column and the Change row, desktop and phone.
2. Engine: endpoints, all libraries, snapshot on the report. Rules version 2.
3. Engine: `change.ts`, `CHANGE_RULES`, `withChange`. Method page section.
4. List: baseline on the entry, file format 2, compact storage, icon shrink.
5. `/api/release`, the watch cache, the List column.
6. Report page Change row and "Keep approval".

## Open questions

1. **Does Critical Change deny?** Recommended: no, Review at most. Alternative: deny, matching Code and Reputation.
2. **Check on open or on a button?** Recommended: automatic when the List page opens, at most every 6 hours per
   entry, plus a "Check now" link. A burst of lookups lets the server see a list's IDs in passing (nothing is
   stored, and IDs are never logged with addresses). A button makes that an explicit act.
3. **No alerts when the page is closed.** There is no way to push without server state. Acceptable for now, or is
   a script a team can run on its exported list file (cron or GitHub Action) worth a later phase?
4. **Low changes: one click or automatic?** Recommended: one click, and "Keep all" for rows with nothing scored. Automatic is less work but
   means an approval moves without a person.
5. **Watch denied entries too?** Recommended: no. It halves the lookups and a denied extension changing is
   rarely actionable.
6. **Publisher points.** 25 for a rename and 25 for an email domain move put either one alone at High. Too hot,
   or right?
7. **Per-file hashes.** They would allow "3 of 41 scripts changed" and name the files. Cost is 12 bytes a script:
   0.1 KB for Dark Reader, 8.6 KB for Grammarly. Left out of v1; one combined hash only.
8. **Version history.** Keep the last few kept versions and dates on the entry (about 40 bytes each) as a record,
   or only the latest?
9. **Export.** Should the Export page warn "2 approved extensions have unreviewed changes" before it writes a
   policy file?
10. **Endpoint domain age and SDK fingerprints.** Both are in the research (newly registered domains, Mellowtel-type
    SDKs) and both would sharpen "New endpoints" and "new library". Out of scope here.

## Mock findings (2026-11-09)

Mock: `docs/mocks/change-axis.html`, published privately at https://claude.ai/artifact/7aBZgU4GPqEKQ2iQxSytRd.
Six Firefox add-ons were run through the current engine at an older and the current version, then scored with
the rules above by a scratch script. The table shows the scores after "New endpoints" went from 10 to 5.
Publisher fields are the same on both sides, since stores keep no history.

| Add-on | Approved version | Current | Points | Tier | Lines |
|---|---|---|---:|---|---|
| Bitwarden | 2026.5.1 (Jun 8) | 2026.10.2 (Nov 2) | 13 | Medium | Privacy settings (optional) 8, New endpoints 5 |
| Tampermonkey | 5.4.1 (Nov 20, 2025) | 5.5.0 (May 8) | 18 | Medium | Proxy (optional) 15, Containers 3 |
| uBlock Origin | 1.71.0 (May 20) | 1.76.0 (Nov 8) | 5 | Low | New endpoints 5 |
| Privacy Badger | 2026.8.7 (Aug 7) | 2026.9.15 (Sep 15) | 10 | Medium | Scripting 10 |
| Multi-Account Containers | 8.3.8 (Jun 24) | 8.4.0 (Oct 26) | 0 | Low | none |
| Dark Reader | 4.9.126 (Jun 3) | 4.9.135 (Nov 6) | 0 | Low | none |

What this showed:

- 3 of 6 land at Medium (4 of 6 before the endpoint change). These pairs are one to six months and several
  releases apart, so this is not the calibration run in section 5. All three are permission adds.
- "New endpoints" fired on 2 of 6. On uBlock Origin the new domains are `doubleclick.net` and `google.com`, which
  are strings in filter rules, not calls. At 10 points this rule alone sent a row to Review; at 5 it does not.
- "First update in over a year" cannot work as written. Chrome gives one "updated" date, so the rule would fire
  whenever nobody opened the list for a year, however many releases shipped in between. It needs a rethink or
  should be dropped.
- Layout: the version pair does not fit beside Reason and Date at 980 px. The mock moves Reason, Date and Remove
  into the open row, and the row summary is the first line plus a count ("New endpoints, +1 more").
- The app shows no icon for add-ons whose icon is an SVG (uBlock Origin, Multi-Account Containers). The mock
  uses the store PNG for those two.

New open questions:

11. ~~New endpoints at 10 or 5?~~ Decided: 5.
12. **Drop or rework the dormancy rule?**
13. **Reason, Date and Remove in the open row?** The alternative is to keep them as columns and show only the new
    version in the row.
14. ~~A new endpoint alone is now Low.~~ Decided: Low rows with a scored line are left out of "Keep all".
