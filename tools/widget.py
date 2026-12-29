"""Check local FIG viewing, editing and host saves in two browser engines."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from file import FIXTURE, LEDGER, ROOT, SOURCE, WORK, check_asset, runtime

check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
with tempfile.TemporaryDirectory(dir=WORK) as path:
    site = Path(path) / "site"
    subprocess.run([sys.executable, ROOT / "tools/file.py", "--build", site], check=True)
    subprocess.run([runtime(), "-e", (ROOT / "tools/embed/fixtures.mjs").read_text(), path],
                   cwd=SOURCE, check=True)
    subprocess.run(["node", ROOT / "tools/embed/widget.mjs", SOURCE, site, SOURCE / FIXTURE],
                   check=True, timeout=150)
    subprocess.run([runtime(), "-e", (ROOT / "tools/embed/reopen.mjs").read_text(), path],
                   cwd=SOURCE, check=True)
    if "PENCIL_WIDGET_PNG" in os.environ:
        Path(os.environ["PENCIL_WIDGET_PNG"]).write_bytes((site.parent / "chromium.png").read_bytes())
    if "PENCIL_EDITOR_PNG" in os.environ:
        Path(os.environ["PENCIL_EDITOR_PNG"]).write_bytes((site.parent / "chromium-edit.png").read_bytes())
