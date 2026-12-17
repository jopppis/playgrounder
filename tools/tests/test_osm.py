import argparse
import json
from datetime import UTC, datetime

import pytest
import shapely
from conftest import ESPOO, HELSINKI, playground

from pgtools import osm, schema
from pgtools.schema import Municipality, Playground


@pytest.mark.parametrize(
    ("tags", "why"),
    [
        ({}, None),
        ({"access": "yes"}, None),
        ({"access": "permissive"}, None),
        ({"access": "unknown"}, None),
        ({"access": "private"}, "access=private"),
        ({"access": "customers"}, "access=customers"),
        ({"access": "no"}, "access=no"),
        ({"access": "residents"}, "access=residents"),
        ({"access": "students"}, "access=students"),
        ({"access": "permit"}, "access=permit"),
        ({"indoor": "no"}, None),
        ({"indoor": "yes"}, "indoor=yes"),
        ({"indoor": "room"}, "indoor=room"),
        ({"location": "roof"}, None),
        ({"location": "indoor"}, "location=indoor"),
        ({"fee": "no"}, None),
        ({"fee": "yes"}, "fee=yes"),
        # access decides first.
        ({"access": "customers", "indoor": "yes", "fee": "yes"}, "access=customers"),
    ],
)
def test_left_out(tags, why):
    assert osm.left_out(tags) == why


# pg osm-sync

NOW = datetime(2026, 12, 10, 8, 0, tzinfo=UTC)
# West of Espoo.
KIRKKONUMMI = Municipality("257", "Kirkkonummi", "Kyrkslätt", shapely.box(24.2, 60.1, 24.5, 60.3))
MUNICIPALITIES = [HELSINKI, ESPOO, KIRKKONUMMI]
# About 1.1 m of latitude.
M = 0.00001


def record(id: int, lat: float = 60.2, **fields) -> Playground:
    return playground(id, lon=24.3, lat=lat, **fields)


def element(ref: str, lat: float = 60.2, lon: float = 24.3, **tags: str) -> osm.Element:
    return osm.Element(ref, lon, lat, tags)


def sync(rows, *elements, **options) -> osm.Outcome:
    return osm.sync(rows, list(elements), MUNICIPALITIES, NOW, **options)


def by_id(outcome: osm.Outcome) -> dict[int, Playground]:
    return {r.id: r for r in outcome.rows}


def test_parse_takes_a_ways_centroid_and_a_relations_bounds_centre():
    triangle = [
        {"lon": 24.3, "lat": 60.2},
        {"lon": 24.31, "lat": 60.2},
        {"lon": 24.3, "lat": 60.21},
    ]
    body = json.dumps(
        {
            "osm3s": {"timestamp_osm_base": "2026-12-10T19:19:08Z"},
            "elements": [
                {"type": "node", "id": 1, "lon": 24.3, "lat": 60.2, "tags": {"name": "A"}},
                {"type": "way", "id": 2, "geometry": [*triangle, triangle[0]], "tags": {}},
                {
                    "type": "relation",
                    "id": 3,
                    "bounds": {"minlon": 24.3, "minlat": 60.2, "maxlon": 24.4, "maxlat": 60.3},
                    "tags": {},
                },
            ],
        }
    ).encode()

    elements, timestamp = osm.parse(body)

    assert timestamp == "2026-12-10T19:19:08Z"
    assert [e.ref for e in elements] == ["osm:node/1", "osm:way/2", "osm:relation/3"]
    assert elements[0].name == "A"
    # A third of the way in, not halfway as the bounds' centre would be.
    assert elements[1].lon == pytest.approx(24.30333, abs=1e-4)
    assert elements[1].lat == pytest.approx(60.20333, abs=1e-4)
    assert (elements[2].lon, elements[2].lat) == pytest.approx((24.35, 60.25))


@pytest.mark.parametrize(
    ("tags", "name"),
    [
        ({"name": "Olavs lekpark", "name:fi": "Olavin leikkipuisto"}, "Olavin leikkipuisto"),
        ({"name": "Olavs lekpark", "name:fi": " "}, "Olavs lekpark"),
        ({"name:fi": "Olavin  leikkipuisto"}, "Olavin leikkipuisto"),
        ({"name:sv": "Olavs lekpark"}, None),
    ],
)
def test_the_name_is_the_finnish_one_if_there_is_one(tags, name):
    assert osm.Element("osm:node/1", 24.3, 60.2, tags).name == name


@pytest.mark.parametrize(
    "body",
    [b"<html>busy</html>", b'{"remark": "runtime error: Query timed out", "elements": []}'],
)
def test_parse_refuses_a_broken_or_cut_short_response(body):
    with pytest.raises(osm.SyncError):
        osm.parse(body)


def test_a_record_takes_its_elements_name_and_a_move_of_5_m_or_more():
    rows = [
        record(1),
        record(2, lat=60.21),
        record(3, lat=60.22, manual_fields=["geometry", "name"]),
    ]

    outcome = sync(
        rows,
        element("osm:node/1", lat=60.2 + 6 * M, name="Uusi  nimi "),
        element("osm:node/2", lat=60.21 + 3 * M, name="Leikkipuisto 2"),
        element("osm:node/3", lat=60.22 + 20 * M, name="OSM:n nimi"),
    )

    one, two, three = outcome.rows
    assert (one.name, one.lat, one.rev, one.updated_at) == ("Uusi nimi", 60.2 + 6 * M, 2, NOW)
    assert two == rows[1], "a move under 5 m is ignored"
    assert three == rows[2], "a person set the name and the point"
    assert [new.id for _, new in outcome.renamed] == [1]
    assert [(r.id, round(gap)) for r, gap in outcome.moved] == [(1, 7)]
    assert rows[0].name == "Leikkipuisto 1", "the input rows are left as they were"


def test_the_rule_excludes_a_record_and_brings_one_back():
    rows = [record(1), record(2, lat=60.21, status="excluded")]

    outcome = sync(
        rows,
        element("osm:node/1", name="Leikkipuisto 1", access="private"),
        element("osm:node/2", lat=60.21, name="Leikkipuisto 2", access="yes"),
    )

    assert [(r.status, r.rev) for r in outcome.rows] == [("excluded", 2), ("active", 2)]
    assert [(r.id, why) for r, why in outcome.excluded] == [(1, "access=private")]
    assert [r.id for r in outcome.back] == [2]
    assert outcome.removed == 1


def test_a_gone_element_leaves_a_tombstone():
    rows = [
        record(1),
        record(2, lat=60.21, status="deleted"),
        record(3, lat=60.22, source="municipality", source_ref="hel:3"),
    ]

    outcome = sync(rows, element("osm:node/2", lat=60.21, name="Takaisin"))

    assert [(r.status, r.rev) for r in outcome.rows] == [
        ("deleted", 2),
        ("deleted", 1),
        ("active", 1),
    ]
    assert [r.id for r in outcome.vanished] == [1]
    assert outcome.place["osm:node/1"] == "Kirkkonummi"
    assert outcome.removed == 1


def test_an_element_mapped_again_takes_over_the_record():
    rows = [record(1), record(2, lat=60.21)]

    outcome = sync(
        rows,
        element("osm:way/9", lat=60.2 + 9 * M, name="Leikkipuisto 1"),
        element("osm:node/2", lat=60.21, name="Leikkipuisto 2"),
    )

    one = by_id(outcome)[1]
    assert (one.source_ref, one.status, one.rev) == ("osm:way/9", "active", 2)
    assert (one.lat, one.name) == (60.2 + 9 * M, "Leikkipuisto 1")
    assert [(old.source_ref, new.source_ref) for old, new, _ in outcome.remapped] == [
        ("osm:node/1", "osm:way/9")
    ]
    assert outcome.vanished == outcome.added == []
    assert outcome.removed == 0


def test_an_element_near_two_gone_records_takes_over_neither():
    rows = [record(1), record(2, lat=60.2 + 20 * M)]

    outcome = sync(rows, element("osm:way/9", lat=60.2 + 10 * M))

    assert [r.status for r in outcome.rows] == ["deleted", "deleted"]
    assert [(e.ref, r.id) for e, r, _ in outcome.review] == [("osm:way/9", 1)]


def test_new_elements():
    rows = [
        record(1, name=None),
        record(2, lat=60.25, source="municipality", source_ref="hel:2"),
        record(5, lat=60.21, source="manual", source_ref=None),
    ]
    near = 60.21 + 20 * M

    outcome = sync(
        rows,
        element("osm:node/1"),
        element("osm:way/30", lat=60.23),  # near node 31, and named ones go first
        element("osm:node/31", lat=60.23 + 10 * M, name="Uusi"),
        element("osm:node/32", lat=near),  # near record 5
        element("osm:node/33", lat=60.24, access="private"),
        element("osm:node/34", lat=60.25 + 150 * M),  # near municipal record 2
        element("osm:node/35", lat=near + 4 * M),
        element("osm:node/36", lat=near - 4 * M),
        add=["osm:node/35", "osm:way/99"],
        ignore=["osm:node/36"],
    )

    rows = by_id(outcome)
    assert [(r.id, r.source_ref, r.status) for r in outcome.added] == [
        (6, "osm:node/31", "active"),
        (7, "osm:node/35", "active"),
    ]
    assert (rows[6].name, rows[6].rev, rows[6].updated_at, rows[6].manual_fields) == (
        "Uusi",
        1,
        NOW,
        [],
    )
    assert [(r.id, r.source_ref, r.status) for r in outcome.ignored] == [
        (8, "osm:node/36", "deleted")
    ]
    assert [(e.ref, r.id, round(gap)) for e, r, gap in outcome.review] == [("osm:node/32", 5, 22)]
    assert [
        (r.id, r.source_ref, r.status, kept.id, round(gap)) for r, kept, gap in outcome.doubles
    ] == [(9, "osm:way/30", "deleted", 6, 11)]
    assert outcome.not_added == {"access=private": 1}
    assert outcome.near_open_data == 1
    assert outcome.unknown == ["osm:way/99"]


def test_municipal_records_keep_out_new_elements_within_200_m_even_as_tombstones():
    rows = [
        record(1, source="municipality", source_ref="hel:1"),
        record(2, lat=60.22, source="municipality", source_ref="hel:2", status="deleted"),
    ]

    outcome = sync(
        rows,
        element("osm:node/10", lat=60.2 + 170 * M, name="Leikkipuisto"),  # 189 m, named
        element("osm:node/11", lat=60.2 - 190 * M),  # 211 m
        element("osm:node/12", lat=60.22 + 100 * M),  # 111 m from a tombstone
    )

    assert outcome.near_open_data == 2
    assert [r.source_ref for r in outcome.added] == ["osm:node/11"]


def test_osm_records_within_100_m_of_one_that_comes_first_become_tombstones():
    rows = [
        record(1, name=None),
        record(2, lat=60.2 + 50 * M),  # named, so it comes before 1
        record(3, lat=60.2 + 135 * M, name=None),  # 95 m from 2, 150 m from 1
        record(4, lat=60.2 + 300 * M, source="manual", source_ref=None),
        record(5, lat=60.2 + 330 * M, source="manual", source_ref=None),
        record(6, lat=60.2 + 400 * M),  # 111 m from 4, 78 m from 5
        record(7, lat=60.2 + 520 * M, name=None),  # 132 m from 6, 210 m from 5
    ]
    elements = [element(r.source_ref, lat=r.lat, name=r.name) for r in rows if r.source == "osm"]

    outcome = sync(rows, *elements)

    assert [(r.id, r.status, kept.id, round(gap)) for r, kept, gap in outcome.too_close] == [
        (1, "deleted", 2, 56),
        (3, "deleted", 2, 95),
        (6, "deleted", 5, 78),
    ]
    assert [r.id for r in outcome.rows if r.active] == [2, 4, 5, 7]
    assert outcome.removed == 3, "they count toward the limit"


def test_osm_records_within_200_m_of_a_municipal_record_become_tombstones():
    rows = [
        record(1, source="municipality", source_ref="hel:1", status="deleted"),
        record(2, lat=60.2 + 170 * M),  # 189 m, named
        record(3, lat=60.2 - 190 * M),  # 211 m
    ]
    elements = [element(r.source_ref, lat=r.lat, name=r.name) for r in rows[1:]]

    outcome = sync(rows, *elements)

    assert [(r.id, kept.id, round(gap)) for r, kept, gap in outcome.too_close] == [(2, 1, 189)]
    assert [r.id for r in outcome.rows if r.active] == [3]


def test_an_element_mapped_again_near_a_municipal_record_takes_over_the_record():
    rows = [
        record(1, source="municipality", source_ref="hel:1"),
        record(2, lat=60.2 + 190 * M),  # 211 m
    ]

    outcome = sync(rows, element("osm:way/9", lat=60.2 + 166 * M, name="Leikkipuisto 2"))

    two = by_id(outcome)[2]
    assert (two.source_ref, two.status) == ("osm:way/9", "deleted")
    assert [(r.id, kept.id, round(gap)) for r, kept, gap in outcome.too_close] == [(2, 1, 185)]
    assert outcome.near_open_data == 0
    assert outcome.vanished == outcome.remapped == []


def test_an_added_element_stays_however_close():
    rows = [record(1)]

    outcome = sync(
        rows,
        element("osm:node/1", name="Leikkipuisto 1"),
        element("osm:node/2", lat=60.2 + 20 * M),
        add=["osm:node/2"],
    )

    assert [r.source_ref for r in outcome.added] == ["osm:node/2"]
    assert [(r.id, kept.id) for r, kept, _ in outcome.too_close] == [(1, 2)]


def test_add_naming_a_record_doesnt_keep_it():
    rows = [record(1), record(2, lat=60.2 + 50 * M, name=None)]
    elements = [element(r.source_ref, lat=r.lat, name=r.name) for r in rows]

    outcome = sync(rows, *elements, add=["osm:node/2"])

    assert [(r.id, kept.id) for r, kept, _ in outcome.too_close] == [(2, 1)]
    assert outcome.unknown == ["osm:node/2"]


def test_a_record_too_close_isnt_also_listed_as_moved():
    rows = [record(1), record(2, lat=60.21, name=None)]

    outcome = sync(
        rows, element("osm:node/1", name="Leikkipuisto 1"), element("osm:node/2", lat=60.2 + 40 * M)
    )

    assert [r.id for r, _, _ in outcome.too_close] == [2]
    assert outcome.moved == []


def test_problems_stop_the_write():
    rows = [record(i, lat=60.2 + i * 0.001) for i in range(1, 21)]
    elements = [element(f"osm:node/{r.id}", lat=r.lat, name=r.name) for r in rows]

    one_gone = sync(rows, *elements[1:])
    two_gone = sync(rows, *elements[2:])
    # Moved out of Finland, which pg validate refuses.
    moved_out = sync(rows, element("osm:node/1", lat=50.0, name="Leikkipuisto 1"), *elements[1:])

    assert osm.problems(one_gone, MUNICIPALITIES, allow_removals=False) == []
    [problem] = osm.problems(two_gone, MUNICIPALITIES, allow_removals=False)
    assert problem.startswith("2 of the 20 active OSM records would go")
    assert osm.problems(two_gone, MUNICIPALITIES, allow_removals=True) == []
    found = osm.problems(moved_out, MUNICIPALITIES, allow_removals=True)
    assert found[0] == "The result fails pg validate:"
    assert "outside Finland's bounding box" in found[1]


def test_run(tmp_path, capsys):
    data = tmp_path / "data"
    schema.write_municipalities(MUNICIPALITIES, 2026, "test", data / schema.MUNICIPALITIES)
    schema.write_playgrounds([record(1)], data / schema.PLAYGROUNDS)
    response = tmp_path / "overpass.json"
    response.write_text(
        json.dumps(
            {
                "osm3s": {"timestamp_osm_base": "2026-12-10T19:19:08Z"},
                "elements": [
                    {"type": "node", "id": 1, "lon": 24.3, "lat": 60.2, "tags": {"name": "Uusi"}},
                    {"type": "node", "id": 2, "lon": 24.3, "lat": 60.25, "tags": {}},
                ],
            }
        )
    )
    args = argparse.Namespace(
        response=response,
        add=[],
        ignore=[],
        allow_removals=False,
        dry_run=True,
        data=data,
        out=tmp_path / "out",
    )

    assert osm.run(args) == 0
    assert [r.name for r in schema.read_playgrounds(data / schema.PLAYGROUNDS)] == [
        "Leikkipuisto 1"
    ]
    report = (tmp_path / "out" / "report.md").read_text()
    assert "- Added: 1\n- Mapped again, keeping their IDs: 0\n- Renamed: 1\n" in report
    assert '[node/1](https://www.openstreetmap.org/node/1), Kirkkonummi: "Leikkipuisto 1"' in report

    args.dry_run = False
    assert osm.run(args) == 0
    rows = schema.read_playgrounds(data / schema.PLAYGROUNDS)
    assert [(r.id, r.name, r.source_ref) for r in rows] == [
        (1, "Uusi", "osm:node/1"),
        (2, None, "osm:node/2"),
    ]
    assert "Wrote" in capsys.readouterr().out
