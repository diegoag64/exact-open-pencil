"""Run the port's archive boundary against each verified LFS fixture."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, runtime, check_asset

bun = runtime()
fixtures = json.loads((ROOT / "tools/archive/fixtures.json").read_text())
assert len(fixtures) == 6
parser = argparse.ArgumentParser()
parser.add_argument("--fetch", action="store_true", help="hydrate missing FIGs in the prepared export")
if parser.parse_args().fetch:
    subprocess.run([sys.executable, ROOT / "tools/fixtures.py", ROOT.parent / "open-pencil",
                    "--repair", SOURCE, "--fetch",
                    *(arg for name in fixtures for arg in ("--only", name))], check=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    (work / "node_modules").symlink_to(SOURCE / "node_modules")
    subprocess.run([bun, "-e", (ROOT / "tools/archive/controls.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "ADAPTER": str(work / "engine/archive.mjs")})
    for name, digest in fixtures.items():
        check_asset(SOURCE / name, digest)
        subprocess.run([bun, "-e", (ROOT / "tools/archive/check.mjs").read_text()],
                       cwd=SOURCE, check=True,
                       env={**os.environ, "ADAPTER": str(work / "engine/archive.mjs"), "FIXTURE": name})
