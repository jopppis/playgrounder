"""`pg sync-deploy`: put the sync server's script (web/sync/sync.ts) live on bunny.net.

There is one sync server, for the site, staging and development. So this changes what
everyone's sync talks to.

1. Checks that the script in `bunny.SYNC` is a standalone one that answers its pull zone.
2. Sets the script's variable STORAGE_URL and its secret STORAGE_PASSWORD, which comes from
   BUNNY_SYNC_STORAGE_PASSWORD.
3. Uploads the file as it is, and publishes it.
4. Checks that the live release has the file's code.

It needs an API key that may change Edge Scripts.
"""

import argparse
from pathlib import Path
from typing import Any

from pgtools import bunny, schema

SCRIPT = schema.REPO / "web" / "sync" / "sync.ts"
# bunny.net's enum value for a standalone script (EdgeScriptTypes in the API reference).
STANDALONE = 1


def storage_url(site: bunny.Site) -> str:
    return f"https://{bunny.STORAGE_HOST}/{site.storage_zone}"


def check(script: dict[str, Any], site: bunny.Site) -> None:
    """Stops unless it's the sync server's script: another one would be overwritten."""
    name = f"script {site.script_id} ({script.get('Name')})"
    if script.get("ScriptType") != STANDALONE:
        raise bunny.BunnyError(f"{name} is not a standalone script")
    linked = [zone.get("Id") for zone in script.get("LinkedPullZones") or ()]
    if site.pull_zone_id not in linked:
        raise bunny.BunnyError(f"{name} is not linked to the pull zone {site.pull_zone_id}")


def run(args: argparse.Namespace) -> int:
    site = bunny.SYNC
    if site.script_id is None or site.pull_zone_id is None:
        raise bunny.BunnyError(
            'the sync server is not set up yet (RUNBOOK, "Setting the sync server up")'
        )
    code = args.script.read_text()
    password = bunny.secret(site.storage_password)
    path = f"/compute/script/{site.script_id}"
    print(f"pg sync-deploy: {args.script.name} to https://{site.hostname}/", flush=True)
    check(bunny.api("GET", path), site)

    live = bunny.api("GET", f"{path}/code") or {}
    print("the code is the same" if live.get("Code") == code else "the code differs")
    if args.dry_run:
        print("would set STORAGE_URL and STORAGE_PASSWORD, upload the code and publish it")
        return 0

    # Before the code, which doesn't start without them.
    url = {"Name": "STORAGE_URL", "DefaultValue": storage_url(site), "Required": True}
    bunny.api("PUT", f"{path}/variables", url)
    bunny.api("PUT", f"{path}/secrets", {"Name": "STORAGE_PASSWORD", "Secret": password})
    bunny.api("POST", f"{path}/code", {"Code": code})
    bunny.api("POST", f"{path}/publish", {"Note": "pg sync-deploy"})

    release = bunny.api("GET", f"{path}/releases/active") or {}
    if release.get("Code") != code:
        print("pg sync-deploy: published, but the live release's code is not the file's")
        return 1
    print(f"live: release {release.get('Id')}")
    return 0


def register(subparsers: argparse._SubParsersAction) -> None:
    parser = subparsers.add_parser(
        "sync-deploy",
        help="put the sync server's script live",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--script", type=Path, default=SCRIPT, help="the script (default: %(default)s)"
    )
    parser.add_argument("--dry-run", action="store_true", help="only show what would change")
    parser.set_defaults(run=run)
