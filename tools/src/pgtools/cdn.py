"""`pg cdn-config`: keep the pull zones' hostnames, settings and edge rules as written here.

It goes through the sites in `bunny.ZONES`, production first and the sync server last. Without
`--apply` it only prints what differs. Each hostname of a site is added with a free
certificate and HTTPS forced. A hostname of another site is removed, so that it can move.
Other hostnames are left alone and listed. Edge rules whose description starts with `pg: `
belong to this command: it rewrites them to match and deletes the ones no longer listed. Other
edge rules are left alone and listed. A site with `allowed_ips` (staging) blocks every other IP
address, and the command stops if that environment variable is not set. The sync server has
settings and rules of its own, and is skipped until `bunny.SYNC` has its pull zone's ID.

A pull zone with a Bunny Shield zone is reported, and the command exits with 1: Shield
bills requests with no cap, and the API can't remove it.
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
    # The site serves only files. A new pull zone gets WebSockets on.
    "EnableWebSockets": False,
    # Once the zone has served this much in a month, it stops until the next month: 100 GB,
    # which costs $1 at bunny.net's European price. Staging's is lower: see settings().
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


# What the sync server's pull zone has instead. Every copy has the same address, and only the
# Authorization header tells them apart, so nothing may be cached, or shared between requests.
SYNC_SETTINGS: dict[str, Any] = {
    "CacheControlMaxAgeOverride": 0,
    "EnableSmartCache": False,
    "PermaCacheStorageZoneId": 0,
    # Would give requests made at the same time one answer from the script.
    "EnableRequestCoalescing": False,
    # Would ask the script for parts of a copy.
    "EnableCacheSlice": False,
    # Another stop on the way to the script, which may be outside the country.
    "EnableOriginShield": False,
    # A copy is at most 1 MiB, and a sync is one to three requests.
    "MonthlyBandwidthLimit": 10_000_000_000,
    "RequestLimit": 5,
    "BurstSize": 10,
}


def settings(site: bunny.Site) -> dict[str, Any]:
    """The site's pull zone settings."""
    if site.name == bunny.PRODUCTION.name:
        return SETTINGS
    if site.name == bunny.SYNC.name:
        return {**SETTINGS, **SYNC_SETTINGS}
    # Staging used 0.5 GB in December 2026: it serves only the addresses in STAGING_ALLOWED_IPS.
    # The 403s it answers everyone else count toward its cap too, so a lower one bounds that.
    return {**SETTINGS, "MonthlyBandwidthLimit": 10_000_000_000}


# bunny.net enum values (EdgeRuleV2Model in the API reference).
REDIRECT = 1
OVERRIDE_CACHE_TIME = 3
BLOCK_REQUEST = 4
SET_RESPONSE_HEADER = 5
URL_TRIGGER = 0
REQUEST_HEADER_TRIGGER = 1
COUNTRY_TRIGGER = 4
REMOTE_IP_TRIGGER = 5
METHOD_TRIGGER = 9
MATCH_ANY = 0
MATCH_ALL = 1
MATCH_NONE = 2

PREFIX = "pg: "


@dataclass(frozen=True)
class Trigger:
    type: int
    patterns: tuple[str, ...]
    match_none: bool = False
    # The header's name, for REQUEST_HEADER_TRIGGER.
    parameter: str = ""

    def key(self) -> tuple:
        matching = MATCH_NONE if self.match_none else MATCH_ANY
        return (self.type, self.patterns, matching, self.parameter)

    def body(self) -> dict[str, Any]:
        body: dict[str, Any] = {
            "Type": self.type,
            "PatternMatches": list(self.patterns),
            "PatternMatchingType": MATCH_NONE if self.match_none else MATCH_ANY,
        }
        if self.parameter:
            body["Parameter1"] = self.parameter
        return body


@dataclass(frozen=True)
class Rule:
    """An edge rule. It acts when its trigger matches, and the one in `also` too, if any."""

    description: str
    action: int
    param1: str
    param2: str = ""
    patterns: tuple[str, ...] = ("*",)
    match_none: bool = False
    trigger: int = URL_TRIGGER
    also: Trigger | None = None

    def triggers(self) -> tuple[Trigger, ...]:
        first = Trigger(self.trigger, self.patterns, self.match_none)
        return (first, self.also) if self.also else (first,)

    def matching(self) -> int:
        return MATCH_ALL if self.also else MATCH_ANY

    def key(self) -> tuple:
        triggers = tuple(trigger.key() for trigger in self.triggers())
        return (self.action, self.param1, self.param2, triggers, self.matching(), True)

    def body(self, guid: str | None) -> dict[str, Any]:
        rule: dict[str, Any] = {
            "ActionType": self.action,
            "ActionParameter1": self.param1,
            "ActionParameter2": self.param2,
            "Triggers": [trigger.body() for trigger in self.triggers()],
            "TriggerMatchingType": self.matching(),
            "Description": self.description,
            "Enabled": True,
        }
        if guid:
            rule["Guid"] = guid
        return rule


def sync_rules(site: bunny.Site) -> tuple[Rule, ...]:
    """The sync server's edge rules. What they block never reaches the script, which costs money.

    The script sets its own headers, so the site's rules for those aren't needed.
    """

    def block(what: str, trigger: int, *allowed: str, also: Trigger | None = None) -> Rule:
        return Rule(
            f"{PREFIX}block {what}",
            BLOCK_REQUEST,
            "",
            patterns=allowed,
            match_none=True,
            trigger=trigger,
            also=also,
        )

    return (
        block("requests from outside Finland", COUNTRY_TRIGGER, "FI"),
        # With the hostname, so that the pull zone's b-cdn.net address is blocked too.
        block("other addresses", URL_TRIGGER, f"*://{site.hostname}/v1/copy"),
        block("other methods", METHOD_TRIGGER, "GET", "PUT", "DELETE", "OPTIONS"),
        # A browser's CORS preflight, which is an OPTIONS request, has no Authorization header.
        block(
            "requests without a token",
            METHOD_TRIGGER,
            "OPTIONS",
            also=Trigger(
                REQUEST_HEADER_TRIGGER, ("Bearer *",), match_none=True, parameter="Authorization"
            ),
        ),
    )


def rules(site: bunny.Site) -> tuple[Rule, ...]:
    """The site's edge rules."""
    if site.name == bunny.SYNC.name:
        return sync_rules(site)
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
        (
            t["Type"],
            tuple(t.get("PatternMatches") or ()),
            t.get("PatternMatchingType"),
            t.get("Parameter1") or "",
        )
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
    others = [other for other in bunny.ZONES if other.name != site.name]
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

    for name, wanted in settings(site).items():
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
        print(f"hostname left alone (not in bunny.ZONES): {host}")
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


def shield_zone(site: bunny.Site) -> int | None:
    """The ID of the pull zone's Bunny Shield zone, if it has one."""
    # Shield bills each request it lets through beyond a monthly allowance, with no cap, so the
    # pull zones have none. A pull zone without one gets 200, with no data.
    found = bunny.api("GET", f"/shield/shield-zone/get-by-pullzone/{site.pull_zone_id}")
    return (found.get("data") or {}).get("shieldZoneId")


def configure(site: bunny.Site, *, apply_changes: bool) -> int:
    print(f"{site.name} ({site.hostname}):")
    if site.pull_zone_id is None:
        print('Skipped: not set up yet (RUNBOOK, "Setting the sync server up").')
        return 0
    plan = make_plan(fetch_zone(site), site)
    show(plan)
    shield = shield_zone(site)
    status = 0
    if shield:
        # The API can't remove one: the Bunny dashboard, or bunny.net support, can.
        print(f"Shield zone {shield} found. The pull zone should have none.")
        status = 1
    if plan.empty():
        print("The pull zone matches.")
        return status
    if not apply_changes:
        print("Run with --apply to make these changes.")
        return status
    apply(plan, site)
    remaining = make_plan(fetch_zone(site), site)
    if not remaining.empty():
        print("Still different after applying:")
        show(remaining)
        return 1
    print("Applied. The pull zone matches.")
    return status


def run(args: argparse.Namespace) -> int:
    # Production goes first, so that a hostname moving to staging is free when staging adds it.
    status = 0
    for site in bunny.ZONES:
        status = max(status, configure(site, apply_changes=args.apply))
    return status


def register(subparsers: argparse._SubParsersAction) -> None:
    parser = subparsers.add_parser(
        "cdn-config",
        help="check or apply the pull zones' settings and edge rules",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--apply", action="store_true", help="make the changes")
    parser.set_defaults(run=run)
