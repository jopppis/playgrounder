# Runbook

How to operate Playgrounder 1.0. Sections for procedures that don't exist yet name the step in [docs/1.0-plan.md](docs/1.0-plan.md) that adds it.

## Publish playground data

Step 31 will run this automatically when a change to `data/` is merged to `main`. By hand:

```sh
cd tools
uv run pg build               # validates, then writes build/data/
uv run pg publish --dry-run   # shows what would change
uv run pg publish
```

`pg publish` uploads the playground file, then points `/data/manifest.json` at it. Visitors get the new data on their next page load, with no purge. Running it again changes nothing. Old playground files are deleted 30 days after they stop being current.

## Update municipal boundaries

Municipal mergers take effect on 1 January. Statistics Finland publishes each year's boundaries as layer `kunta1000k_<year>`. Each January:

```sh
cd tools
uv run pg municipalities --year 2027   # writes data/municipalities.parquet
uv run pg validate
git diff ../data/                      # readable once the diff driver in docs/data.md is set up
```

If nothing changed, the file comes out byte for byte the same and there is nothing to commit. Otherwise open a PR. The playground file picks up the new municipalities at the next `pg build`.

## Apply edits made in the browser

Step 28 adds `pg apply-changes`.

## Refresh the base map

Step 14 adds `pg basemap`, and step 16 adds the `basemap.yml` workflow.

## CDN settings

The pull zone's settings and edge rules are code in `tools/src/pgtools/cdn.py`. Change them there, not in the Bunny dashboard:

```sh
cd tools
uv run pg cdn-config          # show what differs
uv run pg cdn-config --apply  # make the pull zone match
```

Edge rules whose description starts with `pg: ` belong to the command: it rewrites them, and deletes the ones it no longer lists. It leaves other edge rules alone and lists them. Changes reach the edge servers within about a minute.

## Rotate keys

Locally the keys live in `.env` at the repo root, which git ignores. `pg` reads it. Step 32 copies them to the GitHub `production` environment.

| Variable | What it is | How to rotate |
| --- | --- | --- |
| `BUNNY_API_KEY` | Scoped API key: pull zone settings, hostnames, purges | Account → Scoped API keys: create a new key, put it in `.env`, then delete the old one. A key can't be edited once made. |
| `BUNNY_STORAGE_PASSWORD` | Storage zone password for the HTTP storage API | Storage → `playgrounder-web` → API/HTTP: reset the password. |
| `BUNNY_S3_SECRET` | Storage zone secret for the S3 API, used by rclone | Storage → `playgrounder-web` → S3. |

After rotating, `uv run pg cdn-config` checks the API key.

## Restore

- **0.x data:** the export from 2026-12-07 is on the owner's machine in `~/playgrounder-0.x-export/2026-12-07/`. Its `README.txt` describes the files.
- **Playground data:** git holds every version. Revert the change in `data/`, then publish as above. The older file is uploaded again if it was already deleted.
- **Base map files:** step 14 adds this.
