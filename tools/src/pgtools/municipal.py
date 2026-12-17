"""`pg municipal-sync`: bring the municipal playgrounds in data/ up to date with the cities'
open data.

In Helsinki, Espoo, Vantaa, Kauniainen, Turku, Kaarina, Tampere and Oulu, the playgrounds come
first from the cities' own data. OSM sync adds OSM playgrounds only more than 200 m from them. It
reads each dataset whole, then, for that dataset's records:

- updates the records it finds by source_ref: their name, their point when it moved 5 m or
  more, and, in the Helsinki region, whether there is supervised play. Fields in
  manual_fields stay as a person set them;
- makes a record a tombstone when its unit is gone from the dataset. When one new unit is
  within 30 m of it, and of no other such record, the city gave the playground a new ID:
  the record takes the unit's source_ref and keeps its ID;
- gives a new unit an active OSM record that it matches: the one record within 30 m of
  it, when that is an OSM record within 30 m of no other new unit, or, with no record
  within 30 m, the one OSM record within 200 m with the same name. The record becomes the
  unit's and keeps its ID, so that visits to it stay;
- adds the other new units, except ones outside the dataset's cities, ones not built yet,
  and ones within 30 m of a record or of another new unit, which go to the report for
  review. --add adds such a unit anyway, and --ignore records it as a tombstone, so that
  it isn't proposed again.

Then, as OSM sync does, it makes an active OSM record a tombstone when it is within 200 m
of a municipal record, or within 100 m of a playground that comes before it.

It writes nothing if more than 5% of a dataset's active records would go, because a broken
response looks like playgrounds vanishing. --allow-removals lifts that limit. Nor does it
write anything if the result fails pg validate.

Once it has the data, it writes the report, report.md, and keeps what it read, units.json,
for --from. docs/data.md describes the rules. Run it by hand: RUNBOOK.md, "Sync municipal
data", has the steps.
"""

import argparse
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Callable, Iterable, Mapping
from dataclasses import asdict, dataclass, field, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import pyproj
import shapely

from pgtools import build, geo, osm, schema, validate
from pgtools.schema import Municipality, Playground

OUT = schema.REPO / "build" / "municipal"
UNITS = "units.json"
REPORT = "report.md"
MIN_MOVE_M = osm.MIN_MOVE_M
NEAR_M = osm.NEAR_M
MAX_LOSS = 0.05
USER_AGENT = "pg-municipal-sync"


class SyncError(RuntimeError):
    pass


@dataclass(frozen=True)
class Unit:
    """A playground in a city's dataset. A few units in the Helsinki region have no point."""

    ref: str
    lon: float | None
    lat: float | None
    name: str | None
    supervised: bool | None = None  # known only in the Helsinki region
    planned: bool = False  # not built yet

    @property
    def dataset(self) -> str:
        return self.ref.partition(":")[0]


# Reading the datasets


def _read(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise SyncError(f"{url}: HTTP {error.code} {error.reason}") from None
    except (urllib.error.URLError, OSError) as error:
        raise SyncError(f"{url}: {getattr(error, 'reason', error)}") from None


def _get(url: str) -> Any:
    try:
        return json.loads(_read(url))
    except ValueError:
        raise SyncError(f"{url}: the response is not JSON") from None


# The Helsinki region service register (TPR), behind the service map palvelukartta.hel.fi.
# Its tree node 68, Leikkipuistot, has two children: 69 for playgrounds with supervised play,
# 70 for those without.
TPR = "https://www.hel.fi/palvelukarttaws/rest/v4/unit/?ontologytree={}"
TPR_SUPERVISED = 69
TPR_UNSUPERVISED = 70


def fetch_hel() -> list[Unit]:
    units: dict[str, Unit] = {}
    for node, supervised in ((TPR_UNSUPERVISED, False), (TPR_SUPERVISED, True)):
        for u in _get(TPR.format(node)):
            ref = f"hel:{u['id']}"
            units[ref] = Unit(
                ref,
                u.get("longitude"),
                u.get("latitude"),
                schema.tidy_name(u.get("name_fi")),
                supervised or (ref in units and bool(units[ref].supervised)),
            )
    return list(units.values())


# Turku and Kaarina playgrounds, from Turku's OGC API (avoindata.suomi.fi). It serves at most
# 200 features a page. avoindata.suomi.fi names opaskartta.turku.fi, which redirects here.
TURKU = "https://turku.asiointi.fi/trimbleogcapi/collections/GIS:Leikkipaikat/items"
TURKU_PAGE = 100


def fetch_tku() -> list[Unit]:
    units = []
    for page in range(100):
        query = {"f": "json", "limit": TURKU_PAGE, "offset": page * TURKU_PAGE}
        features = _get(f"{TURKU}?{urllib.parse.urlencode(query)}")["features"]
        for f in features:
            lon, lat = f["geometry"]["coordinates"][:2]
            p = f["properties"]
            units.append(Unit(f"tku:{p['Id']}", lon, lat, schema.tidy_name(p["Leikkipaikkanimi"])))
        if len(features) < TURKU_PAGE:
            return units
    raise SyncError(f"{TURKU}: more than 100 pages")


# Tampere playgrounds, from Tampere's WFS (data.tampere.fi), in EPSG:3878.
TAMPERE = (
    "https://geodata.tampere.fi/geoserver/locus/ows?service=WFS&version=1.0.0"
    "&request=GetFeature&typeName=locus:Leikkipaikat_t_RpaParkPart_Point_gsview"
    "&outputFormat=application/json"
)
TAMPERE_CRS = "EPSG:3878"
TAMPERE_PLANNED = "Uusi rakennettava leikkipaikka"


def tampere_name(park: str | None) -> str | None:
    """A playground's name from its park's name and code, as 0.x made it:
    "837IHAISTENPUISTO 2582-005" gives "Ihaistenpuisto"."""
    if not park:
        return None
    return schema.tidy_name(park[3:].rsplit(" ", 1)[0].capitalize())


def fetch_tre() -> list[Unit]:
    body = _get(TAMPERE)
    crs = body.get("crs", {}).get("properties", {}).get("name", "")
    if not crs.endswith(TAMPERE_CRS.replace(":", "::")):
        raise SyncError(f"Tampere's data is in {crs or 'an unknown CRS'}, not {TAMPERE_CRS}")
    to_lonlat = pyproj.Transformer.from_crs(TAMPERE_CRS, "OGC:CRS84", always_xy=True)
    units = []
    for f in body["features"]:
        lon, lat = to_lonlat.transform(*f["geometry"]["coordinates"][:2])
        p = f["properties"]
        name = tampere_name(p["viheralueen_nimi_tunnus"])
        planned = p.get("toimenpide") == TAMPERE_PLANNED
        units.append(Unit(f"tre:{p['ID']}", lon, lat, name, planned=planned))
    return units


# Oulu playgrounds, from Oulu's WFS. It serves only GML, and 100 features unless asked for
# more. Its EPSG:3067 points are easting, northing.
OULU = (
    "https://e-kartta.ouka.fi/TeklaOgcWebOpen/WFS.ashx?service=WFS&version=1.0.0"
    "&request=GetFeature&typeName=gis:Leikkipaikat&srsName=EPSG:3067&maxFeatures={}"
)
OULU_MAX = 10_000
OULU_CRS = "EPSG:3067"
GML = "{http://www.opengis.net/gml}"
GIS = "{http://www.tekla.com/schemas/gis}"


def oulu_name(tunnus: str) -> str | None:
    """A playground's name from its ID, as 0.x made it, but with a capital after a hyphen:
    "564 PORKKANAKUJAN LEIKKIPAIKKA" gives "Porkkanakujan leikkipaikka", and "564
    MERI-TOPPILAN KESKUSLEIKKIPUISTO" gives "Meri-Toppilan keskusleikkipuisto"."""
    name = tunnus.strip().removeprefix("564 ").capitalize()
    return schema.tidy_name(re.sub(r"-(\w)", lambda m: "-" + m[1].upper(), name))


def fetch_oulu() -> list[Unit]:
    url = OULU.format(OULU_MAX)
    try:
        root = ElementTree.fromstring(_read(url))
    except ElementTree.ParseError:
        raise SyncError(f"{url}: the response is not XML") from None
    if not root.tag.endswith("FeatureCollection"):
        message = " ".join("".join(root.itertext()).split())
        raise SyncError(f"{url}: {message or root.tag}")
    to_lonlat = pyproj.Transformer.from_crs(OULU_CRS, "OGC:CRS84", always_xy=True)
    units = []
    for feature in root.iter(f"{GIS}Leikkipaikat"):
        tunnus = feature.findtext(f"{GIS}Tunnus") or ""
        point = feature.find(f"{GIS}Geometry/{GML}Point")
        if point is None:
            raise SyncError(f"oulu: {tunnus or 'a playground'} has no point")
        if not point.get("srsName", "").endswith("#" + OULU_CRS.partition(":")[2]):
            raise SyncError(f"oulu: {tunnus} is in {point.get('srsName')}, not {OULU_CRS}")
        x, y = map(float, (point.findtext(f"{GML}coordinates") or "").split(",")[:2])
        lon, lat = to_lonlat.transform(x, y)
        units.append(Unit(f"oulu:{tunnus.strip()}", lon, lat, oulu_name(tunnus)))
    if len(units) >= OULU_MAX:
        raise SyncError(f"oulu: the service returned {len(units):,} playgrounds, its limit")
    return units


@dataclass(frozen=True)
class Dataset:
    prefix: str
    cities: frozenset[str]  # municipality codes; new units elsewhere are skipped
    fetch: Callable[[], list[Unit]]


DATASETS = (
    Dataset("hel", frozenset({"091", "049", "092", "235"}), fetch_hel),
    Dataset("tku", frozenset({"853", "202"}), fetch_tku),  # Turku and Kaarina
    Dataset("tre", frozenset({"837"}), fetch_tre),
    Dataset("oulu", frozenset({"564"}), fetch_oulu),
)


def fetch(datasets: Iterable[Dataset] = DATASETS) -> dict[str, list[Unit]]:
    units = {}
    for dataset in datasets:
        found = dataset.fetch()
        refs = Counter(u.ref for u in found)
        if twice := sorted(ref for ref, n in refs.items() if n > 1):
            raise SyncError(f"{dataset.prefix}: the dataset lists {', '.join(twice)} twice")
        if not found:
            raise SyncError(f"{dataset.prefix}: the dataset is empty")
        units[dataset.prefix] = sorted(found, key=_order)
    return units


def _order(unit: Unit) -> tuple[str, int, str]:
    prefix, _, id_ = unit.ref.partition(":")
    return (prefix, int(id_), "") if id_.isdigit() else (prefix, 0, id_)


def save(units: Mapping[str, list[Unit]], fetched: datetime, path: Path) -> None:
    body = {
        "fetched": fetched.isoformat(timespec="seconds"),
        "datasets": {prefix: [asdict(u) for u in us] for prefix, us in units.items()},
    }
    path.write_text(json.dumps(body, ensure_ascii=False, indent=1) + "\n")


def load(path: Path) -> tuple[dict[str, list[Unit]], str]:
    try:
        body = json.loads(path.read_text())
        units = {p: [Unit(**u) for u in us] for p, us in body["datasets"].items()}
        return units, body["fetched"]
    except (ValueError, KeyError, TypeError) as error:
        raise SyncError(f"{path} is not a file this command saved: {error}") from None


# Syncing


@dataclass
class Outcome:
    rows: list[Playground]
    active_before: Counter[str] = field(default_factory=Counter)  # by dataset
    removed: Counter[str] = field(default_factory=Counter)  # active records that go
    added: list[Playground] = field(default_factory=list)
    remapped: list[tuple[Playground, Playground, float]] = field(default_factory=list)
    # OSM records that new units matched: the record before and after, and metres
    from_osm: list[tuple[Playground, Playground, float]] = field(default_factory=list)
    renamed: list[tuple[Playground, Playground]] = field(default_factory=list)
    moved: list[tuple[Playground, float]] = field(default_factory=list)
    supervised: list[Playground] = field(default_factory=list)  # supervised play changed
    vanished: list[Playground] = field(default_factory=list)  # now tombstones
    review: list[osm.Review] = field(default_factory=list)
    ignored: list[Playground] = field(default_factory=list)
    # OSM records now tombstones, as osm.space_out made them, with what keeps them out
    too_close: list[tuple[Playground, Playground, float]] = field(default_factory=list)
    outside: Counter[str] = field(default_factory=Counter)  # new, outside the cities
    planned: int = 0  # new, not built yet
    no_point: int = 0  # new, without a point
    unknown: list[str] = field(default_factory=list)  # --add and --ignore refs to no new unit
    place: dict[str, str] = field(default_factory=dict)  # source_ref to municipality name


def _dataset(ref: str | None) -> str:
    return (ref or "").partition(":")[0]


def sync(
    rows: list[Playground],
    units: Mapping[str, list[Unit]],
    municipalities: list[Municipality],
    now: datetime,
    add: Iterable[str] = (),
    ignore: Iterable[str] = (),
) -> Outcome:
    """The rows brought up to date with the datasets in `units`. Other datasets' records,
    and the input rows, are left as they were."""
    add, ignore = set(add), set(ignore)
    cities = {d.prefix: d.cities for d in DATASETS}
    synced = [
        r
        for r in rows
        if r.source == "municipality" and r.status != "deleted" and _dataset(r.source_ref) in units
    ]
    outcome = Outcome(rows=[], active_before=Counter(_dataset(r.source_ref) for r in synced))
    by_ref = {u.ref: u for us in units.values() for u in us}
    placed = [u for u in by_ref.values() if u.lon is not None]
    places = build.assign_municipalities(placed, municipalities) if placed else []
    city = {u.ref: m for u, m in zip(placed, places, strict=True)}
    outcome.place = {ref: m.name_fi for ref, m in city.items()}

    known = {r.source_ref for r in rows if r.source_ref}
    new: list[Unit] = []
    for u in sorted(by_ref.values(), key=_order):
        if u.ref in known:
            continue
        if u.ref not in city:
            outcome.no_point += 1
        elif u.planned:
            outcome.planned += 1
        elif city[u.ref].code not in cities[u.dataset]:
            outcome.outside[u.dataset] += 1
        else:
            new.append(u)
    gone = [r for r in synced if r.source_ref not in by_ref]
    remapped: dict[int, str] = {}
    for prefix in units:
        remapped |= osm.mapped_again(
            [r for r in gone if _dataset(r.source_ref) == prefix],
            [u for u in new if u.dataset == prefix and u.ref not in add | ignore],
        )
    new = [u for u in new if u.ref not in set(remapped.values())]
    outcome.unknown = sorted((add | ignore) - {u.ref for u in new})
    from_osm = osm_matches(rows, [u for u in new if u.ref not in add | ignore])
    new = [u for u in new if u.ref not in set(from_osm.values())]

    matched = [
        (r, by_ref[ref]) for r in synced if (ref := remapped.get(r.id, r.source_ref)) in by_ref
    ]
    with_point = [(r, u) for r, u in matched if u.lon is not None]
    gaps = dict(zip([r.id for r, _ in with_point], osm.distances(with_point), strict=True))
    changed = {r.id: _update(r, u, gaps.get(r.id, 0.0), now, outcome) for r, u in matched}
    vanished = [r for r in synced if r.id not in changed]
    places = build.assign_municipalities(vanished, municipalities) if vanished else []
    for row, m in zip(vanished, places, strict=True):
        changed[row.id] = replace(row, status="deleted", rev=row.rev + 1, updated_at=now)
        outcome.vanished.append(row)
        outcome.removed[_dataset(row.source_ref)] += 1
        outcome.place[row.source_ref or ""] = m.name_fi
    taken = [(r, by_ref[from_osm[r.id]]) for r in rows if r.id in from_osm]
    for (row, u), gap in zip(taken, osm.distances(taken), strict=True):
        changed[row.id] = _take_over(row, u, now)
        outcome.from_osm.append((row, changed[row.id], gap))
    rows, outcome.added, outcome.review, outcome.ignored = osm.add_new(
        [changed.get(r.id, r) for r in rows], new, now, add, ignore, "municipality"
    )
    outcome.rows, outcome.too_close = osm.space_out(rows, now)
    return outcome


def osm_matches(rows: list[Playground], units: list[Unit]) -> dict[int, str]:
    """The active OSM records that these new units match: record ID to the unit's ref. A
    unit matches the one record within NEAR_M of it, when that is an active OSM record
    within NEAR_M of no other unit. A unit with no record within NEAR_M matches the one active
    OSM record within OPEN_DATA_M with the same name, when no other such unit has that name
    within OPEN_DATA_M of it. Records here are municipal and manual ones of any status, and
    active OSM ones."""
    records = [r for r in rows if r.source != "osm" or r.active]
    units = [u for u in units if u.lon is not None]
    if not records or not units:
        return {}
    tree = shapely.STRtree(geo.to_tm35([r.lon for r in records], [r.lat for r in records]))
    points = geo.to_tm35([u.lon for u in units], [u.lat for u in units])

    def one_to_one(pairs: list[tuple[int, int]]) -> dict[int, str]:
        per_unit, per_record = Counter(k for k, _ in pairs), Counter(i for _, i in pairs)
        return {
            records[i].id: units[k].ref
            for k, i in pairs
            if per_unit[k] == 1 and per_record[i] == 1 and records[i].source == "osm"
        }

    near = tree.query(points, predicate="dwithin", distance=NEAR_M).T.tolist()
    matches = one_to_one(near)
    alone = [k for k in range(len(units)) if k not in {k for k, _ in near}]
    named = [
        (alone[a], i)
        for a, i in tree.query(
            points[alone], predicate="dwithin", distance=osm.OPEN_DATA_M
        ).T.tolist()
        if records[i].source == "osm"
        and records[i].id not in matches
        and _same_name(units[alone[a]].name, records[i].name)
    ]
    return matches | one_to_one(named)


def _same_name(a: str | None, b: str | None) -> bool:
    return a is not None and b is not None and a.casefold() == b.casefold()


def _take_over(row: Playground, unit: Unit, now: datetime) -> Playground:
    """An OSM record made the unit's, with the unit's name, point and supervised play
    unless manual_fields lists the field."""
    fields: dict[str, Any] = {"source": "municipality", "source_ref": unit.ref}
    if "name" not in row.manual_fields:
        fields["name"] = unit.name
    if "geometry" not in row.manual_fields:
        fields["lon"], fields["lat"] = unit.lon, unit.lat
    if "supervised" not in row.manual_fields:
        fields["supervised"] = unit.supervised
    return replace(row, **fields, rev=row.rev + 1, updated_at=now)


def _update(row: Playground, unit: Unit, gap: float, now: datetime, outcome: Outcome) -> Playground:
    fields: dict[str, Any] = {}
    if unit.ref != row.source_ref:
        fields["source_ref"] = unit.ref
    if "name" not in row.manual_fields and unit.name != row.name:
        fields["name"] = unit.name
    if "geometry" not in row.manual_fields and unit.lon is not None and gap >= MIN_MOVE_M:
        fields["lon"], fields["lat"] = unit.lon, unit.lat
    if (
        unit.supervised is not None
        and "supervised" not in row.manual_fields
        and unit.supervised != row.supervised
    ):
        fields["supervised"] = unit.supervised
    if not fields:
        return row
    new = replace(row, **fields, rev=row.rev + 1, updated_at=now)
    if "source_ref" in fields:
        outcome.remapped.append((row, new, gap))
    if "name" in fields:
        outcome.renamed.append((row, new))
    if "lon" in fields:
        outcome.moved.append((new, gap))
    if "supervised" in fields:
        outcome.supervised.append(new)
    return new


def problems(
    outcome: Outcome, municipalities: list[Municipality], allow_removals: bool
) -> list[str]:
    """Why the result mustn't be written, if it mustn't."""
    found = validate.check_playgrounds(outcome.rows, municipalities)
    if found:
        return ["The result fails pg validate:", *found]
    over = [
        f"{prefix}: {outcome.removed[prefix]:,} of {before:,}"
        for prefix, before in sorted(outcome.active_before.items())
        if outcome.removed[prefix] > MAX_LOSS * before
    ]
    if over and not allow_removals:
        return [
            f"More than {MAX_LOSS:.0%} of a dataset's active records would go, and a broken"
            " response looks like this. If the changes below are real, run again with"
            " --allow-removals.",
            *over,
        ]
    return []


# The report


def summary(outcome: Outcome, units: Mapping[str, list[Unit]]) -> list[str]:
    o = outcome
    outside = ", ".join(f"{p} {n:,}" for p, n in sorted(o.outside.items()))
    going = ", ".join(
        f"{p} {o.removed[p]:,} of {n:,} ({o.removed[p] / n:.1%})"
        for p, n in sorted(o.active_before.items())
    )
    return [
        "Read: " + ", ".join(f"{p} {len(us):,} playgrounds" for p, us in units.items()),
        f"Added: {len(o.added):,}",
        f"New IDs in the dataset, records kept: {len(o.remapped):,}",
        f"OSM playgrounds that new units match, now the city's with their IDs: {len(o.from_osm):,}",
        f"Renamed: {len(o.renamed):,}",
        f"Moved {MIN_MOVE_M:g} m or more: {len(o.moved):,}",
        f"Supervised play changed: {len(o.supervised):,}",
        f"Gone from the dataset, now tombstones: {len(o.vanished):,}",
        f"To review, within {NEAR_M:g} m of another playground: {len(o.review):,}",
        f"Ignored with --ignore: {len(o.ignored):,}",
        f"OSM playgrounds within {osm.OPEN_DATA_M:g} m of a municipal one, or"
        f" {osm.SPACING_M:g} m of one that comes first, now tombstones: {len(o.too_close):,}",
        f"New outside the dataset's cities, skipped: {sum(o.outside.values()):,}"
        + (f" ({outside})" if outside else ""),
        f"New but not built yet, skipped: {o.planned:,}",
        f"New without a point, skipped: {o.no_point:,}",
        f"Active records that go: {going or 'none'} (the limit is {MAX_LOSS:.0%})",
    ]


def link(ref: str | None) -> str:
    if ref is None:
        return "added by hand"
    if ref.startswith("osm:"):
        return osm.link(ref)
    if ref.startswith("hel:"):
        return f"[{ref}](https://palvelukartta.hel.fi/fi/unit/{ref.removeprefix('hel:')})"
    return f"`{ref}`"


def report(outcome: Outcome, units: Mapping[str, list[Unit]], fetched: str, problem: list[str]):
    o = outcome
    label, quote, section = osm.label, osm.quote, osm.section

    def where(row: Playground) -> str:
        return f"{link(row.source_ref)}, {o.place.get(row.source_ref or '', '?')}"

    lines = ["# Municipal data sync", "", f"The cities' data as read at {fetched}."]
    if problem:
        lines += ["", f"**Nothing was written.** {problem[0]}", *(f"- {p}" for p in problem[1:])]
    lines += ["", *(f"- {line}" for line in summary(o, units))]
    lines += section(
        "To review",
        [
            f"- {link(u.ref)} {quote(u.name)}, {o.place[u.ref]}:"
            f" {gap:.0f} m from {label(r)}, {link(r.source_ref)}"
            for u, r, gap in o.review
        ],
        f"Each is within {NEAR_M:g} m of another playground, so it may be the same one. To add"
        " some anyway, run `pg municipal-sync --add hel:123 tre:456`. To keep them out for good,"
        " use `--ignore` instead, which records them as tombstones.",
    )
    lines += section("Added", [f"- {label(r)}, {where(r)}" for r in o.added])
    lines += section(
        "New IDs",
        [
            f"- {label(new)}, {where(new)}: was {link(old.source_ref)}, {gap:.0f} m away"
            for old, new, gap in o.remapped
        ],
        "The unit is gone from the dataset, and one new unit is near it, so the record takes"
        " the new unit and keeps its ID.",
    )
    lines += section(
        "From OSM",
        [
            f"- {label(new)}, {where(new)}: was {link(old.source_ref)} {quote(old.name)},"
            f" {gap:.0f} m away"
            for old, new, gap in o.from_osm
        ],
        f"The new unit matches an OSM playground: the one within {NEAR_M:g} m, or the one"
        f" within {osm.OPEN_DATA_M:g} m with the same name. The record takes the unit and keeps"
        " its ID, so visits to it stay.",
    )
    lines += section(
        "Renamed",
        [
            f"- id {new.id}, {where(new)}: {quote(old.name)} → {quote(new.name)}"
            for old, new in o.renamed
        ],
    )
    lines += section(
        "Moved",
        [
            f"- {label(r)}, {where(r)}: {gap:.0f} m"
            for r, gap in sorted(o.moved, key=lambda m: -m[1])
        ],
    )
    lines += section(
        "Supervised play changed",
        [f"- {label(r)}, {where(r)}: {'yes' if r.supervised else 'no'}" for r in o.supervised],
    )
    lines += section("Gone from the dataset", [f"- {label(r)}, {where(r)}" for r in o.vanished])
    lines += section("Ignored", [f"- {label(r)}, {where(r)}" for r in o.ignored])
    lines += section(
        "OSM playgrounds too close",
        [
            f"- {label(r)}, {link(r.source_ref)}: {gap:.0f} m from {label(kept)},"
            f" {link(kept.source_ref)}"
            for r, kept, gap in o.too_close
        ],
        f"Each was within {osm.OPEN_DATA_M:g} m of a municipal playground, or within"
        f" {osm.SPACING_M:g} m of a playground that comes before it, as OSM sync's rules say."
        " It is now a tombstone.",
    )
    lines += section(
        "Not new units",
        [f"- {ref}" for ref in o.unknown],
        "--add and --ignore name these, but none of them is a new unit to review.",
    )
    return "\n".join(lines) + "\n"


# Command


def run(args: argparse.Namespace) -> int:
    out: Path = args.out
    try:
        if args.units:
            units, fetched = load(args.units)
        else:
            print("Reading the cities' playground data.")
            now = datetime.now(UTC)
            units = fetch()
            fetched = now.isoformat(timespec="seconds")
            out.mkdir(parents=True, exist_ok=True)
            save(units, now, out / UNITS)
        rows = schema.read_playgrounds(args.data / schema.PLAYGROUNDS)
        municipalities = schema.read_municipalities(args.data / schema.MUNICIPALITIES)
    except (SyncError, schema.DataError, OSError) as error:
        print(f"pg municipal-sync: {error}")
        return 1

    outcome = sync(rows, units, municipalities, datetime.now(UTC), args.add, args.ignore)
    problem = problems(outcome, municipalities, args.allow_removals)
    out.mkdir(parents=True, exist_ok=True)
    (out / REPORT).write_text(report(outcome, units, fetched, problem))
    print("\n".join(summary(outcome, units)))
    print(f"Wrote {out / REPORT}.")
    if problem:
        print("pg municipal-sync: nothing was written. " + "\n".join(problem))
        return 1
    if args.dry_run:
        print("Dry run: data/ is unchanged.")
        return 0
    schema.write_playgrounds(outcome.rows, args.data / schema.PLAYGROUNDS)
    print(f"Wrote {args.data / schema.PLAYGROUNDS}.")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "municipal-sync",
        help="update the municipal playgrounds from the cities' open data",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--from",
        dest="units",
        type=Path,
        metavar="FILE",
        help=f"read a saved {UNITS} instead of asking the cities' services",
    )
    parser.add_argument(
        "--add",
        nargs="+",
        action="extend",
        default=[],
        metavar="REF",
        help="add these units to review, such as hel:123",
    )
    parser.add_argument(
        "--ignore",
        nargs="+",
        action="extend",
        default=[],
        metavar="REF",
        help="record these units to review as tombstones",
    )
    parser.add_argument(
        "--allow-removals",
        action="store_true",
        help=f"write even if more than {MAX_LOSS:.0%}% of a dataset's active records go",
    )
    parser.add_argument("--dry-run", action="store_true", help="write only the report")
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=OUT,
        help=f"folder for {REPORT} and {UNITS} (default: %(default)s)",
    )
    parser.set_defaults(run=run)
