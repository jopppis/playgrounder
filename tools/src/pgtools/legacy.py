"""`pg import-legacy EXPORT`: build data/playgrounds.parquet from a 0.x export.

EXPORT is the folder of CSV files from plan step 2. The 0.x database stored no source IDs,
so each row's source_ref is recovered by matching its point with the raw files 0.x was
built from, which git keeps at tag v0.27.0.

- IDs follow the order in which 0.x created the rows, so an export always gives the same IDs.
- Rows the 0.x admin deleted become tombstones. Admin edits are kept and listed in
  manual_fields.
- An OSM element that 0.x imported twice keeps only its first row.
- Of active playgrounds within 5 m of each other, one stays active: a named one before an
  unnamed one, then the oldest. The others become tombstones.
- An OSM playground whose tags in the raw files say it is private, for customers, indoors or
  charges a fee becomes "excluded" (pgtools.osm).

With --backup FILE it also writes the owner's visits (my_visits.csv) as a 1.0 backup file.
"""

import argparse
import csv
import json
import subprocess
import tempfile
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import geopandas as gpd
import numpy as np
import shapely

from pgtools import geo, osm, schema, validate
from pgtools.schema import Playground

LEGACY_TAG = "v0.27.0"
# 0.x stored 7 decimals, and its points match the raw files within 1 cm.
MATCH_TOLERANCE_M = 1.0
FINNISH_TIME = ZoneInfo("Europe/Helsinki")


@dataclass(frozen=True)
class RawFile:
    """A raw source file of 0.x, at data/playgrounds/<name> in git at LEGACY_TAG."""

    name: str
    source: str  # the 0.x data_source of rows that came from it
    prefix: str
    id_column: str
    name_column: str | None


RAW_FILES = (
    RawFile("helsinki.gpkg", "municipality", "hel", "ID", "Name_fi"),
    RawFile("turku.gpkg", "municipality", "tku", "Id", "Leikkipaikkanimi"),
    RawFile("tampere.json", "municipality", "tre", "ID", None),
    RawFile("oulu.gpkg", "municipality", "oulu", "Tunnus", None),
    RawFile("osm.gpkg", "osm", "osm", "id", "name"),
    RawFile("osm_unnamed.gpkg", "osm", "osm", "id", "name"),
)


class LegacyError(RuntimeError):
    pass


@dataclass
class LegacyRow:
    uuid: str
    lon: float
    lat: float
    original_name: str | None  # before admin edits; the raw files have this one
    name: str | None
    supervised: bool
    city: str | None
    source: str
    created_at: datetime
    active: bool = True
    edited: set[str] = field(default_factory=set)
    changed_at: datetime | None = None


@dataclass
class SourcePoint:
    ref: str
    name: str | None
    file: str
    source: str
    tags: dict[str, str] = field(default_factory=dict)  # an OSM element's tags


# Reading the export


def _csv(folder: Path, name: str) -> list[dict[str, str]]:
    path = folder / name
    if not path.is_file():
        raise LegacyError(f"{path} is missing")
    with path.open(newline="", encoding="utf-8") as file:
        return list(csv.DictReader(file))


def _time(value: str) -> datetime:
    return datetime.fromisoformat(value).astimezone(UTC)


def _text(value: str) -> str | None:
    return value or None


def read_export(folder: Path) -> tuple[list[LegacyRow], list[dict[str, str]]]:
    """All 0.x rows in creation order, with admin edits applied, and pending proposals."""
    every = _csv(folder, "playgrounds.csv")
    active = {r["id"]: r for r in _csv(folder, "active_playgrounds.csv")}
    edits = [e for e in _csv(folder, "edited_playgrounds.csv") if not e["reverted_at"]]
    proposals = _csv(folder, "edit_proposals.csv")

    rows = []
    for r in every:
        view = active.get(r["id"], r)
        rows.append(
            LegacyRow(
                uuid=r["id"],
                lon=float(r["lon"]),
                lat=float(r["lat"]),
                original_name=_text(r["name"]),
                name=_text(view["name"]),
                supervised=view["has_supervised_activities"] == "t",
                city=_text(r["city"]),
                source=r["data_source"],
                created_at=_time(r["created_at"]),
                active=r["id"] in active,
                changed_at=_time(r["created_at"]),
            )
        )
    by_uuid = {row.uuid: row for row in rows}
    if missing := set(active) - set(by_uuid):
        raise LegacyError(f"{len(missing)} active rows are missing from playgrounds.csv")

    deleted_by_edit = set()
    for edit in sorted(edits, key=lambda e: e["created_at"]):
        row = by_uuid.get(edit["original_id"])
        if row is None:
            raise LegacyError(f"an edit refers to unknown playground {edit['original_id']}")
        row.changed_at = max(row.changed_at, _time(edit["created_at"]))
        if edit["is_deleted"] == "t":
            deleted_by_edit.add(row.uuid)
        if edit["name"]:
            row.edited.add("name")
        if edit["has_supervised_activities"]:
            row.edited.add("supervised")
    deleted = {row.uuid for row in rows if not row.active}
    if deleted != deleted_by_edit:
        raise LegacyError(
            "active_playgrounds.csv does not match the deletions in edited_playgrounds.csv"
        )
    if unknown := {row.source for row in rows} - {"osm", "municipality", "community"}:
        raise LegacyError(f"unknown 0.x data_source {sorted(unknown)}")

    rows.sort(key=lambda row: (row.created_at, row.uuid))
    pending = [p for p in proposals if p["status"] == "pending"]
    return rows, pending


# Reading the raw source files


def extract_raw_files(folder: Path) -> None:
    """Copy the raw files out of git at LEGACY_TAG."""
    for raw in RAW_FILES:
        result = subprocess.run(
            ["git", "show", f"{LEGACY_TAG}:data/playgrounds/{raw.name}"],
            cwd=schema.REPO,
            capture_output=True,
            check=False,
        )
        if result.returncode != 0:
            raise LegacyError(f"git show {LEGACY_TAG}: {result.stderr.decode().strip()}")
        (folder / raw.name).write_bytes(result.stdout)


def read_sources(folder: Path) -> tuple[list[SourcePoint], np.ndarray]:
    """Every raw point, and the points in ETRS-TM35FIN as 0.x computed them."""
    points: list[SourcePoint] = []
    geometries = []
    for raw in RAW_FILES:
        frame = gpd.read_file(folder / raw.name)
        if raw.prefix == "osm":
            refs = "osm:" + frame["element"] + "/" + frame["id"].astype(str)
        else:
            refs = f"{raw.prefix}:" + frame[raw.id_column].astype(str)
        names = frame[raw.name_column] if raw.name_column else [None] * len(frame)
        if raw.prefix == "osm":
            columns = frame.drop(columns=["element", "id", "geometry"]).to_dict("records")
            tags = [{k: v for k, v in c.items() if isinstance(v, str)} for c in columns]
        else:
            tags = [{}] * len(frame)
        for ref, name, tags_ in zip(refs, names, tags, strict=True):
            points.append(
                SourcePoint(
                    ref, name if isinstance(name, str) else None, raw.name, raw.source, tags_
                )
            )
        # 0.x took OSM areas' centroids in ETRS-TM35FIN. Centroids also drop the Z of points.
        geometries.append(frame.geometry.to_crs(3067).centroid.values)
    return points, np.concatenate(geometries)


# Matching


def match(
    rows: list[LegacyRow], sources: list[SourcePoint], source_geometries: np.ndarray
) -> dict[str, SourcePoint]:
    """Each OSM and municipal row's raw point.

    Rows are taken in order. A raw point no earlier row took wins, then one with the row's
    name, then the nearest. A raw point can still match twice: 0.x joined OSM areas with
    municipalities, so an area touching two municipality polygons became two rows."""
    tree = shapely.STRtree(source_geometries)
    wanted = [row for row in rows if row.source in ("osm", "municipality")]
    points = geo.to_tm35([row.lon for row in wanted], [row.lat for row in wanted])
    taken: set[int] = set()
    found: dict[str, SourcePoint] = {}
    for row, point in zip(wanted, points, strict=True):
        candidates = [
            i
            for i in tree.query(point, predicate="dwithin", distance=MATCH_TOLERANCE_M)
            if sources[i].source == row.source
        ]
        if candidates:
            best = min(
                candidates,
                key=lambda i: (
                    i in taken,
                    sources[i].name != row.original_name,
                    shapely.distance(point, source_geometries[i]),
                    sources[i].ref,
                ),
            )
            taken.add(best)
            found[row.uuid] = sources[best]
    return found


# Converting


@dataclass
class Result:
    rows: list[Playground]
    id_of: dict[str, int]  # 0.x UUID to 1.0 ID, for every 0.x row
    imported_twice: list[tuple[LegacyRow, str]]
    duplicates: list[tuple[Playground, Playground, float]]  # kept, made a tombstone, metres
    excluded: list[tuple[Playground, str]]  # and the tag that left it out
    names_tidied: int


def tidy_name(name: str | None) -> str | None:
    """Collapse runs of spaces and trim. A blank name means no name."""
    if name is None:
        return None
    return " ".join(name.split()) or None


def convert(rows: list[LegacyRow], matches: dict[str, SourcePoint]) -> Result:
    id_of: dict[str, int] = {}
    by_ref: dict[str, Playground] = {}
    imported_twice: list[tuple[LegacyRow, str]] = []
    playgrounds: list[Playground] = []
    names_tidied = 0
    for row in rows:
        source = "manual" if row.source == "community" else row.source
        ref = matches[row.uuid].ref if source != "manual" else None
        name = tidy_name(row.name)
        names_tidied += name != row.name
        playground = Playground(
            id=len(playgrounds) + 1,
            lon=row.lon,
            lat=row.lat,
            name=name,
            source=source,
            source_ref=ref,
            # 0.x stored false for "unknown". Only the Helsinki region data and the admin's
            # own edits say either way.
            supervised=row.supervised
            if "supervised" in row.edited or (ref and ref.startswith("hel:"))
            else None,
            manual_fields=sorted(row.edited),
            status="active" if row.active else "deleted",
            updated_at=row.changed_at or row.created_at,
        )
        first = by_ref.get(ref) if ref else None
        if first is None:
            playgrounds.append(playground)
            id_of[row.uuid] = playground.id
            if ref:
                by_ref[ref] = playground
            continue
        # The same element again. If the admin deleted the first copy, this one carries on.
        imported_twice.append((row, ref))
        id_of[row.uuid] = first.id
        if playground.active and not first.active:
            playground.id = first.id
            playgrounds[playgrounds.index(first)] = by_ref[ref] = playground

    duplicates = tombstone_duplicates(playgrounds)
    replaced_by = {dropped.id: kept.id for kept, dropped, _ in duplicates}
    id_of = {uuid: replaced_by.get(id_, id_) for uuid, id_ in id_of.items()}
    excluded = exclude(playgrounds, {m.ref: m.tags for m in matches.values()})
    return Result(playgrounds, id_of, imported_twice, duplicates, excluded, names_tidied)


def tombstone_duplicates(rows: list[Playground]) -> list[tuple[Playground, Playground, float]]:
    """Keep one active playground of each group closer than the duplicate distance:
    a named one before an unnamed one, then the oldest. The others become tombstones."""
    active = [r for r in rows if r.active]
    points = geo.to_tm35([r.lon for r in active], [r.lat for r in active])
    pairs = geo.close_pairs(points, validate.DUPLICATE_DISTANCE_M)
    dropped = []
    for group in geo.clusters(len(active), pairs):
        keep = min(group, key=lambda i: (active[i].name is None, active[i].id))
        for i in group:
            if i != keep:
                active[i].status = "deleted"
                gap = float(shapely.distance(points[keep], points[i]))
                dropped.append((active[keep], active[i], gap))
    return dropped


def exclude(
    rows: list[Playground], tags: dict[str, dict[str, str]]
) -> list[tuple[Playground, str]]:
    """Make each active OSM playground that the map leaves out "excluded"."""
    excluded = []
    for row in rows:
        if row.active and row.source == "osm" and (why := osm.left_out(tags[row.source_ref])):
            row.status = "excluded"
            excluded.append((row, why))
    return excluded


# The owner's visits as a backup file


def backup(visits_csv: Path, id_of: dict[str, int], exported_at: datetime) -> dict:
    """A 1.0 backup file (docs/data.md) holding the visits in a 0.x my_visits.csv.

    0.x had one visit per playground. Two can land on one 1.0 playground if they were
    duplicates; their dates are combined and the rating changed last wins."""
    by_playground: dict[int, list[dict[str, str]]] = {}
    for v in _csv(visits_csv.parent, visits_csv.name):
        if v["playground_id"] not in id_of:
            raise LegacyError(f"a visit refers to unknown playground {v['playground_id']}")
        by_playground.setdefault(id_of[v["playground_id"]], []).append(v)

    visits = []
    for playground_id, old in sorted(by_playground.items()):

        def changed(v: dict[str, str]) -> datetime:
            return max(_time(t) for t in (v["visited_at"], v["rating_updated_at"]) if t)

        visit: dict = {
            "playgroundId": playground_id,
            "dates": sorted(
                {_time(v["visited_at"]).astimezone(FINNISH_TIME).date().isoformat() for v in old}
            ),
        }
        rated = [v for v in old if v["rating"]]
        if rated:
            visit["rating"] = int(max(rated, key=changed)["rating"])
        if notes := [v["notes"] for v in old if v["notes"]]:
            visit["note"] = "\n\n".join(notes)
        visit["updatedAt"] = _iso(max(changed(v) for v in old))
        visits.append(visit)
    return {
        "format": "playgrounder-backup",
        "version": 1,
        "exportedAt": _iso(exported_at),
        "visits": visits,
        "edits": [],
        "settings": {},
    }


def _iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# Command


def report(rows: list[LegacyRow], matches: dict[str, SourcePoint], result: Result) -> list[str]:
    active_before = sum(r.active for r in rows)
    statuses = Counter(r.status for r in result.rows)
    twice_active = sum(r.active for r, _ in result.imported_twice)
    by_file = Counter(m.file for m in matches.values())
    by_tag = Counter(why for _, why in result.excluded)

    def named(p: Playground) -> str:
        return f"id {p.id} {p.source_ref or p.source} {p.name or '(no name)'!r}"

    return [
        f"0.x export: {len(rows):,} playgrounds, {active_before:,} active,"
        f" {len(rows) - active_before} deleted by the admin,"
        f" {sum(bool(r.edited) for r in rows)} edited by the admin.",
        "",
        f"Matched with the raw files at {LEGACY_TAG} (within {MATCH_TOLERANCE_M:g} m):",
        *(f"  {name:<17} {count:>6,}" for name, count in sorted(by_file.items())),
        f"  {'none':<17} {sum(r.source == 'community' for r in rows):>6,}"
        "  added by a user, source manual",
        "",
        f"Imported twice by 0.x; one record kept ({len(result.imported_twice)}):",
        *(f"  {ref} {r.name or '(no name)'!r}, {r.city}" for r, ref in result.imported_twice),
        "",
        f"Active playgrounds within {validate.DUPLICATE_DISTANCE_M:g} m of another;"
        f" the first stays, the second becomes a tombstone ({len(result.duplicates)}):",
        *(f"  {named(k)}  /  {named(d)}  {gap:.2f} m" for k, d, gap in result.duplicates),
        "",
        f"OSM playgrounds left out as private, for customers, indoors or with a fee;"
        f" they become excluded ({len(result.excluded)}), by the tag that decides it:",
        *(f"  {tag:<17} {count:>6,}" for tag, count in sorted(by_tag.items())),
        "Of them, the named ones:",
        *(f"  {named(p)}  {why}" for p, why in result.excluded if p.name),
        "",
        f"Names with extra spaces tidied: {result.names_tidied}.",
        "",
        f"Result: {len(result.rows):,} rows, {statuses['active']:,} active,"
        f" {statuses['excluded']:,} excluded, {statuses['deleted']:,} deleted.",
        f"Active: {active_before:,} in 0.x - {twice_active} imported twice"
        f" - {len(result.duplicates)} duplicates - {len(result.excluded)} left out"
        f" = {statuses['active']:,}.",
    ]


def run(args: argparse.Namespace) -> int:
    out: Path = args.data / schema.PLAYGROUNDS
    if out.exists() and not args.force:
        print(f"pg import-legacy: {out} exists and may hold later changes. --force replaces it.")
        return 1
    try:
        rows, pending = read_export(args.export)
        if pending:
            # 1.0 has no changes file format yet (plan step 29) to carry them over in.
            raise LegacyError(
                f"{len(pending)} 0.x proposals are pending. Approve or reject them in 0.x,"
                " then export again."
            )
        with tempfile.TemporaryDirectory() as tmp:
            folder = args.sources
            if folder is None:
                folder = Path(tmp)
                extract_raw_files(folder)
            sources, geometries = read_sources(folder)
        matches = match(rows, sources, geometries)
    except LegacyError as error:
        print(f"pg import-legacy: {error}")
        return 1

    unmatched = [r for r in rows if r.source != "community" and r.uuid not in matches]
    if unmatched:
        print(f"{len(unmatched)} rows match no raw point within {MATCH_TOLERANCE_M:g} m:")
        for r in unmatched:
            print(f"  {r.uuid} {r.source} {r.name!r} ({r.lon}, {r.lat}) {r.city}")
        return 1

    result = convert(rows, matches)
    schema.write_playgrounds(result.rows, out)
    print("\n".join(report(rows, matches, result)))
    print(f"Wrote {out}.")
    if args.backup:
        visits = backup(args.export / "my_visits.csv", result.id_of, datetime.now(UTC))
        args.backup.write_text(json.dumps(visits, ensure_ascii=False, indent=2) + "\n")
        print(f"Wrote {len(visits['visits'])} visits to {args.backup}.")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "import-legacy",
        help="build the playground data from a 0.x export",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("export", type=Path, help="folder with the 0.x export CSV files")
    parser.add_argument(
        "--sources",
        type=Path,
        help=f"folder with the raw source files (default: from git at {LEGACY_TAG})",
    )
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.add_argument("--force", action="store_true", help="replace an existing file")
    parser.add_argument("--backup", type=Path, help="also write my_visits.csv as a backup file")
    parser.set_defaults(run=run)
