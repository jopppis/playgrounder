# Follow-ups after the 1.0 cutover

1.0 went live at https://leikkipuistokartta.fi on 2026-12-11 ([1.0-plan.md](1.0-plan.md), step 38). This file holds what was left of that plan. Each step says when it's done.

## Steps

1. **Check the first week, around 2026-12-18** (1.0 plan step 40).

   The scoped API key can't read statistics or logs (it got 403 on 2026-12-11), so this is done in the Bunny dashboard, under CDN → `playgrounder-web`.
   - **Statistics**, from 2026-12-11 to 2026-12-18:
     - 5xx errors should be close to none. They come from storage, not from visitors.
     - For 4xx errors, open Logging and see which addresses failed. Old 0.x addresses such as `/en`, `/fi`, `/reset-password`, `/registerSW.js` and `/site.webmanifest`, and bots probing for things like `/wp-admin`, are expected. A 404 for a current file under `/assets/`, `/data/`, `/tiles/` or `/basemap/` is a bug.
     - The cache hit rate: hashed assets, the playground file, tiles and fonts should mostly be hits. `index.html`, `manifest.json` and `sw.js` bypass the cache on purpose.
     - Bandwidth and cost, against the 100 GB monthly cap.
   - The log viewer goes back only a few days, so use the statistics for the whole week.
   - **A fresh install on iOS:** open leikkipuistokartta.fi in Safari on a phone that hasn't had the app.
     - The sidebar shows the hint to add the app to the Home Screen.
     - A visit marked in Safari moves to the installed app with a backup, as the hint says: export it in Safari, import it in the app.
     - Once added, it opens full screen, and the map's buttons stay clear of the status bar.
     - A visit marked there is still there after closing and reopening the app.
     - In flight mode, the app opens with the map's playgrounds.

   Done when nothing needs fixing, or each fix is a new step here.

2. **Delete the 0.x database dump on 2027-03-11** (1.0 plan step 44), three months after go-live.

   ```sh
   rm ~/playgrounder-0.x-export/2026-12-07/full-dump.pgdump
   ```

   - The dump holds the emails, password hashes and sessions of 0.x's 7 accounts. Supabase was deleted on 2026-12-11, so it is the last copy.
   - `edit_proposals.csv` in the same folder holds user IDs and the proposals' text. Nothing needs it since `pg import-legacy` ran, so delete it now or with the dump.
   - Keep the other files. The CSVs of playgrounds and admin edits hold no personal data, and `my_visits.csv` and `playgrounder-backup-0x-visits.json` are the owner's own visits. The RUNBOOK's "Restore" section points at them.

   Done when the dump is gone.

3. **Sync Oulu's playgrounds with `pg municipal-sync`** (1.0 plan step 48). 1.0 plan step 47 left them out, because Oulu's WFS service, `https://e-kartta.ouka.fi/TeklaOgcWebOpen/WFS.ashx`, refused connections on 2026-12-11. Its 101 records are still 0.x's copy from early 2025.
   - First check whether the service answers: `curl -m 30 'https://e-kartta.ouka.fi/TeklaOgcWebOpen/WFS.ashx?service=WFS&request=GetCapabilities'`. If it doesn't, look for where layer `gis:leikkipaikat` moved, on avoindata.suomi.fi (organisation Oulu) or data.ouka.fi, or ask avoindata@ouka.fi.
   - Add a reader for the layer to `DATASETS` in `tools/src/pgtools/municipal.py`, with Oulu's code 564, and drop `NOT_SYNCED`. 0.x's copy was in EPSG:3133 (ETRS-GK26FIN).
   - The ID is `Tunnus`, such as `564 PORKKANAKUJAN LEIKKIPAIKKA`, which holds the name too, and 0.x made the name from it: `Porkkanakujan leikkipaikka`. A renamed playground then gets a new ID. The sync's new-ID rule (one new unit within 30 m of a gone one) keeps the record, and the report lists it. If the layer has a stable ID column, re-key the records to it first, as 1.0 plan step 47 did for Helsinki.
   - Oulu's website says the city has 160 playgrounds, against 101 in 0.x's copy. Check what the layer leaves out.
   - Update `docs/data.md`, the city list in the RUNBOOK's "Sync municipal data" section and `tools/tests/test_municipal.py`.

   Done when a dry run reads Oulu's playgrounds, the first run is in `data/` and passes `pg validate`, and it's published.

4. **Check more cities for open playground data.** Municipal data now covers Helsinki, Espoo, Vantaa, Kauniainen, Turku, Tampere and Oulu. Everywhere else the playgrounds come from OSM, where many are unnamed or missing.
   - Start with the largest cities, such as Jyväskylä, Kuopio, Lahti, Pori, Kouvola, Joensuu, Lappeenranta, Vaasa, Hämeenlinna, Seinäjoki and Rovaniemi.
   - Look on avoindata.suomi.fi (search for "leikkipaikat" and "leikkipuistot"), in each city's map service (often a WFS layer) and on its open data page.
   - A dataset is worth adding when:
     - its licence allows it with credit, such as CC BY 4.0;
     - it's a service or file that stays up to date, so `pg municipal-sync` can read it again, not a one-off copy;
     - it has a point, a name and a stable ID for each playground;
     - it lists the city's public playgrounds, and does better than OSM there. Compare its count and names with the city's OSM records, as 1.0 plan step 47 did for Helsinki.
   - Adding a city means a reader in `DATASETS` (`tools/src/pgtools/municipal.py`), a prefix in `MUNICIPAL_DATASETS` (`tools/src/pgtools/schema.py`) and the city in `MUNICIPAL_DATA_CITIES` (`tools/src/pgtools/osm.py`). Then the city's credit goes on the sources page (`web/src/sidebar/licences.tsx`) and in `docs/data.md`, "Sources and licences".
   - The city's OSM records need care. An OSM record that the city's data matches should keep its ID, so users' visits stay on the map. The rest become tombstones. The sync has no step for that yet: today a new unit within 30 m of a playground only goes to review.

   Done when each city above is checked, with what was found written here, and each dataset worth adding is a new step.
