# Runbook

How to operate Playgrounder 1.0.

## Deploys

Four things are deployed, each on its own, with its own workflow and `pg` command:

| What | Goes live | Workflow | By hand |
| --- | --- | --- | --- |
| [The app](#deploy-the-app), from `web/` | On each push to `main` that changes `web/` or makes a release, once the checks pass and the release is made | Deploy app | `uv run pg deploy-app` |
| [The playgrounds](#deploy-the-playgrounds), from `data/` | On each push to `main` that changes `data/` or the code that builds it | Deploy playgrounds | `uv run pg deploy-playgrounds` |
| [The base map](#deploy-the-base-map), from Protomaps | On the 2nd of January, April, July and October | Deploy base map | `uv run pg deploy-basemap` |
| [The sync server](#sync-server), from `web/sync/sync.ts` | On each push to `main` that changes it, once the web checks pass | Deploy sync server | `uv run pg sync-deploy` |

The sync server is one for production and staging alike. Each of the other commands deploys to production, or with `--staging` to [staging](#staging), and `--dry-run` shows what it would change. Run by hand from Actions → Run workflow, each workflow takes the same choice, with `staging` as the default, and takes production from `main` only.

## Deploy the app

CI deploys the app on each push to `main` that changes `web/` or makes a [release](#releases), once the web checks pass and its `release` job is done: its `deploy-app` job runs `.github/workflows/deploy-app.yml` with the version the release gives back. To try a branch first, deploy it to [staging](#staging). The workflow builds the app in a job without secrets, then a second job, in the target's environment (`production` or `staging`), uploads the build with `pg deploy-app --no-build`. That job never runs npm, so the packages' code never runs where the storage password is. `web/.npmrc` also turns off the packages' install scripts, locally too. To deploy without a push, open Actions → Deploy app → Run workflow, choose `main` and `production`. The workflow refuses production from any other branch. Each push to `main` that passes CI goes live.

The about page shows the version and the short hash of the commit the build was made from, linked to the release notes and to the commit on GitHub. The build writes them into `index.html` (`web/vite.config.ts`). On `main`, CI releases before it deploys, and passes the version of the release it made to the build (`BUILD_VERSION`). Otherwise the build takes the newest version in the commit's `CHANGELOG.md`, or "Unreleased version" when Unreleased lists changes, as in local builds and on staging. The commit is the push's, which the release's commit adds only the changelog to. A push whose `CHANGELOG.md` lists changes under Unreleased runs the web checks and deploys the app even if it changes nothing in `web/`, so that the about page shows the release. A build with uncommitted changes shows the commit they were made on.

By hand:

```sh
uv run pg deploy-app --dry-run
uv run pg deploy-app
```

`pg deploy-app` builds the app with `npm run build` in `web/`, so it deploys the repo as it is now, uncommitted changes too. `--no-build` uploads `web/dist/` as it is. Then it uploads the new hashed files in `web/dist/assets/`, then the other files, with `index.html` last. Visitors get the new app on their next page load. The edge never caches `index.html`, so nothing needs purging. Old assets are deleted 7 days after they leave the build. It never touches `/data/`, `/tiles/` or `/basemap/`.

The app has a service worker, `/sw.js` (`web/sw/sw.ts`). It takes the page from the network whenever it can, so visitors still get the new app on their next page load, and offline they get the version they last loaded. Browsers look for a new `/sw.js` on every page load. Never delete it from storage: browsers keep running the one they have. To take it out of use, deploy a `sw.js` that calls `self.registration.unregister()`.

To go back to an older version, read [Restore](#restore) first.

## Deploy the playgrounds

`.github/workflows/deploy-playgrounds.yml` does this when a push to `main` changes `data/` or the code in `tools/`, such as a merged PR. To try a branch first, deploy it to [staging](#staging). To deploy without a push, open Actions → Deploy playgrounds → Run workflow, choose `main` and `production`. By hand:

```sh
uv run pg deploy-playgrounds --dry-run   # builds into build/data/, then shows what would change
uv run pg deploy-playgrounds
```

`pg deploy-playgrounds` first runs `pg build`, which validates `data/` and writes the playground file and its manifest entry to `build/data/`. `--no-build` uploads `build/data/` as it is. Then it uploads the playground file and points `/data/manifest.json` at it. Visitors get the new playgrounds on their next page load, with no purge. Running it again changes nothing. Old playground files are deleted 30 days after they stop being current.

## Deploy the base map

The **Deploy base map** workflow (`.github/workflows/deploy-basemap.yml`) runs this for production on the 2nd of January, April, July and October. To run it now, open Actions → Deploy base map → Run workflow, and choose `main` and `production`, or any branch and [staging](#staging). It takes an optional build date and a dry-run switch. A push to `main` that changes the workflow or `pg deploy-basemap` runs a dry run.

By hand, with [pmtiles](https://github.com/protomaps/go-pmtiles/releases) and rclone installed and about 3 GB of free disk:

```sh
uv run pg deploy-basemap --dry-run   # the newest build, the sizes and what would change
uv run pg deploy-basemap
```

It takes about 10 minutes, most of it downloading from Protomaps and uploading to Bunny. It extracts into `build/tiles/` first, and skips an archive already extracted there or already stored. `--build YYYYMMDD` picks an older build while Protomaps still lists it.

- It uploads under new dated names and then switches `/data/manifest.json`, so visitors get the new base map on their next page load, with no purge. Archives stay stored for 30 days after the manifest stops naming them.
- If it says the tile schema has a new major version, the style must change first: update `@protomaps/basemaps` in `web/`, then `TILE_SCHEMA_MAJOR` in `tools/src/pgtools/deploy_basemap.py`, in one PR.
- To update the fonts and sprites, change `ASSETS_COMMIT` in the same file. They go to a new folder under `/basemap/`.
- Bunny's storage API sometimes refuses a correct password with 401 (about one request in four on 2026-12-08). `pg` tries each storage call up to 9 times, so this only shows if it gets worse.

## Staging

`https://next.leikkipuistokartta.fi/` is a second, separate site, so a change can be tried before it goes live. It runs whatever app, playgrounds and base map were last deployed to it.

To put a pull request on staging, tick "Deploy to staging" at the end of its description, or add the label `staging` to it. The Staging workflow (`.github/workflows/staging.yml`) adds the box to each new pull request. It deploys the app and playgrounds of the pull request merged with `main`, which is what would go live, then clears the box or takes the label off, so either works again. A pull request opened before the workflow existed has no box: add the line `- [ ] Deploy to staging` to its description, or use the label. The about page on staging shows that merge commit, not the branch's last commit. Each deploy comments on the pull request what went to staging, or that it failed, with a link to the run. The base map stays as it is. GitHub runs no pull request workflows while a pull request has conflicts, so resolve them first, or use Run workflow on its branch. A pull request from a fork can't deploy, because GitHub gives its runs no secrets.

To deploy something else to staging, or a branch without a pull request:

| To staging | Actions → Run workflow | By hand |
| --- | --- | --- |
| The app | Deploy app, the branch and `staging` | `uv run pg deploy-app --staging`, the working tree as it is |
| The playgrounds | Deploy playgrounds, the branch and `staging` | `uv run pg deploy-playgrounds --staging`, the working tree as it is |
| The base map | Deploy base map, the branch and `staging` | `uv run pg deploy-basemap --staging` |

Pushes to `main` and the scheduled base map deploy go to production only, so staging's playgrounds and base map stay as they were last deployed there. Deploy `main`'s to staging when a test needs the current ones. Staging shows whatever was deployed there last. A deploy from the box or the label comments on its pull request. After a deploy by hand, say in the PR which branch is on staging.

How it works:

- Staging has its own pull zone, `playgrounder-staging`, and storage zone, `playgrounder-staging`, with its own `/data/manifest.json`. `bunny.STAGING` in `tools/src/pgtools/bunny.py` describes them. Nothing deployed to staging touches production.
- Staging has no S3 secret, so `pg` uploads its base map archives through the HTTP API, the 2 GB one as a single upload. Deploying a whole base map to staging with the workflow took 25 minutes on 2026-12-13. Only staging's base map is slower for it. To use S3 there too, copy the S3 secret from Storage → `playgrounder-staging` → S3 into `.env` and the `staging` environment as `BUNNY_STAGING_S3_SECRET`, set `s3_secret="BUNNY_STAGING_S3_SECRET"` in `bunny.STAGING`, and pass the secret to `pg deploy-basemap` in `.github/workflows/deploy-basemap.yml`.
- Staging is another origin, so its IndexedDB, service worker and backups are its own. Testing there never changes anyone's visits on the site. A backup file from the site can be imported there to test with real visits.
- Staging sends `X-Robots-Tag: noindex`, and otherwise the same headers as the site.
- Staging serves only the IP addresses listed in `STAGING_ALLOWED_IPS` in `.env`, separated by commas. Others get 403. When your address changes, update `.env` and run `uv run pg cdn-config --apply`. `pg cdn-config` stops if the variable is missing, rather than opening staging to everyone. Deploys are unaffected: they go to storage, not through the pull zone.
- Adding a label takes triage or write access to the repository, and ticking the box takes the right to edit the description, which its author and those with write access have. The `staging` environment accepts any branch, so anyone who can push a branch to the repository can deploy to staging. Nobody else can.

### Setting staging up

Done once, in this order:

1. In the Bunny dashboard, add a storage zone `playgrounder-staging` in the same region as `playgrounder-web` (Stockholm, `se.storage.bunnycdn.com`), and a pull zone `playgrounder-staging` whose origin is that storage zone.
2. Put the pull zone's ID in `bunny.STAGING.pull_zone_id`, and check that `cdn_hostname` matches its `b-cdn.net` name. Merge that.
3. Let the scoped API key (`BUNNY_API_KEY`) manage the new pull zone too, if it is limited to certain zones.
4. In DNS, point `next` at `playgrounder-staging.b-cdn.net` (see [DNS](#dns)).
5. Put the IP addresses allowed to use staging in `.env` as `STAGING_ALLOWED_IPS`. In GitHub, add an environment `staging` (Settings → Environments) with the secret `BUNNY_STAGING_STORAGE_PASSWORD`, the new storage zone's password. Leave it open to all branches. Put the same in `.env` to deploy by hand.
6. Run `uv run pg cdn-config`, then `uv run pg cdn-config --apply`. It removes `next.leikkipuistokartta.fi` from production's pull zone, which no longer redirects it, and adds it to staging's with a certificate.
7. Deploy `main`'s app, playgrounds and base map to staging, as above, and open `https://next.leikkipuistokartta.fi/`: the map, playgrounds and base map should show with no console errors.

## Releases

[CHANGELOG.md](CHANGELOG.md) lists the changes in each release, in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format. Each merge to `main` that adds to it is a release. A release names that state of `main`, and its notes say what changed. CI makes it before it deploys the app, and builds the app with its version.

- **Changes:** a pull request with a change that people using the site or working on the repo would notice adds a line under `## [Unreleased]`, in the subsection that fits: Added, Changed, Deprecated, Removed, Fixed or Security. A dependency update gets a line only if it changes something people see.
- **Versions** are named after the day of the release in Helsinki, as `YYYY.MM.DD`: 2026.12.20, then 2026.12.20.2 for the day's second release. The tags are `v2026.12.20` and so on. 1.0.0 was the last version with a semantic version number.
- **Workflow:** on each push to `main`, once the checks pass, CI's `release` job runs the Release workflow (`.github/workflows/release.yml`), which runs `pg release` on the push's commit. If Unreleased lists changes, it turns them into a version, commits `CHANGELOG.md` to `main` as `github-actions[bot]`, and publishes the release on GitHub, tagged on that commit, with the version's section as its notes. That commit is the only direct push to `main`, and starts no workflows. Once the release is published, `pg release` gives its version to CI, whose `deploy-app` job builds the push's commit with it. A push whose Unreleased lists changes runs the web checks and deploys the app, even if it changes nothing in `web/`. A push that adds nothing under Unreleased releases nothing, and neither does one whose checks fail: a later push's run releases its changes. On each pull request that changes the changelog, `pg release --dry-run` checks its form and shows the release that merging would make.
- **Checks against GitHub:** each run, the dry run too, fails if a released version in the changelog has notes that differ from its release on GitHub, and shows the lines. They differ when a pull request that started before a release adds a line next to the released ones: git can merge it with no conflict, into the released version. Move the line under Unreleased in a pull request. A correction makes them differ too, until it is in both places: see Corrections.
- **Pull requests:** after each release, Unreleased on `main` is empty again. Two open pull requests that both add to it conflict in `CHANGELOG.md` once one is merged and released. Update the other from `main` and put its lines back under `## [Unreleased]`, above the version `main` has released since. In a rebase, `main`'s side of the conflict comes first, so keeping both sides in order puts them in the released version.
- **Merges close together:** CI runs on `main` one at a time, and each run releases what its push's commit lists under Unreleased. If `main` has moved on by then, it releases nothing, and the run for the newer push releases the changes of both. So two merges a few seconds apart can make one release. The older push's app deploys as "Unreleased version" meanwhile, and the newer push's run deploys it again with the release's version.
- **If the run fails:** run Actions → Release → Run workflow on `main`. It releases anything left under Unreleased, and publishes any version in the changelog that GitHub has no release for, tagged on `main`'s head. `uv run pg release --dry-run` shows what it would do. Without `--dry-run`, it works locally too, on `main` as GitHub has it, with `gh` signed in. Running the failed CI run again works too: on a commit that `main` has moved past, such as one whose release was pushed but not published, `pg release` publishes the versions in `main`'s changelog that GitHub lacks, and gives the deploy the version that has the commit's changes. The app deploys even when the release fails, and its about page says "Unreleased version" until its next deploy. To give it the version, run Actions → Deploy app on `main` and `production` once the release is out. If it failed because a released version differs from its release on GitHub, running it again fails the same way: make the two agree first.
- **Corrections:** `pg release` never changes a published release, and it fails while a released version's notes in the changelog differ from its release on GitHub. So a correction goes in both places, in this order:
  1. Edit the release on GitHub.
  2. Open a pull request that changes the changelog to match. Its dry run checks that the two agree.
  3. Merge it soon. Until then, the run for each other merge to `main` fails and releases nothing, and their changes wait under Unreleased. The correction's own run releases them.

  The other way round, with the pull request merged first, the runs on `main` fail until the edit on GitHub, and what waited needs a run by hand (If the run fails). An edit on GitHub alone, such as a note added to a release, stops the runs the same way, so add it to the changelog too.

`v1.0.0` was tagged by hand at the cutover. Versions before it are the 0.x app, whose changelog is `CHANGELOG.md` at tag `v0.27.0`.

## Update municipal boundaries

Municipal mergers take effect on 1 January. Statistics Finland publishes each year's boundaries as layer `kunta1000k_<year>`. Each January:

```sh
uv run pg municipalities --year 2027   # writes data/municipalities.parquet
uv run pg validate
git diff data/                         # readable once the diff driver in docs/data.md is set up
```

If nothing changed, the file comes out byte for byte the same and there is nothing to commit. Otherwise open a PR. The playground file picks up the new municipalities at the next `pg build`.

## Apply edits made in the browser

Users export their edits as `leikkipuistokartta-changes-YYYY-MM-DD.json` and attach it to a GitHub issue, on the form for changes files (`docs/data.md` describes the file). The form labels the issue `changes`, so `gh issue list --label changes` lists the open ones. Download the attachment, then on a new branch:

```sh
uv run pg apply-changes ~/Downloads/leikkipuistokartta-changes-2026-12-10.json --dry-run
uv run pg apply-changes ~/Downloads/leikkipuistokartta-changes-2026-12-10.json
git diff data/
```

- The dry run lists each change field by field. Check them before applying: a new name against the issue, a move or an added playground on the aerial view, and a deletion with whatever the issue says. Anyone can send a file.
- **Review links:** the dry run lists each link added (`+`) or removed (`-`). Open an added one and check that it reviews that playground. A removed one stays unlinked: the review sync won't link it again.
- **Not applied:** an update or a delete whose playground changed after the user's edit is a conflict. Nothing is written for it, and the command exits with status 1. If the change still makes sense, set its `baseRev` in the file to the playground's current `rev` and run the command again. Running a file twice refuses everything the first run applied, because the revs went up.
- **Invalid result:** if the result wouldn't pass `pg validate`, for example a playground within 5 m of another, nothing is written. Remove the features that cause it from the file and run it again.
- To leave a change out, delete its feature from the file.

Open a PR with the change to `data/` and close the issue from it. Once the playgrounds are deployed, the users' browsers drop the edits it includes.

## Sync with OpenStreetMap

`pg osm-sync` brings the OSM playgrounds in `data/` up to date with OpenStreetMap. Run it by hand, from a home or office connection, every month or two. Each run catches up on everything since the last one. No workflow runs it, because overpass-api.de refuses connections from GitHub's runners. `docs/data.md`, "OSM sync", has the rules it follows.

### Steps

1. Start a branch from `main`.

   ```sh
   git switch main && git pull
   git switch -c osm-sync-2027-01-15
   ```

2. Do a dry run. It asks Overpass for every playground in Finland, which takes a minute or two, and writes `build/osm/report.md`. It keeps Overpass's response as `build/osm/overpass.json`. `data/` stays as it is. The summary it prints is also at the top of the report.

   ```sh
   uv run pg osm-sync --dry-run
   ```

3. Read `build/osm/report.md`. Each item links to its element on openstreetmap.org, where a deleted element's page shows who deleted it and when.
   - **To review:** decide each one, as described below.
   - **Gone from OSM** and **Left out now:** these leave the map. Open a few to check that the deletions and the tags are real.
   - **Mapped again:** a record whose element is gone, taken over by the one new element near it. It keeps its ID, so visits to it stay.
   - **Added**, **Renamed** and **Moved:** check a few.

4. Write the result. `--from` reuses the saved response, so this gives the same result as the dry run, plus your decisions on the items to review.

   ```sh
   uv run pg osm-sync --from build/osm/overpass.json --add osm:way/123 --ignore osm:way/456 osm:node/789
   ```

5. Check the data and commit it.

   ```sh
   uv run pg validate
   git diff data/   # row by row, once the diff driver in docs/data.md is set up
   git commit -m "OSM sync 2027-01-15" data/
   ```

6. Open a PR with the report as its description. Once it's merged to `main`, Deploy playgrounds deploys it.

   ```sh
   gh pr create --base main --title "OSM sync 2027-01-15" --body-file build/osm/report.md
   ```

### Items to review

A new element within 30 m of another playground may be that playground: a second area drawn in the same park, or a duplicate. The sync doesn't add these on its own. Look at each one on openstreetmap.org:

- If it's a separate playground, add it with `--add` and its ref.
- If it's part of a playground already on the map, keep it out for good with `--ignore` and its ref. That records it as a tombstone.

Both take several refs. An item you leave undecided stays out and is listed again at the next sync.

### When nothing is written

The command then exits with status 1 and says why. Where it got a response, the report says why too.

- **Too many removals:** more than 5% of the active OSM playgrounds would go, as tombstones or left out. A response that Overpass cut short looks like this. Check the "Gone from OSM" and "Left out now" lists. If the changes are real, run again with `--allow-removals`. If not, run again later without `--from`.
- **Invalid result:** the result wouldn't pass `pg validate`, and the report lists the problems. Usually two playgrounds would be within 5 m of each other. Fix the data in OpenStreetMap if it's wrong there, or delete one of the two with a changes file (`pg apply-changes`), then run the sync again.
- **Overpass is busy:** "HTTP 429", "HTTP 504" or "Overpass cut the result short". Wait a few minutes and run again.
- **Overpass can't be reached:** "Connection refused" or "Network is unreachable". overpass-api.de refuses some networks, such as cloud servers and GitHub's runners. Run it from another connection.

### Options

| option | what it does |
| ------ | ------------ |
| `--dry-run` | writes only the report |
| `--from FILE` | reads a saved response, such as `build/osm/overpass.json`, instead of asking Overpass |
| `--add REF …` | adds these elements under review |
| `--ignore REF …` | records these elements under review as tombstones |
| `--allow-removals` | writes even if more than 5% of the active OSM playgrounds would go |
| `--data`, `--out` | other folders for the data and for the report and response |

## Sync municipal data

`pg municipal-sync` brings the playgrounds of Helsinki, Espoo, Vantaa, Kauniainen, Turku, Kaarina, Tampere and Oulu up to date with the cities' open data. Run it by hand, at the same time as the OSM sync, every month or two. It takes a few seconds. `docs/data.md`, "Municipal data sync", has the rules it follows.

### Steps

1. Start a branch from `main`, or use the OSM sync's.

2. Do a dry run. It reads the four datasets, writes `build/municipal/report.md` and keeps what it read as `build/municipal/units.json`. `data/` stays as it is.

   ```sh
   uv run pg municipal-sync --dry-run
   ```

3. Read `build/municipal/report.md`. Helsinki region items link to the unit on palvelukartta.hel.fi. A unit that is gone has no page there, so search the city's website for the name.
   - **To review:** a new unit within 30 m of another playground. Add it with `--add` if it's a separate playground, or keep it out for good with `--ignore`, as for the OSM sync.
   - **Gone from the dataset:** these leave the map for good. A playground park the city closes, such as Leikkipuisto Unikko in 2026, goes too, even if its yard is still there. To keep one, add it back as a new playground in the app and apply the changes file ([Apply edits made in the browser](#apply-edits-made-in-the-browser)).
   - **Moved:** the list starts with the longest moves. Check the long ones on the aerial view.
   - **New IDs:** a record whose unit is gone, taken over by the one new unit near it. It keeps its ID, so visits to it stay.
   - **From OSM:** an OSM playground that a new unit matches, within 30 m or by the same name within 200 m. It becomes the city's and keeps its ID, so visits to it stay. Check the ones far apart or with different names on the aerial view.

4. Write the result. `--from` reuses what the dry run read.

   ```sh
   uv run pg municipal-sync --from build/municipal/units.json --add hel:123 --ignore tre:456
   ```

5. Check the data, commit it, and open a PR with the report as its description, as in steps 5 and 6 of the OSM sync.

   ```sh
   uv run pg validate
   git diff data/
   git commit -m "Municipal data sync 2027-01-15" data/
   gh pr create --base main --title "Municipal data sync 2027-01-15" --body-file build/municipal/report.md
   ```

### When nothing is written

The command then exits with status 1 and says why.

- **A dataset can't be read:** the message names the URL. Wait and run again. If a city has moved its service, find the new address on avoindata.suomi.fi and change it in `tools/src/pgtools/municipal.py`.
- **Too many removals:** more than 5% of a dataset's active playgrounds would go. Check the "Gone from the dataset" list. If the changes are real, run again with `--allow-removals`.
- **Invalid result:** as for the OSM sync.

## Sync review links

`pg reviews-sync` links the playgrounds to reviews of them on Pienten Helsinki, Pienten Suomi, Sandis, Tampereen leikkipaikat and Turun seudun leikkipaikat. Run it by hand every few months, or after a municipal or OSM sync that removed playgrounds. It takes about five minutes, most of it reading Sandis's places one at a time. `docs/data.md`, "Review sync", has the rules it follows.

### Steps

1. Start a branch from `main`.

2. Do a dry run. It writes `build/reviews/report.md` and keeps what it read as `build/reviews/entries.json`. `data/` stays as it is.

   ```sh
   uv run pg reviews-sync --dry-run
   ```

3. Read `build/reviews/report.md`.
   - **Not linked:** each review it couldn't link, with the nearest playground and a link to the review's point on the map. To link one, find its playground on the map, note the `p=` number in the address, and add it with `--add URL=ID`. Pienten Helsinki's posts have no point, so they are paired by name, and a name in another word order needs `--add`. Its posts about playgrounds in general stay unlinked. Sandis lists many activity parks, such as SuperPark or PuuhaPark, which aren't playgrounds and stay unlinked. Some of Pienten Suomi's points are 70–150 m from the playground, and its category of playgrounds also has skate parks, pump tracks and indoor play rooms, which stay unlinked.
   - **Links to another playground** and **Links removed:** check the far ones on the map.

4. Write the result. `--from` reuses what the dry run read. A pair made with `--add` stays in `data/reviews.parquet`, so it's needed only once.

   ```sh
   uv run pg reviews-sync --from build/reviews/entries.json --add https://www.pientenhelsinki.fi/loviisanpuiston-leikkipaikka/=465
   ```

5. Check the data, commit it, and open a PR with the report as its description.

   ```sh
   uv run pg validate
   git diff data/
   git commit -m "Review links sync 2027-03-15" data/
   gh pr create --base main --title "Review links sync 2027-03-15" --body-file build/reviews/report.md
   ```

### When nothing is written

The command then exits with status 1 and says why.

- **A site lists no reviews, or can't be read:** the site has changed its pages. The parsers are `parse_tampere`, `parse_turku`, `parse_helsinki`, `parse_pientensuomi` and `fetch_sandis` with its helpers in `tools/src/pgtools/reviews.py`. Pienten Suomi's places and Sandis's points come from the APIs their maps call, which can change without notice.
- **Too many removals:** more than 20% of a site's links would go. Check "Links removed". If the changes are real, run again with `--allow-removals`.
- **Invalid result:** an `--add` names a playground that doesn't exist or is a tombstone.

## CDN settings

The pull zones' hostnames, settings and edge rules are code in `tools/src/pgtools/cdn.py`, and the hostnames are listed in `tools/src/pgtools/bunny.py`. Change them there, not in the Bunny dashboard:

```sh
uv run pg cdn-config          # show what differs
uv run pg cdn-config --apply  # make the pull zones match
```

- **Hostnames:** `leikkipuistokartta.fi` is the site. `www.leikkipuistokartta.fi` redirects to it with 301, keeping the path. `next.leikkipuistokartta.fi` is [staging](#staging), on its own pull zone. A hostname listed for one site is removed from the other's pull zone. The command adds a missing hostname, gets it a free certificate and forces HTTPS. The domain's DNS is on Bunny DNS, so the certificate is validated through DNS, and works before the hostname points at the pull zone. It leaves hostnames it doesn't list alone.
- **Edge rules** whose description starts with `pg: ` belong to the command: it rewrites them, and deletes the ones it no longer lists. It leaves other edge rules alone and lists them.
- **Limits**, the same on the site's and staging's pull zones (the [sync server](#sync-server) has its own): each IP address may send 100 requests a second, and 100 more may wait. Beyond that the edge answers 429 Too Many Requests. One map session on a large screen sends up to 84 requests in a second. A response slows down after its first 2000 kB. A pull zone stops serving for the rest of the month once it has served 100 GB, or staging's 10 GB.
- **No Bunny Shield:** Shield bills each request it lets through beyond a monthly allowance, with no cap, while a pull zone's own costs stop at its bandwidth limit. The command reports a Shield zone on a pull zone and exits with 1. The API can't remove one. On 2026-12-20 production moved to a new pull zone, `playgrounder-production`, because the dashboard couldn't turn Shield off on the old one either.

Changes reach the edge servers within about a minute, a new certificate within a few. If a hostname still gets the `*.b-cdn.net` certificate after 15 minutes although the pull zone lists one (`HasCertificate`), ask for it again: `GET /pullzone/loadFreeCertificate?hostname=<host>&useOnlyHttp01=false`, as `cdn.apply` does. That fixed `next.` when it moved to staging on 2026-12-13.

### DNS

The domain's DNS is in the Bunny dashboard, under DNS → `leikkipuistokartta.fi`. The scoped API key can't change it, so edit the records there:

| Name | Type | Value |
| ---- | ---- | ----- |
| (the apex) | Pull Zone | `playgrounder-production` |
| `www` | CNAME | `playgrounder-production.b-cdn.net` |
| `next` | CNAME | `playgrounder-staging.b-cdn.net` |
| `sync` | CNAME | `playgrounder-sync.b-cdn.net`, once the [sync server](#sync-server) is set up |

Leave the other records, such as MX and TXT, as they are.

## Sync server

`https://sync.leikkipuistokartta.fi` stores the encrypted copies that browsers sync through. It is one Edge Script, `web/sync/sync.ts`, with its own pull zone and storage zone, and the site, staging and development all use it. `bunny.SYNC` in `tools/src/pgtools/bunny.py` describes it, and `docs/sync-plan.md` has the design.

CI deploys the script when it changes on `main`. By hand:

```sh
uv run pg sync-deploy --dry-run
uv run pg sync-deploy
```

It changes the script for everyone's sync, whichever branch it runs from. It sets the storage zone's address and password in the script, uploads the file, publishes it and checks that it is live.

`pg cdn-config` keeps the pull zone's settings and edge rules. They block every request from outside Finland, to any address but `/v1/copy`, with any other method than the script's four, or without a token. One IP address may send 5 requests a second, and 10 more may wait. The pull zone stops for the rest of the month after 10 GB.

### Setting the sync server up

Done once, in this order. Keep the passwords and keys out of chats and commits. The IDs are not secret.

1. In the Bunny dashboard, add a storage zone: name `playgrounder-sync`, Standard tier, main region Stockholm, no replication regions. Don't connect a pull zone to it: that would serve the copies to anyone.
2. Under Edge Scripting, add a standalone script `playgrounder-sync`, with its default code and a pull zone of its own, named `playgrounder-sync` too. Don't connect it to GitHub.
3. Note two IDs, which are in the addresses of their dashboard pages: the script's and its pull zone's. Check that the pull zone's `b-cdn.net` name is `playgrounder-sync.b-cdn.net`. Bunny may have given it another.
4. In DNS → `leikkipuistokartta.fi`, add `sync` as a CNAME to that name (see [DNS](#dns)).
5. In Account → Scoped API keys, create two keys. In the list of permissions, look for the one that changes Edge Scripts. Bunny's docs don't name it. If there is none, stop here: the script then has to be deployed another way.
   - **Yours:** what the current key has (its menu → Details), plus changing Edge Scripts and reading Shield, which `pg cdn-config` needs. If the current key names its pull zones, add the new one. Put it in `.env` as `BUNNY_API_KEY`, in place of the old one.
   - **CI's:** only changing Edge Scripts, for this script alone. In GitHub, add it to the `production` environment as `BUNNY_API_KEY`.
6. Put the new storage zone's password (Storage → `playgrounder-sync` → API/HTTP, not the read-only one) in `.env` and in the `production` environment as `BUNNY_SYNC_STORAGE_PASSWORD`.
7. Check that the [billing guard](#billing-guard)'s key covers every pull zone. `systemctl --user start bunny-guard@status` on its server should list `playgrounder-sync`. If not, give the guard a new key.
8. Put the IDs in `bunny.SYNC` as `pull_zone_id` and `script_id`, and correct `cdn_hostname` if it differs.
9. Run `uv run pg cdn-config` and `uv run pg sync-deploy --dry-run`. Neither changes anything. Once both work, delete the old API key.
10. Run `uv run pg cdn-config --apply`, then `uv run pg sync-deploy`. In this order, the limits are on before the script is.
11. From Finland, check that it answers and that other addresses are blocked:

    ```sh
    # 404 and "No copy"
    curl -i -H 'Origin: https://leikkipuistokartta.fi' \
      -H "Authorization: Bearer $(head -c 32 /dev/urandom | basenc --base64url | tr -d '=')" \
      https://sync.leikkipuistokartta.fi/v1/copy
    # 403
    curl -i https://sync.leikkipuistokartta.fi/
    ```

## Billing guard

bunny.net has no strongly guaranteed spending limit. `tools/bunny-guard/bunny-guard.py` checks the month's charges every 15 minutes, from a systemd timer on the owner's own server. It uses nothing else from this repo.

| Over the limit | Setting | Default | What closes |
| --- | --- | --- | --- |
| Edge Scripting, before tax | `SCRIPT_LIMIT_USD` | 0.5 | The pull zones that run a script |
| The whole bill, with tax | `TOTAL_LIMIT_USD` | 1.5 | Every pull zone the API key sees: the site and staging go offline |

A closed pull zone has the edge rule `guard: closed, costs over the limit`, which blocks every request. `pg cdn-config` lists that rule and leaves it alone.

### Install it

It runs as your own user, with systemd's user manager. The server needs `uv`, in `~/.local/bin` or on the system's path. uv downloads Python 3.14 if the server doesn't have it.

1. In the Bunny dashboard, Account → Scoped API keys, create a key for the guard alone, with the permissions `Billing.Read` and `PullZone.Update`, for every pull zone. The guard sees and closes only the pull zones its key covers, and doesn't know of any other. If the key names its pull zones rather than covering them all, make a new key each time a pull zone is added, such as sync's, and put it in the override.
2. Copy `tools/bunny-guard/` to the server. In it:

   ```sh
   install -D -m 755 bunny-guard.py ~/.local/lib/bunny-guard/bunny-guard.py
   install -D -m 644 -t ~/.config/systemd/user bunny-guard@.service bunny-guard.timer
   install -d -m 700 ~/.config/systemd/user/bunny-guard@.service.d
   systemctl --user daemon-reload
   systemctl --user edit bunny-guard@.service
   ```

   Only you can open the folder that the last command writes its override to. The override holds the key and, to change them, the limits:

   ```ini
   [Service]
   Environment=BUNNY_API_KEY=<key>
   Environment=TOTAL_LIMIT_USD=1.5
   Environment=SCRIPT_LIMIT_USD=0.5
   ```
3. Try it, then start the timer. Without lingering, it would run only while you are logged in:

   ```sh
   systemctl --user start bunny-guard@status   # shows the costs, changes nothing
   journalctl --user -u bunny-guard@status -n 20
   systemctl --user enable --now bunny-guard.timer
   sudo loginctl enable-linger $USER
   ```

To update the script or the units, copy them again and run `systemctl --user daemon-reload`. The override stays.

### When it closes something

`bunny-guard@check` fails on each run while anything is closed, or when it can't check. `systemctl --user --failed` shows it, and `journalctl --user -u bunny-guard@check` says why. It sends no message by itself: `OnFailure=` in the unit is the place for one.

Nothing opens again by itself, not even in a new month. Find out what cost so much first. Then:

1. If the month's costs are still over the limit, raise the limit with `systemctl --user edit bunny-guard@.service`. Otherwise `resume` leaves the pull zone closed.
2. `systemctl --user start bunny-guard@resume`

Without the server, delete the edge rule in the Bunny dashboard. If the guard still runs and the costs are over the limit, it closes the pull zone again.

## Rotate keys

Locally the keys live in `.env` at the repo root, which git ignores. `pg` reads it. The GitHub `production` environment holds copies for the workflows: `BUNNY_STORAGE_PASSWORD`, `BUNNY_S3_SECRET` for the base map workflow, and `BUNNY_SYNC_STORAGE_PASSWORD` and a `BUNNY_API_KEY` of its own for the sync server's. The `staging` environment holds `BUNNY_STAGING_STORAGE_PASSWORD`, and staging has no S3 secret ([Staging](#staging)). After rotating a key, update it there too (Settings → Environments).

| Variable | What it is | How to rotate |
| --- | --- | --- |
| `BUNNY_API_KEY` in `.env` | Scoped API key: pull zone settings, hostnames, purges, the sync server's script | Account → Scoped API keys: create a new key, put it in `.env`, then delete the old one. A key can't be edited once made. |
| `BUNNY_API_KEY` in the guard's override, on its server | The [billing guard](#billing-guard)'s own scoped key: reads billing, changes pull zones | As above, but put it in with `systemctl --user edit bunny-guard@.service`. |
| `BUNNY_API_KEY` in the `production` environment | CI's own scoped key: changes the sync server's script, and nothing else | As above, but put it in the environment. |
| `BUNNY_STORAGE_PASSWORD` | Storage zone password for the HTTP storage API | Storage → `playgrounder-web` → API/HTTP: reset the password. |
| `BUNNY_S3_SECRET` | Storage zone secret for the S3 API, used by rclone | Storage → `playgrounder-web` → S3. |
| `BUNNY_STAGING_STORAGE_PASSWORD` | Staging's storage zone password | Storage → `playgrounder-staging` → API/HTTP: reset the password. |

| `BUNNY_SYNC_STORAGE_PASSWORD` | The sync server's storage zone password | Storage → `playgrounder-sync` → API/HTTP: reset the password, then run `uv run pg sync-deploy` at once. Sync fails until the script has the new one. |

After rotating, `uv run pg cdn-config` checks the API key.

## Restore

- **0.x data:** the export from 2026-12-07 is on the owner's machine in `~/playgrounder-0.x-export/2026-12-07/`. Its `README.txt` describes the files.
- **Playgrounds:** git holds every version. Revert the change in `data/`, then deploy as above. The older file is uploaded again if it was already deleted.
- **App:** to go back to an older version, check out its commit and deploy it as above. Never go back past a change to the browser database, that is, a migration added to `MIGRATIONS` in `web/src/store/db.ts`. Browsers that ran the newer app hold a higher database version, and IndexedDB refuses to open it for older code. Visits then stop loading and saving until the newer app is back. Nothing is lost, but fix forward instead: undo the broken part in a new commit and keep the migration.
- **Base map:** if a new base map is broken, point the manifest back at the previous one with `uv run pg deploy-basemap --build <its date>`. Its archives stay stored for 30 days, so nothing is extracted or uploaded. After that, the same command extracts them again, as long as Protomaps still lists the build.
