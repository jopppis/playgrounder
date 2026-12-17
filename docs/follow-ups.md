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

Finding more open playground data, which was step 2, moved to `docs/open-data-plan.md` on 2026-12-16. That plan was done on 2026-12-17 and deleted, as it said: OSM and the cities' data are merged by the rules in [data.md](data.md), Kaarina's playgrounds come from Turku's data, and none of the 11 largest cities after those had data worth adding. Its last version, with what was checked in each city, is in the git history: `git log -- docs/open-data-plan.md`. Hämeenlinna, Vaasa, Jyväskylä, Lahti and Pori keep playground data that isn't open. They could be asked to publish it under CC BY 4.0.
