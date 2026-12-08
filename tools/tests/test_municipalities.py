import geopandas as gpd
import pytest
import shapely

from pgtools import municipalities

# Two neighbours in ETRS-TM35FIN metres near Helsinki. Their shared border runs 10 km
# north with 10 m zig-zags, which simplifying by 100 m straightens.
SOUTH, NORTH = 6_670_000, 6_680_000
BORDER = [(385_000 + (10 if i % 2 else 0), SOUTH + 10 * i) for i in range(1001)]
WEST = shapely.Polygon([(375_000, SOUTH), *BORDER, (375_000, NORTH)])
EAST = shapely.Polygon([(395_000, SOUTH), *BORDER, (395_000, NORTH)])


@pytest.fixture(autouse=True)
def two_is_enough(monkeypatch):
    monkeypatch.setattr(municipalities, "MIN_MUNICIPALITIES", 2)


def frame(year: int = 2026) -> gpd.GeoDataFrame:
    return gpd.GeoDataFrame(
        {
            "kunta": ["049", "091"],
            "nimi": ["Espoo", "Helsinki"],
            "namn": ["Esbo", "Helsingfors"],
            "vuosi": [year, year],
        },
        geometry=[WEST, EAST],
        crs=3067,
    )


def test_prepare_simplifies_and_keeps_shared_borders():
    west, east = municipalities.prepare(frame(), 2026)

    assert (west.code, west.name_fi, west.name_sv) == ("049", "Espoo", "Esbo")
    assert shapely.get_num_coordinates(west.geometry) < 20
    # Longitude and latitude now.
    assert 24 < west.geometry.centroid.x < 26 and 60 < west.geometry.centroid.y < 61
    # The neighbours still meet along the whole border, with no overlap.
    shared = west.geometry.intersection(east.geometry)
    assert shared.geom_type in ("LineString", "MultiLineString")
    assert shared.length > 0.08  # degrees of latitude: about 9 km


def test_prepare_refuses_the_wrong_year():
    with pytest.raises(municipalities.BoundaryError, match="asked for 2027"):
        municipalities.prepare(frame(), 2027)


def test_prepare_refuses_a_partial_download(monkeypatch):
    monkeypatch.setattr(municipalities, "MIN_MUNICIPALITIES", 250)

    with pytest.raises(municipalities.BoundaryError, match="only 2 municipalities"):
        municipalities.prepare(frame(), 2026)
