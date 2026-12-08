import json

import pytest
from conftest import ESPOO, HELSINKI, playground

from pgtools import build, bunny, publish, schema


@pytest.fixture
def data(tmp_path):
    folder = tmp_path / "data"
    schema.write_municipalities([HELSINKI, ESPOO], 2026, "test", folder / schema.MUNICIPALITIES)

    def write(rows):
        schema.write_playgrounds(rows, folder / schema.PLAYGROUNDS)
        return folder

    return write


def test_build_writes_active_playgrounds_with_their_municipality(data, tmp_path):
    folder = data(
        [
            playground(1, lon=24.9412345678, supervised=True, features=["slide"]),
            playground(2, lon=24.7, name=None),
            # Just south of the Helsinki box, as if on a pier.
            playground(3, lon=25.0, lat=60.0995, source="manual", source_ref=None),
            playground(4, lon=24.8, status="deleted"),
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
                "features": ["slide"],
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


def test_publish_keeps_other_manifest_entries():
    live = json.dumps({"format": 1, "playgrounds": {"url": "old"}, "basemap": {"world": "w"}})

    merged = publish.merged_manifest(live.encode(), {"format": 1, "playgrounds": {"url": "new"}})

    assert merged == {"format": 1, "playgrounds": {"url": "new"}, "basemap": {"world": "w"}}


def test_publish_refuses_a_newer_manifest_format():
    with pytest.raises(bunny.BunnyError, match="format 2"):
        publish.merged_manifest(b'{"format": 2}', {"format": 1})


@pytest.fixture
def storage(monkeypatch):
    """A fake storage zone: path to bytes."""
    files: dict[str, bytes] = {}
    monkeypatch.setattr(
        bunny,
        "list_folder",
        lambda folder: [
            bunny.StoredFile(p.split("/")[-1], len(b), None)
            for p, b in files.items()
            if p.startswith(folder + "/")
        ],
    )
    monkeypatch.setattr(bunny, "download", lambda path: files.get(path))
    monkeypatch.setattr(
        bunny, "upload", lambda local, path: files.__setitem__(path, local.read_bytes())
    )
    monkeypatch.setattr(bunny, "prune", lambda *a, **k: [])
    return files


def args(out, dry_run=False):
    return type("Args", (), {"out": out, "dry_run": dry_run})


def test_publish_uploads_the_file_then_the_manifest(data, tmp_path, storage):
    path, _ = build.build(data([playground(1)]), tmp_path / "out")
    storage["data/manifest.json"] = b'{"format": 1, "basemap": {"world": "w"}}'

    assert publish.run(args(tmp_path / "out", dry_run=True)) == 0
    assert list(storage) == ["data/manifest.json"]

    assert publish.run(args(tmp_path / "out")) == 0
    assert list(storage) == ["data/manifest.json", f"data/{path.name}"]
    manifest = json.loads(storage["data/manifest.json"])
    assert manifest["basemap"] == {"world": "w"}
    assert manifest["playgrounds"]["url"] == f"/data/{path.name}"


def test_publish_without_a_build(tmp_path, storage, capsys):
    assert publish.run(args(tmp_path / "nothing")) == 1
    assert "run pg build first" in capsys.readouterr().out


def test_publish_without_the_built_file(data, tmp_path, storage, capsys):
    path, _ = build.build(data([playground(1)]), tmp_path / "out")
    path.unlink()

    assert publish.run(args(tmp_path / "out")) == 1
    assert "run pg build first" in capsys.readouterr().out
    assert storage == {}
