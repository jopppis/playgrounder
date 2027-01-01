import argparse
from dataclasses import replace

import pytest
import shapely
from conftest import ESPOO, HELSINKI, playground

from pgtools import reviews, schema
from pgtools.reviews import Entry
from pgtools.schema import Municipality, Review

TAMPERE = Municipality("837", "Tampere", "Tammerfors", shapely.box(23.5, 61.4, 24.0, 61.6))
MUNICIPALITIES = [HELSINKI, ESPOO, TAMPERE]
TRE = "tampereenleikkipaikat"
PHEL = "pientenhelsinki"
# About 1.1 m of latitude.
M = 0.00001


def entry(slug: str, lat: float | None = 61.5, lon: float | None = 23.8, **fields) -> Entry:
    site = fields.pop("site", TRE)
    defaults = {"title": f"Puisto {slug}", "kind": "Yleinen leikkipuisto"}
    return Entry(
        site,
        f"https://{schema.REVIEW_SITES[site]}/{slug}/",
        lon=lon,
        lat=lat,
        **(defaults | fields),
    )


def url(slug: str, site: str = TRE) -> str:
    return f"https://{schema.REVIEW_SITES[site]}/{slug}/"


def sync(rows, *entries: Entry, links=(), add=None) -> reviews.Outcome:
    by_site: dict[str, list[Entry]] = {}
    for e in entries:
        by_site.setdefault(e.site, []).append(e)
    return reviews.sync(list(links), rows, by_site, MUNICIPALITIES, add)


def linked(outcome: reviews.Outcome) -> dict[str, int]:
    return {r.url: r.playground_id for r in outcome.reviews}


# Reading the sites


def test_parse_tampere_reads_each_article():
    page = """
    <article class="leikkipaikka-list-item" id="post-1" data-tyyppi="Yleinen leikkipuisto">
      <h3 class="leikkipaikka-list-title">
        <a href="https://tampereenleikkipaikat.fi/a/">Aarikkalan&shy;puisto <b>x</b></a>
      </h3>
      <a href="https://maps.google.com/?daddr=61.490712914,23.835864865">Google Maps</a>
    </article>
    <article class="leikkipaikka-list-item" data-tyyppi="P&auml;iv&auml;koti">
      <h3 class="leikkipaikka-list-title"><a href="https://tampereenleikkipaikat.fi/b/">B</a></h3>
    </article>
    <article class="leikkipaikka-list-item"><p>No title</p></article>
    """

    assert reviews.parse_tampere(page) == [
        Entry(
            TRE,
            url("a"),
            "Aarikkalanpuisto x",
            "Yleinen leikkipuisto",
            23.835864865,
            61.490712914,
        ),
        Entry(TRE, url("b"), "B", "Päiväkoti"),
    ]


def test_parse_turku_reads_the_places_with_a_page():
    page = """
    <script type="application/ld+json">{"@type": "WebPage"}</script>
    <script type="application/ld+json">{"@type": "ItemList", "itemListElement": [
      {"item": {"name": "Hyrköistenpuiston leikkipaikka",
                "description": "Hyrköistenpuiston leikkipaikka on leikkipuisto Turussa.",
                "geo": {"latitude": 60.45, "longitude": 22.16},
                "url": "https://turunseudunleikkipaikat.fi/leikkipaikat/hyrkoisten"}},
      {"item": {"name": "No page", "description": "No page on leikkipuisto Turussa."}},
      {"item": {"name": "Liikennepuisto",
                "description": "Liikennepuisto on liikennepuisto Kaarinassa.",
                "url": "https://turunseudunleikkipaikat.fi/leikkipaikat/liikenne/"}}
    ]}</script>
    """

    assert reviews.parse_turku(page) == [
        Entry(
            "turunseudunleikkipaikat",
            "https://turunseudunleikkipaikat.fi/leikkipaikat/hyrkoisten/",
            "Hyrköistenpuiston leikkipaikka",
            "leikkipuisto",
            22.16,
            60.45,
        ),
        Entry(
            "turunseudunleikkipaikat",
            "https://turunseudunleikkipaikat.fi/leikkipaikat/liikenne/",
            "Liikennepuisto",
            "liikennepuisto",
        ),
    ]


def test_parse_pientensuomi_reads_the_published_places():
    answer = """{"type": "FeatureCollection", "features": [
      {"properties": {"slug": "leikkipuisto-seppa", "name": "Leikkipuisto  Seppä",
                      "category": "leikkipaikat", "lat": 60.19, "lng": 24.95,
                      "status": "published"}},
      {"properties": {"slug": "maretarium", "name": "Maretarium", "category": "elaimet",
                      "lat": 60.46, "lng": 26.95, "status": "published"}},
      {"properties": {"slug": "suljettu", "name": "Suljettu", "category": "leikkipaikat",
                      "lat": 60.0, "lng": 25.0, "status": "closed"}}
    ]}"""

    assert reviews.parse_pientensuomi(answer) == [
        Entry(
            "pientensuomi",
            "https://pientensuomi.fi/kohde/leikkipuisto-seppa",
            "Leikkipuisto Seppä",
            "leikkipaikat",
            24.95,
            60.19,
        ),
        Entry(
            "pientensuomi",
            "https://pientensuomi.fi/kohde/maretarium",
            "Maretarium",
            "elaimet",
            26.95,
            60.46,
        ),
    ]
    with pytest.raises(reviews.SyncError, match="isn't a list of places"):
        reviews.parse_pientensuomi('{"error": "x"}')


def test_parse_helsinki_reads_the_posts_and_the_next_page():
    page = """
    <h2 class="post-card__title">
      <a href="/leikkipuisto-seppa/">Leikkipuisto Sepp&auml;</a>
    </h2>
    <h2 class="post-card__title"><a href="/22044/">Leikkipuisto Rusthollari</a></h2>
    <a href="/categories/leikkipuistot-ja-leikkipaikat/page/2/" rel="next" aria-label="Next">
    """

    found, following = reviews.parse_helsinki(page, reviews.HELSINKI)

    assert found == [
        Entry(PHEL, url("leikkipuisto-seppa", PHEL), "Leikkipuisto Seppä"),
        Entry(PHEL, url("22044", PHEL), "Leikkipuisto Rusthollari"),
    ]
    assert following == reviews.HELSINKI + "page/2/"
    assert reviews.parse_helsinki("<p></p>", reviews.HELSINKI) == ([], None)


def test_fetch_helsinki_follows_the_pages(monkeypatch):
    pages = {
        reviews.HELSINKI: '<h2 class="post-card__title"><a href="/a/">A</a></h2>'
        '<a href="page/2/" rel="next">',
        reviews.HELSINKI + "page/2/": '<h2 class="post-card__title"><a href="/b/">B</a></h2>',
    }
    monkeypatch.setattr(reviews, "_read", pages.__getitem__)

    assert [e.title for e in reviews.fetch_helsinki()] == ["A", "B"]


def test_fetch_refuses_a_site_without_reviews():
    site = reviews.Site(TRE, lambda: [])

    with pytest.raises(reviews.SyncError, match="lists no reviews"):
        reviews.fetch([site])


def test_fetch_keeps_the_first_of_a_post_listed_twice():
    a, b = entry("a"), entry("b")
    site = reviews.Site(TRE, lambda: [a, b, entry("a", title="Again")])

    assert reviews.fetch([site]) == {TRE: [a, b]}


def test_entries_round_trip(tmp_path):
    entries = {TRE: [entry("a")], PHEL: [entry("b", None, None, site=PHEL, kind=None)]}
    reviews.save(entries, reviews.datetime(2026, 12, 17, tzinfo=reviews.UTC), tmp_path / "e.json")

    assert reviews.load(tmp_path / "e.json") == (entries, "2026-12-17T00:00:00+00:00")


# Matching


def test_a_review_links_the_nearest_playground_within_60_m():
    rows = [playground(1, lon=23.8, lat=61.5 + 30 * M), playground(2, lon=23.8, lat=61.5 - 50 * M)]

    outcome = sync(rows, entry("a"))

    assert linked(outcome) == {url("a"): 1}
    assert outcome.added == outcome.reviews


def test_a_review_farther_away_links_the_playground_with_its_name_within_200_m():
    rows = [
        playground(1, lon=23.8, lat=61.5 + 150 * M, name="Puisto a"),
        playground(2, lon=23.8, lat=61.5 + 100 * M, name="Muu"),
        playground(3, lon=23.8, lat=61.5 - 250 * M, name="Puisto b"),
    ]

    outcome = sync(rows, entry("a"), entry("b"))

    assert linked(outcome) == {url("a"): 1}
    [unmatched] = outcome.unmatched
    assert (unmatched.entry.url, unmatched.nearest.id) == (url("b"), 2)


def test_only_active_playgrounds_are_linked():
    rows = [playground(1, lon=23.8, lat=61.5, status="excluded")]

    assert linked(sync(rows, entry("a"))) == {}


def test_reviews_of_other_kinds_of_places_are_left_out():
    rows = [playground(1, lon=23.8, lat=61.5)]

    outcome = sync(rows, entry("a", kind="Päiväkoti"), entry("b", lat=61.5 + 5 * M, kind="Koulu"))

    assert linked(outcome) == {}
    assert outcome.skipped == {(TRE, "Päiväkoti"): 1, (TRE, "Koulu"): 1}


def test_the_nearer_of_two_reviews_on_a_site_links_a_playground():
    rows = [playground(1, lon=23.8, lat=61.5)]

    outcome = sync(rows, entry("far", lat=61.5 + 40 * M), entry("near", lat=61.5 + 10 * M))

    assert linked(outcome) == {url("near"): 1}
    assert [u.entry.url for u in outcome.unmatched] == [url("far")]


def test_a_review_without_a_point_links_the_one_playground_in_the_cities_with_its_name():
    rows = [
        playground(1, name="Leikkipuisto Seppä"),
        playground(2, name="Leikkipuisto Linja"),
        playground(3, lon=24.95, name="Leikkipuisto Linja"),
        # In Tampere, not one of the site's cities.
        playground(4, lon=23.8, lat=61.5, name="Leikkipuisto Orava"),
    ]
    entries = [
        entry(slug, None, None, site=PHEL, kind=None, title=title)
        for slug, title in [
            ("s", "Leikkipuisto  SEPPÄ"),
            ("l", "Leikkipuisto Linja"),
            ("o", "Leikkipuisto Orava"),
            ("x", "Kesäruokailu 2026"),
        ]
    ]

    outcome = sync(rows, *entries)

    assert linked(outcome) == {url("s", PHEL): 1}
    assert [u.why for u in outcome.unmatched] == [
        "several playgrounds have its name",
        "no playground has its name",
        "no playground has its name",
    ]


def test_add_pairs_a_review_by_hand_and_the_pair_stays():
    rows = [playground(1, lon=23.8, lat=61.5), playground(2, lon=23.9, lat=61.5)]
    a = entry("a")

    added = sync(rows, a, add={url("a"): 2})
    again = sync(rows, a, links=added.reviews)

    assert added.reviews == [Review(url("a"), TRE, 2, "Puisto a", manual=True)]
    assert again.reviews == added.reviews
    assert again.added == again.moved == again.removed == []


def test_addresses_are_compared_as_stored():
    """A pair typed without www or the slash, and a site's link with a query, match."""
    rows = [playground(1, lon=23.8, lat=61.5), playground(2, lon=23.9, lat=61.5)]
    listed = replace(entry("a"), url=f"{url('a')}?ref=list")

    outcome = sync(rows, listed, add={"https://www.tampereenleikkipaikat.fi/a": 2})

    assert outcome.reviews == [Review(url("a"), TRE, 2, "Puisto a", manual=True)]
    assert outcome.unknown == []


def test_a_pair_made_by_hand_takes_the_playground_first():
    rows = [playground(1, lon=23.8, lat=61.5)]

    outcome = sync(rows, entry("near"), entry("other", lat=61.6), add={url("other"): 1})

    assert linked(outcome) == {url("other"): 1}
    assert outcome.unmatched[0].why == "the playground has another review on this site"


def test_a_pair_made_by_hand_to_a_tombstone_is_matched_again():
    rows = [playground(1, lon=23.8, lat=61.5), playground(2, lon=23.9, status="deleted")]
    link = Review(url("a"), TRE, 2, "Puisto a", manual=True)

    outcome = sync(rows, entry("a"), links=[link])

    assert outcome.reviews == [Review(url("a"), TRE, 1, "Puisto a")]
    assert outcome.moved == [(link, outcome.reviews[0])]


def test_add_refuses_a_tombstone_and_names_unknown_reviews():
    rows = [playground(1, lon=23.8, lat=61.5), playground(2, status="deleted")]

    outcome = sync(rows, entry("a"), add={url("a"): 2, url("zz"): 1})

    assert outcome.invalid == [f"{url('a')}=2"]
    assert outcome.unknown == [url("zz")]
    assert reviews.problems(outcome, rows, allow_removals=False)[1:] == [
        f"--add {url('a')}=2: no such playground, or a tombstone"
    ]


def test_links_go_with_their_review_or_playground_and_other_sites_stay():
    rows = [playground(i, lon=23.8 + i * 0.01, lat=61.5) for i in range(1, 6)]
    links = [Review(url(s), TRE, i, s) for i, s in enumerate("abcd", start=1)]
    phel = Review(url("p", PHEL), PHEL, 5, "P")
    rows[1].status = "deleted"

    outcome = sync(rows, entry("a", lon=23.81), entry("b", lon=23.82), links=[*links, phel])

    assert linked(outcome) == {url("a"): 1, url("p", PHEL): 5}
    assert [(r.url, why) for r, why in outcome.removed] == [
        (url("b"), "the playground is gone"),
        (url("c"), "no longer on the site"),
        (url("d"), "no longer on the site"),
    ]
    assert reviews.problems(outcome, rows, allow_removals=False)[1:] == [f"{TRE}: 3 of 4"]
    assert reviews.problems(outcome, rows, allow_removals=True) == []


def test_report_lists_what_changed_and_what_wasnt_linked():
    rows = [playground(1, lon=23.8, lat=61.5, name="Aarikka")]

    outcome = sync(rows, entry("a"), entry("far", lat=61.51), entry("k", kind="Koulu"))
    text = reviews.report(outcome, rows, "2026-12-17T10:00:00+00:00", [])

    assert f"- {TRE}: 3 read, 1 linked, 1 not linked, 1 not playgrounds" in text
    assert f'- [Puisto a]({url("a")}) → id 1 "Aarikka"' in text
    assert f"[Puisto far]({url('far')}) ([its point]" in text
    assert "- tampereenleikkipaikat: Koulu, 1" in text


def test_run_writes_the_links_and_reuses_what_it_read(tmp_path, monkeypatch):
    data, out = tmp_path / "data", tmp_path / "out"
    schema.write_municipalities(MUNICIPALITIES, 2026, "test", data / schema.MUNICIPALITIES)
    schema.write_playgrounds([playground(1, lon=23.8, lat=61.5)], data / schema.PLAYGROUNDS)
    monkeypatch.setattr(reviews, "SITES", (reviews.Site(TRE, lambda: [entry("a")]),))
    args = argparse.Namespace(
        entries=None, add=[], allow_removals=False, dry_run=False, data=data, out=out
    )

    assert reviews.run(args) == 0
    assert schema.read_reviews(data / schema.REVIEWS) == [Review(url("a"), TRE, 1, "Puisto a")]

    args.entries, args.add = out / reviews.ENTRIES, [(url("a"), 1)]
    assert reviews.run(args) == 0
    assert schema.read_reviews(data / schema.REVIEWS)[0].manual


def test_pair_reads_url_and_id():
    assert reviews._pair("https://x.fi/a=b/=12") == ("https://x.fi/a=b/", 12)
    with pytest.raises(argparse.ArgumentTypeError):
        reviews._pair("https://x.fi/a/")


# Sandis


def test_devalue_reads_lists_objects_and_values():
    # -1 stands for undefined.
    flat = [[1, -1], {"id": 2, "location": 3}, "1825", {"lat": 4, "lng": 5}, 60.2, 25.0]

    assert reviews.devalue(flat) == [
        {"id": "1825", "location": {"lat": 60.2, "lng": 25.0}},
        None,
    ]
    with pytest.raises(reviews.SyncError):
        reviews.devalue([["Date", "2026-12-17"]])


def test_sandis_points_reads_the_places():
    answer = (
        '[[1,5],{"location":2,"id":3,"type":4},{"lat":6,"lng":7},"1825","location",'
        '{"location":2,"id":8,"type":9},60.2,25.0,"9","event"]'
    )

    assert reviews.sandis_points(answer) == {"1825": (25.0, 60.2)}
    with pytest.raises(reviews.SyncError, match="isn't a list of places"):
        reviews.sandis_points('{"error": "x"}')


REVIEWED = """
<h1 class="t-display poi-header__title" data-astro-cid-x>Kivisillan taideleikkipuisto</h1>
<div class="poi-header__rating"><span class="poi-header__rating-text" data-astro-cid-x>
 4,5 · 2 perheen arviota </span></div>
"""
UNREVIEWED = """
<h1 class="t-display poi-header__title" data-astro-cid-x>Leikkipaikka Heinäpellonpuisto</h1>
<span class="poi-header__rating-text" data-empty data-astro-cid-x>Ei vielä arvioita</span>
"""


def test_parse_sandis_place_reads_the_name_and_whether_it_has_reviews():
    assert reviews.parse_sandis_place(REVIEWED) == ("Kivisillan taideleikkipuisto", True)
    assert reviews.parse_sandis_place(UNREVIEWED) == ("Leikkipaikka Heinäpellonpuisto", False)
    assert reviews.parse_sandis_place("<h1>Other</h1>") is None


def test_fetch_sandis_reads_the_playgrounds_and_keeps_the_reviewed_ones(monkeypatch):
    base = "https://www.sandis.co/location/"
    sitemap = "".join(
        f"<url><loc>{base}{place}</loc></url>"
        for place in [
            "1/kivisilta-leikkipuisto",
            "2/heinapellon-leikkipaikka",
            "3/kahvila",
            "4/kuopion-elainpuisto",
            "5/no-point-leikkipuisto",
        ]
    )
    points = (
        '[[1,4,6,8],{"id":2,"location":3,"type":10},"1",{"lat":11,"lng":12},'
        '{"id":5,"location":3,"type":10},"2",{"id":7,"location":3,"type":10},"3",'
        '{"id":9,"location":3,"type":10},"4","location",60.2,25.0]'
    )
    pages = {
        reviews.SANDIS_SITEMAP: sitemap,
        reviews.SANDIS_POINTS: points,
        f"{base}1/kivisilta-leikkipuisto": REVIEWED,
        f"{base}2/heinapellon-leikkipaikka": UNREVIEWED,
    }
    asked = []

    def read(url, body=None):
        asked.append(url)
        return pages[url]

    monkeypatch.setattr(reviews, "_read", read)
    monkeypatch.setattr(reviews.time, "sleep", lambda s: None)

    assert reviews.fetch_sandis() == [
        Entry(
            "sandis",
            f"{base}1/kivisilta-leikkipuisto",
            "Kivisillan taideleikkipuisto",
            None,
            25.0,
            60.2,
        )
    ]
    # Not the café, the zoo, or the place without a point.
    assert len(asked) == 4


def test_fetch_sandis_refuses_a_changed_page(monkeypatch):
    pages = {
        reviews.SANDIS_SITEMAP: "<loc>https://www.sandis.co/location/1/leikkipuisto</loc>",
        reviews.SANDIS_POINTS: '[[1],{"id":2,"location":3,"type":4},"1",{"lat":5,"lng":6},'
        '"location",60.2,25.0]',
        "https://www.sandis.co/location/1/leikkipuisto": "<html></html>",
    }
    monkeypatch.setattr(reviews, "_read", lambda url, body=None: pages[url])
    monkeypatch.setattr(reviews.time, "sleep", lambda s: None)

    with pytest.raises(reviews.SyncError, match="has it changed"):
        reviews.fetch_sandis()


def test_a_review_a_person_unlinked_stays_unlinked():
    rows = [playground(1, lon=23.8, lat=61.5)]
    unlinked = Review(url("a"), TRE, None, "Old title", manual=True)

    outcome = sync(rows, entry("a"), links=[unlinked])

    assert outcome.reviews == [Review(url("a"), TRE, None, "Puisto a", manual=True)]
    assert outcome.added == outcome.removed == []
    # --add links it again.
    assert linked(sync(rows, entry("a"), links=[unlinked], add={url("a"): 1})) == {url("a"): 1}


def test_a_link_a_person_added_stays_while_its_playground_does():
    rows = [playground(1, lon=23.8, lat=61.5), playground(2, status="deleted")]
    added = Review(url("by-hand"), TRE, 1, None, manual=True)
    gone = Review(url("gone"), TRE, 2, None, manual=True)

    outcome = sync(rows, entry("a", lat=61.6), links=[added, gone])

    assert linked(outcome) == {url("by-hand"): 1}
    assert outcome.unlisted == [added]
    assert outcome.removed == [(gone, "the playground is gone")]
