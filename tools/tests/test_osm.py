import pytest

from pgtools import osm


@pytest.mark.parametrize(
    ("tags", "why"),
    [
        ({}, None),
        ({"access": "yes"}, None),
        ({"access": "permissive"}, None),
        ({"access": "unknown"}, None),
        ({"access": "private"}, "access=private"),
        ({"access": "customers"}, "access=customers"),
        ({"access": "no"}, "access=no"),
        ({"access": "residents"}, "access=residents"),
        ({"access": "students"}, "access=students"),
        ({"access": "permit"}, "access=permit"),
        ({"indoor": "no"}, None),
        ({"indoor": "yes"}, "indoor=yes"),
        ({"indoor": "room"}, "indoor=room"),
        ({"location": "roof"}, None),
        ({"location": "indoor"}, "location=indoor"),
        ({"fee": "no"}, None),
        ({"fee": "yes"}, "fee=yes"),
        # access decides first.
        ({"access": "customers", "indoor": "yes", "fee": "yes"}, "access=customers"),
    ],
)
def test_left_out(tags, why):
    assert osm.left_out(tags) == why
