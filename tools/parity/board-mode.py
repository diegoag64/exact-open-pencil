"""Compare board gestures in pinned OpenPencil and AppKit."""
import argparse
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

from run import ROOT, SOURCE, WORK, runtime

PREFIX = "0302 R "
GESTURES = [("design", False), ("board", False), ("board", True)]
CONNECTOR_PREFIX = "0302 C "
PHASES = ["connected", "moved", "deleted", "restored"]
POST_DRAW_PREFIX = "0302 P "
POST_DRAW_STEPS = ["shape", "stickyClick", "stickyDrag", "connector"]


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


def read_entries(path, prefix):
    lines = (line.lstrip() for line in path.read_text().splitlines())
    return [json.loads(line[len(prefix):]) for line in lines if line.startswith(prefix)]


def read_trace(path):
    entries = read_entries(path, PREFIX)
    if [(entry["mode"], entry.get("thin")) for entry in entries] != GESTURES:
        raise ValueError(f"{path.name}: expected design, board, and thin board host observations")
    return entries


def read_connector_trace(path):
    entries = read_entries(path, CONNECTOR_PREFIX)
    if [entry["phase"] for entry in entries] != PHASES:
        raise ValueError(f"{path.name}: expected connected, moved, deleted, and restored observations")
    return entries


def read_post_draw_trace(path):
    entries = read_entries(path, POST_DRAW_PREFIX)
    if [entry["step"] for entry in entries] != POST_DRAW_STEPS:
        raise ValueError(f"{path.name}: expected shape, stickyClick, stickyDrag, and connector post-draw observations")
    return entries


def same(a, b):
    """Equality with 0.01 document units for numbers, also inside SVG path data."""
    if isinstance(a, dict):
        return isinstance(b, dict) and a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return isinstance(b, list) and len(a) == len(b) and all(map(same, a, b))
    if isinstance(a, str):
        number = r"-?\d+(?:\.\d+)?(?:e-?\d+)?"
        return (isinstance(b, str) and re.sub(number, "#", a) == re.sub(number, "#", b)
                and same([float(n) for n in re.findall(number, a)],
                         [float(n) for n in re.findall(number, b)]))
    if isinstance(a, (int, float)):
        return isinstance(b, (int, float)) and math.isclose(a, b, rel_tol=0, abs_tol=0.01)
    return a == b


def compare_connector(source, native):
    for expected, actual in zip(source, native):
        for field in ("a", "b", "connector"):
            a, b = expected.get(field), actual.get(field)
            if a and b and field == "connector":
                for part in ("box", "start", "end", "path"):
                    if not same(a.get(part), b.get(part)):
                        raise ValueError(f"{expected['phase']} connector {part}: "
                                         f"OpenPencil {a.get(part)!r}, AppKit {b.get(part)!r}")
            elif not same(a, b):
                raise ValueError(f"{expected['phase']} {field}: OpenPencil {a!r}, AppKit {b!r}")


def compare(source, native):
    for expected, actual in zip(source, native):
        for field in ("tool", "type", "shapeKind", "box"):
            a, b = expected[field], actual[field]
            if not same(a, b):
                gesture = "thin board" if expected["thin"] else expected["mode"]
                raise ValueError(f"{gesture} {field}: OpenPencil {a!r}, AppKit {b!r}")


def compare_post_draw(source, native):
    for expected, actual in zip(source, native):
        step = expected["step"]
        fields = (
            ("toolAfterDraw", "selectionCountAfterDraw", "toolAfterV")
            if step == "connector"
            else ("editingBeforeEscape", "toolAfterDraw", "selectionCountAfterEscape", "text", "box")
        )
        for field in fields:
            a, b = expected.get(field), actual.get(field)
            if not same(a, b):
                raise ValueError(f"post-draw {step} {field}: OpenPencil {a!r}, AppKit {b!r}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("reference").add_argument("--visual-out", type=Path)
    comparison = commands.add_parser("compare")
    comparison.add_argument("reference", type=Path)
    comparison.add_argument("native", type=Path)
    comparison.add_argument("--negative-control", nargs="?", const="width",
                            choices=("width", "binding", "route", "post-draw-text", "post-draw-tool", "sticky-drag"))
    args = parser.parse_args()
    if args.action == "reference":
        reference(args.visual_out)
    else:
        try:
            source, native = read_trace(args.reference), read_trace(args.native)
            source_connector = read_connector_trace(args.reference)
            native_connector = read_connector_trace(args.native)
            source_post = read_post_draw_trace(args.reference)
            native_post = read_post_draw_trace(args.native)
            if args.negative_control == "width":
                native[1]["box"][2] += 1
            elif args.negative_control == "binding":
                native_connector[3]["connector"]["end"]["node"] = "a"
            elif args.negative_control == "route":
                path = native_connector[3]["connector"]["path"]
                native_connector[3]["connector"]["path"] = re.sub(
                    r"M(-?[\d.]+)", lambda m: f"M{float(m[1]) + 1}", path, count=1)
            elif args.negative_control == "post-draw-text":
                native_post[0]["text"] = ""
            elif args.negative_control == "post-draw-tool":
                native_post[3]["toolAfterDraw"] = "SELECT"
            elif args.negative_control == "sticky-drag":
                native_post[2]["box"][2] += 1
            compare(source, native)
            compare_connector(source_connector, native_connector)
            compare_post_draw(source_post, native_post)
        except ValueError as error:
            sys.exit(str(error))
        print("Design and board R: AppKit matches OpenPencil tool, node kind and bounds")
        print("Connected shape move, delete and undo: AppKit matches OpenPencil bounds, bindings and route")
        print("Post-draw typing, sticky drag sizing, and connector tool retention: AppKit matches OpenPencil")
