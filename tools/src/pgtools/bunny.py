"""bunny.net: zone identifiers, credentials and a small API client.

Secrets come from the environment. Locally they can live in `.env` at the repo root,
which is gitignored. Everything else about the zones is here, in git.
"""

import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

API = "https://api.bunny.net"

PULL_ZONE_ID = 7154837
STORAGE_ZONE = "playgrounder-web"
STORAGE_ZONE_ID = 2114582
STORAGE_HOST = "se.storage.bunnycdn.com"
S3_ENDPOINT = "https://se-s3.storage.bunnycdn.com"
HOSTNAMES = ("next.leikkipuistokartta.fi",)


class BunnyError(RuntimeError):
    pass


def load_dotenv(start: Path | None = None) -> None:
    """Load KEY=value lines from the nearest `.env` at or above `start`.

    Variables already in the environment win, so CI secrets are never overridden.
    """
    directory = (start or Path.cwd()).resolve()
    for candidate in (directory, *directory.parents):
        path = candidate / ".env"
        if path.is_file():
            for line in path.read_text().splitlines():
                key, sep, value = line.strip().partition("=")
                if not sep or key.startswith("#"):
                    continue
                value = value.strip()
                if value[:1] in ("'", '"'):
                    value = value[1:].partition(value[0])[0]
                else:
                    value = value.partition(" #")[0].strip()
                os.environ.setdefault(key.strip(), value)
            return


def secret(name: str) -> str:
    load_dotenv()
    value = os.environ.get(name)
    if not value:
        raise BunnyError(f"{name} is not set. Put it in .env at the repo root or the environment.")
    return value


def api(method: str, path: str, body: Any = None) -> Any:
    """Call the bunny.net API with the account or scoped key in BUNNY_API_KEY."""
    headers = {"AccessKey": secret("BUNNY_API_KEY"), "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(API + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read()[:500].decode(errors="replace")
        raise BunnyError(f"{method} {path}: HTTP {error.code} {detail}") from None
    return json.loads(payload) if payload else None
