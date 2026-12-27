"""Exercise LLP 0208 vector editing and FIG/SVG exchange in a disposable checkout."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime

def capture_hosts(work, capture, include_macos):
    from file import FIXTURE, PIN, SDK, build

    if subprocess.check_output(["git", "-C", SDK, "rev-parse", "HEAD"], text=True).strip() != PIN:
        sys.exit("Wrong SDK")
    os.environ["EXACT_ROOT"] = str(SDK)
    web = work / "web"
    web.mkdir()
    dist = web / "dist"
    build(web, dist, True)
    subprocess.run(["node", ROOT / "tools/file/web.mjs", SOURCE, dist, SOURCE / FIXTURE, capture,
                    "--vector-host-replay"], check=True)
    if not include_macos:
        print("Skipped native macOS host replay (requires macOS)", flush=True)
        return
    from native import launch, package

    native = work / "native"
    native.mkdir()
    product = package(native, native / "product", True, vectors=True)
    for source in sorted(capture.glob("*.fig")):
        folder = capture / "macos" / source.stem
        folder.mkdir(parents=True)
        (folder / "welcome.done").touch()
        shutil.copyfile(source, folder / "input.fig")
        result = launch(product, folder, "vector-host-replay", "wait:6500", "light")
        assert "Captured macOS FIG and SVG" in result, result


parser = argparse.ArgumentParser(description=__doc__)
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--replay", action="store_true")
mode.add_argument("--host-replay", action="store_true")
parser.add_argument("--negative-control", action="store_true")
parser.add_argument("--visual-out", type=Path)
args = parser.parse_args()

command = [runtime()]
print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)

suite_args = []
if args.negative_control:
    suite_args.append("--negative-control")
if args.visual_out is not None:
    visual_out = args.visual_out.resolve()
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
    script = "tools/vector/replay.mjs" if args.replay or args.host_replay else "tools/vector/suite.mjs"
    if args.host_replay:
        capture = work / "exchange"
        capture.mkdir()
        subprocess.run([*command, script, "--host-fixtures", str(capture)], cwd=work, check=True)
        include_macos = sys.platform == "darwin"
        capture_hosts(work, capture, include_macos)
        suite_args.extend(["--host-outputs", str(capture)])
        if include_macos:
            suite_args.append("--include-macos")
    result = subprocess.run([*command, script, *suite_args], cwd=work)
sys.exit(result.returncode)
