"""Measure the pinned engine/session workloads in Bun."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, LEDGER, check_asset, runtime

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--out", type=Path, help="write summary.json and perf-summary.svg here")
args = parser.parse_args()
out = args.out.resolve() if args.out is not None else None
bun = runtime()
resolved_bun = shutil.which(bun)
if resolved_bun is not None:
    bun = str(Path(resolved_bun).resolve())
fixture = "tests/fixtures/gold-preview.fig"
digest = json.loads((ROOT / "tools/archive/fixtures.json").read_text())[fixture]
check_asset(SOURCE / fixture, digest)
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], fixture, digest, flush=True)

with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    shutil.copytree(ROOT / "tools/perf", work / "tools/perf")
    (work / "node_modules").symlink_to(SOURCE / "node_modules")
    env = dict(os.environ, FIXTURES=str(SOURCE / "tests/fixtures"),
               PERF_SOURCE=LEDGER["source"], PERF_FIXTURE_SHA256=digest)
    env.pop("PERF_OUT", None)
    if out is not None:
        env["PERF_OUT"] = str(out)
    subprocess.run([bun, "tools/perf/suite.mjs"], cwd=work, env=env, check=True, timeout=120)
