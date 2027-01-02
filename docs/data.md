# Data

The master data lives in `data/`. The playgrounds and municipalities are GeoParquet 1.1: WKB geometry in longitude/latitude (OGC:CRS84), zstd compression. The review links are plain Parquet, also with zstd. `tools/src/pgtools/schema.py` defines the schema and is the only code that reads or writes the files.

- Writes are deterministic. The same rows always give the same bytes, so git only records real changes.
- Rows are sorted by their key.
- `uv run pg validate` checks all three files. CI runs it whenever `data/` or `tools/` changes.
- `uv run pg dump FILE` prints a file as text, one line per row. Set it up as git's diff driver once per clone, from the repo root, and `git diff` then shows changes row by row:

  ```sh
  git config diff.parquet.textconv "uv run --quiet pg dump"
  git config diff.parquet.cachetextconv true
  ```

## `data/playgrounds.parquet`

One row per playground, including deleted and excluded ones.

| column          | type                     | notes |
| --------------- | ------------------------ | ----- |
| `id`            | int64                    | Stable and never reused. See [IDs](#ids). |
| `geometry`      | Point                    | Rounded to 7 decimals (about 1 cm). For an OSM area, its centroid. |
| `name`          | string, nullable         | Tidied by `schema.tidy_name`: single spaces and none around it, no control or format characters such as escape codes or text direction marks, and at most 120 characters, as in the app. Null when the playground has no name. |
| `source`        | `osm`, `municipality` or `manual` | Where the playground came from. |
| `source_ref`    | string, nullable         | The playground's ID in its source. See [Source references](#source-references). |
| `supervised`    | bool, nullable           | Whether there is supervised play (*ohjattu leikkipuistotoiminta*). Null means unknown. |
| `manual_fields` | list of strings          | Fields a person set: any of `name`, `geometry`, `supervised`. OSM sync doesn't change these. Sorted. |
| `status`        | `active`, `excluded` or `deleted` | A deleted row is a tombstone. See [Excluded playgrounds](#excluded-playgrounds). |
| `rev`           | int32                    | Starts at 1 and goes up by one with each change. Browser edits record the `rev` they started from, which shows when two edits conflict. |
| `updated_at`    | timestamp (ms, UTC)      | When the row last changed. |

### IDs

- `pg` assigns new IDs in sequence, from 1 up, below 1,000,000,000.
- Playgrounds added in the browser get a random ID from 1,000,000,000 to 9,999,999,999. Merging them keeps that ID, so visits to them survive.
- An ID is never reused. Deleting a playground sets `status` to `deleted` and keeps the row.

### Tombstones

A deleted row stays in the file:

- so its ID is never reused;
- so OSM sync recognises the element by its `source_ref` and doesn't add it back.

`pg build` leaves tombstones out of the published file.

### Excluded playgrounds

The map shows playgrounds anyone may use for free. An OSM playground is `excluded` when its tags say otherwise, when any of these holds:

- its `access` is `private`, `customers`, `no`, `residents`, `students` or `permit`. `permissive`, `yes`, other values and no tag at all keep it on the map;
- it is indoors: `indoor` is set to anything but `no`, or `location=indoor`;
- it charges a fee: `fee=yes`.

`left_out` in `tools/src/pgtools/osm.py` holds the rule. Only `osm` rows can be excluded.

- Unlike a tombstone, an excluded row isn't final. It stays in the file so that OSM sync recognises the element, and it becomes `active` again when the element's tags no longer match the rule.
- `pg build` leaves excluded rows out of the published file, and `pg apply-changes` doesn't apply a change to one.
- The statuses so far come from the tags in the raw OSM files at tag `v0.27.0`, which `pg import-legacy` reads. Of the 5,582 active OSM records, 653 are excluded.
- OSM sync doesn't add a new element that the rule leaves out. If its tags change, a later sync adds it.

### OSM sync

`uv run pg osm-sync` brings the `osm` rows up to date with OpenStreetMap. It asks Overpass (overpass-api.de) for every `leisure=playground` in Finland in one request. A node's point is its own, a way's is its centroid in ETRS-TM35FIN, as 0.x computed it, and a relation's is the centre of its bounds.

- **Found elements:** a row whose `source_ref` names an element takes the element's name, and its point if it moved 5 m or more, unless `manual_fields` lists the field. The name is the `name:fi` tag, or `name` where there is none. 0.x read only `name`, which in a Swedish-speaking municipality is often the Swedish one. The row's status follows the rule above, `active` or `excluded`. Tombstones stay as they are.
- **Gone elements:** a row whose element is gone from OSM becomes a tombstone, unless the playground was mapped again, for example as an area in place of a node. That shows as one new element within 30 m of the row and of no other row whose element is gone. The row then takes that element's `source_ref` and keeps its ID, so visits to it stay.
- **New elements** become `active` rows with new IDs, except:
  - those within 200 m of a `municipality` row of any status, named or not. The city's data comes first, also when it says a playground is gone;
  - those the rule leaves out;
  - those within 30 m of a row of any status. These are listed for review. `--add REF` adds one anyway, and `--ignore REF` records it as a tombstone, so that it isn't listed again;
  - those within 30 m only of new elements added before them. Each is likely the same playground mapped twice, so it becomes a tombstone, which the report lists as a double.

  Named elements go first, then nodes, ways and relations, each by ID.
- **Spacing:** no active `osm` row is within 200 m of a `municipality` row of any status, and no two active playgrounds are closer than 100 m, unless both are `municipality` or `manual` rows. Once the rules above have run, an active `osm` row within 200 m of a `municipality` row, or within 100 m of an active playground that comes before it, becomes a tombstone. `municipality` and `manual` rows, and the elements named in `--add` that were added, come first and always stay. Then named rows, then older IDs. A tombstone is final, so a playground removed this way doesn't come back, and visits to it leave the map. Those that were on the map count toward the 5% limit below. Municipal data sync applies the same rule once it has run, so a new city row clears the OSM rows near it.
- A row that changes gets `rev` one higher and the sync's time as `updated_at`.
- **Nothing is written** if more than 5% of the active `osm` rows would go, as tombstones or excluded, because a partial Overpass response looks like that. `--allow-removals` lifts the limit. Nor is anything written if Overpass says it cut the result short, or if the result fails `pg validate`.

It writes `build/osm/report.md`, which lists the changes, and keeps the Overpass response as `build/osm/overpass.json`. `--from FILE` reads a saved response instead of asking Overpass again.

### Municipal data sync

`uv run pg municipal-sync` brings the `municipality` rows up to date with the cities' open data. In Helsinki, Espoo, Vantaa, Kauniainen, Turku, Kaarina, Tampere and Oulu, the playgrounds come first from the cities. OSM sync adds OSM playgrounds there only more than 200 m from the cities' rows. It reads each dataset whole:

| dataset | where | notes |
| ------- | ----- | ----- |
| `hel` | The service register's REST API, `https://www.hel.fi/palvelukarttaws/rest/v4/unit/?ontologytree=<node>` | Node 68, *Leikkipuistot*, has two children: 69 for playgrounds with supervised play (*Ohjattu leikkipuistotoiminta*) and 70 for the others (*Leikkipaikat (ei ohjattua toimintaa)*). The unit's `name_fi`, `longitude` and `latitude`. The register places a staffed playground park at its building's address, often 50–200 m from the middle of the yard. |
| `tku` | Turku's OGC API, `https://turku.asiointi.fi/trimbleogcapi/`, collection `GIS:Leikkipaikat`, 100 features a page. avoindata.suomi.fi names `opaskartta.turku.fi`, which redirects there. | Turku's and Kaarina's playgrounds. `Leikkipaikkanimi` |
| `tre` | Tampere's WFS, layer `locus:Leikkipaikat_t_RpaParkPart_Point_gsview`, in EPSG:3878 | The name is made from the park's name and code as 0.x made it: `837IHAISTENPUISTO 2582-005` gives `Ihaistenpuisto`. A playground whose `toimenpide` is *Uusi rakennettava leikkipaikka* isn't built yet, and isn't added. |
| `oulu` | Oulu's WFS, `https://e-kartta.ouka.fi/TeklaOgcWebOpen/WFS.ashx`, layer `gis:Leikkipaikat`, in EPSG:3067. It serves only GML, and 100 features unless the request sets `maxFeatures`. | The name is made from `Tunnus` as 0.x made it, with a capital after a hyphen: `564 MERI-TOPPILAN KESKUSLEIKKIPUISTO` gives `Meri-Toppilan keskusleikkipuisto`. A renamed playground gets a new `Tunnus`, which the new-ID rule below catches. |

For each dataset's rows:

- **Found units:** a row whose `source_ref` names a unit takes the unit's name, its point if it moved 5 m or more, and in the `hel` data whether there is supervised play, unless `manual_fields` lists the field. A unit without a point leaves the row's point as it is. Tombstones stay as they are.
- **Gone units:** a row whose unit is gone from the dataset becomes a tombstone, unless the city gave the playground a new ID. That shows as one new unit of the same dataset within 30 m of the row and of no other row whose unit is gone. The row then takes the new unit's `source_ref` and keeps its ID, so visits to it stay.
- **OSM playgrounds the data matches:** a new unit takes over the active `osm` row it matches. The row becomes a `municipality` row with the unit's `source_ref`, name, point and, in the `hel` data, supervised play, unless `manual_fields` lists the field, and it keeps its ID, so visits to it stay. A unit matches the one row within 30 m of it, when that is an active `osm` row within 30 m of no other new unit. A unit with no row within 30 m matches the one active `osm` row within 200 m with the same name, ignoring case, when no other new unit with that name is within 200 m of the row. Rows here are `municipality` and `manual` rows of any status, and active `osm` rows. The other `osm` rows within 200 m of a `municipality` row become tombstones, as the spacing rule of OSM sync says.
- **New units** become `active` rows with new IDs, except:
  - those outside the dataset's cities;
  - those not built yet, and those without a point;
  - those within 30 m of a row of any status, or of a new unit added before them. These are listed for review. `--add REF` adds one anyway, and `--ignore REF` records it as a tombstone, so that it isn't listed again.
- A row that changes gets `rev` one higher and the sync's time as `updated_at`.
- **Nothing is written** if more than 5% of a dataset's active rows would go, because a broken response looks like that. `--allow-removals` lifts the limit. Nor is anything written if a dataset can't be read, is empty or lists a unit twice, or if the result fails `pg validate`.

It writes `build/municipal/report.md`, which lists the changes, and keeps what it read as `build/municipal/units.json`. `--from FILE` reads that file instead of asking the cities again.

### Source references

| source         | `source_ref`                     | example                     |
| -------------- | -------------------------------- | --------------------------- |
| `osm`          | `osm:<node, way or relation>/<id>` | `osm:way/131511488`       |
| `municipality` | `<dataset>:<id in the dataset>`  | `hel:20268`                 |
| `manual`       | none                             |                             |

| prefix | dataset | ID |
| ------ | ------- | -- |
| `hel`  | Helsinki region service register (TPR), behind the service map palvelukartta.hel.fi: Helsinki, Espoo, Vantaa and Kauniainen | the unit's `id`. 0.x's copy came from a map layer with IDs of its own, and its `PKS_ID` is the unit's. |
| `tku`  | Turku and Kaarina playgrounds (`GIS:Leikkipaikat`) | `Id` |
| `tre`  | Tampere playgrounds (`locus:Leikkipaikat_t_RpaParkPart_Point_gsview`) | `ID` |
| `oulu` | Oulu playgrounds (`gis:Leikkipaikat`) | `Tunnus`, which is unique in that dataset |

`pg municipal-sync` keeps all four up to date. 0.x's raw files are in git at tag `v0.27.0`, under `data/playgrounds/`.

### Rules

`pg validate` checks these:

- IDs are positive and unique, and the rows are sorted by ID.
- A `source_ref` is unique across all rows, including tombstones. It is required for `osm` and `municipality` and has the format above. `manual` rows have none.
- `source`, `status` and `manual_fields` only hold the values listed above.
- Every point is inside Finland's bounding box (19.0–31.6° E, 59.3–70.1° N).
- Only `osm` rows are `excluded`.
- Every active playground is in a Finnish municipality, or within 2 km of one. The boundaries are coarse along the coast, so piers and shore parks can fall just outside.
- No two active playgrounds are within 5 m of each other.

## `data/reviews.parquet`

Links to reviews of playgrounds on other sites, one row per review. Only the links are kept: the reviews and their ratings belong to the sites, which publish them without an open licence. Plain Parquet, without geometry, sorted by `url`.

| column          | type    | notes |
| --------------- | ------- | ----- |
| `url`           | string  | The review's page. Unique. |
| `site`          | string  | `pientenhelsinki`, `pientensuomi`, `sandis`, `tampereenleikkipaikat` or `turunseudunleikkipaikat`. |
| `playground_id` | int64, nullable | The playground it reviews. Null when a person unlinked the review: it's about no playground on the map, or about another than the sync thought. |
| `title`         | string, nullable | The review's title on the site, for reports and diffs. Null for a review a person added that no sync has read yet. |
| `manual`        | bool    | A person paired or unlinked the review, in the app or with `pg reviews-sync --add`. `pg reviews-sync` keeps what they chose. |

### Review sync

`uv run pg reviews-sync` brings the links up to date with the sites. It reads each site's list of reviews:

| site | where | notes |
| ---- | ----- | ----- |
| `tampereenleikkipaikat` | tampereenleikkipaikat.fi's front page, which lists every reviewed place with a point | Tampere and the municipalities around it. Only the places of type *Yleinen leikkipuisto* are linked, not schools or daycare centres. |
| `turunseudunleikkipaikat` | The JSON-LD on turunseudunleikkipaikat.fi/leikkipaikat/, which lists every place with a point. Only reviewed places have a page. | Turku and the municipalities around it. Only playgrounds and traffic parks are linked. |
| `pientenhelsinki` | The category *Leikkipuistot ja leikkipaikat* on pientenhelsinki.fi, a page at a time | Posts without a point, some of them about playgrounds in general. |
| `pientensuomi` | The places on pientensuomi.fi's map, all at once, from `/api/destinations?map=1`, which answers GeoJSON | All of Finland, with a few places in Estonia and Sweden. Pienten Suomi lists places for families of every kind, with a point and a category. Only the published places in the category `leikkipaikat` are linked. Their pages are `/kohde/<slug>`. |
| `sandis` | sandis.co's sitemap of places, the points from its map's Astro action `browse.getPois` (answered in the devalue format), and each candidate's page | All of Finland. Sandis lists places of every kind, and has no category for playgrounds, so only the places whose address has *leikki*, *puisto*, *kentta* or *park* are read, but not zoos, amusement parks or water parks. Only those with at least one family's review are linked: most say *Ei vielä arvioita*. The pages are read half a second apart, about 400 of them. |

- **Pairs made by hand** stay while the playground isn't a tombstone, even when no site's list has the review, as for a page in another category. The report lists those under "Kept by hand", to check now and then. `--add URL=ID` makes a pair, and so does an edit in the app.
- **Reviews unlinked by hand** stay unlinked. An edit in the app that removes a link does that, and `--add` links the review again.
- **A review with a point** links the nearest active playground within 60 m, or, with none there, the one active playground within 200 m with the same name, ignoring case, spaces and punctuation.
- **A review without a point** links the one active playground in Helsinki, Espoo, Vantaa or Kauniainen with the same name. Names that differ, such as *Loviisanpuiston leikkipaikka* and *Leikkipaikka Loviisanpuisto*, are paired by hand.
- **A playground gets at most one link from each site.** A pair made by hand comes first, then the nearer review. The others are listed in the report.
- **A link goes** when its review is gone from the site, or when its playground is no longer active and no other playground matches.
- **Nothing is written** if a site lists no reviews, or if more than 20% of a site's links would go, because a changed page looks like that. `--allow-removals` lifts the limit.

It writes `build/reviews/report.md`, which lists the reviews it couldn't link with the playground nearest to each, and keeps what it read as `build/reviews/entries.json`. `--from FILE` reads that file instead of asking the sites again.

`pg validate` checks that each URL is listed once and is on its site as stored, that each `playground_id` is in `playgrounds.parquet`, and that only `manual` rows have no playground or no title. A link to a playground that is no longer active is allowed, so that OSM and municipal sync needn't change this file. `pg build` leaves such a link out, and the next review sync removes it.

## `data/municipalities.parquet`

Finland's municipalities, one row each.

| column     | type                  | notes |
| ---------- | --------------------- | ----- |
| `code`     | string                | Statistics Finland's three-digit code, such as `091`. |
| `name_fi`  | string                | Finnish name. |
| `name_sv`  | string                | Swedish name. Same as the Finnish one for most municipalities. |
| `geometry` | Polygon or MultiPolygon | |

The file's metadata records the boundaries' year and source.

## Sources and licences

| data | source | licence |
| ---- | ------ | ------- |
| OSM playgrounds | © OpenStreetMap contributors | ODbL 1.0 |
| `hel` | Helsinki, Espoo, Vantaa and Kauniainen, service map; maintained by Helsingin kaupunginkanslia | CC BY 4.0 (avoindata.suomi.fi, "Pääkaupunkiseudun Palvelukartan rajapinnat", checked 2026-12-11) |
| `tku` | Turun kaupunki, for Turku and Kaarina | CC BY 4.0 (avoindata.suomi.fi, "Turun ja Kaarinan leikkipaikat", checked 2026-12-17) |
| `tre` | Tampereen kaupunki | CC BY 4.0 (data.tampere.fi, checked 2026-12-08) |
| `oulu` | Oulun kaupunki | CC BY 4.0 (avoindata.suomi.fi, Oulu's datasets from the same WFS service, checked 2026-12-11) |
| Municipal boundaries | Tilastokeskus (Statistics Finland) | CC BY 4.0 (Statistics Finland's terms for its open data, stat.fi, checked 2026-12-10) |
| Base map | © OpenStreetMap contributors, through Protomaps' daily builds. Natural Earth at low zoom levels. | ODbL 1.0. Natural Earth is public domain. |
| Base map fonts | Noto Sans, from protomaps/basemaps-assets | SIL Open Font License 1.1 (`fonts/OFL.txt` in `/basemap/<commit>/`) |
| Base map icons | protomaps/basemaps-assets, derived from tangrams/icons | MIT |

The review links in `data/reviews.parquet` point to pages of Pienten Helsinki, Sandis, Tampereen leikkipaikat and Turun seudun leikkipaikat. Their content is theirs, and none of it is copied: the app links to the pages, and the sources page names the sites.

CC BY 4.0 requires credit, and none of the datasets asks for particular wording. The sidebar's about page credits all of these (`web/src/sidebar/about.tsx`). Oulu has no dataset page of its own for playgrounds. Its other datasets from the same WFS service, such as "Oulun kaupungin kalastusalueet", which 0.x's notes pointed to, are CC BY 4.0.

## Published files

`pg build` writes these to `build/data/` at the repo root, and `pg deploy-playgrounds` builds and uploads them to `/data/` on Bunny. The same master data always gives the same bytes.

### `/data/manifest.json`

```json
{
  "format": 1,
  "playgrounds": {
    "url": "/data/playgrounds.5abf3e964458.json",
    "count": 6688,
    "updatedAt": "2026-06-21T06:58:24Z"
  },
  "basemap": {
    "date": "2026-12-08",
    "version": "4.15.2",
    "world": "/tiles/world-20261208.pmtiles",
    "finland": "/tiles/fi-20261208.pmtiles",
    "glyphs": "/basemap/028c18f713ba/fonts/{fontstack}/{range}.pbf",
    "sprite": "/basemap/028c18f713ba/sprites/v4"
  }
}
```

- The app loads it first. It is never cached.
- `pg deploy-playgrounds` replaces the `playgrounds` entry and `pg deploy-basemap` the `basemap` entry. Each keeps the other's.
- `format` goes up only for a change that older app versions can't read.
- `updatedAt` is the newest `updated_at` in the master data, so the manifest changes only when the data does.

The `basemap` entry:

| key       | notes |
| --------- | ----- |
| `date`    | The Protomaps daily build the archives were cut from. Its OpenStreetMap data is from that morning. |
| `version` | The build's tile schema version. Its major version must match what `@protomaps/basemaps` in `web/` draws. |
| `world`   | The whole planet, zoom 0 to 8. |
| `finland` | Finland and Åland widened by 20 km, zoom 0 to 15. The style draws it from zoom 9 up. |
| `glyphs`  | The style's `glyphs` URL template. |
| `sprite`  | The sprite folder. The app adds a flavour, such as `/light`. |

### `/tiles/` and `/basemap/`

- `/tiles/<name>-<YYYYMMDD>.pmtiles`: the base map archives, read with HTTP range requests. A stored archive is never replaced, because CDN edges cache byte ranges and mixing two versions corrupts reads. `pg deploy-basemap` deletes archives older than 30 days that the manifest doesn't name.
- `/basemap/<commit>/`: the fonts (`fonts/`) and sprites (`sprites/v4/`) of [protomaps/basemaps-assets](https://github.com/protomaps/basemaps-assets) at that commit, the first 12 characters of `ASSETS_COMMIT` in `tools/src/pgtools/deploy_basemap.py`. A new commit goes to a new folder. Old folders are not deleted.

All of them are cached forever (`pg cdn-config`).

### `/data/playgrounds.<hash>.json`

A GeoJSON FeatureCollection of the active playgrounds. `<hash>` is the start of the content's SHA-256, so the file is cached forever.

Each feature has the master `id` at its top level, a Point with 6-decimal coordinates (about 10 cm) and these properties:

| property       | notes |
| -------------- | ----- |
| `name`         | Left out when the playground has no name. |
| `municipality` | Its code, a key into `municipalities`. The municipality the point is in, or the nearest one for a point just outside. |
| `source`       | `osm`, `municipality` or `manual`. |
| `supervised`   | Left out when unknown. |
| `rev`          | The master `rev`. Local edits compare it with their `baseRev`. |
| `reviews`      | Links to reviews on other sites, as `[{ "site", "url" }]`, sorted by site. Left out when there are none. |

The collection also has a `municipalities` member, which GeoJSON allows. It maps every municipality's code to `{ "fi", "sv", "bbox" }`, where `bbox` is `[west, south, east, north]` with 4 decimals.

On 2026-12-08 the file was 1,120 KB, and Bunny served it brotli-compressed at 135 KB.

## Backup file

The app exports a user's own data as `leikkipuistokartta-backup-YYYY-MM-DD.json` and imports it again. `pg import-legacy --backup` writes the same format from the owner's 0.x visits. The file name uses the site's name, and `format` uses the project's.

```json
{
  "format": "playgrounder-backup",
  "version": 1,
  "exportedAt": "2026-12-08T06:34:16.086Z",
  "visits": [
    {
      "playgroundId": 9,
      "dates": ["2025-02-24"],
      "rating": 4,
      "note": "Hyvä hiekkalaatikko",
      "updatedAt": "2025-03-17T05:15:14.673Z"
    }
  ],
  "edits": [],
  "settings": {}
}
```

- Times are ISO 8601 in UTC with milliseconds.
- `visits` are sorted by `playgroundId`.
- `dates` are the days of the visits in Finnish time, sorted, without repeats. A visit has at least one: the app removes the last day only with the visit.
- `rating` (1–5) and `note` are left out when not set. The app trims the note and keeps it to 1,000 characters.
- A removed visit stays as a tombstone, `{ "playgroundId": 9, "dates": [], "updatedAt": "…", "deleted": true }`, so a merge removes it from the other copy too.
- `edits` holds the user's changes to the playgrounds, sorted by `playgroundId`, as described in [Edits](#edits), with the tombstones of discarded ones.
- `settings` is empty. The filters, the base map, the map view and the language belong to the browser, and import leaves them as they are.
- `version` goes up only for a change that older versions of the app can't read. The app refuses a file with a newer version and asks the user to reload the page.

Import (`web/src/store/backup.ts`):

- Checks the whole file first. Anything wrong, such as a day that doesn't exist, a rating of 6 or an edit with an unknown `op`, refuses all of it, so an import never takes part of a damaged file. Members it doesn't know are ignored, also in a patch.
- Stores the visits as the app writes them: times in the format above, dates sorted without repeats, notes trimmed and cut. A file that lists a playground twice keeps the newer record.
- Shows what would change before it does: new visits, updated ones, removed ones, the ones this browser has newer, and the ones this browser removed later, which stay removed.
- Writes only the records that change, so importing the same file again writes nothing.
- Merges record by record and keeps the one with the newer `updatedAt`. It compares with the stored record, which another tab may have changed. Edits work the same way, except that edits the published playgrounds have caught up with are left out.
- Into a browser with no visits of its own, it sets `lastBackupAt` to the file's `exportedAt` (or to now, if that is later), because the file then holds everything the browser does.

## Browser storage

The app keeps the user's own data in the browser's IndexedDB, in a database called `playgrounder`. `web/src/store/db.ts` defines it.

| store      | key              | records |
| ---------- | ---------------- | ------- |
| `visits`   | `playgroundId`   | One per playground, as in the backup file, tombstones included. |
| `edits`    | `playgroundId`   | One per playground: the user's changes to it, as in [Edits](#edits), tombstones included. Version 1 of the database keyed them by an `id` of their own. Nothing stored edits before version 2 replaced the store. |
| `settings` | the setting's name | `base` (`map` or `aerial`), `view` (`{ zoom, lat, lon }`, the last map view), `filters` (the map's filters, see `web/src/sidebar/filters.ts`), `lastBackupAt` (when the user last exported a backup), `language` (`fi` or `en`, once the user has chosen one; until then the app follows the browser) and `installHintHidden` (`true` once the user has hidden the hint to add the app to the Home Screen of an iPhone or iPad). |

- Every change to the schema is a migration added to the end of `MIGRATIONS`, which takes the database up one version. A migration that has shipped is never changed, because browsers that ran it don't run it again.
- When a newer version of the app needs to migrate, tabs running an older one close the database and reload.
- A change to a visit reads the stored record and writes it back in one transaction, so a tab that hasn't loaded the record, or loaded it before another tab changed it, doesn't overwrite it. Each change also goes to the app's other open tabs.
- A change to a playground replaces its whole edit, made from what the tab shows. Edits go to the other tabs over a channel of their own.
- "Poista tiedot" in the sidebar deletes the visits, tombstones included, the edits and `lastBackupAt`. The other settings stay. Other open tabs forget them too, over a channel of their own, so that none stores a visit again with its next change.

The service worker (`web/sw/sw.ts`) keeps copies of public files in the browser's Cache API, so the app opens offline. The `app` cache holds the page and the build's assets, and the `data` cache holds `manifest.json` and the playground file it names. They hold none of the user's data.

## Edits

The user can add, move, change and delete playgrounds in the app. The changes show only in that browser, which keeps them in the `edits` store and in backups, until the user exports them as a [changes file](#changes-file) and the maintainer merges it. `web/src/store/edits.ts` defines them.

A playground has at most one edit, which holds all of the user's changes to it:

```json
{
  "playgroundId": 42,
  "op": "update",
  "baseRev": 3,
  "patch": {
    "geometry": { "type": "Point", "coordinates": [24.930512, 60.170204] },
    "name": "Leikkipuisto Tähti"
  },
  "updatedAt": "2026-12-09T09:00:00.000Z"
}
```

| key            | notes |
| -------------- | ----- |
| `playgroundId` | The playground's ID. An added playground has a new ID of 1,000,000,000 or more. |
| `op`           | `add`, `update` or `delete`. A move is an update of `geometry`. |
| `baseRev`      | The playground's `rev` when the edit was made, or 0 for an added one. A later change to the edit takes the `rev` the browser has then. |
| `patch`        | The fields the edit sets, named as the columns: `geometry` (a GeoJSON Point with 6 decimals), `name` and `supervised`, and `reviews`, the links to [reviews on other sites](#datareviewsparquet) that the edit adds and removes, as `{ "add": [...], "remove": [...] }`, each a sorted list of addresses, not both empty. An update holds only the fields that differ from the published playground, and null removes a name or the supervised state. `reviews` holds only the difference, so a link the review sync adds while the edit waits stays. An add holds `geometry` and any of the others that are set. A delete holds none. |
| `updatedAt`    | When the edit last changed. |

- Changing a playground back to how it is published discards its edit. Deleting an added playground discards its add.
- A discarded edit stays as a tombstone, `{ "playgroundId": 42, "op": "update", "baseRev": 3, "patch": {}, "updatedAt": "…", "deleted": true }`, so a merge discards it from the other copy too. It is never settled, and the app doesn't show it, though Omat tiedot still offers to delete the data when tombstones are all there is. Versions of the app from before tombstones read it in a backup as an update that changes nothing, and skip it.
- An edit is settled once the published playgrounds have caught up with it: an added playground is in them, and a changed or deleted one is gone from them or has a `rev` above the edit's `baseRev`. The app then deletes the edit. A higher `rev` means that the edit was merged, or that another change got there first, which `pg apply-changes` would report as a conflict. Either way the edit is done, so an edit nobody exported is lost when its playground changes.
- Until `pg build` places an added playground, the app gives it the municipality of the nearest playground.
- A review's address is stored as `schema.review_url` and the app's `reviewLink` write it: on one of the four review sites, https, the site's own host with or without `www`, no query or fragment, a trailing slash on the sites whose addresses have one and none on the others, and the path percent-encoded as browsers do, with upper-case hex. `fixtures/review-urls.json` holds the cases both run, and `pg reviews-sync` compares the sites' addresses in this form too, so a pasted link matches the one a site lists. The form refuses any other address.

## Changes file

The app exports the pending edits as `leikkipuistokartta-changes-YYYY-MM-DD.json`, the input of `pg apply-changes`. It is a GeoJSON FeatureCollection, so it opens in QGIS or geojson.io. The extension is `.json` because GitHub issues take `.json` attachments but not `.geojson` ones.

Users send the file by attaching it to a new issue in the [GitHub repository](https://github.com/jopppis/playgrounder/issues). The app links to the issue form for changes files, `.github/ISSUE_TEMPLATE/changes.yml`, which says where to attach the file and labels the issue `changes`.

```json
{
  "type": "FeatureCollection",
  "format": "playgrounder-changes",
  "version": 2,
  "exportedAt": "2026-12-09T10:00:00.000Z",
  "features": [
    {
      "type": "Feature",
      "id": 42,
      "geometry": { "type": "Point", "coordinates": [24.930512, 60.170204] },
      "properties": {
        "op": "update",
        "baseRev": 3,
        "patch": { "geometry": { "type": "Point", "coordinates": [24.930512, 60.170204] } },
        "updatedAt": "2026-12-09T09:00:00.000Z"
      }
    }
  ]
}
```

- One feature per edit, sorted by `id`, the playground's ID. Its `properties` are the [edit](#edits) without `playgroundId`.
- `geometry` is where the playground is after the change: the patch's for an add or a move, and the published one otherwise.
- `version` goes up only for a change that older versions of `pg apply-changes` can't read. Version 2 added `reviews` to the patch. `pg apply-changes` reads versions 1 and 2.
- `fixtures/changes/` holds cases that both the app and `pg apply-changes` run, so both apply a file the same way. Its README describes them.

`pg apply-changes FILE` merges the file into `data/playgrounds.parquet` (the RUNBOOK has the procedure):

- An update or a delete applies only while the playground's `rev` is still the feature's `baseRev`. Otherwise the playground changed after the user's edit, and the change is listed as a conflict and not applied. A change to a missing, deleted or excluded playground isn't applied either.
- An update sets the fields in its patch. A delete sets `status` to `deleted`.
- An add becomes a `manual` playground with `rev` 1. It keeps its ID, which must be 1,000,000,000 or more. A feature without an `id` takes the next ID after the highest below 1,000,000,000, so a file written by hand can add a playground. An ID already in the data isn't applied: the file was probably applied before.
- Each applied change raises `rev` by one and sets `updated_at`. The fields its patch sets are added to `manual_fields`, except `reviews`, which isn't a column of the playground.
- `reviews` adds and removes the playground's links in `data/reviews.parquet`, with `manual` set. A link it adds that was on another playground moves. One it removes stays in the file without a playground, so that the review sync doesn't link it again, unless it's on another playground by now, where it stays. The links it doesn't name stay as they are: review links don't raise a playground's `rev`, so the review sync can have added one after the user's edit. The dry run lists each link added (`+`) or removed (`-`).
- It refuses the whole file if any feature is malformed, such as a patch `geometry` that isn't the feature's, a field it doesn't know, or two changes to one playground.
- It writes nothing if the result wouldn't pass `pg validate`.
