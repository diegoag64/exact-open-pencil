"""Compare board gestures and Markdown edits in pinned OpenPencil and AppKit."""
import argparse
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

from run import ROOT, SOURCE, WORK, runtime

PREFIX = "0302 R "
GESTURES = [("design", False), ("board", False), ("board", True)]
CONNECTOR_PREFIX = "0302 C "
PHASES = ["connected", "moved", "deleted", "restored", "jam-reopen", "jam-moved", "jam-resaved"]
POST_DRAW_PREFIX = "0302 P "
POST_DRAW_STEPS = ["shape", "stickyClick", "stickyDrag", "connector"]
MARKDOWN_PHASES = ["before", "edited", "undo", "redo", "reopen"]


def reference(visual_out):
    if not os.environ.get("PORT_ROOT"):
        raise SystemExit("Run the reference capture with tools/parity/scratch.py run")
    bun = Path(shutil.which(runtime())).resolve()
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        source = Path(tmp) / "reference"
        subprocess.run(["cp", "-cR", SOURCE.resolve(), source], check=True)
        # Honor OpenPencil's ignore rules during Tailwind's source scan.
        subprocess.run(["git", "init", "--quiet"], cwd=source, check=True)
        name = "board-mode-parity.spec.ts"
        shutil.copyfile(ROOT / "tools/parity/board-mode.spec.ts", source / "tests/e2e" / name)
        shutil.copy(ROOT / "tools/parity/spec-tokens.mjs", source / "tests/e2e")
        shutil.copy(ROOT / "tools/parity/spec-instance.mjs", source / "tests/e2e")
        env = dict(os.environ, OPENPENCIL_TEST_SERVER="app", OPENPENCIL_TEST_REUSE_SERVER="0",
                   SPEC_TOKENS=(ROOT / "tools/parity/spec-tokens.md").read_text(),
                   SPEC_LINKS=(ROOT / "tools/parity/spec-links.md").read_text(),
                   VITE_OPENPENCIL_CLOUD="off", PATH=str(bun.parent) + os.pathsep + os.environ["PATH"])
        if visual_out:
            env["BOARD_MODE_VISUAL_OUT"] = str(visual_out.resolve())
        if not (source / "packages/mcp/dist/tools.mjs").is_file():
            subprocess.run([bun, "run", "build:packages", "@open-pencil/mcp"],
                           cwd=source, env=env, check=True)
        subprocess.run([bun, "x", "--no-install", "playwright", "test", "--project=openpencil",
                        "--workers=1", "--reporter=list", name], cwd=source, env=env, check=True)


def read_entries(path, prefix):
    lines = (line.lstrip() for line in path.read_text().splitlines())
    return [json.loads(line[len(prefix):]) for line in lines if line.startswith(prefix)]


def compare_instances(args):
    paths = {"OpenPencil": args.reference, "AppKit": args.native}
    if args.web:
        paths["Web"] = args.web
    traces = {host: {"phases": read_entries(path, "0302 I "), "files": read_entries(path, "0302 B ")}
              for host, path in paths.items()}
    check = (ROOT / "tools/parity/check-instance.mjs").read_text()
    result = subprocess.run([runtime(), "-e", check], cwd=SOURCE, text=True,
                            input=json.dumps({"traces": traces, "control": args.negative_control}))
    if result.returncode:
        raise ValueError("Instance comparison failed")


def read_trace(path):
    entries = read_entries(path, PREFIX)
    if [(entry["mode"], entry.get("thin")) for entry in entries] != GESTURES:
        raise ValueError(f"{path.name}: expected design, board, and thin board host observations")
    return entries


def read_connector_trace(path):
    entries = read_entries(path, CONNECTOR_PREFIX)
    if [entry["phase"] for entry in entries] != PHASES:
        raise ValueError(f"{path.name}: expected connector phases {PHASES}")
    return {entry["phase"]: entry for entry in entries}


def read_post_draw_trace(path):
    entries = read_entries(path, POST_DRAW_PREFIX)
    if [entry["step"] for entry in entries] != POST_DRAW_STEPS:
        raise ValueError(f"{path.name}: expected shape, stickyClick, stickyDrag, and connector post-draw observations")
    return entries


def read_markdown_trace(path):
    entries = read_entries(path, "0302 M ")
    if [entry["phase"] for entry in entries] != MARKDOWN_PHASES:
        raise ValueError(f"{path.name}: expected Markdown edit, undo, redo and FIG reopen observations")
    # Session IDs differ across documents. Each host must keep its own block IDs in order.
    ids = entries[0]["tree"]["blockIds"]
    if len(ids) != 3 or len(set(ids)) != 3 or any(entry["tree"]["blockIds"] != ids for entry in entries):
        raise ValueError(f"{path.name}: generated block identities changed")
    return entries


def read_links(path):
    entries = read_entries(path, "0302 L ")
    if [entry["phase"] for entry in entries] != ["edited", "reopen"]:
        raise ValueError(f"{path.name}: expected link edit and FIG reopen observations")
    return entries


def compare_tokens(traces):
    markdown = (ROOT / "tools/parity/spec-tokens.md").read_text()
    blue = ("#0066FF", [0, 102, 255, 255])
    purple = ("#9933FF", [153, 51, 255, 255])
    add, change = "Add variable", "Update variable value"
    steps = [
        ("missing", None, "Edit spec", ""),
        ("resolved", blue, add, ""),
        ("undo-add", None, "Edit spec", add),
        ("redo-add", blue, add, ""),
        ("changed", purple, change, ""),
        ("undo-change", blue, add, change),
        ("redo-change", purple, change, ""),
        ("reopen", purple, "", ""),
    ]
    for host, entries in traces.items():
        if [entry["phase"] for entry in entries] != [step[0] for step in steps]:
            raise ValueError(f"{host}: incomplete token history")
        first = entries[0]["data"]
        variable = entries[1]["data"]["variableId"]
        if not variable or len(first["blockIds"]) != 3 or len(set(first["blockIds"])) != 3:
            raise ValueError(f"{host}: missing token or generated blocks")
        if host == "OpenPencil":
            rewritten = markdown.replace("{colors.accent}", ':token{name="colors/accent"}')
            if entries[-1]["editorSource"] != rewritten:
                raise ValueError("Pinned Code panel changed its token readback")
        for entry, (phase, value, undo, redo) in zip(entries, steps):
            data = entry["data"]
            if entry["markdown"] != markdown or (entry["undo"], entry["redo"]) != (undo, redo):
                raise ValueError(f"{host} {phase}: changed Markdown or token history")
            if any(data[key] != first[key] for key in ("collectionId", "modeId", "blockIds")):
                raise ValueError(f"{host} {phase}: token or block identity changed")
            rows = [[["Theme", None], ["Mode 1", None]]]
            if value:
                label, swatch = value
                text = "Accent ●\u2009" + label
                runs = [[7, 1, variable, swatch], [8, 8, variable, None]]
                rows.append([["colors/accent", None], [label, swatch]])
            else:
                text = "Accent {colors.accent}"
                runs = [[7, 15, "{colors.accent}", None]]
            if data["variableId"] != (variable if value else None) or data["text"] != text or data["runs"] != runs:
                raise ValueError(f"{host} {phase}: unexpected token or binding {data!r}")
            if data["rows"] != rows:
                raise ValueError(f"{host} {phase}: unexpected token table {data['rows']!r}")


def read_exports(path):
    entries = read_entries(path, "0302 E ")
    if [entry["format"] for entry in entries] != ["md", "spec", "design-md"]:
        raise ValueError(f"{path.name}: expected Markdown, bundle and DESIGN.md exports")
    return {"markdown": entries[0]["data"], "bundle": json.loads(entries[1]["data"]),
            "design": entries[2], "imports": read_entries(path, "0302 D ")}


def compare_design(host, files):
    pinned = host == "OpenPencil"
    filename = "Spec.md" if pinned else "DESIGN.md"
    name = "" if pinned else "name: Theme\n"
    header = f"---\nversion: alpha\n{name}colors:\n  accent: '#9933FF'\n---"
    markdown = header + "\n\n" + files["markdown"]
    if files["design"]["fileName"] != filename or files["design"]["data"] != markdown:
        raise ValueError(f"{host}: unexpected DESIGN.md filename, front matter or body")
    headings = [["TEXT", header], ["TEXT", "Theme colors"]]
    color = {"r": 0.6, "g": 0.2, "b": 1, "a": 1}
    label = "Accent ●\u2009#9933FF"
    imports = files["imports"]
    if pinned:
        # The app suggests Spec.md. Renaming selects Core's design reader,
        # but the unnamed collection still leaves the Theme directive raw.
        expected = []
        for path, reader in [(filename, "md"), ("DESIGN.md", "design-md")]:
            design = reader == "design-md"
            blocks = [[kind, text, 0] for kind, text in headings]
            blocks.append(["TEXT", label if design else "Accent colors/accent", 0])
            blocks.append(["TEXT", '::tokens{collection="Theme"}\n::', 0])
            expected.append({"name": path, "sourceFormat": reader, "markdown": markdown,
                             "collections": ["Design"] if design else [],
                             "variables": [["colors/accent", [color]]] if design else [], "blocks": blocks})
        if imports != expected:
            raise ValueError("OpenPencil: changed Markdown or DESIGN.md reimport")
        return

    if len(imports) != 1 or imports[0]["markdown"] != markdown:
        raise ValueError(f"{host}: reimport changed DESIGN.md source")
    data = imports[0]["data"]
    variable = data["variableId"]
    swatch = [153, 51, 255, 255]
    if len(data["blockIds"]) != 4 or len(set(data["blockIds"])) != 4 or data["headings"] != headings:
        raise ValueError(f"{host}: unexpected DESIGN.md generated blocks")
    if not variable or data["value"] != swatch or data["text"] != label or data["runs"] != [
            [7, 1, variable, swatch], [8, 8, variable, None]]:
        raise ValueError(f"{host}: unexpected DESIGN.md token value or binding")
    if data["rows"] != [[["Theme", None], ["Mode 1", None]], [["colors/accent", None], ["#9933FF", swatch]]]:
        raise ValueError(f"{host}: unexpected DESIGN.md token table")


def compare_exports(exports):
    source = (ROOT / "tools/parity/spec-tokens.md").read_text()
    named = source.replace("{colors.accent}", ':token{name="colors/accent"}')
    purple = {"text": "#9933FF", "color": "#9933FF"}
    expected = {
        "format": "openpencil.spec/1",
        "markdown": named,
        "tokens": {"colors/accent": purple},
        "tables": {"Theme": {"name": "Theme", "modes": ["Mode 1"],
                             "rows": [{"name": "colors/accent", "values": [purple]}]}},
        "instances": {},
    }
    for host, files in exports.items():
        if files["markdown"] != (named if host == "OpenPencil" else source):
            raise ValueError(f"{host}: unexpected Markdown export {files['markdown']!r}")
        if files["bundle"] != expected:
            raise ValueError(f"{host}: unexpected spec bundle {files['bundle']!r}")
        compare_design(host, files)


def compare_links(traces):
    # Both hosts reuse Core. Detect shared failures, including stripping every link.
    markdown = (ROOT / "tools/parity/spec-links.md").read_text()
    # The pinned Code panel rewrites untouched FIG runs. Compare Exact to the
    # saved source and track the upstream panel discrepancy separately.
    rewritten = markdown.replace("[Missing][lost]", r"\[Missing\]lost").replace(
        "[Guide][docs]", "[Guide](https://example.test/guide)").replace("[Unsafe]", r"\[Unsafe\]")
    if [entry["editorSource"] for entry in traces["OpenPencil"]] != [markdown, rewritten]:
        raise ValueError("Pinned Code panel changed its Markdown readback")
    blocks = [
        {"text": "Release links", "runs": []},
        {"text": "Color {colors.none} and [Missing]lost.", "runs": [
            {"start": 6, "length": 13, "token": "{colors.none}"}]},
        {"text": "See Guide and [Unsafe](javascript:noop).", "runs": [
            {"start": 4, "length": 5, "decoration": "UNDERLINE",
             "link": {"type": "URL", "value": "https://example.test/guide"}}]},
    ]
    for host, entries in traces.items():
        for entry in entries:
            phase = entry["phase"]
            if entry["markdown"] != markdown:
                raise ValueError(f"{host} {phase}: changed Markdown link source")
            if entry["blocks"] != blocks:
                raise ValueError(f"{host} {phase}: unexpected link text or runs: {entry['blocks']!r}")


def same(a, b):
    """Equality with 0.01 document units for numbers, also inside SVG path data."""
    if isinstance(a, dict):
        return isinstance(b, dict) and a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return isinstance(b, list) and len(a) == len(b) and all(map(same, a, b))
    if isinstance(a, str):
        number = r"-?\d+(?:\.\d+)?(?:e-?\d+)?"
        return (isinstance(b, str) and re.sub(number, "#", a) == re.sub(number, "#", b)
                and same([float(n) for n in re.findall(number, a)],
                         [float(n) for n in re.findall(number, b)]))
    if isinstance(a, (int, float)):
        return isinstance(b, (int, float)) and math.isclose(a, b, rel_tol=0, abs_tol=0.01)
    return a == b


def compare_connector(source, native):
    for phase in PHASES:
        expected, actual = source[phase], native[phase]
        for field in ("a", "b", "connector"):
            a, b = expected.get(field), actual.get(field)
            if a and b and field == "connector":
                for part in ("box", "start", "end", "path"):
                    if not same(a.get(part), b.get(part)):
                        raise ValueError(f"{expected['phase']} connector {part}: "
                                         f"OpenPencil {a.get(part)!r}, AppKit {b.get(part)!r}")
            elif not same(a, b):
                raise ValueError(f"{expected['phase']} {field}: OpenPencil {a!r}, AppKit {b!r}")

    # A shared serialization loss would also match across hosts.
    for host, trace in (("OpenPencil", source), ("AppKit", native)):
        for before, after in (("restored", "jam-reopen"), ("connected", "jam-moved"),
                              ("jam-moved", "jam-resaved")):
            for field in ("a", "b", "connector"):
                if not trace[before].get(field) or not same(trace[before][field], trace[after].get(field)):
                    raise ValueError(f"{host} {after} {field} differs from {before}")


def compare(source, native):
    for expected, actual in zip(source, native):
        for field in ("tool", "type", "shapeKind", "box"):
            a, b = expected[field], actual[field]
            if not same(a, b):
                gesture = "thin board" if expected["thin"] else expected["mode"]
                raise ValueError(f"{gesture} {field}: OpenPencil {a!r}, AppKit {b!r}")


def compare_post_draw(source, native):
    for expected, actual in zip(source, native):
        step = expected["step"]
        fields = (
            ("toolAfterDraw", "selectionCountAfterDraw", "toolAfterV")
            if step == "connector"
            else ("editingBeforeEscape", "toolAfterDraw", "selectionCountAfterEscape", "text", "box")
        )
        for field in fields:
            a, b = expected.get(field), actual.get(field)
            if not same(a, b):
                raise ValueError(f"post-draw {step} {field}: OpenPencil {a!r}, AppKit {b!r}")


def compare_markdown(source, native):
    def compare_tree(path, a, b):
        for field in ("type", "text", "lists"):
            if a[field] != b[field]:
                raise ValueError(f"{path} {field}: OpenPencil {a[field]!r}, AppKit {b[field]!r}")
        if not same(a["box"], b["box"]):
            raise ValueError(f"{path} bounds: OpenPencil {a['box']}, AppKit {b['box']}")
        if len(a["children"]) != len(b["children"]):
            raise ValueError(f"{path}: different child counts")
        for index, (left, right) in enumerate(zip(a["children"], b["children"])):
            compare_tree(f"{path}/{index}", left, right)

    for expected, actual in zip(source, native):
        phase = expected["phase"]
        for field in ("markdown", "undo", "redo"):
            if expected[field] != actual[field]:
                raise ValueError(f"{phase} {field}: OpenPencil {expected[field]!r}, AppKit {actual[field]!r}")
        if expected["tree"]["kinds"] != actual["tree"]["kinds"]:
            raise ValueError(f"{phase}: different Markdown block kinds")
        compare_tree(f"{phase} spec", expected["tree"], actual["tree"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("reference").add_argument("--visual-out", type=Path)
    comparison = commands.add_parser("compare")
    comparison.add_argument("reference", type=Path)
    comparison.add_argument("native", type=Path)
    comparison.add_argument("--web", type=Path, help="Include the Exact web workspace spec traces")
    comparison.add_argument("--negative-control", nargs="?", const="width",
                            choices=("width", "binding", "route", "jam-binding", "jam-route", "jam-shared",
                                     "post-draw-text", "post-draw-tool", "sticky-drag",
                                     "markdown-source", "markdown-tree", "markdown-bounds", "markdown-history",
                                     "broken-reference", "missing-token", "unsafe-link", "safe-link",
                                     "token-binding", "token-undo", "token-table", "token-swatch",
                                     "token-history", "token-source", "export-source", "bundle-markdown",
                                     "bundle-token", "bundle-table", "design-name", "design-reader",
                                     "design-body", "design-value", "design-table", "instance-binding",
                                     "instance-key", "instance-missing", "instance-pixel",
                                     "swap-undo", "swap-binding", "swap-markdown", "swap-key", "swap-image"))
    args = parser.parse_args()
    if args.action == "reference":
        reference(args.visual_out)
    else:
        try:
            source, native = read_trace(args.reference), read_trace(args.native)
            source_connector = read_connector_trace(args.reference)
            native_connector = read_connector_trace(args.native)
            source_post = read_post_draw_trace(args.reference)
            native_post = read_post_draw_trace(args.native)
            source_markdown = read_markdown_trace(args.reference)
            native_markdown = read_markdown_trace(args.native)
            links = {"OpenPencil": read_links(args.reference), "AppKit": read_links(args.native)}
            tokens = {"OpenPencil": read_entries(args.reference, "0302 T "),
                      "AppKit": read_entries(args.native, "0302 T ")}
            exports = {"OpenPencil": read_exports(args.reference), "AppKit": read_exports(args.native)}
            if args.web:
                links["Web"] = read_links(args.web)
                tokens["Web"] = read_entries(args.web, "0302 T ")
                exports["Web"] = read_exports(args.web)
            if args.negative_control == "width":
                native[1]["box"][2] += 1
            elif args.negative_control == "binding":
                native_connector["restored"]["connector"]["end"]["node"] = "a"
            elif args.negative_control == "route":
                restored = native_connector["restored"]["connector"]
                restored["path"] = re.sub(
                    r"M(-?[\d.]+)", lambda m: f"M{float(m[1]) + 1}", restored["path"], count=1)
            elif args.negative_control == "jam-binding":
                native_connector["jam-reopen"]["connector"]["start"]["node"] = "b"
            elif args.negative_control == "jam-route":
                stale = native_connector["jam-reopen"]["connector"]["path"]
                native_connector["jam-resaved"]["connector"]["path"] = stale
            elif args.negative_control == "jam-shared":
                for trace in (source_connector, native_connector):
                    trace["jam-resaved"]["connector"]["end"]["magnet"] = "CENTER"
            elif args.negative_control == "post-draw-text":
                native_post[0]["text"] = ""
            elif args.negative_control == "post-draw-tool":
                native_post[3]["toolAfterDraw"] = "SELECT"
            elif args.negative_control == "sticky-drag":
                native_post[2]["box"][2] += 1
            elif args.negative_control == "markdown-source":
                native_markdown[4]["markdown"] = native_markdown[4]["markdown"].rstrip()
            elif args.negative_control == "markdown-tree":
                native_markdown[1]["tree"]["children"][1]["text"] = "Verify the workspace."
            elif args.negative_control == "markdown-bounds":
                native_markdown[3]["tree"]["children"][2]["box"][1] += 1
            elif args.negative_control == "markdown-history":
                native_markdown[2]["redo"] = ""
            elif args.negative_control == "broken-reference":
                links["AppKit"][1]["blocks"][1]["text"] = "Color {colors.none} and Missing."
            elif args.negative_control == "missing-token":
                links["AppKit"][1]["blocks"][1]["runs"] = []
            elif args.negative_control == "unsafe-link":
                for trace in links.values():
                    trace[0]["blocks"][2]["runs"].append({
                        "start": 15, "length": 6, "link": {"type": "URL", "value": "javascript:noop"}})
            elif args.negative_control == "safe-link":
                links["Web" if args.web else "AppKit"][1]["blocks"][2]["runs"] = []
            elif args.negative_control == "token-binding":
                tokens["AppKit"][1]["data"]["runs"][0][2] = "{colors.accent}"
            elif args.negative_control == "token-undo":
                tokens["AppKit"][2]["data"]["rows"] = tokens["AppKit"][1]["data"]["rows"]
            elif args.negative_control == "token-table":
                for trace in tokens.values():
                    trace[4]["data"]["rows"] = trace[3]["data"]["rows"]
            elif args.negative_control == "token-swatch":
                tokens["Web" if args.web else "AppKit"][-1]["data"]["rows"][1][1][1] = None
            elif args.negative_control == "token-history":
                tokens["AppKit"][5]["redo"] = ""
            elif args.negative_control == "token-source":
                tokens["AppKit"][-1]["markdown"] = tokens["OpenPencil"][-1]["editorSource"]
            elif args.negative_control == "export-source":
                exports["AppKit"]["markdown"] = exports["OpenPencil"]["markdown"]
            elif args.negative_control == "bundle-markdown":
                exports["AppKit"]["bundle"]["markdown"] = exports["AppKit"]["markdown"]
            elif args.negative_control == "bundle-token":
                exports["Web" if args.web else "AppKit"]["bundle"]["tokens"]["colors/accent"]["color"] = "#0066FF"
            elif args.negative_control == "bundle-table":
                for files in exports.values():
                    files["bundle"]["tables"]["Theme"]["rows"] = []
            elif args.negative_control == "design-name":
                file = exports["AppKit"]["design"]
                file["data"] = file["data"].replace("name: Theme\n", "")
            elif args.negative_control == "design-reader":
                exports["OpenPencil"]["imports"][1]["sourceFormat"] = "md"
            elif args.negative_control == "design-body":
                imported = exports["AppKit"]["imports"][0]
                imported["markdown"] = imported["markdown"].replace("{colors.accent}", "#9933FF")
            elif args.negative_control == "design-value":
                exports["Web" if args.web else "AppKit"]["imports"][0]["data"]["value"][0] = 0
            elif args.negative_control == "design-table":
                for host in exports.keys() - {"OpenPencil"}:
                    exports[host]["imports"][0]["data"]["rows"] = []
            compare(source, native)
            compare_connector(source_connector, native_connector)
            compare_post_draw(source_post, native_post)
            compare_markdown(source_markdown, native_markdown)
            compare_links(links)
            compare_tokens(tokens)
            compare_exports(exports)
            compare_instances(args)
        except ValueError as error:
            sys.exit(str(error))
        print("Design and board R: AppKit matches OpenPencil tool, node kind and bounds")
        print("Token binding, color and table through undo, redo and FIG reopen:", ", ".join(tokens))
        print("Reopened Markdown preserves Exact source, spec bundles match the named token and table:", ", ".join(exports))
        print("DESIGN.md export and reimport checked for source, token value and Theme table:", ", ".join(exports))
        print("Connected shape move, delete and undo: AppKit matches OpenPencil bounds, bindings and route")
        print("JAM reopen, move back and second reopen: both hosts preserve bounds, bindings and route")
        print("Post-draw typing, sticky drag sizing, and connector tool retention: AppKit matches OpenPencil")
        print("Markdown edit, undo, redo and FIG reopen: AppKit matches OpenPencil source, tree, bounds and history")
        print("Broken references and link runs match after edit and FIG reopen in " + ", ".join(links))
        print("Exact preserves the recorded Markdown that the pinned Code panel rewrites on reopen")
