from datetime import UTC, datetime

import pytest
import shapely

from pgtools import bunny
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


@pytest.fixture(autouse=True)
def production_storage(monkeypatch):
    """Each test starts on production's storage zone, whatever an earlier test chose."""
    monkeypatch.setattr(bunny, "_site", bunny.PRODUCTION)


@pytest.fixture
def storage(monkeypatch):
    """A fake storage zone: path to bytes. Pruning is a no-op."""
    files: dict[str, bytes] = {}
    monkeypatch.setattr(
        bunny,
        "list_folder",
        lambda folder: [
            bunny.StoredFile(p.rpartition("/")[2], len(b), WHEN)
            for p, b in files.items()
            if p.rpartition("/")[0] == folder.strip("/")
        ],
    )
    monkeypatch.setattr(bunny, "download", lambda path: files.get(path))
    monkeypatch.setattr(
        bunny, "upload", lambda local, path: files.__setitem__(path, local.read_bytes())
    )
    monkeypatch.setattr(bunny, "prune", lambda *a, **k: [])
    return files
