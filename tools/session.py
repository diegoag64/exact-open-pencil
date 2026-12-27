"""Run the same session suite against pinned packages in Bun and Chromium."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, LEDGER, check_asset, runtime

bun = runtime()
fixtures = json.loads((ROOT / "tools/archive/fixtures.json").read_text())
for name in ("gold-preview", "variable-override-precedence"):
    path = f"tests/fixtures/{name}.fig"
    check_asset(SOURCE / path, fixtures[path])
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    digest = hashlib.sha256()
    for directory in ("engine", "tools/session"):
        shutil.copytree(ROOT / directory, work / directory)
        for file in sorted((work / directory).rglob("*")):
            if file.is_file():
                digest.update(str(file.relative_to(work)).encode() + b"\0" + file.read_bytes())
    print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], "suite", digest.hexdigest(), flush=True)
    modules = work / "node_modules"
    modules.mkdir()
    for path in (SOURCE / "node_modules").iterdir():
        if path.name != "@open-pencil":
            (modules / path.name).symlink_to(path)
    scoped = modules / "@open-pencil"
    scoped.mkdir()
    for path in (SOURCE / "node_modules/@open-pencil").iterdir():
        if path.name != "comark":
            (scoped / path.name).symlink_to(path)
    (scoped / "comark").symlink_to(SOURCE / "packages/comark")
    subprocess.run([bun, "tools/session/suite.mjs"], cwd=work, check=True)
    subprocess.run([bun, "tools/session/variables.mjs"], cwd=work, check=True, timeout=120,
                   env=dict(os.environ, FIXTURES=str(SOURCE / "tests/fixtures")))
    shutil.copy(SOURCE / "packages/taffy/dist/taffy.wasm", work)
    subprocess.run([work / "node_modules/.bin/esbuild", "tools/session/suite.mjs", "engine/worker.mjs",
                    "--bundle", "--format=esm", "--platform=browser", "--external:module",
                    "--external:node:*", "--external:undici", "--alias:unifont=./tools/session/offline.mjs",
                    "--outdir=.", "--entry-names=[name]", "--log-level=error"], cwd=work, check=True)
    subprocess.run(["node", "tools/session/browser.mjs"], cwd=work, check=True)
