# Rating against other extensions

Status: waiting for Evan to pick a version of the mock. Data collected 2026-12-21 with `scripts/peers.mjs`.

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

## Proposal: reach apart from warning signs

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

The other version keeps Capability and colors it by rank: Low for the bottom half, Critical for the top 5%. It is a smaller
change, but 1Password still shows Critical in red.

The rank says how unusual a score is, not how safe an extension is. The page should say so.

The app would ship the sorted points as a small file, with no names in it and no database. `scripts/peers.mjs` refreshes it.

## Odd results to go through next

- **"Removed from the store" on six that are live:** Volume Booster, 1ClickVPN, SelectorsHub, Netflix Picture in Picture,
  Sider and Pie Adblock. The list records a past removal. The label is wrong, and 60 points is probably too many.
- **"Runs code it downloads" on Teleparty and Scener:** the match is a Firebase file, `firebase-messaging-sw.js`. Check
  whether the extension ever loads it.
- **"Strips page security headers" on 15:** including Tampermonkey, Ghostery and Checker Plus for Gmail. Probably true,
  but a hard fail may be too strong when it covers a few sites or the extension's own requests.
- **Unreadable scripts in 10:** some are macOS leftovers (`__MACOSX`) that are not scripts, some are over the 12 MB limit.
- **Slow checks:** 43 of 610 took over 3 seconds with four running at once. The slowest took 11.
