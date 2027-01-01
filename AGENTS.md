# Playgrounder

A map of playgrounds in Finland, where people mark the ones they have visited. The Finnish name is Leikkipuistokartta.

The site is https://leikkipuistokartta.fi, served from `main`. Version 1.0, a rewrite, replaced the 0.x app on 2026-12-11. `docs/decisions.md` says why it is built as it is, and `docs/follow-ups.md` holds what's left to do. `docs/sync-plan.md` is the plan for sync between browsers, which is being built on the branch `sync`. Each push to `main` that passes CI goes live. https://next.leikkipuistokartta.fi is staging, a separate site that `pg` and the workflows deploy to with `--staging` or the `staging` target: the app, playgrounds and base map from any branch, by hand, or from a pull request with its `staging` label or "Deploy to staging" box (RUNBOOK, "Staging").

## Architecture

- No backend. Everything is static files on bunny.net: one storage zone and one pull zone, served from one origin.
- `manifest.json` is the only file that is never cached. It names the current content-hashed playground GeoJSON and the dated base map PMTiles files.
- The browser loads all playgrounds as one GeoJSON file and clusters them with MapLibre. Filters can then use the user's own data, such as visits.
- Visits, ratings and local edits live in IndexedDB. Users back them up as JSON files.
- The master playground data is GeoParquet in `data/`. Changes reach production only through PRs to `main`.
- `pg` in `tools/` does all data, base map and upload work, the same way locally and in CI. Each workflow is a thin wrapper around a `pg` command.

## Layout

- `web/`: the app. Preact, TypeScript, Vite and plain CSS, checked with Biome, Vitest and Playwright.
- `tools/`: the `pg` Python command (package `pgtools`), with uv, ruff and pytest.
- `tools/bunny-guard/`: the billing guard, a standalone script that runs under systemd on the owner's own server, not part of `pg` (RUNBOOK, "Billing guard").
- `data/`: master data.
- `fixtures/`: test cases that `web/` and `tools/` share.
- `docs/`: design decisions, follow-ups and data documentation.
- `RUNBOOK.md`: operating procedures.
- `CHANGELOG.md`: the changes in each release.

## Checks

Run these before calling a change done:

- web: `cd web && npm run verify`. It runs Biome, `tsc`, Vitest, the build, the size budget and Playwright. `npm run format` fixes formatting.
  It needs Node 26 (`web/.node-version`).
- tools: `uv run ruff check && uv run ruff format --check && uv run pytest && uv run pg validate`, from the repo root. The uv project (`pyproject.toml`, `uv.lock`, `.venv`) is at the root, and the code is in `tools/`.

CI (`.github/workflows/ci.yml`) runs the same checks for whichever of `web/` and `tools/` changed. Once the checks pass on `main`, it releases what `CHANGELOG.md` lists under Unreleased (`release.yml`), then, if `web/` changed or it made a release, deploys the app (`deploy-app.yml`) with the release's version. `deploy-playgrounds.yml` deploys changes to `data/`, and `deploy-basemap.yml` deploys the base map each quarter. RUNBOOK, "Deploys", lists the three.

## Staging

Once a pull request that changes `web/`, `data/` or the code that builds the data (`tools/src/pgtools/`) is open, deploy it to staging and check the change there:

1. `gh pr edit <number> --add-label staging`. The Staging workflow deploys the pull request's app and playgrounds, merged with `main`, then takes the label off. Add it again after each push you want to try.
2. Wait for the label to come off, which shows the run has started, then for its checks:

   ```sh
   until ! gh pr view <number> --json labels -q '.labels[].name' | grep -qx staging; do sleep 5; done
   gh pr checks <number> --watch
   ```

   `--watch` stops as soon as nothing is pending, so started any earlier it can stop before the run's checks appear, or on the passed checks of the last run. The jobs are `reset`, `app / build`, `app / deploy`, `playgrounds / deploy` and `comment`, which comments on the pull request what went to staging, or that the deploy failed.
3. Check the change at https://next.leikkipuistokartta.fi/, in a browser if you have one, and say in the pull request what you checked. Staging serves only the IP addresses in `STAGING_ALLOWED_IPS` (RUNBOOK, "Staging"), so a 403 there means the address is not listed, not that the deploy failed.

The workflow adds a "Deploy to staging" box to the end of each new pull request's description, which does the same as the label for people on GitHub. Keep it when you change the description.

Staging holds one deploy at a time: the last one. The label leaves the base map as it is. For a change to the base map, also run `gh workflow run deploy-basemap.yml --ref <branch> -f target=staging`, which takes about 25 minutes.

## Rules

- Deliver changes as pull requests to `main`, not as direct pushes, unless the owner says otherwise. A push to `main` goes live.
- Add a line under `## [Unreleased]` in `CHANGELOG.md` for each change that people using the site or working on the repo would notice, in the same pull request. Merging it releases it: the Release workflow turns Unreleased into a version named after the day, commits that to `main` and publishes the GitHub release (RUNBOOK, "Releases"). That commit is the one direct push to `main`. If `CHANGELOG.md` conflicts with `main`, update from `main` and put your lines back under `## [Unreleased]`, above the version that `main` has released since. The Release workflow fails if a line ends up in a released version. A correction to a released version needs the same edit to its release on GitHub: until the two agree, every Release run fails (RUNBOOK, "Releases", Corrections).
- Keep dependencies few. `docs/decisions.md`, "Dependencies", lists them. App JS has a 60 KB gzip budget, not counting the map libraries (MapLibre, pmtiles and `@protomaps/basemaps`).
- Prefer European providers.
- Never overwrite a published PMTiles file in place. Upload it under a new dated name.
- Pin every GitHub Action to a full commit SHA, with its exact version in a comment, such as `uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`. Renovate updates both. The repo's Actions settings refuse an action that isn't pinned.
- Renovate merges dev dependency updates by itself once CI passes, and a merge to `main` deploys. A package that runs in `npm run build` or ships in the app goes in `dependencies`, or in the hand-merged rule in `renovate.json`.
- Bunny secrets live in `.env` at the repo root, which git ignores, and `pg` loads them. Never print their values. Zone IDs and hostnames are not secret and live in `tools/src/pgtools/bunny.py`.
- Change the pull zones' settings and edge rules in `tools/src/pgtools/cdn.py`, then run `pg cdn-config --apply`. Don't change them in the Bunny dashboard. The billing guard's edge rule is the exception: the guard adds and deletes it, and without the guard's server the owner deletes it in the dashboard (RUNBOOK, "Billing guard").
- Playground IDs are never reused. Deleted playgrounds stay as tombstones (`status = deleted`).
- Only `tools/src/pgtools/schema.py` reads and writes the files in `data/`. `docs/data.md` describes them, and `pg validate` checks them.
- The UI follows https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb:
  - no eyebrow labels, decorative badges, emoji or gradients;
  - literal copy;
  - whitespace instead of card boxes;
  - one single-weight icon set: Phosphor's regular weight, from `@phosphor-icons/core` through `web/src/icons.ts`;
  - states that differ by shape or fill, not by colour alone.

  MapLibre's map controls (zoom, location, attribution) are the exception to the last two: they keep MapLibre's own icons, at the owner's decision.
- The UI is in Finnish and English. Its strings live in `web/src/i18n.ts`, in both languages.
