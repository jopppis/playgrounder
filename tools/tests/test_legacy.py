import csv
import json
from datetime import UTC, datetime

import geopandas as gpd
import pytest
import shapely
from conftest import ESPOO, HELSINKI

from pgtools import geo, legacy, schema, validate
from pgtools.legacy import LegacyRow, SourcePoint

T0 = "2025-02-20 18:29:16.580345+00"
T1 = "2025-03-10 14:35:00+00"
HEADERS = {
    "playgrounds.csv": "id,name,lon,lat,has_supervised_activities,city,data_source,created_at",
    "edited_playgrounds.csv": "id,original_id,proposal_id,name,has_supervised_activities,"
    "is_deleted,reverted_at,reverted_by,created_at,updated_at",
    "edit_proposals.csv": "id,playground_id,status",
    "my_visits.csv": "playground_id,visited_at,notes,rating,rating_updated_at",
}


def write_csv(folder, name, rows):
    fields = HEADERS.get(name, HEADERS["playgrounds.csv"]).split(",")
    with (folder / name).open("w", newline="") as file:
        writer = csv.DictWriter(file, fields)
        writer.writeheader()
        writer.writerows([{f: r.get(f, "") for f in fields} for r in rows])


def legacy_row(uuid, lon, lat, source="osm", name="", created_at=T1, supervised="f"):
    return {
        "id": uuid,
        "name": name,
        "lon": lon,
        "lat": lat,
        "has_supervised_activities": supervised,
        "city": "Helsinki",
        "data_source": source,
        "created_at": created_at,
    }


def edit(uuid, name="", deleted=False, reverted=""):
    return {
        "id": f"edit-{uuid}",
        "original_id": uuid,
        "name": name,
        "is_deleted": "t" if deleted else "f",
        "reverted_at": reverted,
        "created_at": "2025-04-20 12:00:00+00",
    }


@pytest.fixture
def export(tmp_path):
    """A small 0.x export, written once the test has filled in the rows."""
    folder = tmp_path / "export"
    folder.mkdir()

    def write(rows, edits=(), proposals=(), visits=()):
        deleted = {
            e["original_id"] for e in edits if e["is_deleted"] == "t" and not e["reverted_at"]
        }
        names = {e["original_id"]: e["name"] for e in edits if e["name"] and not e["reverted_at"]}
        active = [
            r | {"name": names.get(r["id"], r["name"])} for r in rows if r["id"] not in deleted
        ]
        write_csv(folder, "playgrounds.csv", rows)
        write_csv(folder, "active_playgrounds.csv", active)
        write_csv(folder, "edited_playgrounds.csv", edits)
        write_csv(folder, "edit_proposals.csv", proposals)
        write_csv(folder, "my_visits.csv", visits)
        return folder

    return write


def test_read_export_orders_rows_and_applies_edits(export):
    folder = export(
        [
            legacy_row("b", 24.94, 60.17, created_at=T1),
            legacy_row("a", 24.95, 60.17, created_at=T1, name="Vanha"),
            legacy_row("c", 24.96, 60.17, source="municipality", created_at=T0),
        ],
        edits=[
            edit("a", name="Uusi"),
            edit("b", deleted=True),
            edit("c", deleted=True, reverted="x"),
        ],
    )

    rows, pending = legacy.read_export(folder)

    assert [r.uuid for r in rows] == ["c", "a", "b"]
    c, a, b = rows
    assert (a.original_name, a.name, a.edited) == ("Vanha", "Uusi", {"name"})
    assert a.changed_at == datetime(2025, 4, 20, 12, tzinfo=UTC)
    assert not b.active and c.active and c.edited == set()
    assert pending == []


def test_read_export_notices_an_inconsistent_view(export):
    folder = export([legacy_row("a", 24.94, 60.17)])
    write_csv(folder, "active_playgrounds.csv", [])

    with pytest.raises(legacy.LegacyError, match="does not match the deletions"):
        legacy.read_export(folder)


def row(uuid, lon, lat=60.17, source="osm", name=None, active=True, edited=()):
    when = datetime(2025, 3, 10, tzinfo=UTC)
    return LegacyRow(
        uuid, lon, lat, name, name, False, "Helsinki", source, when, active, set(edited), when
    )


def sources(*points):
    """SourcePoints from (ref, lon, lat, name) tuples, with their ETRS-TM35FIN points."""
    found = [
        SourcePoint(
            ref,
            name,
            "osm.gpkg" if ref.startswith("osm") else "helsinki.gpkg",
            "osm" if ref.startswith("osm") else "municipality",
        )
        for ref, _, _, name in points
    ]
    return found, geo.to_tm35([p[1] for p in points], [p[2] for p in points])


def test_same_point_prefers_the_matching_name():
    raw, geometries = sources(
        ("hel:1", 24.94, 60.17, "Perhetalo"), ("hel:2", 24.94, 60.17, "Leikkipuisto")
    )
    rows = [
        row("x", 24.94, source="municipality", name="Leikkipuisto"),
        row("y", 24.94, source="municipality", name="Perhetalo"),
    ]

    matches = legacy.match(rows, raw, geometries)

    assert (matches["x"].ref, matches["y"].ref) == ("hel:2", "hel:1")


def test_a_row_only_matches_its_own_source_and_within_a_metre():
    raw, geometries = sources(("hel:1", 24.94, 60.17, None), ("osm:node/1", 24.95, 60.17, None))
    rows = [row("osm-here", 24.94), row("osm-2m-off", 24.95004)]

    assert legacy.match(rows, raw, geometries) == {}


def test_element_imported_twice_keeps_one_record():
    raw, geometries = sources(("osm:way/7", 24.94, 60.17, "Puisto"))
    rows = [row("first", 24.94, name="Puisto"), row("second", 24.94, name="Puisto")]

    result = legacy.convert(rows, legacy.match(rows, raw, geometries))

    assert [(p.id, p.source_ref, p.status) for p in result.rows] == [(1, "osm:way/7", "active")]
    assert result.id_of == {"first": 1, "second": 1}
    assert [ref for _, ref in result.imported_twice] == ["osm:way/7"]


def test_element_imported_twice_stays_active_if_only_one_copy_was_deleted():
    raw, geometries = sources(
        ("osm:way/7", 24.94, 60.17, "Puisto"), ("osm:way/7", 24.94, 60.17, "Puisto")
    )
    rows = [row("first", 24.94, name="Puisto", active=False), row("second", 24.94, name="Puisto")]

    result = legacy.convert(rows, legacy.match(rows, raw, geometries))

    [record] = result.rows
    assert (record.id, record.status) == (1, "active")


def test_duplicates_within_5_m_keep_the_named_one():
    raw, geometries = sources(
        ("osm:node/1", 24.94, 60.17, None),
        ("osm:way/2", 24.94004, 60.17, "Puisto"),  # about 2 m east
        ("osm:node/3", 24.96, 60.17, None),
    )
    rows = [row("a", 24.94), row("b", 24.94004, name="Puisto"), row("c", 24.96)]

    result = legacy.convert(rows, legacy.match(rows, raw, geometries))

    assert [(p.id, p.status) for p in result.rows] == [(1, "deleted"), (2, "active"), (3, "active")]
    [(kept, dropped, gap)] = result.duplicates
    assert (kept.id, dropped.id, round(gap)) == (2, 1, 2)
    assert result.id_of["a"] == 2


def test_osm_playgrounds_the_map_leaves_out_become_excluded():
    raw, geometries = sources(
        ("osm:node/1", 24.94, 60.17, None),
        ("osm:node/2", 24.95, 60.17, "Kerhon piha"),
        ("osm:node/3", 24.96, 60.17, None),
        ("hel:4", 24.97, 60.17, None),
    )
    raw[0].tags = {"access": "yes"}
    raw[1].tags = {"access": "private"}
    raw[2].tags = {"indoor": "yes"}
    rows = [
        row("public", 24.94),
        row("private", 24.95, name="Kerhon piha"),
        row("deleted", 24.96, active=False),
        row("hel", 24.97, source="municipality"),
    ]

    result = legacy.convert(rows, legacy.match(rows, raw, geometries))

    assert [p.status for p in result.rows] == ["active", "excluded", "deleted", "active"]
    assert [(p.id, why) for p, why in result.excluded] == [(2, "access=private")]


def test_supervised_comes_only_from_helsinki_data_and_names_are_tidied():
    raw, geometries = sources(
        ("hel:1", 24.94, 60.17, " Puisto "), ("osm:node/1", 24.95, 60.17, None)
    )
    rows = [
        row("h", 24.94, source="municipality", name=" Puisto "),
        row("o", 24.95),
        row("u", 24.96, source="community", name="Oma"),
    ]

    result = legacy.convert(rows, legacy.match(rows, raw, geometries))

    assert [(p.supervised, p.name, p.source, p.source_ref) for p in result.rows] == [
        (False, "Puisto", "municipality", "hel:1"),
        (None, None, "osm", "osm:node/1"),
        (None, "Oma", "manual", None),
    ]
    assert result.names_tidied == 1


def test_supervised_keeps_the_admins_edit_anywhere():
    raw, geometries = sources(("osm:node/1", 24.95, 60.17, None))
    rows = [
        row("o", 24.95, edited={"supervised"}),
        row("u", 24.96, source="community", name="Oma", edited={"supervised"}),
    ]
    rows[0].supervised = True

    result = legacy.convert(rows, legacy.match(rows, raw, geometries))

    assert [(p.supervised, p.manual_fields) for p in result.rows] == [
        (True, ["supervised"]),
        (False, ["supervised"]),
    ]


def test_backup_merges_visits_and_uses_finnish_dates(tmp_path):
    visits = tmp_path / "my_visits.csv"
    write_csv(
        tmp_path,
        "my_visits.csv",
        [
            {
                "playground_id": "a",
                "visited_at": "2025-06-01 22:30:00+00",
                "rating": "3",
                "rating_updated_at": "2025-06-02 08:00:00+00",
            },
            {
                "playground_id": "b",
                "visited_at": "2025-07-01 10:00:00+00",
                "rating": "5",
                "rating_updated_at": "2025-07-01 10:00:00+00",
                "notes": "Hyvä",
            },
            {"playground_id": "c", "visited_at": "2025-08-01 10:00:00+00"},
        ],
    )

    data = legacy.backup(visits, {"a": 4, "b": 4, "c": 9}, datetime(2026, 12, 8, tzinfo=UTC))

    assert data["format"] == "playgrounder-backup" and data["version"] == 1
    assert data["exportedAt"] == "2026-12-08T00:00:00.000Z"
    assert data["visits"] == [
        {
            "playgroundId": 4,
            "dates": ["2025-06-02", "2025-07-01"],
            "rating": 5,
            "note": "Hyvä",
            "updatedAt": "2025-07-01T10:00:00.000Z",
        },
        {"playgroundId": 9, "dates": ["2025-08-01"], "updatedAt": "2025-08-01T10:00:00.000Z"},
    ]


def test_run_end_to_end(export, tmp_path, monkeypatch, capsys):
    raw = tmp_path / "raw"
    raw.mkdir()
    gpd.GeoDataFrame(
        {"PKS_ID": [10, 11], "Name_fi": ["Leikkipuisto", "Perhetalo"]},
        geometry=[shapely.Point(24.94, 60.17)] * 2,
        crs=4326,
    ).to_file(raw / "helsinki.gpkg")
    gpd.GeoDataFrame(
        {"element": ["way", "node"], "id": [5, 6], "name": [None, None], "access": [None, "no"]},
        geometry=[shapely.box(24.6, 60.2, 24.6001, 60.2001), shapely.Point(24.7, 60.2)],
        crs=4326,
    ).to_file(raw / "osm.gpkg")
    monkeypatch.setattr(
        legacy,
        "RAW_FILES",
        tuple(r for r in legacy.RAW_FILES if r.name in ("helsinki.gpkg", "osm.gpkg")),
    )
    centroid = shapely.box(24.6, 60.2, 24.6001, 60.2001).centroid
    folder = export(
        [
            legacy_row("p1", 24.94, 60.17, "municipality", "Leikkipuisto", T0, "t"),
            legacy_row("p2", 24.94, 60.17, "municipality", "Perhetalo", T0),
            legacy_row("o1", centroid.x, centroid.y),
            legacy_row("o2", 24.7, 60.2),
        ],
        visits=[{"playground_id": "p2", "visited_at": T1}],
    )
    data = tmp_path / "data"
    schema.write_municipalities([HELSINKI, ESPOO], 2026, "test", data / schema.MUNICIPALITIES)
    args = type(
        "Args",
        (),
        {
            "export": folder,
            "sources": raw,
            "data": data,
            "force": False,
            "backup": tmp_path / "backup.json",
        },
    )

    assert legacy.run(args) == 0

    out = capsys.readouterr().out
    assert "Active: 4 in 0.x - 0 imported twice - 1 duplicates - 1 left out = 2." in out
    rows = schema.read_playgrounds(data / schema.PLAYGROUNDS)
    assert [(r.id, r.source_ref, r.status, r.supervised) for r in rows] == [
        (1, "hel:10", "active", True),
        (2, "hel:11", "deleted", False),
        (3, "osm:way/5", "active", None),
        (4, "osm:node/6", "excluded", None),
    ]
    assert validate.check_playgrounds(rows, [HELSINKI, ESPOO]) == []
    # The visit to the duplicate now points at the playground that stayed.
    assert json.loads(args.backup.read_text())["visits"][0]["playgroundId"] == 1
    # A second run refuses to overwrite.
    assert legacy.run(args) == 1
