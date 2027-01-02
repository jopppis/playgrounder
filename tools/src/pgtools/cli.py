"""Entry point for the `pg` command.

Each command lives in its own module and registers a subparser here, with
`set_defaults(run=...)` pointing at the function that implements it.
"""

import argparse
import sys
from collections.abc import Sequence

from pgtools import (
    build,
    bunny,
    cdn,
    changes,
    deploy_app,
    deploy_basemap,
    deploy_playgrounds,
    dump,
    legacy,
    municipal,
    municipalities,
    osm,
    release,
    reviews,
    sync_deploy,
    validate,
)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="pg", description="Playgrounder data, base map and deploy tooling."
    )
    subparsers = parser.add_subparsers(title="commands", metavar="<command>", required=True)
    deploy_app.register(subparsers)
    deploy_playgrounds.register(subparsers)
    deploy_basemap.register(subparsers)
    build.register(subparsers)
    validate.register(subparsers)
    changes.register(subparsers)
    osm.register(subparsers)
    municipal.register(subparsers)
    reviews.register(subparsers)
    legacy.register(subparsers)
    municipalities.register(subparsers)
    dump.register(subparsers)
    cdn.register(subparsers)
    sync_deploy.register(subparsers)
    release.register(subparsers)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.run(args)
    except bunny.BunnyError as error:
        print(f"pg: {error}", file=sys.stderr)
        return 1
