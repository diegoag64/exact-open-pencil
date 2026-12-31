"""Exercise the real web workspace and file worker without Exact's shell."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from file import ROOT, WORK, bundle, bundle_web_helpers, runtime

runtime()
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    if baseline := os.environ.get("WORKSPACE_BASELINE"):
        for path in ("app/modules/workspace/web/index.mjs", "engine/fig-document.mjs", "engine/session.mjs"):
            (ROOT / path).write_bytes(subprocess.check_output(
                ["git", "show", baseline + ":" + path], cwd=os.environ["PORT_ROOT"]))
    dist = work / "site"
    workspace = dist / "workspace"
    shutil.copytree(ROOT / "app/modules/workspace/web", workspace)
    bundle_web_helpers(workspace)
    bundle(work, dist / "engine", True, "fig-worker.mjs", "worker.js")
    shutil.copy(ROOT / "tools/parity/spec-links.md", work)
    shutil.copy(ROOT / "tools/parity/spec-tokens.md", work)
    shutil.copy(ROOT / "tools/parity/spec-tokens.mjs", work)
    shutil.copy(ROOT / "tools/parity/spec-instance.mjs", work)
    shutil.copyfile(ROOT / "tools/file/board-workspace.mjs", work / "board-workspace.mjs")
    subprocess.run(["node", "board-workspace.mjs"], cwd=work, check=True)
