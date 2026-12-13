"""`pg publish`: upload what pg build made to Bunny's /data/.

It publishes to production, or with --staging to staging, never to both: each site has its
own storage zone and manifest.

1. Uploads the playground file, unless storage already has it.
2. Updates the "playgrounds" entry of /data/manifest.json and keeps its other entries,
   such as the base map's. The app sees the new data from its next page load.
3. Deletes playground files older than 30 days that the manifest no longer names. Older
   copies of the app shell or a service worker may still ask for a recent one.

The edge never caches manifest.json (pg cdn-config), so nothing needs purging.
"""

import argparse
import json
import tempfile
from datetime import timedelta
from pathlib import Path
from typing import Any

from pgtools import build, bunny

FOLDER = "data"
KEEP_FOR = timedelta(days=30)


def merged_manifest(current: bytes | None, built: dict[str, Any]) -> dict[str, Any]:
    """The live manifest with the newly built entries in place of the old ones."""
    live = json.loads(current) if current else {}
    if live.get("format", build.MANIFEST_FORMAT) != build.MANIFEST_FORMAT:
        raise bunny.BunnyError(
            f"the live manifest has format {live['format']}, and this pg writes"
            f" {build.MANIFEST_FORMAT}"
        )
    return {**live, **built}


def run(args: argparse.Namespace) -> int:
    site = bunny.choose_site(args, "publish")
    folder: Path = args.out / FOLDER
    manifest_path = folder / build.MANIFEST
    if not manifest_path.is_file():
        print(f"pg publish: {manifest_path} is missing; run pg build first")
        return 1
    built = json.loads(manifest_path.read_text())
    name = built["playgrounds"]["url"].removeprefix(build.DATA_PATH)
    if not (folder / name).is_file():
        print(f"pg publish: {folder / name} is missing; run pg build first")
        return 1

    stored = {f.name for f in bunny.list_folder(site, FOLDER)}
    if name in stored:
        print(f"/{FOLDER}/{name} is already stored")
    elif args.dry_run:
        print(f"would upload /{FOLDER}/{name}")
    else:
        bunny.upload(site, folder / name, f"{FOLDER}/{name}")
        print(f"uploaded /{FOLDER}/{name}")

    update_manifest(site, {"playgrounds": built["playgrounds"]}, dry_run=args.dry_run)
    keep = {name, build.MANIFEST}
    bunny.prune(site, FOLDER, older_than=KEEP_FOR, keep=keep, dry_run=args.dry_run)
    return 0


def update_manifest(site: bunny.Site, entries: dict[str, Any], *, dry_run: bool = False) -> None:
    """Replace these entries of the site's live /data/manifest.json and keep its others.

    pg publish owns the "playgrounds" entry and pg basemap the "basemap" entry.
    """
    path = f"{FOLDER}/{build.MANIFEST}"
    live = bunny.download(site, path)
    new = merged_manifest(live, {"format": build.MANIFEST_FORMAT, **entries})
    if live and json.loads(live) == new:
        print(f"/{path} is up to date")
    elif dry_run:
        print(f"would update /{path}:\n{json.dumps(new, indent=2)}")
    else:
        with tempfile.TemporaryDirectory() as tmp:
            local = Path(tmp) / build.MANIFEST
            local.write_text(json.dumps(new, indent=2) + "\n")
            bunny.upload(site, local, path)
        print(f"updated /{path}")


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "publish",
        help="upload the built playground data",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=build.OUT,
        help="the folder pg build wrote to (default: %(default)s)",
    )
    bunny.add_site_option(parser, "publish to")
    parser.add_argument("--dry-run", action="store_true", help="only show what would change")
    parser.set_defaults(run=run)
