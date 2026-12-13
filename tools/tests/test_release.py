import argparse
import json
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

## [2026.12.20.2] - 2026-12-20

### Fixed

- A fix.

## [2026.12.20] - 2026-12-20

### Added

- A feature.

## [1.0.0] - 2026-12-11

A rewrite.

### Changed

- Everything.
"""

DAY = date(2026, 12, 21)
NOTES = {r.tag: r.notes for r in release.parse(CHANGELOG).releases}


def test_parse_reads_unreleased_and_the_versions_newest_first():
    changelog = release.parse(CHANGELOG)
    assert changelog.unreleased == "### Added\n\n- Something new."
    assert changelog.has_changes
    assert [(r.tag, r.day) for r in changelog.releases] == [
        ("v2026.12.20.2", date(2026, 12, 20)),
        ("v2026.12.20", date(2026, 12, 20)),
        ("v1.0.0", date(2026, 12, 11)),
    ]
    assert changelog.releases[0].notes == "### Fixed\n\n- A fix."
    assert changelog.releases[2].notes == "A rewrite.\n\n### Changed\n\n- Everything."


@pytest.mark.parametrize("unreleased", ["", "### Added\n\n### Fixed\n"])
def test_unreleased_with_no_entries_has_no_changes(unreleased):
    changelog = release.parse(f"# Changelog\n\n## [Unreleased]\n\n{unreleased}")
    assert not changelog.has_changes
    assert changelog.releases == []


def test_the_repos_changelog_parses():
    release.parse(release.CHANGELOG.read_text(encoding="utf-8"))


@pytest.mark.parametrize(
    ("text", "error"),
    [
        ("# Changelog\n", "the first section must be ## [Unreleased]"),
        ("## [1.0.0] - 2026-12-11\n\n- A.\n", "the first section must be ## [Unreleased]"),
        ("## [Unreleased]\n\n## 2026.12.20\n\n- A.\n", "line 3: '## 2026.12.20' must read"),
        ("## [Unreleased]\n\n## [2026.12.20] - 2026-13-01\n\n- A.\n", "line 3: '## [2026.12"),
        ("## [Unreleased]\n\n## [Unreleased]\n\n- A.\n", "line 3: '## [Unreleased]' must"),
        ("## [Unreleased]\n\n## [1.0.0] - 2026-12-11\n\n", "line 3: v1.0.0 has no notes"),
        ("## [Unreleased]\n\n### Improved\n", "line 3: '### Improved' must be one of"),
        (
            "## [Unreleased]\n\n## [1.0.0] - 2026-12-11\n\n- A.\n\n"
            "## [2026.12.10] - 2026-12-10\n\n- B.\n",
            "line 7: v2026.12.10 must be older than v1.0.0 above it",
        ),
        (
            "## [Unreleased]\n\n## [2026.12.20] - 2026-12-11\n\n- A.\n\n"
            "## [1.0.0] - 2026-12-12\n\n- B.\n",
            "line 7: v1.0.0 must not be dated after v2026.12.20",
        ),
    ],
)
def test_parse_refuses_mistakes(text, error):
    with pytest.raises(release.ChangelogError, match=re.escape(error)):
        release.parse(text)


def test_next_name_is_the_day_then_a_count():
    releases = release.parse(CHANGELOG).releases
    assert release.next_name(DAY, releases) == "2026.12.21"
    assert release.next_name(date(2026, 12, 20), releases) == "2026.12.20.3"
    assert release.next_name(date(2027, 1, 5), []) == "2027.01.05"


def test_cut_turns_unreleased_into_the_version():
    changelog = release.parse(release.cut(CHANGELOG, "2026.12.21", DAY))
    assert not changelog.has_changes
    assert changelog.releases[0] == release.Release(
        "2026.12.21", DAY, "### Added\n\n- Something new."
    )
    assert len(changelog.releases) == 4


class Fake:
    """Answers the git and gh commands `pg release` runs, and records them."""

    def __init__(
        self,
        releases=(),
        edited=(),
        tags=(),
        behind=False,
        diverged=False,
        dirty=False,
        rejected=False,
        fail=None,
        refused=False,
        main=CHANGELOG,
    ):
        # The releases on GitHub, with the changelog's notes, or the edited ones.
        self.releases = {tag: NOTES[tag] for tag in releases} | dict(edited)
        # The changelog on main as GitHub has it, which differs only when behind.
        self.main = main
        self.tags = set(tags)
        self.head = "abc123"
        # Behind: main has moved on from this commit. Diverged: this commit isn't main's.
        self.github_head = "fff999" if behind or diverged else "abc123"
        self.behind = behind
        self.dirty = dirty
        self.rejected = rejected
        self.fail = fail
        # Refused: gh release create fails.
        self.refused = refused
        self.calls: list[tuple[list[str], str | None]] = []

    def __call__(self, command, *, input=None, **kw):
        self.calls.append((command, input))
        tool, args = command[0], command[1:]

        def answer(code=0, out="", err=""):
            return subprocess.CompletedProcess(command, code, out, err)

        if tool == "git":
            match args[0]:
                case "fetch":
                    return answer()
                case "rev-parse":
                    return answer(out=self.github_head if args[1] == "FETCH_HEAD" else self.head)
                case "diff":
                    return answer(1 if self.dirty else 0)
                case "merge-base":
                    return answer(0 if self.behind else 1)
                case "show":
                    return answer(out=self.main)
                case "commit":
                    self.head = "def456"
                    return answer()
                case "push":
                    if self.rejected:
                        return answer(1, err=" ! [rejected]  HEAD -> main (fetch first)")
                    return answer()
                case "reset":
                    self.head = "abc123"
                    return answer()
        if self.fail:
            return answer(1, err=self.fail)
        if args[:3] == ["api", "--paginate", "--slurp"]:
            page = [{"tag_name": t, "body": b, "draft": False} for t, b in self.releases.items()]
            # A second page, with a draft, which doesn't count.
            draft = {"tag_name": "v2026.12.20.2", "body": "Draft.", "draft": True}
            return answer(out=json.dumps([page, [draft]]))
        if args[0] == "api":
            tag = args[1].rsplit("/", 1)[1]
            return answer() if tag in self.tags else answer(1, err="gh: Not Found (HTTP 404)")
        if args[:2] == ["release", "create"]:
            if self.refused:
                return answer(1, err="HTTP 502: Bad Gateway")
            self.releases[args[2]] = input
            return answer(out=f"https://github.com/o/r/releases/tag/{args[2]}\n")
        raise AssertionError(command)

    def ran(self, *start):
        return [(c, i) for c, i in self.calls if c[: len(start)] == list(start)]

    def created(self):
        """Each release created: its tag, the target of a new tag, and the notes."""
        return [(c[3], c[-1], i) for c, i in self.ran("gh", "release", "create")]


@pytest.fixture(autouse=True)
def no_github_output(monkeypatch):
    """Keeps the tests from writing to the GITHUB_OUTPUT of the CI job that runs them."""
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)


@pytest.fixture
def changelog(tmp_path, monkeypatch):
    monkeypatch.setattr(release, "today", lambda: DAY)
    path = tmp_path / "CHANGELOG.md"
    path.write_text(CHANGELOG)
    return path


@pytest.fixture
def fake(monkeypatch):
    def install(**kw):
        commands = Fake(**kw)
        monkeypatch.setattr(subprocess, "run", commands)
        return commands

    return install


def run(changelog, dry_run=False):
    return release.run(argparse.Namespace(changelog=changelog, dry_run=dry_run))


PUBLISHED = {"v2026.12.20.2", "v2026.12.20", "v1.0.0"}
NOTHING_NEW = CHANGELOG.replace("### Added\n\n- Something new.\n\n", "", 1)


def test_release_commits_unreleased_as_a_version_and_publishes_it(changelog, fake, capsys, output):
    commands = fake(releases=PUBLISHED)
    assert run(changelog) == 0
    assert output.read_text() == "version=2026.12.21\n"

    assert release.parse(changelog.read_text()).releases[0].name == "2026.12.21"
    commit = ["-m", "Release 2026.12.21", "--", str(changelog)]
    assert commands.ran("git", "commit")[0][0][-4:] == commit
    assert commands.ran("git", "push")[0][0][-2:] == ["origin", "HEAD:refs/heads/main"]
    assert commands.created() == [("v2026.12.21", "def456", "### Added\n\n- Something new.")]
    out = capsys.readouterr().out
    assert "releasing 2026.12.21, with these notes:\n\n### Added\n\n- Something new." in out
    assert (
        "published https://github.com/o/r/releases/tag/v2026.12.21, on a new tag on def456" in out
    )


def test_release_publishes_older_unpublished_versions_first(changelog, fake, capsys):
    commands = fake(releases={"v1.0.0"}, tags={"v2026.12.20"})
    assert run(changelog) == 0
    assert [(tag, target) for tag, target, _ in commands.created()] == [
        ("v2026.12.20", "def456"),
        ("v2026.12.20.2", "def456"),
        ("v2026.12.21", "def456"),
    ]
    assert "on the existing tag v2026.12.20" in capsys.readouterr().out


def test_release_publishes_a_committed_version_that_github_lacks(changelog, fake):
    changelog.write_text(NOTHING_NEW)
    commands = fake(releases={"v2026.12.20", "v1.0.0"})
    assert run(changelog) == 0
    assert commands.ran("git", "commit") == []
    assert [(tag, target) for tag, target, _ in commands.created()] == [("v2026.12.20.2", "abc123")]


def test_release_does_nothing_when_unreleased_is_empty(changelog, fake, capsys, output):
    changelog.write_text(NOTHING_NEW)
    commands = fake(releases=PUBLISHED)
    assert run(changelog) == 0
    assert not output.exists()
    assert commands.ran("git", "commit") == []
    assert commands.created() == []
    assert "Unreleased lists no changes" in capsys.readouterr().out


@pytest.mark.parametrize("dry_run", [False, True])
def test_release_refuses_a_released_version_that_differs_from_github(
    changelog, fake, capsys, dry_run
):
    # A pull request that started before the release of 2026.12.20.2 adds a line to its
    # Fixed, and merges with no conflict.
    changelog.write_text(CHANGELOG.replace("- A fix.\n", "- A fix.\n- Another fix.\n"))
    commands = fake(releases=PUBLISHED)
    assert run(changelog, dry_run=dry_run) == 1
    assert commands.ran("git", "commit") == []
    assert commands.created() == []
    out = capsys.readouterr().out
    assert "v2026.12.20.2 differs from its release on GitHub:\n  + - Another fix.\n" in out
    assert "belongs under Unreleased" in out


def test_release_reads_notes_edited_on_github_with_crlf_as_the_same(changelog, fake):
    edited = {"v2026.12.20.2": NOTES["v2026.12.20.2"].replace("\n", "\r\n") + "\r\n"}
    commands = fake(releases={"v2026.12.20", "v1.0.0"}, edited=edited)
    assert run(changelog) == 0
    assert [tag for tag, _, _ in commands.created()] == ["v2026.12.21"]


def test_release_stops_when_main_has_moved_on(changelog, fake, capsys):
    commands = fake(releases=PUBLISHED, rejected=True)
    assert run(changelog) == 0
    assert commands.ran("git", "reset") == [(["git", "reset", "--quiet", "--keep", "HEAD~1"], None)]
    assert commands.created() == []
    assert "main has moved on past this commit" in capsys.readouterr().out


@pytest.fixture
def output(tmp_path, monkeypatch):
    """The file the workflow reads the version from."""
    path = tmp_path / "github-output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(path))
    return path


# main after the release of what CHANGELOG lists under Unreleased, then of another change.
RELEASED = release.cut(CHANGELOG, "2026.12.21", DAY)
RELEASED_TWICE = release.cut(
    RELEASED.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Fixed\n\n- Later.\n", 1),
    "2026.12.21.2",
    DAY,
)
NEW = "### Added\n\n- Something new."


def test_release_on_an_older_commit_leaves_its_changes_to_the_newer_push(
    changelog, fake, capsys, output
):
    commands = fake(releases=PUBLISHED, behind=True)
    assert run(changelog) == 0
    assert not output.exists()
    assert commands.ran("git", "commit") == []
    assert commands.created() == []
    assert changelog.read_text() == CHANGELOG
    assert "main has moved on past this commit, and lists its changes" in capsys.readouterr().out


@pytest.mark.parametrize("main", [RELEASED, RELEASED_TWICE])
def test_release_on_an_older_commit_gives_the_version_main_released_its_changes_as(
    changelog, fake, capsys, output, main
):
    edited = {"v2026.12.21": NEW, "v2026.12.21.2": "### Fixed\n\n- Later."}
    commands = fake(releases=PUBLISHED, edited=edited, behind=True, main=main)
    assert run(changelog) == 0
    assert output.read_text() == "version=2026.12.21\n"
    assert commands.ran("git", "commit") == []
    assert commands.created() == []
    assert changelog.read_text() == CHANGELOG
    assert "main has released this commit's changes as 2026.12.21" in capsys.readouterr().out


def test_release_on_an_older_commit_publishes_what_main_released_and_github_lacks(
    changelog, fake, output
):
    # A run pushed the release's commit, then failed to publish it, and is run again.
    commands = fake(releases=PUBLISHED, behind=True, main=RELEASED)
    assert run(changelog) == 0
    assert commands.created() == [("v2026.12.21", "fff999", NEW)]
    assert output.read_text() == "version=2026.12.21\n"


def test_release_on_an_older_commit_checks_mains_versions_against_github(
    changelog, fake, capsys, output
):
    main = RELEASED.replace("- A fix.\n", "- A fix.\n- Another fix.\n")
    commands = fake(releases=PUBLISHED, behind=True, main=main)
    assert run(changelog) == 1
    assert not output.exists()
    assert commands.created() == []
    assert "v2026.12.20.2 differs from its release on GitHub" in capsys.readouterr().out


def test_release_gives_no_version_until_it_is_published(changelog, fake, capsys, output):
    commands = fake(releases=PUBLISHED, refused=True)
    assert run(changelog) == 1
    assert commands.ran("git", "push") != []
    assert not output.exists()
    assert "HTTP 502: Bad Gateway" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("state", "error"),
    [
        ({"diverged": True}, "check out main as it is on GitHub first"),
        ({"dirty": True}, "CHANGELOG.md has uncommitted changes"),
    ],
)
def test_release_runs_only_on_main_as_github_has_it(changelog, fake, capsys, state, error):
    commands = fake(**state)
    assert run(changelog) == 1
    assert commands.ran("git", "commit") == []
    assert changelog.read_text() == CHANGELOG
    assert error in capsys.readouterr().out


def test_dry_run_shows_the_release_and_changes_nothing(changelog, fake, capsys):
    commands = fake(releases={"v2026.12.20", "v1.0.0"})
    assert run(changelog, dry_run=True) == 0
    assert commands.ran("git") == []
    assert commands.created() == []
    assert changelog.read_text() == CHANGELOG
    out = capsys.readouterr().out
    assert "would release 2026.12.21, with these notes:\n\n### Added\n\n- Something new." in out
    assert "would publish v2026.12.20.2 on a new tag on the head of main" in out
    assert "would publish v2026.12.21 on a new tag on the head of main" in out


def test_release_refuses_a_broken_changelog(changelog, fake, capsys):
    changelog.write_text("# Changelog\n")
    commands = fake()
    assert run(changelog) == 1
    assert commands.calls == []
    assert "CHANGELOG.md, the first section must be" in capsys.readouterr().out


def test_release_stops_when_gh_fails(changelog, fake, capsys):
    commands = fake(fail="HTTP 401: Bad credentials")
    assert run(changelog) == 1
    assert commands.ran("git", "commit") == []
    assert "failed: HTTP 401: Bad credentials" in capsys.readouterr().out


def test_release_says_when_a_command_is_missing(changelog, monkeypatch, capsys):
    def missing(command, **kw):
        raise FileNotFoundError(command[0])

    monkeypatch.setattr(subprocess, "run", missing)
    assert run(changelog) == 1
    assert "git is missing" in capsys.readouterr().out
