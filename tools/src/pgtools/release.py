"""`pg release`: publish the newest version in CHANGELOG.md as a GitHub release.

The Release workflow runs it on each push to main that changes CHANGELOG.md, and with
--dry-run on each pull request that does.

1. Reads CHANGELOG.md and checks its form: `## [Unreleased]` first, then a section for each
   version, such as `## [1.2.0] - 2026-12-20`, newest first, each with notes. Subsections are
   Keep a Changelog's: Added, Changed, Deprecated, Removed, Fixed and Security.
2. Takes the newest version. If GitHub has a release for it, there is nothing to do.
3. Otherwise it publishes the release v1.2.0, with the version's section as its notes. A new
   tag goes on --target, which the workflow sets to the commit it runs on, or without it on
   the head of main on GitHub. A tag that exists already stays where it is.

It needs gh, signed in, or GH_TOKEN with write access to the repository's contents.
"""

import argparse
import re
import subprocess
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from pgtools import schema

CHANGELOG = schema.REPO / "CHANGELOG.md"
UNRELEASED = "## [Unreleased]"
HEADING = re.compile(r"## \[(\d+)\.(\d+)\.(\d+)\] - (\d{4}-\d{2}-\d{2})")
KINDS = ("Added", "Changed", "Deprecated", "Removed", "Fixed", "Security")


class ChangelogError(Exception):
    """The changelog isn't in the form `pg release` reads."""


class GitHubError(Exception):
    """gh is missing or failed."""


@dataclass(frozen=True)
class Release:
    version: tuple[int, int, int]
    day: date
    notes: str

    @property
    def tag(self) -> str:
        return "v" + ".".join(str(part) for part in self.version)


def parse(text: str) -> list[Release]:
    """The versions in a changelog, newest first. Raises ChangelogError on a mistake."""
    sections: list[tuple[int, str, list[str]]] = []
    for number, line in enumerate(text.splitlines(), start=1):
        if line.startswith("### ") and line[4:].strip() not in KINDS:
            raise ChangelogError(f"line {number}: {line!r} must be one of {', '.join(KINDS)}")
        if line.startswith("## "):
            sections.append((number, line.rstrip(), []))
        elif sections:
            sections[-1][2].append(line)
    if not sections or sections[0][1] != UNRELEASED:
        raise ChangelogError(f"the first section must be {UNRELEASED}")

    releases: list[Release] = []
    for number, heading, body in sections[1:]:
        match = HEADING.fullmatch(heading)
        try:
            day = date.fromisoformat(match[4]) if match else None
        except ValueError:
            day = None
        if not match or not day:
            raise ChangelogError(f"line {number}: {heading!r} must read ## [1.2.3] - YYYY-MM-DD")
        major, minor, patch = (int(part) for part in match.groups()[:3])
        release = Release((major, minor, patch), day, "\n".join(body).strip())
        if not release.notes:
            raise ChangelogError(f"line {number}: {release.tag} has no notes")
        if releases and release.version >= releases[-1].version:
            raise ChangelogError(
                f"line {number}: {release.tag} must be older than {releases[-1].tag} above it"
            )
        if releases and release.day > releases[-1].day:
            raise ChangelogError(
                f"line {number}: {release.tag} must not be dated after {releases[-1].tag}"
            )
        releases.append(release)
    return releases


def _gh(*args: str, notes: str | None = None) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            ["gh", *args], cwd=schema.REPO, input=notes, capture_output=True, text=True
        )
    except FileNotFoundError:
        raise GitHubError("gh is missing; install it from https://cli.github.com") from None


def _failed(result: subprocess.CompletedProcess) -> GitHubError:
    return GitHubError(f"{' '.join(result.args)} failed: {result.stderr.strip()}")


def published(tag: str) -> bool:
    """Whether GitHub has a release for the tag."""
    result = _gh("release", "view", tag, "--json", "tagName")
    if result.returncode == 0:
        return True
    if "release not found" in result.stderr:
        return False
    raise _failed(result)


def tagged(tag: str) -> bool:
    """Whether GitHub has the tag."""
    result = _gh("api", f"repos/{{owner}}/{{repo}}/git/ref/tags/{tag}", "--silent")
    if result.returncode == 0:
        return True
    if "HTTP 404" in result.stderr:
        return False
    raise _failed(result)


def run(args: argparse.Namespace) -> int:
    path: Path = args.changelog
    try:
        releases = parse(path.read_text(encoding="utf-8"))
    except ChangelogError as error:
        print(f"pg release: {path.name}, {error}")
        return 1
    if not releases:
        print(f"pg release: {path.name} has no version yet, so there is nothing to publish")
        return 0
    newest = releases[0]
    tag = newest.tag
    try:
        if published(tag):
            print(f"pg release: {tag} is on GitHub already, so there is nothing to publish")
            return 0
        where = (
            f"the existing tag {tag}"
            if tagged(tag)
            else f"a new tag on {args.target or 'the head of main'}"
        )
        verb = "would publish" if args.dry_run else "publishing"
        print(f"pg release: {verb} {tag}, dated {newest.day}, on {where}, with these notes:\n")
        print(newest.notes, end="\n\n", flush=True)
        if args.dry_run:
            return 0
        create = ["release", "create", tag, "--title", tag, "--notes-file", "-"]
        if args.target:
            create += ["--target", args.target]
        result = _gh(*create, notes=newest.notes)
        if result.returncode != 0:
            raise _failed(result)
    except GitHubError as error:
        print(f"pg release: {error}")
        return 1
    print(f"pg release: published {result.stdout.strip()}")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "release",
        help="publish the newest version in CHANGELOG.md on GitHub",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--changelog", type=Path, default=CHANGELOG, help="the changelog (default: %(default)s)"
    )
    parser.add_argument(
        "--target", help="the commit a new tag goes on (default: the head of main on GitHub)"
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="only check the changelog and show the release"
    )
    parser.set_defaults(run=run)
