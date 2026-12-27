"""Verify document dispatch and authored imports against pinned Core."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

args = sys.argv[1:]
if len(args) == 2 and args[0] in ("--visual-out", "--document-visual-out", "--verification-visual-out"):
    args = [args[0], str(Path(args[1]).resolve())]
elif args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/formats.py [--negative-control | --visual-out PROOF.png | "
             "--document-visual-out PROOF.png | --verification-visual-out PROOF.png]")

bun = runtime()
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    shutil.copytree(ROOT / "engine", work / "engine")
    shutil.copytree(ROOT / "tools/formats", work / "tools/formats")
    modules = work / "node_modules"
    (modules / "@open-pencil").mkdir(parents=True)
    for name in ("core", "design-jsx", "html-engine", "kiwi", "scene-graph", "test-support", "pixso"):
        (modules / "@open-pencil" / name).symlink_to(SOURCE / "packages" / name, target_is_directory=True)
    for name in ("fflate", "pathe", "@playwright"):
        (modules / name).symlink_to(SOURCE / "node_modules" / name, target_is_directory=True)
    (modules / "parse5").symlink_to(SOURCE / "packages/dom-css/node_modules/parse5", target_is_directory=True)
    document_args, authored_args, verification_args = [], [], []
    if args == ["--negative-control"]:
        document_args = authored_args = verification_args = args
    elif args and args[0] == "--document-visual-out":
        document_args = ["--visual-out", args[1]]
    elif args and args[0] == "--verification-visual-out":
        verification_args = ["--visual-out", args[1]]
    else:
        authored_args = args
    env = dict(os.environ, OPENPENCIL_FONT_DIRS="")
    document = subprocess.run([bun, "tools/formats/suite.mjs", *document_args], cwd=work, env=env)
    authored = subprocess.run([bun, "tools/formats/authored-suite.mjs", *authored_args], cwd=work, env=env)
    verification = subprocess.run([bun, "tools/formats/verification-suite.mjs", *verification_args], cwd=work, env=env)
sys.exit(document.returncode or authored.returncode or verification.returncode)
