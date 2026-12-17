"""`pg dump FILE`: print a master data file as text, one line per row.

git uses it to show changes to the .parquet files in data/. To turn that on in a clone,
run this from the repo root:

    git config diff.parquet.textconv "uv run --quiet pg dump"
    git config diff.parquet.cachetextconv true
"""

import argparse
import hashlib
import sys
from collections.abc import Iterator
from pathlib import Path

import shapely

from pgtools import schema


def _cell(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, list):
        return ",".join(value)
    return str(value).replace("\t", " ").replace("\n", " ")


def playground_lines(path: Path) -> Iterator[str]:
    yield "\t".join(
        [
            "id",
            "lon",
            "lat",
            "status",
            "source",
            "source_ref",
            "name",
            "supervised",
            "manual_fields",
            "rev",
            "updated_at",
        ]
    )
    for r in schema.read_playgrounds(path):
        cells = [
            r.id,
            f"{r.lon:.{schema.COORDINATE_DECIMALS}f}",
            f"{r.lat:.{schema.COORDINATE_DECIMALS}f}",
            r.status,
            r.source,
            r.source_ref,
            r.name,
            r.supervised,
            r.manual_fields,
            r.rev,
            r.updated_at.isoformat(timespec="milliseconds"),
        ]
        yield "\t".join(_cell(c) for c in cells)


def municipality_lines(path: Path) -> Iterator[str]:
    yield f"# boundaries: {schema.municipality_boundaries(path)}"
    yield "\t".join(["code", "name_fi", "name_sv", "vertices", "bbox", "geometry_sha256"])
    for m in schema.read_municipalities(path):
        bbox = ",".join(f"{v:.4f}" for v in shapely.bounds(m.geometry))
        wkb = shapely.to_wkb(m.geometry, output_dimension=2, byte_order=1, flavor="iso")
        cells = [
            m.code,
            m.name_fi,
            m.name_sv,
            shapely.get_num_coordinates(m.geometry),
            bbox,
            hashlib.sha256(wkb).hexdigest()[:16],
        ]
        yield "\t".join(_cell(c) for c in cells)


def review_lines(path: Path) -> Iterator[str]:
    yield "\t".join(["url", "site", "playground_id", "manual", "title"])
    for r in schema.read_reviews(path):
        cells = [r.url, r.site, r.playground_id, r.manual, r.title]
        yield "\t".join(_cell(c) for c in cells)


def lines(path: Path) -> Iterator[str]:
    kind = schema.file_kind(path)
    if kind == "playgrounds":
        return playground_lines(path)
    if kind == "reviews":
        return review_lines(path)
    return municipality_lines(path)


def run(args: argparse.Namespace) -> int:
    try:
        for line in lines(args.file):
            sys.stdout.write(line + "\n")
    except schema.DataError as error:
        print(f"pg dump: {error}", file=sys.stderr)
        return 1
    except BrokenPipeError:
        sys.stderr.close()
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "dump",
        help="print a data file as text (git diff driver)",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("file", type=Path)
    parser.set_defaults(run=run)
