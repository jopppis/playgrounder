import os

from pgtools import bunny, cdn


def matching_zone() -> dict:
    rules = [rule.body(guid=f"guid-{i}") for i, rule in enumerate(cdn.RULES)]
    return {**cdn.SETTINGS, "EdgeRules": rules}


def test_matching_zone_needs_no_changes():
    assert cdn.make_plan(matching_zone()).empty()


def test_changed_setting_is_planned():
    zone = {**matching_zone(), "BlockNoneReferrer": True}

    plan = cdn.make_plan(zone)

    assert plan.settings == {"BlockNoneReferrer": (True, False)}


def test_missing_rule_is_added_and_changed_rule_is_updated_in_place():
    zone = matching_zone()
    zone["EdgeRules"].pop(0)
    zone["EdgeRules"][0]["ActionParameter1"] = "60"

    plan = cdn.make_plan(zone)

    assert [(rule, guid) for rule, guid in plan.write] == [
        (cdn.RULES[0], None),
        (cdn.RULES[1], "guid-1"),
    ]
    assert not plan.delete


def test_stale_and_duplicate_managed_rules_are_deleted_and_others_left_alone():
    zone = matching_zone()
    stale = {**zone["EdgeRules"][0], "Guid": "old", "Description": "pg: no longer wanted"}
    duplicate = {**zone["EdgeRules"][0], "Guid": "dup"}
    manual = {**zone["EdgeRules"][0], "Guid": "manual", "Description": "made in the dashboard"}
    zone["EdgeRules"] += [stale, duplicate, manual]

    plan = cdn.make_plan(zone)

    assert {rule["Guid"] for rule in plan.delete} == {"old", "dup"}
    assert plan.unmanaged == [manual]
    assert not plan.write


def test_null_referrer_list_counts_as_empty():
    zone = {**matching_zone(), "AllowedReferrers": None}

    assert cdn.make_plan(zone).empty()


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
