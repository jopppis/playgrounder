"""`pg municipalities --year YEAR`: download municipal boundaries into data/municipalities.parquet.

The boundaries come from Statistics Finland's WFS, layer kunta1000k_<year> (1:1,000,000).
They are simplified by 100 m as one coverage, so neighbours keep sharing their borders
exactly. At this scale the borders are no more precise than that anyway.

The coarse boundaries miss some shore and pier points. The 0.x app filled the gaps with a
second, 1:4,500,000 layer. 1.0 gives such a point its nearest municipality instead (pg build),
and pg validate checks that it is within 2 km.
"""

import argparse
import io
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

import geopandas as gpd
import shapely

from pgtools import schema
from pgtools.schema import Municipality

WFS = "https://geo.stat.fi/geoserver/tilastointialueet/wfs"
SIMPLIFY_M = 100
# Finland has had about 300 municipalities since 2021. Fewer means a broken download.
MIN_MUNICIPALITIES = 250
SOURCE = "Statistics Finland, kunta1000k_{year}"


class BoundaryError(RuntimeError):
    pass


def download(year: int) -> gpd.GeoDataFrame:
    query = urllib.parse.urlencode(
        {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeNames": f"tilastointialueet:kunta1000k_{year}",
            "srsName": "EPSG:3067",
            "outputFormat": "application/json",
        }
    )
    try:
        with urllib.request.urlopen(f"{WFS}?{query}", timeout=120) as response:
            body = response.read()
    except OSError as error:
        raise BoundaryError(f"downloading the {year} boundaries failed: {error}") from None
    if not body.lstrip().startswith(b"{"):
        # GeoServer answers an unknown layer with an XML exception report.
        raise BoundaryError(f"no {year} boundaries: {body[:300].decode(errors='replace')}")
    return gpd.read_file(io.BytesIO(body)).set_crs(3067, allow_override=True)


def prepare(frame: gpd.GeoDataFrame, year: int) -> list[Municipality]:
    """Simplify in metres, then convert to longitude/latitude."""
    if frame.crs is None or frame.crs.to_epsg() != 3067:
        raise BoundaryError(f"expected boundaries in EPSG:3067, got {frame.crs}")
    years = set(frame["vuosi"].astype(int))
    if years != {year}:
        raise BoundaryError(f"asked for {year} but the boundaries are for {sorted(years)}")
    if len(frame) < MIN_MUNICIPALITIES:
        raise BoundaryError(f"only {len(frame)} municipalities; expected about 300")
    simplified = shapely.coverage_simplify(frame.geometry.values, SIMPLIFY_M)
    if not shapely.is_valid(simplified).all():
        raise BoundaryError("simplifying made an invalid geometry")
    lonlat = gpd.GeoSeries(simplified, crs=3067).to_crs("OGC:CRS84")
    return [
        Municipality(str(code), str(fi), str(sv), geometry)
        for code, fi, sv, geometry in zip(
            frame["kunta"], frame["nimi"], frame["namn"], lonlat.values, strict=True
        )
    ]


def run(args: argparse.Namespace) -> int:
    try:
        frame = download(args.year)
        rows = prepare(frame, args.year)
    except BoundaryError as error:
        print(f"pg municipalities: {error}")
        return 1
    path: Path = args.data / schema.MUNICIPALITIES
    schema.write_municipalities(rows, args.year, SOURCE.format(year=args.year), path)
    before = shapely.get_num_coordinates(frame.geometry.values).sum()
    after = sum(shapely.get_num_coordinates(m.geometry) for m in rows)
    print(
        f"Wrote {path}: {len(rows)} municipalities for {args.year},"
        f" {before:,} vertices simplified to {after:,}, {path.stat().st_size // 1024} KB."
    )
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "municipalities",
        help="download municipal boundaries",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--year",
        type=int,
        default=date.today().year,
        help="boundaries of this year, which take effect on 1 January (default: %(default)s)",
    )
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.set_defaults(run=run)
