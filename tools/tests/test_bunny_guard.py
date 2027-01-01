import http.client
import importlib.util
from pathlib import Path

import pytest

from pgtools import bunny, cdn

SCRIPT = Path(__file__).parents[1] / "bunny-guard" / "bunny-guard.py"
spec = importlib.util.spec_from_file_location("bunny_guard", SCRIPT)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

SITE, SYNC = 1, 2


class FakeBunny:
    def __init__(self):
        self.billing = {"MonthlyChargesScripting": 0.22, "ThisMonthCharges": 1.0}
        self.zones = [
            {"Id": SITE, "Name": "site", "EdgeScriptId": -1, "MiddlewareScriptId": None},
            {"Id": SYNC, "Name": "sync", "EdgeScriptId": 77, "MiddlewareScriptId": None},
        ]
        for zone in self.zones:
            zone["EdgeRules"] = [{"Guid": "own", "Description": "pg: own rule", "Enabled": True}]
        self.failing = set()
        self.writes = 0

    def api(self, method, path, body=None):
        if path == "/billing":
            return self.billing
        if path.startswith("/pullzone?"):
            return {"Items": self.zones, "HasMoreItems": False}
        self.writes += 1
        _, _, zone_id, _, last = path.split("/")
        zone = next(z for z in self.zones if z["Id"] == int(zone_id))
        if zone["Id"] in self.failing:
            raise guard.GuardError("HTTP 500")
        if method == "DELETE":
            zone["EdgeRules"] = [r for r in zone["EdgeRules"] if r["Guid"] != last]
        else:
            rule = {"Guid": "guard", **body}
            zone["EdgeRules"] = [r for r in zone["EdgeRules"] if r["Guid"] != rule["Guid"]]
            zone["EdgeRules"].append(rule)

    def closed(self):
        return {zone["Id"] for zone in self.zones if guard.is_closed(zone)}


@pytest.fixture
def fake(monkeypatch):
    fake = FakeBunny()
    monkeypatch.setattr(guard, "api", fake.api)
    monkeypatch.delenv("SCRIPT_LIMIT_USD", raising=False)
    monkeypatch.delenv("TOTAL_LIMIT_USD", raising=False)
    return fake


def test_within_the_limits_nothing_changes(fake):
    fake.billing = {"MonthlyChargesScripting": 0.5, "ThisMonthCharges": 1.5}

    assert guard.run("check") == 0
    assert fake.writes == 0


def test_script_costs_close_only_the_zones_that_run_a_script(fake):
    fake.billing["MonthlyChargesScripting"] = 0.51

    assert guard.run("check") == 1
    assert fake.closed() == {SYNC}


def test_the_whole_bill_closes_every_zone(fake):
    fake.billing["ThisMonthCharges"] = 1.51

    assert guard.run("check") == 1
    assert fake.closed() == {SITE, SYNC}


def test_a_closed_zone_is_not_closed_again(fake):
    fake.billing["ThisMonthCharges"] = 1.51
    guard.run("check")
    writes = fake.writes

    assert guard.run("check") == 1
    assert fake.writes == writes


def test_a_disabled_guard_rule_is_enabled_in_place(fake):
    fake.billing["MonthlyChargesScripting"] = 3
    guard.run("check")
    guard.guard_rule(fake.zones[1])["Enabled"] = False

    guard.run("check")

    assert fake.closed() == {SYNC}
    assert len(fake.zones[1]["EdgeRules"]) == 2


def test_one_zone_failing_does_not_leave_the_others_open(fake):
    fake.billing["ThisMonthCharges"] = 6
    fake.failing = {SITE}

    assert guard.run("check") == 1
    assert fake.closed() == {SYNC}


def test_a_malformed_zone_does_not_leave_the_others_open(fake):
    fake.billing["ThisMonthCharges"] = 6
    del fake.zones[0]["Name"]
    fake.zones[0]["EdgeRules"].append({"Description": guard.RULE, "Enabled": False})

    assert guard.run("check") == 1
    assert fake.closed() == {SYNC}


@pytest.mark.parametrize("answer", [None, [], {}, {"Items": None}, {"Items": [{"Id": SITE}]}])
def test_an_unclear_list_of_zones_is_an_error(fake, monkeypatch, answer):
    monkeypatch.setattr(
        guard, "api", lambda method, path, body=None: answer if "?" in path else fake.billing
    )

    with pytest.raises(guard.GuardError):
        guard.run("check")


def test_a_response_cut_short_is_a_guard_error(monkeypatch):
    def cut_short(*args, **kwargs):
        raise http.client.IncompleteRead(b"{")

    monkeypatch.setenv("BUNNY_API_KEY", "key")
    monkeypatch.setattr(guard.urllib.request, "urlopen", cut_short)

    with pytest.raises(guard.GuardError, match="GET /billing"):
        guard.api("GET", "/billing")


def test_script_costs_without_a_script_zone_fail(fake):
    fake.billing["MonthlyChargesScripting"] = 3
    fake.zones.pop()

    assert guard.run("check") == 1
    assert fake.writes == 0


def test_status_changes_nothing(fake):
    fake.billing["ThisMonthCharges"] = 6

    assert guard.run("status") == 1
    assert fake.writes == 0


def test_a_new_month_does_not_open_a_zone_but_resume_does(fake):
    fake.billing["ThisMonthCharges"] = 6
    guard.run("check")
    fake.billing = {"MonthlyChargesScripting": 0, "ThisMonthCharges": 0}

    assert guard.run("check") == 1
    assert fake.closed() == {SITE, SYNC}
    assert guard.run("resume") == 0
    assert fake.closed() == set()
    assert [rule["Guid"] for rule in fake.zones[0]["EdgeRules"]] == ["own"]


def test_resume_keeps_a_zone_closed_until_its_limit_is_raised(fake, monkeypatch):
    fake.billing = {"MonthlyChargesScripting": 3, "ThisMonthCharges": 6}
    guard.run("check")

    monkeypatch.setenv("TOTAL_LIMIT_USD", "10")
    assert guard.run("resume") == 1
    assert fake.closed() == {SYNC}

    monkeypatch.setenv("SCRIPT_LIMIT_USD", "4")
    assert guard.run("resume") == 0
    assert fake.closed() == set()


def test_an_unclear_bill_is_an_error(fake):
    fake.billing = None

    with pytest.raises(guard.GuardError):
        guard.run("check")


@pytest.mark.parametrize("value", [None, "", "nan", -1])
def test_an_unclear_cost_is_an_error(fake, value):
    fake.billing["ThisMonthCharges"] = value

    with pytest.raises(guard.GuardError):
        guard.run("check")


@pytest.mark.parametrize("value", ["", "five", "nan", "inf", "-1"])
def test_an_unclear_limit_is_an_error(fake, monkeypatch, value):
    monkeypatch.setenv("TOTAL_LIMIT_USD", value)

    with pytest.raises(guard.GuardError):
        guard.run("check")


def test_cdn_config_leaves_the_guard_rule_alone():
    zone = {"EdgeRules": [{"Guid": "guard", "Description": guard.RULE, "Enabled": True}]}

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert plan.unmanaged == zone["EdgeRules"]
    assert not plan.delete
