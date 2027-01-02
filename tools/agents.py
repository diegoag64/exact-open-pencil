"""Check agent settings, process lifecycle, scoped edit replay and host wiring in a disposable checkout."""
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, pinned_bun

args = sys.argv[1:]
controls = (
    "--negative-control", "--negative-control-process", "--negative-control-workspace",
    "--negative-control-subagents", "--negative-control-reconnect",
    "--negative-control-replay-scope", "--negative-control-replay-redact",
    "--negative-control-host",
)
if args and (len(args) != 1 or args[0] not in controls):
    sys.exit("usage: tools/agents.py [" + " | ".join(controls) + "]")

dependencies = SOURCE / "node_modules"
if not dependencies.is_dir():
    sys.exit("Run python3 tools/parity/run.py prepare first")
WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/agents"):
        shutil.copytree(ROOT / folder, work / folder)
    (work / "node_modules").symlink_to(dependencies.resolve(), target_is_directory=True)
    (work / "tsconfig.json").write_text(json.dumps({"compilerOptions": {"paths": {
        "agent-context": [str(SOURCE / "src/app/ai/chat/context.ts")],
    }}}))
    if args == ["--negative-control"]:
        module = work / "engine/agents.mjs"
        code = module.read_text()
        refusal = "if (connection.providerID === CLOUD_PROVIDER_ID) throw deferred();"
        assert code.count(refusal) == 1, "negative control no longer matches engine/agents.mjs"
        module.write_text(code.replace(refusal, ""))
    if args == ["--negative-control-process"]:
        module = work / "engine/agent-process.mjs"
        code = module.read_text()
        redaction = "text: redactText(text, redactSecrets)"
        assert code.count(redaction) == 1, "negative control no longer matches engine/agent-process.mjs"
        module.write_text(code.replace(redaction, "text"))
    if args == ["--negative-control-workspace"]:
        module = work / "engine/agent-process.mjs"
        code = module.read_text()
        pin = "  params.cwd = workspace;\n"
        assert code.count(pin) == 1, "negative control no longer matches the ACP workspace pin"
        module.write_text(code.replace(pin, ""))
    if args in (["--negative-control-subagents"], ["--negative-control-reconnect"]):
        module = work / "engine/agent-process.mjs"
        code = module.read_text()
        invariant = (
            "        if (finishedSubagentStates.has(state)) forgetCalls(child.sessionId);\n"
            if args == ["--negative-control-subagents"]
            else '        if (resumeSessionId !== null) {'
        )
        assert code.count(invariant) == 1, "negative control no longer matches the Step 4 invariant"
        replacement = "" if args == ["--negative-control-subagents"] else "        if (false) {"
        module.write_text(code.replace(invariant, replacement))
    if args in (["--negative-control-replay-scope"], ["--negative-control-replay-redact"]):
        module = work / "engine/agent-edits.mjs"
        code = module.read_text()
        invariant, replacement = (
            ("if (!granted) return \"revoked\";", "if (false) return \"revoked\";")
            if args == ["--negative-control-replay-scope"]
            else ("redactText(text, [...secrets])", "text")
        )
        assert code.count(invariant) == 1, "negative control no longer matches the replay invariant"
        module.write_text(code.replace(invariant, replacement))
    if args == ["--negative-control-host"]:
        module = work / "engine/agent-host.mjs"
        code = module.read_text()
        gate = "apply: message => ready() ? view.apply(message) : { reason: \"busy\" },"
        assert code.count(gate) == 1, "negative control no longer matches the save gate"
        module.write_text(code.replace(gate, "apply: message => view.apply(message),"))
    bun = pinned_bun()
    for suite in ("suite.mjs", "process-suite.mjs", "replay-suite.mjs", "host-suite.mjs"):
        result = subprocess.run(
            [bun, "tools/agents/" + suite, str(SOURCE.resolve())], cwd=work, timeout=120
        )
        if result.returncode:
            sys.exit(result.returncode)
