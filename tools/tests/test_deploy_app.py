import argparse
import subprocess

import pytest

from pgtools import bunny, deploy_app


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


def run(folder, dry_run=False, build=False, staging=False):
    return deploy_app.run(
        argparse.Namespace(dist=folder, dry_run=dry_run, build=build, staging=staging)
    )


def test_deploy_builds_the_app_first(dist, storage, monkeypatch):
    calls = []

    def npm(command, cwd, check):
        calls.append((command, cwd))
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(subprocess, "run", npm)
    assert run(dist, build=True) == 0
    assert calls == [(["npm", "run", "build"], deploy_app.WEB)]
    assert "index.html" in storage


def test_deploy_uploads_nothing_when_the_build_fails(dist, storage, monkeypatch, capsys):
    monkeypatch.setattr(
        subprocess, "run", lambda command, **kw: subprocess.CompletedProcess(command, 1)
    )
    assert run(dist, build=True) == 1
    assert storage == {}
    assert "the build failed" in capsys.readouterr().out


def test_deploy_uploads_assets_first_and_index_html_last(dist, storage, monkeypatch):
    pruned = []
    monkeypatch.setattr(
        bunny, "prune", lambda site, folder, **kw: pruned.append((folder, kw["keep"]))
    )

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
    monkeypatch.setattr(bunny, "upload", lambda site, local, path: uploaded.append(path))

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


def test_deploy_goes_to_production_unless_told_staging(dist, storage):
    assert run(dist) == 0
    assert storage.sites == {"production"}
    assert storage.staging == {}

    storage.sites.clear()
    assert run(dist, staging=True) == 0
    assert storage.sites == {"staging"}
    assert storage.staging == storage


def test_storage_calls_use_the_chosen_sites_zone_and_password(monkeypatch):
    requests = []
    # Not the developer's real .env, which would stay in os.environ for later tests.
    monkeypatch.setattr(bunny, "load_dotenv", lambda *args, **kwargs: None)
    monkeypatch.setenv("BUNNY_STAGING_STORAGE_PASSWORD", "staging-password")
    monkeypatch.setattr(bunny, "_request", lambda request, what: requests.append(request) or b"[]")

    bunny.list_folder(bunny.STAGING, "assets")

    (request,) = requests
    assert request.full_url == f"https://{bunny.STORAGE_HOST}/playgrounder-staging/assets/"
    assert request.get_header("Accesskey") == "staging-password"
