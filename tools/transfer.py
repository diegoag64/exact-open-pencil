"""Exercise transfer negotiation and available host adapters in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, WORK

args = sys.argv[1:]
if args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/transfer.py [--negative-control]")

WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/transfer"):
        shutil.copytree(ROOT / folder, work / folder)
    result = subprocess.run(["node", "tools/transfer/suite.mjs", *args], cwd=work)
sys.exit(result.returncode)
