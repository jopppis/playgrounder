"""`pg deploy-web`: build the web app and upload it (web/dist/) to the root of Bunny storage.

With --staging it goes to the staging storage zone, which next.leikkipuistokartta.fi
serves with production's data and base map. Otherwise it goes to production.

1. Builds the app with `npm run build` in web/, unless --no-build is given. So the upload is
   always the app as the repo holds it now, uncommitted changes too.
2. Uploads the files in assets/ that storage doesn't hold yet. Their names carry a hash of
   their content, so a stored file with the same name is the same file.
3. Uploads the other files, such as icons and the service worker, and index.html last. A
   visitor never gets an index.html or a service worker that names assets which aren't
   there yet.
4. Deletes files in /assets/ that are older than 7 days and not in this build. A visitor
   with an older index.html still open keeps working for a week.

The edge never caches index.html or the other unhashed files (pg cdn-config), so nothing
needs purging. It never touches /data/, /tiles/ or /basemap/.
"""

import argparse
import subprocess
from datetime import timedelta
from pathlib import Path

from pgtools import bunny, schema

WEB = schema.REPO / "web"
DIST = WEB / "dist"
ASSETS = "assets"
ENTRY = "index.html"
KEEP_FOR = timedelta(days=7)
# Top-level folders that other pg commands own.
RESERVED = {"data", "tiles", "basemap"}


def build() -> bool:
    """Builds the app into web/dist/. Returns whether it worked."""
    print("pg deploy-web: npm run build in web/", flush=True)
    try:
        result = subprocess.run(["npm", "run", "build"], cwd=WEB, check=False)
    except FileNotFoundError:
        print("pg deploy-web: npm is missing; install Node 26 (web/.node-version)")
        return False
    if result.returncode != 0:
        print("pg deploy-web: the build failed, so nothing was uploaded")
        return False
    return True


def run(args: argparse.Namespace) -> int:
    site = bunny.STAGING if args.staging else bunny.PRODUCTION
    bunny.use_site(site)
    print(f"pg deploy-web: to {site.name}, https://{site.hostname}/", flush=True)
    if args.build and not build():
        return 1
    dist: Path = args.dist
    if not (dist / ENTRY).is_file():
        print(f"pg deploy-web: {dist / ENTRY} is missing; run npm run build in web/ first")
        return 1
    files = {p.relative_to(dist).as_posix(): p for p in sorted(dist.rglob("*")) if p.is_file()}
    clash = {path.split("/")[0] for path in files} & RESERVED
    if clash:
        print(f"pg deploy-web: the build has {', '.join(sorted(clash))}/, which pg owns")
        return 1
    hashed = {path: local for path, local in files.items() if path.startswith(f"{ASSETS}/")}
    others = [path for path in files if path not in hashed and path != ENTRY]

    missing = bunny.upload_missing(hashed, dry_run=args.dry_run)
    verb = "would upload" if args.dry_run else "uploaded"
    print(f"{verb} {len(missing)} of the {len(hashed)} files in /{ASSETS}/")
    for path in [*others, ENTRY]:
        if not args.dry_run:
            bunny.upload(files[path], path)
        print(f"{verb} /{path}")

    current = {path.removeprefix(f"{ASSETS}/") for path in hashed}
    bunny.prune(ASSETS, older_than=KEEP_FOR, keep=current, dry_run=args.dry_run)
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "deploy-web",
        help="build the web app and upload it",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--dist", type=Path, default=DIST, help="the built app (default: %(default)s)"
    )
    parser.add_argument(
        "--no-build",
        dest="build",
        action="store_false",
        help="upload the build in --dist as it is, without npm run build",
    )
    parser.add_argument(
        "--staging",
        action="store_true",
        help="deploy to staging (next.leikkipuistokartta.fi), not production",
    )
    parser.add_argument("--dry-run", action="store_true", help="only show what would change")
    parser.set_defaults(run=run)
