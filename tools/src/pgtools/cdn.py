"""`pg cdn-config`: keep the pull zones and Bunny Shield as written here.

It goes through the sites in `bunny.SITES`, production first. Without `--apply` it only
prints what differs. Each hostname of a site is added with a free certificate and HTTPS
forced. A hostname of another site is removed, so that it can move. Other hostnames are
left alone and listed. Edge rules whose description starts with `pg: ` belong to this
command: it rewrites them to match and deletes the ones no longer listed. Other edge rules
are left alone and listed. A site with `allowed_ips` (staging) blocks every other IP address,
and the command stops if that environment variable is not set.

Production's Shield zone gets the settings in `SHIELD`, and is created if it is missing.
Shield's rate limits, custom WAF rules and access lists are left alone and listed, as is a
Shield zone on staging.
"""

import argparse
import json
import urllib.parse
from dataclasses import dataclass, field
from typing import Any

from pgtools import bunny

# Files whose names change whenever their content does, so browsers may keep them forever.
# /basemap/ holds fonts and sprites, which must go under a versioned folder.
IMMUTABLE = ("*/assets/*", "*/data/playgrounds.*.json", "*/tiles/*", "*/basemap/*")

ESRI = "https://server.arcgisonline.com"
CSP = "; ".join(
    [
        "default-src 'self'",
        f"img-src 'self' data: blob: {ESRI}",
        f"connect-src 'self' {ESRI}",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
    ]
)

SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=(self), camera=(), microphone=()",
    "Content-Security-Policy": CSP,
}

SETTINGS: dict[str, Any] = {
    # Hotlink protection would refuse visitors who type the address or come from a search.
    "AllowedReferrers": [],
    "BlockNoneReferrer": False,
    "EnableTLS1": False,
    "EnableTLS1_1": False,
    # Everything is served from one origin, so no file needs CORS.
    "EnableAccessControlOriginHeader": False,
    # "Optimize for large object delivery". Without it, a range request for a file the edge
    # hasn't cached gets the whole file with status 200, which breaks PMTiles.
    "EnableCacheSlice": True,
    "IgnoreQueryStrings": True,
    "DisableCookies": True,
    "CacheErrorResponses": False,
    "EnableLogging": True,
    "LoggingIPAnonymizationEnabled": True,
    # Serve only from European edges: the privacy notice says so.
    "EnableGeoZoneEU": True,
    "EnableGeoZoneUS": False,
    "EnableGeoZoneASIA": False,
    "EnableGeoZoneSA": False,
    "EnableGeoZoneAF": False,
    "RoutingFilters": ["eu"],
    # Requests from Belarus and Russia are refused.
    "BlockedCountries": ["BY", "RU"],
    # The edge keeps a file for 30 days. The rule "pg: edge does not cache other files" makes
    # that 0 for all but the hashed and dated files.
    "CacheControlMaxAgeOverride": 30 * 24 * 60 * 60,
    # -1: browsers get the Cache-Control header that the edge rules set.
    "CacheControlPublicMaxAgeOverride": -1,
    # The logs stay with bunny.net for 3 days, as the privacy notice says.
    "LoggingSaveToStorage": False,
    "LogForwardingEnabled": False,
    # Bunny Optimizer is a paid add-on, and it would rewrite the files.
    "OptimizerEnabled": False,
    # Once the zone has served this much in a month, it stops until the next month: 100 GB,
    # which costs $1 at bunny.net's European price.
    "MonthlyBandwidthLimit": 100_000_000_000,
    # Requests a second from one IP address, and how many more may wait. Beyond that, the edge
    # answers 429 Too Many Requests. One map session on a 2560×1440 screen sent up to 84
    # requests in a second, 50 of them within 0.2 s, measured on 2026-12-20.
    "RequestLimit": 100,
    "BurstSize": 100,
    "ConnectionLimitPerIPCount": 0,
    # A response slows down after its first 2000 kB: to about 55 kB/s, measured on 2026-12-20,
    # although the setting says 10. No map request is that big, and nobody can copy a whole
    # base map file quickly.
    "LimitRateAfter": 2000,
    "LimitRatePerSecond": 10,
}

# bunny.net enum values (EdgeRuleV2Model in the API reference).
REDIRECT = 1
OVERRIDE_CACHE_TIME = 3
BLOCK_REQUEST = 4
SET_RESPONSE_HEADER = 5
URL_TRIGGER = 0
REMOTE_IP_TRIGGER = 5
MATCH_ANY = 0
MATCH_NONE = 2

PREFIX = "pg: "

# Bunny Shield enum values (the Shield API reference).
SHIELD_BASIC = 0
WAF_LOG = 0
WAF_PROFILE_GENERAL = 2
BODY_LIMIT_IGNORE = 2
DDOS_HIGH = 3
DDOS_BLOCK = 1

# Production's Shield zone. Staging has none: it serves only the addresses in
# STAGING_ALLOWED_IPS. An update sends all of these, because a field left out of it could be
# reset to 0, which for the DDoS sensitivity means off.
SHIELD: dict[str, Any] = {
    # The free plan.
    "planType": SHIELD_BASIC,
    # The firewall is off. It looks for attacks on code that runs on the server, and the site
    # has none: the edge serves files from storage. The settings below stay as they were.
    "wafEnabled": False,
    "wafExecutionMode": WAF_LOG,
    "wafProfileId": WAF_PROFILE_GENERAL,
    "wafEngineConfig": [
        {"name": "allowed_http_versions", "valueEncoded": "HTTP/1.0 HTTP/1.1 HTTP/2 HTTP/2.0"},
        {
            "name": "allowed_methods",
            "valueEncoded": "GET HEAD POST PUT DELETE CONNECT OPTIONS TRACE PATCH",
        },
        {
            "name": "allowed_request_content_type",
            "valueEncoded": " ".join(
                f"|{content_type}|"
                for content_type in (
                    "application/x-www-form-urlencoded",
                    "multipart/form-data",
                    "multipart/related",
                    "text/xml",
                    "application/xml",
                    "application/soap+xml",
                    "application/x-amf",
                    "application/json",
                    "application/octet-stream",
                    "application/csp-report",
                    "application/xss-auditor-report",
                    "text/plain",
                )
            ),
        },
        # Of 1 to 4: the higher, the more requests the rules flag, rightly or not.
        {"name": "detection_paranoia_level", "valueEncoded": "2"},
        {"name": "executing_paranoia_level", "valueEncoded": "2"},
        {"name": "blocking_paranoia_level", "valueEncoded": "2"},
    ],
    "wafDisabledRules": [],
    "wafLogOnlyRules": [],
    # A body larger than the firewall inspects, 256 KB on the Basic plan, passes unchecked and
    # unlogged. The playground file is larger: the edge fetches it uncompressed.
    "wafRequestBodyLimitAction": BODY_LIMIT_IGNORE,
    "wafResponseBodyLimitAction": BODY_LIMIT_IGNORE,
    # The firewall's log keeps no request headers. If it did, it would leave out these.
    "wafRequestHeaderLoggingEnabled": False,
    "wafRequestIgnoredHeaders": ["AccessKey", "Authorization", "Cookie", "Credential", "Signature"],
    "requestBodyLoggingEnabled": False,
    "wafRealtimeThreatIntelligenceEnabled": False,
    "dDoSShieldSensitivity": DDOS_HIGH,
    "dDoSChallengeWindow": 60 * 60,
    "whitelabelResponsePages": False,
}
# An update has no field for this, so the command only checks it.
SHIELD_CHECKED: dict[str, Any] = {"dDoSExecutionMode": DDOS_BLOCK}

# Shield's bot categorization: known bots, recognised by user agent, in categories
# (BotCategory and BotCategorizationAction in the Shield API reference).
BOT_AI_SCRAPER = 2
BOT_TOOL = 4
BOT_ADS = 5
BOT_BLOCK = 1
BOT_ALLOW = 2
BLOCKED_BOT_CATEGORIES = (BOT_AI_SCRAPER, BOT_TOOL, BOT_ADS)
# Allowed even in a blocked category. Every other bot and category has no action of its own.
ALLOWED_BOTS = (
    # Search engines
    "apis-google",
    "applebot",
    "baiduspider",
    "bingbot",
    "feedfetcher-google",
    "google-adwords-express",
    "google-adwords-instant",
    "google-inspectiontool",
    "google-site-verification",
    "googlebot",
    "googlebot-image",
    "googlebot-video",
    "googleproducer",
    "mojeekbot",
    "pinterestbot",
    "prerendergateway",
    "qwantbot",
    "storebot-google",
    "yahoo! slurp",
    "yandex",
    "yandexbot",
    # Ads
    "adsbot-google",
    "adsbot-google-mobile",
    "adsbot-google-mobile-apps",
    "mediapartners-google",
    # Link previews
    "skypeuripreview",
    "facebookexternalhit",
    "linkedinbot",
    "pinterest",
    "telegrambot",
    "tumblr",
    "twitterbot",
    "whatsapp",
)


@dataclass(frozen=True)
class Rule:
    description: str
    action: int
    param1: str
    param2: str = ""
    patterns: tuple[str, ...] = ("*",)
    match_none: bool = False
    trigger: int = URL_TRIGGER

    def key(self) -> tuple:
        trigger = (self.trigger, self.patterns, MATCH_NONE if self.match_none else MATCH_ANY)
        return (self.action, self.param1, self.param2, (trigger,), MATCH_ANY, True)

    def body(self, guid: str | None) -> dict[str, Any]:
        rule: dict[str, Any] = {
            "ActionType": self.action,
            "ActionParameter1": self.param1,
            "ActionParameter2": self.param2,
            "Triggers": [
                {
                    "Type": self.trigger,
                    "PatternMatches": list(self.patterns),
                    "PatternMatchingType": MATCH_NONE if self.match_none else MATCH_ANY,
                }
            ],
            "TriggerMatchingType": MATCH_ANY,
            "Description": self.description,
            "Enabled": True,
        }
        if guid:
            rule["Guid"] = guid
        return rule


def rules(site: bunny.Site) -> tuple[Rule, ...]:
    """The site's edge rules."""
    own: list[Rule] = []
    if site.allowed_ips:
        ips = tuple(ip.strip() for ip in bunny.secret(site.allowed_ips).split(",") if ip.strip())
        own.append(
            Rule(
                f"{PREFIX}block other IP addresses",
                BLOCK_REQUEST,
                "",
                patterns=ips,
                match_none=True,
                trigger=REMOTE_IP_TRIGGER,
            )
        )
    if site.redirected:
        own.append(
            Rule(
                f"{PREFIX}redirect to {site.hostname}",
                REDIRECT,
                # {{path}} is the request's path and query string. The browser keeps the
                # #fragment.
                f"https://{site.hostname}{{{{path}}}}",
                "301",
                tuple(f"*://{host}/*" for host in site.redirected),
            )
        )
    if site.name != bunny.PRODUCTION.name:
        own.append(
            Rule(f"{PREFIX}header X-Robots-Tag", SET_RESPONSE_HEADER, "X-Robots-Tag", "noindex")
        )
    return (
        *own,
        Rule(
            f"{PREFIX}browsers keep hashed and dated files",
            SET_RESPONSE_HEADER,
            "Cache-Control",
            "public, max-age=31536000, immutable",
            IMMUTABLE,
        ),
        Rule(
            f"{PREFIX}edge does not cache other files",
            OVERRIDE_CACHE_TIME,
            "0",
            patterns=IMMUTABLE,
            match_none=True,
        ),
        Rule(
            f"{PREFIX}browsers revalidate other files",
            SET_RESPONSE_HEADER,
            "Cache-Control",
            "no-cache",
            IMMUTABLE,
            match_none=True,
        ),
        *(
            Rule(f"{PREFIX}header {name}", SET_RESPONSE_HEADER, name, value)
            for name, value in SECURITY_HEADERS.items()
        ),
    )


def current_key(rule: dict[str, Any]) -> tuple:
    triggers = tuple(
        (t["Type"], tuple(t.get("PatternMatches") or ()), t.get("PatternMatchingType"))
        for t in rule.get("Triggers") or ()
    )
    return (
        rule.get("ActionType"),
        rule.get("ActionParameter1") or "",
        rule.get("ActionParameter2") or "",
        triggers,
        rule.get("TriggerMatchingType"),
        bool(rule.get("Enabled")),
    ) + (("extra actions",) if rule.get("ExtraActions") else ())


def same(have: Any, wanted: Any) -> bool:
    """Whether bunny.net has the wanted value. Lists match in any order; a missing one is empty."""
    if isinstance(wanted, list):
        return sorted(json.dumps(v, sort_keys=True) for v in have or ()) == sorted(
            json.dumps(v, sort_keys=True) for v in wanted
        )
    return have == wanted


@dataclass
class Plan:
    hostnames: list[str] = field(default_factory=list)
    remove_hostnames: list[str] = field(default_factory=list)
    certificates: list[str] = field(default_factory=list)
    force_ssl: list[str] = field(default_factory=list)
    other_hostnames: list[str] = field(default_factory=list)
    settings: dict[str, tuple[Any, Any]] = field(default_factory=dict)
    write: list[tuple[Rule, str | None]] = field(default_factory=list)
    delete: list[dict[str, Any]] = field(default_factory=list)
    unmanaged: list[dict[str, Any]] = field(default_factory=list)

    def empty(self) -> bool:
        return not (
            self.hostnames
            or self.remove_hostnames
            or self.certificates
            or self.force_ssl
            or self.settings
            or self.write
            or self.delete
        )


def make_plan(zone: dict[str, Any], site: bunny.Site) -> Plan:
    plan = Plan()
    have = {h["Value"]: h for h in zone.get("Hostnames") or () if not h.get("IsSystemHostname")}
    others = [other for other in bunny.SITES if other.name != site.name]
    elsewhere = {host for other in others for host in other.hostnames}
    for host in site.hostnames:
        current = have.get(host) or {}
        if not current:
            plan.hostnames.append(host)
        if not current.get("HasCertificate"):
            plan.certificates.append(host)
        if not current.get("ForceSSL"):
            plan.force_ssl.append(host)
    plan.remove_hostnames = [host for host in have if host in elsewhere]
    plan.other_hostnames = [
        host for host in have if host not in site.hostnames and host not in elsewhere
    ]

    for name, wanted in SETTINGS.items():
        if not same(zone.get(name), wanted):
            plan.settings[name] = (zone.get(name), wanted)

    existing: dict[str, dict[str, Any]] = {}
    for rule in zone.get("EdgeRules") or ():
        description = rule.get("Description") or ""
        if not description.startswith(PREFIX):
            plan.unmanaged.append(rule)
        elif description in existing:
            plan.delete.append(rule)
        else:
            existing[description] = rule

    wanted = rules(site)
    wanted_descriptions = {rule.description for rule in wanted}
    for rule in wanted:
        have = existing.get(rule.description)
        if have is None:
            plan.write.append((rule, None))
        elif current_key(have) != rule.key():
            plan.write.append((rule, have["Guid"]))
    plan.delete += [r for d, r in existing.items() if d not in wanted_descriptions]
    return plan


def show(plan: Plan) -> None:
    for host in plan.hostnames:
        print(f"hostname add: {host}")
    for host in plan.remove_hostnames:
        print(f"hostname remove (it belongs to another site): {host}")
    for host in plan.certificates:
        print(f"certificate: {host}")
    for host in plan.force_ssl:
        print(f"force HTTPS: {host}")
    for host in plan.other_hostnames:
        print(f"hostname left alone (not in bunny.SITES): {host}")
    for name, (have, wanted) in plan.settings.items():
        print(f"setting {name}: {json.dumps(have)} -> {json.dumps(wanted)}")
    for rule, guid in plan.write:
        print(f"edge rule {'update' if guid else 'add'}: {rule.description}")
    for rule in plan.delete:
        print(f"edge rule delete: {rule.get('Description')}")
    for rule in plan.unmanaged:
        print(f"edge rule left alone (not managed by pg): {rule.get('Description')!r}")


def apply(plan: Plan, site: bunny.Site) -> None:
    zone_path = f"/pullzone/{site.pull_zone_id}"
    # A hostname can be on one pull zone only, so it leaves the old one first.
    for host in plan.remove_hostnames:
        bunny.api("DELETE", f"{zone_path}/removeHostname", {"Hostname": host})
    for host in plan.hostnames:
        bunny.api("POST", f"{zone_path}/addHostname", {"Hostname": host})
    for host in plan.certificates:
        # The domain's DNS is on Bunny DNS, so the certificate can be validated through DNS,
        # even before the hostname points at the pull zone.
        query = urllib.parse.urlencode({"hostname": host, "useOnlyHttp01": "false"})
        bunny.api("GET", f"/pullzone/loadFreeCertificate?{query}")
    for host in plan.force_ssl:
        bunny.api("POST", f"{zone_path}/setForceSSL", {"Hostname": host, "ForceSSL": True})
    if plan.settings:
        bunny.api("POST", zone_path, {name: wanted for name, (_, wanted) in plan.settings.items()})
    for rule, guid in plan.write:
        bunny.api("POST", f"{zone_path}/edgerules/addOrUpdate", rule.body(guid))
    for rule in plan.delete:
        bunny.api("DELETE", f"{zone_path}/edgerules/{rule['Guid']}")


def fetch_zone(site: bunny.Site) -> dict[str, Any]:
    return bunny.api("GET", f"/pullzone/{site.pull_zone_id}")


@dataclass
class ShieldPlan:
    create: bool = False
    zone_id: int | None = None
    settings: dict[str, tuple[Any, Any]] = field(default_factory=dict)
    # Category -> (action it has, action wanted)
    bot_categories: dict[int, tuple[int, int]] = field(default_factory=dict)
    # Bot -> (its ID, action it has, action wanted)
    bots: dict[str, tuple[int, int, int]] = field(default_factory=dict)
    # Bots in ALLOWED_BOTS that Shield doesn't know
    unknown_bots: list[str] = field(default_factory=list)
    left_alone: list[str] = field(default_factory=list)

    def empty(self) -> bool:
        return not (self.create or self.settings or self.bot_categories or self.bots)


def shielded(site: bunny.Site) -> bool:
    return site.name == bunny.PRODUCTION.name


def make_shield_plan(
    zone: dict[str, Any] | None, others: list[str], site: bunny.Site
) -> ShieldPlan:
    """What to change in the site's Shield zone, which is None if the pull zone has none.

    `others` names the zone's rate limits, custom WAF rules and access lists.
    """
    plan = ShieldPlan(left_alone=list(others))
    if not shielded(site):
        if zone:
            plan.left_alone.insert(0, f"zone {zone.get('shieldZoneId')}")
        return plan
    if zone is None:
        plan.create = True
        return plan
    plan.zone_id = zone.get("shieldZoneId")
    for name, wanted in {**SHIELD, **SHIELD_CHECKED}.items():
        if not same(zone.get(name), wanted):
            plan.settings[name] = (zone.get(name), wanted)
    known = set()
    for category in zone.get("botCategorization") or ():
        number = category["category"]
        wanted = BOT_BLOCK if number in BLOCKED_BOT_CATEGORIES else 0
        if category.get("categoryAction") != wanted:
            plan.bot_categories[number] = (category.get("categoryAction"), wanted)
        for bot in category.get("bots") or ():
            name = bot["userAgentMatch"]
            known.add(name)
            wanted = BOT_ALLOW if name in ALLOWED_BOTS else 0
            if bot.get("action") != wanted:
                plan.bots[name] = (bot["botId"], bot.get("action"), wanted)
    plan.unknown_bots = [name for name in ALLOWED_BOTS if name not in known]
    return plan


def show_shield(plan: ShieldPlan) -> None:
    if plan.create:
        print("Shield zone create")
    for name, (have, wanted) in plan.settings.items():
        note = " (an update can't change it: use the dashboard)" if name in SHIELD_CHECKED else ""
        print(f"Shield {name}: {json.dumps(have)} -> {json.dumps(wanted)}{note}")
    for category, (have, wanted) in plan.bot_categories.items():
        print(f"Shield bot category {category}: action {have} -> {wanted}")
    for name, (_, have, wanted) in plan.bots.items():
        print(f"Shield bot {name!r}: action {have} -> {wanted}")
    for name in plan.unknown_bots:
        print(f"Shield bot {name!r} is in ALLOWED_BOTS but not among Shield's bots")
    for item in plan.left_alone:
        print(f"Shield {item} left alone (not managed by pg)")


def shield_update(plan: ShieldPlan) -> dict[str, Any]:
    return {"shieldZoneId": plan.zone_id, "shieldZone": SHIELD}


def shield_write(method: str, path: str, body: dict[str, Any]) -> None:
    # The Shield API can answer 200 and still refuse, saying why in "error".
    error = (bunny.api(method, path, body) or {}).get("error") or {}
    if error.get("success") is False:
        raise bunny.BunnyError(f"{method} {path}: {error.get('message')}")


def apply_shield(plan: ShieldPlan, site: bunny.Site) -> None:
    if plan.create:
        body = {"pullZoneId": site.pull_zone_id, "shieldZone": SHIELD}
        shield_write("POST", "/shield/shield-zone", body)
        # The new zone's bots are set by the next run, which finds them.
        return
    if any(name in SHIELD for name in plan.settings):
        shield_write("PATCH", "/shield/shield-zone", shield_update(plan))
    path = f"/shield/shield-zone/{plan.zone_id}/bot-categorization"
    for category, (_, wanted) in plan.bot_categories.items():
        shield_write("PUT", f"{path}/categories/{category}", {"action": wanted})
    for bot_id, _, wanted in plan.bots.values():
        shield_write("PUT", f"{path}/bots/{bot_id}", {"action": wanted})


def fetch_shield(site: bunny.Site) -> tuple[dict[str, Any] | None, list[str]]:
    """The site's Shield zone, or None, and the names of its rate limits, rules and lists."""
    # A pull zone without one gets 200, with no data.
    zone = bunny.api("GET", f"/shield/shield-zone/get-by-pullzone/{site.pull_zone_id}")["data"]
    if not zone:
        return None, []
    zone_id = zone["shieldZoneId"]
    rate_limits = bunny.api("GET", f"/shield/rate-limits/{zone_id}")["data"] or ()
    rules = bunny.api("GET", f"/shield/waf/custom-rules/{zone_id}")["data"] or ()
    lists = bunny.api("GET", f"/shield/shield-zone/{zone_id}/access-lists")
    enabled = [a for a in lists.get("managedLists") or () if a.get("isEnabled")]
    categorization = bunny.api("GET", f"/shield/shield-zone/{zone_id}/bot-categorization")
    zone = {**zone, "botCategorization": categorization.get("categories") or []}
    return zone, [
        *(f"rate limit {rule.get('ruleName')!r}" for rule in rate_limits),
        *(f"custom WAF rule {rule.get('ruleName')!r}" for rule in rules),
        *(f"access list {a.get('name')!r}" for a in [*(lists.get("customLists") or ()), *enabled]),
    ]


def configure(site: bunny.Site, *, apply_changes: bool) -> int:
    print(f"{site.name} ({site.hostname}):")
    plan = make_plan(fetch_zone(site), site)
    shield = make_shield_plan(*fetch_shield(site), site)
    show(plan)
    show_shield(shield)
    if plan.empty() and shield.empty():
        print("Everything matches.")
        return 0
    if not apply_changes:
        print("Run with --apply to make these changes.")
        return 0
    apply(plan, site)
    apply_shield(shield, site)
    plan = make_plan(fetch_zone(site), site)
    shield = make_shield_plan(*fetch_shield(site), site)
    if not (plan.empty() and shield.empty()):
        print("Still different after applying:")
        show(plan)
        show_shield(shield)
        return 1
    print("Applied. Everything matches.")
    return 0


def run(args: argparse.Namespace) -> int:
    # Production goes first, so that a hostname moving to staging is free when staging adds it.
    status = 0
    for site in bunny.SITES:
        status = max(status, configure(site, apply_changes=args.apply))
    return status


def register(subparsers: argparse._SubParsersAction) -> None:
    parser = subparsers.add_parser(
        "cdn-config",
        help="check or apply the pull zones' settings, edge rules and Shield",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--apply", action="store_true", help="make the changes")
    parser.set_defaults(run=run)
