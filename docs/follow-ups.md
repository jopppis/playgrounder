# Follow-ups after the 1.0 cutover

1.0 went live at https://leikkipuistokartta.fi on 2026-12-11. This file holds what was left of its plan, which is in git history. Each step says when it's done.

## Steps

1. **Check the first week of `playgrounder-production`, around 2026-12-27.**

   Production has been on the pull zone `playgrounder-production` (ID 7238405) since 2026-12-20. The statistics of the old pull zone, from 2026-12-11 on, went with it when it was deleted. Since 2026-12-20 the API key can read statistics, logs and billing, so this can be done with the API as well as in the Bunny dashboard.
   - **Statistics**, from 2026-12-20 to 2026-12-27, from `GET https://api.bunny.net/statistics?pullZone=7238405&dateFrom=2026-12-20&dateTo=2026-12-27`:
     - 5xx errors should be close to none. They come from storage, not from visitors.
     - The cache hit rate: hashed assets, the playground file, tiles and fonts should mostly be hits. `index.html`, `manifest.json` and `sw.js` bypass the cache on purpose.
     - Bandwidth and cost, against the 100 GB monthly cap of `playgrounder-production`. `GET /billing` has the month's charges and each pull zone's bandwidth.
   - **Logs**, for the 4xx errors: which addresses failed. Old 0.x addresses such as `/en`, `/fi`, `/reset-password`, `/registerSW.js` and `/site.webmanifest`, and bots probing for things like `/wp-admin`, are expected. A 404 for a current file under `/assets/`, `/data/`, `/tiles/` or `/basemap/` is a bug.
     - A day's log is `GET https://logging.bunnycdn.com/<MM-DD-YY>/7238405.log`, with the same `AccessKey` header. Each line is `|`-separated: cache status, HTTP status, time in milliseconds, bytes, pull zone, IP address (anonymised), referrer, URL, edge location, user agent, request ID and country.
     - Bunny keeps about 4 days of logs, today and the 3 days before, so on 2026-12-27 they cover 2026-12-24 to 2026-12-27. That is enough to see what fails, and the statistics cover the whole week.
   - **A fresh install on iOS:** open leikkipuistokartta.fi in Safari on a phone that hasn't had the app.
     - The sidebar shows the hint to add the app to the Home Screen.
     - A visit marked in Safari moves to the installed app with a backup, as the hint says: export it in Safari, import it in the app.
     - Once added, it opens full screen, and the map's buttons stay clear of the status bar.
     - A visit marked there is still there after closing and reopening the app.
     - In flight mode, the app opens with the map's playgrounds.

   Done when nothing needs fixing, or each fix is a new step here.

Finding more open playground data, which was step 2, was done on 2026-12-17. [data.md](data.md) has the rules for merging OSM with the cities' data, and the cities it covers.

Deleting the old pull zone, `playgrounder-web` (ID 7154837), which was step 3, was done on 2026-12-20. It had a Bunny Shield zone, which bills requests beyond a monthly allowance with no cap. Its storage zone, also `playgrounder-web`, still holds production's files.
