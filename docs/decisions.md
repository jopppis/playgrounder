# Design decisions

Why the app is built the way it is, and what to do if that stops working. The 1.0 plan and the map layout plan, both finished, held these until 2026-12-17. Git history has both plans.

## Playgrounds as one GeoJSON file

- The browser loads every playground from one content-hashed GeoJSON file and clusters them with MapLibre. The filters, the visited markers and local edits all depend on data that only the browser has, and clusters baked into PMTiles couldn't count only, say, the unvisited playgrounds.
- `manifest.json`, which is never cached, names the current playground file and base map archives. Everything it names is cached for good, so an update goes live with no purge.
- Revisit this if the data grows past about 100,000 playgrounds or 1 MB compressed, such as on expanding to the Nordic countries. Then serve PMTiles for zoom 10 and above.

## Base map

- Two Protomaps archives, layered in one style that the browser builds with `@protomaps/basemaps`: the world to zoom 8, and Finland with Åland, buffered by about 20 km, to zoom 15. From zoom 9 the world keeps only its land and water, under Finland's layers.
- An archive is never replaced in place, because CDN edges cache byte ranges and mixing two versions corrupts reads.
- The aerial view uses Esri's tiles anonymously, as 0.x did. Esri guarantees nothing, and its terms may ask for an ArcGIS account. If the tiles stop working, use the National Land Survey of Finland's orthophotos (WMTS, with a free API key).

## Dependencies

Keep them few. A dependency must earn its place against a few dozen lines of our own.

- **App:** `preact`, `@preact/signals`, `idb` for IndexedDB, and Phosphor's icons from `@phosphor-icons/core`. Styles are plain CSS, with the browser's `<dialog>`, `popover` and form controls. Strings are a small typed `t()` in `web/src/i18n.ts`, and the service worker is our own.
- **Map:** `maplibre-gl`, `pmtiles` and `@protomaps/basemaps`. They are most of the download, and the 60 KB size budget leaves them out.
- **Tools:** Vite, TypeScript, Biome, Vitest and Playwright for the app. uv, ruff and pytest for `pg`, which uses geopandas and pyarrow.
- **Left out:** `vite-plugin-pwa`, which needs `workbox-build` and so Babel, Rollup and Terser, and `valibot`, as backups are checked by hand.

## Data in the browser

- Visits, ratings and edits live in IndexedDB, and the app asks for persistent storage once there is something to keep.
- Safari can wipe a site's storage after 7 days without use, unless it is added to the Home Screen. The app tells iOS users so, and reminds everyone to back up. The risk stays for iOS users who don't add it.
- Every record carries `updatedAt`, and a deletion leaves a tombstone, so that sync between devices can be added without migrating data.

## Sync between browsers, if it comes

Backups move data today. The options, cheapest first:

1. **A transfer link or QR code.** Visits are integers and dates. Delta-encoded and compressed with `CompressionStream` into a URL fragment, a few hundred fit in one link, and a small set in a QR code. One way only, with nothing to host.
2. **A sync code on Bunny.** A Bunny Edge Script of about 50 lines stores an end-to-end encrypted blob in Bunny Storage under a hash of the code. The browser derives the key from the code, shown as words or a QR code, and devices merge record by record by `updatedAt`. No accounts, nothing readable on the server, and hosted in the EU.

Not remoteStorage or WebDAV, which bring setup and CORS trouble, nor WebRTC, which is too complex.

## Playground data

- The cities' open data comes first where a city publishes it, and OpenStreetMap fills in the rest. `docs/data.md` has the rules and the cities.
- If Overpass stays down, Geofabrik's extract of Finland is the other source.
- People send their edits as a changes file attached to a GitHub issue, through the issue form.
