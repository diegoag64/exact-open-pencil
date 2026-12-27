"""Exercise LLP 0208 vector editing and FIG/SVG exchange in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

args = sys.argv[1:]
visual_out = None
negative_control = False
replay = False

i = 0
while i < len(args):
    arg = args[i]
    if arg == "--negative-control":
        negative_control = True
        i += 1
    elif arg == "--replay":
        replay = True
        i += 1
    elif arg == "--visual-out":
        if i + 1 >= len(args):
            sys.exit("usage: tools/vector.py [--replay] [--negative-control] [--visual-out PATH]")
        visual_out = Path(args[i + 1]).resolve()
        i += 2
    else:
        sys.exit("usage: tools/vector.py [--replay] [--negative-control] [--visual-out PATH]")

command = [runtime()]
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)

suite_args = []
if negative_control:
    suite_args.append("--negative-control")
if visual_out is not None:
    visual_out.parent.mkdir(parents=True, exist_ok=True)
    suite_args.extend(["--visual-out", str(visual_out)])

WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/vector"):
        shutil.copytree(ROOT / folder, work / folder)
    (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    (work / "packages").symlink_to(SOURCE / "packages", target_is_directory=True)
    (work / "engine/node_modules").mkdir()
    (work / "engine/node_modules/parse5").symlink_to(SOURCE / "packages/dom-css/node_modules/parse5",
                                                     target_is_directory=True)
    script = "tools/vector/replay.mjs" if replay else "tools/vector/suite.mjs"
    result = subprocess.run([*command, script, *suite_args], cwd=work)
sys.exit(result.returncode)
