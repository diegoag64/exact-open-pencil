"""Verify the document layout adapter against the pinned OpenPencil build."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, check_asset, runtime
from file import CLI, PIN, SDK, build, bundle

TAFFY = "taffy-15f262bc037c8d91ec6b6cebdb1a736e65d68389"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-visual", type=Path, metavar="FILE", help="write SVG (steps 1–3) or PNG (steps 4–43)")
    parser.add_argument("--step", choices=tuple(map(str, range(1, 44))), default="1",
                        help="session suite (1–3), FIG worker (4), or web workspace (5–43)")
    parser.add_argument("--suppress-gap-paint", action="store_true", help="steps 5 and 12 negative control")
    parser.add_argument("--stale-save-bytes", action="store_true", help="steps 6, 13 and 29–43 negative control")
    parser.add_argument("--suppress-padding-paint", action="store_true", help="steps 7–9 negative control")
    parser.add_argument("--suppress-alignment-paint", action="store_true", help="step 10 negative control")
    parser.add_argument("--suppress-sizing-paint", action="store_true", help="steps 11 and 35–43 negative control")
    parser.add_argument("--suppress-grid-mode-paint", action="store_true", help="step 14 negative control")
    parser.add_argument("--suppress-wrap-paint", action="store_true", help="step 15 negative control")
    parser.add_argument("--suppress-fill-paint", action="store_true", help="step 16 negative control")
    parser.add_argument("--suppress-grid-track-paint", action="store_true", help="step 17 negative control")
    parser.add_argument("--suppress-reorder-paint", action="store_true", help="step 18 negative control")
    parser.add_argument("--suppress-canvas-reorder-paint", action="store_true", help="step 19 negative control")
    parser.add_argument("--suppress-canvas-gap-paint", action="store_true", help="steps 20, 21 and 30–34 negative control")
    parser.add_argument("--suppress-canvas-padding-paint", action="store_true", help="steps 22–29 negative control")
    args = parser.parse_args()
    if args.suppress_gap_paint and args.step not in ("5", "12"):
        parser.error("--suppress-gap-paint requires --step 5 or 12")
    if args.stale_save_bytes and args.step not in ("6", "13") and not 29 <= int(args.step) <= 43:
        parser.error("--stale-save-bytes requires --step 6, 13 or 29–43")
    if args.suppress_padding_paint and args.step not in ("7", "8", "9"):
        parser.error("--suppress-padding-paint requires --step 7, 8 or 9")
    if args.suppress_alignment_paint and args.step != "10":
        parser.error("--suppress-alignment-paint requires --step 10")
    if args.suppress_sizing_paint and args.step != "11" and not 35 <= int(args.step) <= 43:
        parser.error("--suppress-sizing-paint requires --step 11 or 35–43")
    if args.suppress_grid_mode_paint and args.step != "14":
        parser.error("--suppress-grid-mode-paint requires --step 14")
    if args.suppress_wrap_paint and args.step != "15":
        parser.error("--suppress-wrap-paint requires --step 15")
    if args.suppress_fill_paint and args.step != "16":
        parser.error("--suppress-fill-paint requires --step 16")
    if args.suppress_grid_track_paint and args.step != "17":
        parser.error("--suppress-grid-track-paint requires --step 17")
    if args.suppress_reorder_paint and args.step != "18":
        parser.error("--suppress-reorder-paint requires --step 18")
    if args.suppress_canvas_reorder_paint and args.step != "19":
        parser.error("--suppress-canvas-reorder-paint requires --step 19")
    if args.suppress_canvas_gap_paint and args.step not in ("20", "21", "30", "31", "32", "33", "34"):
        parser.error("--suppress-canvas-gap-paint requires --step 20, 21 or 30–34")
    if args.suppress_canvas_padding_paint and not 22 <= int(args.step) <= 29:
        parser.error("--suppress-canvas-padding-paint requires --step 22–29")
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
        if int(args.step) >= 4:
            if args.step == "4":
                bundle(work, work / "assets", False, "fig-worker.mjs", "worker.js")
            else:
                if not CLI.is_file():
                    sys.exit(f"Missing pinned Exact CLI: {CLI}")
                if subprocess.check_output(["git", "-C", SDK, "rev-parse", "HEAD"], text=True).strip() != PIN:
                    sys.exit("Wrong SDK")
                os.environ["EXACT_ROOT"] = str(SDK)
                build(work, work / "dist", True, edit_content=args.step == "13", automation=args.step == "32")
            if args.step in ("19", "20", "21", "30", "31", "32", "33", "34"):
                flow_step = {"30": "20", "31": "20", "33": "32", "34": "32"}.get(args.step, args.step)
                if args.step == "32":
                    shutil.copyfile(ROOT / "engine/automation-browser.mjs", work / "dist/automation-browser.mjs")
                modes = {
                    "19": ("column", "rtl-row", "wrapped-row"),
                    "20": ("column", "rtl-row", "wrapped-row", "mixed-row", "shader-column"),
                    "21": ("wrapped-row", "wrapped-column"),
                    "32": ("column", "top"),
                }[flow_step]
                for mode in modes:
                    flag = {"19": "--canvas-reorder", "20": "--canvas-gap", "21": "--canvas-counter-gap",
                            "32": "--canvas-gap" if mode == "column" else "--canvas-padding"}[flow_step]
                    case = work / mode
                    case.mkdir()
                    (case / "dist").symlink_to(work / "dist")
                    subprocess.run([bun, "-e", (ROOT / "tools/layout/fig-reference.mjs").read_text(),
                                    case, args.step, mode], cwd=SOURCE, check=True)
                    command = ["node", ROOT / "tools/layout/workspace.mjs", SOURCE, case, flag, mode]
                    if args.step in ("30", "31"):
                        command.extend(["--canvas-gap-editor", "--bun", bun])
                    if args.step == "31":
                        command.append("--scrub-field")
                    if flow_step == "32":
                        scenario = {"32": "--cancel-spacing", "33": "--navigate-spacing", "34": "--pan-spacing"}[args.step]
                        command.extend([flag + "-editor", scenario, "--bun", bun])
                    if args.stale_save_bytes:
                        command.append("--stale-save-bytes")
                    if args.write_visual and mode == modes[0]:
                        command.append(args.write_visual.resolve())
                    if args.suppress_canvas_reorder_paint:
                        command.append("--suppress-canvas-reorder-paint")
                    if args.suppress_canvas_gap_paint:
                        command.append("--suppress-canvas-gap-paint")
                    subprocess.run(command, check=True)
                return
            ref_step = "5" if args.step == "6" else args.step
            subprocess.run([bun, "-e", (ROOT / "tools/layout/fig-reference.mjs").read_text(),
                            str(work), ref_step],
                           cwd=SOURCE, check=True)
            probe = "fig-worker.mjs" if args.step == "4" else "workspace.mjs"
            command = ["node", ROOT / "tools/layout" / probe, SOURCE, work]
            if args.step == "6":
                command.extend(["--reopen", "--bun", bun])
            if args.step == "7":
                command.append("--padding")
            if args.step == "8":
                command.append("--padding-sides")
            if args.step == "9":
                command.append("--padding-pairs")
            if args.step == "10":
                command.append("--alignment")
            if args.step == "11":
                command.append("--sizing")
            limit = {"35": "minWidth", "36": "maxWidth", "37": "minHeight", "38": "maxHeight",
                     "39": "current", "40": "previewMinHeight", "41": "previewMaxHeight",
                     "42": "previewMinWidth", "43": "previewMaxWidth"}.get(args.step)
            if limit:
                command.extend(["--size-limit", limit, "--bun", bun])
            if args.step == "12":
                command.append("--grid-gaps")
            if args.step == "13":
                command.extend(["--grid-reopen", "--bun", bun])
            if args.step == "14":
                command.append("--grid-mode")
            if args.step == "15":
                command.append("--wrap")
            if args.step == "16":
                command.append("--fill-sizing")
            if args.step == "17":
                command.append("--grid-tracks")
            if args.write_visual:
                command.append(args.write_visual.resolve())
            if args.suppress_gap_paint:
                command.append("--suppress-gap-paint")
            if args.stale_save_bytes:
                command.append("--stale-save-bytes")
            if args.suppress_padding_paint:
                command.append("--suppress-padding-paint")
            if args.suppress_alignment_paint:
                command.append("--suppress-alignment-paint")
            if args.suppress_sizing_paint:
                command.append("--suppress-sizing-paint")
            if args.suppress_grid_mode_paint:
                command.append("--suppress-grid-mode-paint")
            if args.suppress_wrap_paint:
                command.append("--suppress-wrap-paint")
            if args.suppress_fill_paint:
                command.append("--suppress-fill-paint")
            if args.suppress_grid_track_paint:
                command.append("--suppress-grid-track-paint")
            if args.step == "18":
                command.append("--reorder")
            if 22 <= int(args.step) <= 29:
                command.extend(["--canvas-padding", {"22": "top", "23": "right", "24": "bottom", "25": "left",
                                                     "26": "top", "27": "right", "28": "bottom", "29": "left"}[args.step]])
                if int(args.step) >= 26:
                    command.append("--canvas-padding-editor")
                if args.step == "29":
                    command.extend(["--bun", bun])
                if args.suppress_canvas_padding_paint:
                    command.append("--suppress-canvas-padding-paint")
            if args.suppress_reorder_paint:
                command.append("--suppress-reorder-paint")
            subprocess.run(command, check=True)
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
