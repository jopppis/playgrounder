# Runbook

How to operate Playgrounder 1.0. None of these procedures exist yet. Each section names the step in [docs/1.0-plan.md](docs/1.0-plan.md) that adds it.

## Publish playground data

Step 13 adds `pg build` and `pg publish`. Step 31 runs them automatically when a change to `data/` is merged to `main`.

## Apply edits made in the browser

Step 28 adds `pg apply-changes`.

## Refresh the base map

Step 14 adds `pg basemap`, and step 16 adds the `basemap.yml` workflow.

## Rotate keys

Steps 7 and 8 create the Bunny keys. Step 32 stores them in the GitHub `production` environment.

## Restore

- **0.x data:** the export from 2026-12-07 is on the owner's machine in `~/playgrounder-0.x-export/2026-12-07/`. Its `README.txt` describes the files.
- **Published files:** steps 13 and 14 add this.
