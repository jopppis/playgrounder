# Playgrounder v2 migration plan

Status: draft, 2026-12-07. Nothing has been implemented yet.

## Goals

- Similar UI: a single map page, with all extra features in a sidebar. The UI is a complete rewrite.
- No backend. Playground data is hosted on bunny.net object storage and CDN.
- Visits are stored in the browser. They can be exported and imported as JSON. Cross-browser sync comes after the MVP.
- Base map: Protomaps vector PMTiles, Finland up to z15 and the rest of the world up to z8.
- The master playground DB is GeoParquet in git.
- Tooling: convert the v1 DB, sync with OSM, and merge changes made in the browser into the master.
- GitHub Actions for CI, deploys, basemap updates and OSM sync. Every action can also be run locally.
- Drop Vercel and Supabase, and delete both accounts. Losing v1 users' data is acceptable.
- Follow the UI guidance in https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb ("LLM UI Smells").
- Prefer European providers. Maintainability comes first.

## What v1 has today

- **11,854 playgrounds.**
  - 10,697 from OSM: 2,218 named and 8,479 unnamed.
  - 1,157 from municipal data: Helsinki region 645, Tampere 208, Turku 203, Oulu 101.
  - v1 leaves out OSM data inside Helsinki, Espoo, Vantaa, Kauniainen, Turku, Tampere and Oulu, where municipal data is used instead.
- **The v1 DB stores no OSM IDs.** The notebook wrote only name, point, city and source into the SQL seeds. OSM sync needs those IDs, so the converter must recover them by matching.
- **Admin edits and deletions live in `edited_playgrounds`.** `v_active_playgrounds` applies them. In v2, deleted playgrounds must become tombstones, or the first OSM sync will bring them back.
- **Per-user data:** visits (one per playground), 1–5 ratings with a public flag, saved filters and preferences.
- **Base maps:** raster tiles from OSM, Carto and Esri World Imagery (aerial). The self-hosted vector base map replaces OSM and Carto. The Esri aerial layer stays as it is in v1.
- **Payload measured with the current data:**
  - As one GeoJSON file: 2.1 MB raw, 169 KB gzip, 122 KB brotli.
  - As GeoParquet (zstd): 219 KB, small enough for git.

## Target architecture

```
GitHub repo                                Bunny: 1 storage zone + 1 pull zone (EU), one hostname
├─ data/playgrounds.parquet (master) ─pg publish─▶ /data/manifest.json                (no-cache, tiny)
├─ data/municipalities.parquet                     /data/playgrounds.<hash>.geojson   (immutable)
├─ tools/   Python CLI "pg" (uv)    ─pg basemap──▶ /tiles/world-<date>.pmtiles  z0–8 (immutable)
├─ web/     Vite app                               /tiles/fi-<date>.pmtiles     z0–15
└─ .github/workflows                ─deploy──────▶ /index.html, /assets/*.<hash>.*, /basemap/fonts+sprites

Browser: IndexedDB (visits, ratings, local edits, settings) ⇄ export/import files
```

Everything is served from one origin. That means no CORS, one TLS connection and one cache policy to reason about. The one exception is the optional Esri aerial layer, which loads directly from Esri as it does in v1.

## Key decisions

### 1. Serve playgrounds as one hashed GeoJSON and cluster in the browser, not PMTiles

- These all depend on data that only exists in the browser:
  - filters such as "unvisited only" or "my rating ≥ 4";
  - visited styling;
  - local edits.
- Clusters baked into PMTiles can't reflect that. A cluster would say "40" when only 3 are unvisited.
- At about 120–170 KB compressed, the whole country loads in one request.
- MapLibre's built-in clustering (supercluster, in a web worker) re-indexes 12k points in tens of milliseconds, so filtering stays instant.
- `clusterProperties` can sum visited counts, so clusters can show progress, for example by colouring by the visited share.
- A small `manifest.json` (no-cache) points at content-hashed data files and dated basemap files. Those are cached forever, so updates go live without purging caches.
- Revisit this if the data grows past about 100k points or 1 MB compressed, for example on expanding to the Nordics. Then switch to PMTiles for detail at z10 and above.

### 2. Base map: two Protomaps PMTiles archives layered in one style

- **`world-<date>.pmtiles`:** a planet extract with maxzoom 8. Expect a few hundred MB; that's extrapolated from 46 MB at z6, so confirm with `--dry-run`.
- **`fi-<date>.pmtiles`:** an extract with `--region` set to Finland plus Åland, buffered by about 20 km, built from the municipalities file. maxzoom 15, probably on the order of 1 GB; measure it.
- **The style** is generated at build time with `@protomaps/basemaps`, using custom colours:
  - Below z9, the world layers draw everything.
  - From z9 up, only the world's earth and water layers stay as a backdrop. The Finland layers (minzoom 9) draw on top.
  - Result: full detail in Finland, coastline-level context elsewhere, no blank map abroad past z8, and no tile-merging step.
- **Never overwrite a PMTiles file in place.** CDN edges cache byte ranges, and mixing two versions corrupts reads. Upload under a dated name, switch the manifest, and prune old versions after 30 days.
- Self-host the glyphs and sprites (protomaps basemaps-assets) under `/basemap/`.

### 3. Host the frontend on Bunny too; no server needed

- Bunny storage plus a pull zone is documented for static and Vite sites, with a custom hostname and free TLS.
- Security headers are set with Edge Rules.
- Expect low single-digit euros per month.
- The small server stays out of the critical path, so there's no patching, TLS or uptime work.
- European alternatives if needed: statichost.eu (Sweden) or Scaleway (France). Deploying anywhere is just uploading a folder.

### 4. Frontend stack: lean, with few dependencies

- **App:** Preact, `@preact/signals`, TypeScript and Vite. About 6 KB of runtime, keeps JSX, and needs no component library.
- **Map:** `maplibre-gl` and `pmtiles`. MapLibre is about 250 KB gzipped and is most of the bundle; that's unavoidable for vector tiles.
- **Styling and UI:** plain CSS with custom properties for light and dark, plus native `<dialog>`, `popover` and form controls.
- **Icons:** `lucide`, a single-weight icon set as the UI guidance asks.
- **Small libraries:**
  - `idb` (about 1 KB) for IndexedDB;
  - `valibot` to validate imported files;
  - a ~30-line typed `t()` for Finnish and English, where TypeScript enforces matching keys.
- **Offline:** `vite-plugin-pwa` for installability and an offline app shell plus data.
- **Tooling:** Biome replaces ESLint and Prettier. Tests are Vitest plus one Playwright smoke test.
- **Size budget, enforced in CI:** app JS at most 40 KB gzipped, not counting MapLibre.
- **Dropped:** Chakra, motion, i18next, react-router, Supabase, Leaflet and markercluster, react-icons, husky, lint-staged, Codecov, and the changelog/npm-version release flow.

### 5. Local data in IndexedDB

- IndexedDB is the only durable, asynchronous, large-capacity browser store. localStorage is synchronous and easily cleared.
- After the first visit is recorded, the app calls `navigator.storage.persist()`.
- **Safari risk:** Safari can wipe script-writable storage after 7 days without use unless the site is installed to the home screen. The app prompts iOS users to install it.
- The sidebar shows backup status, for example "Last backup 41 days ago · 23 new visits", and reminds after N changes.
- Copy such as "Your visits are saved on this device only" describes a real risk to the user's data. It isn't the "context leakage" the guidance warns about, so keep it, phrased in terms of the user's data rather than the technology.
- Every record carries `updatedAt`, and deletions leave tombstones. Cross-device sync can then be added later without migrating data.

### 6. Stable integer IDs

- Master IDs are sequential integers, which compress well. Random UUIDs would roughly double the payload.
- Playgrounds added in the browser get a random integer of 1,000,000,000 or more. The merge tool keeps that ID, so visits to a self-added playground survive the merge with no remapping.
- IDs are never reused. Deletions stay as tombstones.

### 7. Tooling: one Python CLI (`uv run pg …`), the same locally and in CI

- **Libraries:** geopandas and pyarrow.
- **Uploads:** `rclone` through Bunny's S3-compatible API, which uploads GB-sized tiles in parts (multipart). That API was a public preview as of mid-2026, so the module falls back to the plain HTTP PUT API. Clearing the cache uses Bunny's API.
- **Workflows:** every workflow is a thin wrapper around a `pg` command. `pg publish`, `pg basemap --publish` and `pg deploy-web` work the same from a laptop.
- **Data changes** reach production only through PRs to `main`. They are reviewable and revertable, and a broken sync can't publish itself.

## Data model

### Master: `data/playgrounds.parquet`

GeoParquet 1.1, sorted by id, zstd compression. Writes are deterministic to keep git churn small.

| column          | type                             | notes                                                                                                                                               |
| --------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | int64                            | stable, never reused                                                                                                                                |
| `geometry`      | Point, EPSG:4326                 | centroid for OSM areas                                                                                                                              |
| `name`          | string, nullable                 |                                                                                                                                                     |
| `source`        | enum `osm` / `municipality` / `manual` |                                                                                                                                               |
| `source_ref`    | string, nullable                 | `osm:way/123`, `hel:4567`                                                                                                                           |
| `supervised`    | bool, nullable                   | Helsinki data + OSM `supervised=yes`                                                                                                                |
| `features`      | list of strings                  | small fixed vocabulary: slide, swings, sandpit, climbing, toddler, fenced, toilets, accessible. Filled from OSM `playground:*` tags where present. Enables new filters. |
| `manual_fields` | list of strings                  | fields a person set; OSM sync won't overwrite them                                                                                                  |
| `status`        | enum `active` / `deleted`        | tombstones stop sync from re-adding deleted playgrounds                                                                                             |
| `rev`           | int32                            | +1 per change; used to detect edit conflicts                                                                                                        |
| `updated_at`    | timestamp                        |                                                                                                                                                     |

- The municipality is derived at build time from `municipalities.parquet`. Municipal mergers then never require touching the master.
- Add a git `textconv` driver so `git diff` shows parquet changes as text.

### Browser storage (IndexedDB, versioned with migrations)

- `visits`: `{ playgroundId, dates[], rating?, note?, updatedAt }`
- `edits`: `{ id, playgroundId, op: add | update | move | delete, baseRev, patch, updatedAt }`
- `settings`: filters, language, map view, `lastBackupAt`

### Files

- **Backup:** `playgrounder-backup-YYYY-MM-DD.json`, containing `{ format, version, exportedAt, visits, edits, settings }`.
  - Import shows a summary first.
  - It then merges record by record, keeping the one with the newer `updatedAt`.
- **Changes:** `playgrounder-changes-YYYY-MM-DD.geojson`.
  - A valid GeoJSON FeatureCollection, so it opens in QGIS or geojson.io.
  - Each feature carries `op`, `baseRev` and `patch` properties.
  - This is the input for `pg apply-changes`.
- **Shared test cases:** the TypeScript overlay (`applyEdits(master, edits)`) and Python `apply-changes` use one fixture folder of input and expected-output cases, so both are proven to behave the same.

## Cross-browser sync (not MVP)

1. **MVP:** backup file export and import.
2. **Cheap next step, a transfer link or QR code.**
   - Visits are just integers and dates. Delta-encode them and compress with `CompressionStream` into a URL fragment.
   - A few hundred visits fit in one link, and small sets fit in a QR code.
   - One-way move, no infrastructure.
3. **Recommended real sync, a "sync code" on Bunny.**
   - A ~50-line Bunny Edge Script stores an end-to-end-encrypted blob in Bunny Storage under `hash(syncCode)`.
   - The key is derived in the browser from the code, which is shown as words or a QR code.
   - Devices merge record by record by `updatedAt`.
   - No accounts, nothing readable stored on the server, and EU-hosted.
   - It's possible because of decision 5.
4. **Not recommended:**
   - remoteStorage or WebDAV: setup friction and CORS problems.
   - WebRTC peer-to-peer sync: too complex.

## Steps

Each step is roughly one PR, with a check that tells you it's done.

### Phase 0: Safeguard v1

1. Tag `v1-final` on `main`. Create the `v2` branch (done: this document lives on it).
2. Export from Supabase while it exists:
   - (a) `v_active_playgrounds`, `edited_playgrounds` and pending `playground_edit_proposals` to CSV, with lon/lat via `ST_X`/`ST_Y`.
   - (b) Your own visits and ratings.
   - (c) A full `pg_dump`, kept privately outside git with a deletion date, because it contains user emails.

   Done when the CSVs reproduce the v1 playground count.
3. Optional: add a shutdown banner with the date to v1.

### Phase 1: Clean slate

4. On `v2`, delete:
   - `src/`, `supabase/`, `vercel.json`;
   - husky, `coverage/`, `.cursor`;
   - the notebook, the SQL seeds and the raw municipal source files.

   Git history keeps them. Keep `LICENSE` and the municipality boundaries.
5. Scaffold `web/` (Preact, Vite, TypeScript, Biome, Vitest) and `tools/` (uv, ruff, pytest, `pg` entry point). Add:
   - a README;
   - a `RUNBOOK.md` covering how to publish data, apply edits, refresh the basemap, rotate keys and restore;
   - a short `CLAUDE.md` describing the architecture.
6. Add `ci.yml`, with each job filtered by path:
   - web: Biome, `tsc`, Vitest, build, size budget;
   - tools: ruff, pytest, `pg validate`.

   Done when CI is green on the skeleton.

### Phase 2: De-risk Bunny early (spike)

7. Create the Bunny resources:
   - a storage zone in an EU region (Stockholm or Falkenstein);
   - a pull zone;
   - a staging hostname, for example `v2.<domain>`.

   Configure the pull zone:
   - Enable brotli.
   - Edge Rules: `Cache-Control: immutable` for hashed paths.
   - No-cache for `index.html`, `manifest.json` and `sw.js`.
   - Security headers and a CSP. MapLibre needs `worker-src blob:`. The aerial layer needs `https://server.arcgisonline.com` allowed in `connect-src` and `img-src`.
8. Write the Bunny module in `pg`: upload (rclone over S3, with the HTTP API as fallback), purge, and prune-older-than.
9. Upload a small test PMTiles file and verify range requests:
   - `curl -r` against cold and warm edges;
   - the PMTiles viewer.

   Bunny's docs say ranges on uncached content need the pull zone's "Optimize for Video Delivery" option, so test with it on and off. Done when a cold tile fetch is fast and correct.

### Phase 3: Data foundation

10. Write the schema (`schema.py` and `docs/data.md`) and `pg validate`. It checks:
    - IDs are unique;
    - points are inside the Finland bounding box;
    - enum values are valid;
    - no two active playgrounds are within 5 m of each other.
11. Write `pg import-v1`, which turns the CSVs into `data/playgrounds.parquet`. It:
    - assigns integer IDs;
    - recovers `source_ref`: municipal rows by matching coordinates with the original source files (from git history), OSM rows by matching a fresh Overpass pull (within 25 m, plus the name);
    - turns v1 deletions into tombstones and v1 admin name edits into `manual_fields`;
    - writes pending v1 proposals out as a v2 changes file for review;
    - optionally (`--visits-for`) writes your personal backup file.

    Done when the active count matches v1 and the report lists any unmatched rows.
12. Convert `municipalities.gpkg` into a simplified `municipalities.parquet`. Fix the old precise/imprecise split once, here.
13. Write `pg build`. It produces:
    - the hashed GeoJSON: 6-decimal coordinates, municipality derived, tombstones dropped;
    - `manifest.json`;
    - a municipality index (names and bounding boxes) for search and stats.

    Then run `pg publish` to staging.

### Phase 4: Basemap

14. Write `pg basemap`. It:
    - picks the newest Protomaps daily build (only about the last 7 days are kept);
    - runs `pmtiles extract` for the world (z0–8) and the Finland region (z0–15), after a dry run for sizes;
    - uploads with dated names and updates the manifest;
    - prunes old versions after 30 days;
    - uploads fonts and sprites once.
15. Add a style-builder script in `web/` that runs at build time and produces the two-source layered style. Done when staging shows Finland at z15 and the world to z8 with no seam artifacts.
16. Add `basemap.yml`, run on `workflow_dispatch` plus a quarterly cron.

### Phase 5: Frontend MVP

Each slice is usable on staging.

17. Map shell:
    - a full-screen map with geolocate;
    - attribution (© OpenStreetMap, Protomaps);
    - the map view in the URL hash (`#14/60.17/24.94`), with `&p=123` deep-linking a playground;
    - a base map switcher, "Map" (vector) or "Aerial". Aerial is the Esri World Imagery raster layer exactly as in v1: same tile URL, the same attribution text, and max zoom 18.
18. Playground layer: load the manifest and data, cluster, and style visited, unvisited and selected playgrounds. They differ by shape and fill, not colour alone.
19. Local store: IndexedDB schema v1, migrations, and `persist()`.
20. Details panel. It's a sidebar on desktop and a bottom sheet on mobile, replacing the popup. It shows:
    - name, municipality, source and features;
    - visit toggle with dates, your rating and a note;
    - "Directions" links to Google, Apple and OSM.
21. Sidebar:
    - **Search:** names and municipalities, accent-insensitive.
    - **Filters, saved locally:** visited, your rating, supervised, features, municipality, source, hide unnamed.
    - **Stats:** visited out of total for this municipality and for Finland, a per-municipality list with progress, visits per year, and a "Nearest unvisited" button.
22. My data: backup export and import with a merge preview, and the backup-state reminder.
23. Local edits:
    - move (drag, then confirm), edit name, supervised or features, add (tap the map), delete;
    - an edit list with discard and "Export changes";
    - edits clear themselves once the published master contains them, detected with a rev check.
24. Finnish and English strings, a PWA manifest and service worker, and an iOS "add to home screen" hint.
25. Review pass:
    - Run the UI guidance checklist over every screen: no eyebrows, no decorative badges, no emoji, literal copy, whitespace instead of card boxes.
    - Accessibility: keyboard, contrast, focus.
    - Lighthouse on a throttled phone profile.

### Phase 6: Design

This runs in parallel from step 18, once the real map renders.

26. Palette spike: render 2–3 candidates on the real map, in light and dark mode.
    - Aim for a muted basemap, one confident accent for playgrounds, and a distinct visited treatment.
    - One option is to keep v1's blue `#4a90e2` and yellow `#fec601`, tuned for contrast.
    - Avoid default indigo and "oatmeal + terracotta", as the guidance says.
27. Draw one master SVG playground glyph matching Lucide's stroke weight. As far as I know Lucide has no suitable playground icon; verify that first. A script then generates:
    - `favicon.svg` with a dark-mode variant;
    - 180, 192 and 512 px PNGs (maskable);
    - the map marker set.

### Phase 7: Change and sync tooling

28. Write `pg apply-changes file.geojson`. It:
    - applies each op, bumps `rev` and sets `manual_fields`;
    - prints conflicts instead of applying them when `baseRev` doesn't match;
    - has `--dry-run` to show a diff.

    It shares test fixtures with the TypeScript overlay.
29. Write `pg osm-sync`. It makes one Overpass request to overpass-api.de (Germany): `nwr[leisure=playground](area FI); out center tags;`. Rules:
    - Match existing records by `source_ref`.
    - New elements go to the report for manual review instead of being added automatically, if they are within 30 m of an existing record or inside the municipal-data cities (v1's rule).
    - Name and geometry updates respect `manual_fields`. Moves under 5 m are ignored.
    - Elements that vanish from OSM become tombstones.
    - **Safety valve:** abort if more than 5% of records would change.

    It writes `report.md`.
30. Add `osm-sync.yml`: a weekly cron that opens or updates a single `bot/osm-sync` PR with the report as its body. PRs created with the default `GITHUB_TOKEN` don't trigger CI, so either run `pg validate` inside the sync job or use a fine-grained PAT or GitHub App token.
31. Add `data.yml`: on a merge to `main` that touches `data/`, run `pg build && pg publish`.

### Phase 8: Deploy automation

32. Add `deploy.yml`, triggered by a push to `main` that touches `web/`. It:
    - builds;
    - uploads the assets first and `index.html` last;
    - purges the HTML;
    - prunes old hashed assets after 7 days, so clients with an old `index.html` keep working.

    Keep secrets in a `production` environment restricted to `main`. This matters because the Bunny key used for purging has access to the whole account.
33. Renovate: base branch `main`, monthly schedule, grouped updates, and automerge for patch and minor devDependency updates when CI is green.
34. Work trunk-based from here on: delete `develop` after cutover, with no npm-version or changelog release step. The About panel shows the build date and short SHA.

### Phase 9: Cutover

35. Re-run the step 2 export and `pg import-v1` to catch late v1 edits, then do the final publish.
36. Point the domain at the Bunny pull zone and keep the staging hostname as a redirect. Merge `v2` into `main`.
37. Watch for a week: Bunny logs and statistics, and a fresh install on iOS.

### Phase 10: Decommission

38. Supabase: verify the exports, delete the project, then delete the organization and account. This also deletes the user auth data.
39. Vercel: remove the domain, delete the project, uninstall the Vercel GitHub app, delete the account.
40. GitHub:
    - delete the secrets `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `CODECOV_TOKEN`;
    - uninstall Codecov;
    - remove the README badges.
41. Locally:
    - delete `.env.local` (it holds the v1 keys), `.venv` and `coverage/`;
    - delete the private `pg_dump` on its scheduled date.

## Open decisions

1. **Framework:** Preact, which is recommended (JSX is familiar and Biome covers all of its tooling). The alternative is Svelte 5: slightly less code, but more tooling (svelte-check, a Prettier plugin).
2. **Municipal data:** keep the 1,157 municipal records frozen and keep OSM out of those 7 cities, as v1 does? Or go OSM-only everywhere? OSM-only is simpler to maintain, but it loses Helsinki's "supervised" data unless that is copied over once.
3. **Hostnames:** the production domain and a staging subdomain.
4. **Accept these v1 losses:**
   - Public and average ratings, since there's no backend.
   - Other users' data (already confirmed).
5. **Migrate the owner's own visits** with `--visits-for`?
6. **Palette:** any preference before the spike in step 26?

## Main risks

- **Safari storage eviction.** Mitigated by the install prompt, `persist()` and backup reminders. The risk remains for iOS users who don't install the app.
- **Bunny range behaviour on cold edges, and S3 API maturity.** The Phase 2 spike covers both before anything depends on them.
- **Overpass outages.** The weekly job simply retries the following week. If it becomes chronic, Geofabrik's Finland extract (Germany) is the fallback source.
- **Esri aerial tiles.** They are used anonymously, as in v1. Esri gives no availability guarantee, and its terms may require an ArcGIS account. If the tiles stop working, the fallback is National Land Survey of Finland orthophotos (WMTS, free API key).

## Sources

- [Bunny range requests FAQ](https://docs.bunny.net/cdn/frequently-asked-questions/range-requests)
- [Bunny support: range requests](https://support.bunny.net/hc/en-us/articles/360020401391-Do-you-support-range-requests)
- [Bunny static site hosting](https://docs.bunny.net/storage/static-site-hosting)
- [Bunny S3 API](https://docs.bunny.net/storage/s3)
- [Bunny storage changelog](https://bunny.net/docs/storage/changelog)
- [Protomaps cloud storage](https://docs.protomaps.com/pmtiles/cloud-storage)
- [Protomaps downloads](https://docs.protomaps.com/basemaps/downloads)
- [pmtiles CLI](https://docs.protomaps.com/pmtiles/cli)
- [WebKit storage policy](https://webkit.org/?p=14403)
- [MDN storage quotas and eviction](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
