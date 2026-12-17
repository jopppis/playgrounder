"""`pg apply-changes FILE`: merge a changes file from the app into data/playgrounds.parquet,
and its changes to review links into data/reviews.parquet.

Users export their edits from the app as a changes file and attach it to a GitHub issue.
docs/data.md describes the file. This applies each change to the master data:

- An update or a delete applies only while the playground is still at the edit's baseRev.
  Otherwise the playground changed after the user saw it, and the change is listed as a
  conflict and not applied.
- An add keeps the id the browser gave it. A feature without an id gets the next one after the
  highest below 1,000,000,000, so a file written by hand can add a playground too.
- Each change raises the playground's rev and sets updated_at. The fields its patch sets go
  into manual_fields, so OSM sync leaves them alone.
- A name is tidied as every stored name is (schema.tidy_name), so it can't hold escape codes
  that would change the lines the dry run prints.
- `reviews` lists the links to reviews on other sites that the edit adds and removes, on the
  review sites only. A review it adds is paired with the playground by hand, and moves from
  another playground if it was on one. A review it removes is unlinked by hand, so pg
  reviews-sync doesn't link it again, unless it is on another playground by now. Links the edit
  doesn't name stay, as review links don't raise the playground's rev: pg reviews-sync may have
  added one after the user saw the playground.

Nothing is written unless the result passes `pg validate`. --dry-run only prints the changes.
The command exits with status 1 when it refused any change.
"""

import argparse
import json
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pgtools import schema, validate
from pgtools.schema import Playground, Review

FORMAT = "playgrounder-changes"
# Version 2 added reviews to the patch.
VERSION = 2
OPS = ("add", "update", "delete")


class ChangesError(ValueError):
    """The file is not a changes file this version can apply."""


@dataclass(frozen=True)
class Change:
    # None for an add that takes the next id in sequence.
    id: int | None
    op: str
    base_rev: int
    # The fields to set, named as the columns. geometry is (lon, lat).
    patch: dict[str, Any]


@dataclass
class Outcome:
    # All rows after the changes, sorted by id.
    rows: list[Playground] = field(default_factory=list)
    # All review links after the changes, sorted by url.
    reviews: list[Review] = field(default_factory=list)
    # One text per applied change: a heading line, then a line per field.
    applied: list[str] = field(default_factory=list)
    refused: list[str] = field(default_factory=list)
    counts: Counter[str] = field(default_factory=Counter)


def read_changes(text: str) -> list[Change]:
    """The changes in a changes file. Raises ChangesError for anything it can't apply."""
    try:
        data = json.loads(text)
    except json.JSONDecodeError as error:
        raise ChangesError(f"the file is not JSON: {error}") from None
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise ChangesError("the file is not a Leikkipuistokartta changes file")
    version = data.get("version")
    if not _is_int(version) or version < 1:
        raise ChangesError(f"the file has no valid version: {version!r}")
    if version > VERSION:
        raise ChangesError(
            f"the file is version {version}, and this pg reads version {VERSION}; update pg"
        )
    features = data.get("features")
    if not isinstance(features, list):
        raise ChangesError("the file has no list of features")
    changes = [_change(i + 1, feature) for i, feature in enumerate(features)]
    for id_, count in Counter(c.id for c in changes if c.id is not None).items():
        if count > 1:
            raise ChangesError(f"playground {id_} has {count} changes; a file has one at most")
    return changes


def _change(number: int, feature: Any) -> Change:
    where = f"feature {number}"
    if not isinstance(feature, dict) or feature.get("type") != "Feature":
        raise ChangesError(f"{where} is not a GeoJSON feature")
    id_ = feature.get("id")
    if id_ is not None and not (_is_int(id_) and id_ > 0):
        raise ChangesError(f"{where}: the id must be a positive integer, not {id_!r}")
    if id_ is not None:
        where = f"playground {id_}"
    properties = feature.get("properties")
    if not isinstance(properties, dict):
        raise ChangesError(f"{where} has no properties")
    op = properties.get("op")
    if op not in OPS:
        raise ChangesError(f"{where}: unknown op {op!r}")
    base_rev = properties.get("baseRev")
    if not (_is_int(base_rev) and base_rev >= 0):
        raise ChangesError(f"{where}: baseRev must be an integer of 0 or more, not {base_rev!r}")
    raw = properties.get("patch")
    if not isinstance(raw, dict):
        raise ChangesError(f"{where} has no patch")
    point = _point(feature.get("geometry"), where)
    patch = {key: _patch_value(key, value, point, where) for key, value in raw.items()}

    if op == "add":
        if id_ is not None and id_ < schema.BROWSER_ID_START:
            raise ChangesError(
                f"{where}: an added playground's id is {schema.BROWSER_ID_START:,} or more,"
                " or left out to take the next one"
            )
        if base_rev != 0:
            raise ChangesError(f"{where}: an add has baseRev 0")
        if "geometry" not in patch:
            raise ChangesError(f"{where}: an add sets the geometry")
    elif id_ is None:
        raise ChangesError(f"{where}: an {op} needs the playground's id")
    elif op == "update" and not patch:
        raise ChangesError(f"{where}: the update changes nothing")
    elif op == "delete" and patch:
        raise ChangesError(f"{where}: a delete sets no fields")
    return Change(id_, op, base_rev, patch)


def _patch_value(key: str, value: Any, point: tuple[float, float], where: str) -> Any:
    if key == "geometry":
        if _point(value, where) != point:
            raise ChangesError(f"{where}: the patch's geometry is not the feature's")
        return point
    if key == "name" and (value is None or isinstance(value, str)):
        # Anyone can send a file, and the dry run prints the name.
        return schema.tidy_name(value)
    if key == "supervised" and (value is None or isinstance(value, bool)):
        return value
    if key == "reviews" and isinstance(value, dict) and set(value) <= {"add", "remove"}:
        add = _review_links(value.get("add", []), where)
        remove = _review_links(value.get("remove", []), where)
        if not add and not remove:
            raise ChangesError(f"{where}: reviews adds and removes no links")
        if both := add.keys() & remove.keys():
            raise ChangesError(f"{where}: reviews adds and removes {min(both)}")
        return add, remove
    if key not in (*schema.MANUAL_FIELDS, "reviews"):
        raise ChangesError(f"{where}: unknown field {key!r} in the patch")
    raise ChangesError(f"{where}: {key} can't be {value!r}")


def _review_links(value: Any, where: str) -> dict[str, str]:
    """The review links in a list of addresses, as stored, by url to site."""
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise ChangesError(f"{where}: reviews adds and removes lists of addresses")
    links = {}
    for text in value:
        link = schema.review_url(text)
        if link is None:
            sites = ", ".join(schema.REVIEW_SITES.values())
            raise ChangesError(f"{where}: {text!r} is not a page on {sites}")
        links[link[0]] = link[1]
    return links


def _point(geometry: Any, where: str) -> tuple[float, float]:
    coordinates = geometry.get("coordinates") if isinstance(geometry, dict) else None
    if (
        not isinstance(geometry, dict)
        or geometry.get("type") != "Point"
        or not isinstance(coordinates, list)
        or len(coordinates) != 2
        or not all(isinstance(c, int | float) and not isinstance(c, bool) for c in coordinates)
    ):
        raise ChangesError(f"{where}: the geometry must be a GeoJSON Point")
    return float(coordinates[0]), float(coordinates[1])


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def apply(
    rows: list[Playground], changes: list[Change], now: datetime, reviews: list[Review] = ()
) -> Outcome:
    """The rows and review links with the changes applied, and what was applied and refused.
    Rows and links are copied."""
    by_id = {r.id: r for r in rows}
    links = {r.url: r for r in reviews}
    next_id = max((r.id for r in rows if r.id < schema.BROWSER_ID_START), default=0) + 1
    outcome = Outcome()
    for change in changes:
        if change.op == "add":
            id_ = change.id
            if id_ is None:
                id_, next_id = next_id, next_id + 1
            elif id_ in by_id:
                outcome.refused.append(
                    f"add {id_}: the id is already in the data. Was the file applied before?"
                )
                continue
            new = _added(id_, change.patch, now)
            outcome.applied.append(
                _describe(change.op, None, new) + _relink(links, id_, change.patch)
            )
        else:
            # read_changes gives every update and delete an id.
            old = by_id.get(change.id) if change.id is not None else None
            problem = _conflict(change, old)
            if old is None or problem:
                outcome.refused.append(f"{change.op} {change.id}: {problem}")
                continue
            new = _changed(old, change, now)
            outcome.applied.append(
                _describe(change.op, old, new) + _relink(links, new.id, change.patch)
            )
        by_id[new.id] = new
        outcome.counts[change.op] += 1
    outcome.rows = sorted(by_id.values(), key=lambda r: r.id)
    outcome.reviews = sorted(links.values(), key=lambda r: r.url)
    return outcome


def _relink(links: dict[str, Review], id_: int, patch: dict[str, Any]) -> str:
    """Adds and removes the playground's review links as the patch says, and describes the
    change as lines for the dry run, or "" when the patch has no reviews."""
    if "reviews" not in patch:
        return ""
    add, remove = patch["reviews"]
    lines = []
    for url, site in sorted(add.items()):
        old = links.get(url)
        if old is not None and old.playground_id == id_:
            # Paired by hand from now on, so that pg reviews-sync keeps it.
            links[url] = replace(old, manual=True)
            continue
        moved = f" (from playground {old.playground_id})" if old and old.playground_id else ""
        links[url] = Review(url, site, id_, old.title if old else None, manual=True)
        lines.append(f"    reviews: + {url}{moved}")
    for url in sorted(remove):
        old = links.get(url)
        if old is not None and old.playground_id == id_:
            links[url] = replace(old, playground_id=None, manual=True)
            lines.append(f"    reviews: - {url}")
    return "".join(f"\n{line}" for line in lines)


def _conflict(change: Change, old: Playground | None) -> str:
    if old is None:
        return "there is no playground with this id"
    if old.status == "excluded":
        return "the playground is excluded: private, for customers, indoors or with a fee"
    if not old.active:
        return "the playground has been deleted"
    if old.rev != change.base_rev:
        started = change.base_rev
        return f"the edit started from rev {started}, but the playground is at rev {old.rev}"
    return ""


def _added(id_: int, patch: dict[str, Any], now: datetime) -> Playground:
    lon, lat = patch["geometry"]
    return Playground(
        id=id_,
        lon=lon,
        lat=lat,
        name=patch.get("name"),
        source="manual",
        source_ref=None,
        updated_at=now,
        supervised=patch.get("supervised"),
        manual_fields=sorted(set(patch) & set(schema.MANUAL_FIELDS)),
    )


def _changed(old: Playground, change: Change, now: datetime) -> Playground:
    patch = change.patch
    fields: dict[str, Any] = {k: patch[k] for k in ("name", "supervised") if k in patch}
    if "geometry" in patch:
        fields["lon"], fields["lat"] = patch["geometry"]
    if change.op == "delete":
        fields["status"] = "deleted"
    return replace(
        old,
        **fields,
        manual_fields=sorted(set(old.manual_fields) | (set(patch) & set(schema.MANUAL_FIELDS))),
        rev=old.rev + 1,
        updated_at=now,
    )


def _describe(op: str, old: Playground | None, new: Playground) -> str:
    name = f" {schema.quote(new.name)}" if new.name else ""
    if old is None:
        lines = [f"add {new.id}{name}"]
        lines += [f"    {f}: {_show(f, new)}" for f in schema.MANUAL_FIELDS if _set(f, new)]
        return "\n".join(lines)
    lines = [f"{op} {new.id}{name}: rev {old.rev} -> {new.rev}"]
    for f in schema.MANUAL_FIELDS:
        if _show(f, old) != _show(f, new):
            lines.append(f"    {f}: {_show(f, old)} -> {_show(f, new)}")
    return "\n".join(lines)


def _set(field_name: str, row: Playground) -> bool:
    return field_name == "geometry" or getattr(row, field_name) is not None


def _show(field_name: str, row: Playground) -> str:
    if field_name == "geometry":
        return f"{row.lon}, {row.lat}"
    value = getattr(row, field_name)
    if value is None:
        return "none" if field_name != "supervised" else "unknown"
    if isinstance(value, bool):
        return "yes" if value else "no"
    return schema.quote(value)


def run(args: argparse.Namespace) -> int:
    data: Path = args.data
    try:
        changes = read_changes(Path(args.file).read_text(encoding="utf-8"))
        municipalities = schema.read_municipalities(data / schema.MUNICIPALITIES)
        rows = schema.read_playgrounds(data / schema.PLAYGROUNDS)
        reviews = schema.read_reviews(data / schema.REVIEWS)
    except (ChangesError, schema.DataError, OSError, UnicodeDecodeError) as error:
        print(f"pg apply-changes: {error}")
        return 1

    outcome = apply(rows, changes, datetime.now(UTC), reviews)
    for text in outcome.applied:
        print(text)
    if outcome.refused:
        print(f"\nNot applied ({len(outcome.refused)}):")
        for text in outcome.refused:
            print(f"  {text}")
    counts = outcome.counts
    print(
        f"\n{len(outcome.applied)} of {len(changes)} changes apply: {counts['add']} added,"
        f" {counts['update']} updated, {counts['delete']} deleted."
    )

    problems = validate.check_playgrounds(outcome.rows, municipalities)
    problems += validate.check_reviews(outcome.reviews, outcome.rows)
    if problems:
        print("\nThe result would not pass pg validate, so nothing was written:")
        for problem in problems:
            print(f"  {problem}")
        print("Leave the changes that cause these out of the file, and run this again.")
        return 1
    if args.dry_run:
        print("Dry run: nothing was written.")
    elif outcome.applied:
        schema.write_playgrounds(outcome.rows, data / schema.PLAYGROUNDS)
        print(f"Wrote {data / schema.PLAYGROUNDS}.")
        if outcome.reviews != reviews:
            schema.write_reviews(outcome.reviews, data / schema.REVIEWS)
            print(f"Wrote {data / schema.REVIEWS}.")
    return 1 if outcome.refused else 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "apply-changes",
        help="merge a changes file from the app into the master data",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("file", type=Path, help="leikkipuistokartta-changes-YYYY-MM-DD.json")
    parser.add_argument("--dry-run", action="store_true", help="only print the changes")
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.set_defaults(run=run)
