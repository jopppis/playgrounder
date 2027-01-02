import dataclasses

import pytest

from pgtools import bunny, cdn

IPS = "192.0.2.1, 2001:db8::1"


@pytest.fixture(autouse=True)
def allowed_ips(monkeypatch):
    monkeypatch.setenv("STAGING_ALLOWED_IPS", IPS)


def hostname(value: str, **fields) -> dict:
    return {
        "Value": value,
        "IsSystemHostname": False,
        "HasCertificate": True,
        "ForceSSL": True,
    } | fields


RULES = cdn.rules(bunny.PRODUCTION)


def matching_zone(site: bunny.Site = bunny.PRODUCTION) -> dict:
    rules = [rule.body(guid=f"guid-{i}") for i, rule in enumerate(cdn.rules(site))]
    hostnames = [hostname(site.cdn_hostname, IsSystemHostname=True, ForceSSL=False)]
    hostnames += [hostname(host) for host in site.hostnames]
    return {**cdn.settings(site), "Hostnames": hostnames, "EdgeRules": rules}


def test_matching_zone_needs_no_changes():
    assert cdn.make_plan(matching_zone(), bunny.PRODUCTION).empty()


def test_changed_setting_is_planned():
    zone = {**matching_zone(), "BlockNoneReferrer": True}

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert plan.settings == {"BlockNoneReferrer": (True, False)}


def test_missing_rule_is_added_and_changed_rule_is_updated_in_place():
    zone = matching_zone()
    zone["EdgeRules"].pop(0)
    zone["EdgeRules"][0]["ActionParameter1"] = "60"

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert [(rule, guid) for rule, guid in plan.write] == [
        (RULES[0], None),
        (RULES[1], "guid-1"),
    ]
    assert not plan.delete


def test_stale_and_duplicate_managed_rules_are_deleted_and_others_left_alone():
    zone = matching_zone()
    stale = {**zone["EdgeRules"][0], "Guid": "old", "Description": "pg: no longer wanted"}
    duplicate = {**zone["EdgeRules"][0], "Guid": "dup"}
    manual = {**zone["EdgeRules"][0], "Guid": "manual", "Description": "made in the dashboard"}
    zone["EdgeRules"] += [stale, duplicate, manual]

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert {rule["Guid"] for rule in plan.delete} == {"old", "dup"}
    assert plan.unmanaged == [manual]
    assert not plan.write


def test_null_referrer_list_counts_as_empty():
    zone = {**matching_zone(), "AllowedReferrers": None}

    assert cdn.make_plan(zone, bunny.PRODUCTION).empty()


def test_missing_hostname_is_added_with_a_certificate_and_https_forced():
    zone = matching_zone()
    zone["Hostnames"] = [h for h in zone["Hostnames"] if h["Value"] != bunny.PRODUCTION.hostname]

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert plan.hostnames == plan.certificates == plan.force_ssl == [bunny.PRODUCTION.hostname]


def test_hostname_without_certificate_or_https_gets_them():
    zone = matching_zone()
    zone["Hostnames"][1] |= {"HasCertificate": False, "ForceSSL": False}

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert not plan.hostnames
    assert plan.certificates == plan.force_ssl == [zone["Hostnames"][1]["Value"]]


def test_unlisted_hostname_is_left_alone():
    zone = matching_zone()
    zone["Hostnames"].append(hostname("old.example.com", HasCertificate=False))

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert plan.empty()
    assert plan.other_hostnames == ["old.example.com"]


def test_matching_staging_zone_needs_no_changes():
    assert cdn.make_plan(matching_zone(bunny.STAGING), bunny.STAGING).empty()


def test_hostname_of_another_site_is_removed_so_it_can_move():
    zone = matching_zone()
    zone["Hostnames"].append(hostname(bunny.STAGING.hostname))

    plan = cdn.make_plan(zone, bunny.PRODUCTION)

    assert plan.remove_hostnames == [bunny.STAGING.hostname]
    assert not plan.other_hostnames


def test_staging_is_kept_out_of_search_engines_and_redirects_nothing():
    production = {rule.description for rule in RULES}
    staging = {rule.description for rule in cdn.rules(bunny.STAGING)}

    assert staging - production == {
        "pg: header X-Robots-Tag",
        "pg: block other IP addresses",
    }
    assert production - staging == {"pg: redirect to leikkipuistokartta.fi"}


def test_sites_share_no_hostnames():
    hosts = [host for site in bunny.ZONES for host in (site.cdn_hostname, *site.hostnames)]
    assert len(hosts) == len(set(hosts))


def test_redirected_hostnames_go_to_the_site_with_their_path():
    (rule,) = [rule for rule in RULES if rule.action == cdn.REDIRECT]

    assert rule.param1 == f"https://{bunny.PRODUCTION.hostname}{{{{path}}}}"
    assert rule.param2 == "301"
    assert rule.patterns == tuple(f"*://{host}/*" for host in bunny.PRODUCTION.redirected)
    assert bunny.PRODUCTION.hostname not in bunny.PRODUCTION.redirected
    assert set(bunny.PRODUCTION.redirected) <= set(bunny.PRODUCTION.hostnames)


def test_staging_blocks_every_ip_address_but_the_allowed_ones():
    (rule,) = [rule for rule in cdn.rules(bunny.STAGING) if rule.action == cdn.BLOCK_REQUEST]
    (trigger,) = rule.body(None)["Triggers"]

    assert trigger == {
        "Type": cdn.REMOTE_IP_TRIGGER,
        "PatternMatches": ["192.0.2.1", "2001:db8::1"],
        "PatternMatchingType": cdn.MATCH_NONE,
    }
    assert not [rule for rule in RULES if rule.action == cdn.BLOCK_REQUEST]


def test_changed_allowed_ips_update_the_rule(monkeypatch):
    zone = matching_zone(bunny.STAGING)
    monkeypatch.setenv("STAGING_ALLOWED_IPS", "198.51.100.7")

    plan = cdn.make_plan(zone, bunny.STAGING)

    assert [rule.patterns for rule, _ in plan.write] == [("198.51.100.7",)]
    assert not plan.delete


def test_staging_needs_its_allowed_ips(monkeypatch):
    monkeypatch.setenv("STAGING_ALLOWED_IPS", "")

    with pytest.raises(bunny.BunnyError, match="STAGING_ALLOWED_IPS"):
        cdn.rules(bunny.STAGING)


def test_lists_match_in_any_order():
    zone = {**matching_zone(), "BlockedCountries": list(reversed(cdn.SETTINGS["BlockedCountries"]))}

    assert cdn.make_plan(zone, bunny.PRODUCTION).empty()


def test_shield_zone_is_found_and_none_is_none(monkeypatch):
    answers = {
        bunny.PRODUCTION.pull_zone_id: {"data": {"shieldZoneId": 7}},
        bunny.STAGING.pull_zone_id: {"data": None, "error": {"success": False}},
    }
    monkeypatch.setattr(bunny, "api", lambda method, path: answers[int(path.rsplit("/", 1)[1])])

    assert cdn.shield_zone(bunny.PRODUCTION) == 7
    assert cdn.shield_zone(bunny.STAGING) is None


def test_staging_has_a_lower_bandwidth_cap():
    production = cdn.settings(bunny.PRODUCTION)["MonthlyBandwidthLimit"]

    assert cdn.settings(bunny.STAGING)["MonthlyBandwidthLimit"] < production


@pytest.mark.parametrize("zone", [matching_zone(), {**matching_zone(), "RequestLimit": 5}])
def test_shield_zone_fails_the_check_whether_or_not_the_zone_matches(monkeypatch, zone):
    monkeypatch.setattr(cdn, "fetch_zone", lambda site: zone)
    monkeypatch.setattr(cdn, "shield_zone", lambda site: 7)

    assert cdn.configure(bunny.PRODUCTION, apply_changes=False) == 1


def test_matching_sync_zone_needs_no_changes():
    assert cdn.make_plan(matching_zone(bunny.SYNC), bunny.SYNC).empty()


def test_sync_answers_are_never_cached_or_shared():
    settings = cdn.settings(bunny.SYNC)

    assert settings["CacheControlMaxAgeOverride"] == 0
    for name in ("EnableRequestCoalescing", "EnableSmartCache", "EnableCacheSlice"):
        assert settings[name] is False


def test_sync_keeps_the_sites_privacy_settings_and_has_lower_limits():
    site, sync = cdn.settings(bunny.PRODUCTION), cdn.settings(bunny.SYNC)

    for name in ("RoutingFilters", "EnableGeoZoneUS", "LoggingIPAnonymizationEnabled"):
        assert sync[name] == site[name]
    for name in ("MonthlyBandwidthLimit", "RequestLimit", "BurstSize"):
        assert sync[name] < site[name]


def test_sync_only_blocks():
    rules = {rule.description: rule.body(None) for rule in cdn.rules(bunny.SYNC)}
    none = cdn.MATCH_NONE

    assert {rule["ActionType"] for rule in rules.values()} == {cdn.BLOCK_REQUEST}
    assert {name: rule["Triggers"] for name, rule in rules.items()} == {
        "pg: block requests from outside Finland": [
            {"Type": 4, "PatternMatches": ["FI"], "PatternMatchingType": none}
        ],
        "pg: block other addresses": [
            {
                "Type": 0,
                "PatternMatches": ["*://sync.leikkipuistokartta.fi/v1/copy"],
                "PatternMatchingType": none,
            }
        ],
        "pg: block other methods": [
            {
                "Type": 9,
                "PatternMatches": ["GET", "PUT", "DELETE", "OPTIONS"],
                "PatternMatchingType": none,
            }
        ],
        "pg: block requests without a token": [
            {"Type": 9, "PatternMatches": ["OPTIONS"], "PatternMatchingType": none},
            {
                "Type": 1,
                "PatternMatches": ["Bearer *"],
                "PatternMatchingType": none,
                "Parameter1": "Authorization",
            },
        ],
    }


def test_rule_with_two_triggers_needs_both():
    rules = {rule.description: rule.body(None) for rule in cdn.rules(bunny.SYNC)}
    token = rules.pop("pg: block requests without a token")

    assert token["TriggerMatchingType"] == cdn.MATCH_ALL
    assert {rule["TriggerMatchingType"] for rule in rules.values()} == {cdn.MATCH_ANY}


def test_changed_header_name_updates_the_rule():
    zone = matching_zone(bunny.SYNC)
    zone["EdgeRules"][-1]["Triggers"][1]["Parameter1"] = "X-Other"

    plan = cdn.make_plan(zone, bunny.SYNC)

    assert [rule.description for rule, _ in plan.write] == ["pg: block requests without a token"]


def test_zone_that_is_not_set_up_is_skipped(monkeypatch, capsys):
    monkeypatch.setattr(bunny, "api", lambda *args: pytest.fail("called bunny.net"))
    site = dataclasses.replace(bunny.SYNC, pull_zone_id=None)

    assert cdn.configure(site, apply_changes=True) == 0
    assert "not set up yet" in capsys.readouterr().out
