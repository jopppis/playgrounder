# Sync plan

Status: proposed 2026-12-19. Nothing is built yet. Each step says when it's done, as in the 1.0 plan.

This plan adds sync between browsers: a person's visits, ratings, notes and edits stay the same in every browser they use. It builds option 2 of "Sync between browsers, if it comes" in [decisions.md](decisions.md). Once every step is done, this file is deleted, and decisions.md keeps what was decided.

## Requirements

Set by the owner on 2026-12-18:

1. Optional.
2. Privacy respecting.
3. No one else can read the data, not even the admins.
4. Malicious users can't cause large bills.
5. Easy to use.
6. Nothing goes out of Europe.

## How it works

### The sync code

- "Turn on sync" makes a sync code: 128 random bits, shown as 26 characters of Crockford's base32, in groups. Reading a code ignores case and hyphens, and takes I and L as 1 and O as 0.
- The browser derives two values from the code with HKDF-SHA-256 in WebCrypto:
  - the key, for AES-256-GCM, which never leaves the browser;
  - the token, 32 bytes, which the browser sends to the server as `Authorization: Bearer`.
- The server names the copy by the SHA-256 of the token. It never sees the code or the key, and the copy's name can't be used to call the API.
- Whoever has the code can read and change the data. The app says to keep the code, for example in a password manager: it also brings the data back if every browser loses it.

### The synced copy

- One copy per code: the backup file's JSON as `makeBackup` writes it, with the visits, their tombstones and the edits. It is compressed with `CompressionStream('gzip')`, then encrypted.
- Its bytes: a format byte, the 12-byte IV, then AES-GCM's ciphertext with its tag. Each write has a new random IV.
- `exportedAt` is the time of the write.
- At most 1 MiB. 10,000 visits take about 1.5 MB as JSON (`MAX_BYTES` in `web/src/store/backup.ts`), and gzip makes that several times smaller. The app checks the size before it uploads and says why it can't.

### The server

- A standalone Bunny Edge Script, about 150 lines, at `https://sync.leikkipuistokartta.fi`. It keeps no state of its own. The copies are in a private storage zone, `playgrounder-sync`, in Stockholm, Standard tier, with no replication. Only the script and `pg` have its password.
- The same script, pull zone and storage zone serve the site, staging and development (decision 1). The app uses the sync host on those three, and hides sync on any other address, such as a b-cdn.net one.
- Its API. Every request has `Authorization: Bearer <token>`:

  | Request | Answer |
  | --- | --- |
  | `GET /v1/copy`, with `If-None-Match` when the browser has an ETag | 200 with the copy and its `ETag`, 304, or 404 |
  | `PUT /v1/copy`, with `If-Match: <etag>` to replace or `If-None-Match: *` to create | 200 or 201 with the new `ETag`; 412 when the copy changed meanwhile; 413 over 1 MiB; 507 when the store is full |
  | `DELETE /v1/copy` | 204, or 404 |

- The ETag is the SHA-256 of the stored bytes. Bunny's storage API has no conditional writes, so for a PUT the script reads the current file, checks the condition, then writes. Two writes within the same few tens of milliseconds can still lose one. The browser that lost still has its data, and writes it again at its next sync.
- A copy's file is its name's first two hex digits as a folder, then the whole name: 256 folders. Creating a copy is refused when its folder holds 200, which caps the store at 51,200 copies, about 50 GB.
- CORS allows only the site's, staging's and development's origins (`http://localhost:5173`), and `Access-Control-Max-Age: 7200` spares most preflights. Every answer has `Cache-Control: no-store`.
- The script loads no code from other hosts when it runs. If it needs the Bunny SDK, the SDK is bundled in at deploy.

### Staging

- Staging's app uses the same sync host. The app mixes its site into the token, so that the same code gives staging and development copies of their own, and testing there never changes anyone's synced data, as staging never changes anyone's visits today (open decision 8).
- After the merge, a change to the script goes live for every site at once, from `main`, without a try on staging first. Its tests have to carry it, and it keeps `/v1/` working for every app version still in use. A change that would break that adds `/v2/` beside it.

### Merging

- A sync reads the copy, merges it into the browser record by record, and writes the merged copy back if the browser has anything newer than the copy or missing from it. The read sends the last ETag, so it is usually a 304 with no body.
- The merge is the backup import's: for each playground the record with the newer `updatedAt` stays, and tombstones keep removed things removed. Only records that change are written, and the other tabs get them.
- Edits that the published playgrounds have caught up with are dropped from an incoming copy, as an import drops them.
- A copy from a newer app version, with a higher `version`, stops sync in this browser until the page is reloaded. The browser never writes such a copy back, so an older app can't drop fields it doesn't know. A copy that doesn't decrypt stops sync with an error, and is never overwritten.
- A 412 means another browser wrote meanwhile: read, merge and write again, up to three times.
- One tab at a time syncs, under a Web Lock. The code, the last ETag and the time of the last sync are in a new setting, `sync`, which every tab sees.

### When it syncs

- After the app loads the browser's data, when the page becomes visible again, when the browser comes back online, 2 seconds after the last change, and at once when the page is hidden with a change still waiting.
- Not on a timer. A browser left open on another screen catches up when it is next looked at.
- When the copy's `exportedAt` is more than 30 days old, the browser writes it again, so that a copy in use never expires.

### Adding a browser

- The sync section shows a QR code of a link to the same site, such as `https://leikkipuistokartta.fi/#sync=<code>`, a button to copy that link, and the code itself.
- Opening the link, or pasting the code into "Join with a code", asks first. The dialog says that this browser's data will be combined with the synced data, and shared with every browser that uses the code. That also guards against a link from someone else.
- The app takes `#sync=` out of the address at once, so the code doesn't stay in the history or a bookmark. Browsers never send the part after `#` to a server.
- On iOS, a Home Screen app doesn't share Safari's data, and links open in Safari. The code is copied in Safari and pasted in the app. The install hint says so, beside the backup.

### Turning it off

- "Stop syncing in this browser" forgets the code. The data stays in the browser, and the copy stays for the other browsers.
- "Delete synced data" deletes the copy, then stops syncing in this browser. The other browsers find the copy gone at their next sync.
- A 404 after a sync that worked means that the copy was deleted in another browser, or expired. The browser stops syncing and says so. Its data stays, and turning sync on again makes a new code.
- Poista tiedot on Omat tiedot also stops syncing in that browser, or the next sync would bring everything back. Its dialog says so.
- `pg sync-prune`, run monthly by a workflow, deletes copies not written for 12 months.

### Edits get tombstones

- Discarding an edit deletes it today, so a sync would bring it back from another browser. It leaves a tombstone instead, in the `edits` store and in backups: `{ playgroundId, op: 'update', baseRev, patch: {}, updatedAt, deleted: true }`, with the published playground's rev as `baseRev`, or 0 for an added one.
- 1.0 reads that as an update that changes nothing, and skips it, so backups stay at `version` 1.
- A tombstone stays for good, as a visit's does. Edits that the published playgrounds have caught up with are still deleted: every browser settles them the same way.
- Whatever reads the edits skips tombstones: the map, the list of changes, the changes file, the backup reminder's count and the import summary.

### Where it runs, and what the server sees

| Part | Where |
| --- | --- |
| Encrypting and decrypting, the code and the key | The user's browsers |
| The sync pull zone | Bunny's European edges only, as the site's |
| The script | The edge that takes the request |
| The copies | The storage zone in Stockholm, with no replicas |
| The QR code | Drawn in the browser |

The server sees the token, the copy's size, when it is read and written, and IP addresses. The logs keep those for 3 days without the IP address's last part, as the site's do.

## Against the requirements

| Requirement | How |
| --- | --- |
| Optional | Off by default. While it's off, nothing is sent. |
| Privacy | No account or email. The server sees only what the table above lists. A copy goes when the user deletes it, or after 12 months without use. |
| No one else can read it | The key is only in the user's browsers. Bunny, or the owner as admin, can't read a copy or forge one. They can delete it or put back an older one, and the merge makes an older one harmless. The limit, as for any web app: a malicious app update could take the code. |
| No large bills | See "Costs and limits". |
| Easy to use | One button. Another browser joins with a QR code, a link or a pasted code. No passwords. After that it syncs by itself. |
| Europe | See "Where it runs". No third parties. |

## Costs and limits

What bunny.net offers, from its docs as read on 2026-12-18 and 2026-12-19:

- No spending limit, budget or cost cap, on the account or on any product. The only billing alerts are emails when the balance runs low.
- The prepaid balance doesn't stop usage. At zero, usage goes on and the balance goes negative. The account is disabled after 4 days, or once the debt is larger than the largest single top-up, and that takes the whole site offline. Auto-recharge charges up to every six hours, and the docs mention no total limit.
- A pull zone's monthly bandwidth limit disables the zone until the next billing cycle. The docs don't say how quickly, and it counts bandwidth only.
- A pull zone's per-IP request limit slows down an IP address's requests beyond it.
- Edge Scripting costs $0.20 per million requests and $0.02 per 1,000 s of CPU time, and at least $0.22 a month. The docs give no way to cap it.
- Storage costs $0.01 per GB a month in one region, with no request fees, and traffic from storage to the CDN is free.

Sync has three limits:

1. **Storage, in the script.** At most 1 MiB per copy and 51,200 copies: about 50 GB, $0.50 a month.
2. **Bunny's, on the sync pull zone.** A monthly bandwidth limit of 10 GB, which costs $0.10, and a limit of 5 requests a second per IP address. A flood stops sync until the next month rather than running up a bill. The map is on its own pull zone, so it stays up. Step 6 finds out whether a disabled zone also stops the script's request fees.
3. **Ours, outside Bunny: `pg sync-guard`.** A workflow runs it every hour. It reads the script's cost this month from Bunny's API (`MonthlyCost`). Over $5, it blocks the sync pull zone with an edge rule and opens an issue, and `pg sync-guard --resume` lifts the block. The most it lets through is what the traffic costs between two runs, plus any delay in Bunny's figures. It relies on GitHub running the schedule.

In normal use, a few hundred people syncing a few times a day make well under a million requests a month. The script then costs its $0.22 minimum, and storage less than a cent.

## Not chosen

- **Bunny Database:** in preview, and its docs don't say it can be kept in Europe.
- **A transfer link** (option 1 in decisions.md): it moves data one way, once.
- **Google Drive, iCloud and the like:** they take the data out of Europe. remoteStorage, WebDAV and WebRTC stay out for the reasons decisions.md gives.

## Decisions

Decided by the owner on 2026-12-19:

1. **One sync for both sites.** One script, one pull zone, one storage zone and one hostname, `sync.leikkipuistokartta.fi`, serve the site, staging and development, rather than a second set for staging.

## Open decisions

Each has a proposal. The owner settles them in step 1.

1. **A server part.** The script is the first code of the app that runs on a server. AGENTS.md's "No backend" would become "No backend, except an Edge Script that stores encrypted sync copies". Proposed: yes.
2. **Bunny setup.** The API key got 403 on Edge Scripting and DNS on 2026-12-18. Proposed: add Edge Scripting to its scope, which `pg sync-deploy` and `pg sync-guard` need, and create the storage zone, the script and the DNS record once in the dashboard, following RUNBOOK steps.
3. **The QR code.** A small library, or about 300 lines of our own (decisions.md, "Dependencies"). Proposed: a library, chosen in step 9 for its size and upkeep, and loaded only with the sync section.
4. **The guard's limit.** Proposed: $5 a month.
5. **Expiry.** Proposed: 12 months without a write. A copy in use is rewritten at least every 30 days.
6. **The backup reminder.** Proposed: hidden while sync is on and its last attempt worked, since the data is then in the copy and the other browsers.
7. **The legal basis** for the synced copies in the privacy notice: the service the user asks for (GDPR Article 6(1)(b)), or consent (6(1)(a)). The owner decides.
8. **Staging's copies.** Proposed: separate, as "Staging" under "How it works" describes. Shared copies would let the owner try staging with real synced data, but a fault in a pull request could then damage that data in every browser.

## How it ships

- The plan is built on the branch `sync`, with a draft pull request to `main` from step 1. Its `staging` label puts the app on staging (AGENTS.md, "Staging").
- The sync server is set up in step 2 and goes live in step 5, long before the merge. Until the merge only staging uses it, so `pg sync-deploy` puts the branch's script on it by hand, and the tests in steps 6 and 11 can stop it for a while.
- Each step is tried on staging, with two browsers syncing, on an iPhone (Safari and a Home Screen app), an Android phone and a desktop browser.
- After the merge, the script is deployed only from `main`: CI deploys it whenever `web/sync/` changes, as it deploys the app.
- The strings are in `web/src/i18n.ts` in Finnish and English. The lines in CHANGELOG.md come with the merge.

## Tests

- **Vitest, app:** the code's characters, the derived token for each site and the key, and the copy's bytes, against test vectors in `fixtures/sync.json`. The merge against a fake server: 304, 404, 412, a newer version, and a copy that doesn't decrypt. Edit tombstones in backups, including that 1.0's reader skips them.
- **Vitest, script:** against a fake storage API: the token, the conditions, the size and count limits, CORS, and unknown paths and methods.
- **Playwright:** a fake sync server with `page.route`, and two browser contexts. Turning sync on, joining by link and by code, a change in one browser showing in the other once it is visible again, and deleting the synced data stopping the other.
- **pytest:** which copies `pg sync-prune` deletes, when `pg sync-guard` blocks, and the sync zones in `pg cdn-config`.

## Steps

### Phase 0: Prepare

1. **Settle the open decisions,** then commit this plan to the branch `sync`, with a line about it in AGENTS.md, and open the draft pull request.

   Done when every open decision is settled and the draft pull request is open.

2. **Bunny:**
   - the storage zone `playgrounder-sync`, in Stockholm, Standard tier, with no replication;
   - the standalone script `playgrounder-sync`, with a pull zone of its own;
   - the DNS record for `sync.leikkipuistokartta.fi`;
   - the API key's scope (open decision 2).

   The IDs go in `tools/src/pgtools/bunny.py`. The storage password goes in `.env` and in the production environment's secrets, beside the workflows that use it.

   Done when the script answers at `https://sync.leikkipuistokartta.fi`.

### Phase 1: Data

3. **Edit tombstones,** as "Edits get tombstones" describes.

   Done when discarding an edit leaves a tombstone, a backup carries it, an import applies it, nothing in the UI shows it, and a test reads it with 1.0's reader.

### Phase 2: The server

4. **The script,** in `web/sync/` with a tsconfig of its own, as the service worker has, and its tests. Find out whether the runtime's own serve function makes the SDK unnecessary. If not, bundle the SDK at deploy.

   Done when its tests pass in `npm run verify`.

5. **Deploying and configuring it.**
   - `pg sync-deploy` uploads the code, sets the storage password as a secret and the rest as variables, and publishes.
   - `pg cdn-config` also manages the sync pull zone, with settings of its own: European edges only, logs without the IP address's last part, the monthly bandwidth limit, the per-IP request limit, no caching, and the hostname with its certificate and HTTPS. The site's 100 GB limit, set today only in the dashboard, moves there too.
   - A CI job deploys the script when `web/sync/` changes on `main`.

   Done when `pg sync-deploy` and `pg cdn-config --apply` put the script live, and `pg cdn-config` then finds nothing to change.

6. **Find out what Bunny's docs don't say,** while nobody else uses sync:
   - Whether the script runs only at European edges. A manual workflow requests the sync host from GitHub's runners in the US, and reads which edge answered from the `Server` header, such as `BunnyCDN-FI1-1208` for Helsinki. If scripts run elsewhere, the script refuses requests at edges outside Europe, by `request.bunny.pop`.
   - Whether the monthly bandwidth limit also stops the script. A pull zone made for the test, in front of the same script, or of a throwaway one if a script can't have two, gets a limit of 1 GB. Download a 1 MiB copy through it until it stops, check that the script's request count stops too, then delete what the test made, so that the real zone's limit isn't used up.
   - Whether requests that the guard's edge rule blocks stay away from the script and out of its request count.
   - Whether a body over 1 MiB is refused before it is read, and whether response headers count as bandwidth.
   - How soon `MonthlyCost` and `MonthlyRequestCount` follow requests.

   Done when each is answered here. Where Bunny falls short, this plan changes before step 7.

### Phase 3: The app

7. **The code, the keys and the copy,** in `web/src/store/`: making and reading codes, deriving the token and the key, and writing and reading a copy.

   Done when the test vectors pass.

8. **The sync itself:** when it syncs, the merge, the conditions and retries, the lock, the 30-day rewrite, the `sync` setting, and a status for the UI to show.

   Done when the Vitest cases under "Tests" pass.

9. **The UI on Omat tiedot,** with the QR code of open decision 3.
   - While off: what sync does and where the data goes, "Turn on sync" and "Join with a code".
   - While on: when it last synced, or why it couldn't. Adding a browser: the QR code, "Copy link" and the code. "Stop syncing in this browser" and "Delete synced data".
   - Joining by link and by code, with its dialog. Poista tiedot's dialog, the backup reminder (open decision 6) and the install hint.
   - Icons from `web/src/icons.ts`, and states that differ by shape or text, not by colour alone (AGENTS.md).

   Done when the Playwright cases pass and, on staging, two browsers on each kind of device sync both ways.

10. **The privacy notice and the CSP.** The notice gets a section on sync, with where the copies are, what the server sees, how long the copies stay and the legal basis, and a new date. The CSP's `connect-src` in `tools/src/pgtools/cdn.py` names `https://sync.leikkipuistokartta.fi`, for both sites.

    Done when staging serves the new notice and CSP, and the browser's console reports nothing that the CSP refused.

### Phase 4: Limits

11. **`pg sync-guard`,** with `--resume` and an hourly workflow.

    Done when, before the merge, a limit of $0.01 blocks sync within the hour and opens an issue, and `--resume` brings sync back.

12. **`pg sync-prune [--dry-run]`,** with a monthly workflow. Step 8 has the browsers' 30-day rewrite.

    Done when a dry run, with the age set low for the test, lists only the copies older than it.

### Phase 5: Go live

13. **Docs:** AGENTS.md's architecture and layout, decisions.md's sync section as decided, data.md (the copy, the API, the `sync` setting and edit tombstones), RUNBOOK (setup, deploys, the guard and pruning), and CHANGELOG.md under Unreleased.

    Done when the pull request's docs describe what it does.

14. **Merge,** once the owner has tried it on staging and agrees. The merge releases a version and goes live. Then try sync on the site with two browsers.

    Done when sync works on https://leikkipuistokartta.fi.

15. **Watch for two weeks:** the guard, the sync zone's statistics, the script's costs and the issues. Fix what breaks, and list the rest in follow-ups.md.

    Done when the two weeks are over and each report is fixed or listed.

## Main risks

- **Bunny's undocumented behaviour:** whether the European edges setting holds for scripts, and whether a disabled or blocked zone stops the script's fees. Step 6 finds out before the app is built on them.
- **One script for every site.** After the merge, a change to the script goes live everywhere at once, without staging first. Its tests and the `/v1/` rule have to carry it.
- **A lost code.** Without the code, the copy can't be read. Each browser still has its data, and the app says to keep the code.
- **Two offline changes to one playground.** The newer record wins whole: if two phones each add a day while offline, only one day stays. Backups merge the same way.
- **A wrong clock.** A browser whose clock runs ahead wins every merge, as with backups.
- **Someone else's link** could make a browser join a stranger's sync. The dialog says what joining does.
- **Stopping sync on purpose.** Anyone can use up the sync zone's bandwidth limit, or trip the guard, and so stop sync until the next month, or until the owner resumes it. The data stays in the browsers, and the map stays up.
- **GitHub's schedule.** Runs can be late, and GitHub turns off a public repository's schedules after 60 days without activity.
- **A new fixed cost:** Edge Scripting's minimum of $0.22 a month.
