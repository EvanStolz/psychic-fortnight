---
name: verify
description: Check a change to CRX Sniffer before calling it done. Use before opening or merging a pull request, or when asked whether a change works.
---

# Verify a change

Do the steps in order. After a failure, fix it and run only what failed again.

1. **Run the checks.** The first three can run side by side. Build after them, since it writes to the same `.next` folder.

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

2. **Try the real stores** if the change touches store lookups, downloads or the malware lists. It takes about a minute.

   ```bash
   npm run test:live
   ```

3. **Look at it in a browser.** Start the build with `npx next start -p 3124`, then run the command below. It needs
   Playwright. It opens every page at 1280 and 390 pixels wide and fails on sideways scrolling, console errors, a report
   that never loads, or a library, saved extension or checked list that sends an ID in a web address. Open the
   screenshots of the pages you changed, and click through anything new by hand. Stop the server you started, and no other.

   ```bash
   node .claude/skills/verify/look.mjs http://localhost:3124 /tmp/look
   ```

4. **Try the Vercel preview** after pushing. Find the `crx-sniffer-2` deployment whose commit is yours and wait until it is
   ready. Previews need a sign-in, so get a share link and give it to `look.mjs` in place of the local address. Measure
   speed here, never on your own computer, which is much faster.

5. **Check the promises.** Read the diff against "Product decisions" in `AGENTS.md` and against `docs/SECURITY.md`. If the
   change stores, sends or logs anything new, stop and ask Evan.

6. **Report.** Say what passed, what failed and what you skipped, with the reason. If a site, tool or permission was
   missing, name it. A step that did not run is not a pass.
