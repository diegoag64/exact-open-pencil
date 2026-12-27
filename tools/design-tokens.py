"""Compare session design token exchange with pinned Core."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--negative-control", action="store_true")
args = parser.parse_args()

bun = runtime()
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    (work / "tools/session").mkdir(parents=True)
    shutil.copy2(ROOT / "tools/session/design-tokens.mjs", work / "tools/session/design-tokens.mjs")
    (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
    result = subprocess.run([
        bun, "tools/session/design-tokens.mjs",
        *(["--negative-control"] if args.negative_control else []),
    ], cwd=work)
    sys.exit(result.returncode)
