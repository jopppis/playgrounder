import dataclasses

from pgtools import bunny, cdn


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
    return {**cdn.SETTINGS, "Hostnames": hostnames, "EdgeRules": rules}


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

    plan = cdn.make_plan(zone)

    assert {rule["Guid"] for rule in plan.delete} == {"old", "dup"}
    assert plan.unmanaged == [manual]
    assert not plan.write


def test_null_referrer_list_counts_as_empty():
    zone = {**matching_zone(), "AllowedReferrers": None}

    assert cdn.make_plan(zone).empty()


def test_missing_hostname_is_added_with_a_certificate_and_https_forced():
    zone = matching_zone()
    zone["Hostnames"] = [h for h in zone["Hostnames"] if h["Value"] != bunny.HOSTNAME]

    plan = cdn.make_plan(zone)

    assert plan.hostnames == plan.certificates == plan.force_ssl == [bunny.HOSTNAME]


def test_hostname_without_certificate_or_https_gets_them():
    zone = matching_zone()
    zone["Hostnames"][1] |= {"HasCertificate": False, "ForceSSL": False}

    plan = cdn.make_plan(zone)

    assert not plan.hostnames
    assert plan.certificates == plan.force_ssl == [zone["Hostnames"][1]["Value"]]


def test_unlisted_hostname_is_left_alone():
    zone = matching_zone()
    zone["Hostnames"].append(hostname("old.example.com", HasCertificate=False))

    plan = cdn.make_plan(zone)

    assert plan.empty()
    assert plan.other_hostnames == ["old.example.com"]


def test_matching_staging_zone_needs_no_changes():
    assert cdn.make_plan(matching_zone(bunny.STAGING), bunny.STAGING).empty()


def test_hostname_of_another_site_is_removed_so_it_can_move(monkeypatch):
    staging = dataclasses.replace(bunny.STAGING, pull_zone_id=1)
    monkeypatch.setattr(bunny, "SITES", (bunny.PRODUCTION, staging))
    zone = matching_zone()
    zone["Hostnames"].append(hostname(staging.hostname))

    plan = cdn.make_plan(zone)

    assert plan.remove_hostnames == [staging.hostname]
    assert not plan.other_hostnames


def test_hostname_stays_until_its_site_has_a_pull_zone():
    zone = matching_zone()
    zone["Hostnames"].append(hostname(bunny.STAGING.hostname))

    plan = cdn.make_plan(zone)

    assert plan.empty()
    assert plan.other_hostnames == [bunny.STAGING.hostname]


def test_staging_takes_data_and_base_map_from_production():
    (rule,) = [rule for rule in cdn.rules(bunny.STAGING) if rule.action == cdn.ORIGIN_URL]

    assert rule.param1 == f"https://{bunny.HOSTNAME}"
    assert rule.patterns == ("*/data/*", "*/tiles/*", "*/basemap/*")
    assert not rule.match_none


def test_only_staging_changes_origin_and_is_kept_out_of_search_engines():
    production = {rule.description for rule in RULES}
    staging = {rule.description for rule in cdn.rules(bunny.STAGING)}

    assert not any(rule.action == cdn.ORIGIN_URL for rule in RULES)
    assert staging - production == {
        "pg: data and base map from leikkipuistokartta.fi",
        "pg: header X-Robots-Tag",
    }
    assert production - staging == {"pg: redirect to leikkipuistokartta.fi"}


def test_sites_share_no_hostnames():
    hosts = [host for site in bunny.SITES for host in (site.cdn_hostname, *site.hostnames)]
    assert len(hosts) == len(set(hosts))


def test_redirected_hostnames_go_to_the_site_with_their_path():
    (rule,) = [rule for rule in RULES if rule.action == cdn.REDIRECT]

    assert rule.param1 == f"https://{bunny.HOSTNAME}{{{{path}}}}"
    assert rule.param2 == "301"
    assert rule.patterns == tuple(f"*://{host}/*" for host in bunny.REDIRECTED)
    assert bunny.HOSTNAME not in bunny.REDIRECTED
    assert set(bunny.REDIRECTED) <= set(bunny.HOSTNAMES)
