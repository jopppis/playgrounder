import argparse
import re
import subprocess
from datetime import date

import pytest

from pgtools import release

CHANGELOG = """\
# Changelog

Intro.

## [Unreleased]

### Added

- Something new.

## [1.1.0] - 2026-12-20

### Fixed

- A fix.

## [1.0.0] - 2026-12-11

A rewrite.

### Changed

- Everything.
"""


def test_parse_reads_the_versions_newest_first():
    releases = release.parse(CHANGELOG)
    assert [(r.tag, r.day) for r in releases] == [
        ("v1.1.0", date(2026, 12, 20)),
        ("v1.0.0", date(2026, 12, 11)),
    ]
    assert releases[0].notes == "### Fixed\n\n- A fix."
    assert releases[1].notes == "A rewrite.\n\n### Changed\n\n- Everything."


def test_parse_takes_a_changelog_with_nothing_released():
    assert release.parse("# Changelog\n\n## [Unreleased]\n") == []


def test_the_repos_changelog_parses():
    assert release.parse(release.CHANGELOG.read_text(encoding="utf-8"))


@pytest.mark.parametrize(
    ("text", "error"),
    [
        ("# Changelog\n", "the first section must be ## [Unreleased]"),
        ("## [1.0.0] - 2026-12-11\n\n- A.\n", "the first section must be ## [Unreleased]"),
        ("## [Unreleased]\n\n## 1.0.0\n\n- A.\n", "line 3: '## 1.0.0' must read"),
        ("## [Unreleased]\n\n## [1.0.0] - 2026-13-01\n\n- A.\n", "line 3: '## [1.0.0] - "),
        ("## [Unreleased]\n\n## [Unreleased]\n\n- A.\n", "line 3: '## [Unreleased]' must"),
        ("## [Unreleased]\n\n## [1.0.0] - 2026-12-11\n\n", "line 3: v1.0.0 has no notes"),
        ("## [Unreleased]\n\n### Improved\n", "line 3: '### Improved' must be one of"),
        (
            "## [Unreleased]\n\n## [1.0.0] - 2026-12-11\n\n- A.\n\n"
            "## [1.1.0] - 2026-12-10\n\n- B.\n",
            "line 7: v1.1.0 must be older than v1.0.0 above it",
        ),
        (
            "## [Unreleased]\n\n## [1.1.0] - 2026-12-11\n\n- A.\n\n"
            "## [1.0.0] - 2026-12-12\n\n- B.\n",
            "line 7: v1.0.0 must not be dated after v1.1.0",
        ),
    ],
)
def test_parse_refuses_mistakes(text, error):
    with pytest.raises(release.ChangelogError, match=re.escape(error)):
        release.parse(text)


class FakeGitHub:
    """Answers the gh commands `pg release` runs, and records them."""

    def __init__(self, releases=(), tags=(), fail=None):
        self.releases = set(releases)
        self.tags = set(tags)
        self.fail = fail
        self.calls: list[tuple[list[str], str | None]] = []

    def __call__(self, command, *, input=None, **kw):
        self.calls.append((command, input))
        args = command[1:]

        def answer(code, out="", err=""):
            return subprocess.CompletedProcess(command, code, out, err)

        if self.fail:
            return answer(1, err=self.fail)
        if args[:2] == ["release", "view"]:
            return answer(0) if args[2] in self.releases else answer(1, err="release not found")
        if args[0] == "api":
            tag = args[1].rsplit("/", 1)[1]
            return answer(0) if tag in self.tags else answer(1, err="gh: Not Found (HTTP 404)")
        if args[:2] == ["release", "create"]:
            self.releases.add(args[2])
            return answer(0, out=f"https://github.com/o/r/releases/tag/{args[2]}\n")
        raise AssertionError(command)

    def created(self):
        return [(c, i) for c, i in self.calls if c[1:3] == ["release", "create"]]


@pytest.fixture
def changelog(tmp_path):
    path = tmp_path / "CHANGELOG.md"
    path.write_text(CHANGELOG)
    return path


@pytest.fixture
def github(monkeypatch):
    def install(**kw):
        fake = FakeGitHub(**kw)
        monkeypatch.setattr(subprocess, "run", fake)
        return fake

    return install


def run(changelog, dry_run=False, target=None):
    return release.run(argparse.Namespace(changelog=changelog, dry_run=dry_run, target=target))


def test_release_publishes_the_newest_version_on_the_target(changelog, github, capsys):
    gh = github(releases={"v1.0.0"})
    assert run(changelog, target="abc123") == 0
    assert gh.created() == [
        (
            [
                "gh",
                *("release", "create", "v1.1.0", "--title", "v1.1.0", "--notes-file", "-"),
                *("--target", "abc123"),
            ],
            "### Fixed\n\n- A fix.",
        )
    ]
    out = capsys.readouterr().out
    assert "publishing v1.1.0, dated 2026-12-20, on a new tag on abc123" in out
    assert "published https://github.com/o/r/releases/tag/v1.1.0" in out


def test_release_uses_a_tag_that_exists(changelog, github, capsys):
    gh = github(tags={"v1.1.0"})
    assert run(changelog) == 0
    assert gh.created()[0][0][-2:] == ["--notes-file", "-"]
    assert "on the existing tag v1.1.0" in capsys.readouterr().out


def test_release_does_nothing_when_the_version_is_published(changelog, github, capsys):
    gh = github(releases={"v1.1.0"})
    assert run(changelog) == 0
    assert gh.created() == []
    assert "v1.1.0 is on GitHub already" in capsys.readouterr().out


def test_dry_run_shows_the_notes_and_publishes_nothing(changelog, github, capsys):
    gh = github()
    assert run(changelog, dry_run=True) == 0
    assert gh.created() == []
    out = capsys.readouterr().out
    assert "would publish v1.1.0, dated 2026-12-20, on a new tag on the head of main" in out
    assert "- A fix." in out


def test_release_with_nothing_released_publishes_nothing(changelog, github, capsys):
    changelog.write_text("# Changelog\n\n## [Unreleased]\n\n- Soon.\n")
    gh = github()
    assert run(changelog) == 0
    assert gh.calls == []
    assert "has no version yet" in capsys.readouterr().out


def test_release_refuses_a_broken_changelog(changelog, github, capsys):
    changelog.write_text("# Changelog\n")
    gh = github()
    assert run(changelog) == 1
    assert gh.calls == []
    assert "CHANGELOG.md, the first section must be" in capsys.readouterr().out


def test_release_stops_when_gh_fails(changelog, github, capsys):
    gh = github(fail="HTTP 401: Bad credentials")
    assert run(changelog) == 1
    assert gh.created() == []
    assert "failed: HTTP 401: Bad credentials" in capsys.readouterr().out


def test_release_says_when_gh_is_missing(changelog, monkeypatch, capsys):
    def missing(command, **kw):
        raise FileNotFoundError(command[0])

    monkeypatch.setattr(subprocess, "run", missing)
    assert run(changelog) == 1
    assert "gh is missing" in capsys.readouterr().out
