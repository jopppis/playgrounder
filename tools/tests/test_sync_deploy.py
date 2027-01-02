import argparse
import dataclasses

import pytest

from pgtools import bunny, sync_deploy

PASSWORD = "the-storage-password"


class FakeScript:
    """The part of the Edge Scripting API that the command uses."""

    def __init__(self):
        self.script = {"Name": "playgrounder-sync", "ScriptType": 1, "LinkedPullZones": [{"Id": 7}]}
        self.code = self.live = "// the default script"
        self.publishes = True
        self.writes = []

    def api(self, method, path, body=None):
        what = path.removeprefix("/compute/script/42").strip("/")
        if method == "GET":
            return {
                "": self.script,
                "code": {"Code": self.code},
                "releases/active": {"Id": 3, "Code": self.live},
            }[what]
        self.writes.append((method, what, body))
        if what == "code":
            self.code = body["Code"]
        if what == "publish" and self.publishes:
            self.live = self.code
        return None


@pytest.fixture
def fake(monkeypatch) -> FakeScript:
    fake = FakeScript()
    monkeypatch.setattr(bunny, "api", fake.api)
    monkeypatch.setattr(
        bunny, "SYNC", dataclasses.replace(bunny.SYNC, pull_zone_id=7, script_id=42)
    )
    monkeypatch.setenv("BUNNY_SYNC_STORAGE_PASSWORD", PASSWORD)
    return fake


def run(dry_run=False):
    return sync_deploy.run(argparse.Namespace(script=sync_deploy.SCRIPT, dry_run=dry_run))


def test_deploy_sets_the_storage_zone_then_publishes_the_file(fake, capsys):
    assert run() == 0

    assert fake.writes == [
        (
            "PUT",
            "variables",
            {
                "Name": "STORAGE_URL",
                "DefaultValue": "https://se.storage.bunnycdn.com/playgrounder-sync",
                "Required": True,
            },
        ),
        ("PUT", "secrets", {"Name": "STORAGE_PASSWORD", "Secret": PASSWORD}),
        ("POST", "code", {"Code": sync_deploy.SCRIPT.read_text()}),
        ("POST", "publish", {"Note": "pg sync-deploy"}),
    ]
    assert PASSWORD not in capsys.readouterr().out


def test_script_reads_the_names_that_the_deploy_sets():
    code = sync_deploy.SCRIPT.read_text()

    assert "setting('STORAGE_URL')" in code
    assert "setting('STORAGE_PASSWORD')" in code


def test_dry_run_changes_nothing(fake):
    assert run(dry_run=True) == 0
    assert fake.writes == []


@pytest.mark.parametrize("wrong", [{"ScriptType": 2}, {"LinkedPullZones": [{"Id": 8}]}])
def test_another_script_is_not_overwritten(fake, wrong):
    fake.script |= wrong

    with pytest.raises(bunny.BunnyError, match="script 42"):
        run()
    assert fake.writes == []


def test_deploy_fails_when_the_live_code_is_not_the_files(fake):
    fake.publishes = False

    assert run() == 1


def test_deploy_stops_before_the_setup(monkeypatch):
    monkeypatch.setattr(
        bunny, "SYNC", dataclasses.replace(bunny.SYNC, pull_zone_id=None, script_id=None)
    )

    with pytest.raises(bunny.BunnyError, match="not set up yet"):
        run()
