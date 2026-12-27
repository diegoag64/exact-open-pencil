"""Exercise the account-free room boundary against the real session engine."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, pinned_bun

args = sys.argv[1:]
if args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/rooms.py [--negative-control]")

dependencies = SOURCE / "node_modules"
if not dependencies.is_dir():
    sys.exit("Missing pinned OpenPencil packages; run python3 tools/parity/run.py prepare.")

bun = pinned_bun()
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/rooms"):
        shutil.copytree(ROOT / folder, work / folder)
    (work / "node_modules").symlink_to(dependencies.resolve(), target_is_directory=True)
    codes = [subprocess.run([bun, f"tools/rooms/{suite}", *args], cwd=work).returncode
             for suite in ("suite.mjs", "yjs-suite.mjs")]
sys.exit(max(codes, key=abs))
