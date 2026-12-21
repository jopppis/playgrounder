"""`pg reviews-sync`: link the playgrounds in data/ to reviews of them on other sites.

Five sites review playgrounds: tampereenleikkipaikat.fi around Tampere,
turunseudunleikkipaikat.fi around Turku, pientenhelsinki.fi in Helsinki, and pientensuomi.fi
and sandis.co, where parents describe and review places for families all over Finland. Their
reviews and ratings are their own, so only the links are kept: the app shows them on a
playground's details. The command reads each site's list of reviews, then:

- keeps a link a person paired with --add, while the review is still on the site and the
  playground isn't a tombstone;
- links a review that has a point to the nearest active playground within 60 m of it, or,
  with none there, to the one within 200 m with the same name;
- links a review without a point, as on Pienten Helsinki, to the one active playground in
  the site's cities with the same name;
- leaves out the reviews of schools, daycare centres and the like, and lists the rest it
  can't link in the report, with the nearest playground, for --add.

A playground gets at most one link from each site. When two reviews on a site would link
the same playground, the nearer one does, and the other goes to the report.

It writes nothing if a site lists no reviews, or if more than 20% of a site's links would
go, because a broken page looks like that. --allow-removals lifts the limit.

It writes the report, report.md, and keeps what it read, entries.json, for --from.
docs/data.md describes the rules, and RUNBOOK.md, "Sync review links", the steps.
"""

import argparse
import html
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Callable, Iterable, Mapping
from dataclasses import asdict, dataclass, field, replace
from datetime import UTC, datetime
from pathlib import Path

import shapely

from pgtools import build, geo, osm, schema, validate
from pgtools.schema import Municipality, Playground, Review

OUT = schema.REPO / "build" / "reviews"
ENTRIES = "entries.json"
REPORT = "report.md"
USER_AGENT = "pg-reviews-sync"
# A review with a point links to the nearest playground this close.
MATCH_M = 60.0
# Or to the one with the same name this close.
NAME_M = 200.0
MAX_LOSS = 0.20
# For the report's links to the map.
MAP = "https://leikkipuistokartta.fi/"


class SyncError(RuntimeError):
    pass


@dataclass(frozen=True)
class Entry:
    """A review on a site. Pienten Helsinki's have no point."""

    site: str
    url: str
    title: str
    kind: str | None = None  # what the site says the place is, such as "Päiväkoti"
    lon: float | None = None
    lat: float | None = None


def _read(url: str, body: bytes | None = None) -> str:
    """A page, or with a body, the answer to a JSON POST."""
    headers = {"User-Agent": USER_AGENT}
    if body is not None:
        headers |= {"Content-Type": "application/json", "Accept": "application/json"}
    request = urllib.request.Request(url, data=body, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        raise SyncError(f"{url}: HTTP {error.code} {error.reason}") from None
    except (urllib.error.URLError, OSError, UnicodeDecodeError) as error:
        raise SyncError(f"{url}: {getattr(error, 'reason', error)}") from None


def _text(fragment: str) -> str:
    return schema.tidy_name(html.unescape(re.sub(r"<[^>]+>", "", fragment))) or ""


# Tampere and the municipalities around it. The front page lists every reviewed place, each
# an <article> with its type and a Google Maps link to its point.
TAMPERE = "https://tampereenleikkipaikat.fi/"
TAMPERE_ARTICLE = re.compile(r'<article class="leikkipaikka-list-item"(.*?)</article>', re.S)
TAMPERE_TITLE = re.compile(r'class="leikkipaikka-list-title">\s*<a href="([^"]+)"[^>]*>(.*?)</a>')
TAMPERE_KIND = re.compile(r'data-tyyppi="([^"]*)"')
TAMPERE_POINT = re.compile(r"daddr=(-?[0-9.]+),(-?[0-9.]+)")


def parse_tampere(page: str) -> list[Entry]:
    entries = []
    for article in TAMPERE_ARTICLE.findall(page):
        title = TAMPERE_TITLE.search(article)
        if title is None:
            continue
        kind = TAMPERE_KIND.search(article)
        point = TAMPERE_POINT.search(article)
        lat, lon = (float(point[1]), float(point[2])) if point else (None, None)
        entries.append(
            Entry(
                "tampereenleikkipaikat",
                html.unescape(title[1]),
                _text(title[2]),
                html.unescape(kind[1]) if kind else None,
                lon,
                lat,
            )
        )
    return entries


def fetch_tampere() -> list[Entry]:
    return parse_tampere(_read(TAMPERE))


# Turku and the municipalities around it. The list page has every place as JSON-LD, with
# its point. Only the reviewed ones have a page, and a url.
TURKU = "https://turunseudunleikkipaikat.fi/leikkipaikat/"
JSON_LD = re.compile(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
# "Hyrköistenpuiston leikkipaikka on leikkipuisto Turussa." gives "leikkipuisto".
TURKU_KIND = re.compile(r" on (.+) \S+\.?$")


def parse_turku(page: str) -> list[Entry]:
    entries = []
    for script in JSON_LD.findall(page):
        try:
            data = json.loads(script)
        except ValueError:
            continue
        if not isinstance(data, dict) or data.get("@type") != "ItemList":
            continue
        for element in data.get("itemListElement", []):
            item = element.get("item", {})
            url = item.get("url")
            if not url:
                continue
            point = item.get("geo") or {}
            kind = TURKU_KIND.search(item.get("description", ""))
            entries.append(
                Entry(
                    "turunseudunleikkipaikat",
                    url if url.endswith("/") else url + "/",
                    schema.tidy_name(item.get("name")) or "",
                    kind[1] if kind else None,
                    point.get("longitude"),
                    point.get("latitude"),
                )
            )
    return entries


def fetch_turku() -> list[Entry]:
    return parse_turku(_read(TURKU))


# Pienten Helsinki. Its category of playgrounds lists posts, a page at a time: reviews of
# playgrounds and other posts about them. Neither has a point.
HELSINKI = "https://www.pientenhelsinki.fi/categories/leikkipuistot-ja-leikkipaikat/"
HELSINKI_POST = re.compile(r'class="post-card__title">\s*<a href="([^"]+)"[^>]*>(.*?)</a>', re.S)
NEXT_PAGE = re.compile(r'<a href="([^"]+)"[^>]*\brel="next"')
MAX_PAGES = 30


def parse_helsinki(page: str, url: str) -> tuple[list[Entry], str | None]:
    """The posts on a page of the category, and the next page's address, if there is one."""
    entries = [
        Entry("pientenhelsinki", urllib.parse.urljoin(url, html.unescape(href)), _text(title))
        for href, title in HELSINKI_POST.findall(page)
    ]
    following = NEXT_PAGE.search(page)
    return entries, urllib.parse.urljoin(url, html.unescape(following[1])) if following else None


def fetch_helsinki() -> list[Entry]:
    entries: list[Entry] = []
    url: str | None = HELSINKI
    for _ in range(MAX_PAGES):
        if url is None:
            return entries
        found, url = parse_helsinki(_read(url), url)
        entries += found
    raise SyncError(f"{HELSINKI}: more than {MAX_PAGES} pages")


# Pienten Suomi, all over Finland. Its map's API lists every place at once, with its point and
# category, and the place's page is /kohde/<slug>.
PIENTEN_SUOMI = "https://pientensuomi.fi"
PIENTEN_SUOMI_PLACES = PIENTEN_SUOMI + "/api/destinations?map=1"


def parse_pientensuomi(answer: str) -> list[Entry]:
    """The published places in the API's answer, a GeoJSON FeatureCollection."""
    try:
        places = [f["properties"] for f in json.loads(answer)["features"]]
        return [
            Entry(
                "pientensuomi",
                f"{PIENTEN_SUOMI}/kohde/{urllib.parse.quote(p['slug'])}",
                schema.tidy_name(p["name"]) or "",
                p.get("category"),
                float(p["lng"]),
                float(p["lat"]),
            )
            for p in places
            if p.get("status") == "published" and p.get("slug")
        ]
    except (ValueError, TypeError, KeyError) as error:
        raise SyncError(
            f"{PIENTEN_SUOMI_PLACES}: the answer isn't a list of places: {error!r}"
        ) from None


def fetch_pientensuomi() -> list[Entry]:
    return parse_pientensuomi(_read(PIENTEN_SUOMI_PLACES))


# Sandis, all over Finland. Its places are of every kind, and most have no review yet. The
# sitemap lists every place, and the map's Astro action browse.getPois gives their points.
# A place's page has its name, and says "Ei vielä arvioita" until a family reviews it. Only
# pages whose address looks like a playground's are read, and only the reviewed places kept.
SANDIS = "https://www.sandis.co"
SANDIS_SITEMAP = SANDIS + "/sitemap/places.xml"
SANDIS_POINTS = SANDIS + "/_actions/browse.getPois"
SANDIS_PLACE = re.compile(r"<loc>\s*(https://www\.sandis\.co/location/(\d+)/([^<\s]+))\s*</loc>")
# In the address: leikkipuisto, leikkipaikka, liikennepuisto, leikkikenttä, skatepark...
SANDIS_PLAYGROUND = re.compile(r"leikki|puisto|kentta|park")
# ...but not zoos, amusement parks or water parks, which can be next to a playground.
SANDIS_NOT_PLAYGROUND = re.compile(r"elainpuisto|huvipuisto|vesipuisto")
SANDIS_TITLE = re.compile(r'<h1 class="[^"]*\bpoi-header__title\b[^"]*"[^>]*>(.*?)</h1>', re.S)
SANDIS_RATING = re.compile(r'<span class="poi-header__rating-text"([^>]*)>')
FINLAND = {"minX": 19.0, "minY": 59.3, "maxX": 31.6, "maxY": 70.1}
# Between two pages, so as not to burden the site.
SANDIS_PAUSE_S = 0.5


def devalue(values: list) -> object:
    """A value in the devalue format, which Astro actions answer in: a flat list, whose first
    item is the value, and in which each number in a list or object is the index of the item
    it stands for. Only plain lists, objects and values are read."""
    special = {-1: None, -2: None, -3: float("nan"), -4: float("inf"), -5: float("-inf")}

    def item(i: int) -> object:
        if i in special:
            return special[i]
        value = values[i]
        if isinstance(value, list):
            if value and isinstance(value[0], str):
                raise SyncError(f"devalue: {value[0]} values aren't read")
            return [item(j) for j in value]
        if isinstance(value, dict):
            return {key: item(j) for key, j in value.items()}
        return value

    return item(0)


def sandis_points(answer: str) -> dict[str, tuple[float, float]]:
    """The places' points, by ID, from browse.getPois."""
    try:
        pois = devalue(json.loads(answer))
        return {
            p["id"]: (float(p["location"]["lng"]), float(p["location"]["lat"]))
            for p in pois
            if p.get("type") == "location" and p.get("location")
        }
    except (ValueError, TypeError, KeyError, AttributeError, IndexError) as error:
        raise SyncError(f"{SANDIS_POINTS}: the answer isn't a list of places: {error}") from None


def parse_sandis_place(page: str) -> tuple[str, bool] | None:
    """A place's name, and whether a family has reviewed it, or None for another page."""
    title, rating = SANDIS_TITLE.search(page), SANDIS_RATING.search(page)
    if title is None or rating is None:
        return None
    return _text(title[1]), "data-empty" not in rating[1]


def fetch_sandis() -> list[Entry]:
    places = SANDIS_PLACE.findall(_read(SANDIS_SITEMAP))
    query = json.dumps({"bounds": FINLAND, "filters": {}}).encode()
    points = sandis_points(_read(SANDIS_POINTS, query))
    entries = []
    for url, id_, slug in places:
        playground = SANDIS_PLAYGROUND.search(slug) and not SANDIS_NOT_PLAYGROUND.search(slug)
        if not playground or id_ not in points:
            continue
        time.sleep(SANDIS_PAUSE_S)
        place = parse_sandis_place(_read(url))
        if place is None:
            raise SyncError(f"{url}: no name or rating on the page; has it changed?")
        title, reviewed = place
        if reviewed:
            entries.append(Entry("sandis", url, title, None, *points[id_]))
    return entries


@dataclass(frozen=True)
class Site:
    name: str
    fetch: Callable[[], list[Entry]]
    # What the site says the places are that are linked. None takes every entry.
    kinds: frozenset[str] | None = None
    # For entries without a point: the municipality codes their playgrounds are in.
    cities: frozenset[str] = frozenset()


SITES = (
    Site("pientenhelsinki", fetch_helsinki, cities=frozenset({"091", "049", "092", "235"})),
    Site("pientensuomi", fetch_pientensuomi, kinds=frozenset({"leikkipaikat"})),
    Site("sandis", fetch_sandis),
    Site("tampereenleikkipaikat", fetch_tampere, kinds=frozenset({"Yleinen leikkipuisto"})),
    Site(
        "turunseudunleikkipaikat",
        fetch_turku,
        kinds=frozenset({"leikkipuisto", "liikennepuisto"}),
    ),
)


def fetch(sites: Iterable[Site] | None = None) -> dict[str, list[Entry]]:
    entries = {}
    for site in SITES if sites is None else sites:
        found = site.fetch()
        if not found:
            raise SyncError(f"{site.name}: the site lists no reviews; has its page changed?")
        # A post can show twice on Pienten Helsinki's pages; the first is enough.
        first: dict[str, Entry] = {}
        for e in found:
            first.setdefault(e.url, e)
        entries[site.name] = list(first.values())
    return entries


def save(entries: Mapping[str, list[Entry]], fetched: datetime, path: Path) -> None:
    body = {
        "fetched": fetched.isoformat(timespec="seconds"),
        "sites": {site: [asdict(e) for e in es] for site, es in entries.items()},
    }
    path.write_text(json.dumps(body, ensure_ascii=False, indent=1) + "\n")


def load(path: Path) -> tuple[dict[str, list[Entry]], str]:
    try:
        body = json.loads(path.read_text())
        entries = {s: [Entry(**e) for e in es] for s, es in body["sites"].items()}
        return entries, body["fetched"]
    except (ValueError, KeyError, TypeError) as error:
        raise SyncError(f"{path} is not a file this command saved: {error}") from None


# Matching


@dataclass
class Unmatched:
    entry: Entry
    why: str
    nearest: Playground | None = None
    gap: float | None = None


@dataclass
class Outcome:
    reviews: list[Review]
    before: Counter[str] = field(default_factory=Counter)  # links by site
    read: Counter[str] = field(default_factory=Counter)  # entries by site
    skipped: Counter[tuple[str, str]] = field(default_factory=Counter)  # by site and kind
    added: list[Review] = field(default_factory=list)
    moved: list[tuple[Review, Review]] = field(default_factory=list)  # another playground
    removed: list[tuple[Review, str]] = field(default_factory=list)  # with why
    unmatched: list[Unmatched] = field(default_factory=list)
    unknown: list[str] = field(default_factory=list)  # --add urls no site lists
    # Links people added or unlinked that the sites' lists don't have, kept
    unlisted: list[Review] = field(default_factory=list)
    invalid: list[str] = field(default_factory=list)  # --add ids of no playground


def normal(name: str | None) -> str:
    """A name to compare: lower case, letters and digits only."""
    return re.sub(r"[\W_]", "", (name or "").casefold())


def sync(
    reviews: list[Review],
    rows: list[Playground],
    entries: Mapping[str, list[Entry]],
    municipalities: list[Municipality],
    add: Mapping[str, int] | None = None,
) -> Outcome:
    """The review links brought up to date with the sites in `entries`. Other sites' links
    stay as they are. Addresses are compared as stored (schema.review_url), so a link a person
    pasted matches the one the site lists."""
    add = {_stored(url): id_ for url, id_ in (add or {}).items()}
    entries = {s: [replace(e, url=_stored(e.url)) for e in es] for s, es in entries.items()}
    sites = {s.name: s for s in SITES}
    outcome = Outcome(reviews=[], before=Counter(r.site for r in reviews if r.site in entries))
    old = {r.url: r for r in reviews}
    by_id = {r.id: r for r in rows}
    active = [r for r in rows if r.active]
    listed = {e.url: e for es in entries.values() for e in es}
    outcome.unknown = sorted(url for url in add if url not in listed)
    outcome.invalid = sorted(
        f"{url}={id_}" for url, id_ in add.items() if url in listed and not _exists(by_id.get(id_))
    )

    links: dict[str, Review] = {}
    for site, found in entries.items():
        outcome.read[site] = len(found)
        kinds = sites[site].kinds if site in sites else None
        candidates: list[Entry] = []
        for e in found:
            kept = old.get(e.url)
            if kept and kept.manual and kept.playground_id is None and e.url not in add:
                # A person unlinked it.
                links[e.url] = replace(kept, title=e.title)
                continue
            paired = add.get(e.url, kept.playground_id if kept and kept.manual else None)
            if paired is not None and _exists(by_id.get(paired)):
                links[e.url] = Review(e.url, site, paired, e.title, manual=True)
            elif kinds is not None and e.kind not in kinds:
                outcome.skipped[(site, e.kind or "?")] += 1
            else:
                candidates.append(e)
        taken = {(r.site, r.playground_id) for r in links.values()}
        for e, row, gap in _match(candidates, active, sites.get(site), municipalities, outcome):
            if (site, row.id) in taken:
                outcome.unmatched.append(
                    Unmatched(e, "the playground has another review on this site", row, gap)
                )
                continue
            taken.add((site, row.id))
            links[e.url] = Review(e.url, site, row.id, e.title)

    for url, review in links.items():
        before = old.get(url)
        if before is None:
            outcome.added.append(review)
        elif before.playground_id != review.playground_id:
            outcome.moved.append((before, review))
    for review in reviews:
        if review.site not in entries:
            links[review.url] = review
        elif review.url not in links and review.manual and review.url not in listed:
            # A person added it or unlinked it, and the site's lists don't have it: perhaps it's
            # a page they don't list. It stays, unless its playground is gone.
            if review.playground_id is None or _exists(by_id.get(review.playground_id)):
                links[review.url] = review
                outcome.unlisted.append(review)
            else:
                outcome.removed.append((review, "the playground is gone"))
        elif review.url not in links:
            why = (
                "no longer on the site"
                if review.url not in listed
                else "the playground is gone"
                if review.playground_id not in by_id or not by_id[review.playground_id].active
                else "no longer matches a playground"
            )
            outcome.removed.append((review, why))
    outcome.reviews = sorted(links.values(), key=lambda r: r.url)
    return outcome


def _stored(url: str) -> str:
    """A review's address as stored, or as it is when it isn't on a review site."""
    link = schema.review_url(url)
    return link[0] if link else url


def _exists(row: Playground | None) -> bool:
    """Whether a playground is in the data and not a tombstone."""
    return row is not None and row.status != "deleted"


def _match(
    entries: list[Entry],
    active: list[Playground],
    site: Site | None,
    municipalities: list[Municipality],
    outcome: Outcome,
) -> list[tuple[Entry, Playground, float | None]]:
    """The entries' playgrounds, nearest first, so that the nearer of two entries on a site
    links a playground. Those without one go to outcome.unmatched."""
    if not active:
        outcome.unmatched += [Unmatched(e, "no playgrounds") for e in entries]
        return []
    tree = shapely.STRtree(geo.to_tm35([r.lon for r in active], [r.lat for r in active]))
    names: dict[str, list[int]] = {}
    for i, r in enumerate(active):
        if r.name:
            names.setdefault(normal(r.name), []).append(i)
    found: list[tuple[Entry, Playground, float | None]] = []

    placed = [e for e in entries if e.lon is not None and e.lat is not None]
    if placed:
        points = geo.to_tm35([e.lon for e in placed], [e.lat for e in placed])
        nearest, gaps = tree.query_nearest(points, return_distance=True, all_matches=False)
        closest = dict(
            zip(
                nearest[0].tolist(),
                zip(nearest[1].tolist(), gaps.tolist(), strict=True),
                strict=True,
            )
        )
        for k, e in enumerate(placed):
            i, gap = closest[k]
            if gap <= MATCH_M:
                found.append((e, active[i], gap))
                continue
            same = [
                j
                for j in names.get(normal(e.title), [])
                if shapely.distance(points[k], tree.geometries[j]) <= NAME_M
            ]
            if len(same) == 1:
                j = same[0]
                found.append((e, active[j], shapely.distance(points[k], tree.geometries[j])))
            else:
                outcome.unmatched.append(
                    Unmatched(e, f"no playground within {MATCH_M:g} m", active[i], gap)
                )

    unplaced = [e for e in entries if e.lon is None or e.lat is None]
    if unplaced:
        cities = site.cities if site else frozenset()
        named = [i for e in unplaced for i in names.get(normal(e.title), [])]
        where = build.assign_municipalities([active[i] for i in named], municipalities)
        code = {i: m.code for i, m in zip(named, where, strict=True)}
        for e in unplaced:
            same = [i for i in names.get(normal(e.title), []) if code[i] in cities]
            if len(same) == 1:
                found.append((e, active[same[0]], None))
            else:
                why = "several playgrounds have its name" if same else "no playground has its name"
                outcome.unmatched.append(Unmatched(e, why))
    return sorted(found, key=lambda f: (f[2] is None, f[2] or 0.0, f[0].url))


def problems(outcome: Outcome, rows: list[Playground], allow_removals: bool) -> list[str]:
    """Why the result mustn't be written, if it mustn't."""
    found = validate.check_reviews(outcome.reviews, rows)
    if outcome.invalid:
        found += [f"--add {pair}: no such playground, or a tombstone" for pair in outcome.invalid]
    if found:
        return ["The result is not valid:", *found]
    gone = Counter(r.site for r, _ in outcome.removed)
    over = [
        f"{site}: {gone[site]:,} of {before:,}"
        for site, before in sorted(outcome.before.items())
        if gone[site] > MAX_LOSS * before
    ]
    if over and not allow_removals:
        return [
            f"More than {MAX_LOSS:.0%} of a site's links would go, and a changed page looks like"
            " this. If the changes below are real, run again with --allow-removals.",
            *over,
        ]
    return []


# The report


def summary(outcome: Outcome) -> list[str]:
    o = outcome
    linked = Counter(r.site for r in o.reviews if r.playground_id is not None)
    unlinked = sum(r.playground_id is None for r in o.reviews)
    skipped = Counter[str]()
    for (site, _), n in o.skipped.items():
        skipped[site] += n
    unmatched = Counter(u.entry.site for u in o.unmatched)
    return [
        *(
            f"{site}: {o.read[site]:,} read, {linked[site]:,} linked,"
            f" {unmatched[site]:,} not linked, {skipped[site]:,} not playgrounds"
            for site in sorted(o.read)
        ),
        f"New links: {len(o.added):,}",
        f"Links to another playground: {len(o.moved):,}",
        f"Links removed: {len(o.removed):,}",
        f"Reviews unlinked by hand: {unlinked:,}",
        f"Kept by hand, though no site lists them: {len(o.unlisted):,}",
    ]


def _playground(row: Playground | None) -> str:
    return "none" if row is None else f"{osm.label(row)}, {_map_link(row)}"


def _map_link(row: Playground) -> str:
    return f"[map]({MAP}#p={row.id})"


def _point_link(entry: Entry) -> str:
    if entry.lon is None or entry.lat is None:
        return ""
    return f" ([its point]({MAP}#18/{entry.lat:.5f}/{entry.lon:.5f}))"


def report(outcome: Outcome, rows: list[Playground], fetched: str, problem: list[str]) -> str:
    o = outcome
    by_id = {r.id: r for r in rows}
    section = osm.section

    def name(review: Review) -> str:
        return f"[{review.title or review.url}]({review.url})"

    def target(review: Review) -> str:
        if review.playground_id is None:
            return "unlinked by hand"
        return _playground(by_id.get(review.playground_id))

    lines = ["# Review links sync", "", f"The sites as read at {fetched}."]
    if problem:
        lines += ["", f"**Nothing was written.** {problem[0]}", *(f"- {p}" for p in problem[1:])]
    lines += ["", *(f"- {line}" for line in summary(o))]
    lines += section(
        "Not linked",
        [
            f"- {u.entry.site}: [{u.entry.title}]({u.entry.url}){_point_link(u.entry)}: {u.why}."
            + (
                f" Nearest: {_playground(u.nearest)}"
                + (f", {u.gap:.0f} m" if u.gap is not None else "")
                if u.nearest
                else ""
            )
            for u in sorted(o.unmatched, key=lambda u: (u.entry.site, u.entry.url))
        ],
        "To link one, find its playground on the map and run `pg reviews-sync --add URL=ID`."
        " A pair made that way stays while the review is on the site.",
    )
    lines += section("New links", [f"- {name(r)} → {target(r)}" for r in o.added])
    lines += section(
        "Links to another playground",
        [f"- {name(new)}: {target(old)} → {target(new)}" for old, new in o.moved],
    )
    lines += section("Links removed", [f"- {name(r)} → {target(r)}: {why}" for r, why in o.removed])
    lines += section(
        "Kept by hand",
        [f"- {name(r)} → {target(r)}" for r in o.unlisted],
        "People added or unlinked these, in the app or with --add, and no site's list has them."
        " Check that the pages are still there.",
    )
    lines += section(
        "Not playgrounds",
        [f"- {site}: {kind}, {n:,}" for (site, kind), n in sorted(o.skipped.items())],
        "Reviews of places these sites list as something else, such as schools and daycare"
        " centres, aren't linked.",
    )
    lines += section(
        "Not on any site",
        [f"- {url}" for url in o.unknown],
        "--add names these, but no site lists them.",
    )
    return "\n".join(lines) + "\n"


# Command


def _pair(text: str) -> tuple[str, int]:
    url, sep, id_ = text.rpartition("=")
    if not sep or not url or not id_.isdigit():
        raise argparse.ArgumentTypeError(f"{text!r} is not URL=ID")
    return url, int(id_)


def run(args: argparse.Namespace) -> int:
    out: Path = args.out
    try:
        if args.entries:
            entries, fetched = load(args.entries)
        else:
            print("Reading the review sites.")
            now = datetime.now(UTC)
            entries = fetch()
            fetched = now.isoformat(timespec="seconds")
            out.mkdir(parents=True, exist_ok=True)
            save(entries, now, out / ENTRIES)
        rows = schema.read_playgrounds(args.data / schema.PLAYGROUNDS)
        municipalities = schema.read_municipalities(args.data / schema.MUNICIPALITIES)
        path = args.data / schema.REVIEWS
        reviews = schema.read_reviews(path) if path.exists() else []
    except (SyncError, schema.DataError, OSError) as error:
        print(f"pg reviews-sync: {error}")
        return 1

    outcome = sync(reviews, rows, entries, municipalities, dict(args.add))
    problem = problems(outcome, rows, args.allow_removals)
    out.mkdir(parents=True, exist_ok=True)
    (out / REPORT).write_text(report(outcome, rows, fetched, problem))
    print("\n".join(summary(outcome)))
    print(f"Wrote {out / REPORT}.")
    if problem:
        print("pg reviews-sync: nothing was written. " + "\n".join(problem))
        return 1
    if args.dry_run:
        print("Dry run: data/ is unchanged.")
        return 0
    schema.write_reviews(outcome.reviews, path)
    print(f"Wrote {path}.")
    return 0


def register(subparsers) -> None:
    parser = subparsers.add_parser(
        "reviews-sync",
        help="link the playgrounds to reviews of them on other sites",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--from",
        dest="entries",
        type=Path,
        metavar="FILE",
        help=f"read a saved {ENTRIES} instead of the sites",
    )
    parser.add_argument(
        "--add",
        nargs="+",
        action="extend",
        type=_pair,
        default=[],
        metavar="URL=ID",
        help="link this review to this playground, and keep the pair",
    )
    parser.add_argument(
        "--allow-removals",
        action="store_true",
        help=f"write even if more than {MAX_LOSS:.0%}% of a site's links go",
    )
    parser.add_argument("--dry-run", action="store_true", help="write only the report")
    parser.add_argument(
        "--data", type=Path, default=schema.DATA, help="data folder (default: %(default)s)"
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=OUT,
        help=f"folder for {REPORT} and {ENTRIES} (default: %(default)s)",
    )
    parser.set_defaults(run=run)
