# Rating against other extensions

Status: built with reach apart from warning signs, which Evan picked on 2026-12-21. He approved the point changes below the same day.

Mock: `docs/mocks/rating.html`, with six real reports in two versions.

## The data

610 extensions: 411 from the Chrome store's front and category pages with at least 100,000 users, and the 199 most used
Firefox add-ons that could be scored. Some appear in both stores. Two were too large to check.

| Axis | Low | Medium | High | Critical |
| --- | ---: | ---: | ---: | ---: |
| Capability | 119 | 110 | 186 | 195 |
| Code | 310 | 175 | 114 | 11 |
| Reputation | 467 | 132 | 3 | 8 |

Capability is the axis that does not work: 381 of 610 (62%) are High or Critical, because 63% can reach every site. Code
and Reputation already separate extensions well.

### 1,000 extensions, 2026-12-23

750 Chrome extensions with at least 100,000 users and the 250 most used on Firefox. The first sample came from the
store's own pages, which leave out names like Microsoft Single Sign On, Webex, LastPass and Bitwarden. The store has no
list by users, so `scripts/known.txt` adds 374 found by looking up product names in its public index. It is a list of
popular extensions, not the exact top 750.

- Of 602 in both samples, 601 kept their points. Norton Password Manager had a new version.
- Typical reach is now 16 to 75 points, from 16 to 78.
- Hard fails: 20 of 1,000. MEGA had one by mistake, for a setting only Firefox reads.

## The rating: reach apart from warning signs

- **Reach** replaces Capability. It says how much an extension could do, which is not a fault, so it has no color. It
  shows Narrow (bottom 20%), Typical or Wide (top 20%), and the share of popular extensions with fewer points.
- **Warning signs** are Code, Reputation and Change. They keep today's tiers and colors, and also show the share.
- Points stay in the opened row.

| | Reach | Code | Reputation |
| --- | --- | --- | --- |
| 1Password | Wide 98% | High 96% | Low 0% |
| Urban VPN | Wide 96% | High 96% | High 98% |
| Dark Reader | Typical 45% | Low 0% | Low 0% |
| Zoom | Narrow 4% | Low 0% | Low 42% |

The rank says how unusual a score is, not how safe an extension is, and the page says so.

The app ships the sorted points as `src/lib/engine/peers.json`, under 1 KB with no names in it. `scripts/peers.mjs`
refreshes it. Run it again after any change to points.

## Fixed

Scoring all 610 again gave the same points for 608. The other two are Teleparty and Scener, which lost a false flag.

- **Unused Firebase file:** Teleparty and Scener were flagged for running downloaded code. The file was a leftover that
  nothing starts. A worker script now counts only when another file in the package names it.
- **Unreadable scripts:** JSON saved as `.js` and macOS leftovers no longer count as scripts, and UTF-16 scripts are read.
- **Wrong label:** "Removed from the store" is now "Once removed from the store", since some came back.
- **Library check on large files:** files from 8 to 12 MB were skipped without saying so. They are now checked.
- **Harmless permissions the rules did not know:** `publicSuffix`, `windows`, `commands`, `tabHide` and `downloads.shelf`
  are now listed at 0 points. Others still show as unknown.
- **Speed:** 43 of the largest and oddest packages took 134 seconds in total before and 83 after. Across all 610, checks
  over 3 seconds fell from 43 to 13, with four running at once. Scripts with none of the words a rule looks for are no
  longer parsed. The very largest, such as Sider with 59 MB of script, are still slow.

## Point changes Evan approved on 2026-12-21

1. **Stripped headers on a few pages: 15 points instead of a hard fail.** A rule counts as limited only when it is tied
   to certain tabs, named sites or the extension's own pages. It stays a hard fail when it covers every site, five or
   more named sites, or cannot be read.
2. **Once removed, now back in the store: 20 points instead of 60.** Only when the store shows a listing for that ID.

Scoring all 610 again: 594 gave the same points, and the 16 that moved are the ones these two rules are about.

- Header rule: 12 extensions lose the hard fail (SBlock too, limited to LinkedIn). Tampermonkey, FetchV and Responsive
  Viewer keep it. With the 15 points, Sider and RSS Feed Reader go from Code High to Critical.
- Removal rule: 6 extensions go from Critical to High, or Medium for Sider.
- Hard fails among popular extensions: 8 of 610, down from 20.

Looked at and not recommended: fewer points for "Code built from data" on Manifest V3, where Chrome blocks most of it. It
would move 136 extensions down a tier, but an attack like ShadyPanda would then show as Low.

## Known attacks on a first check

Rebuilt as harmless packages in `src/lib/engine/attacks.test.ts`.

| Attack | Result |
| --- | --- |
| QuickLens, 2026 | Caught: hard fail for stripping page security headers |
| ShadyPanda, 2024 | Flagged: Code Medium |
| Cyberhaven, 2024 | Missed: Code Low, only its reach stands out |

Comparing versions is what should catch the last one.
