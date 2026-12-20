# Follow-ups after the 1.0 cutover

1.0 went live at https://leikkipuistokartta.fi on 2026-12-11. This file holds what was left of its plan, which is in git history. Each step says when it's done.

## Steps

1. **Check the first week, around 2026-12-18.**

   The scoped API key can't read statistics or logs (it got 403 on 2026-12-11), so this is done in the Bunny dashboard, under CDN → `playgrounder-web`, the pull zone that served production until 2026-12-20. Production has been on `playgrounder-production` since then.
   - **Statistics**, from 2026-12-11 to 2026-12-18:
     - 5xx errors should be close to none. They come from storage, not from visitors.
     - For 4xx errors, open Logging and see which addresses failed. Old 0.x addresses such as `/en`, `/fi`, `/reset-password`, `/registerSW.js` and `/site.webmanifest`, and bots probing for things like `/wp-admin`, are expected. A 404 for a current file under `/assets/`, `/data/`, `/tiles/` or `/basemap/` is a bug.
     - The cache hit rate: hashed assets, the playground file, tiles and fonts should mostly be hits. `index.html`, `manifest.json` and `sw.js` bypass the cache on purpose.
     - Bandwidth and cost, against the 100 GB monthly cap of `playgrounder-production`.
   - The log viewer goes back only a few days, so use the statistics for the whole week.
   - **A fresh install on iOS:** open leikkipuistokartta.fi in Safari on a phone that hasn't had the app.
     - The sidebar shows the hint to add the app to the Home Screen.
     - A visit marked in Safari moves to the installed app with a backup, as the hint says: export it in Safari, import it in the app.
     - Once added, it opens full screen, and the map's buttons stay clear of the status bar.
     - A visit marked there is still there after closing and reopening the app.
     - In flight mode, the app opens with the map's playgrounds.

   Done when nothing needs fixing, or each fix is a new step here.

Finding more open playground data, which was step 2, was done on 2026-12-17. [data.md](data.md) has the rules for merging OSM with the cities' data, and the cities it covers.

3. **Delete the old pull zone, `playgrounder-web` (ID 7154837), once step 1 is done.**

   Its statistics go with it, and step 1 needs them. It has a Bunny Shield zone, which bills requests beyond a monthly allowance with no cap, and neither the API nor the dashboard could remove it. Nothing points at it: the domain's DNS and `bunny.py` name `playgrounder-production`. In the Bunny dashboard, under CDN → `playgrounder-web`, check that it lists no hostname but `playgrounder-web.b-cdn.net`, then delete the pull zone, not its storage zone. Production still serves from the storage zone `playgrounder-web`. Then check that `uv run pg cdn-config` still matches.

   Done when CDN lists only `playgrounder-production` and `playgrounder-staging`.
