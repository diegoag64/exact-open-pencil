"""Compare mode-specific R gestures in pinned OpenPencil and AppKit."""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from run import ROOT, SOURCE, WORK, runtime

PREFIX = "0302 R "
GESTURES = [("design", False), ("board", False), ("board", True)]


def reference(visual_out):
    if not os.environ.get("PORT_ROOT"):
        raise SystemExit("Run the reference capture with tools/parity/scratch.py run")
    bun = Path(shutil.which(runtime())).resolve()
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        source = Path(tmp) / "reference"
        subprocess.run(["cp", "-cR", SOURCE.resolve(), source], check=True)
        # Honor OpenPencil's ignore rules during Tailwind's source scan.
        subprocess.run(["git", "init", "--quiet"], cwd=source, check=True)
        name = "board-mode-parity.spec.ts"
        shutil.copyfile(ROOT / "tools/parity/board-mode.spec.ts", source / "tests/e2e" / name)
        env = dict(os.environ, OPENPENCIL_TEST_SERVER="app", OPENPENCIL_TEST_REUSE_SERVER="0",
                   VITE_OPENPENCIL_CLOUD="off", PATH=str(bun.parent) + os.pathsep + os.environ["PATH"])
        if visual_out:
            env["BOARD_MODE_VISUAL_OUT"] = str(visual_out.resolve())
        if not (source / "packages/mcp/dist/tools.mjs").is_file():
            subprocess.run([bun, "run", "build:packages", "@open-pencil/mcp"],
                           cwd=source, env=env, check=True)
        subprocess.run([bun, "x", "--no-install", "playwright", "test", "--project=openpencil",
                        "--workers=1", "--reporter=list", name], cwd=source, env=env, check=True)


def read_trace(path):
    lines = (line.lstrip() for line in path.read_text().splitlines())
    entries = [json.loads(line[len(PREFIX):]) for line in lines
               if line.startswith(PREFIX)]
    if [(entry["mode"], entry.get("thin")) for entry in entries] != GESTURES:
        raise ValueError(f"{path.name}: expected design, board, and thin board host observations")
    return entries


def compare(source, native):
    for expected, actual in zip(source, native):
        for field in ("tool", "type", "shapeKind", "box"):
            a, b = expected[field], actual[field]
            matches = (len(a) == len(b) == 4 and all(math.isclose(x, y, rel_tol=0, abs_tol=0.01)
                       for x, y in zip(a, b))) if field == "box" else a == b
            if not matches:
                gesture = "thin board" if expected["thin"] else expected["mode"]
                raise ValueError(f"{gesture} {field}: OpenPencil {a!r}, AppKit {b!r}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("reference").add_argument("--visual-out", type=Path)
    comparison = commands.add_parser("compare")
    comparison.add_argument("reference", type=Path)
    comparison.add_argument("native", type=Path)
    comparison.add_argument("--negative-control", action="store_true")
    args = parser.parse_args()
    if args.action == "reference":
        reference(args.visual_out)
    else:
        try:
            source, native = read_trace(args.reference), read_trace(args.native)
            if args.negative_control:
                native[1]["box"][2] += 1
            compare(source, native)
        except ValueError as error:
            sys.exit(str(error))
        print("Design and board R: AppKit matches OpenPencil tool, node kind and bounds")
