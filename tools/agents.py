"""Compare the provider and agent settings port with the pinned app in a disposable checkout."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, pinned_bun

args = sys.argv[1:]
if args not in ([], ["--negative-control"]):
    sys.exit("usage: tools/agents.py [--negative-control]")

dependencies = SOURCE / "node_modules"
if not dependencies.is_dir():
    sys.exit("Run python3 tools/parity/run.py prepare first")
WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/agents"):
        shutil.copytree(ROOT / folder, work / folder)
    (work / "node_modules").symlink_to(dependencies.resolve(), target_is_directory=True)
    if args:
        module = work / "engine/agents.mjs"
        code = module.read_text()
        refusal = "if (connection.providerID === CLOUD_PROVIDER_ID) throw deferred();"
        assert code.count(refusal) == 1, "negative control no longer matches engine/agents.mjs"
        module.write_text(code.replace(refusal, ""))
    result = subprocess.run(
        [pinned_bun(), "tools/agents/suite.mjs", str(SOURCE.resolve())], cwd=work, timeout=120
    )
sys.exit(result.returncode)
