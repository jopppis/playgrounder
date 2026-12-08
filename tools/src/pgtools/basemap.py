"""`pg basemap`: cut the base map out of a Protomaps daily build, and publish it.

1. Picks the newest Protomaps daily build that can be downloaded, or the one --build names.
   It refuses a build whose tile schema has another major version than the one the app's
   style draws (TILE_SCHEMA_MAJOR).
2. Extracts two archives into build/tiles/ with `pmtiles extract`, each after a dry run that
   checks the disk has room:
   - world-<date>.pmtiles: the whole planet, zoom 0 to 8;
   - fi-<date>.pmtiles: Finland and Åland widened by 20 km, zoom 0 to 15.
   An archive already extracted from the same build and region is reused.
3. Downloads the style's fonts and sprites, at a pinned commit of protomaps/basemaps-assets,
   into build/basemap/.

With --publish it then:

4. uploads the archives to /tiles/ and the fonts and sprites to /basemap/<commit>/, skipping
   what storage already holds. It never overwrites a stored archive: CDN edges cache byte
   ranges, and mixing two versions of a file corrupts reads.
5. points the "basemap" entry of /data/manifest.json at them, and keeps its other entries;
6. deletes archives in /tiles/ that are older than 30 days and that the manifest doesn't name.

The app uses the new base map from its next page load. Nothing needs purging.
"""

import argparse
import concurrent.futures
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Any

import shapely

from pgtools import build, bunny, geo, publish, schema
from pgtools.schema import Municipality

BUILDS = "https://build-metadata.protomaps.dev/builds.json"
BUILD_URL = "https://build.protomaps.com/{key}"
# The tile schema major version that @protomaps/basemaps in web/ draws. A build with another
# major version needs a matching style first, so change both together.
TILE_SCHEMA_MAJOR = 4

WORLD_MAXZOOM = 8
FINLAND_MAXZOOM = 15
REGION_BUFFER_M = 20_000
# Buffering 3,000 islands by 20 km at once takes 20 s. Merging them with a small buffer first
# takes 1 s. Each simplification moves the edge by at most SIMPLIFY_M.
MERGE_BUFFER_M = 2_000
SIMPLIFY_M = 1_000
REGION = "finland-region.geojson"
# Leaves room for the archive's directories, which the dry run's size doesn't count.
DISK_MARGIN = 1.1

TILES = "tiles"
KEEP_FOR = timedelta(days=30)

# The style's fonts and sprites. A new commit goes to a new folder, which the CDN caches forever.
ASSETS = "basemap"
ASSETS_REPO = "protomaps/basemaps-assets"
ASSETS_COMMIT = "028c18f713baecad011301ff7a69acc39bcc2ae7"
ASSETS_VERSION = ASSETS_COMMIT[:12]
ASSET_FOLDERS = ("fonts/", "sprites/v4/")
UPLOAD_THREADS = 8


class BasemapError(RuntimeError):
    pass


@dataclass(frozen=True)
class Build:
    key: str  # the file name, such as 20261207.pmtiles
    version: str  # the tile schema version, such as 4.15.2

    @property
    def date(self) -> str:
        return self.key.removesuffix(".pmtiles")

    @property
    def url(self) -> str:
        return BUILD_URL.format(key=self.key)


@dataclass(frozen=True)
class Archive:
    name: str
    maxzoom: int
    region: Path | None = None

    def extract_args(self, source: str, output: Path) -> list[str]:
        args = ["extract", source, str(output), f"--maxzoom={self.maxzoom}"]
        if self.region is not None:
            args.append(f"--region={self.region}")
        return args


def _fetch(url: str, method: str = "GET") -> bytes:
    request = urllib.request.Request(url, method=method, headers={"User-Agent": "pg-basemap"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise BasemapError(f"{method} {url}: HTTP {error.code}") from None
    except urllib.error.URLError as error:
        raise BasemapError(f"{method} {url}: {error.reason}") from None


def downloadable(source: Build) -> bool:
    try:
        _fetch(source.url, method="HEAD")
    except BasemapError:
        return False
    return True


def choose_build(listing: list[dict[str, Any]], date: str | None = None) -> Build:
    """The newest listed daily build that can be downloaded, or the build of `date`."""
    builds = sorted(
        (
            Build(item["key"], item["version"])
            for item in listing
            if re.fullmatch(r"\d{8}\.pmtiles", item["key"])
        ),
        key=lambda b: b.key,
        reverse=True,
    )
    if date is not None:
        builds = [b for b in builds if b.date == date]
        if not builds:
            raise BasemapError(f"Protomaps lists no build {date}")
    for candidate in builds:
        if downloadable(candidate):
            break
        print(f"Protomaps lists build {candidate.date}, but it can't be downloaded")
    else:
        raise BasemapError("no Protomaps build can be downloaded")
    if candidate.version.split(".")[0] != str(TILE_SCHEMA_MAJOR):
        raise BasemapError(
            f"build {candidate.date} has tile schema {candidate.version}, and the app's style"
            f" draws {TILE_SCHEMA_MAJOR}.x. Update @protomaps/basemaps in web/ and"
            " TILE_SCHEMA_MAJOR together."
        )
    return candidate


def archives(source: Build, region: Path) -> tuple[Archive, Archive]:
    """The world archive and the Finland archive cut from this build."""
    return (
        Archive(f"world-{source.date}.pmtiles", WORLD_MAXZOOM),
        Archive(f"fi-{source.date}.pmtiles", FINLAND_MAXZOOM, region),
    )


def finland_region(municipalities: list[Municipality]) -> shapely.Geometry:
    """Every municipality, Åland's included, widened by REGION_BUFFER_M, in longitude/latitude.

    The simplifications cost at most 3 × SIMPLIFY_M of the margin.
    """
    land = shapely.union_all(geo.geometries_to_tm35([m.geometry for m in municipalities]))
    merged = land.simplify(SIMPLIFY_M).buffer(MERGE_BUFFER_M).simplify(SIMPLIFY_M)
    region = merged.buffer(REGION_BUFFER_M - MERGE_BUFFER_M).simplify(SIMPLIFY_M)
    # About 1 m. Rounding keeps the file the same across library versions.
    return shapely.set_precision(geo.geometry_from_tm35(region), 1e-5)


def region_geojson(region: shapely.Geometry) -> str:
    feature = {
        "type": "Feature",
        "properties": {},
        "geometry": json.loads(shapely.to_geojson(region)),
    }
    return json.dumps(feature) + "\n"


def clean_local(folder: Path, region: str, keep: set[str]) -> None:
    """Delete local archives of other builds, unfinished extracts, and Finland archives cut
    from another region. Then write the region file."""
    region_path = folder / REGION
    region_changed = not region_path.is_file() or region_path.read_text() != region
    for path in sorted(folder.glob("*.pmtiles*")):
        if path.name not in keep or (region_changed and path.name.startswith("fi-")):
            print(f"Deleting the local {path.name}")
            path.unlink()
    region_path.write_text(region)


def _pmtiles(*args: str, capture: bool = False) -> subprocess.CompletedProcess:
    pmtiles = shutil.which("pmtiles")
    if pmtiles is None:
        raise BasemapError(
            "pmtiles is not installed. Get it from https://github.com/protomaps/go-pmtiles/releases"
        )
    result = subprocess.run([pmtiles, *args], check=False, text=True, capture_output=capture)
    if result.returncode != 0:
        detail = f": {result.stderr.strip()[-500:]}" if capture else ""
        raise BasemapError(f"pmtiles {args[0]} exited with status {result.returncode}{detail}")
    return result


_UNITS = {"B": 1, "kB": 10**3, "MB": 10**6, "GB": 10**9, "TB": 10**12}


def parse_size(output: str) -> int:
    """The archive size in bytes that `pmtiles extract --dry-run` reports."""
    match = re.search(r"archive size of ([\d.]+) (\w+)", output)
    if match is None or match[2] not in _UNITS:
        raise BasemapError(f"no archive size in the pmtiles output: {output.strip()[-300:]}")
    return round(float(match[1]) * _UNITS[match[2]])


def dry_run_size(source: Build, archive: Archive, folder: Path) -> int:
    result = _pmtiles(
        *archive.extract_args(source.url, folder / "dry-run.pmtiles"), "--dry-run", capture=True
    )
    return parse_size(result.stderr + result.stdout)


def check(path: Path, archive: Archive, source: Build) -> None:
    """Check an extracted archive's structure, zoom levels and tile schema."""
    _pmtiles("verify", str(path), capture=True)
    header = json.loads(_pmtiles("show", "--header-json", str(path), capture=True).stdout)
    if header.get("tile_type") != "mvt" or header.get("maxzoom") != archive.maxzoom:
        raise BasemapError(f"{path.name} has an unexpected header: {header}")
    metadata = json.loads(_pmtiles("show", "--metadata", str(path), capture=True).stdout)
    if metadata.get("version") != source.version:
        raise BasemapError(
            f"{path.name} has tile schema {metadata.get('version')}, and Protomaps lists"
            f" {source.version} for build {source.date}"
        )


def extract(source: Build, archive: Archive, folder: Path) -> None:
    """Extract one archive into `folder`, after a dry run checks the disk has room."""
    size = dry_run_size(source, archive, folder)
    free = shutil.disk_usage(folder).free
    if size * DISK_MARGIN > free:
        raise BasemapError(
            f"{archive.name} needs {size / 1e9:.1f} GB, and {folder} has {free / 1e9:.1f} GB free"
        )
    print(f"Extracting {archive.name}, {size / 1e6:,.0f} MB")
    started = time.monotonic()
    part = folder / f"{archive.name}.part"
    part.unlink(missing_ok=True)
    # The progress bar would fill a CI log with carriage returns.
    quiet = () if sys.stderr.isatty() else ("--quiet",)
    _pmtiles(*archive.extract_args(source.url, part), *quiet)
    check(part, archive, source)
    part.rename(folder / archive.name)
    print(f"Extracted {archive.name} in {time.monotonic() - started:.0f} s")


def assets_folder(out: Path) -> Path:
    return out / ASSETS / ASSETS_VERSION


def download_assets(folder: Path) -> None:
    """The pinned fonts and sprites, unless an earlier run downloaded them."""
    if folder.is_dir():
        return
    print(f"Downloading fonts and sprites from {ASSETS_REPO} at {ASSETS_VERSION}")
    body = _fetch(f"https://codeload.github.com/{ASSETS_REPO}/tar.gz/{ASSETS_COMMIT}")
    folder.parent.mkdir(parents=True, exist_ok=True)
    with (
        tempfile.TemporaryDirectory(dir=folder.parent) as tmp,
        tarfile.open(fileobj=io.BytesIO(body), mode="r:gz") as tar,
    ):
        members = []
        for member in tar.getmembers():
            # Drop the archive's top folder, basemaps-assets-<commit>/.
            relative = member.name.partition("/")[2]
            if member.isfile() and relative.startswith(ASSET_FOLDERS):
                member.name = relative
                members.append(member)
        tar.extractall(Path(tmp) / "assets", members=members, filter="data")
        for wanted in ASSET_FOLDERS:
            if not (Path(tmp) / "assets" / wanted).is_dir():
                raise BasemapError(f"{ASSETS_REPO} at {ASSETS_VERSION} has no {wanted}")
        (Path(tmp) / "assets").rename(folder)


def upload_assets(folder: Path, *, dry_run: bool) -> None:
    """Upload the font and sprite files that storage doesn't hold yet, several at a time."""
    root = f"{ASSETS}/{folder.name}"
    by_folder: dict[str, list[Path]] = {}
    for path in sorted(p for p in folder.rglob("*") if p.is_file()):
        by_folder.setdefault(path.parent.relative_to(folder).as_posix(), []).append(path)
    missing = []
    for relative, paths in by_folder.items():
        remote = f"{root}/{relative}"
        stored = {f.name for f in bunny.list_folder(remote)}
        missing += [(path, f"{remote}/{path.name}") for path in paths if path.name not in stored]
    if not missing:
        print(f"/{root}/ is already stored")
    elif dry_run:
        print(f"would upload {len(missing)} files to /{root}/")
    else:
        print(f"Uploading {len(missing)} files to /{root}/")
        with concurrent.futures.ThreadPoolExecutor(UPLOAD_THREADS) as pool:
            for future in [pool.submit(bunny.upload, *pair) for pair in missing]:
                future.result()


def manifest_entry(source: Build, world: Archive, finland: Archive) -> dict[str, Any]:
    assets = f"/{ASSETS}/{ASSETS_VERSION}"
    return {
        "date": f"{source.date[:4]}-{source.date[4:6]}-{source.date[6:]}",
        "version": source.version,
        "world": f"/{TILES}/{world.name}",
        "finland": f"/{TILES}/{finland.name}",
        "glyphs": f"{assets}/fonts/{{fontstack}}/{{range}}.pbf",
        "sprite": f"{assets}/sprites/v4",
    }


def _run(args: argparse.Namespace) -> int:
    source = choose_build(json.loads(_fetch(BUILDS)), args.build)
    print(f"Protomaps build {source.date}, tile schema {source.version}")
    folder: Path = args.out / TILES
    folder.mkdir(parents=True, exist_ok=True)
    region = region_geojson(
        finland_region(schema.read_municipalities(args.data / schema.MUNICIPALITIES))
    )
    stored = {f.name: f.size for f in bunny.list_folder(TILES)} if args.publish else {}

    with tempfile.TemporaryDirectory() as tmp:
        # A dry run changes nothing in build/tiles/, so its region file goes elsewhere.
        region_path = Path(tmp) / REGION if args.dry_run else folder / REGION
        world, finland = archives(source, region_path)
        if args.dry_run:
            region_path.write_text(region)
        else:
            clean_local(folder, region, keep={world.name, finland.name})
        for archive in (world, finland):
            local = folder / archive.name
            if archive.name in stored:
                if local.is_file() and local.stat().st_size != stored[archive.name]:
                    raise BasemapError(
                        f"/{TILES}/{archive.name} is stored with another size than {local}."
                        " A published archive is never replaced."
                    )
                print(f"/{TILES}/{archive.name} is already stored")
            elif local.is_file():
                print(f"{archive.name} is already extracted")
            elif args.dry_run:
                size = dry_run_size(source, archive, Path(tmp))
                print(f"would extract {archive.name}, {size / 1e6:,.0f} MB")
            else:
                extract(source, archive, folder)

    assets = assets_folder(args.out)
    download_assets(assets)
    if not args.publish:
        if not args.dry_run:
            print(f"The base map is in {folder} and {assets}. Add --publish to upload it.")
        return 0

    for archive in (world, finland):
        if archive.name in stored:
            continue
        if args.dry_run:
            print(f"would upload /{TILES}/{archive.name}")
        else:
            bunny.upload(folder / archive.name, f"{TILES}/{archive.name}")
            print(f"uploaded /{TILES}/{archive.name}")
    upload_assets(assets, dry_run=args.dry_run)
    publish.update_manifest(
        {"basemap": manifest_entry(source, world, finland)}, dry_run=args.dry_run
    )
    bunny.prune(TILES, older_than=KEEP_FOR, keep={world.name, finland.name}, dry_run=args.dry_run)
    return 0


def run(args: argparse.Namespace) -> int:
    try:
        return _run(args)
    except (BasemapError, schema.DataError) as error:
        print(f"pg basemap: {error}")
        return 1


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "basemap",
        help="extract the base map, and publish it with --publish",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--build", metavar="YYYYMMDD", help="use this Protomaps build (default: the newest)"
    )
    parser.add_argument(
        "--publish", action="store_true", help="upload the base map and update the manifest"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="only show sizes and what would change; downloads only the fonts and sprites",
    )
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.add_argument(
        "--out", type=Path, default=build.OUT, help="output folder (default: %(default)s)"
    )
    parser.set_defaults(run=run)
