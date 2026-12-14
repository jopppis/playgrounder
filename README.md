# Playgrounder

Leikkipuistokartta: a map of playgrounds in Finland, where you can mark the ones you have visited.

![The map of Helsinki, with playgrounds marked in yellow and visited ones in blue with a check mark. In the panel at its left, below the search field, a visited playground's rating, visit dates and note](docs/screenshot.webp)

The application is available at https://leikkipuistokartta.fi.

The application runs locally in your browser with no tracking or fees. Your data never leaves your device.

## Architecture

- There is no backend. The app, the playground data and the base map are static files on bunny.net's CDN.
- The browser loads every playground from one GeoJSON file and draws them with MapLibre, on a Protomaps base map in PMTiles. `manifest.json`, the only file that is never cached, names the current versions of both.
- Visits, ratings, notes and edits stay in the browser's IndexedDB. Users back them up by exporting a file.
- The master data is GeoParquet in `data/`, from OpenStreetMap and the municipalities' open data. Changes reach the site through pull requests to `main`, and CI publishes them.

## Layout

| Folder   | Contents                                                       |
| -------- | -------------------------------------------------------------- |
| `web/`   | The app: Preact, TypeScript and Vite                           |
| `tools/` | `pg`, the Python command for data, the base map and uploads    |
| `data/`  | Master data, kept in git                                       |
| `docs/`  | Documentation                                                  |

## Develop

The web app needs Node 26:

```sh
cd web
npm ci
npx playwright install chromium   # once, for the end-to-end tests
npm run dev                       # dev server, with the data and base map from the live site
npm run verify                    # every check CI runs
npm run format                    # fix formatting and import order
```

The tools need [uv](https://docs.astral.sh/uv/), which installs Python 3.14 itself. The uv project is at the repo root, so `.venv` is there too and editors find it. Run these from anywhere in the repo:

```sh
uv run pg --help
uv run pytest
uv run ruff check && uv run ruff format --check
```

`pg deploy-basemap` needs [rclone](https://rclone.org/install/) and [pmtiles](https://github.com/protomaps/go-pmtiles/releases).

[RUNBOOK.md](RUNBOOK.md) covers operating the live site. [AGENTS.md](AGENTS.md) describes the architecture and the project rules. [CHANGELOG.md](CHANGELOG.md) lists the changes in each release.

## Security

Report security issues by email to leikkipuistokartta@vjoe.fi, not in a public issue. [SECURITY.md](SECURITY.md) has the details.

## License

MIT. See [LICENSE](LICENSE).
