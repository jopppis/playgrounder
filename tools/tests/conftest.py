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
    """Production's stored files, path to bytes. Staging's are in `staging`.

    `sites` collects the names of the sites the storage calls named.
    """

    def __init__(self):
        super().__init__()
        self.staging: dict[str, bytes] = {}
        self.sites: set[str] = set()

    def zone(self, site: bunny.Site) -> dict[str, bytes]:
        self.sites.add(site.name)
        return {bunny.PRODUCTION.name: self, bunny.STAGING.name: self.staging}[site.name]


@pytest.fixture
def storage(monkeypatch) -> FakeStorage:
    """A fake storage zone for each site. Pruning is a no-op."""
    files = FakeStorage()

    def list_folder(site, folder):
        return [
            bunny.StoredFile(p.rpartition("/")[2], len(b), WHEN)
            for p, b in files.zone(site).items()
            if p.rpartition("/")[0] == folder.strip("/")
        ]

    def download(site, path):
        return files.zone(site).get(path)

    def upload(site, local, path):
        files.zone(site)[path] = local.read_bytes()

    def prune(site, *args, **kwargs):
        files.zone(site)
        return []

    monkeypatch.setattr(bunny, "list_folder", list_folder)
    monkeypatch.setattr(bunny, "download", download)
    monkeypatch.setattr(bunny, "upload", upload)
    monkeypatch.setattr(bunny, "prune", prune)
    return files
