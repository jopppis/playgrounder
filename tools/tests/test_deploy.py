import argparse

import pytest

from pgtools import bunny, deploy


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    for name, body in {
        "index.html": "<script src=/assets/index-a1.js>",
        "assets/index-a1.js": "app",
        "assets/maplibre-b2.js": "map",
        "favicon.svg": "<svg/>",
    }.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(body)
    return folder


def run(folder, dry_run=False):
    return deploy.run(argparse.Namespace(dist=folder, dry_run=dry_run))


def test_deploy_uploads_assets_first_and_index_html_last(dist, storage, monkeypatch):
    pruned = []
    monkeypatch.setattr(bunny, "prune", lambda folder, **kw: pruned.append((folder, kw["keep"])))

    assert run(dist, dry_run=True) == 0
    assert storage == {}

    assert run(dist) == 0
    assert list(storage)[-2:] == ["favicon.svg", "index.html"]
    assert sorted(storage) == [
        "assets/index-a1.js",
        "assets/maplibre-b2.js",
        "favicon.svg",
        "index.html",
    ]
    assert pruned[-1] == ("assets", {"index-a1.js", "maplibre-b2.js"})


def test_deploy_skips_stored_assets(dist, storage, monkeypatch):
    assert run(dist) == 0
    uploaded = []
    monkeypatch.setattr(bunny, "upload", lambda local, path: uploaded.append(path))

    assert run(dist) == 0

    assert uploaded == ["favicon.svg", "index.html"]


def test_deploy_without_a_build(tmp_path, storage, capsys):
    assert run(tmp_path / "dist") == 1
    assert "npm run build" in capsys.readouterr().out


def test_deploy_refuses_to_overwrite_what_pg_publishes(dist, storage, capsys):
    (dist / "data").mkdir()
    (dist / "data" / "manifest.json").write_text("{}")

    assert run(dist) == 1

    assert "data/" in capsys.readouterr().out
    assert storage == {}
