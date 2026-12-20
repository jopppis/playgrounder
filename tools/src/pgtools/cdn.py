"""`pg cdn-config`: keep the pull zones' hostnames, settings and edge rules as written here.

It goes through the sites in `bunny.SITES`, production first. Without `--apply` it only
prints what differs. Each hostname of a site is added with a free certificate and HTTPS
forced. A hostname of another site is removed, so that it can move. Other hostnames are
left alone and listed. Edge rules whose description starts with `pg: ` belong to this
command: it rewrites them to match and deletes the ones no longer listed. Other edge rules
are left alone and listed. A site with `allowed_ips` (staging) blocks every other IP address,
and the command stops if that environment variable is not set.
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
        have = zone.get(name)
        if have != wanted and not (have is None and wanted == []):
            plan.settings[name] = (have, wanted)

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


def configure(site: bunny.Site, *, apply_changes: bool) -> int:
    print(f"{site.name} ({site.hostname}):")
    plan = make_plan(fetch_zone(site), site)
    show(plan)
    if plan.empty():
        print("The pull zone matches.")
        return 0
    if not apply_changes:
        print("Run with --apply to make these changes.")
        return 0
    apply(plan, site)
    remaining = make_plan(fetch_zone(site), site)
    if not remaining.empty():
        print("Still different after applying:")
        show(remaining)
        return 1
    print("Applied. The pull zone matches.")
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
        help="check or apply the pull zones' settings and edge rules",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--apply", action="store_true", help="make the changes")
    parser.set_defaults(run=run)
