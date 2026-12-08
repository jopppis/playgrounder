from datetime import UTC, datetime

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from conftest import ESPOO, HELSINKI, playground

from pgtools import dump, schema


def test_playgrounds_round_trip_sorted_and_rounded(tmp_path):
    path = tmp_path / "playgrounds.parquet"
    rows = [
        playground(2, lon=24.123456789, features=["swings", "slide"], supervised=True),
        playground(1, name=None, source="manual", source_ref=None, status="deleted", rev=3),
    ]

    schema.write_playgrounds(rows, path)
    back = schema.read_playgrounds(path)

    assert [r.id for r in back] == [1, 2]
    assert back[0].name is None and back[0].status == "deleted" and back[0].rev == 3
    assert back[1].lon == 24.1234568
    assert back[1].features == ["slide", "swings"]
    assert back[1].supervised is True and back[0].supervised is None
    assert back[1].updated_at == datetime(2026, 12, 8, 10, 30, 15, 123000, tzinfo=UTC)


def test_writing_is_deterministic(tmp_path):
    rows = [playground(i, lon=24.9 + i / 1000) for i in range(1, 50)]
    first, second = tmp_path / "a.parquet", tmp_path / "b.parquet"

    schema.write_playgrounds(rows, first)
    schema.write_playgrounds(list(reversed(rows)), second)

    assert first.read_bytes() == second.read_bytes()


def test_file_is_geoparquet(tmp_path):
    path = tmp_path / "playgrounds.parquet"
    schema.write_playgrounds([playground(1)], path)

    metadata = pq.read_schema(path).metadata

    assert b'"version":"1.1.0"' in metadata[b"geo"]
    assert b"pandas" not in metadata


def test_reading_a_file_with_other_columns_fails(tmp_path):
    path = tmp_path / "playgrounds.parquet"
    pq.write_table(pa.table({"id": [1]}), path)

    with pytest.raises(schema.DataError, match="expected columns"):
        schema.read_playgrounds(path)


def test_municipalities_round_trip_with_boundaries_year(tmp_path):
    path = tmp_path / "municipalities.parquet"

    schema.write_municipalities([HELSINKI, ESPOO], 2026, "test", path)

    back = schema.read_municipalities(path)
    assert [m.code for m in back] == ["049", "091"]
    assert back[1].geometry.equals(HELSINKI.geometry)
    assert schema.municipality_boundaries(path) == {"year": 2026, "source": "test"}


def test_dump_prints_one_line_per_row(tmp_path):
    path = tmp_path / "playgrounds.parquet"
    schema.write_playgrounds([playground(7, features=["slide"], supervised=False)], path)

    header, row = dump.lines(path)

    assert header.split("\t")[:3] == ["id", "lon", "lat"]
    assert row.split("\t") == [
        "7",
        "24.9400000",
        "60.1700000",
        "active",
        "osm",
        "osm:node/7",
        "Leikkipuisto 7",
        "no",
        "slide",
        "",
        "1",
        "2026-12-08T10:30:15.123+00:00",
    ]
