"""Check the published local viewer and host API in two browser engines."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from file import FIXTURE, LEDGER, ROOT, SOURCE, WORK, check_asset

check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
with tempfile.TemporaryDirectory(dir=WORK) as path:
    site = Path(path) / "site"
    subprocess.run([sys.executable, ROOT / "tools/file.py", "--build", site], check=True)
    subprocess.run(["node", ROOT / "tools/embed/widget.mjs", SOURCE, site, SOURCE / FIXTURE],
                   check=True, timeout=150)
    if "PENCIL_WIDGET_PNG" in os.environ:
        Path(os.environ["PENCIL_WIDGET_PNG"]).write_bytes((site.parent / "chromium.png").read_bytes())
