"""Compare the port's text crops with uncropped pinned Core pixels."""
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, check_asset, runtime

bun = runtime()
font = "tests/fixtures/fonts/SmallCapsTest.ttf"
check_asset(SOURCE / font, LEDGER["sha256"][font])
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
subprocess.run([bun, "-e", (ROOT / "tools/file/text-ink.mjs").read_text()], cwd=SOURCE, check=True,
               env={**os.environ, "INK": str(ROOT / "engine/text-ink.mjs"), "FONT": font})
