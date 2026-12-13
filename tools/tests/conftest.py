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


class FakeStorage(dict):
    """Stored files, path to bytes, and the names of the sites the storage calls named."""

    def __init__(self):
        super().__init__()
        self.sites: set[str] = set()

    def used(self, site: bunny.Site) -> None:
        self.sites.add(site.name)


@pytest.fixture
def storage(monkeypatch) -> FakeStorage:
    """A fake storage zone, shared by both sites. Pruning is a no-op."""
    files = FakeStorage()

    def list_folder(site, folder):
        files.used(site)
        return [
            bunny.StoredFile(p.rpartition("/")[2], len(b), WHEN)
            for p, b in files.items()
            if p.rpartition("/")[0] == folder.strip("/")
        ]

    def download(site, path):
        files.used(site)
        return files.get(path)

    def upload(site, local, path):
        files.used(site)
        files[path] = local.read_bytes()

    def prune(site, *args, **kwargs):
        files.used(site)
        return []

    monkeypatch.setattr(bunny, "list_folder", list_folder)
    monkeypatch.setattr(bunny, "download", download)
    monkeypatch.setattr(bunny, "upload", upload)
    monkeypatch.setattr(bunny, "prune", prune)
    return files
