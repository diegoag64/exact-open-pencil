"""Verify the document layout adapter against the pinned OpenPencil build."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, check_asset, runtime
from file import bundle

TAFFY = "taffy-15f262bc037c8d91ec6b6cebdb1a736e65d68389"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-visual", type=Path, metavar="FILE", help="write SVG (steps 1–3) or PNG (step 4)")
    parser.add_argument("--step", choices=("1", "2", "3", "4"), default="1",
                        help="SVG stage for the session suite, or 4 for the FIG worker check")
    args = parser.parse_args()
    bun = runtime()
    taffy = SOURCE / "packages/taffy"
    release = json.loads((taffy / "release.json").read_text())
    assets = {"taffy.js", "taffy.wasm", "taffy.d.ts", "THIRD-PARTY-NOTICES.md"}
    if release["tag"] != TAFFY or release["files"].keys() != assets:
        raise ValueError("unexpected pinned Taffy release")
    for name, digest in sorted(release["files"].items()):
        check_asset(taffy / "dist" / name, digest)
    print(f"OpenPencil {LEDGER['source']} · Bun {LEDGER['bun']}", flush=True)
    print(f"Taffy {TAFFY} · {len(assets)} release digests verified", flush=True)

    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        work = Path(tmp)
        if args.step == "4":
            # Use the production worker bundle and a synthetic FIG, without a workspace.
            bundle(work, work / "assets", False, "fig-worker.mjs", "worker.js")
            subprocess.run([bun, "-e", (ROOT / "tools/layout/fig-reference.mjs").read_text(), str(work)],
                           cwd=SOURCE, check=True)
            subprocess.run(["node", ROOT / "tools/layout/fig-worker.mjs", SOURCE, work,
                            *([args.write_visual.resolve()] if args.write_visual else [])], check=True)
            return
        for directory in ("engine", "tools/layout"):
            shutil.copytree(ROOT / directory, work / directory)
        (work / "node_modules").symlink_to(SOURCE / "node_modules")
        command = [bun, "tools/layout/suite.mjs"]
        if args.write_visual:
            command.extend([str((work / "layout.svg").resolve()), args.step])
        subprocess.run(command, cwd=work, check=True)
        if args.write_visual:
            shutil.copyfile(work / "layout.svg", args.write_visual)
            print(f"Wrote visual: {args.write_visual}")


if __name__ == "__main__":
    main()
