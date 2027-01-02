# Changelog

The changes in each release of Leikkipuistokartta. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). After 1.0.0, each version is named after the day it was released, in Helsinki: 2026.12.20, then 2026.12.20.2 for that day's second release.

Each pull request adds its changes under Unreleased. Once it is merged, the Release workflow turns Unreleased into a version, commits this file to `main` and publishes the release on GitHub. A merge that adds nothing under Unreleased releases nothing. A correction to a released version needs the same edit to its release on GitHub: until the two agree, the Release workflow fails. RUNBOOK.md, "Releases", has the details.

Versions before 1.0.0 are the 0.x app, which 1.0 replaced. Their changes are in [CHANGELOG.md at v0.27.0](https://github.com/jopppis/playgrounder/blob/v0.27.0/CHANGELOG.md).

## [Unreleased]

## [2027.01.02] - 2027-01-02

### Fixed

- A change to the map that you discarded no longer comes back when you import an older backup.

## [2027.01.01] - 2027-01-01

### Added

- A billing guard, `tools/bunny-guard/`, for a server with systemd. Every 15 minutes it checks the month's bunny.net costs. It closes the pull zones that run an Edge Script when scripting costs over $0.50, and every pull zone when the whole bill is over $1.50.

## [2026.12.21] - 2026-12-21

### Added

- Playgrounds link to their pages on Pienten Suomi (pientensuomi.fi), 128 of them all over Finland. `pg reviews-sync` reads its places from the API its map uses.

### Changed

- The filter on reviews on other sites chooses a site: any site, or one of them, such as Pienten Suomi. A saved filter on reviews keeps any site.

## [2026.12.20.2] - 2026-12-20

### Changed

- `pg cdn-config` also keeps the pull zones' request and bandwidth limits, blocked countries, cache times and log settings, as written in `cdn.py`. It reports a pull zone that has Bunny Shield.
- The site is served from a new pull zone, `playgrounder-production`, without Bunny Shield. Shield bills requests beyond a monthly allowance with no cap, and the old pull zone's Shield couldn't be turned off.

### Fixed

- The map loads all its tiles, icons and images again when it asks for many at once. Each IP address could make only 5 requests a second; now it can make 100.
- `pg cdn-config` exits with 1 for a pull zone with Bunny Shield also when it runs without `--apply` and other settings differ.

## [2026.12.20] - 2026-12-20

### Changed

- Staging (next.leikkipuistokartta.fi) answers only the IP addresses in `STAGING_ALLOWED_IPS`, set in `.env` and applied with `pg cdn-config --apply`.

## [2026.12.17.12] - 2026-12-17

### Added

- A privacy notice, linked from the about page: who runs the site, what stays in the browser, what the server logs, which other services see your IP address, and your rights.

### Changed

- The app's JavaScript budget is 60 KB gzipped, up from 50 KB.

## [2026.12.17.11] - 2026-12-17

### Changed

- Playgrounds' names show on the map from zoom 13, one step further out than before.

## [2026.12.17.10] - 2026-12-17

### Added

- A playground's details link to reviews of it on Pienten Helsinki, Sandis, Tampereen leikkipaikat and Turun seudun leikkipaikat, under "Arviot muilla sivustoilla". 392 playgrounds have at least one. Only the links are kept: the reviews and their ratings stay on the sites. A new filter, "Arvio toisella sivustolla", shows only these playgrounds, and the sources page names the four sites.
- The links to reviews can be changed in edit mode, like a playground's name: "Muokkaa tietoja" lists them, each with a button that removes it, and takes the address of a review on one of the four sites. The changes go to the maintainer in the changes file, as other edits do.
- `pg reviews-sync` links the playgrounds in `data/reviews.parquet` to the reviews on these sites (RUNBOOK, "Sync review links"), and keeps the links people add or remove.
- The changes file is version 2, with `reviews` in the patch: the review links an edit adds and removes. `pg apply-changes` reads both versions.

### Changed

- On a wide screen, the panel shows the name Leikkipuistokartta above the search field.
- `docs/decisions.md` keeps what still matters from the 1.0 plan and the map layout plan: why the app is built as it is, and the fallbacks. Both plans are finished and removed.

## [2026.12.17.9] - 2026-12-17

### Changed

- Kaarina's playgrounds come from the open data that the City of Turku publishes for Turku and Kaarina. 30 OpenStreetMap playgrounds take the city's names and keep their IDs, so visits to them stay, 12 playgrounds are new, and 4 unnamed ones close to them are gone. The sources page credits the data as "Turku ja Kaarina: Turun kaupunki".

## [2026.12.17.8] - 2026-12-17

### Changed

- `pg municipal-sync` gives a new unit in the city's data the OSM playground it matches, within 30 m or by the same name within 200 m. The playground keeps its ID, so visits to it stay on the map. Before, the unit went to review.

## [2026.12.17.7] - 2026-12-17

### Changed

- 15 playgrounds in Ilmajoki have the names on the municipality's list of its playgrounds. 11 had no name, and 4 had another one, such as Kyntäjäntien leikkipuisto, now Apilakenttä.

## [2026.12.17.6] - 2026-12-17

### Fixed

- On a phone, the layers button is level with the search field in the app added to an iPhone's Home Screen too. It sat a little lower.

## [2026.12.17.5] - 2026-12-17

### Changed

- Unnamed OpenStreetMap playgrounds no longer show in municipalities with their own open data, unless you have visited them. In Suodattimet, "Nimettömät leikkipaikat" replaces "Piilota nimettömät": "Näytä aina" shows every unnamed playground and isn't counted as a filter, so "Poista suodattimet" keeps it. "Piilota aina" hides them all. The counts and statistics count the playgrounds this leaves on the map, and the search still finds them all.

## [2026.12.17.4] - 2026-12-17

### Changed

- Playgrounds without a name have smaller markers on the map, and the legend shows one.
- From close in, named playgrounds have their names on the map beside their markers.
- "Unnamed playground" in search results, the list of edits and a playground's details is greyed, so it doesn't read as a name.

## [2026.12.17.3] - 2026-12-17

### Fixed

- On a wide screen, the search field's focus ring shows in full while there are search results, instead of its bottom edge being hidden behind them.

## [2026.12.17.2] - 2026-12-17

### Added

- When a backup is due, a red dot shows on Omat tiedot and on its export button, and the reminder at the top of the sidebar can be closed until the next backup is due.

## [2026.12.17] - 2026-12-17

### Changed

- Helsinki, Espoo, Vantaa, Kauniainen, Turku, Tampere and Oulu also show OSM playgrounds that are more than 200 m from one in the city's own data.
- No two playgrounds from OpenStreetMap are closer than 100 m to each other or to one from a city's data. 612 that were on the map are gone, and visits to them no longer show.
- `pg osm-sync` adds a new OSM playground only more than 200 m from a municipal one, and records a new element within 30 m of one added before it as a tombstone, a double, instead of listing it for review. It also makes an OSM playground within 200 m of a municipal one, or within 100 m of one that comes before it, a tombstone, and these count toward its 5% limit. `pg municipal-sync` applies the same rule to the OSM playgrounds near the cities' new ones.

## [2026.12.16.2] - 2026-12-16

### Changed

- UI overhaul
- The app's JavaScript has a size budget of 50 KB gzipped, up from 40 KB, not counting the map libraries.
- The end-to-end tests also run on a phone-sized screen with touch.

## [2026.12.16] - 2026-12-16

### Changed

- Oulu's playgrounds come from the city's current data: 67 more, 168 in all, where the map had 0.x's copy of 101 from early 2025. `pg municipal-sync` now keeps them up to date with the other cities.

## [2026.12.13.2] - 2026-12-13

### Changed

- The about page shows the version, such as 2026.12.13, linked to its release notes, in place of the commit's date. The commit's hash and its link stay.
- On a push to `main`, CI releases what the changelog lists under Unreleased once the checks pass, then deploys the app with the release's version, also when the push changes nothing in `web/`. A release no longer happens when the checks fail or time out. CI runs on `main` one at a time, instead of a newer push cancelling the run before it.

## [2026.12.13] - 2026-12-13

### Added

- The sidebar's list starts with the playgrounds nearest to the map's centre that pass the filters, 20 to a page.
- The about page gives an address for feedback and security reports. SECURITY.md says how to report a vulnerability.
- A staging site, https://next.leikkipuistokartta.fi, with its own playgrounds and base map. A pull request's `staging` label or its "Deploy to staging" box puts the pull request there, merged with `main`, and the deploy comments on the pull request.
- This changelog. Each merge that adds to it is released on GitHub, as a version named after the day.

### Changed

- A playground's buttons to edit its details and move it show only while "Edit mode", at the end of its details, is ticked.
- The sources and licences moved from the about page to a page of their own.
- Playgrounds cluster only when their markers would nearly touch.
- Lists show only the stars the user gave, with no empty ones.
- The menu button shows only its icon. It no longer counts the playgrounds that the filters leave on the map.
- Exported files are named `leikkipuistokartta-backup-YYYY-MM-DD.json` and `leikkipuistokartta-changes-YYYY-MM-DD.json`. Files with the old names still import.
- The three deploys are named alike: the workflows Deploy app, Deploy playgrounds and Deploy base map, and the commands `pg deploy-app`, `pg deploy-playgrounds` and `pg deploy-basemap`. Each command takes `--staging` and `--dry-run`.
- The app needs Node 26 to build.

### Fixed

- Escape closes the sidebar from its home page on a wide screen too.
- Tapping a map control twice quickly no longer zooms the page in Safari on iOS.
- The nearest list keeps its page while the map follows the user's location, until the map's centre has moved 500 m.

### Security

- Names in a changes file are tidied like names from OpenStreetMap, and `pg` escapes the names it prints. A name in a changes file can no longer move the terminal's cursor or print made-up changes while the file is reviewed.
- The app is built in a job without secrets, and npm runs no install scripts. Packages that run in the build or ship in the app are updated by hand, not merged by Renovate.

## [1.0.0] - 2026-12-11

A rewrite, which replaced the 0.x app at https://leikkipuistokartta.fi.

### Changed

- There is no backend: the app, the playgrounds and the base map are static files on bunny.net.
- Visits, ratings, notes and edits stay in the browser's IndexedDB. A backup file exports them, and an import shows what it would merge first.
- The base map is vector tiles from Protomaps, hosted with the site: Finland up to zoom 15, and the rest of the world up to zoom 8. The aerial view stays.
- A new UI in Finnish and English: the map on one page, and everything else in a sidebar, or on a phone a sheet below the map.
- The master playground data is GeoParquet in `data/`, in git. `pg` builds, checks and deploys it.

### Added

- Search by name and municipality, filters that are saved, and statistics per municipality and per year.
- A playground's visit dates, a rating from 1 to 5, a note, and directions in the device's map app, Google Maps or OpenStreetMap.
- Edits in the browser: move, rename, add or delete a playground, then export the changes as a file to send through an issue form.
- The map view and the open playground in the URL.
- The app installs on a phone and works offline.
- `pg osm-sync` and `pg municipal-sync` update the playgrounds from OpenStreetMap and the cities' open data.

### Removed

- Accounts and sign-in, and public ratings.
- The OpenStreetMap and Carto raster base maps, which the vector base map replaces.
