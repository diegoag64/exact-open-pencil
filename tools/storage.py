"""Exercise local storage and the document save checkpoint in a disposable checkout."""
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime


def compile_scoped_files(binary):
    subprocess.run(["xcrun", "swiftc", "-o", binary,
                    ROOT / "app/modules/workspace/macos/ScopedFiles.swift",
                    ROOT / "tools/native/ScopedFilesTest.swift"], check=True, cwd=WORK)


def sandbox_probe(tmp, negative):
    bundle_id = f"dev.exact.openpencil.sandbox-probe.{uuid4().hex}"
    container = Path.home() / "Library/Containers" / bundle_id
    app = tmp / "ScopedFiles.app"
    binary = app / "Contents/MacOS/scoped-files"
    binary.parent.mkdir(parents=True)
    (app / "Contents/Info.plist").write_bytes(plistlib.dumps({
        "CFBundleIdentifier": bundle_id,
        "CFBundleExecutable": binary.name,
        "CFBundlePackageType": "APPL",
    }))
    compile_scoped_files(binary)

    outside = tmp / "outside"
    outside.mkdir()
    source = outside / "source.fig"
    original = b"fig-kiwi outside"
    source.write_bytes(original)
    if source.read_bytes() != original:
        sys.exit("Could not read the outside fixture before sandbox launch")

    sign = ["codesign", "--force", "--sign", "-"]
    if not negative:
        entitlements = tmp / "entitlements.plist"
        entitlements.write_bytes(plistlib.dumps({"com.apple.security.app-sandbox": True}))
        sign += ["--entitlements", entitlements]
    subprocess.run([*sign, app], check=True)
    subprocess.run(["codesign", "--verify", "--strict", app], check=True)
    try:
        command = [binary, "--sandbox-write", source]
        if negative:
            result = subprocess.run(command, cwd=WORK, text=True, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT)
            print(result.stdout, end="", flush=True)
            if result.returncode != 1 or "FAIL missing App Sandbox entitlement" not in result.stdout.splitlines():
                sys.exit("Sandbox negative control did not fail for the expected reason")
            return result.returncode
        subprocess.run(command, check=True, cwd=WORK)
        if list(outside.iterdir()) != [source] or source.read_bytes() != original:
            sys.exit("Denied sandbox Save Copy changed the outside directory")
        print("PASS outside directory has no output or staging bytes", flush=True)
        subprocess.run([binary, "--sandbox-relaunch", source], check=True, cwd=WORK)
        return 0
    finally:
        if container.exists():
            shutil.rmtree(container)


args = sys.argv[1:]
if args in (["--macos-sandbox"], ["--macos-sandbox-negative-control"]):
    WORK.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        result = sandbox_probe(Path(tmp), args == ["--macos-sandbox-negative-control"])
    sys.exit(result)

if args in (["--macos"], ["--macos-negative-control"]):
    WORK.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        binary = Path(tmp) / "scoped-files"
        compile_scoped_files(binary)
        flags = ["--negative-control"] if args == ["--macos-negative-control"] else []
        result = subprocess.run([binary, tmp, *flags], cwd=WORK)
    sys.exit(result.returncode)

if args not in ([], ["--negative-control"], ["--provider-only"]):
    sys.exit("usage: tools/storage.py [--negative-control | --provider-only | --macos | --macos-negative-control"
             " | --macos-sandbox | --macos-sandbox-negative-control]")

if args == ["--provider-only"]:
    command = ["node"]
else:
    command = [runtime()]
    print("OpenPencil", LEDGER["source"], "Bun", LEDGER["bun"], flush=True)

WORK.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    for folder in ("engine", "tools/storage"):
        shutil.copytree(ROOT / folder, work / folder)
    if args != ["--provider-only"]:
        (work / "node_modules").symlink_to(SOURCE / "node_modules", target_is_directory=True)
    result = subprocess.run([*command, "tools/storage/suite.mjs", *args], cwd=work)
sys.exit(result.returncode)
