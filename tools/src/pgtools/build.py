"""`pg build`: turn the master data into the files the app loads.

Writes build/data/ at the repo root:

- playgrounds.<hash>.json: the active playgrounds as one GeoJSON FeatureCollection, each
  with its municipality and its links to reviews on other sites, and an index of the
  municipalities. The hash is of the content,
  so the file can be cached forever.
- manifest.json: names the playground file. The app loads it first, and it is never cached.

docs/data.md describes both. The same master data always gives the same bytes.
"""

import argparse
import gzip
import hashlib
import json
from collections.abc import Sequence
from datetime import UTC
from pathlib import Path
from typing import Any

import shapely

from pgtools import geo, schema, validate
from pgtools.schema import Municipality, Playground, Review

OUT = schema.REPO / "build"
# 6 decimals is about 10 cm.
DECIMALS = 6
MANIFEST = "manifest.json"
MANIFEST_FORMAT = 1
DATA_PATH = "/data/"


class BuildError(RuntimeError):
    pass


def assign_municipalities(
    rows: list[Playground], municipalities: list[Municipality]
) -> list[Municipality]:
    """The municipality each playground is in, or the nearest one for a point just outside."""
    areas = geo.geometries_to_tm35([m.geometry for m in municipalities])
    points = geo.to_tm35([r.lon for r in rows], [r.lat for r in rows])
    nearest = shapely.STRtree(areas).query_nearest(points, all_matches=False)
    by_row = dict(zip(nearest[0].tolist(), nearest[1].tolist(), strict=True))
    return [municipalities[by_row[i]] for i in range(len(rows))]


def feature(
    row: Playground, municipality: Municipality, reviews: Sequence[Review] = ()
) -> dict[str, Any]:
    properties: dict[str, Any] = {}
    if row.name is not None:
        properties["name"] = row.name
    properties["municipality"] = municipality.code
    properties["source"] = row.source
    if row.supervised is not None:
        properties["supervised"] = row.supervised
    properties["rev"] = row.rev
    if reviews:
        properties["reviews"] = [
            {"site": r.site, "url": r.url} for r in sorted(reviews, key=lambda r: (r.site, r.url))
        ]
    return {
        "type": "Feature",
        "id": row.id,
        "geometry": {
            "type": "Point",
            "coordinates": [round(row.lon, DECIMALS), round(row.lat, DECIMALS)],
        },
        "properties": properties,
    }


def municipality_index(municipalities: list[Municipality]) -> dict[str, Any]:
    return {
        m.code: {
            "fi": m.name_fi,
            "sv": m.name_sv,
            "bbox": [round(v, 4) for v in shapely.bounds(m.geometry).tolist()],
        }
        for m in municipalities
    }


def playground_file(
    rows: list[Playground], municipalities: list[Municipality], reviews: Sequence[Review] = ()
) -> bytes:
    active = [r for r in rows if r.active]
    where = assign_municipalities(active, municipalities)
    links: dict[int, list[Review]] = {}
    for review in reviews:
        if review.playground_id is not None:
            links.setdefault(review.playground_id, []).append(review)
    collection = {
        "type": "FeatureCollection",
        # A foreign member, which GeoJSON allows: municipality code to names and bounds.
        "municipalities": municipality_index(municipalities),
        "features": [
            feature(r, m, links.get(r.id, [])) for r, m in zip(active, where, strict=True)
        ],
    }
    return json.dumps(collection, ensure_ascii=False, separators=(",", ":")).encode()


def manifest(file_name: str, rows: list[Playground]) -> dict[str, Any]:
    active = [r for r in rows if r.active]
    updated = max(r.updated_at for r in rows).astimezone(UTC)
    return {
        "format": MANIFEST_FORMAT,
        "playgrounds": {
            "url": DATA_PATH + file_name,
            "count": len(active),
            "updatedAt": updated.isoformat(timespec="seconds").replace("+00:00", "Z"),
        },
    }


def build(data: Path, out: Path) -> tuple[Path, dict[str, Any]]:
    municipalities = schema.read_municipalities(data / schema.MUNICIPALITIES)
    rows = schema.read_playgrounds(data / schema.PLAYGROUNDS)
    reviews = schema.read_reviews(data / schema.REVIEWS)
    problems = validate.check_municipalities(municipalities)
    problems += validate.check_playgrounds(rows, municipalities)
    problems += validate.check_reviews(reviews, rows)
    if problems:
        raise BuildError(f"the data has {len(problems)} problems; run pg validate")

    body = playground_file(rows, municipalities, reviews)
    name = f"playgrounds.{hashlib.sha256(body).hexdigest()[:12]}.json"
    folder = out / "data"
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("playgrounds.*.json"):
        old.unlink()
    (folder / name).write_bytes(body)
    contents = manifest(name, rows)
    (folder / MANIFEST).write_text(json.dumps(contents, indent=2) + "\n")
    return folder / name, contents


def run(args: argparse.Namespace) -> int:
    try:
        path, contents = build(args.data, args.out)
    except (BuildError, schema.DataError) as error:
        print(f"pg build: {error}")
        return 1
    body = path.read_bytes()
    print(
        f"Wrote {path}: {contents['playgrounds']['count']:,} playgrounds,"
        f" {len(body) // 1024} KB, {len(gzip.compress(body, 9)) // 1024} KB gzipped."
    )
    print(f"Wrote {path.parent / MANIFEST}.")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "build",
        help="build the files the app loads",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.add_argument(
        "--out", type=Path, default=OUT, help="output folder (default: %(default)s)"
    )
    parser.set_defaults(run=run)
