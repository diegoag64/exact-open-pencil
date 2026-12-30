"""Replay the static workspace across a disconnect and a one-asset update."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from file import FIXTURE, LEDGER, ROOT, SOURCE, WORK, check_asset, publish_worker

check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
with tempfile.TemporaryDirectory(dir=WORK) as path:
    work = Path(path)
    first = work / "first"
    subprocess.run([sys.executable, ROOT / "tools/file.py", "--build", first], check=True)
    second = shutil.copytree(first, work / "second")
    with (second / "engine/worker.js").open("a") as worker:
        worker.write("\n// offline upgrade witness\n")
    publish_worker(second)
    subprocess.run(["node", ROOT / "tools/file/offline.mjs", SOURCE, work, SOURCE / FIXTURE], check=True)
    if "PENCIL_OFFLINE_PNG" in os.environ:
        shutil.copyfile(work / "chromium.png", os.environ["PENCIL_OFFLINE_PNG"])
    if "PENCIL_BACKGROUND_PNG" in os.environ:
        shutil.copyfile(work / "chromium-background.png", os.environ["PENCIL_BACKGROUND_PNG"])
