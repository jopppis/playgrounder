import argparse
from dataclasses import replace
from datetime import UTC, datetime

import pytest
import shapely
from conftest import ESPOO, HELSINKI, playground

from pgtools import municipal, schema
from pgtools.municipal import Unit
from pgtools.schema import Municipality, Playground

NOW = datetime(2026, 12, 11, 8, 0, tzinfo=UTC)
TURKU = Municipality("853", "Turku", "Åbo", shapely.box(22.1, 60.40, 22.4, 60.55))
KAARINA = Municipality("202", "Kaarina", "S:t Karins", shapely.box(22.4, 60.35, 22.6, 60.55))
OULU = Municipality("564", "Oulu", "Uleåborg", shapely.box(25.3, 64.9, 25.7, 65.1))
MUNICIPALITIES = [HELSINKI, ESPOO, TURKU, KAARINA, OULU]
# About 1.1 m of latitude.
M = 0.00001


def record(id: int, ref: str, lat: float = 60.2, lon: float = 24.9, **fields) -> Playground:
    fields = {"source": "municipality", "source_ref": ref, "supervised": False} | fields
    return playground(id, lon=lon, lat=lat, **fields)


def unit(ref: str, lat: float = 60.2, lon: float | None = 24.9, **fields) -> Unit:
    known = ref.startswith("hel:")
    fields = {
        "name": f"Leikkipuisto {ref.partition(':')[2]}",
        "supervised": False if known else None,
    } | fields
    return Unit(ref, lon, None if lon is None else lat, **fields)


def sync(rows, *units: Unit, **options) -> municipal.Outcome:
    by_dataset: dict[str, list[Unit]] = {"hel": []}
    for u in units:
        by_dataset.setdefault(u.dataset, []).append(u)
    return municipal.sync(rows, by_dataset, MUNICIPALITIES, NOW, **options)


def by_id(outcome: municipal.Outcome) -> dict[int, Playground]:
    return {r.id: r for r in outcome.rows}


def test_each_dataset_has_a_prefix():
    assert {d.prefix for d in municipal.DATASETS} == set(schema.MUNICIPAL_DATASETS)


# Reading the datasets


@pytest.mark.parametrize(
    ("park", "name"),
    [
        ("837IHAISTENPUISTO 2582-005", "Ihaistenpuisto"),
        ("837EMIL AALTOSEN PUISTO 0010-001", "Emil aaltosen puisto"),
        ("837KUMPULANPUISTO", "Kumpulanpuisto"),
        ("", None),
        (None, None),
    ],
)
def test_tampere_name(park, name):
    assert municipal.tampere_name(park) == name


def test_fetch_hel_marks_supervised_play_and_keeps_units_without_a_point(monkeypatch):
    nodes = {
        municipal.TPR_UNSUPERVISED: [
            {"id": 1, "name_fi": " Leikkipaikka  Pikku ", "longitude": 24.9, "latitude": 60.2},
            {"id": 3, "name_fi": "Leikkipuisto Ei pistettä"},
        ],
        municipal.TPR_SUPERVISED: [
            {"id": 2, "name_fi": "Leikkipuisto Iso", "longitude": 25.0, "latitude": 60.21}
        ],
    }
    monkeypatch.setattr(municipal, "_get", lambda url: nodes[int(url.rpartition("=")[2])])
    assert municipal.fetch_hel() == [
        Unit("hel:1", 24.9, 60.2, "Leikkipaikka Pikku", False),
        Unit("hel:3", None, None, "Leikkipuisto Ei pistettä", False),
        Unit("hel:2", 25.0, 60.21, "Leikkipuisto Iso", True),
    ]


def test_fetch_tku_reads_every_page(monkeypatch):
    def page(offset: int, size: int) -> dict:
        return {
            "features": [
                {
                    "geometry": {"coordinates": [22.2, 60.45, 0]},
                    "properties": {"Id": str(offset + i), "Leikkipaikkanimi": f"Paikka {i}"},
                }
                for i in range(size)
            ]
        }

    asked = []

    def get(url: str) -> dict:
        offset = int(url.partition("offset=")[2])
        asked.append(offset)
        return page(offset, municipal.TURKU_PAGE if offset < 200 else 30)

    monkeypatch.setattr(municipal, "_get", get)
    units = municipal.fetch_tku()
    assert asked == [0, 100, 200]
    assert len(units) == 230
    assert units[0] == Unit("tku:0", 22.2, 60.45, "Paikka 0")


def test_fetch_tre_projects_points_and_marks_planned_playgrounds(monkeypatch):
    def feature(id_: int, x: float, y: float, action: str) -> dict:
        return {
            "geometry": {"type": "Point", "coordinates": [x, y]},
            "properties": {
                "ID": id_,
                "viheralueen_nimi_tunnus": "837IHAISTENPUISTO 2582-005",
                "toimenpide": action,
            },
        }

    body = {
        "crs": {"properties": {"name": "urn:ogc:def:crs:EPSG::3878"}},
        "features": [
            feature(1, 24482524.15639, 6825507.52671, "Säilytettävä"),
            feature(2, 24482600.0, 6825600.0, municipal.TAMPERE_PLANNED),
        ],
    }
    monkeypatch.setattr(municipal, "_get", lambda url: body)
    first, second = municipal.fetch_tre()
    assert (first.ref, first.name, first.planned) == ("tre:1", "Ihaistenpuisto", False)
    # Where 0.x put the same point, from the same coordinates.
    assert first.lon == pytest.approx(23.6714419, abs=1e-7)
    assert first.lat == pytest.approx(61.5381675, abs=1e-7)
    assert second.planned

    body["crs"]["properties"]["name"] = "urn:ogc:def:crs:EPSG::4326"
    with pytest.raises(municipal.SyncError, match="not EPSG:3878"):
        municipal.fetch_tre()


@pytest.mark.parametrize(
    ("tunnus", "name"),
    [
        ("564 PORKKANAKUJAN LEIKKIPAIKKA", "Porkkanakujan leikkipaikka"),
        ("564 Navettakankaan leikkipaikka", "Navettakankaan leikkipaikka"),
        ("564 MERI-TOPPILAN KESKUSLEIKKIPUISTO", "Meri-Toppilan keskusleikkipuisto"),
        ("564 ÄIMÄRAUTION LEIKKIPAIKKA ", "Äimäraution leikkipaikka"),
    ],
)
def test_oulu_name(tunnus, name):
    assert municipal.oulu_name(tunnus) == name


OULU_GML = """<?xml version="1.0" encoding="utf-8"?>
<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs"
 xmlns:gml="http://www.opengis.net/gml" xmlns:gis="http://www.tekla.com/schemas/gis">
 <gml:featureMember><gis:Leikkipaikat>
  <gis:Tunnus>564 LETONPUISTON LEIKKIPAIKKA</gis:Tunnus>
  <gis:Geometry><gml:Point srsName="http://www.opengis.net/gml/srs/epsg.xml#{srid}">
   <gml:coordinates>421028.732,7223068.482,0.000</gml:coordinates>
  </gml:Point></gis:Geometry>
 </gis:Leikkipaikat></gml:featureMember>
</wfs:FeatureCollection>"""


def test_fetch_oulu_projects_points_and_asks_for_every_playground(monkeypatch):
    asked = []

    def read(url: str) -> bytes:
        asked.append(url)
        return OULU_GML.format(srid=3067).encode()

    monkeypatch.setattr(municipal, "_read", read)
    [only] = municipal.fetch_oulu()
    assert f"maxFeatures={municipal.OULU_MAX}" in asked[0]
    assert (only.ref, only.name) == (
        "oulu:564 LETONPUISTON LEIKKIPAIKKA",
        "Letonpuiston leikkipaikka",
    )
    # Where the service puts the same point when asked for EPSG:4326.
    assert only.lon == pytest.approx(25.3175292, abs=1e-6)
    assert only.lat == pytest.approx(65.1216872, abs=1e-6)


@pytest.mark.parametrize(
    ("body", "error"),
    [
        (OULU_GML.format(srid=4326), "not EPSG:3067"),
        (
            '<ServiceExceptionReport xmlns="http://www.opengis.net/ogc">'
            "<ServiceException>Unknown layer</ServiceException></ServiceExceptionReport>",
            "Unknown layer",
        ),
        ("<html>Down</html", "not XML"),
    ],
)
def test_fetch_oulu_refuses_what_isnt_its_data(monkeypatch, body, error):
    monkeypatch.setattr(municipal, "_read", lambda url: body.encode())
    with pytest.raises(municipal.SyncError, match=error):
        municipal.fetch_oulu()


def test_fetch_refuses_an_empty_dataset_and_one_that_lists_a_unit_twice():
    def dataset(*refs: str) -> municipal.Dataset:
        return municipal.Dataset("hel", frozenset(), lambda: [unit(r) for r in refs])

    assert municipal.fetch([dataset("hel:2", "hel:10")]) == {"hel": [unit("hel:2"), unit("hel:10")]}
    with pytest.raises(municipal.SyncError, match="lists hel:1 twice"):
        municipal.fetch([dataset("hel:1", "hel:1")])
    with pytest.raises(municipal.SyncError, match="empty"):
        municipal.fetch([dataset()])


def test_save_and_load_give_the_same_units(tmp_path):
    units = {"hel": [unit("hel:1"), unit("hel:2", lon=None)], "tre": [unit("tre:1", planned=True)]}
    municipal.save(units, NOW, tmp_path / "units.json")
    assert municipal.load(tmp_path / "units.json") == (units, "2026-12-11T08:00:00+00:00")
    (tmp_path / "units.json").write_text("{}")
    with pytest.raises(municipal.SyncError):
        municipal.load(tmp_path / "units.json")


# Syncing


def test_sync_updates_names_points_and_supervised_play():
    rows = [
        record(1, "hel:1", name="Vanha"),
        record(2, "hel:2", lat=60.2 + 6 * M),
        record(3, "hel:3", lat=60.2 + 50 * M),  # moves 4 m: too little
        record(4, "hel:4", lat=60.21),
        record(5, "hel:5", lat=60.22),
    ]
    outcome = sync(
        rows,
        unit("hel:1", name="Uusi"),
        unit("hel:2"),
        unit("hel:3", lat=60.2 + 54 * M),
        unit("hel:4", lat=60.21, supervised=True),
        unit("hel:5", lat=60.22),
    )
    rows_after = by_id(outcome)
    assert rows_after[1].name == "Uusi"
    assert rows_after[2].lat == 60.2
    assert rows_after[3].lat == 60.2 + 50 * M
    assert rows_after[4].supervised is True
    assert rows_after[5] == rows[4]
    assert [(r.id, r.rev, r.updated_at) for r in rows_after.values() if r.rev > 1] == [
        (1, 2, NOW),
        (2, 2, NOW),
        (4, 2, NOW),
    ]
    assert [(old.name, new.name) for old, new in outcome.renamed] == [("Vanha", "Uusi")]
    assert [(r.id, round(gap)) for r, gap in outcome.moved] == [(2, 7)]
    assert [r.id for r in outcome.supervised] == [4]


def test_sync_keeps_what_a_person_set_and_supervised_play_a_dataset_doesnt_know():
    rows = [
        record(1, "hel:1", name="Oma", manual_fields=["geometry", "name", "supervised"]),
        record(2, "tre:2", lat=60.3, lon=23.7, supervised=None),
    ]
    outcome = sync(
        rows,
        unit("hel:1", lat=60.21, name="Uusi", supervised=True),
        unit("tre:2", lat=60.3, lon=23.7),
    )
    assert outcome.rows == rows


def test_sync_leaves_a_unit_without_a_point_where_it_is():
    rows = [record(1, "hel:1", name="Vanha")]
    outcome = sync(rows, unit("hel:1", lon=None, name="Uusi"))
    assert by_id(outcome)[1].name == "Uusi"
    assert (by_id(outcome)[1].lon, by_id(outcome)[1].lat) == (24.9, 60.2)
    assert outcome.moved == []


def test_sync_makes_gone_units_tombstones_unless_the_city_gave_a_new_id():
    rows = [
        record(1, "hel:1"),
        record(2, "hel:2", lat=60.21),
        record(3, "hel:3", lat=60.22, status="deleted"),
    ]
    outcome = sync(rows, unit("hel:9", lat=60.21 + 10 * M, name="Uusi nimi"))
    rows_after = by_id(outcome)
    assert (rows_after[1].status, rows_after[1].rev) == ("deleted", 2)
    assert rows_after[2].source_ref == "hel:9"
    assert (rows_after[2].status, rows_after[2].name) == ("active", "Uusi nimi")
    assert rows_after[3] == rows[2]
    assert [r.id for r in outcome.vanished] == [1]
    assert [(old.source_ref, new.source_ref) for old, new, _ in outcome.remapped] == [
        ("hel:2", "hel:9")
    ]
    assert outcome.removed == {"hel": 1}
    assert outcome.added == []


def test_sync_pairs_new_ids_only_within_a_dataset():
    rows = [record(1, "hel:1", lat=60.45, lon=22.3)]
    outcome = sync(rows, unit("tku:9", lat=60.45 + 10 * M, lon=22.3))
    assert by_id(outcome)[1].status == "deleted"
    assert [(u.ref, r.id) for u, r, _ in outcome.review] == [("tku:9", 1)]


def test_sync_adds_new_units_in_the_datasets_cities_only():
    rows = [record(1, "hel:1")]
    outcome = sync(
        rows,
        unit("hel:1"),
        unit("hel:5", lat=60.25, supervised=True),
        unit("hel:6", lat=60.25, lon=24.6),  # Espoo
        unit("tku:7", lat=60.45, lon=22.3),  # Turku
        unit("tku:8", lat=60.45, lon=22.5),  # Kaarina
        unit("tku:9", lat=60.25, lon=24.7),  # Espoo, not the dataset's
        unit("hel:9", lon=None),
        unit("tre:10", lat=60.26, planned=True),
    )
    assert [(r.id, r.source_ref, r.source, r.supervised, r.rev) for r in outcome.added] == [
        (2, "hel:5", "municipality", True, 1),
        (3, "hel:6", "municipality", False, 1),
        (4, "tku:7", "municipality", None, 1),
        (5, "tku:8", "municipality", None, 1),
    ]
    assert outcome.outside == {"tku": 1}
    assert (outcome.no_point, outcome.planned) == (1, 1)
    assert outcome.place["tku:7"] == "Turku"
    assert outcome.place["tku:8"] == "Kaarina"


def test_sync_reviews_new_units_near_a_playground_and_takes_add_and_ignore():
    rows = [
        record(1, "hel:1"),
        record(2, "osm:node/2", source="osm", lat=60.21, supervised=None, status="deleted"),
    ]
    near = [
        unit("hel:1"),
        unit("hel:5", lat=60.2 + 20 * M),
        unit("hel:6", lat=60.21 + 20 * M),
        unit("hel:7", lat=60.25),
        unit("hel:8", lat=60.25 + 10 * M),
    ]
    outcome = sync(rows, *near)
    assert [(u.ref, r.id, round(gap)) for u, r, gap in outcome.review] == [
        ("hel:5", 1, 22),
        ("hel:6", 2, 22),
        ("hel:8", 3, 11),
    ]
    assert [r.source_ref for r in outcome.added] == ["hel:7"]

    outcome = sync(rows, *near, add=["hel:5"], ignore=["hel:6", "hel:99"])
    assert [(r.source_ref, r.status) for r in outcome.added] == [
        ("hel:5", "active"),
        ("hel:7", "active"),
    ]
    assert [(r.source_ref, r.status) for r in outcome.ignored] == [("hel:6", "deleted")]
    assert outcome.unknown == ["hel:99"]


def osm_record(id: int, lat: float, **fields) -> Playground:
    return record(id, f"osm:node/{id}", lat=lat, source="osm", supervised=None, **fields)


def test_sync_gives_new_units_the_osm_records_they_match():
    rows = [
        osm_record(1, 60.21, name=None),
        osm_record(2, 60.22, name="Kirismäenpuisto"),
        osm_record(3, 60.23, name="Toinen puisto"),
        osm_record(4, 60.24, name="Oma nimi", manual_fields=("name",)),
    ]
    outcome = sync(
        rows,
        unit("hel:11", lat=60.21 + 20 * M, name="Silvolanpuisto", supervised=True),
        unit("hel:12", lat=60.22 + 150 * M, name="kirismäenpuisto"),
        unit("hel:13", lat=60.23 + 150 * M, name="Kolmas puisto"),
        unit("hel:14", lat=60.24 + 10 * M),
    )
    after = by_id(outcome)
    assert [(old.id, new.source_ref, round(gap)) for old, new, gap in outcome.from_osm] == [
        (1, "hel:11", 22),
        (2, "hel:12", 167),
        (4, "hel:14", 11),
    ]
    assert after[1] == replace(
        rows[0],
        source="municipality",
        source_ref="hel:11",
        name="Silvolanpuisto",
        lat=60.21 + 20 * M,
        supervised=True,
        rev=2,
        updated_at=NOW,
    )
    assert after[2].name == "kirismäenpuisto"
    assert (after[4].name, after[4].source) == ("Oma nimi", "municipality")
    # A different name 150 m away isn't a match: the OSM record is too close to the new one.
    assert [r.source_ref for r in outcome.added] == ["hel:13"]
    assert [(r.id, kept.source_ref) for r, kept, _ in outcome.too_close] == [(3, "hel:13")]
    text = municipal.report(outcome, {"hel": []}, "2026-12-11T08:00:00+00:00", [])
    assert "## From OSM (3)" in text
    assert (
        '- id 2 "kirismäenpuisto", [hel:12](https://palvelukartta.hel.fi/fi/unit/12), Helsinki:'
        ' was [node/2](https://www.openstreetmap.org/node/2) "Kirismäenpuisto", 167 m away'
    ) in text


def test_sync_matches_an_osm_record_only_one_to_one():
    rows = [
        osm_record(1, 60.21),
        osm_record(2, 60.22, name=None),
        record(3, "hel:3", lat=60.22),
        osm_record(4, 60.24, name="Puisto"),
        osm_record(5, 60.25, name="Viides"),
        record(6, "hel:6", lat=60.25 + 150 * M),
    ]
    outcome = sync(
        rows,
        unit("hel:3", lat=60.22),
        unit("hel:6", lat=60.25 + 150 * M),
        unit("hel:11", lat=60.21 + 15 * M),
        unit("hel:12", lat=60.21 - 15 * M),
        unit("hel:13", lat=60.22 + 20 * M),
        unit("hel:14", lat=60.24 + 100 * M, name="Puisto"),
        unit("hel:15", lat=60.24 - 100 * M, name="Puisto"),
        unit("hel:16", lat=60.25 + 160 * M, name="Viides"),
    )
    assert outcome.from_osm == []
    # Two units within 30 m of one record, a unit within 30 m of two records, two units with
    # the record's name, and a unit with the record's name but another record within 30 m.
    assert [(u.ref, r.id) for u, r, _ in outcome.review] == [
        ("hel:11", 1),
        ("hel:12", 1),
        ("hel:13", 2),
        ("hel:16", 6),
    ]
    assert [r.source_ref for r in outcome.added] == ["hel:14", "hel:15"]


def test_sync_adds_a_unit_named_in_add_instead_of_matching_it():
    rows = [osm_record(1, 60.21)]
    outcome = sync(rows, unit("hel:11", lat=60.21 + 10 * M), add=["hel:11"])
    assert outcome.from_osm == []
    assert [r.source_ref for r in outcome.added] == ["hel:11"]
    assert by_id(outcome)[1].status == "deleted"


def test_sync_leaves_other_datasets_and_sources_alone():
    rows = [
        record(1, "oulu:564 PUISTO", lat=65.0, lon=25.5),
        record(2, "osm:node/2", source="osm", lat=60.3, supervised=None),
        record(3, None, source="manual", lat=60.28, supervised=None),
    ]
    outcome = sync(rows)
    assert outcome.rows == rows
    assert outcome.active_before == {}


def test_problems_stop_a_sync_that_loses_too_much_of_a_dataset():
    rows = [record(i, f"hel:{i}", lat=60.1 + i * 0.001) for i in range(1, 21)]
    units = [unit(f"hel:{i}", lat=60.1 + i * 0.001) for i in range(1, 20)]
    assert municipal.problems(sync(rows, *units), MUNICIPALITIES, False) == []
    outcome = sync(rows, *units[:18])
    problem = municipal.problems(outcome, MUNICIPALITIES, False)
    assert problem[1:] == ["hel: 2 of 20"]
    assert municipal.problems(outcome, MUNICIPALITIES, True) == []


def test_sync_makes_osm_records_near_a_municipal_one_tombstones():
    rows = [
        record(1, "osm:node/1", source="osm", lat=60.21, supervised=None),
        record(2, "osm:node/2", source="osm", lat=60.23, supervised=None),
    ]
    outcome = sync(rows, unit("hel:5", lat=60.21 + 150 * M))
    assert [r.source_ref for r in outcome.added] == ["hel:5"]
    assert [(r.id, r.status, kept.source_ref) for r, kept, _ in outcome.too_close] == [
        (1, "deleted", "hel:5")
    ]
    assert by_id(outcome)[2].active
    text = municipal.report(outcome, {"hel": []}, "2026-12-11T08:00:00+00:00", [])
    assert "## OSM playgrounds too close (1)" in text


def test_problems_stop_an_invalid_result():
    rows = [record(1, "hel:1"), record(2, None, source="manual", lat=60.21)]
    outcome = sync(rows, unit("hel:1"), unit("hel:5", lat=60.21 + 2 * M), add=["hel:5"])
    assert municipal.problems(outcome, MUNICIPALITIES, False)[0] == (
        "The result fails pg validate:"
    )


def test_report_lists_the_changes():
    rows = [record(1, "hel:1", name="Vanha"), record(2, "tre:2", lat=60.21)]
    units = {"hel": [unit("hel:1", name="Uusi")], "tre": []}
    outcome = municipal.sync(rows, units, MUNICIPALITIES, NOW)
    text = municipal.report(outcome, units, "2026-12-11T08:00:00+00:00", [])
    assert "- Read: hel 1 playgrounds, tre 0 playgrounds" in text
    assert (
        '- id 1, [hel:1](https://palvelukartta.hel.fi/fi/unit/1), Helsinki: "Vanha" → "Uusi"'
        in text
    )
    assert "## Gone from the dataset (1)" in text
    assert '- id 2 "Leikkipuisto 2", `tre:2`, Helsinki' in text


# Command


def test_run_writes_the_data_and_the_report(tmp_path, capsys):
    data = tmp_path / "data"
    schema.write_municipalities(MUNICIPALITIES, 2026, "test", data / schema.MUNICIPALITIES)
    schema.write_playgrounds([record(1, "hel:1", name="Vanha")], data / schema.PLAYGROUNDS)
    saved = tmp_path / "units.json"
    municipal.save({"hel": [unit("hel:1", name="Uusi")]}, NOW, saved)
    args = argparse.Namespace(
        units=saved,
        add=[],
        ignore=[],
        allow_removals=False,
        dry_run=True,
        data=data,
        out=tmp_path / "out",
    )
    assert municipal.run(args) == 0
    assert schema.read_playgrounds(data / schema.PLAYGROUNDS)[0].name == "Vanha"
    assert "Renamed: 1" in capsys.readouterr().out
    assert "## Renamed (1)" in (tmp_path / "out" / "report.md").read_text()

    args.dry_run = False
    assert municipal.run(args) == 0
    assert schema.read_playgrounds(data / schema.PLAYGROUNDS)[0].name == "Uusi"

    municipal.save({"hel": []}, NOW, saved)
    assert municipal.run(args) == 1
    assert "nothing was written" in capsys.readouterr().out
    assert schema.read_playgrounds(data / schema.PLAYGROUNDS)[0].status == "active"
