"""Exercise the standalone embed boundary without the app or reference runtime."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

args = sys.argv[1:]
if args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/embed.py [--negative-control]")

with tempfile.TemporaryDirectory(dir=ROOT / ".parity" if (ROOT / ".parity").is_dir() else None) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/embed"):
        shutil.copytree(ROOT / folder, work / folder)
    sys.exit(subprocess.run(["node", "tools/embed/suite.mjs", *args], cwd=work).returncode)
