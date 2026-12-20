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
    return {**cdn.SETTINGS, "Hostnames": hostnames, "EdgeRules": rules}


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
    hosts = [host for site in bunny.SITES for host in (site.cdn_hostname, *site.hostnames)]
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


def bot_categorization() -> list[dict]:
    """Every category, each with one bot, plus a bot for each name in ALLOWED_BOTS, as wanted."""
    categories = []
    for number in range(1, 8):
        action = cdn.BOT_BLOCK if number in cdn.BLOCKED_BOT_CATEGORIES else 0
        bots = [{"botId": 100 + number, "userAgentMatch": f"bot{number}", "action": 0}]
        categories.append({"category": number, "categoryAction": action, "bots": bots})
    categories[0]["bots"] += [
        {"botId": i, "userAgentMatch": name, "action": cdn.BOT_ALLOW}
        for i, name in enumerate(cdn.ALLOWED_BOTS)
    ]
    return categories


def shield_zone(**fields) -> dict:
    zone = {"shieldZoneId": 7, "learningMode": True, **cdn.SHIELD, **cdn.SHIELD_CHECKED}
    return zone | {"botCategorization": bot_categorization()} | fields


def test_matching_shield_zone_needs_no_changes():
    zone = shield_zone(wafEngineConfig=list(reversed(cdn.SHIELD["wafEngineConfig"])))

    plan = cdn.make_shield_plan(zone, [], bunny.PRODUCTION)

    assert plan.empty()
    assert not plan.left_alone


def test_changed_shield_setting_is_planned_and_an_update_sends_them_all():
    plan = cdn.make_shield_plan(shield_zone(dDoSShieldSensitivity=0), [], bunny.PRODUCTION)

    assert plan.settings == {"dDoSShieldSensitivity": (0, cdn.DDOS_HIGH)}
    assert cdn.shield_update(plan) == {"shieldZoneId": 7, "shieldZone": cdn.SHIELD}


def test_ddos_execution_mode_is_checked_but_not_sent(monkeypatch):
    calls = []
    monkeypatch.setattr(bunny, "api", lambda *args: calls.append(args))
    plan = cdn.make_shield_plan(shield_zone(dDoSExecutionMode=0), [], bunny.PRODUCTION)

    cdn.apply_shield(plan, bunny.PRODUCTION)

    assert plan.settings == {"dDoSExecutionMode": (0, cdn.DDOS_BLOCK)}
    assert not calls


def test_missing_shield_zone_is_created():
    plan = cdn.make_shield_plan(None, [], bunny.PRODUCTION)

    assert plan.create
    assert not plan.empty()


def test_staging_gets_no_shield_and_one_made_there_is_left_alone():
    assert cdn.make_shield_plan(None, [], bunny.STAGING).empty()

    plan = cdn.make_shield_plan(shield_zone(), [], bunny.STAGING)

    assert plan.empty()
    assert plan.left_alone == ["zone 7"]


def test_shield_rules_and_lists_are_left_alone_and_listed(monkeypatch):
    answers = {
        f"/shield/shield-zone/get-by-pullzone/{bunny.PRODUCTION.pull_zone_id}": {
            "data": shield_zone()
        },
        "/shield/rate-limits/7": {"data": [{"ruleName": "api"}]},
        "/shield/waf/custom-rules/7": {"data": None},
        "/shield/shield-zone/7/bot-categorization": {"categories": bot_categorization()},
        "/shield/shield-zone/7/access-lists": {
            "customLists": [{"name": "mine"}],
            "managedLists": [
                {"name": "Tor", "isEnabled": False},
                {"name": "VPN", "isEnabled": True},
            ],
        },
    }
    monkeypatch.setattr(bunny, "api", lambda method, path, body=None: answers[path])

    plan = cdn.make_shield_plan(*cdn.fetch_shield(bunny.PRODUCTION), bunny.PRODUCTION)

    assert plan.empty()
    assert plan.left_alone == ["rate limit 'api'", "access list 'mine'", "access list 'VPN'"]


def test_pull_zone_without_shield_gets_200_with_no_data(monkeypatch):
    answer = {"data": None, "error": {"statusCode": 202, "success": False, "message": "not found"}}
    monkeypatch.setattr(bunny, "api", lambda *args: answer)

    assert cdn.fetch_shield(bunny.STAGING) == (None, [])


def test_shield_refusal_with_200_is_an_error(monkeypatch):
    answer = {"data": None, "error": {"statusCode": 400, "success": False, "message": "refused"}}
    monkeypatch.setattr(bunny, "api", lambda *args: answer)

    with pytest.raises(bunny.BunnyError, match="refused"):
        cdn.shield_write("PATCH", "/shield/shield-zone", {})


def test_bot_category_and_bot_actions_are_planned_and_written(monkeypatch):
    zone = shield_zone()
    seo, scrapers = zone["botCategorization"][0], zone["botCategorization"][1]
    scrapers["categoryAction"] = 0
    seo["bots"][0]["action"] = cdn.BOT_BLOCK  # a bot that should have no action
    seo["bots"][1]["action"] = 0  # the first allowed bot
    calls = []
    monkeypatch.setattr(bunny, "api", lambda *args: calls.append(args))

    plan = cdn.make_shield_plan(zone, [], bunny.PRODUCTION)
    cdn.apply_shield(plan, bunny.PRODUCTION)

    assert plan.bot_categories == {cdn.BOT_AI_SCRAPER: (0, cdn.BOT_BLOCK)}
    assert plan.bots == {
        "bot1": (101, cdn.BOT_BLOCK, 0),
        cdn.ALLOWED_BOTS[0]: (0, 0, cdn.BOT_ALLOW),
    }
    path = "/shield/shield-zone/7/bot-categorization"
    assert calls == [
        ("PUT", f"{path}/categories/{cdn.BOT_AI_SCRAPER}", {"action": cdn.BOT_BLOCK}),
        ("PUT", f"{path}/bots/101", {"action": 0}),
        ("PUT", f"{path}/bots/0", {"action": cdn.BOT_ALLOW}),
    ]


def test_allowed_bot_that_shield_does_not_know_is_reported():
    zone = shield_zone()
    zone["botCategorization"][0]["bots"].pop()

    plan = cdn.make_shield_plan(zone, [], bunny.PRODUCTION)

    assert plan.empty()
    assert plan.unknown_bots == [cdn.ALLOWED_BOTS[-1]]
