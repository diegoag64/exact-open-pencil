"""Exercise the local automation contract in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, pinned_bun

args = sys.argv[1:]
if args not in ([], ["--negative-control"], ["--all"]):
    sys.exit("usage: tools/automation.py [--all | --negative-control]")

all_checks = args == ["--all"]
dependencies = SOURCE / "node_modules"
command = [pinned_bun()] if dependencies.is_dir() else ["node"]
WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/automation"):
        shutil.copytree(ROOT / folder, work / folder)
    if dependencies.is_dir():
        (work / "node_modules").symlink_to(dependencies.resolve(), target_is_directory=True)
    result = subprocess.run([*command, "tools/automation/suite.mjs", *([] if all_checks else args)], cwd=work)
if result.returncode or not all_checks:
    sys.exit(result.returncode)

checks = ["file.py", "native.py"] if sys.platform == "darwin" else ["file.py"]
for script in checks:
    result = subprocess.run([sys.executable, ROOT / "tools" / script, "--automation"])
    if result.returncode:
        sys.exit(result.returncode)
hosts = "web and macOS" if sys.platform == "darwin" else "web (macOS skipped on this host)"
print(f"0400/automation passed: headless suite and live {hosts}")
