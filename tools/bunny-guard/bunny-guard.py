#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.14"
# dependencies = []
# ///
"""Close bunny.net pull zones when the month's costs pass a limit.

bunny.net has no spending limit. This reads the month's charges and compares two of them:

- Edge Scripting over SCRIPT_LIMIT_USD (default 0.5, before tax) closes the pull zones that run
  a script.
- The whole bill over TOTAL_LIMIT_USD (default 1.5, with tax) closes every pull zone on the
  account, which takes the sites offline.

A closed pull zone has an edge rule that blocks every request. Nothing opens it again but
`resume`, not even a new month. `resume` leaves a pull zone closed while its cost is still
over the limit, since the next check would close it again: raise the limit first.

Actions:
  check   close what is over a limit
  status  show the costs, and what check would close, without changing anything
  resume  open the closed pull zones whose costs are within the limits

It exits with 1 if anything is closed or over a limit, or if something failed.

BUNNY_API_KEY holds a scoped API key with the permissions Billing.Read and PullZone.Update.

This is a fully standalone script.
"""

import argparse
import http.client
import json
import math
import os
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

API = "https://api.bunny.net"

# Not "pg: ": `pg cdn-config --apply` deletes the rules with that prefix that it doesn't list.
RULE = "guard: closed, costs over the limit"
BLOCK_REQUEST = 4
URL_TRIGGER = 0
MATCH_ANY = 0


class GuardError(RuntimeError):
    pass


@dataclass(frozen=True)
class Costs:
    scripts: float
    total: float


@dataclass(frozen=True)
class Limits:
    scripts: float
    total: float


def api(method: str, path: str, body: Any = None) -> Any:
    key = os.environ.get("BUNNY_API_KEY")
    if not key:
        raise GuardError("BUNNY_API_KEY is not set")
    headers = {"AccessKey": key, "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(API + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = response.read()
        return json.loads(payload) if payload else None
    except urllib.error.HTTPError as error:
        detail = error.read()[:300].decode(errors="replace")
        raise GuardError(f"{method} {path}: HTTP {error.code} {detail}") from None
    except (OSError, ValueError, http.client.HTTPException) as error:
        raise GuardError(f"{method} {path}: {error}") from None


def amount(value: Any, name: str) -> float:
    """A cost or a limit. Anything unclear is an error, never 0, which would pass as cheap."""
    try:
        number = float(value)
    except TypeError, ValueError:
        raise GuardError(f"{name} is not a number: {value!r}") from None
    if not math.isfinite(number) or number < 0:
        raise GuardError(f"{name} is not an amount: {value!r}")
    return number


def read_limits() -> Limits:
    return Limits(
        scripts=amount(os.environ.get("SCRIPT_LIMIT_USD", "0.5"), "SCRIPT_LIMIT_USD"),
        total=amount(os.environ.get("TOTAL_LIMIT_USD", "1.5"), "TOTAL_LIMIT_USD"),
    )


def read_costs() -> Costs:
    billing = api("GET", "/billing")
    if not isinstance(billing, dict):
        raise GuardError(f"GET /billing: not an object: {billing!r:.300}")
    return Costs(
        scripts=amount(billing.get("MonthlyChargesScripting"), "MonthlyChargesScripting"),
        total=amount(billing.get("ThisMonthCharges"), "ThisMonthCharges"),
    )


def read_zones() -> list[dict[str, Any]]:
    zones: list[dict[str, Any]] = []
    page = 1
    while True:
        path = f"/pullzone?page={page}&perPage=1000"
        found = api("GET", path)
        items = found.get("Items") if isinstance(found, dict) else None
        if not isinstance(items, list):
            raise GuardError(f"GET {path}: no list of pull zones: {found!r:.300}")
        more = found.get("HasMoreItems")
        if not isinstance(more, bool):
            raise GuardError(f"GET {path}: HasMoreItems is not true or false: {more!r:.300}")
        zones += items
        if not more:
            break
        page += 1
    if not zones:
        raise GuardError("the API key sees no pull zones, so the guard could close nothing")
    return zones


def runs_script(zone: dict[str, Any]) -> bool:
    # A pull zone without a script has -1 or null.
    return isinstance(zone, dict) and any(
        isinstance(script := zone.get(name), int) and script > 0
        for name in ("EdgeScriptId", "MiddlewareScriptId")
    )


def guard_rule(zone: dict[str, Any]) -> dict[str, Any] | None:
    for rule in zone.get("EdgeRules") or ():
        if rule.get("Description") == RULE:
            return rule
    return None


def is_closed(zone: dict[str, Any]) -> bool:
    rule = guard_rule(zone)
    return rule is not None and bool(rule.get("Enabled"))


def over_limit(
    zones: list[dict[str, Any]], costs: Costs, limits: Limits
) -> tuple[list[dict[str, Any]], list[str]]:
    """The pull zones that should be closed, and any problem in finding them."""
    if costs.total > limits.total:
        return zones, []
    if costs.scripts > limits.scripts:
        found = [zone for zone in zones if runs_script(zone)]
        if not found:
            return [], ["scripts are over their limit, but no pull zone runs one"]
        return found, []
    return [], []


def close(zone: dict[str, Any]) -> None:
    rule: dict[str, Any] = {
        "ActionType": BLOCK_REQUEST,
        "ActionParameter1": "",
        "ActionParameter2": "",
        "Triggers": [
            {"Type": URL_TRIGGER, "PatternMatches": ["*"], "PatternMatchingType": MATCH_ANY}
        ],
        "TriggerMatchingType": MATCH_ANY,
        "Description": RULE,
        "Enabled": True,
    }
    existing = guard_rule(zone)
    if existing:  # someone disabled it in the dashboard
        rule["Guid"] = existing["Guid"]
    api("POST", f"/pullzone/{zone['Id']}/edgerules/addOrUpdate", rule)


def reopen(zone: dict[str, Any]) -> None:
    rule = guard_rule(zone)
    if rule:
        api("DELETE", f"/pullzone/{zone['Id']}/edgerules/{rule['Guid']}")


def run(action: str) -> int:
    limits = read_limits()
    costs = read_costs()
    print(f"Edge Scripting this month: ${costs.scripts:.2f}, limit ${limits.scripts:.2f}")
    print(f"Whole bill this month: ${costs.total:.2f}, limit ${limits.total:.2f}")
    zones = read_zones()
    to_close, problems = over_limit(zones, costs, limits)

    for zone in zones:
        name = f"{zone.get('Name')} ({zone.get('Id')})" if isinstance(zone, dict) else repr(zone)
        # One pull zone's failure, even an answer that isn't what it should be, must not leave
        # the others open.
        try:
            closed = is_closed(zone)
            if zone in to_close and not closed:
                if action == "check":
                    close(zone)
                    problems.append(f"{name}: closed now")
                else:
                    problems.append(f"{name}: over the limit, the next check closes it")
            elif zone in to_close:
                problems.append(f"{name}: closed, still over the limit")
            elif closed and action == "resume":
                reopen(zone)
                print(f"{name}: open again")
            elif closed:
                problems.append(f"{name}: closed, within the limits now: resume opens it")
            else:
                print(f"{name}: open")
        except GuardError as error:
            problems.append(f"{name}: {error}")
        except Exception as error:
            problems.append(f"{name}: unexpected pull zone: {type(error).__name__}: {error}")

    if action == "resume" and to_close:
        problems.append("raise SCRIPT_LIMIT_USD or TOTAL_LIMIT_USD, then resume again")
    for problem in problems:
        print(f"bunny-guard: {problem}", file=sys.stderr)
    return 1 if problems else 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("action", choices=("check", "status", "resume"))
    args = parser.parse_args()
    try:
        return run(args.action)
    except GuardError as error:
        print(f"bunny-guard: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
