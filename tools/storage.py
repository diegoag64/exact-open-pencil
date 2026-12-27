"""Exercise local storage and the document save checkpoint in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

args = sys.argv[1:]
if args in (["--macos"], ["--macos-negative-control"]):
    WORK.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        binary = Path(tmp) / "scoped-files"
        subprocess.run(["xcrun", "swiftc", "-o", binary,
                        ROOT / "app/modules/workspace/macos/ScopedFiles.swift",
                        ROOT / "tools/native/ScopedFilesTest.swift"], check=True, cwd=WORK)
        flags = ["--negative-control"] if args == ["--macos-negative-control"] else []
        result = subprocess.run([binary, tmp, *flags], cwd=WORK)
    sys.exit(result.returncode)

if args not in ([], ["--negative-control"], ["--provider-only"]):
    sys.exit("usage: tools/storage.py [--negative-control | --provider-only | --macos | --macos-negative-control]")

if args == ["--provider-only"]:
    command = ["node"]
else:
    command = [runtime()]
    print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)

WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/storage"):
        shutil.copytree(ROOT / folder, work / folder)
    if args != ["--provider-only"]:
        (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    result = subprocess.run([*command, "tools/storage/suite.mjs", *args], cwd=work)
sys.exit(result.returncode)
