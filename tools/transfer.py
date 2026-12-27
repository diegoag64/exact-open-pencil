"""Exercise transfer negotiation and available host adapters in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, check_revision, pinned_bun

args = sys.argv[1:]
media_web = len(args) == 2 and args[0] == "--media-web"
if args not in ([], ["--negative-control"], ["--kiwi-negative-control"]) and not media_web:
    sys.exit("usage: tools/transfer.py [--negative-control | --kiwi-negative-control | --media-web PROOF.png]")

WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    if media_web:
        from file import bundle

        dist = work / "dist"
        bundle(work, dist, False, "fig-worker.mjs", "worker.js", restore_bindings=False)
        sys.exit(subprocess.run(["node", "tools/transfer/media-web.mjs", dist, args[1]], cwd=ROOT).returncode)
    for folder in ("engine", "tools/transfer"):
        shutil.copytree(ROOT / folder, work / folder)
    result = subprocess.run(["node", "tools/transfer/suite.mjs",
                             *[arg for arg in args if arg == "--negative-control"]], cwd=work)
    if result.returncode == 0 and args != ["--negative-control"]:
        if (SOURCE / "packages/core/dist/clipboard.js").is_file():
            check_revision()
            (work / "node_modules").symlink_to(SOURCE / "node_modules")
            result = subprocess.run([pinned_bun(), "tools/transfer/kiwi.mjs",
                                     *(["--negative-control"] if args else [])], cwd=work)
        elif args:
            sys.exit("Kiwi negative control requires the pinned OpenPencil build")
        else:
            print("SKIP pinned OpenPencil Kiwi exchange (run tools/parity/run.py prepare)", flush=True)
sys.exit(result.returncode)
