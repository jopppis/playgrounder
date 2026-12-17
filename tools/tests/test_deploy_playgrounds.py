import argparse
import json

import pytest
from conftest import ESPOO, HELSINKI, playground

from pgtools import build, bunny, deploy_playgrounds, schema


@pytest.fixture
def data(tmp_path):
    folder = tmp_path / "data"
    schema.write_municipalities([HELSINKI, ESPOO], 2026, "test", folder / schema.MUNICIPALITIES)

    def write(rows, reviews=()):
        schema.write_playgrounds(rows, folder / schema.PLAYGROUNDS)
        schema.write_reviews(list(reviews), folder / schema.REVIEWS)
        return folder

    return write


def test_deploy_playgrounds_keeps_other_manifest_entries():
    live = json.dumps({"format": 1, "playgrounds": {"url": "old"}, "basemap": {"world": "w"}})

    merged = deploy_playgrounds.merged_manifest(
        live.encode(), {"format": 1, "playgrounds": {"url": "new"}}
    )

    assert merged == {"format": 1, "playgrounds": {"url": "new"}, "basemap": {"world": "w"}}


def test_deploy_playgrounds_refuses_a_newer_manifest_format():
    with pytest.raises(bunny.BunnyError, match="format 2"):
        deploy_playgrounds.merged_manifest(b'{"format": 2}', {"format": 1})


def args(out, dry_run=False, staging=False, build=False, data=None):
    return argparse.Namespace(out=out, dry_run=dry_run, staging=staging, build=build, data=data)


def test_deploy_playgrounds_builds_first(data, tmp_path, storage):
    folder = data([playground(1)])

    assert deploy_playgrounds.run(args(tmp_path / "out", build=True, data=folder)) == 0

    built = sorted(p.name for p in (tmp_path / "out" / "data").iterdir())
    assert sorted(storage) == [f"data/{name}" for name in built]


def test_deploy_playgrounds_uploads_nothing_if_the_build_fails(data, tmp_path, storage, capsys):
    folder = data([playground(1), playground(2)])  # both at the same point

    assert deploy_playgrounds.run(args(tmp_path / "out", build=True, data=folder)) == 1

    assert "nothing was uploaded" in capsys.readouterr().out
    assert storage == {}


def test_deploy_playgrounds_uploads_the_file_then_the_manifest(data, tmp_path, storage):
    path, _ = build.build(data([playground(1)]), tmp_path / "out")
    storage["data/manifest.json"] = b'{"format": 1, "basemap": {"world": "w"}}'

    assert deploy_playgrounds.run(args(tmp_path / "out", dry_run=True)) == 0
    assert list(storage) == ["data/manifest.json"]

    assert deploy_playgrounds.run(args(tmp_path / "out")) == 0
    assert list(storage) == ["data/manifest.json", f"data/{path.name}"]
    manifest = json.loads(storage["data/manifest.json"])
    assert manifest["basemap"] == {"world": "w"}
    assert manifest["playgrounds"]["url"] == f"/data/{path.name}"


def test_deploy_playgrounds_goes_to_production_unless_told_staging(data, tmp_path, storage):
    build.build(data([playground(1)]), tmp_path / "out")

    assert deploy_playgrounds.run(args(tmp_path / "out")) == 0
    assert storage.sites == {"production"}
    assert storage.staging == {}

    storage.sites.clear()
    assert deploy_playgrounds.run(args(tmp_path / "out", staging=True)) == 0
    assert storage.sites == {"staging"}
    assert storage.staging == storage


def test_deploy_playgrounds_without_a_build(tmp_path, storage, capsys):
    assert deploy_playgrounds.run(args(tmp_path / "nothing")) == 1
    assert "run pg build first" in capsys.readouterr().out


def test_deploy_playgrounds_without_the_built_file(data, tmp_path, storage, capsys):
    path, _ = build.build(data([playground(1)]), tmp_path / "out")
    path.unlink()

    assert deploy_playgrounds.run(args(tmp_path / "out")) == 1
    assert "run pg build first" in capsys.readouterr().out
    assert storage == {}
