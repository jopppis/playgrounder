import os
import urllib.parse
from datetime import UTC, datetime, timedelta

import pytest

from pgtools import bunny

NOW = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)


def stored(name: str, days_old: int) -> bunny.StoredFile:
    return bunny.StoredFile(name, 1, NOW - timedelta(days=days_old))


def test_load_dotenv_reads_nearest_file_without_overriding(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text(
        "# comment\n"
        "PG_TEST_PLAIN=abc-123   # trailing comment\n"
        "PG_TEST_QUOTED='has # hash'\n"
        "PG_TEST_SET=from-file\n"
    )
    nested = tmp_path / "tools"
    nested.mkdir()
    monkeypatch.setenv("PG_TEST_SET", "from-env")
    for name in ("PG_TEST_PLAIN", "PG_TEST_QUOTED"):
        monkeypatch.delenv(name, raising=False)

    bunny.load_dotenv(nested)

    assert os.environ["PG_TEST_PLAIN"] == "abc-123"
    assert os.environ["PG_TEST_QUOTED"] == "has # hash"
    assert os.environ["PG_TEST_SET"] == "from-env"
    for name in ("PG_TEST_PLAIN", "PG_TEST_QUOTED"):
        monkeypatch.delenv(name)


def test_prunable_keeps_new_files_and_files_in_use():
    files = [stored("old.pmtiles", 40), stored("current.pmtiles", 90), stored("new.pmtiles", 2)]

    old = bunny.prunable(files, now=NOW, older_than=timedelta(days=30), keep={"current.pmtiles"})

    assert [f.name for f in old] == ["old.pmtiles"]


def test_prune_refuses_to_empty_a_folder(monkeypatch):
    monkeypatch.setattr(bunny, "list_folder", lambda site, folder: [stored("a.pmtiles", 40)])
    monkeypatch.setattr(bunny, "delete", lambda site, path: pytest.fail("must not delete"))

    with pytest.raises(bunny.BunnyError, match="every file"):
        bunny.prune(bunny.PRODUCTION, "tiles", older_than=timedelta(days=30), keep=[])


@pytest.fixture
def storage_calls(monkeypatch):
    calls = []

    def fake_storage(site, method, path, data=None, headers=None):
        calls.append((method, path, data.read() if data else None, headers or {}))
        return b""

    monkeypatch.setattr(bunny, "_storage", fake_storage)
    return calls


def test_small_file_goes_over_http_with_its_checksum(tmp_path, storage_calls, monkeypatch):
    local = tmp_path / "manifest.json"
    local.write_bytes(b"{}")
    monkeypatch.setattr(bunny, "_rclone", lambda *a, **k: pytest.fail("must not use S3"))

    bunny.upload(bunny.PRODUCTION, local, "/data/manifest.json")

    [(method, path, body, headers)] = storage_calls
    assert (method, path, body) == ("PUT", "data/manifest.json", b"{}")
    assert headers["Checksum"] == bunny.digest(local, "sha256").upper()


@pytest.fixture
def big_file(tmp_path, monkeypatch):
    local = tmp_path / "fi.pmtiles"
    local.write_bytes(b"tiles")
    monkeypatch.setattr(bunny, "S3_THRESHOLD", 1)
    return local


def fake_rclone(monkeypatch, md5: str) -> list[tuple]:
    calls = []

    def rclone(site, *args, capture=False):
        calls.append(args)
        return f"{md5}  fi.pmtiles\n" if args[0] == "md5sum" else ""

    monkeypatch.setattr(bunny, "_rclone", rclone)
    return calls


def test_big_file_goes_over_s3_and_is_verified(big_file, storage_calls, monkeypatch):
    calls = fake_rclone(monkeypatch, md5=bunny.digest(big_file, "md5"))

    bunny.upload(bunny.PRODUCTION, big_file, "tiles/fi.pmtiles")

    assert [args[0] for args in calls] == ["copyto", "md5sum"]
    assert calls[0][-1] == ":s3:playgrounder-web/tiles/fi.pmtiles"
    assert storage_calls == []


def test_big_file_falls_back_to_http_when_s3_result_differs(big_file, storage_calls, monkeypatch):
    fake_rclone(monkeypatch, md5="0" * 32)

    bunny.upload(bunny.PRODUCTION, big_file, "tiles/fi.pmtiles")

    assert [(m, p) for m, p, _, _ in storage_calls] == [("PUT", "tiles/fi.pmtiles")]


def test_big_file_goes_over_http_on_a_site_without_s3(big_file, storage_calls, monkeypatch):
    calls = fake_rclone(monkeypatch, md5=bunny.digest(big_file, "md5"))

    bunny.upload(bunny.STAGING, big_file, "tiles/fi.pmtiles")

    assert calls == []
    assert [(m, p) for m, p, _, _ in storage_calls] == [("PUT", "tiles/fi.pmtiles")]


def test_purge_covers_every_hostname_of_the_chosen_site(monkeypatch):
    purged = []

    def api(method, path, body=None):
        purged.append(urllib.parse.parse_qs(path.partition("?")[2])["url"][0])

    monkeypatch.setattr(bunny, "api", api)

    bunny.purge(bunny.STAGING, ["/index.html"])

    hosts = ("playgrounder-staging.b-cdn.net", "next.leikkipuistokartta.fi")
    assert purged == [f"https://{host}/index.html" for host in hosts]


@pytest.fixture
def flaky_storage(monkeypatch):
    """Fails each storage request with the statuses in `failures`, in turn, then succeeds."""
    failures: list[int | None] = []
    bodies: list[bytes] = []

    def request(request, what):
        data = request.data
        bodies.append(data.read() if hasattr(data, "read") else data)
        if failures:
            status = failures.pop(0)
            raise bunny.BunnyError(f"{what}: {status}", status)
        return b"[]"

    monkeypatch.setattr(bunny, "_request", request)
    monkeypatch.setattr(bunny, "secret", lambda name: "key")
    monkeypatch.setattr(bunny.time, "sleep", lambda seconds: None)
    return failures, bodies


def test_storage_retries_spurious_refusals_and_network_errors(tmp_path, flaky_storage):
    failures, bodies = flaky_storage
    failures += [401, None, 503]
    local = tmp_path / "manifest.json"
    local.write_bytes(b"{}")

    bunny.upload(bunny.PRODUCTION, local, "data/manifest.json")

    assert bodies == [b"{}"] * 4  # the file is sent whole each time


def test_storage_gives_up(flaky_storage):
    failures, bodies = flaky_storage
    failures += [401] * bunny.STORAGE_TRIES

    with pytest.raises(bunny.BunnyError, match="401"):
        bunny.list_folder(bunny.PRODUCTION, "tiles")

    assert len(bodies) == bunny.STORAGE_TRIES


def test_storage_does_not_retry_a_missing_file(flaky_storage):
    failures, bodies = flaky_storage
    failures.append(404)

    assert bunny.download(bunny.PRODUCTION, "data/manifest.json") is None
    assert len(bodies) == 1
