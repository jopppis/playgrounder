import argparse
import io
import json
import subprocess
import tarfile
from pathlib import Path

import pytest
import shapely
from conftest import ESPOO, HELSINKI

from pgtools import basemap, geo, schema
from pgtools.schema import Municipality

MARIEHAMN = Municipality(
    "478", "Maarianhamina", "Mariehamn", shapely.box(19.90, 60.08, 19.97, 60.12)
)
ASSETS = f"basemap/{basemap.ASSETS_VERSION}"


def listing(*builds: tuple[str, str]) -> list[dict]:
    return [{"key": f"{date}.pmtiles", "version": version} for date, version in builds]


@pytest.fixture
def unavailable(monkeypatch):
    """Dates of listed builds that can't be downloaded."""
    dates: set[str] = set()
    monkeypatch.setattr(basemap, "downloadable", lambda source: source.date not in dates)
    return dates


def test_choose_build_picks_the_newest_that_can_be_downloaded(unavailable):
    unavailable.add("20261208")
    builds = listing(("20261206", "4.15.2"), ("20261208", "4.15.2"), ("20261207", "4.15.2"))
    builds.append({"key": "planet-test.pmtiles", "version": "4.15.2"})

    assert basemap.choose_build(builds) == basemap.Build("20261207.pmtiles", "4.15.2")


def test_choose_build_by_date(unavailable):
    builds = listing(("20261206", "4.15.1"), ("20261207", "4.15.2"))

    assert basemap.choose_build(builds, "20261206").version == "4.15.1"
    with pytest.raises(basemap.BasemapError, match="no build 20261201"):
        basemap.choose_build(builds, "20261201")
    unavailable.add("20261206")
    with pytest.raises(basemap.BasemapError, match="can be downloaded"):
        basemap.choose_build(builds, "20261206")


def test_choose_build_refuses_another_tile_schema(unavailable):
    with pytest.raises(basemap.BasemapError, match="tile schema 5.0.0"):
        basemap.choose_build(listing(("20261207", "5.0.0")))


def test_parse_size_reads_the_dry_run_log():
    log = (
        "2026/12/08 11:04:59 extract.go:612: Extract transferred 2.2 GB (overfetch 0.05)"
        " for an archive size of 2.1 GB\n"
    )

    assert basemap.parse_size(log) == 2_100_000_000
    assert basemap.parse_size("for an archive size of 566 MB") == 566_000_000
    with pytest.raises(basemap.BasemapError, match="no archive size"):
        basemap.parse_size("fetching 1 dirs")


def test_finland_region_widens_every_municipality():
    municipalities = [HELSINKI, ESPOO, MARIEHAMN]

    [region] = geo.geometries_to_tm35([basemap.finland_region(municipalities)])

    land = shapely.union_all(geo.geometries_to_tm35([m.geometry for m in municipalities]))
    assert region.contains(land.buffer(basemap.REGION_BUFFER_M - 3 * basemap.SIMPLIFY_M))
    assert not region.contains(land.buffer(basemap.REGION_BUFFER_M + 1_000))


def names(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.glob("*.pmtiles*"))


def test_clean_local_reuses_archives_until_the_build_or_region_changes(tmp_path):
    for name in ("world-20260901.pmtiles", "world-20261207.pmtiles", "fi-20261207.pmtiles.part"):
        (tmp_path / name).write_bytes(b"tiles")
    keep = {"world-20261207.pmtiles", "fi-20261207.pmtiles"}

    basemap.clean_local(tmp_path, "region 1", keep)
    assert names(tmp_path) == ["world-20261207.pmtiles"]

    (tmp_path / "fi-20261207.pmtiles").write_bytes(b"tiles")
    basemap.clean_local(tmp_path, "region 1", keep)
    assert names(tmp_path) == ["fi-20261207.pmtiles", "world-20261207.pmtiles"]

    basemap.clean_local(tmp_path, "region 2", keep)
    assert names(tmp_path) == ["world-20261207.pmtiles"]
    assert (tmp_path / basemap.REGION).read_text() == "region 2"


def fake_pmtiles(*, maxzoom: int, version: str = "4.15.2", size: str = "5 MB"):
    def run(*args, capture=False):
        if args[0] == "extract" and "--dry-run" in args:
            return subprocess.CompletedProcess(args, 0, "", f"for an archive size of {size}\n")
        if args[0] == "extract":
            Path(args[2]).write_bytes(b"tiles")
        elif "--header-json" in args:
            return subprocess.CompletedProcess(
                args, 0, json.dumps({"tile_type": "mvt", "maxzoom": maxzoom}), ""
            )
        elif "--metadata" in args:
            return subprocess.CompletedProcess(args, 0, json.dumps({"version": version}), "")
        return subprocess.CompletedProcess(args, 0, "", "")

    return run


SOURCE = basemap.Build("20261207.pmtiles", "4.15.2")
WORLD = basemap.Archive("world-20261207.pmtiles", 8)


def test_extract_checks_the_archive_before_naming_it(tmp_path, monkeypatch):
    monkeypatch.setattr(basemap, "_pmtiles", fake_pmtiles(maxzoom=8))

    basemap.extract(SOURCE, WORLD, tmp_path)

    assert names(tmp_path) == ["world-20261207.pmtiles"]


@pytest.mark.parametrize(
    ("pmtiles", "error"),
    [
        (fake_pmtiles(maxzoom=7), "unexpected header"),
        (fake_pmtiles(maxzoom=8, version="4.14.0"), "tile schema 4.14.0"),
        (fake_pmtiles(maxzoom=8, size="100 PB"), "no archive size"),
        (fake_pmtiles(maxzoom=8, size="100 TB"), "GB free"),
    ],
)
def test_extract_refuses(tmp_path, monkeypatch, pmtiles, error):
    monkeypatch.setattr(basemap, "_pmtiles", pmtiles)

    with pytest.raises(basemap.BasemapError, match=error):
        basemap.extract(SOURCE, WORLD, tmp_path)

    assert "world-20261207.pmtiles" not in names(tmp_path)


def tarball(files: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
        for name, body in files.items():
            info = tarfile.TarInfo(f"basemaps-assets-{basemap.ASSETS_COMMIT}/{name}")
            info.size = len(body)
            tar.addfile(info, io.BytesIO(body))
    return buffer.getvalue()


def test_download_assets_keeps_only_fonts_and_sprites(tmp_path, monkeypatch):
    body = tarball(
        {
            "README.md": b"readme",
            "fonts/OFL.txt": b"licence",
            "fonts/Noto Sans Regular/0-255.pbf": b"glyphs",
            "sprites/v3/light.json": b"{}",
            "sprites/v4/light.json": b"{}",
        }
    )
    monkeypatch.setattr(basemap, "_fetch", lambda url: body)
    folder = tmp_path / "basemap" / basemap.ASSETS_VERSION

    basemap.download_assets(folder)

    files = sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())
    assert files == ["fonts/Noto Sans Regular/0-255.pbf", "fonts/OFL.txt", "sprites/v4/light.json"]
    assert list((tmp_path / "basemap").iterdir()) == [folder]


def test_download_assets_refuses_an_incomplete_download(tmp_path, monkeypatch):
    monkeypatch.setattr(basemap, "_fetch", lambda url: tarball({"fonts/OFL.txt": b"licence"}))

    with pytest.raises(basemap.BasemapError, match="no sprites/v4/"):
        basemap.download_assets(tmp_path / "basemap" / basemap.ASSETS_VERSION)

    assert list((tmp_path / "basemap").iterdir()) == []


@pytest.fixture
def protomaps(monkeypatch):
    """Fakes Protomaps, pmtiles and GitHub. Returns the names of the archives extracted."""
    builds = json.dumps(listing(("20261206", "4.15.2"), ("20261207", "4.15.2"))).encode()
    monkeypatch.setattr(basemap, "_fetch", lambda url, method="GET": builds)
    monkeypatch.setattr(basemap, "downloadable", lambda source: True)
    monkeypatch.setattr(basemap, "dry_run_size", lambda *args: 5_000_000)
    extracted = []

    def extract(source, archive, folder):
        extracted.append(archive.name)
        (folder / archive.name).write_bytes(archive.name.encode())

    def download_assets(folder):
        for name in ("fonts/OFL.txt", "fonts/Noto Sans Regular/0-255.pbf", "sprites/v4/light.json"):
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            (folder / name).write_text(name)

    monkeypatch.setattr(basemap, "extract", extract)
    monkeypatch.setattr(basemap, "download_assets", download_assets)
    return extracted


@pytest.fixture
def run(tmp_path):
    data = tmp_path / "data"
    schema.write_municipalities([HELSINKI, ESPOO], 2026, "test", data / schema.MUNICIPALITIES)

    def run(**flags):
        options = {"build": None, "publish": False, "staging": False, "dry_run": False} | flags
        return basemap.run(argparse.Namespace(data=data, out=tmp_path / "out", **options))

    return run


def test_basemap_extracts_without_uploading(tmp_path, run, protomaps, storage):
    assert run() == 0

    assert protomaps == ["world-20261207.pmtiles", "fi-20261207.pmtiles"]
    region = json.loads((tmp_path / "out" / "tiles" / basemap.REGION).read_text())
    assert region["geometry"]["type"] == "Polygon"
    assert storage == {}


def test_basemap_publish(tmp_path, run, protomaps, storage, monkeypatch):
    storage["data/manifest.json"] = b'{"format": 1, "playgrounds": {"url": "p"}}'
    pruned = []
    monkeypatch.setattr(
        basemap.bunny, "prune", lambda site, folder, **kw: pruned.append(kw["keep"])
    )

    assert run(publish=True, dry_run=True) == 0
    assert protomaps == []
    assert list(storage) == ["data/manifest.json"]

    assert run(publish=True) == 0
    assert sorted(storage) == [
        f"{ASSETS}/fonts/Noto Sans Regular/0-255.pbf",
        f"{ASSETS}/fonts/OFL.txt",
        f"{ASSETS}/sprites/v4/light.json",
        "data/manifest.json",
        "tiles/fi-20261207.pmtiles",
        "tiles/world-20261207.pmtiles",
    ]
    assert json.loads(storage["data/manifest.json"]) == {
        "format": 1,
        "playgrounds": {"url": "p"},
        "basemap": {
            "date": "2026-12-07",
            "version": "4.15.2",
            "world": "/tiles/world-20261207.pmtiles",
            "finland": "/tiles/fi-20261207.pmtiles",
            "glyphs": f"/{ASSETS}/fonts/{{fontstack}}/{{range}}.pbf",
            "sprite": f"/{ASSETS}/sprites/v4",
        },
    }
    assert pruned[-1] == {"world-20261207.pmtiles", "fi-20261207.pmtiles"}

    # A second run extracts and uploads nothing.
    before = dict(storage)
    monkeypatch.setattr(basemap.bunny, "upload", lambda *a: pytest.fail("must not upload"))
    assert run(publish=True) == 0
    assert protomaps == ["world-20261207.pmtiles", "fi-20261207.pmtiles"]
    assert storage == before


def test_basemap_publish_skips_extracting_stored_archives(run, protomaps, storage):
    storage["tiles/world-20261206.pmtiles"] = b"world"
    storage["tiles/fi-20261206.pmtiles"] = b"fi"

    assert run(publish=True, build="20261206") == 0

    assert protomaps == []
    assert json.loads(storage["data/manifest.json"])["basemap"]["date"] == "2026-12-06"


def test_basemap_publishes_to_staging_only_when_told(run, protomaps, storage, capsys):
    assert run(staging=True) == 1
    assert "--staging goes with --publish" in capsys.readouterr().out
    assert protomaps == []

    assert storage.sites == set()

    assert run(publish=True) == 0
    assert storage.sites == {"production"}
    assert storage.staging == {}

    storage.sites.clear()
    assert run(publish=True, staging=True) == 0
    assert storage.sites == {"staging"}
    assert storage.staging == storage


def test_basemap_never_replaces_a_stored_archive(tmp_path, run, protomaps, storage, capsys):
    assert run() == 0
    storage["tiles/world-20261207.pmtiles"] = b"another version"

    assert run(publish=True) == 1

    assert "never replaced" in capsys.readouterr().out
    assert list(storage) == ["tiles/world-20261207.pmtiles"]
