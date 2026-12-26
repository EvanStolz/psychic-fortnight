# What the app promises

Every rule the app relies on, how we tried to break it on 2026-12-26, and what holds it now. "Broke" means it was not true
before that date. `src/lib/promises.test.ts` holds the first five groups unless another place is named.

## A check that could not run never counts as a pass

| Rule | Tried | Result |
| --- | --- | --- |
| "Not on any malware list" means someone looked | A Firefox add-on. The list has 9,178 entries and none is for Firefox | **Broke.** It now shows as not analysed, and will look by itself once the list holds one |
| | The Proof page's "every check ran" | **Broke** once Firefox add-ons had this gap. A line under the figures says it |
| | A plain zip, which has no ID to look for | **Broke.** Not analysed, unless its hash is on the list |
| | A list with one quote left open, which hides every row after it | **Broke.** The list is refused |
| | The list does not load | Held |
| Today's list is used | A file opened in a browser that kept an old copy of the lists | **Broke.** The copy was used however old it was. Now it is checked for a newer one |
| "Libraries: None" means someone looked | The library database does not load | **Broke** in Details. The Code result was right |
| Every script is read or named | A content script or background script without a .js ending | **Broke.** It is named as not read. Reading it would change scores |
| | Too large, damaged, or outside the package | Held |
| "None" for domains, services and libraries means someone looked | The only script is too large, or has no .js ending | **Broke** in Details. It says not analysed |
| Unknown permissions are named | One written with settings, such as `{"fileSystem": ["write"]}` | **Broke.** It was skipped without a word |
| A check that did not finish is visible | Reach in the table on a wide screen, and the count above a checked list | **Broke.** Reach gets a `+`, and the count says how many were partly analysed |
| "Nothing new" means everything was compared | New sites it can ask for later, a list of permissions past 150, findings past 150 | **Broke.** All three are named |
| | A check that did not run on the new version, or one that never answers | Held |

## An answer we do not understand is not "gone from the store"

| Rule | Tried | Result |
| --- | --- | --- |
| Only the store's own words mean gone | A page about traffic, a firewall, an empty answer, half an answer, other JSON, for each store | **Broke** for all three. Each added 30 points for a fault that was not the extension's. Now they are faults |
| The real ways to say gone still work | Extensions that were taken down in each store | Held, also by `npm run test:live` |

## Nobody can see who checked what

| Rule | Tried | Result |
| --- | --- | --- |
| Our log lines never name an extension | An unexpected error whose message quotes the package | **Broke.** The line now says where our code failed and leaves the message out. Lint keeps `console` out of every file but `src/lib/server/log.ts` |
| Our server never passes on or logs the visitor | Every route, with an address, a cookie and a browser name to leak | Held |
| A checked list stays out of web addresses | Opening a row on a slow connection | **Broke.** The ID went in the address. It now follows `#`, which browsers do not send. `look.mjs` checks it |
| | The `Referer` header of later requests | **Broke.** It repeated the ID. The site now sends none |
| Text that names no extension is not sent | Something else pasted in the search box by mistake | **Broke.** It was sent and logged. The browser now refuses it first, with the two exceptions below |
| Opening the library or a saved extension sends no ID | A slow connection | Held by `look.mjs` |
| A file is never uploaded | Every request while a file is read | Held by `upload.test.ts` |
| Kept readings do not say which extension it is | Keys and contents | Held by `reading.test.ts` |

## Scores

| Rule | Tried | Result |
| --- | --- | --- |
| Ratings, user counts, badges and kind never score | Each one changed by itself | Held |
| Removals never score | Everything removed at once | Held by `change.test.ts` |
| The malware list and the listing are never part of a kept reading | Both changed between two checks | Held by `reading.test.ts` |

## Your library

| Rule | Tried | Result |
| --- | --- | --- |
| What you save can be read again | A file with an ID Firefox would refuse, or an icon of no size | **Broke.** After a reload the whole library read as empty, and the next save would have replaced it. Such IDs and icons are no longer taken, and one bad entry no longer hides the others |
| The app never runs an extension's code | A package that marks the page if any of it runs | Held. Lint also refuses `eval` and `new Function` in our code |
| The engine runs in the browser | An import from Node | Held. Lint refuses it |

## What does not hold yet

- Checking one store link puts its ID in a web address, which our host logs. The Privacy page says so. Changing it means giving
  up the copies the CDN keeps, so it is Evan's call.
- The search box sends an email address, because Firefox IDs look just like one. A checked list leaves them out.
- Until the page's script has loaded, or with scripts off, the search box sends whatever is in it.
- Scripts inside HTML pages are not read, and the report does not say so. Chrome runs them only in sandboxed pages, or in old
  extensions that list them by hash.
- An update check of an Edge or Firefox extension whose version has not changed looks for its ID on the malware list, but not
  for its hash.
- `https://*:443/*` and `*://*.com/*` count as one site, though they cover far more.
