"""Build the Exact web workspace or verify the first FIG exchange."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import ROOT, SOURCE, WORK, LEDGER, check_asset, runtime

PIN = "d877907df39692c7011633d9f3a63171c44d919d"
SDK = Path(os.environ.get("EXACT_ROOT", Path.home() / ".exact/sdk" / PIN)).resolve()
CLI = SDK / "target/release/exact"
FIXTURE = "tests/fixtures/gold-preview.fig"


def bundle_palette(destination, native=False):
    # Run the pinned framework-independent search helper on both UI threads.
    args = ["--format=iife", "--global-name=Palette"] if native else ["--format=esm"]
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", *args,
                    "--outfile=" + str(destination)], cwd=SOURCE, check=True,
                   input=(ROOT / "engine/palette.mjs").read_bytes())


def diagnostic_messages():
    # Share the pinned local event templates across hosts in every locale.
    i18n = SOURCE / "packages/vue/src/i18n"
    defaults = (i18n / "messages/diagnostics.ts").read_text()
    section = defaults[defaults.index("  chatCompleted:"):defaults.index("  showMore:")]
    english = dict(re.findall(r"^  (\w+): (?:params\()?'([^']+)'\)?,", section, re.M))
    if len(english) != len(section.splitlines()):
        raise ValueError("Review updated diagnostics message templates")
    del english["preparationStorageOpen"]
    for key in ("reportEmail", "reportEmailHint", "reportEmailInvalid"):
        english[key] = re.search(rf"^  {key}: '([^']+)',", defaults, re.M)[1]
    labels = {"en": english}
    for path in sorted((i18n / "locales").glob("*/diagnostics.json")):
        messages = json.loads(path.read_text())
        labels[path.parent.name] = {key: messages[key] for key in english}
    return labels


def bundle_diagnostics(destination):
    # Keep the pinned recorder, schema and IndexedDB queue. Background writes
    # may fall back to memory, but explicit deletions must report failure.
    source = SOURCE / "src/app/diagnostics"
    with tempfile.TemporaryDirectory(dir=WORK) as path:
        stage = Path(path)
        (stage / "events").mkdir()
        for module in ("idb.ts", "events/ai.ts", "events/schema.ts", "events/document.ts",
                       "events/runtime.ts", "events/preparation.ts", "summary.ts"):
            shutil.copyfile(source / module, stage / module)
        shutil.copyfile(ROOT / "engine/diagnostics-runtime.mjs", stage / "error.js")
        labels = diagnostic_messages()
        recorder = (source / "recorder.ts").read_text()
        queued_write = "pendingWrites.then(operation)"
        if recorder.count(queued_write) != 1:
            raise ValueError("Review updated diagnostics write queue")
        recorder = recorder.replace(queued_write, "queueDiagnostics(pendingWrites, operation)")
        for operation in ("clear()", "prune(retention)"):
            queued = f"enqueue(() => getStore().{operation})\n    await pendingWrites"
            if recorder.count(queued) != 1:
                raise ValueError(f"Review updated diagnostics {operation}")
            recorder = recorder.replace(queued, f"await deleteFromStore(() => getStore().{operation})")
        recorder += """
function deleteFromStore(operation: () => Promise<void>) {
  const deletion = queueDiagnostics(pendingWrites, () => {
    if (getStore() === memoryStore && typeof indexedDB !== 'undefined')
      store = createIDBDiagnosticsStore()
    return operation()
  })
  pendingWrites = deletion.catch(() => {})
  return deletion
}
"""
        (stage / "recorder.ts").write_text("import { queueDiagnostics } from './settings.js'\n" + recorder)
        shutil.copyfile(ROOT / "engine/diagnostics-settings.mjs", stage / "settings.js")
        shutil.copyfile(ROOT / "engine/report-preview.mjs", stage / "report-preview.mjs")
        subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                        "--alias:@/app/document/recovery/session=./error.js",
                        '--define:__OPENPENCIL_APP_VERSION__="Exact port"',
                        "--alias:@=" + str(SOURCE / "src"), "--outfile=" + str(destination)],
                       cwd=stage, check=True, env=dict(os.environ, NODE_PATH=str(SOURCE / "node_modules")),
                       input=(b'export { summarizeDiagnosticEvent } from "./summary.ts";'
                              b'export { problemPreview, invalidReportEmail } from "./report-preview.mjs";'
                              b'export { parseUserAgent } from "@/app/shell/support/detect";'
                              b'export const diagnosticMessages = ' + json.dumps(labels).encode() + b';'
                              b'export { recordChatCompleted, recordChatFailed, recordChatStopped } from "./events/ai.ts";'
                              b'export { recordDocumentFailure } from "./events/document.ts";'
                              b'export { recordPreparationOutcome } from "./events/preparation.ts";'
                              b'export { recordRuntimeError } from "./events/runtime.ts";'
                              b'export { diagnostics, recordDiagnostic } from "./recorder.ts";'
                              b'export { diagnosticsChanges, diagnosticsKey, diagnosticsState, setDiagnostics, retentionKey,'
                              b' getDiagnosticsRetention, setDiagnosticsRetention } from "./settings.js";'))


def bundle_web_helpers(folder):
    bundle_diagnostics(folder / "diagnostics.mjs")
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", ROOT / "engine/room-browser-transport.mjs",
                    "--bundle", "--format=esm", "--outfile=" + str(folder / "rooms.mjs")],
                   env=dict(os.environ, NODE_PATH=str(SOURCE / "node_modules")), check=True)
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(folder / "room-info.mjs")], cwd=ROOT / "engine", check=True,
                   env=dict(os.environ, NODE_PATH=str(SOURCE / "node_modules")),
                   input=(b'export * from "./room-info.mjs";'
                          b'export { generateGuestName } from "../.parity/source/src/app/collab/guest-name.ts";'
                          b'export { listCommentThreads } from "@open-pencil/scene-graph/comments";'))
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(folder / "transfer.mjs")],
                   cwd=ROOT / "engine", check=True,
                   input=(b'export { bindWebWorkspace } from "./transfer-workspace.mjs";'
                          b'export { DEFAULT_MAX_PAYLOAD_BYTES } from "./transfer-format.mjs";'
                          b'export { captureWebTransfer, readWebTransfer, writeWebSelection } from "./transfer-providers.mjs";'
                          b'export { fetchStockPhotoBytes, iconPreviewUrl, reportStockPhotoUse, searchIcons, searchStockPhotos } from "./transfer-media.mjs";'))
    # This browser-only module has no Vue dependency. Load it on demand.
    subprocess.run([SOURCE / "node_modules/.bin/esbuild",
                    "packages/vue/src/canvas/surface/shader/rasterizer.ts",
                    "--bundle", "--format=esm", "--outfile=" + str(folder / "shaders.mjs")],
                   cwd=SOURCE, check=True)
    bundle_palette(folder / "palette.mjs")
    locales = SOURCE / "packages/vue/src/i18n/locales"
    # TokenInspector's paste parser, browser validator, number units and translated fields.
    css_labels = {}
    for path in sorted(locales.glob("*/variables/panel.json")):
        messages = json.loads(path.read_text())
        css_labels[path.parent.parent.name] = {key: messages[key] for key in (
            "cssName", "cssNameHint", "cssNameInvalid", "unit", "unitAuto",
            "expression", "expressionHint", "addExpression", "removeExpression",
            "useVariable", "searchVariables", "noMatchingVariables",
            "cssExpressionUnclosed", "cssExpressionSyntax", "cssExpressionNegated",
            "cssExpressionUnknownToken", "cssExpressionInvalid")}
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--external:node:*", "--outfile=" + str(folder / "variable-css.mjs")], cwd=SOURCE, check=True, text=True,
                   input=('export { parseCSSName } from "./packages/dom-css/src/tokens/names.ts";'
                          'export { cssExpressionProblem, cssTokenProperty, cssValueTokens } from "./packages/dom-css/src/tokens/expression.ts";'
                          'export { tokenNumberToCSS } from "./packages/dom-css/src/tokens/values.ts";'
                          'export { cssExpressionPreview } from "./src/app/editor/tokens/css-expression.ts";'
                          'export { fuzzySearch } from "./packages/vue/src/shared/search/fuzzy.ts";'
                          'export { TOKEN_UNITS } from "@open-pencil/scene-graph";'
                          'export { tokenNumberFromUnit, tokenNumberInUnit } from "@open-pencil/scene-graph/variables";'
                          'import { createTokenValidator, parseWithBrowser } from "./packages/dom-css/src/tokens/validate.ts";'
                          'import { variablesMessageDefaults } from "./packages/vue/src/i18n/messages/variables/panel.ts";'
                          'export const validator = createTokenValidator(parseWithBrowser);'
                          'export const cssLabels = { en: variablesMessageDefaults, ...' + json.dumps(css_labels) + ' };'))
    # The pinned token editor's preset order, translated names and curve math.
    translations = {path.parent.parent.name: json.loads(path.read_text())
                    for path in sorted(locales.glob("*/variables/easing.json"))}
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(folder / "easing-data.mjs")], cwd=SOURCE, check=True, text=True,
                   input=('export { CURVE_PRESETS, SPRING_PRESETS, listedCurve } from "./src/components/variables/easing/presets.ts";'
                          'export { easingBezier, easingPreset, easingSpring, springBounce, springWithBounce } from "./packages/scene-graph/src/variables/easing.ts";'
                          'export { parseCSSEasing } from "./packages/scene-graph/src/css/motion.ts";'
                          'export { variableEasingMessageDefaults } from "./packages/vue/src/i18n/messages/variables/easing.ts";'
                          'export const easingTranslations = ' + json.dumps(translations)))
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", ROOT / "engine/drafts.mjs", "--bundle",
                    "--format=esm", "--outfile=" + str(folder / "drafts.mjs")], cwd=SOURCE, check=True)
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(folder / "text-input.mjs")], cwd=SOURCE, check=True,
                   input=(b'export { nextGraphemeBoundary, previousGraphemeBoundary } from "./packages/core/src/text/graphemes.ts";'
                          b'export { paragraphIndexAt, paragraphStylesAfterEdit } from "./packages/scene-graph/src/text/paragraphs.ts";'
                          b'export { evaluateNumberExpression, normalizeNumberValue, stepNumberValue } from "./packages/vue/src/controls/number-expression/evaluate.ts";'
                          b'export { colorToHexRaw, parseColor, tryParseColor, rgba255ToColor, convertColor, colorToProfileCSS } from "./packages/scene-graph/src/color/index.ts";'
                          b'export { convertToHsb, convertToHsl, convertToRgb, colorToHex as sliderHex } from "./node_modules/reka-ui/src/shared/color/convert.ts";'
                          b'export { getSliderGradient } from "./node_modules/reka-ui/src/shared/color/gradient.ts";'
                          b'export { linkFromInput } from "./packages/core/src/text/links.ts";'
                          b'export { resolveTextDirection } from "./packages/scene-graph/src/text/direction.ts";'))
    # Settings counts and clears the fonts that the document workers keep.
    subprocess.run([SOURCE / "node_modules/.bin/esbuild",
                    "--bundle", "--format=esm", "--outfile=" + str(folder / "font-store.mjs")],
                   input=(ROOT / "engine/font-cache.mjs").read_bytes(),
                   cwd=SOURCE, check=True)
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(folder / "hits.mjs")], cwd=SOURCE, check=True,
                   input=(b'export { hitsShape, strokeReach } from "./packages/scene-graph/src/outline/hit.ts";'
                          b'export { polygonVertices } from "./packages/scene-graph/src/geometry.ts";'
                          b'export { traceSmoothRect } from "./packages/scene-graph/src/paths/smooth-corners.ts";'
                          b'export { svgPathSink } from "./packages/scene-graph/src/paths/sink.ts";'
                          b'export { nodeCornerRadii } from "./packages/scene-graph/src/corners.ts";'
                          b'export { LAYER_HIT_PAD } from "./packages/core/src/constants.ts";'))
    # Reuse the move resolver without the Core barrel's platform loaders.
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--alias:@open-pencil/core/constants=./packages/core/src/constants.ts",
                    "--alias:@open-pencil/core=./packages/core/src/editor/views/profile.ts",
                    "--alias:@open-pencil/scene-graph/snap=./packages/scene-graph/src/snap.ts",
                    "--alias:@open-pencil/scene-graph/coordinate=./packages/scene-graph/src/coordinate.ts",
                    "--outfile=" + str(folder / "snap.mjs")], cwd=SOURCE, check=True,
                   input=(b'export { resolveObjectPixelSnap } from "./packages/vue/src/shared/input/snap/resolve.ts";'
                          b'export { computeSelectionBounds } from "./packages/scene-graph/src/snap.ts";'))
    # Only the four viewport cursors. Avoid the image decoders imported by
    # the full tool-cursor registry.
    cursors = 'export { IS_WEBKITGTK } from "./packages/core/src/constants.ts";'
    for name, asset in [("openHand", "hand"), ("closedHand", "hand-grab"),
                        ("zoomIn", "zoom-in"), ("zoomOut", "zoom-out")]:
        cursors += f'export {{ default as {name} }} from "./packages/vue/src/shared/assets/cursors/{asset}.svg";'
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm", "--loader:.svg=text",
                    "--outfile=" + str(folder / "cursors.mjs")], cwd=SOURCE, check=True,
                   input=cursors.encode())
    # The Zoom tool only needs NO_INSETS from Core. Importing the entire
    # barrel would also pull in native font and shader loaders.
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--alias:@open-pencil/core=./packages/core/src/editor/viewport/actions.ts",
                    "--outfile=" + str(folder / "zoom.mjs")], cwd=SOURCE, check=True,
                   input=(b'export { startZoomDrag } from "./packages/vue/src/shared/input/zoom.ts";'
                          b'export { isPastPointerDragThreshold } from "./packages/vue/src/shared/input/drag-threshold.ts";'
                          b'export { ZOOM_DIVISOR, ZOOM_SCALE_MIN, ZOOM_SCALE_MAX } from "./packages/core/src/constants.ts";'
                          b'export { tileWorldSize, exactTileLevel } from "./packages/core/src/canvas/renderer/tiles/geometry.ts";'
                          b'export { groupMarks } from "./packages/core/src/canvas/marks/group.ts";'
                          b'export { panelNumber } from "./packages/core/src/geometry/figma.ts";'
                          b'export { hasTransformHandles } from "./packages/core/src/geometry/transform-zones.ts";'
                          b'export { SIZE_FONT_SIZE, SIZE_PILL_PADDING_X, SIZE_PILL_PADDING_Y, SIZE_PILL_HEIGHT, '
                          b'SIZE_PILL_RADIUS, SIZE_PILL_TEXT_OFFSET_Y } from "./packages/core/src/constants.ts";'
                          b'export { computeBounds } from "./packages/scene-graph/src/geometry.ts";'
                          b'export { fitViewport, SELECTION_INSETS } from "@open-pencil/core";'))
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "src/app/editor/canvas/minimap/geometry.ts",
                    "--outfile=" + str(folder / "minimap.mjs")], cwd=SOURCE, check=True)
    # Keep the wheel calculator and touch inertia without Vue event bindings.
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(folder / "wheel.mjs")], cwd=SOURCE, check=True,
                   input=(b'export { createWheelSteps, PINCH_SCALE_EXPONENT } from "./packages/vue/src/shared/input/wheel.ts";'
                          b'export { createPanMomentum, pannedAfterPinch } from "./packages/vue/src/shared/input/pan/momentum.ts";'))


def palette_notices(folder):
    shutil.copyfile(SOURCE / "packages/scene-graph/node_modules/es-toolkit/LICENSE", folder / "es-toolkit-LICENSE.txt")
    shutil.copyfile(SOURCE / "LICENSE", folder / "OpenPencil-LICENSE.txt")
    shutil.copyfile(SOURCE / "packages/vue/node_modules/fuse.js/LICENSE", folder / "Fuse-LICENSE.txt")


def build(work, dist, fixed, *, effect_undo=False, fill_undo=False, settle_frame=False, edit_content=False,
          automation=False, automation_projection_control=False, automation_reopen_control=False,
          agents=False, agents_refresh_control=False):
    app = shutil.copytree(ROOT / "app", work / "app")
    if effect_undo or fill_undo or settle_frame or edit_content:
        workspace = app / "modules/workspace/web/index.mjs"
        if edit_content:
            source = workspace.read_text()
            anchor = 'message.op === "apply" && ["formatText",'
            if source.count(anchor) != 1:
                raise ValueError("Missing effect input hook in workspace")
            workspace.write_text(source.replace(anchor, 'message.op === "apply" && ["testEditContent", "formatText",'))
        content_hook = ('    window.testEditContent = (id, changes) => this.apply({ kind: "testEditContent", id, changes });\n'
                        if edit_content else "")
        fill_hook = '    window.testSetShaderPaint = intent => this.apply(intent);\n' if fill_undo else ""
        with workspace.open("a") as module:
            module.write('\nroster["drawing-view"].view = class extends Workspace {\n'
                         '  constructor(...args) {\n'
                         '    super(...args);\n'
                         '    window.testSetShaderEffect = intent => this.apply(intent);\n'
                         f"{content_hook}"
                         f"{fill_hook}"
                         '  }\n'
                         '};\n')
    bundle_web_helpers(app / "modules/workspace/web")
    if agents:
        workspace = app / "modules/workspace/web/index.mjs"
        if agents_refresh_control:
            source = workspace.read_text()
            anchor = "if (data.agentChanged) this.refreshAutomationTab(tabId, tab);"
            assert source.count(anchor) == 1
            workspace.write_text(source.replace(anchor, ""))
        with workspace.open("a") as module:
            module.write("""
roster["drawing-view"].view = class extends Workspace {
  constructor(...args) {
    super(...args);
    window.testCreate = intent => this.apply(intent);
    window.testCommand = (name, args) => this.command(name, args);
    window.testAttachAgent = (id, port) => this.attachAgentPort(id, port);
    window.testAgentControl = (id, action, prompt) => this.agentControl(id, action, prompt);
    window.testAgentState = id => this.tabs.get(id)?.agent;
    window.testAgentBox = (id, nested = false) => {
      const row = this.tabs.get(id).state.rows[0];
      const { x, y, width, height } = nested ? row.parts[0] : row;
      return [x, y, width, height];
    };
    window.testAutomationProjection = id => {
      const { revision, undo, redo, rows } = this.tabs.get(id).state;
      return { revision, undo, redo, rows: rows.map(({ id, x, y }) => ({ id, x, y })) };
    };
  }
};
""")
    if automation:
        workspace = app / "modules/workspace/web/index.mjs"
        if automation_projection_control:
            source = workspace.read_text()
            anchor = 'const state = await this.ask(tab.worker, { op: "automationSnapshot", missingImages: tab.missingImages });'
            assert source.count(anchor) == 1
            workspace.write_text(source.replace(anchor, anchor + "\n        if (state.revision === 6) return;"))
        with workspace.open("a") as module:
            module.write("""
roster["drawing-view"].view = class extends Workspace {
  constructor(...args) {
    super(...args);
    window.testAttachAutomation = (id, port, options) => this.attachAutomationPort(id, port, options);
    window.testAutomationProjection = id => {
      const { doc, incarnation, page, revision, dirty, undo, redo, selection, rows } = this.tabs.get(id).state;
      const layer = ({ id, parentId, type, name, x, y, width, height, parts, contents }) =>
        ({ id, parentId, type, name, x, y, width, height, children: (parts ?? contents ?? []).map(layer) });
      return { doc, incarnation, page, revision, dirty, undo, redo, selection, rows: rows.map(layer) };
    };
  }
};
""")
    if dist.exists():
        sys.exit("Choose a new output directory")
    for command in [["check", "app.contract"], ["check", "web"], ["test"],
                    ["--static-web", "build", ".", "--out", dist]]:
        subprocess.run([CLI, *command], cwd=app, check=True)
    engine = dist / "engine"
    bundle(work, engine, fixed, "fig-worker.mjs", "worker.js", settle_frame=settle_frame,
           edit_content=edit_content, constant_credential=automation_reopen_control, agents=agents)
    scene = SOURCE / "packages/scene-graph/node_modules"
    shutil.copyfile(scene / "image-size/LICENSE", engine / "image-size-LICENSE.txt")
    shutil.copyfile(scene / "valibot/LICENSE.md", engine / "valibot-LICENSE.md")
    palette_notices(engine)
    for package, name in [("@agentclientprotocol/sdk", "acp-sdk"), ("@noble/hashes", "noble-hashes")]:
        shutil.copyfile(SOURCE / "node_modules" / package / "LICENSE", engine / (name + "-LICENSE.txt"))
    shaders = (SOURCE / "packages/vue/node_modules/shaders").resolve()
    gpu = (shaders.parent / "typegpu").resolve()
    for package in (shaders, gpu, gpu.parent / "typed-binary"):
        shutil.copyfile(package / "LICENSE", engine / (package.name + "-LICENSE.txt"))
    motion = (SOURCE / "packages/vue/node_modules/motion-dom").resolve()
    for package in ("motion-dom", "motion-utils"):
        shutil.copyfile(motion.parent / package / "LICENSE.md", engine / (package + "-LICENSE.txt"))
    publish_entries(dist, offline=not fixed)
    publication_digest(dist)


def publish_entries(dist, offline):
    # Static servers redirect /demo to /demo/. Exact accepts only the
    # declared path. The workspace owns the query (e.g. room links).
    # Give the router only the canonical path so it keeps the original URL.
    address = "routeAddress=()=>location.pathname+location.search"
    canonical = r'routeAddress=()=>location.pathname.replace(/\/(index\.html)?$/, "") || "/"'
    registration = """<script data-pencil-offline>
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
    .catch(() => console.warn("Offline workspace unavailable"));
}
</script>"""
    modules, = dist.glob("exact-modules.*.mjs")
    loader = f'import("/{modules.name}")'
    for entry in dist.rglob("index.html"):
        html = entry.read_text()
        if html.count("<head>") != 1 or html.count(address) != 1 or html.count(loader) != 1:
            raise ValueError("Exact web entry changed. Check static routes and module URLs.")
        head = '<head><base href="/">' + (registration if offline else "")
        entry.write_text(html.replace("<head>", head, 1).replace(address, canonical, 1))
    # A frame has a separate entry. Never boot the workspace, restore drafts
    # or register a service worker on behalf of an embedding page.
    widget = shutil.copytree(ROOT / "engine/widget", dist / "widget")
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", "--bundle", "--format=esm",
                    "--outfile=" + str(widget.resolve() / "embed.mjs")], cwd=SOURCE, check=True,
                   input=b'export { connectOpenPencil, readEmbedderOrigin, serveEmbedder } from "./packages/embed/src/index.ts";')
    shutil.copyfile(SOURCE / "node_modules/ufo/LICENSE", widget / "ufo-LICENSE.txt")
    shutil.copyfile(SOURCE / "node_modules/valibot/LICENSE.md", widget / "valibot-LICENSE.md")
    # Instrumented builds need network interception for failure injection.
    if offline:
        publish_worker(dist)


def publish_worker(dist):
    assets = {}
    for path in sorted(dist.rglob("*")):
        if path.name != "index.html" and path.suffix not in {".mjs", ".js", ".wasm", ".ttf", ".woff2", ".css"}:
            continue
        name = path.relative_to(dist).as_posix()
        if name == "sw.js":
            continue
        digest = hashlib.sha256(path.read_bytes()).digest()
        assets["/" + name] = "sha256-" + base64.b64encode(digest).decode()
    worker = (ROOT / "tools/file/service-worker.js").read_text()
    script = "const assets = " + json.dumps(assets, indent=2) + ";\n" + worker
    version = hashlib.sha256(script.encode()).hexdigest()
    (dist / "sw.js").write_text(f'const version = "{version}";\n' + script)


def font_decoder(work):
    # The WOFF2 decoder writes one wrapper as source text and evaluates it. The
    # Mac page forbids that, and the decoder then never finishes. Use a closure.
    source = (SOURCE / "packages/core/node_modules/woff2-encoder/dist/decompress.js").read_text()
    start, end = "var d=`\n        return function ${AB(A)}(", "(Function,m).apply(null,h)}(A,"
    if source.count(start) != 1 or source.count(end) != 1:
        raise ValueError("WOFF2 decoder changed. Check its generated wrapper.")
    closure = """return function(...a) {
        if (a.length !== G - 2) P(`function ${A} called with ${a.length} arguments, expected ${G - 2}`);
        var kept = l ? [] : null, types = I.slice(2);
        var wired = a.map((value, i) => types[i].toWireType(kept, value));
        var result = g(B, ...wired);
        if (l) AQ(kept);
        else types.forEach((type, i) => type.destructorFunction !== null && type.destructorFunction(wired[i]));
        if (b) return I[0].fromWireType(result);
    }}(A,"""
    decoder = work / "woff2.mjs"
    decoder.write_text(source[:source.index(start)] + closure + source[source.index(end) + len(end):])
    return decoder


def restore_fig_bindings(script):
    # Pinned Fig replays imported effect records without OpenPencil's
    # shaders. The reader put them back in the graph and shifted bindings.
    # Map only that replay back to graph indexes, preserving unmodeled
    # records, native Figma shaders and the normal new-effect writer.
    source = script.read_text()
    anchors = list(re.finditer(
        r"function bindKiwiEffects\((context\d*), node2, effects2, (keepUnresolved\d*) = !1\) \{\n"
        r"  let alias = \(variableId\) => variableAlias\(\1\.graph, variableId, \1\.varIdToGuid\), indexes = modeledEffectIndexes\(effects2\);",
        source))
    if len(anchors) != 1 or source.count("function isFigmaShaderEffect(effect)") != 1:
        raise ValueError("Check Fig's saved effect binding indexes")
    anchor = anchors[0][0]
    source = source.replace(anchor, anchor + """
  if (KEEP_UNRESOLVED && node2.effects.some(effect => effect.type === "SHADER" && effect.shader)) {
    const positions = node2.effects.flatMap((effect, i) =>
      effect.type === "SHADER" && effect.shader && !isFigmaShaderEffect(effect) ? [] : [i]);
    indexes = indexes.map(i => i === null ? null : positions[i] ?? null);
  }""".replace("KEEP_UNRESOLVED", anchors[0][2]))
    # A stand-in inside a component is copied during instance expansion.
    # Prefer the sibling from the same family, keeping Core's fallback for
    # unrelated layers and orphan frames with the same picture.
    if ("function instanceLayerSource(" not in source or
            "function restoreBakedShaderEffects(graph2, nodes) {" not in source or
            "let shaders = readShaderPaints(node2), baked =" not in source):
        raise ValueError("Check Fig's instance shader frame scope")
    # Lazy pages still expand the original FIG occurrences. A frame
    # consumed on the component page has no live source left to share.
    frames = {
        "if (sourceChildId && graph2.getNode(sourceChildId)?.type !== converted2.nodeType)": """const sourceChild = sourceChildId && graph2.getNode(sourceChildId);
    const restoredFrame = sourceChildId && !sourceChild && converted2.nodeType === "RECTANGLE" &&
      readPluginData(converted2.pluginData, OPEN_PENCIL_PLUGIN_DATA.shaderFrame) !== undefined;
    if (sourceChildId && !restoredFrame && sourceChild?.type !== converted2.nodeType)""",
        "let frames = framesByImage(nodes),": """const siblings = new Map();
  for (const node of nodes) {
    const image = node.fills.find(fill => fill.type === "IMAGE")?.imageHash;
    if (!image || readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shaderFrame) === undefined) continue;
    if (!siblings.has(node.parentId)) siblings.set(node.parentId, new Map());
    siblings.get(node.parentId).set(image, node);
  }
  const sourceFrame = frame => instanceLayerSource(graph2, frame) ?? frame;
  let frames = framesByImage(nodes),""",
        "baked.map(({ shader: shader2 }) => frames.get(shader2.image))": """baked.map(({ shader }) => {
      const frame = frames.get(shader.image);
      const local = siblings.get(node2.parentId)?.get(shader.image);
      return local && frame && sourceFrame(local) === sourceFrame(frame) ? local : frame;
    })""",
    }
    for lookup, replacement in frames.items():
        if source.count(lookup) != 1:
            raise ValueError("Check Fig's shader frame lookup: " + lookup)
        source = source.replace(lookup, replacement)
    # Fig shifts variable IDs when inserting baked effects, but leaves
    # their multipliers at the raw record positions. Shift both maps
    # together in the same update, including for lazily loaded pages.
    shifts = {
        re.escape("let effects2 = [...node2.effects], boundVariables2 = node2.boundVariables;"):
            "let effects2 = [...node2.effects], boundVariables2 = node2.boundVariables, scales = node2.variableBindingScales;",
        r"boundVariables2 = withEffectBindingsShifted\(boundVariables2, (at\d*)\);":
            r"\g<0> scales = withEffectBindingsShifted(scales, \1);",
        # The stand-in owns the opacity expression while the original
        # layer is hidden. Restore its conversion along with the alias.
        re.escape("let frameOpacity = frame3?.boundVariables.opacity;"):
            """let frameOpacity = frame3?.boundVariables.opacity;
    let frameScale = frame3?.variableBindingScales.opacity;
    if (frameOpacity && frameScale !== undefined) scales = { ...scales, opacity: frameScale };""",
        # The original layer may already have a plain alias. If the
        # frame owns the expression, take its resolved opacity as well.
        r"\.\.\.node2\.boundVariables\.opacity \? \{\} : \{ (?:opacity: )?(opacity\d*) \},":
            r"...node2.boundVariables.opacity && !frameOpacity ? {} : { opacity: \1 },",
        # Fig stores the percentage conversion in scales.opacity, which
        # also includes the expression multiplier. Apply it once in the
        # layout pass so ordinary layers and shader frames agree.
        re.escape("effects: effects2,\n      boundVariables: boundVariables2,"):
            "effects: effects2,\n      boundVariables: boundVariables2, variableBindingScales: scales,",
    }
    for lookup, replacement in shifts.items():
        source, count = re.subn(lookup, replacement, source)
        if count != 1:
            raise ValueError("Check Fig's restored variable bindings: " + lookup)
    source, count = re.subn(
        r"let updates = resolvedNumericBindingUpdate\((field\d*), effectiveValue\);",
        r'''let updates = \1 === "opacity" && scales.opacity !== undefined
        ? { opacity: Math.max(0, Math.min(1, effectiveValue * scales.opacity)) }
        : resolvedNumericBindingUpdate(\1, effectiveValue);''', source)
    if count != 1:
        raise ValueError("Check Fig's restored numeric variable bindings")
    script.write_text(source)


def install_content_edit(engine):
    for filename, edits in (
        ("fig-document.mjs", [
            ('!["formatText", "editText",', '!["testEditContent", "formatText", "editText",'),
        ]),
        ("session.mjs", [
            ('const edits = new Set([', 'const edits = new Set(["testEditContent", '),
            ('    switch (kind) {\n      case "removeGuide":',
             '    switch (kind) {\n      case "testEditContent":\n'
             '        return graph.pageOf(id) === page ? null : "unknown-layer";\n      case "removeGuide":'),
            ('    switch (kind) {\n      case "select":',
             '    switch (kind) {\n      case "testEditContent":\n'
             '        editor.updateNodeWithUndo(id, intent.changes);\n        break;\n      case "select":'),
        ]),
    ):
        path = engine / filename
        source = path.read_text()
        for anchor, replacement in edits:
            if source.count(anchor) != 1:
                raise ValueError("Missing live content edit hook in " + filename)
            source = source.replace(anchor, replacement)
        path.write_text(source)


def bundle(work, engine, fixed, entry, output, *, settle_frame=False, edit_content=False, restore_bindings=True,
           constant_credential=False, native_room_fixture=False, agents=False):
    engine.mkdir(parents=True)
    shutil.copytree(ROOT / "engine", work / "engine")
    if agents:
        # The real receiver silently drops late replies. In the two witness builds
        # observe their arrival on the same port and read the queued document revision.
        host = work / "engine/agent-host.mjs"
        source = host.read_text()
        listener = 'port.addEventListener("message", receive);'
        assert source.count(listener) == 1
        host.write_text(source.replace(listener, listener + """
      next.addEventListener("message", ({ data }) => {
        if (data.witness && data.type === "credential") {
          enqueue(() => next.postMessage({ type: "observed", id: data.id, revision: view.sync(-1).revision }));
        } else if (data.witness && data.event?.type === "commit") {
          enqueue(() => next.postMessage({ type: "observed", id: data.id, callId: data.event.callId,
            x: data.event.intent.x, revision: view.sync(-1).revision }));
        }
      });"""))
    if native_room_fixture:
        host = work / "engine/mac-host.mjs"
        source = host.read_text()
        wire = "attachWindowRoomTransport(port1, createTrysteroRoomTransport, id)"
        hook = "async function exchange(message, signal) {"
        assert source.count(wire) == source.count(hook) == 1
        host.write_text(source.replace(wire, """attachWindowRoomTransport(port1, roomId => {
          const transport = createTrysteroRoomTransport(roomId, window.witnessRoomOptions);
          return { ...transport, makeAction(name) {
            const [send, receive] = transport.makeAction(name);
            return [(...args) => {
              if (window.witnessDropRoomAction === name) {
                window.witnessDroppedRoomUpdates = (window.witnessDroppedRoomUpdates ?? 0) + 1;
              } else send(...args);
            }, receive];
          } };
        }, id)""").replace(hook, hook + """
  if (message.op === "roomAttach") {
    window.witnessRoomOptions = { relayUrls: [message.witnessRelay],
      rtcConfig: { iceServers: [{ urls: message.witnessStun }] } };
  }
  if (message.op === "testDropRoomUpdates") {
    window.witnessDropRoomAction = message.awareness ? "awareness" : "yjs-update";
    return "true";
  }
  if (message.op === "testDroppedRoomUpdates") return JSON.stringify(window.witnessDroppedRoomUpdates ?? 0);
"""))
    if constant_credential:
        automation = work / "engine/automation.mjs"
        source = automation.read_text()
        anchor = "  crypto.getRandomValues(bytes);\n"
        if source.count(anchor) != 1:
            raise ValueError("Missing credential entropy for the reopen control")
        automation.write_text(source.replace(anchor, ""))
    if fixed:
        # Both test hosts mirror the upstream graph mutation.
        # Keep the production module and the message protocol unchanged.
        with (work / "engine/fig-document.mjs").open("a") as module:
            module.write("\nself.viewportTestGraph = () => graph;\n")
            if entry == "fig-worker.mjs":
                module.write('import { shaderOfEffect as testShader, shaderOfPaint as testShaderPaint } from "@open-pencil/scene-graph/shaders";\n'
                             'self.testShaderOfEffect = testShader;\n'
                             'self.testShaderOfPaint = testShaderPaint;\n'
                             'self.testDrawPageFrames = (...args) => session.drawPageFrames(...args);\n'
                             'self.testPathFont = data => fontManager.markLoaded("Path Arabic", "Regular", data);\n')
            elif entry == "mac-host.mjs":
                module.write('self.testDeleteLayer = id => view.apply(view.request({ kind: "delete", id }));\n')
        if entry == "mac-host.mjs":
            # Only the witness can inject an engine exception. Companion messages are data.
            document = work / "engine/fig-document.mjs"
            source = document.read_text()
            check = "function checkMove(intent) {"
            assert source.count(check) == 1
            document.write_text(source.replace(check, check + "\n    self.testMoveValidation?.();"))
        if settle_frame:
            session = work / "engine/session.mjs"
            source = session.read_text()
            anchor = "  return {\n    attach,\n"
            if source.count(anchor) != 1:
                raise ValueError("Missing document session for shader settlement probe")
            session.write_text(source.replace(anchor, anchor +
                "    testSettleShaderFrames: () => editor.settleShaderFrames(),\n"))
            with (work / "engine/fig-document.mjs").open("a") as module:
                module.write("self.testSettleShaderFrames = () => session.testSettleShaderFrames();\n")
        if edit_content:
            install_content_edit(work / "engine")
    demo = "public/demo.fig"
    check_asset(SOURCE / demo, LEDGER["sha256"][demo])
    shutil.copyfile(SOURCE / demo, work / "engine/demo.fig")
    (work / "node_modules").symlink_to(SOURCE / "node_modules")
    runtime_aliases = []
    if entry == "mac-host.mjs":
        # Keep the same scrubber and per-window repeat cache as web. Only
        # the recorder behind runtime.ts differs on the private native page.
        stage = work / "engine/runtime"
        (stage / "events").mkdir(parents=True)
        shutil.copyfile(SOURCE / "src/app/diagnostics/events/runtime.ts", stage / "events/runtime.ts")
        shutil.copyfile(ROOT / "engine/diagnostics-runtime.mjs", stage / "error.js")
        shutil.copyfile(ROOT / "engine/diagnostics-macos.mjs", stage / "recorder.js")
        runtime_aliases = ["--alias:@/app/document/recovery/session=./engine/runtime/error.js",
                           '--define:__OPENPENCIL_APP_VERSION__="Exact port"',
                           "--alias:@=" + str(SOURCE / "src")]
    online = ["--alias:node:%s=%s" % (name, ROOT / "tools/file/node-stub.mjs") for name in ("path", "url", "process")]
    unifont = (SOURCE / "packages/core/node_modules/unifont").resolve()
    for package in ("unifont", "css-tree", "fnv1a-64", "std-env", "source-map-js"):
        folder = unifont.parent / package
        if package == "source-map-js":
            folder = (unifont.parent / "css-tree").resolve().parent / package
        licence = next(folder / name for name in ("LICENSE", "LICENCE") if (folder / name).exists())
        shutil.copyfile(licence, engine / (package + "-LICENSE.txt"))
    subprocess.run([
        work / "node_modules/.bin/esbuild", "engine/" + entry, "--bundle",
        "--loader:.fig=binary", "--format=esm", "--platform=browser", "--external:module", "--external:node:*",
        "--alias:woff2-encoder/decompress=" + str(font_decoder(work)),
        "--alias:raster-surface=" + str(SOURCE / "packages/core/dist/io/formats/raster/surface.js"),
        "--alias:raster-selection=" + str(SOURCE / "packages/core/dist/io/formats/raster/render.js"),
        "--alias:selection-placement=" + str(SOURCE / "packages/core/src/canvas/labels/transform.ts"),
        "--alias:viewport-fit=" + str(SOURCE / "packages/core/src/editor/viewport/actions.ts"),
        "--alias:guest-name=" + str(SOURCE / "src/app/collab/guest-name.ts"),
        "--alias:agent-context=" + str(SOURCE / "src/app/ai/chat/context.ts"),
        "--alias:diagnostic-error=" + str(SOURCE / "src/app/diagnostics/error.ts"),
        "--alias:local-fonts=" + str(SOURCE / "packages/core/src/text/font/local.ts"),
        "--external:undici", *online, *runtime_aliases,
        "--define:FIXED_TEST_IDS=" + str(fixed).lower(), "--minify-syntax",
        "--outfile=" + str(engine / output), "--log-level=error"
    ], cwd=work, check=True)
    if restore_bindings:
        restore_fig_bindings(engine / output)
    if entry == "mac-host.mjs":
        # Core uses no characters for a whole pack. Its default subset list
        # omits the scripts being requested. Supply script hints only for
        # subset selection, keeping the empty coverage that loads all shards.
        script = engine / output
        source = script.read_text()
        # Unifont keys its response by the entire subset list. On an offline
        # miss try the pack key too, still filtering files by the actual text.
        # Never accept a partial download as a prepared pack.
        edits = {
            r"async loadFromProvider\(\{ family, (style(?:: style\d+)?), provider, characters, reach \}, signal\) \{": r"""
      async loadFromProvider(request, signal) {
        const pack = !!self.loadingFallbackPack;
        const found = await this.loadSubset(request, signal, pack);
        if (found.length || pack || request.reach !== "stored" ||
            !self.fallbackFamilies.has(request.family)) return found;
        return this.loadSubset(request, signal, true);
      }
      async loadSubset({ family, \1, provider, characters, reach }, signal, pack) {""",
            "subsets: webFontSubsetsForText(characters),":
                'subsets: webFontSubsetsForText(pack ? "中あ한ا" : characters),',
            'reach === "stored" && !buffers.every(isArrayBuffer)':
                '(pack || reach === "stored") && !buffers.every(isArrayBuffer)',
        }
        lookup, replacement = next(iter(edits.items()))
        source, count = re.subn(lookup, replacement, source)
        if count != 1:
            raise ValueError("Check Core's fallback pack lookup: " + lookup)
        for lookup, replacement in list(edits.items())[1:]:
            if source.count(lookup) != 1:
                raise ValueError("Check Core's fallback pack lookup: " + lookup)
            source = source.replace(lookup, replacement)
        script.write_text(source)
    for asset in ["canvaskit/dist/canvaskit.wasm", "taffy/dist/taffy.wasm", "html-engine/wasm/html-engine.wasm",
                  "core/node_modules/harfbuzzjs/dist/harfbuzz.wasm", "core/assets/InterVariable.ttf",
                  "core/assets/InterVariable-Italic.ttf", "core/assets/Inter-SemiBold.ttf", "core/assets/CaveatVariable.woff2",
                  "core/assets/Inter-OFL.txt", "core/assets/Caveat-OFL.txt", "core/assets/OpenPencilEmojiMetrics-OFL.txt",
                  "core/assets/OpenPencilEmojiMetrics-Regular.ttf", "core/assets/NotoNaskhArabic-Regular.ttf"]:
        shutil.copy(SOURCE / "packages" / asset, engine)
    shutil.copyfile(SOURCE / "packages/core/node_modules/woff2-encoder/LICENSE", engine / "woff2-encoder-LICENSE.txt")
    shutil.copyfile(SOURCE / "packages/core/node_modules/idb/LICENSE", engine / "idb-LICENSE.txt")
    shutil.copyfile(SOURCE / "packages/core/node_modules/@noble/hashes/LICENSE", engine / "noble-hashes-LICENSE.txt")


def publication_digest(dist):
    digest = hashlib.sha256()
    for file in sorted(dist.rglob("*")):
        if file.is_file():
            digest.update(str(file.relative_to(dist)).encode() + b"\0" + file.read_bytes())
    print("Publication SHA256", digest.hexdigest(), flush=True)


def boolean_matrix(bun, capture):
    # Adapt the pinned generator in memory. Keep the original per-cell draw,
    # but use one graph so the same nodes can be saved together after drawing.
    script = (SOURCE / "packages/core/tests/canvas/visual/boolean-matrix.ts").read_text()
    for old, new in [
        ("'#core-tests/helpers/figma-api'", "'./packages/core/tests/helpers/figma-api.ts'"),
        ("'#core/canvas'", "'@open-pencil/core/canvas'"),
        ("'#core/figma-api/graph'", "'./packages/core/src/figma-api/graph.ts'"),
        ("const OUT = '/tmp/open-pencil-boolean-matrix.png'", "const OUT = process.env.MATRIX + '.png'"),
        ("  const api = createAPI()", "  const api = shared"),
        ("const ck = await getCanvasKit()", "const shared = createAPI(); const ck = await getCanvasKit()"),
    ]:
        if script.count(old) != 1:
            raise ValueError("Unexpected Boolean matrix source: " + old)
        script = script.replace(old, new)
    script += """
import { figFormat } from '@open-pencil/core/io'
const graph = graphOf(shared)
const page = graph.getPages()[0].id
const nodes = graph.getChildren(page)
if (nodes.length !== 32) throw Error("Expected 32 operations")
const frame = graph.createNode("FRAME", page, { width, height, fills: [
  { type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
] })
for (const node of nodes) graph.reparentNode(node.id, frame.id)
// The worker exports a supersampled frame. Capture Core's export before
// FIG serialization as well as the original single-sample visual above.
import { renderNodesToImage, withHeadlessExport } from "@open-pencil/core/io/formats/raster"
await withHeadlessExport(async (view, kit) => {
  await view.prepareForExport(graph, page, [frame.id])
  const data = renderNodesToImage(kit, view, graph, page, [frame.id], {
    scale: 1, format: "PNG", trimTransparent: false
  })
  if (!data) throw Error("Boolean reference export")
  await Bun.write(process.env.MATRIX + "-export.png", data)
})
await Bun.write(process.env.MATRIX + ".fig", (await figFormat.writeDocument(graph)).data)
"""
    subprocess.run([bun, "-e", script], cwd=SOURCE, check=True,
                   env={**os.environ, "MATRIX": str(capture / "overlap-boolean")})


def verify_photo_archive(capture):
    # A map in the reader can hide duplicate ZIP entries.
    png = (capture / "overlap-photos.png").read_bytes()
    key = "images/" + hashlib.sha1(png).hexdigest()
    for name in ["photos", "chromium-photos-1", "chromium-photos-2", "webkit-photos-1", "webkit-photos-2"]:
        with zipfile.ZipFile(capture / f"overlap-{name}.fig") as archive:
            images = [item.filename for item in archive.infolist()
                      if item.filename.startswith("images/") and not item.is_dir()]
            if name == "photos":
                assert not images, images
                continue
            assert images == [key], (name, images)
            assert archive.read(key) == png, name


def verify_aurora_photo(capture):
    png = (capture / "overlap-photos.png").read_bytes()
    key = "images/" + hashlib.sha1(png).hexdigest()
    for name in ["aurora-photo", "chromium-aurora-photo-saved", "webkit-aurora-photo-saved"]:
        with zipfile.ZipFile(capture / f"overlap-{name}.fig") as archive:
            images = [item.filename for item in archive.infolist()
                      if item.filename.startswith("images/") and not item.is_dir()]
            assert images == [key], (name, images)
            assert archive.read(key) == png, name
            print(name, "Aurora photo bytes preserved:", len(png))


def agent_axes_fixture(bun, folder):
    subprocess.run([bun, "-e", """
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
const graph = new SceneGraph();
const parent = graph.createNode("FRAME", graph.getPages()[0].id,
  { name: "Parent", x: 80, y: 60, width: 300, height: 200 });
graph.createNode("FRAME", parent.id, { name: "Nested", x: 10, y: 30, width: 120, height: 80,
  fills: [{ type: "SOLID", color: { r: 0.2, g: 0.6, b: 0.8, a: 1 }, opacity: 1, visible: true }] });
const { data } = await figFormat.writeDocument(graph);
await Bun.write(process.argv[1] + "/axes.fig", data);
const { graph: saved } = await figFormat.readDocument({ name: "axes.fig", data });
const root = saved.getChildren(saved.getPages()[0].id)[0];
await Bun.write(process.argv[1] + "/axes.id", root.childIds[0]);
""", str(folder)], cwd=SOURCE, check=True)


def vector_inspector_fixture(bun, path):
    subprocess.run([bun, "-e", (ROOT / "tools/file/vector-inspector.mjs").read_text(), path],
                   cwd=SOURCE, check=True)


def vectorize_fixture(bun, path):
    subprocess.run([bun, "-e", (ROOT / "tools/file/vectorize-fixture.mjs").read_text(), path],
                   cwd=SOURCE, check=True)


def placement_fixtures(bun, capture, *, locked_control=False):
    subprocess.run([bun, "-e", """
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
const rects = [
  ["Blue", 120, 150, 66, 67, [0.15, 0.40, 0.89]],
  ["Green", 260, 150, 114, 73, [0.15, 0.70, 0.48]],
  ["Snap Target", 430, 170, 90, 95, [0.86, 0.42, 0.26]],
];
for (const fixture of ["placement", "nested-placement", "overflow-placement"]) {
  const nested = fixture !== "placement", overflow = fixture === "overflow-placement";
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  let ox = nested ? 80 : 0, oy = nested ? 90 : 0;
  let parent = nested ? graph.createNode("FRAME", page, { name: "Placement Frame", x: ox, y: oy,
    width: 480, height: 240, fills: [] }).id : page;
  if (overflow) {
    parent = graph.createNode("FRAME", parent, { name: "Inner Frame", x: 20, y: 20, clipsContent: false,
      width: 440, height: 100, fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 },
        opacity: 1, visible: true }] }).id;
    ox += 20;
    oy += 20;
  }
  for (const [name, x, y, width, height, [r, g, b]] of rects) {
    graph.createNode("RECTANGLE", parent, { name, x: x - ox, y: y - oy, width, height,
      fills: [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }] });
  }
  await Bun.write(process.env.PLACEMENT_CAPTURE + "/" + fixture + ".fig",
    (await figFormat.writeDocument(graph)).data);
  if (fixture === "nested-placement" && process.env.PLACEMENT_LOCKED === "1") {
    const target = graph.getChildren(parent).find(node => node.name === "Snap Target");
    graph.updateNode(target.id, { locked: true });
    await Bun.write(process.env.PLACEMENT_CAPTURE + "/locked-placement.fig",
      (await figFormat.writeDocument(graph)).data);
    for (const child of graph.getChildren(parent).slice(0, 2))
      graph.updateNode(child.id, { y: 60.003 });
    await Bun.write(process.env.PLACEMENT_CAPTURE + "/rounded-placement.fig",
      (await figFormat.writeDocument(graph)).data);
  }
}
const graph = new SceneGraph(), page = graph.getPages()[0].id;
const section = graph.createNode("SECTION", page, { name: "Placement Section", x: 40, y: 50,
  width: 600, height: 420 }).id;
const turned = graph.createNode("FRAME", section, { name: "Turned Frame", x: 200, y: 120, width: 240,
  height: 200, rotation: 90, fills: [] }).id;
for (const [name, x, y, width, height, [r, g, b]] of [
  ["Blue", 40, 30, 50, 40, rects[0][5]],
  ["Green", 40, 110, 50, 40, rects[1][5]],
  ["Snap Target", 60, 170, 50, 30, rects[2][5]],
]) {
  graph.createNode("RECTANGLE", turned, { name, x, y, width, height,
    fills: [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }] });
}
await Bun.write(process.env.PLACEMENT_CAPTURE + "/transformed-placement.fig",
  (await figFormat.writeDocument(graph)).data);
const edge = new SceneGraph(), edgePage = edge.getPages()[0].id;
const edgeSection = edge.createNode("SECTION", edgePage, { name: "Edge Section", x: 40, y: 50,
  width: 600, height: 420 }).id;
for (const [name, child, props] of [
  ["Level Frame", "Blue", { x: 20, y: 20, width: 440, height: 100, clipsContent: false,
    fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }] }],
  ["Turned Frame", "Green", { x: 200, y: 220, width: 140, height: 100, rotation: 90, fills: [] }],
]) {
  const frame = edge.createNode("FRAME", edgeSection, { name, ...props }).id;
  const [r, g, b] = rects[child === "Blue" ? 0 : 1][5];
  edge.createNode("RECTANGLE", frame, { name: child, x: 40, y: 30, width: 50, height: 40,
    fills: [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }] });
}
await Bun.write(process.env.PLACEMENT_CAPTURE + "/transformed-edge.fig",
  (await figFormat.writeDocument(edge)).data);
"""], cwd=SOURCE, check=True, env={**os.environ, "PLACEMENT_CAPTURE": str(capture),
                                  "PLACEMENT_LOCKED": str(int(locked_control))})


def verify(dist, bun, native=None, *, viewport=False, paint=False, aurora_photo=False, prepare_page=False,
           cancellation=False, effect_undo=False, fill_undo=False, preset_redraw=False, multi_fill=False, stroke_weight=False,
           previous_paint=False, split_effects=False, hidden_effects=False,
           settle_frame=False, content_redraw=False, copy_image=False, copy_stale=False, authoring=False, help_menu=False,
           drafts=False, drafts_negative=False):
    focused = (aurora_photo or prepare_page or cancellation or effect_undo or fill_undo or preset_redraw or multi_fill or
               stroke_weight or previous_paint or split_effects or hidden_effects or
               settle_frame or content_redraw or copy_image or copy_stale or authoring or help_menu or drafts or drafts_negative)
    if (viewport or paint or focused) and native is not None:
        raise ValueError("Browser replay cannot replace the native file comparison")
    check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
    capture = Path(tempfile.mkdtemp(prefix="file-", dir=WORK))
    print("Capture", capture, flush=True)
    if drafts or drafts_negative:
        subprocess.run(["node", ROOT / "tools/file/drafts.mjs", SOURCE, dist, SOURCE / FIXTURE, capture,
                        *(["--negative-control"] if drafts_negative else [])], check=True)
        check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
        return capture
    position_only = os.environ.get("PENCIL_MIXED_POSITION") == "1"
    placement_only = any(os.environ.get(scope) == "1" for scope in
                         ("PENCIL_EQUIVALENT_PLACEMENT", "PENCIL_EQUIVALENT_PLACEMENT_NEGATIVE",
                          "PENCIL_NESTED_PLACEMENT", "PENCIL_NESTED_PLACEMENT_NEGATIVE",
                          "PENCIL_TRANSFORMED_PLACEMENT", "PENCIL_TRANSFORMED_PLACEMENT_NEGATIVE"))
    if authoring and not (position_only or placement_only):
        subprocess.run([bun, "-e", (ROOT / "tools/file/component-visibility.mjs").read_text(),
                        str(capture / "component-visibility.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/file/component-nested.mjs").read_text(),
                        str(capture / "component-nested.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/file/component-swap.mjs").read_text(),
                        str(capture / "component-swap.fig"), str(capture / "shared-swap.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/file/component-property-management.mjs").read_text(),
                        str(capture / "component-property-management.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/component-slot.mjs").read_text(),
                        str(capture / "slots.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/component-variant.mjs").read_text(),
                        str(capture / "variants.fig"), str(capture / "variants-inferred.fig"),
                        str(capture / "variants-locked.fig"), str(capture / "variants-nested.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/component-library.mjs").read_text(),
                        str(capture / "library-consumer.fig"), str(capture / "library-v2.fig"),
                        str(capture / "library-plain.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/library-swap.mjs").read_text(),
                        str(capture / "library-swap.fig"), str(capture / "cards-v2.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/library-swap.mjs").read_text(),
                        str(capture / "framed-swap.fig"), str(capture / "framed-v2.fig"), "framed",
                        str(capture / "framed-clear.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/library-swap.mjs").read_text(),
                        str(capture / "horizontal-swap.fig"), str(capture / "horizontal-v2.fig"), "horizontal"],
                       cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", (ROOT / "tools/session/library-swap.mjs").read_text(),
                        str(capture / "button-swap.fig"), str(capture / "button-v2.fig"), "button"],
                       cwd=SOURCE, check=True)
        text_fixture = (ROOT / "tools/session/component-text.mjs").read_text()
        subprocess.run([bun, "-e", text_fixture, "", str(capture / "bound-text.fig")], cwd=SOURCE, check=True)
        subprocess.run([bun, "-e", text_fixture, "", str(capture / "link-text.fig"), "unlinked"], cwd=SOURCE, check=True)
        vector_inspector_fixture(bun, capture / "vector-inspector.fig")
        vectorize_fixture(bun, capture / "vectorize.fig")
    if not (viewport or focused):
        caps = "tests/fixtures/fonts/SmallCapsTest.ttf"
        check_asset(SOURCE / caps, LEDGER["sha256"][caps])
        if native is None:
            subprocess.run([bun, str(ROOT / "tools/file/chunks.mjs")], cwd=capture, check=True)
        boolean_matrix(bun, capture)
    if not (viewport or authoring or help_menu):
        subprocess.run([bun, "-e", (ROOT / "tools/file/paint.mjs").read_text()], cwd=SOURCE,
                       check=True, env={**os.environ, "PAINT": str(capture / "overlap"),
                                               "EFFECTS": str(ROOT / "engine/layer-effects.mjs")})
    if help_menu or not (paint or focused):
        subprocess.run([bun, "-e", (ROOT / "tools/file/locale.mjs").read_text()], cwd=SOURCE, check=True,
                       env={**os.environ, "LANGUAGE_OPTIONS": str(capture / "languages.json"),
                            "PORT_LOCALE": str(ROOT / "app/modules/workspace/web/locale.mjs")})
    if not (paint or focused):
        subprocess.run([bun, "-e", (ROOT / "tools/file/geometry.mjs").read_text()], cwd=SOURCE,
                       check=True, env={**os.environ, "GEOMETRY": str(capture / "geometry.fig")})
    section_only = os.environ.get("PENCIL_SECTION_COLLAPSE") == "1"
    if authoring and not (section_only or position_only or placement_only) and (os.environ.get("PENCIL_REPEATED_NUDGE") == "1" or
                                          all(os.environ.get(scope) != "1" for scope in ("PENCIL_ALT_DUPLICATE", "PENCIL_SHIFT_RESIZE"))):
        subprocess.run([bun, "-e", """
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
const graph = new SceneGraph(), page = graph.getPages()[0].id;
for (const [name, x, locked] of [["Nudge", 160, false], ["Locked", 380, true]]) {
  graph.createNode("RECTANGLE", page, {
    name, x, y: 150, width: 90, height: 70, locked,
    fills: [{ type: "SOLID", color: { r: 0.2, g: 0.4, b: 0.8, a: 1 }, opacity: 1, visible: true }],
  });
}
await Bun.write(process.env.NUDGE_FIXTURE, (await figFormat.writeDocument(graph)).data);
"""], cwd=SOURCE, check=True, env={**os.environ, "NUDGE_FIXTURE": str(capture / "nudge.fig")})
    if authoring and not (position_only or placement_only) and (section_only or all(os.environ.get(scope) != "1" for scope in
                                         ("PENCIL_REPEATED_NUDGE", "PENCIL_ALT_DUPLICATE", "PENCIL_SHIFT_RESIZE"))):
        subprocess.run([bun, "-e", """
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
const graph = new SceneGraph(), page = graph.getPages()[0].id;
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const add = (type, parent, name, x, y, width, height, fills) => graph.createNode(type, parent,
  { name, x, y, width, height, fills }).id;
const section = add("SECTION", page, "Populated Section", 100, 100, 260, 180, fill(0.86, 0.91, 0.96));
add("FRAME", section, "Blue Frame", 20, 25, 90, 70, fill(0.13, 0.38, 0.8));
const frame = add("FRAME", section, "Green Frame", 130, 40, 90, 90, fill(0.17, 0.66, 0.44));
add("RECTANGLE", frame, "Inset", 20, 20, 30, 30, fill(0.98, 0.77, 0.31));
add("SECTION", page, "Empty Section", 400, 100, 130, 130, fill(0.9, 0.9, 0.92));
const target = add("FRAME", page, "Drop Target", 400, 265, 130, 100, fill(0.87, 0.91, 0.94));
add("RECTANGLE", target, "Existing Child", 15, 20, 30, 30, fill(0.4, 0.45, 0.67));
add("RECTANGLE", page, "Drop Candidate", 470, 285, 40, 38, fill(0.78, 0.28, 0.57));
await Bun.write(process.env.SECTION_FIXTURE, (await figFormat.writeDocument(graph)).data);
"""], cwd=SOURCE, check=True, env={**os.environ, "SECTION_FIXTURE": str(capture / "section.fig")})
    if authoring and not placement_only and (position_only or all(os.environ.get(scope) != "1" for scope in
                                          ("PENCIL_SECTION_COLLAPSE", "PENCIL_REPEATED_NUDGE",
                                           "PENCIL_ALT_DUPLICATE", "PENCIL_SHIFT_RESIZE"))):
        subprocess.run([bun, "-e", """
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
const graph = new SceneGraph(), page = graph.getPages()[0].id;
for (const [name, x, width, height, locked, color] of [
  ["Blue", 120, 66, 94, false, { r: 0.15, g: 0.40, b: 0.89, a: 1 }],
  ["Green", 260, 114, 58, false, { r: 0.15, g: 0.70, b: 0.48, a: 1 }],
  ["Locked", 430, 94, 76, true, { r: 0.86, g: 0.42, b: 0.26, a: 1 }],
]) {
  graph.createNode("RECTANGLE", page, { name, x, y: name === "Blue" ? 150.00390625 : 150, width, height, locked,
    fills: [{ type: "SOLID", color, opacity: 1, visible: true }] });
}
graph.updateNode(page, { guides: [{ id: "position-guide", axis: "y", position: 320 }] });
await Bun.write(process.env.POSITION_FIXTURE, (await figFormat.writeDocument(graph)).data);
"""], cwd=SOURCE, check=True, env={**os.environ, "POSITION_FIXTURE": str(capture / "position.fig")})
    if authoring and (placement_only or all(os.environ.get(scope) != "1" for scope in
                                           ("PENCIL_MIXED_POSITION", "PENCIL_SECTION_COLLAPSE",
                                            "PENCIL_REPEATED_NUDGE", "PENCIL_ALT_DUPLICATE", "PENCIL_SHIFT_RESIZE"))):
        placement_fixtures(bun, capture)
    mode = ("--paint-copy-stale" if copy_stale else "--paint-copy-image" if copy_image
            else "--paint-content-redraw" if content_redraw
            else "--paint-settle-frame" if settle_frame
            else "--paint-hidden-effects" if hidden_effects
            else "--paint-split-effects" if split_effects
            else "--paint-preset-redraw" if preset_redraw
            else "--paint-multi-fill" if multi_fill
            else "--paint-stroke-weight" if stroke_weight
            else "--paint-previous-paint" if previous_paint
            else "--paint-fill-undo" if fill_undo
            else "--paint-effect-undo" if effect_undo
            else "--paint-cancellation" if cancellation
            else "--paint-aurora-photo" if aurora_photo
            else "--paint-prepare-page" if prepare_page else "--paint" if paint
            else "--viewport" if viewport else "--authoring" if authoring
            else "--help-menu" if help_menu else native)
    subprocess.run(["node", ROOT / "tools/file/web.mjs", SOURCE, dist, SOURCE / FIXTURE, capture,
                    *([mode] if mode else [])], check=True)
    if not mode:
        subprocess.run(["node", ROOT / "tools/file/drafts.mjs", SOURCE, dist, SOURCE / FIXTURE, capture],
                       check=True)
    check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
    if aurora_photo or (not focused and not viewport and native is None):
        verify_aurora_photo(capture)
    if focused:
        return capture
    if not viewport and native is None:
        verify_photo_archive(capture)
        subprocess.run([bun, "-e", (ROOT / "tools/file/read-shared.mjs").read_text()], cwd=SOURCE,
                       check=True, env={**os.environ, "CAPTURE": str(capture)})
    if viewport or paint:
        return capture
    subprocess.run([bun, "-e", (ROOT / "tools/file/read.mjs").read_text()], cwd=SOURCE, check=True,
                   env={**os.environ, "COPY": str(capture / "copy.fig"),
                        "REFERENCE": str(ROOT / "evidence/reference.json")})
    return capture


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    mode = args.add_mutually_exclusive_group()
    mode.add_argument("--viewport", action="store_true", help="run only browser viewport tests on Chromium and WebKit")
    mode.add_argument("--authoring", action="store_true", help="check shape, component and library authoring on Chromium and WebKit")
    mode.add_argument("--motion", action="store_true", help="check web workspace motion scrubbing")
    mode.add_argument("--behaviours", action="store_true", help="check web Button and Switch interaction playback")
    mode.add_argument("--motion-negative-control", action="store_true", help="run the frozen-clock motion control")
    mode.add_argument("--help-menu", action="store_true", help="run only Help and menu keyboard tests on Chromium and WebKit")
    mode.add_argument("--find", action="store_true", help="check workspace Find on Chromium and WebKit")
    mode.add_argument("--statuses", action="store_true", help="check layer statuses on Chromium and WebKit")
    mode.add_argument("--paint", action="store_true", help="compare web artwork and selection with Core")
    mode.add_argument("--paint-aurora-photo", action="store_true", help="check Aurora photo pixels and saved image bytes on Chromium and WebKit")
    mode.add_argument("--paint-prepare-page", action="store_true", help="check page shader preparation on Chromium and WebKit")
    mode.add_argument("--paint-cancellation", action="store_true", help="check queued shader draw cancellation on Chromium and WebKit")
    mode.add_argument("--paint-effect-undo", action="store_true", help="check shader effect edits and undo on Chromium and WebKit")
    mode.add_argument("--paint-fill-undo", action="store_true", help="check shader fill edits and undo on Chromium and WebKit")
    mode.add_argument("--paint-preset-redraw", action="store_true", help="check shader fill redraw after layout resize and preset undo")
    mode.add_argument("--paint-multi-fill", action="store_true", help="check a single shader fill edit across several layers and undo")
    mode.add_argument("--paint-stroke-weight", action="store_true", help="check centered shader stroke width, canvas clipping and undo")
    mode.add_argument("--paint-previous-paint", action="store_true", help="check the original colour and gradient retained by shader fills")
    mode.add_argument("--paint-split-effects", action="store_true", help="check shader effect splitting and removal on Chromium and WebKit")
    mode.add_argument("--paint-hidden-effects", action="store_true", help="check hidden shader effect splitting on Chromium and WebKit")
    mode.add_argument("--paint-settle-frame", action="store_true", help="check settlement during a shader effect edit on Chromium and WebKit")
    mode.add_argument("--paint-content-redraw", action="store_true", help="check live child-fill shader redraw on Chromium and WebKit")
    mode.add_argument("--paint-copy-image", action="store_true", help="check shader frame ownership after a layer copy changes on Chromium and WebKit")
    mode.add_argument("--paint-copy-stale", action="store_true", help="check shader frame ownership when copying before a redraw on Chromium and WebKit")
    mode.add_argument("--drafts", action="store_true", help="check browser drafts, drop, download, quota and recent eviction on Chromium and WebKit")
    mode.add_argument("--drafts-negative-control", action="store_true", help="run the browser drafts negative control")
    mode.add_argument("--build", type=Path, help="publish a normal build into a new directory")
    mode.add_argument("--automation", action="store_true", help="verify browser automation in live workspace tabs")
    mode.add_argument("--automation-negative-control", action="store_true", help="allowlist the probe's foreign origin")
    mode.add_argument("--automation-projection-control", action="store_true", help="drop the reparent workspace refresh")
    mode.add_argument("--automation-reopen-control", action="store_true", help="mint the same credential after reopen")
    mode.add_argument("--automation-shared-control", action="store_true", help="report a different document incarnation to the headless CLI")
    mode.add_argument("--agents", action="store_true", help="check agent host wiring in live workspace tabs on Chromium and WebKit")
    mode.add_argument("--agents-negative-control", action="store_true", help="drop the workspace refresh after an agent edit")
    options = args.parse_args()
    out = options.build
    if subprocess.check_output(["git", "-C", SDK, "rev-parse", "HEAD"], text=True).strip() != PIN:
        sys.exit("Wrong SDK")
    os.environ["EXACT_ROOT"] = str(SDK)
    bun = runtime()
    print("Exact", PIN, "OpenPencil", LEDGER["source"], "test IDs", not out, flush=True)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        work = Path(tmp)
        dist = out.resolve() if out else work / "dist"
        automation = (options.automation or options.automation_negative_control or options.automation_projection_control
                      or options.automation_reopen_control or options.automation_shared_control)
        build(work, dist, not out, effect_undo=options.paint_effect_undo or options.paint_split_effects
              or options.paint_hidden_effects, fill_undo=options.paint_fill_undo or options.paint_preset_redraw
              or options.paint_multi_fill or options.paint_stroke_weight or options.paint_previous_paint,
              settle_frame=options.paint or options.paint_settle_frame,
              edit_content=options.paint or options.paint_content_redraw or options.paint_copy_image
              or options.paint_copy_stale,
              automation=automation, automation_projection_control=options.automation_projection_control,
              automation_reopen_control=options.automation_reopen_control,
              agents=options.agents or options.agents_negative_control,
              agents_refresh_control=options.agents_negative_control)
        if out:
            print(dist)
        elif options.statuses:
            capture = work / "statuses"
            capture.mkdir()
            subprocess.run([bun, "-e", (ROOT / "tools/file/statuses-fixture.mjs").read_text(),
                            str(capture / "statuses.fig")], cwd=SOURCE, check=True)
            subprocess.run(["node", ROOT / "tools/file/web.mjs", SOURCE, dist, SOURCE / FIXTURE, capture, "--statuses"],
                           check=True)
            if "PENCIL_STATUSES_PNG" in os.environ:
                shutil.copyfile(capture / "chromium-statuses.png", os.environ["PENCIL_STATUSES_PNG"])
            if "PENCIL_STATUSES_DIALOG_PNG" in os.environ:
                shutil.copyfile(capture / "chromium-statuses-dialog.png", os.environ["PENCIL_STATUSES_DIALOG_PNG"])
        elif options.find:
            capture = work / "find"
            capture.mkdir()
            subprocess.run([bun, "-e", (ROOT / "tools/file/find-fixture.mjs").read_text(),
                            str(capture / "find.fig")], cwd=SOURCE, check=True)
            subprocess.run(["node", ROOT / "tools/file/web.mjs", SOURCE, dist, SOURCE / FIXTURE, capture, "--find"],
                           check=True)
            if "PENCIL_FIND_PNG" in os.environ:
                shutil.copyfile(capture / "chromium-find.png", os.environ["PENCIL_FIND_PNG"])
            if "PENCIL_FIND_REPLACE_PNG" in os.environ:
                shutil.copyfile(capture / "chromium-find-replace.png", os.environ["PENCIL_FIND_REPLACE_PNG"])
        elif options.behaviours:
            capture = work / "behaviours"
            capture.mkdir()
            fixture = (ROOT / "tools/file/behaviour-fixture.mjs").read_text()
            env = {**os.environ, "BEHAVIOUR_TRANSITION_FIXTURE":
                   str(ROOT / "tools/session/behaviour-transition-fixture.mjs")}
            subprocess.run([bun, "-e", fixture, "--", capture], cwd=SOURCE, env=env, check=True)
            subprocess.run(["node", ROOT / "tools/file/behaviour.mjs", SOURCE, dist, capture], check=True)
            subprocess.run([bun, "-e", fixture, "--", capture, "compare"], cwd=SOURCE, check=True)
            if "BEHAVIOUR_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "chromium-preview.png", os.environ["BEHAVIOUR_SCREENSHOT"])
            if "BEHAVIOUR_TRANSITION_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "chromium-transition.png", os.environ["BEHAVIOUR_TRANSITION_SCREENSHOT"])
        elif options.motion or options.motion_negative_control:
            capture = work / "motion"
            capture.mkdir()
            fixture = (ROOT / "tools/file/motion-fixture.mjs").read_text()
            env = {**os.environ, "MOTION_CAPTURE": str(capture),
                   "MOTION_VARIANTS_FIXTURE": str(ROOT / "tools/session/motion-variants-fixture.mjs")}
            subprocess.run([bun, "-e", fixture], cwd=SOURCE, env=env, check=True)
            subprocess.run(["node", ROOT / "tools/file/motion.mjs", SOURCE, dist, capture,
                            *(["--negative-control"] if options.motion_negative_control else [])], check=True)
            subprocess.run([bun, "-e", fixture, "--", "compare"], cwd=SOURCE, env=env, check=True)
            if "MOTION_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "midpoint.png", os.environ["MOTION_SCREENSHOT"])
            if "MOTION_PLAYBACK_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "playback.png", os.environ["MOTION_PLAYBACK_SCREENSHOT"])
            if "PRESENTATION_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "presentation.png", os.environ["PRESENTATION_SCREENSHOT"])
            if "PRESENTATION_BUILD_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "presentation-build.png", os.environ["PRESENTATION_BUILD_SCREENSHOT"])
            if "PRESENTATION_DECK_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "presentation-deck.png", os.environ["PRESENTATION_DECK_SCREENSHOT"])
            if "PRESENTATION_TRANSITION_SCREENSHOT" in os.environ:
                shutil.copyfile(capture / "presentation-deck-transition.png", os.environ["PRESENTATION_TRANSITION_SCREENSHOT"])
        elif options.agents or options.agents_negative_control:
            capture = Path(tempfile.mkdtemp(prefix="agents-", dir=WORK))
            print("Capture", capture, flush=True)
            subprocess.run([bun, "-e", """
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
const graph = new SceneGraph(), page = graph.getPages()[0];
// A non-leading frame can lack child hit rows even for movable children.
graph.createNode("RECTANGLE", page.id, { width: 40, height: 40 });
const parent = graph.createNode("FRAME", page.id, { x: 80, y: 60, width: 200, height: 200, clipsContent: false });
graph.createNode("FRAME", parent.id, { width: 50, height: 50 });
const { data } = await figFormat.writeDocument(graph);
await Bun.write(process.argv[1] + "/nested.fig", data);
const { graph: saved } = await figFormat.readDocument({ name: "nested.fig", data });
const root = saved.getChildren(saved.getPages()[0].id).find(node => node.type === "FRAME");
await Bun.write(process.argv[1] + "/nested.id", root.childIds[0]);
""", str(capture)], cwd=SOURCE, check=True)
            agent_axes_fixture(bun, capture)
            result = subprocess.run(["node", ROOT / "tools/agents/workspace.mjs", SOURCE, dist, capture])
            if "AGENTS_SCREENSHOTS" in os.environ:
                shutil.copytree(capture, os.environ["AGENTS_SCREENSHOTS"], dirs_exist_ok=True)
            sys.exit(result.returncode)
        elif automation:
            capture = Path(tempfile.mkdtemp(prefix="automation-", dir=WORK))
            print("Capture", capture, flush=True)
            if not options.automation_negative_control:
                subprocess.run([bun, "-e", (ROOT / "tools/automation/fixture.mjs").read_text()],
                               cwd=SOURCE, check=True,
                               env={**os.environ, "AUTOMATION_FIXTURE": str(capture / "draft.fig")})
            result = subprocess.run(["node", ROOT / "tools/automation/workspace.mjs", SOURCE, dist, capture,
                                     *(["--negative-control"] if options.automation_negative_control else []),
                                     *(["--shared-control"] if options.automation_shared_control else [])])
            if result.returncode == 0:
                for name, key in (("automation-consent.png", "AUTOMATION_SCREENSHOT"),
                                  ("automation-layers.png", "AUTOMATION_LAYERS_SCREENSHOT"),
                                  ("automation-reopen.png", "AUTOMATION_REOPEN_SCREENSHOT"),
                                  ("automation-shared.png", "AUTOMATION_SHARED_SCREENSHOT")):
                    if key in os.environ:
                        shutil.copyfile(capture / name, os.environ[key])
            sys.exit(result.returncode)
        else:
            verify(dist, bun, viewport=options.viewport, paint=options.paint,
                   aurora_photo=options.paint_aurora_photo,
                   prepare_page=options.paint_prepare_page, cancellation=options.paint_cancellation,
                   effect_undo=options.paint_effect_undo, fill_undo=options.paint_fill_undo,
                   preset_redraw=options.paint_preset_redraw, multi_fill=options.paint_multi_fill,
                   stroke_weight=options.paint_stroke_weight, previous_paint=options.paint_previous_paint,
                   split_effects=options.paint_split_effects,
                   hidden_effects=options.paint_hidden_effects, settle_frame=options.paint_settle_frame,
                   content_redraw=options.paint_content_redraw, copy_image=options.paint_copy_image,
                   copy_stale=options.paint_copy_stale, authoring=options.authoring, help_menu=options.help_menu,
                   drafts=options.drafts, drafts_negative=options.drafts_negative_control)
