import json

import pytest
from conftest import ESPOO, HELSINKI, playground

from pgtools import build, schema
from pgtools.schema import Review


@pytest.fixture
def data(tmp_path):
    folder = tmp_path / "data"
    schema.write_municipalities([HELSINKI, ESPOO], 2026, "test", folder / schema.MUNICIPALITIES)

    def write(rows, reviews=()):
        schema.write_playgrounds(rows, folder / schema.PLAYGROUNDS)
        schema.write_reviews(list(reviews), folder / schema.REVIEWS)
        return folder

    return write


def test_build_writes_active_playgrounds_with_their_municipality(data, tmp_path):
    folder = data(
        [
            playground(1, lon=24.9412345678, supervised=True),
            playground(2, lon=24.7, name=None),
            # Just south of the Helsinki box, as if on a pier.
            playground(3, lon=25.0, lat=60.0995, source="manual", source_ref=None),
            playground(4, lon=24.8, status="deleted"),
            playground(5, lon=24.9, status="excluded"),
        ]
    )

    path, manifest = build.build(folder, tmp_path / "out")

    collection = json.loads(path.read_bytes())
    assert collection["municipalities"]["091"] == {
        "fi": "Helsinki",
        "sv": "Helsingfors",
        "bbox": [24.83, 60.1, 25.25, 60.3],
    }
    assert collection["features"] == [
        {
            "type": "Feature",
            "id": 1,
            "geometry": {"type": "Point", "coordinates": [24.941235, 60.17]},
            "properties": {
                "name": "Leikkipuisto 1",
                "municipality": "091",
                "source": "osm",
                "supervised": True,
                "rev": 1,
            },
        },
        {
            "type": "Feature",
            "id": 2,
            "geometry": {"type": "Point", "coordinates": [24.7, 60.17]},
            "properties": {"municipality": "049", "source": "osm", "rev": 1},
        },
        {
            "type": "Feature",
            "id": 3,
            "geometry": {"type": "Point", "coordinates": [25.0, 60.0995]},
            "properties": {
                "name": "Leikkipuisto 3",
                "municipality": "091",
                "source": "manual",
                "rev": 1,
            },
        },
    ]
    assert manifest == {
        "format": 1,
        "playgrounds": {
            "url": f"/data/{path.name}",
            "count": 3,
            "updatedAt": "2026-12-08T10:30:15Z",
        },
    }
    assert json.loads((path.parent / "manifest.json").read_text()) == manifest


def test_build_names_the_file_by_its_content(data, tmp_path):
    folder = data([playground(1)])
    first, _ = build.build(folder, tmp_path / "out")
    again, _ = build.build(folder, tmp_path / "out")
    data([playground(1, name="Uusi nimi")])

    changed, _ = build.build(folder, tmp_path / "out")

    assert first.name == again.name != changed.name
    assert [p.name for p in changed.parent.glob("playgrounds.*.json")] == [changed.name]


def test_build_refuses_invalid_data(data, tmp_path):
    folder = data([playground(1), playground(2)])  # both at the same point

    with pytest.raises(build.BuildError, match="1 problems"):
        build.build(folder, tmp_path / "out")


def test_build_adds_review_links_to_active_playgrounds(data, tmp_path):
    tre, phel = "https://tampereenleikkipaikat.fi/", "https://www.pientenhelsinki.fi/"
    folder = data(
        [playground(1), playground(2, lon=24.95), playground(3, lon=24.96, status="excluded")],
        [
            Review(f"{tre}b/", "tampereenleikkipaikat", 1, "B"),
            Review(f"{phel}a/", "pientenhelsinki", 1, "A", manual=True),
            Review(f"{tre}c/", "tampereenleikkipaikat", 3, "C"),
        ],
    )

    path, _ = build.build(folder, tmp_path / "out")

    features = {f["id"]: f["properties"] for f in json.loads(path.read_bytes())["features"]}
    assert features[1]["reviews"] == [
        {"site": "pientenhelsinki", "url": f"{phel}a/"},
        {"site": "tampereenleikkipaikat", "url": f"{tre}b/"},
    ]
    assert "reviews" not in features[2]
    assert set(features) == {1, 2}


def test_build_refuses_a_review_of_no_playground(data, tmp_path):
    folder = data(
        [playground(1)],
        [Review("https://tampereenleikkipaikat.fi/a/", "tampereenleikkipaikat", 2, "A")],
    )

    with pytest.raises(build.BuildError):
        build.build(folder, tmp_path / "out")
