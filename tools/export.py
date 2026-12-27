"""Verify the export boundary against pinned Core in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime
from file import bundle, bundle_web_helpers

args = sys.argv[1:]
workspace_out = []
if len(args) == 2 and args[0] in ("--visual-out", "--jsx-out", "--code-out"):
    output = Path(args[1]).resolve()
    args = [args[0], str(output)]
elif len(args) == 2 and args[0] in ("--workspace-out", "--pptx-workspace-out", "--html-deck-out", "--lottie-workspace-out",
                                   "--drawio-workspace-out", "--cancel-workspace-out", "--html-font-out"):
    workspace_out = [args[0], str(Path(args[1]).resolve())]
    args = []
elif args in (["--pptx-negative-control"], ["--html-negative-control"], ["--html-asset-negative-control"],
              ["--lottie-negative-control"], ["--html-font-negative-control"]):
    workspace_out, args = args, []
elif args not in ([], ["--negative-control"], ["--pdf-negative-control"], ["--jsx-negative-control"],
                  ["--code-negative-control"], ["--drawio-negative-control"], ["--cancel-negative-control"],
                  ["--matrix-negative-control"]):
    sys.exit("usage: tools/export.py [--negative-control | --pdf-negative-control | --pptx-negative-control | "
             "--html-negative-control | --html-asset-negative-control | --html-font-negative-control | "
             "--lottie-negative-control | --jsx-negative-control | "
             "--code-negative-control | --drawio-negative-control | --cancel-negative-control | --matrix-negative-control | "
             "--visual-out PROOF.png | --workspace-out PROOF.png | --pptx-workspace-out PROOF.png | "
             "--html-deck-out PROOF.png | --html-font-out PROOF.png | --lottie-workspace-out PROOF.png | --jsx-out PROOF.png | "
             "--code-out PROOF.png | --drawio-workspace-out PROOF.png | "
             "--cancel-workspace-out PROOF.png]")

bun = runtime()
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    shutil.copytree(ROOT / "tools/export", work / "tools/export")
    (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    result = subprocess.run([bun, "tools/export/suite.mjs", *args], cwd=work)
    if not result.returncode:
        web = work / "web"
        shutil.copytree(ROOT / "app/modules/workspace/web", web)
        bundle_web_helpers(web)
        worker = work / "worker"
        worker.mkdir()
        bundle(worker, work / "assets", False, "fig-worker.mjs", "worker.js")
        result = subprocess.run(["node", "tools/export/workspace.mjs", str(work), *workspace_out], cwd=work)
sys.exit(result.returncode)
