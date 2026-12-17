"""`pg validate`: check the master data in data/.

Exits with status 1 and lists every problem if any check fails. docs/data.md
describes the rules.
"""

import argparse
from collections import Counter
from pathlib import Path

import numpy as np
import shapely

from pgtools import geo, schema
from pgtools.schema import Municipality, Playground, Review

# Longitude and latitude limits of Finland, Åland included, with a margin.
FINLAND_BBOX = (19.0, 59.3, 31.6, 70.1)
# Active playgrounds closer than this are taken to be duplicates.
DUPLICATE_DISTANCE_M = 5.0
# How far outside a municipality's boundary an active playground may be. The 1:1,000,000
# boundaries are coarse along the coast, so piers and shore parks can fall just outside.
MAX_OUTSIDE_M = 2000.0


def _describe(row: Playground) -> str:
    name = f" {schema.quote(row.name)}" if row.name else ""
    return f"id {row.id}{name}"


def check_playgrounds(rows: list[Playground], municipalities: list[Municipality]) -> list[str]:
    problems: list[str] = []
    ids = [r.id for r in rows]
    if ids != sorted(ids):
        problems.append("rows are not sorted by id")
    for id_, count in Counter(ids).items():
        if count > 1:
            problems.append(f"id {id_} is used {count} times")
    refs = Counter(r.source_ref for r in rows if r.source_ref is not None)
    for ref, count in refs.items():
        if count > 1:
            problems.append(f"source_ref {ref} is used {count} times")

    west, south, east, north = FINLAND_BBOX
    for r in rows:
        where = _describe(r)
        if r.id <= 0:
            problems.append(f"{where}: id must be positive")
        if r.source not in schema.SOURCES:
            problems.append(f"{where}: unknown source {r.source!r}")
        if r.status not in schema.STATUSES:
            problems.append(f"{where}: unknown status {r.status!r}")
        if r.status == "excluded" and r.source != "osm":
            problems.append(f"{where}: only an osm playground can be excluded")
        problems += [f"{where}: {p}" for p in _ref_problems(r)]
        if r.name is not None and r.name != (tidy := schema.tidy_name(r.name)):
            stored = schema.quote(tidy) if tidy else "no name"
            problems.append(f"{where}: the name is not tidy; tidied, it would be {stored}")
        if unknown := sorted(set(r.manual_fields) - set(schema.MANUAL_FIELDS)):
            problems.append(f"{where}: unknown manual_fields {unknown}")
        if len(set(r.manual_fields)) != len(r.manual_fields):
            problems.append(f"{where}: manual_fields lists a value twice")
        if r.rev < 1:
            problems.append(f"{where}: rev must be at least 1")
        if not (west <= r.lon <= east and south <= r.lat <= north):
            problems.append(f"{where}: ({r.lon}, {r.lat}) is outside Finland's bounding box")

    active = [r for r in rows if r.active]
    if active:
        points = geo.to_tm35([r.lon for r in active], [r.lat for r in active])
        problems += _far_from_municipalities(active, points, municipalities)
        for i, j, gap in geo.close_pairs(points, DUPLICATE_DISTANCE_M):
            problems.append(
                f"{_describe(active[i])} and {_describe(active[j])} are {gap:.1f} m apart;"
                f" active playgrounds must be at least {DUPLICATE_DISTANCE_M:g} m apart"
            )
    return problems


def _ref_problems(r: Playground) -> list[str]:
    ref = r.source_ref
    if r.source == "osm" and not (ref and schema.OSM_REF.fullmatch(ref)):
        return [f"source osm needs a source_ref like osm:way/123, not {ref!r}"]
    if r.source == "municipality" and not (ref and schema.MUNICIPAL_REF.fullmatch(ref)):
        datasets = ", ".join(f"{d}:" for d in schema.MUNICIPAL_DATASETS)
        return [f"source municipality needs a source_ref starting with {datasets} not {ref!r}"]
    if r.source == "manual" and ref is not None:
        return [f"source manual has no source_ref, not {ref!r}"]
    return []


def _far_from_municipalities(
    active: list[Playground], points: np.ndarray, municipalities: list[Municipality]
) -> list[str]:
    if not municipalities:
        return ["there are no municipalities to check playground locations against"]
    areas = geo.geometries_to_tm35([m.geometry for m in municipalities])
    found, _ = shapely.STRtree(areas).query_nearest(
        points, max_distance=MAX_OUTSIDE_M, return_distance=True
    )
    near = set(found[0].tolist())
    return [
        f"{_describe(r)}: ({r.lon}, {r.lat}) is more than {MAX_OUTSIDE_M:g} m"
        " from every Finnish municipality"
        for i, r in enumerate(active)
        if i not in near
    ]


def check_reviews(reviews: list[Review], playgrounds: list[Playground]) -> list[str]:
    """Review links: each URL once, on its site as stored, and about a playground in the data.
    A link to a playground that isn't active stays until pg reviews-sync runs, so that the other
    syncs needn't touch the links, and pg build leaves it out. Only a person unlinks a review or
    adds one without a title."""
    problems = []
    urls = [r.url for r in reviews]
    if urls != sorted(urls):
        problems.append("review links are not sorted by url")
    for url, count in Counter(urls).items():
        if count > 1:
            problems.append(f"review {url} is listed {count} times")
    ids = {p.id for p in playgrounds}
    for r in reviews:
        host = schema.REVIEW_SITES.get(r.site)
        if host is None:
            problems.append(f"review {r.url}: unknown site {r.site!r}")
        elif schema.review_url(r.url) != (r.url, r.site):
            problems.append(f"review {r.url}: not an address on {r.site}, https://{host}/")
        if r.playground_id is None and not r.manual:
            problems.append(f"review {r.url}: only a person unlinks a review")
        elif r.playground_id is not None and r.playground_id not in ids:
            problems.append(f"review {r.url}: no playground has id {r.playground_id}")
        if r.title is None and not r.manual:
            problems.append(f"review {r.url}: no title")
        elif r.title is not None and not r.title.strip():
            problems.append(f"review {r.url}: the title is empty")
    return problems


def check_municipalities(rows: list[Municipality]) -> list[str]:
    problems = []
    for code, count in Counter(m.code for m in rows).items():
        if count > 1:
            problems.append(f"municipality {code} is listed {count} times")
    for m in rows:
        if not (len(m.code) == 3 and m.code.isdigit()):
            problems.append(f"municipality {m.code!r}: the code must be three digits")
        if not m.name_fi or not m.name_sv:
            problems.append(f"municipality {m.code}: a name is missing")
        if not shapely.is_valid(m.geometry) or m.geometry.geom_type not in (
            "Polygon",
            "MultiPolygon",
        ):
            problems.append(f"municipality {m.code} {m.name_fi}: the geometry is not a valid area")
    return problems


def run(args: argparse.Namespace) -> int:
    data: Path = args.data
    try:
        municipalities = schema.read_municipalities(data / schema.MUNICIPALITIES)
        playgrounds = schema.read_playgrounds(data / schema.PLAYGROUNDS)
        reviews = schema.read_reviews(data / schema.REVIEWS)
    except schema.DataError as error:
        print(f"pg validate: {error}")
        return 1
    problems = check_municipalities(municipalities)
    problems += check_playgrounds(playgrounds, municipalities)
    problems += check_reviews(reviews, playgrounds)
    for problem in problems:
        print(problem)
    count = Counter(r.status for r in playgrounds)
    summary = (
        f"{len(playgrounds):,} playgrounds ({count['active']:,} active,"
        f" {count['excluded']:,} excluded, {count['deleted']:,} deleted)"
        f" in {len(municipalities)} municipalities, {len(reviews):,} review links"
    )
    if problems:
        print(f"{summary}: {len(problems)} problems")
        return 1
    print(f"{summary}: valid")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "validate",
        help="check the master data",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.set_defaults(run=run)
