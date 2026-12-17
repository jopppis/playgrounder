import argparse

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
