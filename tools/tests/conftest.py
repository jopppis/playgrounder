from datetime import UTC, datetime

import pytest
import shapely

from pgtools.schema import Municipality, Playground

WHEN = datetime(2026, 12, 8, 10, 30, 15, 123456, tzinfo=UTC)

# Helsinki and Espoo as boxes, sharing the border at longitude 24.83.
HELSINKI = Municipality("091", "Helsinki", "Helsingfors", shapely.box(24.83, 60.10, 25.25, 60.30))
ESPOO = Municipality("049", "Espoo", "Esbo", shapely.box(24.50, 60.10, 24.83, 60.30))


def playground(id: int, lon: float = 24.94, lat: float = 60.17, **fields) -> Playground:
    defaults = {
        "name": f"Leikkipuisto {id}",
        "source": "osm",
        "source_ref": f"osm:node/{id}",
        "updated_at": WHEN,
    }
    return Playground(id=id, lon=lon, lat=lat, **(defaults | fields))


@pytest.fixture
def municipalities() -> list[Municipality]:
    return [HELSINKI, ESPOO]
