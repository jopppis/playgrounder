# Changelog

The changes in each release of Leikkipuistokartta. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). After 1.0.0, each version is named after the day it was released, in Helsinki: 2026.12.20, then 2026.12.20.2 for that day's second release.

Each pull request adds its changes under Unreleased. Once it is merged, the Release workflow turns Unreleased into a version, commits this file to `main` and publishes the release on GitHub. A merge that adds nothing under Unreleased releases nothing. A correction to a released version needs the same edit to its release on GitHub: until the two agree, the Release workflow fails. RUNBOOK.md, "Releases", has the details.

Versions before 1.0.0 are the 0.x app, which 1.0 replaced. Their changes are in [CHANGELOG.md at v0.27.0](https://github.com/jopppis/playgrounder/blob/v0.27.0/CHANGELOG.md).

## [Unreleased]

### Added

- On a wide screen the chevron at the end of the search field collapses the panel to the field, and ☰ there opens it again. The app remembers the choice.
- A badge on Suodattimet counts the filters that are on.
- Lähimmät leikkipaikat is a shortcut on home.
- A playground's map app button opens it in the chosen map app, such as "Näytä Google Mapsissa". Its menu lists the device's map apps, and the app remembers the choice.

### Changed

- The app has the layout of a map app. The map fills the screen, with the search field on it.
  - On a phone, one sheet at the bottom holds home, a page, the search results or a playground. Drag it, or close it with Sulje, and ☰ in the search field opens it again. The map's centre and its buttons stay above the sheet.
  - On a wide screen, a panel at the map's top left holds them. A page or a playground grows it to full height, and the map's centre moves beside it.
- Home shows the progress in the municipality at the map's centre and five shortcuts: Lähimmät, Suodattimet, Tilastot, Omat tiedot and Valikko. Valikko lists the other pages and the other language.
- Typing in the search field opens the panel for the results, and clearing it closes the panel again if typing opened it.
- While a playground is being added, moved or edited, typing in the search field first asks whether to discard the form.
- The Suodattimet page has all the filters, the visits filter and "Piilota nimettömät" included.
- A playground's visit is a button, "Merkitse käydyksi", which reads "Vierailtu" once visited. Its days, note, source and edit mode are under Kaikki tiedot, closed at first.
- One map app button replaces a playground's three map links.
- A layers button with a menu of thumbnails replaces the Kartta / Ilmakuva switch.
- The icons are Phosphor's, in place of Lucide's. Export's arrow points out of its tray, and import's into it.
- The app's JavaScript has a size budget of 50 KB gzipped, up from 40 KB, not counting the map libraries.
- The end-to-end tests also run on a phone-sized screen with touch.

### Removed

- The blue bar at the top of the panels, and the menu button on the map.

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
