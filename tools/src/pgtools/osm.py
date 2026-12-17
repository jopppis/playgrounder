"""`pg osm-sync`: bring the OSM playgrounds in data/ up to date with OpenStreetMap.

It makes one Overpass request for every leisure=playground in Finland, then:

- updates the records it finds by source_ref: their name, their point when it moved 5 m or
  more, and whether they are excluded. Fields in manual_fields stay as a person set them;
- makes a record a tombstone when its element is gone from OSM. When one new element is
  within 30 m of it, and of no other such record, the element was mapped again: the record
  takes the element's source_ref and keeps its ID;
- adds new elements, except ones within 200 m of a municipal record, where the city's
  data comes first, and ones the map leaves out. Named elements go first, then nodes, ways
  and relations. One within 30 m of a record goes to the report for review. --add adds it
  anyway, and --ignore records it as a tombstone, so that it isn't proposed again. One
  within 30 m only of new elements added before it is a double, recorded as a tombstone;
- makes an active OSM record a tombstone when it is within 200 m of a municipal record, or
  within 100 m of a playground that comes before it: a municipal or manual one, an element
  named in --add, then named records, then older IDs. Municipal and manual records stay,
  however close.

It writes nothing if more than 5% of the active OSM records would go, as tombstones, also
for spacing, or excluded, because a partial Overpass response looks like playgrounds vanishing.
--allow-removals lifts that limit. Nor does it write anything if Overpass reports a problem
or the result fails pg validate.

Once it has a response, it writes the report, report.md, and keeps the response,
overpass.json, for --from. docs/data.md describes the rules. Run it by hand: RUNBOOK.md,
"Sync with OpenStreetMap", has the steps.
"""

import argparse
import json
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import shapely

from pgtools import build, geo, schema, validate
from pgtools.schema import Municipality, Playground

# access values that keep the public out. permissive, yes and no tag at all stay.
NOT_PUBLIC = frozenset({"private", "customers", "no", "residents", "students", "permit"})


def left_out(tags: Mapping[str, str | None]) -> str | None:
    """Why the map leaves out an OSM playground with these tags, as the tag that decides
    it, such as "access=private", or None when the map shows it."""
    access = tags.get("access")
    if access in NOT_PUBLIC:
        return f"access={access}"
    indoor = tags.get("indoor")
    if indoor is not None and indoor != "no":
        return f"indoor={indoor}"
    if tags.get("location") == "indoor":
        return "location=indoor"
    if tags.get("fee") == "yes":
        return "fee=yes"
    return None


OVERPASS = "https://overpass-api.de/api/interpreter"
QUERY = """[out:json][timeout:300];
area["ISO3166-1"="FI"][admin_level=2]->.fi;
nwr[leisure=playground](area.fi);
out tags geom;
"""
OUT = schema.REPO / "build" / "osm"
RESPONSE = "overpass.json"
REPORT = "report.md"

# A new element within this of a municipal record of any status isn't added: the city's
# data comes first, named or not, and also when it says a playground is gone.
OPEN_DATA_M = 200.0
# No two active playgrounds closer than this, unless both are municipal or manual.
SPACING_M = 100.0
MIN_MOVE_M = 5.0
NEAR_M = 30.0
MAX_LOSS = 0.05
# Longer lists in the report are cut here. The diff of data/ shows every change.
REPORT_LIMIT = 50


class SyncError(RuntimeError):
    pass


@dataclass(frozen=True)
class Element:
    ref: str
    lon: float
    lat: float
    tags: dict[str, str]

    @property
    def name(self) -> str | None:
        """The Finnish name, or the name in OSM's local language where there is none."""
        tags = self.tags
        return schema.tidy_name(tags.get("name:fi")) or schema.tidy_name(tags.get("name"))

    @property
    def supervised(self) -> None:
        """Unknown: OSM sync doesn't read supervised=*, which one element in Finland has."""
        return None


# Overpass


def fetch() -> bytes:
    data = urllib.parse.urlencode({"data": QUERY}).encode()
    request = urllib.request.Request(OVERPASS, data=data, headers={"User-Agent": "pg-osm-sync"})
    try:
        with urllib.request.urlopen(request, timeout=420) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise SyncError(f"Overpass: HTTP {error.code} {error.reason}") from None
    except (urllib.error.URLError, OSError) as error:
        raise SyncError(f"Overpass: {getattr(error, 'reason', error)}") from None


def parse(body: bytes) -> tuple[list[Element], str]:
    """The elements in an Overpass response, and when its OSM data is from."""
    try:
        response = json.loads(body)
        raw = response["elements"]
    except ValueError, KeyError, TypeError:
        raise SyncError("the Overpass response is not the JSON it should be") from None
    # Overpass reports a timeout or a memory limit that cut the result short in "remark".
    if remark := response.get("remark"):
        raise SyncError(f"Overpass cut the result short: {remark}")
    elements = [
        Element(f"osm:{e['type']}/{e['id']}", *_point(e), dict(e.get("tags", {}))) for e in raw
    ]
    return elements, response.get("osm3s", {}).get("timestamp_osm_base", "unknown")


def _point(element: dict[str, Any]) -> tuple[float, float]:
    """A node's point, a way's centroid as 0.x computed it, or a relation's bounds centre."""
    if element["type"] == "node":
        return element["lon"], element["lat"]
    if element["type"] == "way":
        nodes = [p for p in element.get("geometry", []) if p]
        line = shapely.get_coordinates(
            geo.to_tm35([p["lon"] for p in nodes], [p["lat"] for p in nodes])
        )
        if len(line) >= 4 and (line[0] == line[-1]).all():
            shape = shapely.Polygon(line)
            if shape.area == 0:
                shape = shapely.LineString(line)
        elif len(line) >= 2:
            shape = shapely.LineString(line)
        else:
            shape = shapely.Point(line[0])
        centroid = geo.geometry_from_tm35(shape.centroid)
        return centroid.x, centroid.y
    bounds = element["bounds"]
    return (bounds["minlon"] + bounds["maxlon"]) / 2, (bounds["minlat"] + bounds["maxlat"]) / 2


# Syncing


@dataclass
class Outcome:
    rows: list[Playground]
    active_before: int  # active OSM records before the sync
    added: list[Playground] = field(default_factory=list)
    remapped: list[tuple[Playground, Playground, float]] = field(default_factory=list)
    renamed: list[tuple[Playground, Playground]] = field(default_factory=list)
    moved: list[tuple[Playground, float]] = field(default_factory=list)
    excluded: list[tuple[Playground, str]] = field(default_factory=list)  # and the tag
    back: list[Playground] = field(default_factory=list)  # excluded before, active now
    vanished: list[Playground] = field(default_factory=list)  # now tombstones
    review: list[tuple[Element, Playground, float]] = field(default_factory=list)
    ignored: list[Playground] = field(default_factory=list)
    # tombstones for new elements near new ones added before them, with that one and metres
    doubles: list[tuple[Playground, Playground, float]] = field(default_factory=list)
    # tombstones for OSM records within SPACING_M of one that comes first, with it and metres
    too_close: list[tuple[Playground, Playground, float]] = field(default_factory=list)
    near_open_data: int = 0  # new elements within OPEN_DATA_M of a municipal record
    not_added: Counter[str] = field(default_factory=Counter)  # new elements left out, by tag
    unknown: list[str] = field(default_factory=list)  # --add and --ignore refs to no new element
    removed: int = 0  # active records that go, as tombstones or excluded
    place: dict[str, str] = field(default_factory=dict)  # source_ref to municipality name


def sync(
    rows: list[Playground],
    elements: list[Element],
    municipalities: list[Municipality],
    now: datetime,
    add: Iterable[str] = (),
    ignore: Iterable[str] = (),
) -> Outcome:
    """The rows brought up to date with the elements. The input rows are left as they were."""
    add, ignore = set(add), set(ignore)
    osm = [r for r in rows if r.source == "osm" and r.status != "deleted"]
    outcome = Outcome(rows=[], active_before=sum(r.active for r in osm))
    by_ref = {e.ref: e for e in elements}
    places = _municipalities(elements, municipalities)
    city = {e.ref: m for e, m in zip(elements, places, strict=True)}
    outcome.place = {ref: m.name_fi for ref, m in city.items()}

    known = {r.source_ref for r in rows if r.source_ref}
    fresh = sorted((e for e in elements if e.ref not in known), key=_new_order)
    # A record whose element was mapped again keeps its ID, also near a municipal record.
    gone = [r for r in osm if r.source_ref not in by_ref]
    remapped = mapped_again(
        gone, [e for e in fresh if not left_out(e.tags) and e.ref not in add | ignore]
    )
    taken = set(remapped.values())
    fresh = [e for e in fresh if e.ref not in taken]
    covered = near_open_data(rows, fresh)
    new = []
    for e in fresh:
        if e.ref in covered:
            outcome.near_open_data += 1
        elif why := left_out(e.tags):
            outcome.not_added[why] += 1
        else:
            new.append(e)
    outcome.unknown = sorted((add | ignore) - {e.ref for e in new})

    matched = [(r, by_ref[ref]) for r in osm if (ref := remapped.get(r.id, r.source_ref)) in by_ref]
    changed = {
        row.id: _update(row, element, gap, now, outcome)
        for (row, element), gap in zip(matched, distances(matched), strict=True)
    }
    vanished = [r for r in osm if r.id not in changed]
    for row, m in zip(vanished, _municipalities(vanished, municipalities), strict=True):
        changed[row.id] = replace(row, status="deleted", rev=row.rev + 1, updated_at=now)
        outcome.vanished.append(row)
        outcome.removed += row.active
        outcome.place[row.source_ref or ""] = m.name_fi
    rows = [changed.get(r.id, r) for r in rows]
    rows, outcome.added, outcome.review, outcome.ignored = add_new(
        rows, new, now, add, ignore, "osm", outcome.doubles
    )
    added = {r.source_ref for r in outcome.added}
    outcome.rows, outcome.too_close = space_out(rows, now, add & added)
    spaced = {r.id for r, _, _ in outcome.too_close}
    was_active = {r.id for r in osm if r.active}
    outcome.removed += len(spaced & was_active)
    outcome.added = [r for r in outcome.added if r.id not in spaced]
    outcome.remapped = [c for c in outcome.remapped if c[1].id not in spaced]
    outcome.renamed = [c for c in outcome.renamed if c[1].id not in spaced]
    outcome.moved = [c for c in outcome.moved if c[0].id not in spaced]
    outcome.back = [r for r in outcome.back if r.id not in spaced]
    return outcome


def space_out(
    rows: list[Playground], now: datetime, add: Iterable[str] = ()
) -> tuple[list[Playground], list[tuple[Playground, Playground, float]]]:
    """The rows with these active OSM records made tombstones: each within OPEN_DATA_M of a
    municipal record of any status, and each within SPACING_M of an active playground that
    comes before it. Municipal and manual records, and records of the elements in `add`,
    come first and always stay. Then named records, then older IDs. Also returns the
    tombstones, each with the nearest playground that keeps it out and the metres to it."""
    add = set(add)
    active = [r for r in rows if r.active]
    if not active:
        return rows, []
    too_close: dict[int, tuple[Playground, float]] = {}
    municipal = [r for r in rows if r.source == "municipality"]
    osm = [r for r in active if r.source == "osm"]
    if municipal and osm:
        city = geo.to_tm35([r.lon for r in municipal], [r.lat for r in municipal])
        points = geo.to_tm35([r.lon for r in osm], [r.lat for r in osm])
        nearest, gaps = shapely.STRtree(city).query_nearest(
            points, max_distance=OPEN_DATA_M, return_distance=True
        )
        for (i, j), gap in zip(nearest.T.tolist(), gaps.tolist(), strict=True):
            if osm[i].id not in too_close:
                too_close[osm[i].id] = (municipal[j], gap)
    active = [r for r in active if r.id not in too_close]

    def fixed(row: Playground) -> bool:
        return row.source != "osm" or row.source_ref in add

    def rank(i: int) -> tuple[bool, bool, int]:
        return (not fixed(active[i]), active[i].name is None, active[i].id)

    points = geo.to_tm35([r.lon for r in active], [r.lat for r in active])
    near: dict[int, list[tuple[float, int]]] = {}
    for i, j, gap in geo.close_pairs(points, SPACING_M):
        if gap < SPACING_M:
            near.setdefault(i, []).append((gap, j))
            near.setdefault(j, []).append((gap, i))
    kept: set[int] = set()
    for i in sorted(range(len(active)), key=rank):
        stays = [(gap, active[j].id, j) for gap, j in near.get(i, []) if j in kept]
        if fixed(active[i]) or not stays:
            kept.add(i)
        else:
            gap, _, j = min(stays)
            too_close[active[i].id] = (active[j], gap)
    rows = [
        replace(r, status="deleted", rev=r.rev + 1, updated_at=now) if r.id in too_close else r
        for r in rows
    ]
    return rows, [(r, *too_close[r.id]) for r in rows if r.id in too_close]


def near_open_data(rows: list[Playground], elements: list[Element]) -> set[str]:
    """The refs of the elements within OPEN_DATA_M of a municipal record of any status."""
    municipal = [r for r in rows if r.source == "municipality"]
    if not municipal or not elements:
        return set()
    tree = shapely.STRtree(geo.to_tm35([r.lon for r in municipal], [r.lat for r in municipal]))
    points = geo.to_tm35([e.lon for e in elements], [e.lat for e in elements])
    near, _ = tree.query(points, predicate="dwithin", distance=OPEN_DATA_M)
    return {elements[i].ref for i in set(near.tolist())}


def _new_order(element: Element) -> tuple[bool, int, int]:
    """Named elements first, then nodes, ways and relations, each by ID."""
    return (element.name is None, *_osm_order(element))


def _osm_order(element: Element) -> tuple[int, int]:
    kind, id_ = element.ref.removeprefix("osm:").split("/")
    return ("node", "way", "relation").index(kind), int(id_)


def _municipalities(
    things: list[Element] | list[Playground], municipalities: list[Municipality]
) -> list[Municipality]:
    return build.assign_municipalities(things, municipalities) if things else []


def distances(pairs: list[tuple[Playground, Any]]) -> list[float]:
    """The distance in metres between each record and its element, or anything else with
    lon and lat."""
    if not pairs:
        return []
    records = geo.to_tm35([r.lon for r, _ in pairs], [r.lat for r, _ in pairs])
    points = geo.to_tm35([e.lon for _, e in pairs], [e.lat for _, e in pairs])
    return shapely.distance(records, points).tolist()


def mapped_again(gone: list[Playground], new: list[Any]) -> dict[int, str]:
    """Records whose element is gone, each paired with the one new element within NEAR_M of
    it and of no other such record: record ID to the element's source_ref. Elements are
    anything with ref, lon and lat."""
    if not gone or not new:
        return {}
    records = geo.to_tm35([r.lon for r in gone], [r.lat for r in gone])
    points = geo.to_tm35([e.lon for e in new], [e.lat for e in new])
    j, i = shapely.STRtree(records).query(points, predicate="dwithin", distance=NEAR_M)
    per_record, per_element = Counter(i.tolist()), Counter(j.tolist())
    return {
        gone[a].id: new[b].ref
        for a, b in zip(i.tolist(), j.tolist(), strict=True)
        if per_record[a] == 1 and per_element[b] == 1
    }


def _update(
    row: Playground, element: Element, gap: float, now: datetime, outcome: Outcome
) -> Playground:
    fields: dict[str, Any] = {}
    if element.ref != row.source_ref:
        fields["source_ref"] = element.ref
    why = left_out(element.tags)
    status = "excluded" if why else "active"
    if status != row.status:
        fields["status"] = status
    if "name" not in row.manual_fields and element.name != row.name:
        fields["name"] = element.name
    if "geometry" not in row.manual_fields and gap >= MIN_MOVE_M:
        fields["lon"], fields["lat"] = element.lon, element.lat
    if not fields:
        return row
    new = replace(row, **fields, rev=row.rev + 1, updated_at=now)
    if "source_ref" in fields:
        outcome.remapped.append((row, new, gap))
    if "name" in fields:
        outcome.renamed.append((row, new))
    if "lon" in fields:
        outcome.moved.append((new, gap))
    if why and row.active:
        outcome.excluded.append((new, why))
        outcome.removed += 1
    if not why and not row.active:
        outcome.back.append(new)
    return new


# A new element near a record: the element, the nearest record or added element, and metres.
type Review = tuple[Any, Playground, float]


def add_new(
    rows: list[Playground],
    new: list[Any],
    now: datetime,
    add: set[str],
    ignore: set[str],
    source: str,
    doubles: list[tuple[Playground, Playground, float]] | None = None,
) -> tuple[list[Playground], list[Playground], list[Review], list[Playground]]:
    """The rows with the new elements added, except those within NEAR_M of a record or of
    an element added before them, which go to review. Elements are anything with ref, lon,
    lat, name and supervised. Returns the rows, the added, the ones to review and the
    ignored.

    Given a `doubles` list, an element within NEAR_M only of elements added before it
    becomes a tombstone instead, and goes in the list with the nearest of them."""
    rows = list(rows)
    added: dict[int, Playground] = {}
    review: list[Review] = []
    ignored: list[Playground] = []
    if not new:
        return rows, [], review, ignored
    next_id = max((r.id for r in rows if r.id < schema.BROWSER_ID_START), default=0) + 1
    existing = geo.to_tm35([r.lon for r in rows], [r.lat for r in rows])
    tree = shapely.STRtree(existing)
    points = geo.to_tm35([e.lon for e in new], [e.lat for e in new])
    earlier: dict[int, list[tuple[int, float]]] = {}
    for i, j, gap in geo.close_pairs(points, NEAR_M):
        earlier.setdefault(j, []).append((i, gap))
    for k, element in enumerate(new):
        double = None
        if element.ref not in add | ignore:
            near_new = [(gap, added[i].id, added[i]) for i, gap in earlier.get(k, []) if i in added]
            near_old = [
                (float(shapely.distance(points[k], existing[i])), rows[i].id, rows[i])
                for i in tree.query(points[k], predicate="dwithin", distance=NEAR_M).tolist()
            ]
            if near_old or (near_new and doubles is None):
                gap, _, nearest = min(near_old + near_new)
                review.append((element, nearest, gap))
                continue
            if near_new:
                double = min(near_new)
        record = Playground(
            id=next_id,
            lon=element.lon,
            lat=element.lat,
            name=element.name,
            source=source,
            source_ref=element.ref,
            supervised=element.supervised,
            updated_at=now,
            status="deleted" if element.ref in ignore or double else "active",
        )
        next_id += 1
        rows.append(record)
        if element.ref in ignore:
            ignored.append(record)
        elif double and doubles is not None:
            doubles.append((record, double[2], double[0]))
        else:
            added[k] = record
    return sorted(rows, key=lambda r: r.id), list(added.values()), review, ignored


def problems(
    outcome: Outcome, municipalities: list[Municipality], allow_removals: bool
) -> list[str]:
    """Why the result mustn't be written, if it mustn't."""
    found = validate.check_playgrounds(outcome.rows, municipalities)
    if found:
        return ["The result fails pg validate:", *found]
    limit = MAX_LOSS * outcome.active_before
    if outcome.removed > limit and not allow_removals:
        return [
            f"{outcome.removed:,} of the {outcome.active_before:,} active OSM records would go,"
            f" as tombstones or excluded. That is more than {MAX_LOSS:.0%}, and a partial"
            " Overpass response looks like this. If the changes below are real, run again"
            " with --allow-removals."
        ]
    return []


# The report


def summary(outcome: Outcome) -> list[str]:
    o = outcome
    not_added = ", ".join(f"{tag} {n:,}" for tag, n in sorted(o.not_added.items()))
    share = o.removed / o.active_before if o.active_before else 0
    lines = [
        f"Added: {len(o.added):,}",
        f"Mapped again, keeping their IDs: {len(o.remapped):,}",
        f"Renamed: {len(o.renamed):,}",
        f"Moved {MIN_MOVE_M:g} m or more: {len(o.moved):,}",
        f"Left out now, as private, for customers, indoors or with a fee: {len(o.excluded):,}",
        f"Back on the map: {len(o.back):,}",
        f"Gone from OSM, now tombstones: {len(o.vanished):,}",
        f"To review, within {NEAR_M:g} m of another playground: {len(o.review):,}",
        f"Ignored with --ignore: {len(o.ignored):,}",
        f"Within {NEAR_M:g} m of a new playground added before them, now tombstones:"
        f" {len(o.doubles):,}",
        f"Within {OPEN_DATA_M:g} m of a municipal playground, or {SPACING_M:g} m of one that"
        f" comes first, now tombstones: {len(o.too_close):,}",
        f"New but left out, not added: {sum(o.not_added.values()):,}"
        + (f" ({not_added})" if not_added else ""),
        f"New within {OPEN_DATA_M:g} m of a municipal playground, skipped: {o.near_open_data:,}",
        f"Active OSM records that go: {o.removed:,} of {o.active_before:,} ({share:.1%};"
        f" the limit is {MAX_LOSS:.0%})",
    ]
    return lines


def link(ref: str | None) -> str:
    if ref is None:
        return "added by hand"
    if not ref.startswith("osm:"):
        return f"`{ref}`"
    path = ref.removeprefix("osm:")
    return f"[{path}](https://www.openstreetmap.org/{path})"


def label(row: Playground) -> str:
    return f'id {row.id} "{row.name}"' if row.name else f"id {row.id}, no name"


def section(title: str, lines: list[str], intro: str = "") -> list[str]:
    if not lines:
        return []
    shown = lines[:REPORT_LIMIT]
    if len(lines) > REPORT_LIMIT:
        shown.append(f"- … and {len(lines) - REPORT_LIMIT:,} more. The diff of data/ shows all.")
    return ["", f"## {title} ({len(lines):,})", "", *([intro, ""] if intro else []), *shown]


def report(outcome: Outcome, timestamp: str, problem: list[str]) -> str:
    o = outcome

    def where(row: Playground) -> str:
        return f"{link(row.source_ref)}, {o.place.get(row.source_ref or '', '?')}"

    lines = ["# OSM sync", "", f"OpenStreetMap data from {timestamp}, through Overpass."]
    if problem:
        lines += ["", f"**Nothing was written.** {problem[0]}", *(f"- {p}" for p in problem[1:])]
    lines += ["", *(f"- {line}" for line in summary(o))]
    lines += section(
        "To review",
        [
            f"- {link(e.ref)} {quote(e.name)}, {o.place[e.ref]}:"
            f" {gap:.0f} m from {label(r)}, {link(r.source_ref)}"
            for e, r, gap in o.review
        ],
        f"Each is within {NEAR_M:g} m of another playground, so it may be the same one."
        " To add some anyway, run `pg osm-sync --add osm:way/123 osm:node/456`. To keep them"
        " out for good, use `--ignore` instead, which records them as tombstones.",
    )
    lines += section("Added", [f"- {label(r)}, {where(r)}" for r in o.added])
    lines += section(
        "Mapped again",
        [
            f"- {label(new)}, {where(new)}: was {link(old.source_ref)}, {gap:.0f} m away"
            for old, new, gap in o.remapped
        ],
        "The element is gone from OSM, and one new element is near it, so the record takes"
        " the new element and keeps its ID.",
    )
    lines += section(
        "Renamed",
        [
            f"- id {new.id}, {where(new)}: {quote(old.name)} → {quote(new.name)}"
            for old, new in o.renamed
        ],
    )
    lines += section("Moved", [f"- {label(r)}, {where(r)}: {gap:.0f} m" for r, gap in o.moved])
    lines += section("Left out now", [f"- {label(r)}, {where(r)}: {why}" for r, why in o.excluded])
    lines += section("Back on the map", [f"- {label(r)}, {where(r)}" for r in o.back])
    lines += section("Gone from OSM", [f"- {label(r)}, {where(r)}" for r in o.vanished])
    lines += section("Ignored", [f"- {label(r)}, {where(r)}" for r in o.ignored])
    lines += section(
        "Too close",
        [
            f"- {label(r)}, {where(r)}: {gap:.0f} m from {label(kept)}, {link(kept.source_ref)}"
            for r, kept, gap in o.too_close
        ],
        f"Each was within {OPEN_DATA_M:g} m of a municipal playground, or within"
        f" {SPACING_M:g} m of a playground that comes before it: a municipal or manual one,"
        " then a named one, then an older one. It is now a tombstone.",
    )
    spaced = {r.id for r, _, _ in o.too_close}
    lines += section(
        "Doubles",
        [
            f"- {label(r)}, {where(r)}: {gap:.0f} m from {label(kept)}, {link(kept.source_ref)}"
            + (", which is too close to another and also a tombstone" if kept.id in spaced else "")
            for r, kept, gap in o.doubles
        ],
        f"Each new element is within {NEAR_M:g} m of one added before it, so it is likely the"
        " same playground mapped twice. It is recorded as a tombstone, so it isn't proposed"
        " again.",
    )
    lines += section(
        "Not new elements",
        [f"- {ref}" for ref in o.unknown],
        "--add and --ignore name these, but none of them is a new element to review.",
    )
    return "\n".join(lines) + "\n"


def quote(name: str | None) -> str:
    return f'"{name}"' if name else "no name"


# Command


def run(args: argparse.Namespace) -> int:
    out: Path = args.out
    try:
        if args.response:
            body = args.response.read_bytes()
        else:
            print("Asking Overpass for Finland's playgrounds. It takes a minute or two.")
            body = fetch()
            out.mkdir(parents=True, exist_ok=True)
            (out / RESPONSE).write_bytes(body)
        elements, timestamp = parse(body)
        rows = schema.read_playgrounds(args.data / schema.PLAYGROUNDS)
        municipalities = schema.read_municipalities(args.data / schema.MUNICIPALITIES)
    except (SyncError, schema.DataError, OSError) as error:
        print(f"pg osm-sync: {error}")
        return 1

    outcome = sync(rows, elements, municipalities, datetime.now(UTC), args.add, args.ignore)
    problem = problems(outcome, municipalities, args.allow_removals)
    out.mkdir(parents=True, exist_ok=True)
    (out / REPORT).write_text(report(outcome, timestamp, problem))
    print(f"OpenStreetMap data from {timestamp}, {len(elements):,} playgrounds.")
    print("\n".join(summary(outcome)))
    print(f"Wrote {out / REPORT}.")
    if problem:
        print("pg osm-sync: nothing was written. " + "\n".join(problem))
        return 1
    if args.dry_run:
        print("Dry run: data/ is unchanged.")
        return 0
    schema.write_playgrounds(outcome.rows, args.data / schema.PLAYGROUNDS)
    print(f"Wrote {args.data / schema.PLAYGROUNDS}.")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "osm-sync",
        help="update the OSM playgrounds from OpenStreetMap",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--from",
        dest="response",
        type=Path,
        metavar="FILE",
        help=f"read a saved Overpass response, such as {RESPONSE}, instead of asking Overpass",
    )
    parser.add_argument(
        "--add",
        nargs="+",
        action="extend",
        default=[],
        metavar="REF",
        help="add these elements to review, such as osm:way/123",
    )
    parser.add_argument(
        "--ignore",
        nargs="+",
        action="extend",
        default=[],
        metavar="REF",
        help="record these elements to review as tombstones",
    )
    parser.add_argument(
        "--allow-removals",
        action="store_true",
        help=f"write even if more than {MAX_LOSS:.0%}% of the active OSM records go",
    )
    parser.add_argument("--dry-run", action="store_true", help="write only the report")
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=OUT,
        help=f"folder for {REPORT} and {RESPONSE} (default: %(default)s)",
    )
    parser.set_defaults(run=run)
