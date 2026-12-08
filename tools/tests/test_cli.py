import shutil
import subprocess


def test_pg_command_is_installed():
    pg = shutil.which("pg")
    assert pg is not None, "the pg entry point is not on PATH; run through `uv run`"

    result = subprocess.run([pg, "--help"], capture_output=True, text=True, check=False)

    assert result.returncode == 0
    assert result.stdout.startswith("usage: pg")
