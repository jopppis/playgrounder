"""`pg release`: release the changes that CHANGELOG.md lists under Unreleased.

CI runs it on each push to main, once the checks pass, through the Release workflow, and then
builds the app with the version it made, which it writes to GITHUB_OUTPUT as `version`. The
Release workflow also runs it with --dry-run on each pull request that changes the changelog.

1. Reads CHANGELOG.md and checks its form: `## [Unreleased]` first, then a section for each
   version, such as `## [2026.12.20] - 2026-12-20`, newest first. Subsections are Keep a
   Changelog's: Added, Changed, Deprecated, Removed, Fixed and Security.
2. Checks that each version GitHub has a release for has the same notes there. They differ
   when a line meant for Unreleased has merged into a released version, because the pull
   request started before the release. They also differ while a correction is in only one
   of the two places, until the release on GitHub and the changelog have the same edit.
3. If Unreleased lists changes, it turns them into a new version, named after the day in
   Helsinki: 2026.12.20, then 2026.12.20.2 for the day's second release. It commits the
   changelog and pushes it to main. If main has moved on meanwhile, it stops there, and the
   run for the newer push releases the changes.
4. It publishes each version that GitHub has no release for, oldest first, with the version's
   section as the notes. A new tag goes on the head of main. A tag that exists, such as
   v1.0.0, stays where it is.
5. It writes the version that has the commit's changes to GITHUB_OUTPUT, once it's published.

Without --dry-run it runs on main as it is on GitHub, or on an older commit of main, as when
a newer push came during CI or a run is run again. There it releases nothing new, as the run
for main's newest push does that. It checks and publishes the versions in main's changelog,
and gives the workflow the version that has the commit's changes, if main has released them.
It needs gh, signed in, or GH_TOKEN, with write access to the repository's contents.
"""

import argparse
import difflib
import json
import os
import re
import subprocess
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from pgtools import schema

CHANGELOG = schema.REPO / "CHANGELOG.md"
UNRELEASED = "## [Unreleased]"
HEADING = re.compile(r"## \[(\d+(?:\.\d+)+)\] - (\d{4}-\d{2}-\d{2})")
KINDS = ("Added", "Changed", "Deprecated", "Removed", "Fixed", "Security")
TIMEZONE = ZoneInfo("Europe/Helsinki")
MOVED_ON = (
    "main has moved on past this commit, and lists its changes under Unreleased. The run for "
    "main's newest push releases them, as does pg release on main as GitHub has it"
)


class ChangelogError(Exception):
    """The changelog isn't in the form `pg release` reads."""


class CommandError(Exception):
    """git or gh is missing or failed."""


@dataclass(frozen=True)
class Release:
    name: str
    day: date
    notes: str

    @property
    def tag(self) -> str:
        return f"v{self.name}"

    @property
    def key(self) -> tuple[int, ...]:
        return tuple(int(part) for part in self.name.split("."))


@dataclass(frozen=True)
class Changelog:
    unreleased: str
    releases: list[Release]

    @property
    def has_changes(self) -> bool:
        """Whether Unreleased lists anything but subsection headings."""
        return any(
            line.strip() and not line.startswith("### ") for line in self.unreleased.splitlines()
        )


def parse(text: str) -> Changelog:
    """Reads a changelog, versions newest first. Raises ChangelogError on a mistake."""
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
            day = date.fromisoformat(match[2]) if match else None
        except ValueError:
            day = None
        if not match or not day:
            raise ChangelogError(
                f"line {number}: {heading!r} must read ## [2026.12.20] - 2026-12-20"
            )
        release = Release(match[1], day, "\n".join(body).strip())
        if not release.notes:
            raise ChangelogError(f"line {number}: {release.tag} has no notes")
        if releases and release.key >= releases[-1].key:
            raise ChangelogError(
                f"line {number}: {release.tag} must be older than {releases[-1].tag} above it"
            )
        if releases and release.day > releases[-1].day:
            raise ChangelogError(
                f"line {number}: {release.tag} must not be dated after {releases[-1].tag}"
            )
        releases.append(release)
    return Changelog("\n".join(sections[0][2]).strip(), releases)


def today() -> date:
    return datetime.now(TIMEZONE).date()


def next_name(day: date, releases: list[Release]) -> str:
    """The day's first free version: 2026.12.20, then 2026.12.20.2."""
    base = f"{day.year}.{day.month:02}.{day.day:02}"
    taken = {release.name for release in releases}
    name, count = base, 1
    while name in taken:
        count += 1
        name = f"{base}.{count}"
    return name


def cut(text: str, name: str, day: date) -> str:
    """The changelog with Unreleased turned into the version, under a new, empty Unreleased."""
    lines = text.splitlines()
    at = lines.index(UNRELEASED)
    lines[at : at + 1] = [UNRELEASED, "", f"## [{name}] - {day.isoformat()}"]
    return "\n".join(lines) + "\n"


def _run(*command: str, notes: str | None = None) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            list(command), cwd=schema.REPO, input=notes, capture_output=True, text=True
        )
    except FileNotFoundError:
        raise CommandError(f"{command[0]} is missing") from None


def _check(*command: str, notes: str | None = None) -> str:
    result = _run(*command, notes=notes)
    if result.returncode != 0:
        raise CommandError(f"{' '.join(command)} failed: {result.stderr.strip()}")
    return result.stdout.strip()


def published_notes() -> dict[str, str]:
    """The notes of each release on GitHub, by tag. Drafts don't count."""
    pages = json.loads(
        _check("gh", "api", "--paginate", "--slurp", "repos/{owner}/{repo}/releases")
    )
    return {
        found["tag_name"]: (found["body"] or "").replace("\r\n", "\n").strip()
        for page in pages
        for found in page
        if not found["draft"]
    }


def tagged(tag: str) -> bool:
    """Whether GitHub has the tag."""
    result = _run("gh", "api", f"repos/{{owner}}/{{repo}}/git/ref/tags/{tag}", "--silent")
    if result.returncode == 0:
        return True
    if "HTTP 404" in result.stderr:
        return False
    raise CommandError(f"gh api for the tag {tag} failed: {result.stderr.strip()}")


def unpublished(releases: list[Release], published: dict[str, str]) -> list[Release]:
    """The newest versions that GitHub has no release for, oldest first. Versions older than
    the newest published one count as published."""
    missing = []
    for release in releases:
        if release.tag in published:
            break
        missing.append(release)
    return missing[::-1]


def differences(releases: list[Release], published: dict[str, str]) -> dict[str, list[str]]:
    """The lines that differ between each version's notes in the changelog and on GitHub, by
    tag: `+ ` for a line only in the changelog, `- ` for a line only on GitHub."""
    found = {}
    for release in releases:
        notes = published.get(release.tag)
        if notes is not None and notes != release.notes:
            lines = difflib.ndiff(notes.splitlines(), release.notes.splitlines())
            found[release.tag] = [line for line in lines if line.startswith(("+ ", "- "))]
    return found


def on_main(path: Path) -> bool:
    """Whether the checkout is main as GitHub has it, with the changelog as committed. False if
    it's an older commit of main. Raises CommandError if it isn't main's, or the changelog has
    uncommitted changes."""
    _check("git", "fetch", "--quiet", "origin", "main")
    if _run("git", "diff", "--quiet", "HEAD", "--", str(path)).returncode != 0:
        raise CommandError(f"{path.name} has uncommitted changes")
    if _check("git", "rev-parse", "HEAD") == _check("git", "rev-parse", "FETCH_HEAD"):
        return True
    if _run("git", "merge-base", "--is-ancestor", "HEAD", "FETCH_HEAD").returncode == 0:
        return False
    raise CommandError("check out main as it is on GitHub first, or use --dry-run")


def main_changelog(path: Path) -> Changelog:
    """The changelog of main as fetched. Raises ChangelogError on a mistake in it."""
    text = _check("git", "show", f"FETCH_HEAD:{os.path.relpath(path, schema.REPO)}")
    try:
        return parse(text)
    except ChangelogError as error:
        raise ChangelogError(f"on main, {error}") from None


def released_since(changelog: Changelog, main: Changelog) -> Release | None:
    """The version on main that has what an older commit's changelog lists under Unreleased:
    the oldest version the commit doesn't have. None if main hasn't released them yet."""
    known = {release.name for release in changelog.releases}
    since = [release for release in main.releases if release.name not in known]
    return since[-1] if since else None


def commit(path: Path, release: Release) -> bool:
    """Turns Unreleased into the release, commits the changelog and pushes it to main.
    Returns False, with the commit undone, if main has moved on."""
    text = cut(path.read_text(encoding="utf-8"), release.name, release.day)
    path.write_text(text, encoding="utf-8")
    _check("git", "commit", "--quiet", "-m", f"Release {release.name}", "--", str(path))
    push = _run("git", "push", "origin", "HEAD:refs/heads/main")
    if push.returncode == 0:
        return True
    if "[rejected]" in push.stderr:
        _check("git", "reset", "--quiet", "--keep", "HEAD~1")
        return False
    raise CommandError(f"git push failed: {push.stderr.strip()}")


def tell_workflow(release: Release) -> None:
    """Gives the version to the workflow, if this runs in one, for the app's build. Called once
    the version is published, so that the app never links to a release that isn't there."""
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a", encoding="utf-8") as file:
            file.write(f"version={release.name}\n")


def publish(release: Release, head: str | None) -> None:
    """Publishes the release, with a new tag on head. Without a head, says what it would do."""
    if tagged(release.tag):
        where = f"the existing tag {release.tag}"
    else:
        where = f"a new tag on {head or 'the head of main'}"
    if head is None:
        print(f"pg release: would publish {release.tag} on {where}")
        return
    create = ["release", "create", release.tag, "--title", release.tag, "--notes-file", "-"]
    url = _check("gh", *create, "--target", head, notes=release.notes)
    print(f"pg release: published {url}, on {where}")


def run(args: argparse.Namespace) -> int:
    path: Path = args.changelog
    try:
        changelog = parse(path.read_text(encoding="utf-8"))
    except ChangelogError as error:
        print(f"pg release: {path.name}, {error}")
        return 1
    try:
        behind = not args.dry_run and not on_main(path)
        # On an older commit, main's changelog has the versions released since.
        main = main_changelog(path) if behind else changelog
        published = published_notes()
        if changed := differences(main.releases, published):
            for tag, lines in changed.items():
                print(f"pg release: {path.name}, {tag} differs from its release on GitHub:")
                print("\n".join(f"  {line}" for line in lines))
            print(
                "pg release: + is only in the changelog, - only on GitHub. A line that merged "
                "into a released version belongs under Unreleased. A correction needs the same "
                "edit in both places."
            )
            return 1
        missing = unpublished(main.releases, published)
        # The version that has this commit's changes.
        version = None
        if not changelog.has_changes:
            print("pg release: Unreleased lists no changes, so there is nothing new to release")
        elif behind:
            version = released_since(changelog, main)
            if version:
                print(f"pg release: main has released this commit's changes as {version.name}")
            else:
                print(f"pg release: {MOVED_ON}")
        else:
            day = today()
            version = Release(next_name(day, changelog.releases), day, changelog.unreleased)
            verb = "would release" if args.dry_run else "releasing"
            print(f"pg release: {verb} {version.name}, with these notes:\n")
            print(version.notes, end="\n\n", flush=True)
            if not args.dry_run and not commit(path, version):
                print(f"pg release: {MOVED_ON}")
                return 0
            # Published last, so that GitHub marks it as the latest release.
            missing.append(version)
        head = (
            None if args.dry_run else _check("git", "rev-parse", "FETCH_HEAD" if behind else "HEAD")
        )
        for release in missing:
            publish(release, head)
        if version and not args.dry_run:
            tell_workflow(version)
    except ChangelogError as error:
        print(f"pg release: {path.name}, {error}")
        return 1
    except CommandError as error:
        print(f"pg release: {error}")
        return 1
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "release",
        help="release the changes listed under Unreleased in CHANGELOG.md",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--changelog", type=Path, default=CHANGELOG, help="the changelog (default: %(default)s)"
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="only check the changelog and show the release"
    )
    parser.set_defaults(run=run)
