# Open data plan

Status: started 2026-12-16. No step is done yet. Each step says when it's done, as in the 1.0 plan.

This is a temporary plan for finding more open playground data, moved from [follow-ups.md](follow-ups.md), step 2. Once every step is done, this file is deleted.

Municipal data now covers Helsinki, Espoo, Vantaa, Kauniainen, Turku, Tampere and Oulu. Everywhere else the playgrounds come from OSM, where many are unnamed or missing.

## When a dataset is worth adding

- Its licence allows it with credit, such as CC BY 4.0.
- It's a service or file that stays up to date, so `pg municipal-sync` can read it again, not a one-off copy.
- It has a point, a name and a stable ID for each playground.
- It lists the city's public playgrounds, and does better than OSM there. Compare its count and names with the city's OSM records, as 1.0 plan step 47 did for Helsinki.

## Adding a city

- A reader in `DATASETS` (`tools/src/pgtools/municipal.py`).
- A prefix in `MUNICIPAL_DATASETS` (`tools/src/pgtools/schema.py`).
- The city in `MUNICIPAL_DATA_CITIES` (`tools/src/pgtools/osm.py`).
- The city's credit on the sources page (`web/src/sidebar/licences.tsx`) and in `docs/data.md`, "Sources and licences".

## Steps

1. **Merge OSM with open data instead of discarding it.** Start with the cities that have open data today. Their OSM data is discarded now (`MUNICIPAL_DATA_CITIES`). Keep it, with a rule that no two playgrounds may be within 200 m of each other. Where two are:
   - open data overrides OSM;
   - a named playground overrides an unnamed one.

   If any conflicts remain, list them and ask the owner for more rules.

   Done when the rule runs in the sync for every city with open data, and no conflicts are left without a rule.

2. **Keep the IDs of OSM records that a city's data matches.** An OSM record that the city's data matches keeps its ID, so users' visits stay on the map. The rest become tombstones. The sync has no step for that yet: today a new unit within 30 m of a playground only goes to review.

   Done when adding a city keeps the matched OSM IDs and turns the rest into tombstones.

3. **Check the largest cities for open data:** Jyväskylä, Kuopio, Lahti, Pori, Kouvola, Joensuu, Lappeenranta, Vaasa, Hämeenlinna, Seinäjoki and Rovaniemi.
   - Look on avoindata.suomi.fi (search for "leikkipaikat" and "leikkipuistot"), in each city's map service (often a WFS layer) and on its open data page.
   - Measure each dataset against "When a dataset is worth adding".

   Done when each city is checked, with what was found written here, and each dataset worth adding is a new step.

4. **Add Kaarina,** whose data comes from the same source as Turku's. Follow "Adding a city".

   Done when Kaarina's playgrounds are synced and its credit is on the sources page.
