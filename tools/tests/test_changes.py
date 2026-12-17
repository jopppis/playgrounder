import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from conftest import WHEN, playground

from pgtools import changes, schema
from pgtools.schema import Playground, Review

NOW = datetime(2026, 12, 10, 8, 0, tzinfo=UTC)
CASES = sorted((schema.REPO / "fixtures" / "changes").glob("*.json"))


def changes_file(*features: dict) -> str:
    return json.dumps(
        {
            "type": "FeatureCollection",
            "format": "playgrounder-changes",
            "version": 2,
            "exportedAt": "2026-12-09T10:00:00.000Z",
            "features": list(features),
        }
    )


def feature(id, op, base_rev, patch=None, at=(24.94, 60.17)) -> dict:
    if patch and "geometry" in patch:
        at = patch["geometry"]
        patch = {**patch, "geometry": point(*at)}
    result = {
        "type": "Feature",
        "geometry": point(*at),
        "properties": {
            "op": op,
            "baseRev": base_rev,
            "patch": patch or {},
            "updatedAt": "2026-12-09T09:00:00.000Z",
        },
    }
    if id is not None:
        result["id"] = id
    return result


def point(lon, lat) -> dict:
    return {"type": "Point", "coordinates": [lon, lat]}


def apply(rows, *features):
    return changes.apply(rows, changes.read_changes(changes_file(*features)), NOW)


# The cases the app's overlay runs too (web/src/store/edits.test.ts).


def master_rows(collection: dict) -> list[Playground]:
    return [
        Playground(
            id=f["id"],
            lon=f["geometry"]["coordinates"][0],
            lat=f["geometry"]["coordinates"][1],
            name=f["properties"].get("name"),
            source=f["properties"]["source"],
            source_ref=f["properties"].get("source_ref"),
            supervised=f["properties"].get("supervised"),
            rev=f["properties"]["rev"],
            updated_at=WHEN,
        )
        for f in collection["features"]
    ]


def master_reviews(collection: dict) -> list[Review]:
    return [
        Review(link["url"], link["site"], f["id"], "Arvio")
        for f in collection["features"]
        for link in f["properties"].get("reviews", [])
    ]


def as_expected(row: Playground, reviews: list[Review] = ()) -> dict:
    links = sorted((r.site, r.url) for r in reviews if r.playground_id == row.id)
    properties = {
        "name": row.name,
        "source": row.source,
        "supervised": row.supervised,
        "reviews": [{"site": site, "url": url} for site, url in links] or None,
    }
    return {
        "type": "Feature",
        "id": row.id,
        "geometry": point(row.lon, row.lat),
        "properties": {k: v for k, v in properties.items() if v is not None},
    }


@pytest.mark.parametrize("case", CASES, ids=lambda path: path.stem)
def test_shared_case(case: Path):
    data = json.loads(case.read_text(encoding="utf-8"))

    outcome = changes.apply(
        master_rows(data["master"]),
        changes.read_changes(json.dumps(data["changes"])),
        NOW,
        master_reviews(data["master"]),
    )

    assert outcome.refused == []
    assert [as_expected(r, outcome.reviews) for r in outcome.rows if r.active] == data["expected"][
        "features"
    ]


def test_the_shared_cases_are_found():
    assert {path.stem for path in CASES} >= {"add", "delete", "update", "reviews"}


# What only pg apply-changes does.


def test_an_update_raises_the_rev_and_adds_its_fields_to_manual_fields():
    rows = [playground(1, rev=3, manual_fields=["name"])]

    outcome = apply(rows, feature(1, "update", 3, {"geometry": (24.95, 60.18), "supervised": True}))

    [row] = outcome.rows
    assert (row.lon, row.lat, row.supervised) == (24.95, 60.18, True)
    assert row.manual_fields == ["geometry", "name", "supervised"]
    assert (row.rev, row.updated_at, row.status) == (4, NOW, "active")
    assert rows[0].rev == 3, "the input rows are left as they were"


def test_a_delete_leaves_a_tombstone():
    outcome = apply([playground(1, rev=2)], feature(1, "delete", 2))

    [row] = outcome.rows
    assert (row.status, row.rev, row.updated_at, row.manual_fields) == ("deleted", 3, NOW, [])
    assert row.name == "Leikkipuisto 1"


def test_an_add_is_manual_with_every_field_it_sets_in_manual_fields():
    outcome = apply(
        [playground(1)],
        feature(1234567890, "add", 0, {"geometry": (24.95, 60.18), "name": "Uusi"}),
    )

    added = outcome.rows[1]
    assert (added.id, added.source, added.source_ref, added.rev) == (1234567890, "manual", None, 1)
    assert added.manual_fields == ["geometry", "name"]
    assert added.updated_at == NOW


def test_an_add_without_an_id_takes_the_next_one_below_the_browser_ids():
    rows = [playground(1), playground(5, lat=60.18), playground(1234567890, lat=60.19)]

    outcome = apply(
        rows,
        feature(None, "add", 0, {"geometry": (24.95, 60.20)}),
        feature(None, "add", 0, {"geometry": (24.96, 60.20)}),
    )

    assert [r.id for r in outcome.rows] == [1, 5, 6, 7, 1234567890]


def test_conflicts_are_listed_and_the_other_changes_apply():
    rows = [
        playground(1, rev=2),
        playground(2, lat=60.18, status="deleted", rev=2),
        playground(1234567890, lat=60.19),
        playground(4, lat=60.20, rev=1),
        playground(5, lat=60.22, status="excluded"),
    ]

    outcome = apply(
        rows,
        feature(1, "update", 1, {"name": "Myöhässä"}),
        feature(2, "update", 2, {"name": "Poistettu"}),
        feature(3, "delete", 1),
        feature(1234567890, "add", 0, {"geometry": (24.97, 60.21)}),
        feature(4, "update", 1, {"name": "Uusi nimi"}),
        feature(5, "delete", 1),
    )

    assert outcome.refused == [
        "update 1: the edit started from rev 1, but the playground is at rev 2",
        "update 2: the playground has been deleted",
        "delete 3: there is no playground with this id",
        "add 1234567890: the id is already in the data. Was the file applied before?",
        "delete 5: the playground is excluded: private, for customers, indoors or with a fee",
    ]
    assert outcome.counts == {"update": 1}
    assert [r.name for r in outcome.rows] == [
        "Leikkipuisto 1",
        "Leikkipuisto 2",
        "Uusi nimi",
        "Leikkipuisto 5",
        "Leikkipuisto 1234567890",
    ]


def test_the_changes_are_described_field_by_field():
    outcome = apply(
        [playground(1, rev=3)],
        feature(1, "update", 3, {"name": None, "supervised": False}),
        feature(1234567890, "add", 0, {"geometry": (24.95, 60.18), "supervised": True}),
    )

    assert outcome.applied == [
        "update 1: rev 3 -> 4\n"
        + '    name: "Leikkipuisto 1" -> none\n'
        + "    supervised: unknown -> no",
        "add 1234567890\n    geometry: 24.95, 60.18\n    supervised: yes",
    ]


def test_names_are_tidied_as_every_stored_name():
    read = changes.read_changes(
        changes_file(
            # An escape code and a text direction mark, which don't show.
            feature(1, "update", 1, {"name": " Puisto\x1b[2K‮  A\n"}),
            feature(2, "update", 1, {"name": "​ "}),
            feature(3, "update", 1, {"name": "x" * 200}),
        )
    )

    assert [c.patch["name"] for c in read] == ["Puisto[2K A", None, "x" * 120]


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("[]", "not a Leikkipuistokartta changes file"),
        ("{", "not JSON"),
        (changes_file().replace('"version": 2', '"version": 3'), "update pg"),
        (changes_file(feature(1, "move", 1)), "unknown op 'move'"),
        (changes_file(feature(1, "update", -1, {"name": "A"})), "baseRev must be"),
        (changes_file(feature(1, "update", 1)), "the update changes nothing"),
        (changes_file(feature(1, "delete", 1, {"name": "A"})), "a delete sets no fields"),
        (changes_file(feature(None, "update", 1, {"name": "A"})), "needs the playground's id"),
        (changes_file(feature(5, "add", 0, {"geometry": (24.9, 60.1)})), "1,000,000,000 or more"),
        (changes_file(feature(None, "add", 0, {"name": "A"})), "an add sets the geometry"),
        (changes_file(feature(1, "update", 1, {"rev": 9})), "unknown field 'rev'"),
        (changes_file(feature(1, "update", 1, {"name": 7})), "name can't be 7"),
        (changes_file(feature(1, "update", 1, {"features": []})), "unknown field 'features'"),
        (
            changes_file(
                {**feature(1, "update", 1, {"geometry": (24.9, 60.1)}), "geometry": point(25, 61)}
            ),
            "the patch's geometry is not the feature's",
        ),
        (
            changes_file(feature(1, "update", 1, {"name": "A"}), feature(1, "delete", 1)),
            "playground 1 has 2 changes",
        ),
    ],
)
def test_a_file_that_cant_be_applied_is_refused(text, message):
    with pytest.raises(changes.ChangesError, match=message):
        changes.read_changes(text)


# The command.


@pytest.fixture
def data(tmp_path, municipalities):
    schema.write_municipalities(municipalities, 2026, "test", tmp_path / schema.MUNICIPALITIES)
    schema.write_playgrounds(
        [playground(1, rev=2), playground(2, lat=60.18, rev=1)], tmp_path / schema.PLAYGROUNDS
    )
    schema.write_reviews([SEPPA], tmp_path / schema.REVIEWS)
    return tmp_path


SEPPA = Review("https://www.pientenhelsinki.fi/leikkipuisto-seppa/", "pientenhelsinki", 1, "Seppä")


def run(data: Path, *features: dict, dry_run: bool = False) -> int:
    path = data / "leikkipuistokartta-changes-2026-12-10.json"
    path.write_text(changes_file(*features), encoding="utf-8")
    args = type("Args", (), {"file": path, "data": data, "dry_run": dry_run})
    return changes.run(args)


def test_run_writes_the_changes(data, capsys):
    status = run(data, feature(2, "update", 1, {"name": "Uusi nimi"}))

    assert status == 0
    assert "1 of 1 changes apply: 0 added, 1 updated, 0 deleted." in capsys.readouterr().out
    rows = schema.read_playgrounds(data / schema.PLAYGROUNDS)
    assert [(r.name, r.rev) for r in rows] == [("Leikkipuisto 1", 2), ("Uusi nimi", 2)]


def test_a_dry_run_writes_nothing(data, capsys):
    before = (data / schema.PLAYGROUNDS).read_bytes()

    status = run(data, feature(2, "update", 1, {"name": "Uusi nimi"}), dry_run=True)

    out = capsys.readouterr().out
    assert status == 0
    assert 'name: "Leikkipuisto 2" -> "Uusi nimi"' in out
    assert "Dry run: nothing was written." in out
    assert (data / schema.PLAYGROUNDS).read_bytes() == before


def test_a_name_cant_change_the_lines_the_dry_run_prints(data, capsys):
    # Escape codes that move up a line and erase it, then a line break and a made-up change.
    name = 'Puisto\x1b[1A\x1b[2K\nupdate 5 "Fake": rev 1 -> 2'

    run(data, feature(2, "update", 1, {"name": name}), dry_run=True)

    out = capsys.readouterr().out
    assert "\x1b" not in out
    assert out.splitlines()[0] == (
        'update 2 "Puisto[1A[2K update 5 \\"Fake\\": rev 1 -> 2": rev 1 -> 2'
    )


def test_run_applies_the_rest_and_fails_when_a_change_conflicts(data, capsys):
    status = run(
        data,
        feature(1, "update", 1, {"name": "Myöhässä"}),
        feature(2, "delete", 1),
    )

    assert status == 1
    assert "Not applied (1):\n  update 1: the edit started from rev 1" in capsys.readouterr().out
    rows = schema.read_playgrounds(data / schema.PLAYGROUNDS)
    assert [r.status for r in rows] == ["active", "deleted"]


def test_run_writes_nothing_when_the_result_is_invalid(data, capsys):
    before = (data / schema.PLAYGROUNDS).read_bytes()

    # Moved into Sweden.
    status = run(data, feature(1, "update", 2, {"geometry": (18.07, 59.33)}))

    out = capsys.readouterr().out
    assert status == 1
    assert "would not pass pg validate, so nothing was written" in out
    assert "outside Finland's bounding box" in out
    assert (data / schema.PLAYGROUNDS).read_bytes() == before


def test_run_refuses_a_file_it_cant_read(data, capsys):
    path = data / "changes.json"
    path.write_text("not json", encoding="utf-8")

    status = changes.run(type("Args", (), {"file": path, "data": data, "dry_run": False}))

    assert status == 1
    assert capsys.readouterr().out.startswith("pg apply-changes: the file is not JSON")


# Review links


def test_a_version_1_file_still_applies():
    text = changes_file(feature(2, "update", 1, {"name": "A"})).replace(
        '"version": 2', '"version": 1'
    )

    assert changes.read_changes(text)[0].patch == {"name": "A"}


def test_reviews_are_stored_as_the_sites_addresses_once_each():
    [change] = changes.read_changes(
        changes_file(
            feature(
                1,
                "update",
                1,
                {
                    "reviews": {
                        "add": [
                            "https://sandis.co/location/1/a#top",
                            "https://www.sandis.co/location/1/a?fbclid=x",
                        ],
                        "remove": ["https://pientenhelsinki.fi/leikkipuisto-seppa"],
                    }
                },
            )
        )
    )

    assert change.patch["reviews"] == (
        {"https://www.sandis.co/location/1/a": "sandis"},
        {"https://www.pientenhelsinki.fi/leikkipuisto-seppa/": "pientenhelsinki"},
    )


@pytest.mark.parametrize(
    "value",
    [
        {"add": ["https://example.com/a/"]},
        {"remove": ["javascript:x"]},
        {"add": "https://www.sandis.co/a"},
        {"add": [3]},
        {"add": [], "remove": []},
        {"add": ["https://www.sandis.co/a"], "remove": ["https://sandis.co/a"]},
        {"add": [], "keep": []},
        ["https://www.sandis.co/a"],
    ],
)
def test_a_bad_review_change_is_refused(value):
    with pytest.raises(changes.ChangesError):
        changes.read_changes(changes_file(feature(1, "update", 1, {"reviews": value})))


def test_review_changes_are_made_by_hand_and_described():
    rows = [playground(1, rev=2), playground(2, lat=60.18, rev=1)]
    sandis = "https://www.sandis.co/location/5/a"
    links = [SEPPA, Review(sandis, "sandis", 2, "A")]

    outcome = changes.apply(
        rows,
        changes.read_changes(
            changes_file(
                feature(1, "update", 2, {"reviews": {"add": [sandis], "remove": [SEPPA.url]}}),
            )
        ),
        NOW,
        links,
    )

    assert outcome.reviews == [
        Review(SEPPA.url, "pientenhelsinki", None, "Seppä", manual=True),
        Review(sandis, "sandis", 1, "A", manual=True),
    ]
    assert outcome.applied == [
        'update 1 "Leikkipuisto 1": rev 2 -> 3\n'
        f"    reviews: + {sandis} (from playground 2)\n"
        f"    reviews: - {SEPPA.url}"
    ]
    assert outcome.rows[0].manual_fields == []


def test_links_the_edit_does_not_name_stay():
    """A review the sync linked after the user saw the playground stays, and one the edit
    removes that is on another playground by now stays there."""
    rows = [playground(1, rev=2), playground(2, lat=60.18, rev=1)]
    synced = Review("https://www.sandis.co/location/5/a", "sandis", 1, "A")
    moved = Review(
        "https://tampereenleikkipaikat.fi/leikkipaikat/b/", "tampereenleikkipaikat", 2, "B"
    )
    remove = [SEPPA.url, moved.url]

    outcome = changes.apply(
        rows,
        changes.read_changes(
            changes_file(feature(1, "update", 2, {"reviews": {"add": [], "remove": remove}}))
        ),
        NOW,
        [SEPPA, synced, moved],
    )

    assert outcome.reviews == [
        moved,
        Review(SEPPA.url, "pientenhelsinki", None, "Seppä", manual=True),
        synced,
    ]
    assert outcome.applied == [f'update 1 "Leikkipuisto 1": rev 2 -> 3\n    reviews: - {SEPPA.url}']


def test_run_writes_the_review_links(data, capsys):
    sandis = "https://www.sandis.co/location/5/a"

    status = run(data, feature(2, "update", 1, {"reviews": {"add": [sandis], "remove": []}}))

    assert status == 0
    assert "Wrote" in capsys.readouterr().out
    assert schema.read_reviews(data / schema.REVIEWS) == [
        SEPPA,
        Review(sandis, "sandis", 2, None, manual=True),
    ]
