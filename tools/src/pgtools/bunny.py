"""bunny.net: zone identifiers, credentials, the API client and storage.

Secrets come from the environment. Locally they can live in `.env` at the repo root,
which is gitignored. Everything else about the zones is here, in git.

Storage paths are relative to the storage zone root, such as `tiles/fi-20261208.pmtiles`.
"""

import argparse
import concurrent.futures
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

API = "https://api.bunny.net"

STORAGE_HOST = "se.storage.bunnycdn.com"
S3_ENDPOINT = "https://se-s3.storage.bunnycdn.com"


@dataclass(frozen=True)
class Site:
    """A pull zone, the storage zone it serves everything from, and its hostnames.

    `pg cdn-config` keeps each hostname on the pull zone, with a certificate and HTTPS
    forced, and redirects the ones in `redirected` to `hostname`. With `allowed_ips` it
    blocks requests from any other IP address.
    """

    name: str
    # None until the pull zone exists (RUNBOOK, "Setting the sync server up").
    pull_zone_id: int | None
    cdn_hostname: str
    storage_zone: str
    # The environment variables that hold the storage zone's password and its S3 secret.
    # Without an S3 secret, big files go through the HTTP API too. Staging has none
    # (RUNBOOK, "Staging").
    storage_password: str
    hostname: str
    redirected: tuple[str, ...] = ()
    s3_secret: str | None = None
    # The environment variable that lists, comma-separated, the only IP addresses the pull
    # zone serves. The repository is public, so the addresses stay out of it.
    allowed_ips: str | None = None
    # The Edge Script that answers the pull zone's requests, instead of the storage zone.
    script_id: int | None = None

    @property
    def hostnames(self) -> tuple[str, ...]:
        return (self.hostname, *self.redirected)


PRODUCTION = Site(
    name="production",
    pull_zone_id=7238405,
    cdn_hostname="playgrounder-production.b-cdn.net",
    storage_zone="playgrounder-web",
    storage_password="BUNNY_STORAGE_PASSWORD",
    hostname="leikkipuistokartta.fi",
    redirected=("www.leikkipuistokartta.fi",),
    s3_secret="BUNNY_S3_SECRET",
)
# A whole second site: the app, playgrounds and base map that were last deployed to it, each
# with --staging. Being another origin, it has its own IndexedDB, so testing never touches
# anyone's visits on the site.
STAGING = Site(
    name="staging",
    pull_zone_id=7190603,
    cdn_hostname="playgrounder-staging.b-cdn.net",
    storage_zone="playgrounder-staging",
    storage_password="BUNNY_STAGING_STORAGE_PASSWORD",
    hostname="next.leikkipuistokartta.fi",
    allowed_ips="STAGING_ALLOWED_IPS",
)
SITES = (PRODUCTION, STAGING)
# The sync server, which the site, staging and development all use (docs/sync-plan.md). Its
# pull zone serves nothing from the storage zone: the script in web/sync/ keeps the encrypted
# copies there.
SYNC = Site(
    name="sync",
    pull_zone_id=None,
    cdn_hostname="playgrounder-sync.b-cdn.net",
    storage_zone="playgrounder-sync",
    storage_password="BUNNY_SYNC_STORAGE_PASSWORD",
    hostname="sync.leikkipuistokartta.fi",
)
# Every pull zone that `pg cdn-config` keeps.
ZONES = (*SITES, SYNC)


def add_site_option(parser: argparse.ArgumentParser, what: str) -> None:
    parser.add_argument(
        "--staging",
        action="store_true",
        help=f"{what} staging ({STAGING.hostname}), not production",
    )


def choose_site(args: argparse.Namespace, command: str) -> Site:
    """The site that --staging picks. Says which it is."""
    site = STAGING if args.staging else PRODUCTION
    print(f"pg {command}: {site.name}, https://{site.hostname}/", flush=True)
    return site


# Files at least this big go through the S3 API, which uploads them in parts.
S3_THRESHOLD = 100 * 1024 * 1024

# On 2026-12-08 the storage API refused about one request in four with 401 Unauthorized,
# from both of its addresses and at any request rate, although the password was right.
# Connections were sometimes reset too. A storage call is tried up to this many times.
STORAGE_TRIES = 9
STORAGE_RETRY = {401, 408, 429, 500, 502, 503, 504}
UPLOAD_THREADS = 8


class BunnyError(RuntimeError):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status  # the HTTP status, when there was a response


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


def _request(request: urllib.request.Request, what: str) -> bytes:
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        detail = error.read()[:500].decode(errors="replace")
        raise BunnyError(f"{what}: HTTP {error.code} {detail}", error.code) from None
    except urllib.error.URLError as error:
        raise BunnyError(f"{what}: {error.reason}") from None
    except OSError as error:  # such as a reset while reading the response
        raise BunnyError(f"{what}: {error}") from None


def api(method: str, path: str, body: Any = None) -> Any:
    """Call the bunny.net API with the scoped key in BUNNY_API_KEY."""
    headers = {"AccessKey": secret("BUNNY_API_KEY"), "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(API + path, data=data, method=method, headers=headers)
    payload = _request(request, f"{method} {path}")
    return json.loads(payload) if payload else None


# Storage. Each call names the site whose storage zone it uses.


@dataclass(frozen=True)
class StoredFile:
    name: str
    size: int
    changed: datetime


def _storage(
    site: Site, method: str, path: str, data: Any = None, headers: dict | None = None
) -> bytes:
    """One storage API call, tried again after a network error or a STORAGE_RETRY status.

    `data` may be an open file, which is rewound before each try.
    """
    zone = site.storage_zone
    url = f"https://{STORAGE_HOST}/{zone}/{urllib.parse.quote(path.lstrip('/'))}"
    headers = {"AccessKey": secret(site.storage_password), **(headers or {})}
    what = f"storage {method} /{path.lstrip('/')}"
    for attempt in range(1, STORAGE_TRIES + 1):
        if hasattr(data, "seek"):
            data.seek(0)
        request = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            return _request(request, what)
        except BunnyError as error:
            retry = error.status is None or error.status in STORAGE_RETRY
            if not retry or attempt == STORAGE_TRIES:
                raise
            time.sleep(min(0.5 * attempt, 3))
    raise AssertionError("unreachable")


def digest(path: Path, algorithm: str) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, algorithm).hexdigest()


def list_folder(site: Site, folder: str) -> list[StoredFile]:
    """The files directly inside a storage folder, without subfolders. Missing means empty."""
    folder = folder.strip("/")
    listing = _storage(
        site, "GET", f"{folder}/" if folder else "", headers={"Accept": "application/json"}
    )
    return [
        StoredFile(
            name=item["ObjectName"],
            size=item["Length"],
            changed=datetime.fromisoformat(item["LastChanged"]).astimezone(UTC),
        )
        for item in json.loads(listing)
        if not item["IsDirectory"]
    ]


def download(site: Site, path: str) -> bytes | None:
    """A stored file's bytes, or None if there is no such file."""
    try:
        return _storage(site, "GET", path)
    except BunnyError as error:
        if error.status == 404:
            return None
        raise


def upload(site: Site, local: Path, path: str) -> None:
    """Upload one file and check that storage holds the same bytes.

    Files of S3_THRESHOLD or more go through the S3 API with rclone, which uploads them
    in parts. Smaller files, big ones on a site without an S3 secret, and big ones when S3
    is unavailable or fails, use the HTTP API.
    """
    path = path.lstrip("/")
    if local.stat().st_size >= S3_THRESHOLD and site.s3_secret:
        try:
            remote = _s3(site, path)
            _rclone(site, "copyto", "--stats-one-line", "--stats=30s", str(local), remote)
            # The HTTP listing's checksum is not the file's SHA-256 after a multipart
            # upload, but the S3 API reports the whole file's MD5.
            stored_md5 = _rclone(site, "md5sum", remote, capture=True).split()[:1]
            if stored_md5 != [digest(local, "md5")]:
                raise BunnyError(f"after the S3 upload, /{path} does not match {local}")
            return
        except BunnyError as error:
            print(f"pg: S3 upload failed, using the HTTP API instead: {error}", file=sys.stderr)
    with local.open("rb") as body:
        headers = {
            "Content-Type": "application/octet-stream",
            "Content-Length": str(local.stat().st_size),
            # Storage refuses the upload if the bytes it received don't match.
            "Checksum": digest(local, "sha256").upper(),
        }
        _storage(site, "PUT", path, data=body, headers=headers)


def _s3(site: Site, path: str) -> str:
    return f":s3:{site.storage_zone}/{path.lstrip('/')}"


def _rclone(site: Site, *args: str, capture: bool = False) -> str:
    rclone = shutil.which("rclone")
    if rclone is None:
        raise BunnyError("rclone is not installed")
    if not site.s3_secret:
        raise BunnyError(f"{site.name}'s storage zone has no S3 secret")
    env = {
        **os.environ,
        "RCLONE_S3_PROVIDER": "Other",
        "RCLONE_S3_ENDPOINT": S3_ENDPOINT,
        "RCLONE_S3_ACCESS_KEY_ID": site.storage_zone,
        "RCLONE_S3_SECRET_ACCESS_KEY": secret(site.s3_secret),
        "RCLONE_S3_NO_CHECK_BUCKET": "true",
    }
    result = subprocess.run(
        [rclone, *args],
        env=env,
        check=False,
        text=True,
        stdout=subprocess.PIPE if capture else None,
    )
    if result.returncode != 0:
        raise BunnyError(f"rclone {args[0]} exited with status {result.returncode}")
    return result.stdout or ""


def upload_missing(site: Site, files: dict[str, Path], *, dry_run: bool = False) -> list[str]:
    """Upload the files (storage path to local file) that storage doesn't hold yet.

    Only for files whose names change with their content, so a stored file with the same
    path is the same file. Uploads several at a time. Returns the paths it uploaded, or
    would upload.
    """
    by_folder: dict[str, list[str]] = {}
    for path in sorted(files):
        by_folder.setdefault(path.lstrip("/").rpartition("/")[0], []).append(path)
    missing = []
    for folder, paths in by_folder.items():
        stored = {f.name for f in list_folder(site, folder)}
        missing += [path for path in paths if path.rpartition("/")[2] not in stored]
    if not dry_run:
        with concurrent.futures.ThreadPoolExecutor(UPLOAD_THREADS) as pool:
            for future in [pool.submit(upload, site, files[path], path) for path in missing]:
                future.result()
    return missing


def delete(site: Site, path: str) -> None:
    _storage(site, "DELETE", path)


def prunable(
    files: Iterable[StoredFile], *, now: datetime, older_than: timedelta, keep: Iterable[str]
) -> list[StoredFile]:
    """The files changed before `now - older_than`, except those named in `keep`."""
    keep = set(keep)
    cutoff = now - older_than
    return [f for f in files if f.changed < cutoff and f.name not in keep]


def prune(
    site: Site, folder: str, *, older_than: timedelta, keep: Iterable[str], dry_run: bool = False
) -> list[str]:
    """Delete old files directly inside `folder`, except those named in `keep`.

    Refuses to empty the folder, which would mean `keep` misses the files in use.
    """
    folder = folder.strip("/")
    files = list_folder(site, folder)
    old = prunable(files, now=datetime.now(UTC), older_than=older_than, keep=keep)
    if files and len(old) == len(files):
        raise BunnyError(f"pruning would delete every file in /{folder}/; refusing")
    for file in old:
        print(f"{'would delete' if dry_run else 'delete'} /{folder}/{file.name}")
        if not dry_run:
            delete(site, f"{folder}/{file.name}")
    return [file.name for file in old]


# CDN cache


def purge(site: Site, paths: Iterable[str]) -> None:
    """Remove paths from the site's CDN cache on each of its hostnames.

    A trailing `*` matches a prefix.
    """
    for host in (site.cdn_hostname, *site.hostnames):
        for path in paths:
            url = f"https://{host}/{path.lstrip('/')}"
            api("POST", "/purge?" + urllib.parse.urlencode({"url": url, "async": "false"}))


def purge_all(site: Site) -> None:
    api("POST", f"/pullzone/{site.pull_zone_id}/purgeCache")
