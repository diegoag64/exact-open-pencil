"""Verify the export boundary against pinned Core in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

args = sys.argv[1:]
if len(args) == 2 and args[0] == "--visual-out":
    output = Path(args[1]).resolve()
    args = ["--visual-out", str(output)]
elif args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/export.py [--negative-control | --visual-out PROOF.png]")

bun = runtime()
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    shutil.copytree(ROOT / "tools/export", work / "tools/export")
    (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    result = subprocess.run([bun, "tools/export/suite.mjs", *args], cwd=work)
sys.exit(result.returncode)
