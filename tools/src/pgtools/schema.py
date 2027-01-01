"""The master data files in data/, their schema, and reading and writing them.

docs/data.md describes the files. The playgrounds and municipalities are GeoParquet 1.1 with
WKB geometry in longitude/latitude, and the review links plain Parquet, all compressed with
zstd. Writing is deterministic: the same rows always give the same bytes, so git only sees
real changes.
"""

import json
import os
import re
import tempfile
import unicodedata
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote as percent_encode
from urllib.parse import urlsplit

import pyarrow as pa
import pyarrow.parquet as pq
import shapely

REPO = Path(__file__).resolve().parents[3]
DATA = REPO / "data"
PLAYGROUNDS = "playgrounds.parquet"
MUNICIPALITIES = "municipalities.parquet"
REVIEWS = "reviews.parquet"

SOURCES = ("osm", "municipality", "manual")
STATUSES = ("active", "excluded", "deleted")
# Fields a person can set. OSM sync leaves a field alone once it is listed in manual_fields.
MANUAL_FIELDS = ("name", "geometry", "supervised")

OSM_REF = re.compile(r"osm:(node|way|relation)/[1-9][0-9]*")
# Municipal open data. The prefix names the dataset. pg municipal-sync keeps them up to date.
MUNICIPAL_DATASETS = {
    "hel": "Helsinki region service map (Helsinki, Espoo, Vantaa, Kauniainen)",
    "tku": "Turku and Kaarina playgrounds",
    "tre": "Tampere playgrounds",
    "oulu": "Oulu playgrounds",
}
MUNICIPAL_REF = re.compile(rf"({'|'.join(MUNICIPAL_DATASETS)}):\S.*")

# Sites with reviews of playgrounds, and their hosts. pg reviews-sync links their reviews to
# the playgrounds they are about, and people add and remove links in the app. Only the links
# are kept: the reviews and ratings are the sites' own. REVIEW_SITES in web/src/data.ts is the
# same list.
REVIEW_SITES = {
    "pientenhelsinki": "www.pientenhelsinki.fi",
    "pientensuomi": "pientensuomi.fi",
    "sandis": "www.sandis.co",
    "tampereenleikkipaikat": "tampereenleikkipaikat.fi",
    "turunseudunleikkipaikat": "turunseudunleikkipaikat.fi",
}
# The sites whose addresses end in a slash. Pienten Suomi's and Sandis's don't.
REVIEW_SLASHED = frozenset({"pientenhelsinki", "tampereenleikkipaikat", "turunseudunleikkipaikat"})


# What browsers leave as it is in a path: the characters they don't percent-encode.
REVIEW_PATH_SAFE = "/!$%&'()*+,:;=@[]|"
REVIEW_HEX = re.compile(r"%[0-9a-fA-F]{2}")
REVIEW_DOTS = frozenset({".", "..", "%2E", "%2E%2E", ".%2E", "%2E."})


def review_url(text: str) -> tuple[str, str] | None:
    """A review's address as stored, and its site, or None when it isn't on a review site.
    Only https, and the host with or without www. The query and fragment go, the sites whose
    addresses end in a slash get one and the others lose theirs, and the path is
    percent-encoded as browsers do, with upper-case hex. reviewLink in web/src/data.ts does the
    same, so that a link a person pastes matches the one the site lists."""
    try:
        parts = urlsplit(text.strip())
        port = parts.port
    except ValueError:
        return None
    host = (parts.hostname or "").removeprefix("www.")
    site = next((s for s, h in REVIEW_SITES.items() if h.removeprefix("www.") == host), None)
    if parts.scheme != "https" or site is None or port or parts.username:
        return None
    path = percent_encode(parts.path.replace("\\", "/"), REVIEW_PATH_SAFE)
    path = REVIEW_HEX.sub(lambda hex: hex[0].upper(), path)
    # Browsers resolve . and .. segments, so only a file written by hand has them.
    if any(segment.upper() in REVIEW_DOTS for segment in path.split("/")):
        return None
    path = path.rstrip("/")
    if site in REVIEW_SLASHED or not path:
        path += "/"
    return f"https://{REVIEW_SITES[site]}{path}", site


# Stored coordinates are rounded to 7 decimals, about 1 cm.
COORDINATE_DECIMALS = 7

# Playgrounds added in the browser get random IDs from here up.
BROWSER_ID_START = 1_000_000_000

# The longest name, as in the app (NAME_MAX_LENGTH in web/src/store/edits.ts).
NAME_MAX_LENGTH = 120
# Control and format characters, such as terminal escape codes and text direction marks. They
# don't show, but they change how the text around them shows, in a terminal or in the app.
# Anyone can send a name in a changes file.
HIDDEN_CATEGORIES = frozenset({"Cc", "Cf", "Cs"})


class DataError(ValueError):
    pass


def tidy_name(name: str | None) -> str | None:
    """A name as stored: runs of spaces collapsed and trimmed, without control and format
    characters, and cut to NAME_MAX_LENGTH. A blank name means no name."""
    if name is None:
        return None
    words = ("".join(c for c in word if not _hidden(c)) for word in name.split())
    return " ".join(word for word in words if word)[:NAME_MAX_LENGTH].rstrip() or None


def _hidden(character: str) -> bool:
    return unicodedata.category(character) in HIDDEN_CATEGORIES


def quote(text: str) -> str:
    """Text in double quotes, for a terminal. If any character doesn't print, such as an escape
    code, every character outside ASCII is escaped."""
    return json.dumps(text, ensure_ascii=not text.isprintable())


@dataclass
class Playground:
    id: int
    lon: float
    lat: float
    name: str | None
    source: str
    source_ref: str | None
    updated_at: datetime
    supervised: bool | None = None
    manual_fields: list[str] = field(default_factory=list)
    status: str = "active"
    rev: int = 1

    @property
    def active(self) -> bool:
        return self.status == "active"


@dataclass
class Municipality:
    code: str
    name_fi: str
    name_sv: str
    geometry: shapely.Geometry


@dataclass
class Review:
    """A link to a review of a playground on another site."""

    url: str
    site: str
    # None: a person unlinked the review, and pg reviews-sync leaves it so.
    playground_id: int | None
    # The review's title on the site, or None for one a person added that no sync has read.
    title: str | None
    manual: bool = False  # a person paired or unlinked it; pg reviews-sync keeps that


def _geo_metadata(geometry_types: list[str]) -> bytes:
    # No "crs" key: GeoParquet then means OGC:CRS84, longitude/latitude.
    geo = {
        "version": "1.1.0",
        "primary_column": "geometry",
        "columns": {"geometry": {"encoding": "WKB", "geometry_types": geometry_types}},
    }
    return json.dumps(geo, separators=(",", ":")).encode()


PLAYGROUND_SCHEMA = pa.schema(
    [
        pa.field("id", pa.int64(), nullable=False),
        pa.field("geometry", pa.binary(), nullable=False),
        pa.field("name", pa.string()),
        pa.field("source", pa.string(), nullable=False),
        pa.field("source_ref", pa.string()),
        pa.field("supervised", pa.bool_()),
        pa.field("manual_fields", pa.list_(pa.string()), nullable=False),
        pa.field("status", pa.string(), nullable=False),
        pa.field("rev", pa.int32(), nullable=False),
        pa.field("updated_at", pa.timestamp("ms", tz="UTC"), nullable=False),
    ],
    metadata={"geo": _geo_metadata(["Point"])},
)

MUNICIPALITY_SCHEMA = pa.schema(
    [
        pa.field("code", pa.string(), nullable=False),
        pa.field("name_fi", pa.string(), nullable=False),
        pa.field("name_sv", pa.string(), nullable=False),
        pa.field("geometry", pa.binary(), nullable=False),
    ],
    metadata={"geo": _geo_metadata(["Polygon", "MultiPolygon"])},
)


REVIEW_SCHEMA = pa.schema(
    [
        pa.field("url", pa.string(), nullable=False),
        pa.field("site", pa.string(), nullable=False),
        pa.field("playground_id", pa.int64()),
        pa.field("title", pa.string()),
        pa.field("manual", pa.bool_(), nullable=False),
    ]
)


def _wkb(geometries: list[shapely.Geometry]) -> list[bytes]:
    return list(shapely.to_wkb(geometries, output_dimension=2, byte_order=1, flavor="iso"))


def _write(table: pa.Table, path: Path, metadata: dict[str, str] | None = None) -> None:
    """Write atomically, so a failed write never leaves half a file in data/."""
    if metadata:
        table = table.replace_schema_metadata({**table.schema.metadata, **metadata})
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    os.close(fd)
    umask = os.umask(0)
    os.umask(umask)
    try:
        # mkstemp makes the file private; give it the mode a new file normally gets.
        os.chmod(tmp, 0o666 & ~umask)
        pq.write_table(table, tmp, compression="zstd", compression_level=9)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _read(path: Path, schema: pa.Schema) -> pa.Table:
    if not path.is_file():
        raise DataError(f"{path} does not exist")
    table = pq.read_table(path)
    if not table.schema.equals(schema, check_metadata=False):
        raise DataError(f"{path} does not have the expected columns and types:\n{table.schema}")
    return table


def _ms(moment: datetime) -> datetime:
    if moment.tzinfo is None:
        raise DataError(f"timestamp without a time zone: {moment}")
    moment = moment.astimezone(UTC)
    return moment.replace(microsecond=moment.microsecond // 1000 * 1000)


def write_playgrounds(rows: list[Playground], path: Path | None = None) -> None:
    rows = sorted(rows, key=lambda r: r.id)
    points = shapely.points(
        [round(r.lon, COORDINATE_DECIMALS) for r in rows],
        [round(r.lat, COORDINATE_DECIMALS) for r in rows],
    )
    columns: dict[str, Any] = {
        "id": [r.id for r in rows],
        "geometry": _wkb(points),
        "name": [r.name for r in rows],
        "source": [r.source for r in rows],
        "source_ref": [r.source_ref for r in rows],
        "supervised": [r.supervised for r in rows],
        "manual_fields": [sorted(r.manual_fields) for r in rows],
        "status": [r.status for r in rows],
        "rev": [r.rev for r in rows],
        "updated_at": [_ms(r.updated_at) for r in rows],
    }
    _write(pa.table(columns, schema=PLAYGROUND_SCHEMA), path or DATA / PLAYGROUNDS)


def read_playgrounds(path: Path | None = None) -> list[Playground]:
    table = _read(path or DATA / PLAYGROUNDS, PLAYGROUND_SCHEMA)
    c = table.to_pydict()
    points = shapely.from_wkb(c["geometry"])
    if len(points) and not (shapely.get_type_id(points) == shapely.GeometryType.POINT).all():
        raise DataError("every playground geometry must be a Point")
    lons, lats = shapely.get_x(points).tolist(), shapely.get_y(points).tolist()
    return [
        Playground(
            id=c["id"][i],
            lon=lons[i],
            lat=lats[i],
            name=c["name"][i],
            source=c["source"][i],
            source_ref=c["source_ref"][i],
            supervised=c["supervised"][i],
            manual_fields=c["manual_fields"][i],
            status=c["status"][i],
            rev=c["rev"][i],
            updated_at=c["updated_at"][i],
        )
        for i in range(table.num_rows)
    ]


def write_municipalities(
    rows: list[Municipality], year: int, source: str, path: Path | None = None
) -> None:
    rows = sorted(rows, key=lambda m: m.code)
    columns = {
        "code": [m.code for m in rows],
        "name_fi": [m.name_fi for m in rows],
        "name_sv": [m.name_sv for m in rows],
        "geometry": _wkb([m.geometry for m in rows]),
    }
    about = json.dumps({"year": year, "source": source}, separators=(",", ":"))
    table = pa.table(columns, schema=MUNICIPALITY_SCHEMA)
    _write(table, path or DATA / MUNICIPALITIES, {"boundaries": about})


def read_municipalities(path: Path | None = None) -> list[Municipality]:
    table = _read(path or DATA / MUNICIPALITIES, MUNICIPALITY_SCHEMA)
    c = table.to_pydict()
    geometries = shapely.from_wkb(c["geometry"])
    return [
        Municipality(c["code"][i], c["name_fi"][i], c["name_sv"][i], geometries[i])
        for i in range(table.num_rows)
    ]


def write_reviews(rows: list[Review], path: Path | None = None) -> None:
    rows = sorted(rows, key=lambda r: r.url)
    columns = {
        "url": [r.url for r in rows],
        "site": [r.site for r in rows],
        "playground_id": [r.playground_id for r in rows],
        "title": [r.title for r in rows],
        "manual": [r.manual for r in rows],
    }
    _write(pa.table(columns, schema=REVIEW_SCHEMA), path or DATA / REVIEWS)


def read_reviews(path: Path | None = None) -> list[Review]:
    c = _read(path or DATA / REVIEWS, REVIEW_SCHEMA).to_pydict()
    return [
        Review(c["url"][i], c["site"][i], c["playground_id"][i], c["title"][i], c["manual"][i])
        for i in range(len(c["url"]))
    ]


def file_kind(path: Path) -> str:
    """Whether a parquet file holds "playgrounds", "municipalities" or "reviews", by its
    columns."""
    if not path.is_file():
        raise DataError(f"{path} does not exist")
    names = set(pq.read_schema(path).names)
    for kind, columns in (
        ("playgrounds", PLAYGROUND_SCHEMA),
        ("municipalities", MUNICIPALITY_SCHEMA),
        ("reviews", REVIEW_SCHEMA),
    ):
        if names == set(columns.names):
            return kind
    raise DataError(f"{path} is not a playground, municipality or review file")


def municipality_boundaries(path: Path | None = None) -> dict[str, Any]:
    """The year and source recorded in municipalities.parquet."""
    metadata = pq.read_schema(path or DATA / MUNICIPALITIES).metadata or {}
    return json.loads(metadata.get(b"boundaries", b"{}"))
