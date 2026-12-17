# Open data plan

Status: started 2026-12-16, done 2026-12-17. Each step says when it's done, as in the 1.0 plan.

This is a temporary plan for finding more open playground data, moved from [follow-ups.md](follow-ups.md), step 2. Once every step is done, this file is deleted.

Municipal data now covers Helsinki, Espoo, Vantaa, Kauniainen, Turku, Kaarina, Tampere and Oulu. Everywhere else the playgrounds come from OSM, where many are unnamed or missing.

## When a dataset is worth adding

- Its licence allows it with credit, such as CC BY 4.0.
- It's a service or file that stays up to date, so `pg municipal-sync` can read it again, not a one-off copy.
- It has a point, a name and a stable ID for each playground.
- It lists the city's public playgrounds, and does better than OSM there. Compare its count and names with the city's OSM records, as 1.0 plan step 47 did for Helsinki.

## Adding a city

- A reader in `DATASETS` (`tools/src/pgtools/municipal.py`).
- A prefix in `MUNICIPAL_DATASETS` (`tools/src/pgtools/schema.py`).
- The city's credit on the sources page (`web/src/sidebar/licences.tsx`) and in `docs/data.md`, "Sources and licences".

## Steps

1. **Merge OSM with open data instead of discarding it.** Start with the cities that have open data today. Their OSM data is discarded now (`MUNICIPAL_DATA_CITIES`). Keep it, with a rule that no two playgrounds may be within 200 m of each other. Where two are:
   - open data overrides OSM;
   - a named playground overrides an unnamed one.

   If any conflicts remain, list them and ask the owner for more rules.

   Done when the rule runs in the sync for every city with open data, and no conflicts are left without a rule.

   Done on 2026-12-17. The owner set the rules on 2026-12-16, from a dry run on the OSM data of 2026-12-10:
   - The 200 m rule covers only pairs of a city record and an OSM playground. OSM–OSM pairs stay, as in the rest of Finland, where 2,036 pairs are within 200 m.
   - Every OSM playground within 200 m of a city record goes, named or not. 31 named ones with a different name were in that range, such as Leikkipuisto Tyrsky, 88 m from Leikkipaikka Hyväntoivonpuisto.
   - A city record of any status counts, also a tombstone. Nine OSM playgrounds were within 30 m of a city tombstone, such as Leikkipuisto Unikko (`hel:292`).
   - Of new OSM elements within 30 m of each other, the first is added and the rest become tombstones, as doubles. Named ones go first, then nodes, ways and relations. This applies to new elements everywhere. In the seven cities, 125 were within 30 m of another new one, 122 of them with both unnamed.
   - `MUNICIPAL_DATA_CITIES` is gone: the rule follows the cities' records, not municipal borders.
   - On 2026-12-17 the owner added a spacing rule for all of Finland: no two active playgrounds closer than 100 m. An OSM playground within 100 m of one that comes before it becomes a tombstone, also one that is already on the map, though visits to it leave the map. City and manual records come first and always stay, also when two are within 100 m of each other: 22 such pairs remain. Then named ones, then older IDs.

   `pg osm-sync` on the OSM data of 2026-12-17 added 1,177 playgrounds and recorded 124 doubles as tombstones. It skipped 2,902 new elements within 200 m of a city record. The spacing rule made 1,000 OSM playgrounds tombstones: 388 of the new ones and 612 that were on the map, 29 of them named. Active playgrounds went from 6,467 to 7,032. The 43 items to review are outside the seven cities, as before. The four OSM records the seven cities had before are all more than 700 m from a city record.

2. **Keep the IDs of OSM records that a city's data matches.** An OSM record that the city's data matches keeps its ID, so users' visits stay on the map. The rest become tombstones. The sync has no step for that yet: today a new unit within 30 m of a playground only goes to review.

   Done when adding a city keeps the matched OSM IDs and turns the rest into tombstones.

   Done on 2026-12-17. The owner chose the rule that day: a new unit takes over the one record within 30 m of it, when that is an active OSM record within 30 m of no other new unit. A unit with no record within 30 m takes over the one active OSM record within 200 m with the same name. The record becomes the city's, with the unit's reference, name and point, and keeps its own ID. The report lists these under "From OSM". The other OSM records within 200 m become tombstones, as step 1 set out.

   A dry run with Kaarina added to the Turku dataset, on the cities' data of 2026-12-16, gives 30 of Kaarina's 50 active OSM playgrounds to its 42 units: 29 within 30 m, and Kirismäenpuisto, 53 m away, by name. 10 units are added, and 3 unnamed OSM playgrounds 73–165 m from them become tombstones. Two units go to review, each within 30 m of an OSM record that isn't on the map: Hovirinnan rantapuisto, 4 m from a tombstone (id 5063), and Pekolanpuisto, 7 m from an excluded one (id 6622). Step 4 decides them.

3. **Check the largest cities for open data:** Jyväskylä, Kuopio, Lahti, Pori, Kouvola, Joensuu, Lappeenranta, Vaasa, Hämeenlinna, Seinäjoki and Rovaniemi.
   - Look on avoindata.suomi.fi (search for "leikkipaikat" and "leikkipuistot"), in each city's map service (often a WFS layer) and on its open data page.
   - Measure each dataset against "When a dataset is worth adding".

   Done when each city is checked, with what was found written here, and each dataset worth adding is a new step.

   Done on 2026-12-17. None of the 11 cities has a dataset worth adding, so there is no new step. What was checked:
   - **avoindata.suomi.fi:** "leikkipaikat", "leikkipuistot" and their singulars find only Turku's data, which has Kaarina's too. The national catalogue, paikkatietohakemisto.fi, adds only Tampere's.
   - **The cities' map services:** most run Trimble's (Tekla's) server, as Turku and Oulu do. None has a public playground layer, in WFS, OGC API or WMS. Jyväskylä, Lahti, Pori and Hämeenlinna publish a green area register (`GIS:Viheralueet`), the kind of register Turku's playgrounds come from, but it needs a login. Hämeenlinna's (`Puistoleikkipaikat`) and Vaasa's web maps show playgrounds, through no open service. Lahti's old address, kartta.lahti.fi, no longer exists. Its services are at lahti.asiointi.fi, as Turku's moved to turku.asiointi.fi.
   - **ArcGIS Online:** Lahti's account has layers from its playground network review (`Säilyvät leikkialueet`, `Poistettavaksi ehdotetut leikkialueet`, last changed 2026-05), and a Pori account has a 2023 survey of 98 playgrounds. They are snapshots for planning, with no licence.
   - **LIPAS,** the national register of sports facilities (CC BY 4.0), has no playground type. Each city has at most a dozen entries with "leikki" in the name, under other types.
   - **Lists in PDF only:** Kuopio, Seinäjoki, Lappeenranta (its playground programme for 2025–2035) and Hämeenlinna (its programme for 2025–2032, about 105 park playgrounds).
   - **Nothing found:** Kouvola, Joensuu and Rovaniemi.
   - **Also checked, on the owner's request:** Seinäjoki's public WFS (kartat.seinajoki.fi) has no playground layer. Ilmajoki's website lists its 25 playgrounds by name and street address, with 12 school playgrounds, on a page and a Google My Maps map, with no licence and no IDs. Only one of the 25 has a point on the map, and Google places the rest by address. OSM has 23 playgrounds in Ilmajoki, 9 of them named. Oulainen's map (kartat.sweco.fi/oulainen) shows only LIPAS's sports places, none of them a playground.

   The closest are Hämeenlinna's and Vaasa's map layers and the four green area registers. Those cities could be asked to open them.

4. **Add Kaarina,** whose data comes from the same source as Turku's. Follow "Adding a city".

   Done when Kaarina's playgrounds are synced and its credit is on the sources page.

   Done on 2026-12-17. `pg municipal-sync` on the cities' data of that day gave 30 of Kaarina's OSM playgrounds to the city's units, with their IDs, and added 12. Two of the 12 were in review and the owner added them: Hovirinnan rantapuisto, 4 m from an OSM tombstone, and Pekolanpuisto, 7 m from an OSM playground marked `access=private`. 4 unnamed OSM playgrounds 73–165 m from the new ones became tombstones. Active playgrounds went from 7,032 to 7,040. The credit reads "Turku ja Kaarina: Turun kaupunki", since Turku publishes the data, and the sync reads Turku's service at its new address, turku.asiointi.fi.
