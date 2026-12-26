"""Exercise the local automation contract in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, pinned_bun

args = sys.argv[1:]
if args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/automation.py [--negative-control]")

dependencies = SOURCE / "node_modules"
command = [pinned_bun()] if dependencies.is_dir() else ["node"]
WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/automation"):
        shutil.copytree(ROOT / folder, work / folder)
    if dependencies.is_dir():
        (work / "node_modules").symlink_to(dependencies.resolve(), target_is_directory=True)
    result = subprocess.run([*command, "tools/automation/suite.mjs", *args], cwd=work)
sys.exit(result.returncode)
