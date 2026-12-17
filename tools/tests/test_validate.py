import shapely
from conftest import playground

from pgtools import schema, validate
from pgtools.schema import Municipality, Review


def problems(rows, municipalities):
    return validate.check_playgrounds(rows, municipalities)


def test_valid_rows_have_no_problems(municipalities):
    rows = [
        playground(1),
        playground(2, lat=60.18, source="municipality", source_ref="hel:123", supervised=True),
        playground(3, lat=60.19, source="manual", source_ref=None, name=None),
        playground(4, lon=24.6, manual_fields=["name"]),
        playground(5, lat=60.20, status="excluded"),
    ]

    assert problems(rows, municipalities) == []


def test_only_osm_playgrounds_can_be_excluded(municipalities):
    rows = [playground(1, source="manual", source_ref=None, status="excluded")]

    assert problems(rows, municipalities) == [
        'id 1 "Leikkipuisto 1": only an osm playground can be excluded'
    ]


def test_duplicate_ids_and_refs(municipalities):
    rows = [
        playground(1),
        playground(1, lat=60.18),
        playground(2, lat=60.19, source_ref="osm:node/1"),
    ]

    found = problems(rows, municipalities)

    assert "id 1 is used 2 times" in found
    assert "source_ref osm:node/1 is used 3 times" in found


def test_unknown_values(municipalities):
    found = problems(
        [playground(1, source="wiki", status="gone", manual_fields=["rev"])],
        municipalities,
    )

    assert any("unknown source 'wiki'" in p for p in found)
    assert any("unknown status 'gone'" in p for p in found)
    assert any("unknown manual_fields ['rev']" in p for p in found)


def test_source_ref_must_fit_the_source(municipalities):
    rows = [
        playground(1, source_ref="osm:way/abc"),
        playground(2, lat=60.18, source="municipality", source_ref="osm:node/2"),
        playground(3, lat=60.19, source="manual", source_ref="hel:1"),
        playground(4, lat=60.20, source_ref=None),
    ]

    found = problems(rows, municipalities)

    assert len([p for p in found if "source_ref" in p]) == 4


def test_names_must_be_tidy(municipalities):
    rows = [
        playground(1, name=" Puisto"),
        playground(2, lat=60.18, name=""),
        playground(3, lat=60.19, name="Puisto  A"),
        playground(4, lat=60.20, name="Puisto\x1b[2K"),
        playground(5, lat=60.21, name="x" * 121),
    ]

    found = problems(rows, municipalities)

    assert found[:2] == [
        'id 1 " Puisto": the name is not tidy; tidied, it would be "Puisto"',
        "id 2: the name is not tidy; tidied, it would be no name",
    ]
    assert len(found) == 5
    # The escape code is printed escaped, so the terminal doesn't act on it.
    assert found[3].startswith('id 4 "Puisto\\u001b[2K": ')


def test_points_outside_finland(municipalities):
    tallinn = playground(1, lon=24.75, lat=59.44)
    berlin = playground(2, lon=13.4, lat=52.5, status="deleted")

    found = problems([tallinn, berlin], municipalities)

    assert any("id 1" in p and "every Finnish municipality" in p for p in found)
    assert any("id 2" in p and "bounding box" in p for p in found)


def test_a_point_just_off_the_coast_is_allowed():
    coast = Municipality("091", "Helsinki", "Helsingfors", shapely.box(24.9, 60.1, 25.0, 60.16))

    inside = playground(1, lon=24.95, lat=60.15)
    out_1_km = playground(1, lon=24.95, lat=60.17)
    out_3_km = playground(1, lon=24.95, lat=60.19)

    assert problems([inside], [coast]) == []
    assert problems([out_1_km], [coast]) == []
    assert problems([out_3_km], [coast]) != []


def test_active_playgrounds_closer_than_5_m(municipalities):
    rows = [
        playground(1),
        playground(2, lon=24.94005),  # about 3 m east
        playground(3, lon=24.94005, status="deleted"),
        playground(4, lon=24.9401),  # about 5.5 m east
    ]

    found = problems(rows, municipalities)

    assert found == [
        'id 1 "Leikkipuisto 1" and id 2 "Leikkipuisto 2" are 2.8 m apart;'
        " active playgrounds must be at least 5 m apart",
        'id 2 "Leikkipuisto 2" and id 4 "Leikkipuisto 4" are 2.8 m apart;'
        " active playgrounds must be at least 5 m apart",
    ]


def test_municipality_checks(municipalities):
    bowtie = shapely.Polygon([(0, 0), (1, 1), (1, 0), (0, 1)])
    rows = [*municipalities, Municipality("91", "Helsinki", "", bowtie)]

    found = validate.check_municipalities(rows)

    assert len(found) == 3


def test_run_reports_a_valid_folder(tmp_path, municipalities, capsys):
    schema.write_municipalities(municipalities, 2026, "test", tmp_path / schema.MUNICIPALITIES)
    schema.write_playgrounds(
        [playground(1), playground(2, status="excluded"), playground(3, status="deleted")],
        tmp_path / schema.PLAYGROUNDS,
    )
    schema.write_reviews(
        [review("https://tampereenleikkipaikat.fi/a/", 1)], tmp_path / schema.REVIEWS
    )

    status = validate.run(type("Args", (), {"data": tmp_path}))

    assert status == 0
    assert capsys.readouterr().out == (
        "3 playgrounds (1 active, 1 excluded, 1 deleted) in 2 municipalities,"
        " 1 review links: valid\n"
    )


def review(url: str, playground_id: int, site: str = "tampereenleikkipaikat") -> Review:
    return Review(url, site, playground_id, "Leikkipuisto")


def test_check_reviews_accepts_links_to_any_playground_in_the_data():
    rows = [playground(1), playground(2, status="excluded"), playground(3, status="deleted")]
    reviews = [review(f"https://tampereenleikkipaikat.fi/{i}/", i) for i in (1, 2, 3)]

    assert validate.check_reviews(reviews, rows) == []


def test_check_reviews_finds_each_problem():
    reviews = [
        review("https://tampereenleikkipaikat.fi/b/", 1),
        review("https://tampereenleikkipaikat.fi/a/", 9),
        review("https://example.com/c/", 1),
        review("https://www.pientenhelsinki.fi/d/", 1, site="other"),
        Review("https://tampereenleikkipaikat.fi/e/", "tampereenleikkipaikat", 1, " "),
        review("https://tampereenleikkipaikat.fi/e/", 1),
    ]

    assert validate.check_reviews(reviews, [playground(1)]) == [
        "review links are not sorted by url",
        "review https://tampereenleikkipaikat.fi/e/ is listed 2 times",
        "review https://tampereenleikkipaikat.fi/a/: no playground has id 9",
        "review https://example.com/c/: not an address on tampereenleikkipaikat,"
        " https://tampereenleikkipaikat.fi/",
        "review https://www.pientenhelsinki.fi/d/: unknown site 'other'",
        "review https://tampereenleikkipaikat.fi/e/: the title is empty",
    ]


def test_check_reviews_lets_only_a_person_unlink_a_review_or_leave_out_its_title():
    tre = "https://tampereenleikkipaikat.fi/"
    reviews = [
        Review(f"{tre}a/", "tampereenleikkipaikat", None, "A", manual=True),
        Review(f"{tre}b/", "tampereenleikkipaikat", 1, None, manual=True),
        Review(f"{tre}c/", "tampereenleikkipaikat", None, "C"),
        Review(f"{tre}d/", "tampereenleikkipaikat", 1, None),
        Review(f"{tre}e", "tampereenleikkipaikat", 1, "E"),
    ]

    assert validate.check_reviews(reviews, [playground(1)]) == [
        f"review {tre}c/: only a person unlinks a review",
        f"review {tre}d/: no title",
        f"review {tre}e: not an address on tampereenleikkipaikat, {tre}",
    ]
