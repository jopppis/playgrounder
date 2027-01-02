# Sync plan

Status: proposed 2026-12-19. Step 1, the edit tombstones (step 3), the server's script (step 4), the code, keys and copy (step 7) and the sync itself (step 8) are done, and the billing guard (step 11) is installed but not yet tested on sync. Each step says when it's done, as in the 1.0 plan.

This plan adds sync between browsers: a person's visits, ratings, notes and edits stay the same in every browser they use. It builds option 2 of "Sync between browsers, if it comes" in [decisions.md](decisions.md). Once every step is done, this file is deleted, and decisions.md keeps what was decided.

## Requirements

Set by the owner on 2026-12-18:

1. Optional.
2. Privacy respecting.
3. No one else can read the data, not even the admins.
4. Malicious users can't cause large bills.
5. Easy to use.
6. Nothing goes out of Europe.
7. Every defence possible against unwanted costs, including malicious actors filling storage, and spam requests that run up Edge Scripting and CDN fees.

## How it works

### The sync code

- "Turn on sync" makes a sync code: 128 random bits, shown as 26 characters of Crockford's base32, in groups: `4Z5HG-XG2VY-8PHWH-W0XBS-X95D3C`. The first character is at most 7. Reading a code ignores case, spaces and dashes, and takes I and L as 1 and O as 0.
- The browser derives two values from the code's 16 bytes with HKDF-SHA-256 in WebCrypto, without a salt and with the `info` `playgrounder-sync key` or `playgrounder-sync token`:
  - the key, for AES-256-GCM, which never leaves the browser;
  - the token, 32 bytes, which the browser sends to the server as `Authorization: Bearer`.
- The token's 32 bytes go in base64url without padding, 43 characters. The server names the copy by the SHA-256 of that text, in hex. It never sees the code or the key, and the copy's name can't be used to call the API.
- Whoever has the code can read and change the data. The app says to keep the code, for example in a password manager: it also brings the data back if every browser loses it.

### The synced copy

- One copy per code: the backup file's JSON as `makeBackup` writes it, with the visits, their tombstones and the edits. It is compressed with `CompressionStream('gzip')`, then encrypted.
- Its bytes: a format byte, now 1, the 12-byte IV, then AES-GCM's ciphertext with its tag. Each write has a new random IV.
- `exportedAt` is the time of the write.
- At most 1 MiB. 10,000 visits take about 1.5 MB as JSON (`MAX_BYTES` in `web/src/store/backup.ts`), and gzip makes that several times smaller. The app checks the size before it uploads and says why it can't. It unpacks at most `MAX_BYTES`, so that a small copy from someone else's code can't fill the browser's memory.

### The server

- A standalone Bunny Edge Script, `web/sync/sync.ts`, at `https://sync.leikkipuistokartta.fi`. It keeps no state of its own. The copies are in a private storage zone, `playgrounder-sync`, in Stockholm, Standard tier, with no replication. Only the script and `pg` have its password.
- The same script, pull zone and storage zone serve the site, staging and development (decision 1). The app uses the sync host on those three, and hides sync on any other address, such as a b-cdn.net one.
- Its API. Every request has `Authorization: Bearer <token>`:

  | Request | Answer |
  | --- | --- |
  | `GET /v1/copy`, with `If-None-Match` when the browser has an ETag | 200 with the copy and its `ETag`, 304, or 404 |
  | `PUT /v1/copy`, with `If-Match: <etag>` to replace or `If-None-Match: *` to create | 200 or 201 with the new `ETag`; 412 when the copy changed meanwhile; 413 over 1 MiB; 507 when the store is full |
  | `DELETE /v1/copy` | 204, or 404 |

- It refuses the rest: 400 for an empty body, 401 for a malformed token, 403 for another origin or none, 404 for another path, 405 for another method, and 428 for a PUT without one of the two conditions. All of these, and a body over 1 MiB, are refused before it calls storage. It answers 502 when storage fails.
- The ETag is the SHA-256 of the stored bytes. Bunny's storage API has no conditional writes, and the docs of its S3 API list none for uploads (read 2027-01-02), so for a PUT the script reads the current file, checks the condition, then writes. Two writes within the same few tens of milliseconds can still lose one. The browser that lost still has its data, and writes it again at its next sync.
- A copy's file is its name's first two hex digits as a folder, then the whole name: 256 folders. Creating a copy is refused when its folder holds 200, which caps the store at 51,200 copies, about 50 GB.
- CORS allows only the site's, staging's and development's origins (`http://localhost:5173`), and `Access-Control-Max-Age: 7200` spares most preflights. Every answer has `Cache-Control: no-store`.
- The script loads no code from other hosts when it runs. It doesn't need the Bunny SDK, whose `serve` only calls the runtime's `Bunny.v1.serve`.

### Staging

- Staging's app uses the same sync host. A code opens the same copy on the site, staging and development (decision 10). A fault in a pull request can then damage real synced data, and sync spreads it to the other browsers. Try risky changes, such as to the merge or the copy's format, with a code made for the test, and export a backup before using your own code there.
- After the merge, a change to the script goes live for every site at once, from `main`, without a try on staging first. Its tests have to carry it, and it keeps `/v1/` working for every app version still in use. A change that would break that adds `/v2/` beside it.

### Merging

- A sync reads the copy, merges it into the browser record by record, and writes the merged copy back if the browser has anything newer than the copy or missing from it. The read sends the last ETag, so it is usually a 304 with no body.
- The browser remembers the last copy it matched: its ETag, its `exportedAt`, a hash of the browser's visits and edits then, and how many visits there were. When the hash has changed, the browser writes first, with the ETag in `If-Match`, and reads only if that gets a 412. So a change usually takes one request, which can still go out as the page closes.
- What it writes comes from one database transaction, which also merges what was read and checks that sync is still on with the same code. Deleting this browser's data during a sync then neither brings the data back nor empties the copy.
- Visits never go from the browser, as a removed one leaves a tombstone. If there are fewer than at the last sync, the browser reads the whole copy again before it may write.
- The merge is the backup import's: for each playground the record with the newer `updatedAt` stays, and tombstones keep removed things removed. Only records that change are written, and the other tabs get them.
- Edits that the published playgrounds have caught up with are dropped from an incoming copy, as an import drops them.
- A copy from a newer app version, with a higher `version`, stops sync in this browser until the page is reloaded. The browser never writes such a copy back, so an older app can't drop fields it doesn't know. A copy that doesn't decrypt stops sync with an error, and is never overwritten.
- An answer that isn't the script's, such as an edge rule's block, a 429 from the request limit or a zone stopped at its bandwidth limit, is a failed attempt, never a copy. Only a 200 with the copy's content type and format byte is read as one. Only a 404 with the script's own text, `No copy`, means that the copy is gone, and only an ETag that is the hash of the bytes sent means that a write worked.
- A 412 means another browser wrote meanwhile: read, merge and write again, up to four rounds. After that, the next sync tries again.
- One tab at a time syncs, under a Web Lock. The code, the last copy matched and the time of the last sync are in a new setting, `sync`, which every tab sees. It is `{ gone: true }` once the copy was found gone, so that the app can say so.

### When it syncs

- After the app loads the browser's data and the playgrounds, when the page becomes visible again, when the browser comes back online, 2 seconds after the last change, and at once when the page is hidden with a change still waiting.
- Not on a timer. A browser left open on another screen catches up when it is next looked at.
- When the copy's `exportedAt` is more than 30 days old, the browser writes it again, so that a copy in use never expires.

### Adding a browser

- The sync section shows the code, with a button to copy it. Another browser joins by pasting or typing it into "Join with a code" on Omat tiedot. There is no link or QR code (decision 2).
- Before anything is merged, the browser reads and decrypts the copy and shows what it holds beside what this browser has, such as "The synced data has 37 visits, last changed on 14 December. This browser has 12 visits." A code from someone else then shows data that isn't the user's own. A code with no copy behind it, such as one with a typo, is refused.
- The dialog says that this browser's data will be combined with the synced data, and that whoever has the code can read it, so join only with a code from one of your own browsers. Cancel is the default.
- On iOS, a Home Screen app doesn't share Safari's data. The code is pasted in the app as in any other browser. The install hint says so, beside the backup.

### Turning it off

- "Stop syncing in this browser" forgets the code. The data stays in the browser, and the copy stays for the other browsers.
- "Delete synced data" deletes the copy, then stops syncing in this browser. The other browsers find the copy gone at their next sync.
- A 404 after a sync that worked means that the copy was deleted in another browser, or expired. The browser stops syncing and says so. Its data stays, and turning sync on again makes a new code.
- Poista tiedot on Omat tiedot also stops syncing in that browser, or the next sync would bring everything back. While sync is on, its dialog says so, and that the synced data stays on the server. A checkbox, "Delete the synced data too", deletes that as well. It starts unticked, because other browsers may still use the copy. Ticked, the copy goes first: if that fails, nothing is deleted and the dialog says why, as the browser would otherwise forget the code that deleting the copy needs.
- Without the code, nobody can tell which copy is whose, so a copy whose code is lost can't be deleted on request. It goes once it expires.
- `pg sync-prune`, run monthly by a workflow, deletes copies not written for 12 months.

### Edits get tombstones

- Discarding an edit used to delete it, so a sync would have brought it back from another browser. It now leaves a tombstone, in the `edits` store and in backups: `{ playgroundId, op: 'update', baseRev, patch: {}, updatedAt, deleted: true }`, with the published playground's rev as `baseRev`, or 0 for an added one.
- 1.0 reads that as an update that changes nothing, and skips it, so backups stay at `version` 1.
- A tombstone stays for good, as a visit's does. Edits that the published playgrounds have caught up with are still deleted: every browser settles them the same way.
- Whatever reads the edits skips tombstones: the map, the list of changes, the changes file and the backup reminder's count. The import summary counts one only when it discards an edit this browser has.

### Where it runs, and what the server sees

| Part | Where |
| --- | --- |
| Encrypting and decrypting, the code and the key | The user's browsers |
| The sync pull zone | Bunny's European edges only, as the site's |
| The script | The edge that takes the request |
| The copies | The storage zone in Stockholm, with no replicas |

The server sees the token, the copy's size, when it is read and written, and IP addresses. The logs keep those for 3 days without the IP address's last part, as the site's do.

## Against the requirements

| Requirement | How |
| --- | --- |
| Optional | Off by default. While it's off, nothing is sent. |
| Privacy | No account or email. The server sees only what the table above lists. A copy goes when the user deletes it, or after 12 months without use. |
| No one else can read it | The key is only in the user's browsers. Bunny, or the owner as admin, can't read a copy or forge one. They can delete it or put back an older one, and the merge makes an older one harmless. The limit, as for any web app: a malicious app update could take the code. |
| No large bills, and every defence against unwanted costs | See "Costs and limits". |
| Easy to use | One button. Another browser joins with the code, pasted, typed or filled in by a password manager. No account. After that it syncs by itself. |
| Europe | See "Where it runs". No third parties. |

## Costs and limits

What bunny.net offers, from its docs and pages as read on 2026-12-18 to 2026-12-20:

- No spending limit, budget or cost cap, on the account or on any product. The only billing alerts are emails when the balance runs low.
- The prepaid balance doesn't stop usage. At zero, usage goes on and the balance goes negative. The account is disabled after 4 days, or once the debt is larger than the largest single top-up, and that takes the whole site offline. Auto-recharge charges up to every six hours, and the docs mention no total limit.
- A pull zone's monthly bandwidth limit disables the zone until the next billing cycle. The docs don't say how quickly, and it counts bandwidth only. Bunny support, asked on 2026-12-20 about the most an attack could cost, pointed to this limit as what "would prevent any other traffic related bills", and said there are safeguards when the balance is negative, so a massive bill from an attack is "very unlikely". They didn't say how fast the limit acts or what the safeguards are.
- A pull zone's per-IP request limit holds back an IP address's requests beyond it, up to its burst size, and answers the rest with 429 Too Many Requests.
- Edge rules run first, at the cache layer, before the cache and before the origin, which for a standalone script is the script. They can block a request by its path, method, headers, country or IP address. A pull zone can have 50, each with up to 5 triggers of up to 5 values. No price is listed for them.
- Bunny Shield bills each request it lets through beyond 25 million a month, at $0.70 per million, with no cap. Once on, it can't be turned off for a pull zone, by the API or in the dashboard. On 2026-12-20 the site moved to a new pull zone to be rid of it.
- A new pull zone starts with WebSockets on and every region open. `pg cdn-config` sets what `cdn.py` says, and reports a zone that has Shield.
- On the site's pull zone, checked on 2026-12-20, a per-IP request limit of 5 a second with no burst refused 2 to 7 of the roughly 120 requests of a map session. It is now 100 with a burst of 100, in `cdn.py`.
- Edge Scripting costs $0.20 per million requests and $0.02 per 1,000 s of CPU time, and at least $0.22 a month. The docs give no way to cap it.
- Storage costs $0.01 per GB a month in one region, with no request fees, and traffic from storage to the CDN is free.

The defences, in the order a request meets them (requirement 7):

1. **Edge rules on the sync pull zone.** They block every request from outside Finland (decision 11), any path but `/v1/copy`, any method but GET, PUT, DELETE and OPTIONS, and any request without `Authorization: Bearer` other than a CORS preflight. A blocked request never reaches the script.
2. **The pull zone's settings.** European edges only, at most 5 requests a second per IP address with a burst of 10, and 10 GB a month, which costs $0.10. Once the 10 GB are used, the zone stops until the next month. No Shield: it would add a per-request fee with no cap, higher than the script's own.
3. **The script.** It refuses a token that isn't 43 base64url characters, and a body whose `Content-Length` is over 1 MiB, before it calls storage. It caps storage at 1 MiB per copy and 51,200 copies: about 50 GB, $0.50 a month. This is the one limit that holds whatever Bunny does.
4. **The billing guard, every 15 minutes,** `tools/bunny-guard/`: a script that stands alone and runs from a systemd timer on the owner's own server (decision 3). It reads the month's charges from Bunny's billing API. Edge Scripting over $0.50, before tax, closes the pull zones that run a script, which is sync's. The whole bill over $1.50, with tax, closes every pull zone, so the site and staging go offline too. An edge rule that blocks every request does the closing, and the owner lifts it with `resume` (RUNBOOK, "Billing guard"). It lets through what the traffic costs between two runs, plus any delay in Bunny's figures, and it relies on that server being up. Its failed systemd unit is the only alert so far.
5. **The account.** With auto-recharge off, Bunny can't charge more than the balance and the largest single top-up, but if the balance runs out, the whole site goes offline (decision 12).

What it adds up to: storage costs at most $0.50 a month, by the script's limits. Requests have no ceiling that Bunny guarantees. Spam that gets past the edge rules, from many addresses each under the request limit, costs $0.20 per million at the script until the guard blocks it or the bandwidth limit stops the zone. A small answer is a few hundred bytes, so 10 GB is roughly 30 million requests, about $6, if the limit acts at once. Step 6 measures how late it acts, and whether each of these blocks also stops the script's fees. If the overshoot is large, the zone's limit goes down.

In normal use, a few hundred people syncing a few times a day make well under a million requests a month. The script then costs its $0.22 minimum, and storage less than a cent.

## Not chosen

- **Bunny Database:** in preview, and its docs don't say it can be kept in Europe.
- **A transfer link** (option 1 in decisions.md): it moves data one way, once.
- **A link or QR code to add a browser:** anyone could send one, or put one on a poster at a playground, and a tap would start joining a stranger's sync, whose owner could then read the browser's visits and notes. Pasting the code is a step that a message or a poster is much less likely to get someone to take.
- **Google Drive, iCloud and the like:** they take the data out of Europe. remoteStorage, WebDAV and WebRTC stay out for the reasons decisions.md gives.
- **Bunny Shield**, on any plan: it bills the requests it lets through, with no cap, and can't be removed from a pull zone. The pull zone's own request and bandwidth limits and edge rules are free.
- **A captcha or proof of work before creating a copy:** storage is capped already, and either would only slow down someone filling it.

## Decisions

Decided by the owner:

1. **One sync for both sites** (2026-12-19). One script, one pull zone, one storage zone and one hostname, `sync.leikkipuistokartta.fi`, serve the site, staging and development, rather than a second set for staging.
2. **No link or QR code to add a browser** (2026-12-20). A browser joins with the code, pasted or typed, as "Adding a browser" describes. "Not chosen" says why.
3. **The guard runs on the owner's own server** (2026-12-21), as a standalone script under systemd, apart from `pg` and GitHub. Besides the script's costs it watches the whole bill, and over $1.50 it closes the whole CDN. No GitHub workflow for now.
4. **A server part** (2027-01-01). The script is the first code of the app that runs on a server. AGENTS.md's "No backend" becomes "No backend, except an Edge Script that stores encrypted sync copies".
5. **Bunny setup** (2027-01-01). The API key got 403 on Edge Scripting and DNS on 2026-12-18. A new key adds Edge Scripting to its scope, which `pg sync-deploy` needs, as a key's scope can't be changed. CI gets a key of its own that can only change this script. The owner creates the storage zone, the script, the pull zone and the DNS record once in the dashboard, following RUNBOOK steps, as the key can't create pull zones. The guard has a key of its own, with only Billing.Read and PullZone.Update.
6. **The guard's limit for the script** (2027-01-01). $0.50 a month, the guard's default. Normal use costs the $0.22 minimum.
7. **Expiry** (2027-01-01). 12 months without a write. A copy in use is rewritten at least every 30 days.
8. **The backup reminder** (2027-01-01). Hidden while sync is on and its last attempt worked, since the data is then in the copy and the other browsers.
9. **The legal basis** (2027-01-01). The privacy notice names the service the user asks for (GDPR Article 6(1)(b)) for the synced copies. The request logs stay under legitimate interest (6(1)(f)).
10. **Staging's copies** (2027-01-01). The same as the site's, so that one code works on the site, staging and development. "Staging" under "How it works" has the risk and how to test.
11. **Requests from outside Finland** (2027-01-01). Blocked by an edge rule on the sync pull zone, kept in `cdn.py`. It is there against costs: the map works everywhere, and the copies stay in Stockholm. Someone abroad, or on a VPN through another country, can't sync until they are back, and their data waits in the browser. A block has no CORS headers, so the app can't tell it from a failed connection: its message for both says that sync works only in Finland and that the data is safe in the browser.
12. **Auto-recharge** (2027-01-01). Off. The balance is then the only ceiling that Bunny enforces, but if it runs out the whole site goes offline. Keep it above the guard's $1.50, or it can run out before the guard closes the CDN. Bunny support says negative-balance safeguards make a massive bill from an attack "very unlikely", without saying what they are.

## How it ships

- The plan is built on the branch `sync`, with a draft pull request to `main` from step 1. Its `staging` label puts the app on staging (AGENTS.md, "Staging").
- The sync server is set up in step 2 and goes live in step 5, long before the merge. Until the merge only staging uses it, so `pg sync-deploy` puts the branch's script on it by hand, and the tests in steps 6 and 11 can stop it for a while.
- Each step is tried on staging, with two browsers syncing, on an iPhone (Safari and a Home Screen app), an Android phone and a desktop browser.
- After the merge, the script is deployed only from `main`: CI deploys it whenever `web/sync/` changes, as it deploys the app.
- The strings are in `web/src/i18n.ts` in Finnish and English. The lines in CHANGELOG.md come with the merge.

## Tests

- **Vitest, app:** the code's characters, the derived token and the key, and the copy's bytes, against test vectors in `fixtures/sync.json`. The sync, in `web/sync/app.test.ts`, against the real script on a fake storage zone: 304, 404, 412, a newer version, a copy that doesn't decrypt, and an answer that isn't the script's, such as an HTML page. Edit tombstones in backups, including that 1.0's reader skips them.
- **Vitest, script:** against a fake storage API: the token, the conditions, the size and count limits, CORS, and unknown paths and methods.
- **Playwright:** a fake sync server with `page.route`, and two browser contexts. Turning sync on, joining by code with its preview, refusing a code with no copy, a change in one browser showing in the other once it is visible again, deleting the synced data stopping the other, and Poista tiedot with its checkbox ticked, unticked, and ticked while the server can't be reached.
- **pytest:** which copies `pg sync-prune` deletes, when the billing guard closes and opens pull zones, and the sync zones in `pg cdn-config`.

## Steps

### Phase 0: Prepare

1. **Settle the open decisions** (done 2027-01-01), then commit this plan to the branch `sync`, with a line about it in AGENTS.md, and open the draft pull request.

   Done when every open decision is settled and the draft pull request is open.

2. **Bunny:**
   - the storage zone `playgrounder-sync`, in Stockholm, Standard tier, with no replication;
   - the standalone script `playgrounder-sync`, with a pull zone of its own;
   - the DNS record for `sync.leikkipuistokartta.fi`;
   - the API keys' scopes (decision 5).

   RUNBOOK, "Setting the sync server up", has the steps.

   The IDs go in `tools/src/pgtools/bunny.py`. The storage password goes in `.env` as `BUNNY_SYNC_STORAGE_PASSWORD`, and in the production environment's secrets, for the workflow that deploys the script.

   Done when `uv run pg sync-deploy --dry-run` finds the script, and `uv run pg cdn-config` shows what it would change on its pull zone. The hostname answers once step 5 adds it.

### Phase 1: Data

3. **Edit tombstones** (done 2027-01-02, pull request #167), as "Edits get tombstones" describes.

   Done when discarding an edit leaves a tombstone, a backup carries it, an import applies it, nothing in the UI shows it, and a test reads it with 1.0's reader.

### Phase 2: The server

4. **The script** (done 2027-01-02), in `web/sync/` with a tsconfig of its own, as the service worker has, and its tests. The runtime's own serve function makes the SDK unnecessary, so the script is one file without dependencies or a build.

   Done when its tests pass in `npm run verify`.

5. **Deploying and configuring it** (written 2027-01-02, not yet run on Bunny, which needs step 2).
   - `pg sync-deploy` uploads `web/sync/sync.ts`, sets the secret `STORAGE_PASSWORD` and the variable `STORAGE_URL` (`https://se.storage.bunnycdn.com/playgrounder-sync`), and publishes. Bunny's docs show TypeScript scripts: check that one uploaded through the API runs as it is. If not, strip its types at deploy.
   - `pg cdn-config` also manages the sync pull zone: its settings (European edges only, logs without the IP address's last part, the monthly bandwidth limit, the per-IP request limit, no caching, and the hostname with its certificate and HTTPS), and its edge rules, with the zone's own values in `settings()`, as staging's lower bandwidth limit is. The site's limits are there already (pull request #159).
   - A CI job deploys the script when `web/sync/` changes on `main`.

   Done when `pg sync-deploy` and `pg cdn-config --apply` put the script live, and `pg cdn-config` then finds nothing to change.

6. **Find out what Bunny's docs don't say,** while nobody else uses sync:
   - Whether the script runs only at European edges. A manual workflow requests the sync host from GitHub's runners in the US, and reads which edge answered from the `Server` header, such as `BunnyCDN-FI1-1208` for Helsinki. The rule that blocks other countries is off for this check, or it would stop the runners' requests, and goes on right after it. If scripts run elsewhere, the script refuses requests at edges outside Europe, by `request.bunny.pop`.
   - How fast the monthly bandwidth limit stops a zone, and how far past it traffic gets. Staging's zone gets a limit just above its use that month, is downloaded from as fast as possible until it stops, and gets its 10 GB back.
   - Whether the monthly bandwidth limit also stops the script. A pull zone made for the test, in front of the same script, or of a throwaway one if a script can't have two, gets a limit of 1 GB. Download a 1 MiB copy through it until it stops, check that the script's request count stops too, then delete what the test made, so that the real zone's limit isn't used up.
   - Whether requests that edge rules block, such as the guard's and those from outside Finland, stay away from the script and out of its request count.
   - Whether an edge rule can match a missing `Authorization` header, as `pg: block requests without a token` tries to. If not, the script refuses such a request first.
   - Whether the storage API still refuses some requests with 401 although the password is right, as it did on 2026-12-08 (`bunny.py`). The script doesn't try again, so the app would see a failed sync. If it does, the script tries again too.
   - Whether a body over 1 MiB is refused before it is read, and whether response headers count as bandwidth.
   - How soon the billing API's `MonthlyChargesScripting` and `ThisMonthCharges` follow requests.
   - Whether every pull zone in front of the script has the script's ID in `EdgeScriptId`, which is how the billing guard finds it. That includes the one Bunny makes by itself for the script's `bunny.run` address.
   - Whether the guard closes every address of the script. With sync closed by the guard, requests to `sync.leikkipuistokartta.fi`, the pull zone's `b-cdn.net` name and the script's `bunny.run` address are all blocked, and the script's request count doesn't rise.

   Done when each is answered here. Where Bunny falls short, this plan changes before step 7.

### Phase 3: The app

7. **The code, the keys and the copy** (done 2027-01-02), in `web/src/store/sync-code.ts` and `sync-copy.ts`: making and reading codes, deriving the token and the key, and writing and reading a copy.

   Done when the test vectors pass. They were made with Python's `cryptography`, apart from the app's code.

8. **The sync itself** (done 2027-01-02), in `web/src/store/sync.ts` and `sync-server.ts`: when it syncs, the merge, the conditions and retries, the lock, the 30-day rewrite, the `sync` setting, and a status for the UI to show.

   Done when the Vitest cases under "Tests" pass.

9. **The UI on Omat tiedot.**
   - While off: what sync does and where the data goes, "Turn on sync" and "Join with a code".
   - While on: when it last synced, or why it couldn't. Adding a browser: the code, with "Copy code". "Stop syncing in this browser" and "Delete synced data".
   - Joining by code, with its preview and dialog. Poista tiedot's dialog with its checkbox, the backup reminder (decision 8) and the install hint.
   - Icons from `web/src/icons.ts`, and states that differ by shape or text, not by colour alone (AGENTS.md).

   Done when the Playwright cases pass and, on staging, two browsers on each kind of device sync both ways.

10. **The privacy notice and the CSP.** The notice gets a section on sync, with where the copies are, what the server sees, how long the copies stay, how to delete one, that one whose code is lost can't be deleted on request but expires 12 months after its last write, the legal basis, and a new date. The CSP's `connect-src` in `tools/src/pgtools/cdn.py` names `https://sync.leikkipuistokartta.fi`, for both sites.

    Done when staging serves the new notice and CSP, and the browser's console reports nothing that the CSP refused.

### Phase 4: Limits

11. **The billing guard,** installed on the owner's server as RUNBOOK's "Billing guard" describes. It doesn't wait for the other steps: the whole bill's limit protects the site already, and it should run before the sync server goes live in step 5.

    Done when, before the merge, `SCRIPT_LIMIT_USD=0.01` closes sync, and only sync, within half an hour, the unit shows as failed, and `resume` brings sync back once the limit is raised.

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
- **Someone else's code.** Someone could talk a person into joining their sync, and then read that browser's data. There is no link or QR code to tap, and before joining, the app shows what the synced data holds and warns that whoever has the code can read it.
- **A slow bandwidth limit.** If Bunny takes hours to stop a zone, a flood costs script fees and bandwidth for those hours. Step 6 measures it, and the guard and the account balance are the backstops.
- **Stopping sync on purpose.** Anyone can use up the sync zone's bandwidth limit or trip the guard, which stops sync until the next month or until the owner resumes it. Or they can fill the store, which stops new copies until pruning or a higher cap. The data stays in the browsers, and the map stays up unless the whole bill passes the guard's $1.50 (below).
- **The guard's server.** If it is down, or its API key stops working, nothing watches the costs, and only that server's own monitoring can tell.
- **The guard closes the whole site.** Over $1.50, the map goes offline until the owner resumes it, so someone who can run up the bill can take the site down.
- **GitHub's schedule,** for `pg sync-prune`. Runs can be late, and GitHub turns off a public repository's schedules after 60 days without activity.
- **A new fixed cost:** Edge Scripting's minimum of $0.22 a month.
