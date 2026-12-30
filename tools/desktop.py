"""Check the LLP 0500 host inventory and workspace drawing-view admission."""
import argparse
from collections import Counter
from copy import deepcopy
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
PIN = "d877907df39692c7011633d9f3a63171c44d919d"
MODULE = "app/modules/workspace"
MAC_PROVIDER = f"{MODULE}/macos/Workspace.swift"
HOSTS = {"macos": "AppKit", "linux": "GTK", "windows": "Win32/WinUI"}
SERVICES = set("""
windows file_associations scoped_paths deep_links menu_ownership fonts system_state
credential_storage local_network updater packaging_signing_rollback
""".split())
STATUSES = {"implemented", "partial", "unimplemented", "blocked"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def object_with_keys(value, keys, label):
    require(isinstance(value, dict) and value.keys() == set(keys.split()),
            f"{label}: expected fields {keys}")


def note(value, label):
    require(isinstance(value, str) and value.strip(), f"{label}: missing notes")


def provider(root, value, label, *, native):
    require(isinstance(value, str) and value.strip(), f"{label}: missing provider")
    path = root / value
    require(not Path(value).is_absolute() and ".." not in Path(value).parts and
            path.resolve().is_relative_to(root.resolve()) and path.exists(),
            f"{label}: provider is not a repository path: {value}")
    if native:
        require("web" not in Path(value).parts and "web" not in path.resolve().relative_to(root.resolve()).parts,
                f"{label}: web provider cannot satisfy a native desktop row")


def validate_table(root, table):
    object_with_keys(table, "macos linux windows", "hosts")
    fallback_providers = set()
    for host, toolkit in HOSTS.items():
        row = table[host]
        blocked = host != "macos"
        keys = "host toolkit view_admission_status view_admission services"
        if blocked:
            keys += " smallest_reproducer independent_fallback unresolved_parity_rows"
        object_with_keys(row, keys, host)
        require(row["host"] == host and row["toolkit"] == toolkit, f"{host}: wrong host or toolkit")
        require(row["view_admission_status"] == ("blocked" if blocked else "admitted"),
                f"{host}: unexpected drawing-view admission status")
        view = row["view_admission"]
        object_with_keys(view, "provider notes", f"{host}/view_admission")
        note(view["notes"], f"{host}/view_admission")
        require(view["provider"] == (None if blocked else MAC_PROVIDER), f"{host}: wrong drawing-view provider")
        if blocked:
            repro = row["smallest_reproducer"]
            object_with_keys(repro, "fixture command exit_code diagnostic", f"{host}/smallest_reproducer")
            note(repro["fixture"], f"{host}/smallest_reproducer fixture")
            require(repro["command"] == f"exact module inspect {host}" and repro["exit_code"] == 2 and
                    repro["diagnostic"] == f'No app-owned provider host for "{host}"',
                    f"{host}: invalid pinned inspection reproducer")
            fallback = row["independent_fallback"]
            object_with_keys(fallback, "provider passes_native notes", f"{host}/independent_fallback")
            require(fallback["passes_native"] is False, f"{host}: web fallback cannot pass a native desktop row")
            note(fallback["notes"], f"{host}/independent_fallback")
            provider(root, fallback["provider"], f"{host}/independent_fallback", native=False)
            fallback_path = (root / fallback["provider"]).resolve()
            for parts in (Path(fallback["provider"]).parts, fallback_path.relative_to(root.resolve()).parts):
                require("web" in parts and not HOSTS.keys() & set(parts),
                        f"{host}: independent fallback must be a web provider")
            fallback_providers.add(fallback_path)
            rows = row["unresolved_parity_rows"]
            require(isinstance(rows, list) and rows == ["0500/desktop"],
                    f"{host}: unresolved_parity_rows must include the open 0500/desktop row")
    for host, row in table.items():
        services = row["services"]
        require(isinstance(services, dict) and services.keys() == SERVICES, f"{host}: incomplete service roster")
        for name, service in services.items():
            label = f"{host}/{name}"
            object_with_keys(service, "status provider notes", label)
            status = service["status"]
            require(isinstance(status, str) and status in STATUSES, f"{label}: invalid status")
            note(service["notes"], label)
            if host != "macos":
                require(status == "blocked", f"{label}: host is not admitted")
            if status in {"partial", "implemented"}:
                provider(root, service["provider"], label, native=True)
                require((root / service["provider"]).resolve() not in fallback_providers,
                        f"{label}: fallback provider cannot satisfy a native desktop row")
            else:
                require(service["provider"] is None, f"{label}: unexpected provider")


def drawing_members(contract):
    members = {"command": [], "event": []}
    in_view = False
    for raw in contract.splitlines():
        line = raw.split("//", 1)[0].rstrip()
        if not line:
            continue
        if in_view and not line.startswith("    "):
            break
        if line == "  view drawing-view:":
            in_view = True
        elif in_view:
            declaration = re.match(r"    (command|event) (\w+)\(", line)
            if declaration:
                kind, name = declaration.groups()
                require(name not in members[kind], f"drawing-view: duplicate {kind} {name}")
                members[kind].append(name)
    require(all(members.values()), "module.contract: drawing-view must declare commands and events")
    return members


def swift_code(swift, *, literals=()):
    token = re.compile(r'(?P<raw>#+)(?:"""[\s\S]*?"""|"[\s\S]*?")(?P=raw)|'
                       r'"""(?:\\[\s\S]|(?!""")[\s\S])*"""|"(?:\\.|[^"\\])*"|//[^\n]*|/\*')
    code = []
    keep = {'"' + value + '"' for value in literals}
    start = 0
    while match := token.search(swift, start):
        code.append(swift[start:match.start()])
        start = match.end()
        if match.group() == "/*":
            depth = 1
            for marker in re.compile(r"/\*|\*/").finditer(swift, start):
                depth += 1 if marker.group() == "/*" else -1
                if not depth:
                    start = marker.end()
                    break
            require(not depth, "macos: unterminated Swift block comment")
        code.append(match.group() if match.group() in keep else
                    re.sub(r"[^\n]", " ", swift[match.start():start]))
    code.append(swift[start:])
    return "".join(code)


def validate_swift_registration(swift):
    source = swift_code(swift)
    for pattern in (r"\bclass WorkspaceModule:\s*ExactModule\b",
                    r"override class var views:\s*\[String:\s*ExactNativeFactory\]",
                    r"\bDrawing\.tag:\s*Drawing\.factory\b",
                    r"\bclass Drawing:\s*LocalWorkspace_DrawingView\b"):
        require(re.search(pattern, source), "macos: drawing-view Swift registration does not match")


def validate_admission(root, manifest):
    packages = manifest.get("packages") if isinstance(manifest, dict) else None
    require(isinstance(packages, list) and "local/workspace" in packages,
            "app.json: local/workspace is not registered")
    contract = (root / "app/app.contract").read_text()
    require(re.search(r'^use drawing-view from "local/workspace"\s*$', contract, re.MULTILINE),
            "app.contract: drawing-view import is missing")
    require(re.search(r"^ +drawing-view\(", contract, re.MULTILINE),
            "app.contract: drawing-view is not mounted")
    members = drawing_members((root / MODULE / "module.contract").read_text())
    require((root / MAC_PROVIDER).is_file(), "macos: drawing-view Swift provider is missing")
    validate_swift_registration((root / MAC_PROVIDER).read_text())
    for host in ("linux", "windows"):
        require(not (root / MODULE / host).exists(), f"{host}: provider found on a blocked host")
    return members


def sdk_checks(root, table):
    sdk = Path(os.environ.get("EXACT_ROOT") or Path.home() / ".exact/sdk" / PIN).resolve()
    cli = sdk / "target/release/exact"
    if not cli.is_file():
        return {"status": "skipped", "reason": f"exact CLI not installed at {cli}", "checks": []}
    require(os.access(cli, os.X_OK), f"Exact CLI is not executable: {cli}")
    try:
        revision = subprocess.run(["git", "-C", sdk, "rev-parse", "HEAD"], check=True,
                                  capture_output=True, text=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError) as error:
        raise ValueError(f"Cannot verify Exact SDK revision at {sdk}: {error}") from error
    require(revision == PIN, f"Wrong Exact SDK revision: expected {PIN}, found {revision}")
    env = dict(os.environ, EXACT_ROOT=str(sdk))
    checks = []

    def check(args, code=0, diagnostic=None):
        command = "exact " + " ".join(args)
        result = subprocess.run([cli, *args], cwd=root / "app", env=env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        require(result.returncode == code and (diagnostic is None or diagnostic in result.stdout),
                f"{command}: expected exit {code}" +
                (f" and {diagnostic!r}" if diagnostic else "") +
                f", observed exit {result.returncode}\n{result.stdout.strip()}")
        checks.append({"command": command, "exit_code": code,
                       **({"diagnostic": diagnostic} if diagnostic else {})})

    check(["check", "app.contract"])
    check(["check", "macos"])
    check(["module", "inspect", "macos"], diagnostic="local/workspace  view drawing-view")
    for host in ("linux", "windows"):
        repro = table[host]["smallest_reproducer"]
        check(["module", "inspect", host], repro["exit_code"], repro["diagnostic"])
    return {"status": "passed", "checks": checks}


def negative_controls(root, table):
    cases = [
        ("web fallback", lambda data: data["linux"]["independent_fallback"].update(passes_native=True),
         "web fallback cannot pass"),
        ("native fallback", lambda data: data["windows"]["independent_fallback"].update(provider=MAC_PROVIDER),
         "independent fallback must be a web provider"),
        ("web provider", lambda data: data["macos"]["services"]["scoped_paths"].update(
            provider=data["linux"]["independent_fallback"]["provider"]), "web provider cannot satisfy"),
        ("missing reproducer", lambda data: data["windows"].pop("smallest_reproducer"), "smallest_reproducer"),
        ("empty parity rows", lambda data: data["linux"].update(unresolved_parity_rows=[]), "unresolved_parity_rows"),
    ]
    rejected = {}
    for name, mutate, expected in cases:
        data = deepcopy(table)
        mutate(data)
        rejected[name] = expect_rejection(lambda: validate_table(root, data), expected)
    rejected["missing workspace registration"] = expect_rejection(
        lambda: validate_admission(root, {"packages": []}), "local/workspace is not registered")
    swift = (root / MAC_PROVIDER).read_text()
    factory = r"^([ \t]*)(.*?\bDrawing\.tag:\s*Drawing\.factory\b[^\n]*)"
    for name, replacement in (("line", r"\1// \2"), ("block", r"\1/* /* nested */ \2 */")):
        commented, count = re.subn(factory, replacement, swift, flags=re.MULTILINE)
        require(count == 1, "negative control: expected one Swift factory to comment out")
        rejected[f"Swift factory in {name} comment"] = expect_rejection(
            lambda: validate_swift_registration(commented), "Swift registration does not match")
    return rejected


def expect_rejection(check, expected):
    try:
        check()
    except ValueError as error:
        require(expected in str(error), f"negative control refused for the wrong reason: {error}")
        return str(error)
    raise ValueError(f"negative control was accepted: expected {expected}")


def macos_fonts(negative):
    require(sys.platform == "darwin", "the local font probe requires macOS")
    source = ROOT / MODULE / "macos/FontCache.swift"
    with tempfile.TemporaryDirectory(dir=ROOT if os.environ.get("PORT_ROOT") else None) as directory:
        work = Path(directory)
        if negative:
            original = source.read_text()
            guard = "    guard version == generation else { return nil }\n"
            require(original.count(guard) == 1, "expected one FontCache generation guard to remove")
            source = work / source.name
            source.write_text(original.replace(guard, ""))
        binary = work / "font-cache-test"
        compile_result = subprocess.run(["xcrun", "swiftc", "-o", binary, source,
                                         ROOT / "tools/native/FontCacheTest.swift"], cwd=work)
        require(compile_result.returncode == 0, f"font probe did not compile (exit {compile_result.returncode})")
        command = [binary, work / "cache"]
        if not negative:
            return subprocess.run(command, cwd=work).returncode
        result = subprocess.run(command, cwd=work, text=True, capture_output=True)
        print(result.stdout, end="", flush=True)
        print(result.stderr, end="", file=sys.stderr, flush=True)
        require(result.returncode == 1 and "FAIL stale generation write was accepted" in result.stderr.splitlines(),
                "font negative control did not fail for the expected reason")
        return result.returncode


def validate_menu_contract(contract):
    source = "\n".join(line for line in contract.splitlines() if not line.lstrip().startswith("//"))
    commands = re.search(r"(?ms)^  derive fileCommands = \[\n(.*?)^  \]", source)
    require(commands is not None, "app.contract: missing fileCommands")
    entries = []
    for line in commands[1].splitlines():
        entry = re.fullmatch(r'\s*EditorCommand\(id="([^"]+)", group="File", .*?, keys="([^"]+)", .*\),?', line)
        require(entry is not None, "app.contract: malformed File command")
        entries.append(entry.groups())
    expected = {
        "new-design": "Cmd + N", "new-tab": "Cmd + T", "open": "Cmd + O",
        "save-copy": "Cmd + S", "save-as": "Cmd + Shift + S", "close-tab": "Cmd + W",
        "previous-tab": "Ctrl + Shift + Tab", "next-tab": "Ctrl + Tab", "settings": "Cmd + ,",
    }
    require(len(entries) == len(expected) and dict(entries) == expected,
            "app.contract: File command roster or shortcut changed")
    bindings = re.findall(
        r'(?m)^        for item in fileCommands key=item.id:\n'
        r'          if item.id == "settings":\n'
        r'            (button\([^\n]+\))\n'
        r'          else:\n'
        r'            (button\([^\n]+\))$', source)
    require(len(bindings) == 1, "app.contract: missing unique Settings and File menu branches")
    for menu, button in zip(("app", "file"), bindings[0]):
        for attribute in (f'-exact-menu="{menu}"', "aria-label=item.label",
                          "aria-keyshortcuts=chord(item.keys, commandKey)", "press=runShortcut(item.id)"):
            require(re.search(r"[(,]\s*" + re.escape(attribute) + r"\s*(?:,|\)$)", button),
                    f"app.contract: {menu} menu button missing {attribute}")
    require(len(re.findall(r"(?m)^\s*button\([^\n]*-exact-menu=", source)) == 2,
            "app.contract: unexpected additional menu bindings")
    require('  state commandKey = "Meta"\n' in source and
            'keys.split(" + ").join("+").split("Cmd").join(command).split("Ctrl").join("Control")' in source,
            "app.contract: macOS chord conversion changed")


def macos_menus(negative):
    require(sys.platform == "darwin", "the menu probe requires macOS")
    validate_menu_contract((ROOT / "app/app.contract").read_text())
    print("PASS Contract declares eight File menu shortcuts and Settings in the App menu", flush=True)
    source = ROOT / "tools/native/MenuRoutingTest.swift"
    expected = "FAIL Workspace B menu action changed the wrong workspace"
    with tempfile.TemporaryDirectory(dir=ROOT if os.environ.get("PORT_ROOT") else None) as directory:
        work = Path(directory)
        if negative:
            original = source.read_text()
            action = "let window = focusedWindow"
            require(original.count(action) == 1, "expected one menu action to retarget")
            source = work / source.name
            source.write_text(original.replace(action, "let window: ProbeWindow? = firstWindow"))
        binary = work / "menu-routing-test"
        compile_result = subprocess.run(["xcrun", "swiftc", "-parse-as-library", "-o", binary, source], cwd=work)
        require(compile_result.returncode == 0, f"menu probe did not compile (exit {compile_result.returncode})")
        if not negative:
            return subprocess.run([binary], cwd=work, timeout=30).returncode
        result = subprocess.run([binary], cwd=work, text=True, capture_output=True, timeout=30)
        print(result.stdout, end="", flush=True)
        print(result.stderr, end="", file=sys.stderr, flush=True)
        require(result.returncode == 1 and expected in result.stderr.splitlines(),
                "menu negative control did not fail for the expected reason")
        return result.returncode


def validate_system_state_provider(swift):
    keys = {
        "themeKey": "open-pencil:theme",
        "motionKey": "pencil.animations",
        "recentKey": "pencil.recent.paths",
        "limitKey": "pencil.recent.limit",
    }
    source = swift_code(swift, literals=("auto", "dark", *keys.values()))

    def body(name):
        declaration = re.search(rf"(?ms)^  (?:private |override )?func {name}\(\) \{{\n(.*?)^  \}}", source)
        require(declaration is not None, f"Board.swift: missing {name}()")
        return declaration[1]

    notification = r"name:\s*NSWorkspace\.accessibilityDisplayOptionsDidChangeNotification,\s*object:\s*nil\)"
    for method, action, arguments in (
        ("viewDidMoveToWindow", "addObserver", r"self,\s*selector:\s*#selector\(caretEnvironmentChanged\(_:\)\),\s*"),
        ("removeCaretObservers", "removeObserver", r"self,\s*"),
    ):
        require(re.search(rf"NSWorkspace\.shared\.notificationCenter\.{action}\({arguments}{notification}", body(method)),
                f"Board.swift: missing accessibility notification {action}")
    require(re.search(r"(?m)^    removeCaretObservers\(\)\s*$", body("dispose")),
            "Board.swift: disposal does not remove caret observers")
    apply = body("applyAppearance")
    for expression in (r'NSAppearance\(named:\s*themeSetting == "dark" \? \.darkAqua : \.aqua\)',
                       r'guard !closed, let window, themeSetting != "auto" else \{ restoreAppearance\(\); return \}',
                       r"window\.appearance = scheme", r"themedContent\?\.appearance = scheme"):
        require(re.search(expression, apply), "Board.swift: missing appearance switch")
    restore = body("restoreAppearance")
    for expression in (r"themedWindow\?\.appearance = inheritedAppearance",
                       r"themedContent\?\.appearance = inheritedContentAppearance"):
        require(re.search(expression, restore), "Board.swift: missing appearance restoration")
    require(re.search(r"(?m)^  private let recentStore = UserDefaults\.standard[ \t]*$", source),
            "Board.swift: missing UserDefaults store")
    for label, key in keys.items():
        require(re.search(rf'(?m)^  private let {label} = "{re.escape(key)}"[ \t]*$', source),
                f"Board.swift: missing UserDefaults key for {label}: {key}")


def macos_system_state(negative):
    require(sys.platform == "darwin", "the system-state probe requires macOS")
    validate_system_state_provider((ROOT / MODULE / "macos/Board.swift").read_text())
    print("PASS Board declares system-state appearance, observer lifecycle and defaults keys", flush=True)
    source = ROOT / "tools/native/SystemStateTest.swift"
    expected = "FAIL accessibility notification delivered after close"
    with tempfile.TemporaryDirectory(dir=ROOT if os.environ.get("PORT_ROOT") else None) as directory:
        work = Path(directory)
        if negative:
            original = source.read_text()
            removal = "    center.removeObserver(self, name: notification, object: nil)\n"
            require(original.count(removal) == 1, "expected one accessibility observer removal to omit")
            source = work / source.name
            source.write_text(original.replace(removal, ""))
        binary = work / "system-state-test"
        compile_result = subprocess.run(["xcrun", "swiftc", "-parse-as-library", "-o", binary, source], cwd=work)
        require(compile_result.returncode == 0, f"system-state probe did not compile (exit {compile_result.returncode})")
        if not negative:
            return subprocess.run([binary], cwd=work, timeout=30).returncode
        result = subprocess.run([binary], cwd=work, text=True, capture_output=True, timeout=30)
        print(result.stdout, end="", flush=True)
        print(result.stderr, end="", file=sys.stderr, flush=True)
        require(result.returncode == 1 and expected in result.stderr.splitlines(),
                "system-state negative control did not fail for the expected reason")
        return result.returncode


def macos_launch(negative):
    require(sys.platform == "darwin", "the launch routing probe requires macOS")
    source = ROOT / MODULE / "macos/LaunchRouting.swift"
    expected = "FAIL disposed router accepted launch intent after teardown"
    with tempfile.TemporaryDirectory(dir=ROOT if os.environ.get("PORT_ROOT") else None) as directory:
        work = Path(directory)
        if negative:
            original = source.read_text()
            guard = "    guard !disposed else { return [] }\n"
            require(original.count(guard) == 1, "expected one LaunchRouter disposal guard to remove")
            source = work / source.name
            source.write_text(original.replace(guard, ""))
        app = work / "LaunchRoutingProbe.app"
        binary = app / "Contents/MacOS/launch-routing-test"
        binary.parent.mkdir(parents=True)
        compile_result = subprocess.run(
            ["xcrun", "swiftc", "-parse-as-library", "-o", binary, source,
             ROOT / "tools/native/LaunchRoutingTest.swift"], cwd=work)
        require(compile_result.returncode == 0, f"launch probe did not compile (exit {compile_result.returncode})")
        plist_path = app / "Contents/Info.plist"
        plist_path.write_bytes(plistlib.dumps({
            "CFBundleIdentifier": "dev.exact.openpencil.launch-probe",
            "CFBundleExecutable": binary.name,
            "CFBundlePackageType": "APPL",
            "LSBackgroundOnly": True,
            "CFBundleDocumentTypes": [
                {
                    "CFBundleTypeName": "OpenPencil Document",
                    "CFBundleTypeRole": "Editor",
                    "LSHandlerRank": "Alternate",
                    "LSItemContentTypes": ["dev.exact.openpencil.fig", "dev.exact.openpencil.jam"],
                }
            ],
            "UTImportedTypeDeclarations": [
                {
                    "UTTypeIdentifier": "dev.exact.openpencil.fig",
                    "UTTypeDescription": "OpenPencil FIG Document",
                    "UTTypeConformsTo": ["public.data"],
                    "UTTypeTagSpecification": {"public.filename-extension": ["fig"]},
                },
                {
                    "UTTypeIdentifier": "dev.exact.openpencil.jam",
                    "UTTypeDescription": "OpenPencil JAM Document",
                    "UTTypeConformsTo": ["public.data"],
                    "UTTypeTagSpecification": {"public.filename-extension": ["jam"]},
                },
            ],
            "CFBundleURLTypes": [
                {
                    "CFBundleURLName": "dev.exact.openpencil.url",
                    "CFBundleURLSchemes": ["openpencil"],
                }
            ],
        }))
        lint = subprocess.run(["plutil", "-lint", plist_path], cwd=work, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        require(lint.returncode == 0, f"Info.plist lint failed: {lint.stdout.strip()}")
        sign = subprocess.run(["codesign", "--force", "--sign", "-", app], cwd=work, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        require(sign.returncode == 0, f"ad-hoc signing failed: {sign.stdout.strip()}")
        verify = subprocess.run(["codesign", "--verify", "--strict", app], cwd=work, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        require(verify.returncode == 0, f"signature verification failed: {verify.stdout.strip()}")
        if not negative:
            return subprocess.run([binary], cwd=work, timeout=30).returncode
        result = subprocess.run([binary], cwd=work, text=True, capture_output=True, timeout=30)
        print(result.stdout, end="", flush=True)
        print(result.stderr, end="", file=sys.stderr, flush=True)
        require(result.returncode == 1 and expected in result.stderr.splitlines(),
                "launch negative control did not fail for the expected reason")
        return result.returncode


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--json", action="store_true", help="format the report as JSON")
    probes = args.add_mutually_exclusive_group()
    probes.add_argument("--macos-fonts", action="store_true", help="exercise CoreText and the native font cache")
    probes.add_argument("--macos-fonts-negative-control", action="store_true", help="test without the cache generation guard")
    probes.add_argument("--macos-menus", action="store_true", help="exercise Contract declarations and AppKit menu routing")
    probes.add_argument("--macos-menus-negative-control", action="store_true", help="target the stale window in the menu probe")
    probes.add_argument("--macos-system-state", action="store_true", help="exercise AppKit appearance, notifications and defaults")
    probes.add_argument("--macos-system-state-negative-control", action="store_true", help="leave the accessibility observer registered")
    probes.add_argument("--macos-launch", action="store_true", help="exercise macOS file-association and deep-link launch routing")
    probes.add_argument("--macos-launch-negative-control", action="store_true", help="omit the LaunchRouter disposal guard")
    options = args.parse_args()
    check = "Desktop inventory"
    try:
        if options.macos_fonts or options.macos_fonts_negative_control:
            check = "macOS font probe"
            return macos_fonts(options.macos_fonts_negative_control)
        if options.macos_menus or options.macos_menus_negative_control:
            check = "macOS menu probe"
            return macos_menus(options.macos_menus_negative_control)
        if options.macos_system_state or options.macos_system_state_negative_control:
            check = "macOS system-state probe"
            return macos_system_state(options.macos_system_state_negative_control)
        if options.macos_launch or options.macos_launch_negative_control:
            check = "macOS launch probe"
            return macos_launch(options.macos_launch_negative_control)
        table = json.loads((ROOT / "tools/desktop/capabilities.json").read_text())
        validate_table(ROOT, table)
        manifest = json.loads((ROOT / "app/app.json").read_text())
        members = validate_admission(ROOT, manifest)
        negatives = negative_controls(ROOT, table)
        sdk = sdk_checks(ROOT, table)
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"{check} failed: {error}", file=sys.stderr)
        return 2 if (options.macos_menus_negative_control or options.macos_system_state_negative_control or
                     options.macos_launch_negative_control) else 1
    hosts = {host: {"view_admission": row["view_admission_status"],
                    "services": dict(Counter(service["status"] for service in row["services"].values()))}
             for host, row in table.items()}
    report = {"structural_admission": "passed", "hosts": hosts, "drawing_view": members,
              "negative_controls": negatives, "sdk": sdk}
    if options.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"Structural admission: passed ({len(hosts)} hosts, {len(SERVICES)} services per host; "
              f"drawing-view: {len(members['command'])} commands, {len(members['event'])} events)")
        for host, row in hosts.items():
            counts = ", ".join(f"{count} {status}" for status, count in row["services"].items())
            print(f"{host}: {row['view_admission']}; {counts}")
        for name, diagnostic in negatives.items():
            print(f"Negative control ({name}): rejected: {diagnostic}")
        if sdk["status"] == "skipped":
            print(f"skipped: {sdk['reason']}")
        for check in sdk["checks"]:
            diagnostic = f"; {check['diagnostic']}" if "diagnostic" in check else ""
            print(f"{check['command']}: exit {check['exit_code']}{diagnostic}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
