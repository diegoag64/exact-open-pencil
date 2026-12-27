"""Compare the session variable resolver with the pinned scene-graph crate."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, check_asset, runtime

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--negative-control", action="store_true")
args = parser.parse_args()

bun = runtime()
gold = "tests/fixtures/gold-preview.fig"
check_asset(SOURCE / gold, LEDGER["sha256"][gold])
check_asset(SOURCE / "tests/fixtures/variable-override-precedence.fig",
            "636796f9c78161e084ebd972b5a7d78a7d7c5211e48047e576249946d3237e78")
cargo = Path(subprocess.check_output(["rustup", "which", "cargo"], cwd=SOURCE, text=True).strip())
env = dict(os.environ, PATH=str(cargo.parent) + os.pathsep + os.environ["PATH"])
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    target = work / "target"
    subprocess.run([cargo.with_name("rustc"), "--version"], check=True)
    subprocess.run([
        cargo, "rustc", "--locked", "--package", "open-pencil-scene-graph", "--lib",
        "--crate-type", "cdylib", "--crate-type", "rlib", "--profile", "wasm",
        "--target", "wasm32-unknown-unknown", "--features", "exports", "--target-dir", target,
    ], cwd=SOURCE, env=env, check=True)
    shutil.copytree(ROOT / "engine", work / "engine")
    (work / "tools/session").mkdir(parents=True)
    shutil.copy2(ROOT / "tools/session/resolvers.mjs", work / "tools/session/resolvers.mjs")
    (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)
    subprocess.run([
        bun, "tools/session/resolvers.mjs", SOURCE.resolve(),
        target / "wasm32-unknown-unknown/wasm/open_pencil_scene_graph.wasm",
        *(["--negative-control"] if args.negative_control else []),
    ], cwd=work, check=True)
