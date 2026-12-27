"""Verify document format dispatch against pinned Core in a disposable checkout."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

args = sys.argv[1:]
if len(args) == 2 and args[0] == "--visual-out":
    args = ["--visual-out", str(Path(args[1]).resolve())]
elif args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/formats.py [--negative-control | --visual-out PROOF.png]")

bun = runtime()
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    shutil.copytree(ROOT / "tools/formats", work / "tools/formats")
    modules = work / "node_modules"
    (modules / "@open-pencil").mkdir(parents=True)
    for name in ("core", "kiwi", "scene-graph", "test-support", "pixso"):
        (modules / "@open-pencil" / name).symlink_to(SOURCE / "packages" / name, target_is_directory=True)
    for name in ("fflate", "@playwright"):
        (modules / name).symlink_to(SOURCE / "node_modules" / name, target_is_directory=True)
    result = subprocess.run([bun, "tools/formats/suite.mjs", *args], cwd=work,
                            env=dict(os.environ, OPENPENCIL_FONT_DIRS=""))
sys.exit(result.returncode)
