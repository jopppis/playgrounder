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
