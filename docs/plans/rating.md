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

### Kinds, 2026-12-23

Reach is also compared within a kind: Bitwarden has more reach than 89% of all 1,000, but than only 7 of 16 password managers.

- **How a kind is found:** `src/lib/engine/kinds.ts` holds a list of kinds with the words that give each away. It looks in the
  extension's name first, and the kind named first wins, so "Adblock for YouTube" is an ad blocker. Only when the name says
  nothing does it look in the publisher's one-line description, with stricter words.
- **Why not the store's categories:** they mix kinds and split them. Chrome files Bitwarden, uBlock Origin Lite and NordVPN
  under privacy, but 1Password under workflow.
- **When it says nothing:** no clear match, or fewer than 10 popular ones. An extension in both stores counts once.
- **What it changes:** one line under Reach. No points, and no effect on Narrow, Typical or Wide.

Of the 1,000, 387 are counted across 21 kinds. Claude read through every match in the sample, and some of the matches among
5,593 names outside it. A publisher could pick words to land in another kind, which is why the report names the kind.

| Kind | Popular ones | Middle reach |
| --- | ---: | ---: |
| VPNs and proxies | 34 | 118 |
| Password managers | 16 | 100 |
| Shopping tools | 31 | 70 |
| Ad and tracker blockers | 30 | 65 |
| Translators and dictionaries | 26 | 48 |
| YouTube tools | 30 | 15 |
| Games | 11 | 0 |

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

## Remote scripts Chrome blocks: 20 points, approved 2026-12-23

Code that loads a script from the internet stays a hard fail, unless only the extension's own pages could run it. Chrome
blocks outside scripts there under Manifest V3, so it may never run. It then scores 20 and the finding says why.

It counts as blocked only when all of these hold, and stays a hard fail otherwise:

- It is a Chrome or Edge package on Manifest V3 with no sandboxed pages.
- It does not ask for `scripting`, `userScripts` or `debugger`, which could put the code into a web page.
- The file is not one of its content scripts, and no other script or JSON file in the package names it.

Scoring everything again moved exactly three extensions: Pear Deck Power-Up (Code Medium), EmojiCopy (Medium) and Speed
Dial (Critical, since it had 30 points already). Diigo, Feedbro and Teleparty keep the hard fail. Hard fails among the
1,000 went from 20 to 17.

## Facts with no points, 2026-12-23

Shown on the Details tab. Evan decides whether any of them should ever score. Shares are of 991 popular extensions; nine
downloads timed out.

| Fact | Popular ones | Most common |
| --- | ---: | --- |
| Can read work sites | 68.6% | 63.8% read every site; 4.8% name one, such as Gmail (23) or Google Docs (18) |
| Can read AI sites | 65.5% | 63.8% read every site; 1.7% name one, mostly through a pattern for all of Google |
| Usage tracking | 16.5% | Google Analytics 101, Amplitude 20, Mixpanel 19, Segment 15, PostHog 13 |
| Error reports | 13.7% | Sentry 102, Datadog 21, Bugsnag 9 |
| Online settings | 9.7% | A file on its own server (67 extensions), GrowthBook 13, LaunchDarkly 7 |

- **Only full addresses count.** Ad blockers name trackers in order to block them, so `hotjar.com` in a script means
  nothing. `https://api.mixpanel.com/track` is where data goes. None of the ad blockers in the sample is named for a tracker
  it blocks.
- **Meta Pixel is left out.** The only two hits were SEO tools that look for it on pages.
- **What it cannot see:** an address put together while the code runs, and scripts too large to read (9 extensions), which
  the tab says.
- **What it does not prove:** that the code uses the address. Libraries carry addresses their owner never turns on.
- **Online settings** matter because they can change what an extension does without a new version. Most are ordinary, such as
  Proton Pass's form rules. No points rest on it.
