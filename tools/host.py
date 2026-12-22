"""LLP 0101. Run after tools/parity/run.py prepare."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, WORK, SOURCE, LEDGER, runtime

PIN = "157af20c08833b8efd1b3dde1fe82d6dff16691c"
SDK = Path(os.environ.get("EXACT_ROOT", Path.home() / ".exact/sdk" / PIN)).resolve()
CLI = SDK / "target/release/exact"


def revision(directory):
    return subprocess.check_output(["git", "-C", directory, "rev-parse", "HEAD"], text=True).strip()


def run(*args):
    subprocess.run(args, cwd=app, check=True)


def web():
    engine = app / "dist/assets/engine"
    run(CLI, "--static-web", "build", ".", "--out", "dist")
    engine.mkdir(parents=True)
    for name in ["canvaskit", "taffy"]:
        for ext in ["js", "wasm"]:
            shutil.copy(SOURCE / f"packages/{name}/dist/{name}.{ext}", engine)
    shutil.copy(SOURCE / "packages/core/assets/InterVariable.ttf", engine)
    shutil.copy(app / "loader.js", engine)
    (app / "node_modules").symlink_to(SOURCE / "node_modules")
    try:
        run(bun, "build", "worker.js", "--target=browser", "--outfile", engine / "worker.js")
    finally:
        (app / "node_modules").unlink()
    run("node", ROOT / "tools/host.mjs", SOURCE, CLI)


def probe(script, inject="0"):
    binary = app / ".exact/dev-macos/BoardProbe.app/Contents/MacOS/BoardProbe"
    report = app / "report.json"
    report.unlink(missing_ok=True)
    result = subprocess.run([binary, "--exact-background", "--exact-probe", report,
                             "--exact-exit-after-probe", "--exact-script", script],
                            env={**os.environ, "BOARD_TEST": inject},
                            text=True, capture_output=True, check=True, timeout=20)
    print(result.stderr, end="")
    data = json.loads(report.read_text())
    assert not data["script"]["missed"], data
    print("macOS", data["launch_ms"], "ms", data["texts"])
    return data, result.stdout.splitlines()


def native():
    resources = app / "modules/board/macos/Resources/Engine.bundle"
    resources.mkdir(parents=True)
    for name in ["canvaskit", "taffy"]:
        shutil.copy(SOURCE / f"packages/{name}/dist/{name}.wasm", resources)
    run(CLI, "dev", "macos", "--once")
    contents = app / ".exact/dev-macos/BoardProbe.app/Contents"
    for asset in resources.iterdir():
        assert (contents / "Resources/Engine.bundle" / asset.name).read_bytes() == asset.read_bytes()
    run("otool", "-L", contents / "MacOS/BoardProbe")
    script = "wait:500;press:zoom;press:zoom;resize:820:600;" + "press:toggle;" * 41 + "wait:200"
    data, lines = probe(script, inject="1")
    assert data["window_width"] == 820 and data["window_height"] == 600
    assert "60" in data["texts"] and "A/primary/rect (60.0, 20.0, 80.0, 60.0)" in data["texts"]
    assert [s for s in lines if s.startswith("zoom")] == ["zoom primary 1.25", "zoom primary 1.5625"]
    assert "cancel 20.0 20.0" in lines and sum(s.startswith("commit ") for s in lines) == 1
    retired = [int(s.split()[-1]) for s in lines if s.startswith("destroy secondary ")]
    assert len(retired) == 21 and min(retired) > 0 and any(s.startswith("destroy primary ") for s in lines)
    print(lines[:5], "RSS at secondary teardown (bytes)", retired[0], retired[-1])

    zoomed, trace = probe("wait:300;press:zoom;press:zoom;wait:300", inject="zoom")
    assert "A/primary/rect (36.0, 36.0, 80.0, 60.0)" in zoomed["texts"], trace
    assert "projected (45.0, 45.0, 125.0, 93.75)" in trace, trace
    assert sum(s.startswith("commit ") for s in trace) == 1, trace
    print(trace[:4])

    shutil.copy(app / "wasm.ts", app / "app.ts")
    run(CLI, "dev", "macos", "--once")
    report, _ = probe("wait:500")
    assert "199" in report["texts"], f"expected missing WebAssembly global, got {report['texts']}"

    # Exact refuses workspace packages outside the app. Materialize the installed closure.
    modules = app / "node_modules"
    for name in ["scene-graph", "std"]:
        package = SOURCE / "packages" / name
        dest = modules / "@open-pencil" / name
        shutil.copytree(package / "dist", dest / "dist")
        shutil.copy(package / "package.json", dest)
    graph = SOURCE / "packages/scene-graph"
    for name in json.loads((graph / "package.json").read_text())["dependencies"]:
        if not name.startswith("@open-pencil/"):
            shutil.copytree(graph / "node_modules" / name, modules / name)
    shutil.copy(app / "graph.ts", app / "app.ts")
    web_import = subprocess.run([CLI, "--static-web", "build", ".", "--out", "direct"],
                                cwd=app, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(web_import.stdout[:300])
    assert web_import.returncode and "relative named TypeScript import" in web_import.stdout
    result = subprocess.run([CLI, "dev", "macos", "--once"], cwd=app, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(result.stdout[:450])
    assert result.returncode and all(s in result.stdout for s in
        ["contract-ts-admission", "nanoevents", "dynamic computed"]), "reassess graph import"


if __name__ == "__main__":
    sdk_rev = revision(SDK)
    if not __debug__:
        sys.exit("Run without -O to enable verification")
    digest = hashlib.sha256()
    for file in sorted((ROOT / "spike").rglob("*")):
        if file.is_file():
            digest.update(str(file.relative_to(ROOT)).encode() + b"\0" + hashlib.sha256(file.read_bytes()).digest())
    print("app", revision(ROOT), "spike SHA256", digest.hexdigest(), "Exact", sdk_rev, CLI, "OpenPencil", LEDGER["source"], flush=True)
    if sdk_rev != PIN:
        sys.exit("Wrong SDK")
    os.environ["EXACT_ROOT"] = str(SDK)
    bun = runtime()
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        app = Path(tmp) / "app"
        shutil.copytree(ROOT / "spike", app)
        run(CLI, "check", "app.contract")
        web()
        app = Path(tmp) / "mac"
        shutil.copytree(ROOT / "spike", app)
        native()
