# Playgrounder

Leikkipuistokartta: a map of playgrounds in Finland, where you can mark the ones you have visited.

The site is https://leikkipuistokartta.fi. Version 1.0 replaced the 0.x app on 2026-12-11, and [docs/1.0-plan.md](docs/1.0-plan.md) is its plan.

## Layout

| Folder   | Contents                                                       |
| -------- | -------------------------------------------------------------- |
| `web/`   | The app: Preact, TypeScript and Vite                           |
| `tools/` | `pg`, the Python command for data, the base map and uploads    |
| `data/`  | Master data, kept in git                                       |
| `docs/`  | The plan and data documentation                                |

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

Uploads need [rclone](https://rclone.org/install/), and `pg basemap` also needs [pmtiles](https://github.com/protomaps/go-pmtiles/releases).

In VS Code, pick `.venv` with "Python: Select Interpreter". Data Wrangler can then open the `.parquet` files in `data/`. The geometry column shows as WKB bytes.

[RUNBOOK.md](RUNBOOK.md) covers operating the live site. [AGENTS.md](AGENTS.md) describes the architecture and the project rules.

## License

MIT. See [LICENSE](LICENSE).
