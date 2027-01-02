"""Package the offline macOS provider and replay the first exchange."""
import argparse
import base64
from datetime import datetime, timezone
import file as web
import hashlib
import json
import os
import re
from pathlib import Path
import plistlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unicodedata
import zipfile
import xml.etree.ElementTree as ET

from file import CLI, SDK, PIN, WORK, SOURCE, ROOT, FIXTURE, LEDGER, runtime, check_asset, bundle


def declare_documents(product):
    path = product / "Contents/Info.plist"
    info = plistlib.loads(path.read_bytes())
    types = [("fig", "Figma Design File", "application/x-figma"), ("jam", "FigJam Board", "application/x-figjam")]
    info["CFBundleDocumentTypes"] = [
        {"CFBundleTypeName": name, "CFBundleTypeRole": "Editor", "LSHandlerRank": "Alternate",
         "LSItemContentTypes": [f"dev.exact.openpencil.{ext}"]} for ext, name, _ in types]
    info["UTImportedTypeDeclarations"] = [
        {"UTTypeIdentifier": f"dev.exact.openpencil.{ext}", "UTTypeDescription": name,
         "UTTypeConformsTo": ["public.data"],
         "UTTypeTagSpecification": {"public.filename-extension": [ext], "public.mime-type": mime}}
        for ext, name, mime in types]
    for entry in info.get("CFBundleURLTypes", []):
        entry["CFBundleURLSchemes"] = [scheme for scheme in entry["CFBundleURLSchemes"]
                                        if scheme != "file"]
    info["CFBundleURLTypes"] = [entry for entry in info.get("CFBundleURLTypes", [])
                                if entry["CFBundleURLSchemes"]]
    if not info["CFBundleURLTypes"]:
        del info["CFBundleURLTypes"]
    path.write_bytes(plistlib.dumps(info))
    subprocess.run(["codesign", "--force", "--sign", "-",
                    "--preserve-metadata=identifier,entitlements,flags", product], check=True)


def package(work, out, test, scoped_files=False, automation=False, vectors=False, board_specs=False,
            negative_control=False, automation_projection_control=False, automation_reopen_control=False,
            image_crop_negative_control=False, image_replace=False, image_replace_negative_control=False,
            icon_picker=False, icon_picker_negative_control=False,
            photo_picker=False, photo_picker_negative_control=False,
            nested_placement=False, shift_resize=False, alt_duplicate=False,
            app_id=None, launch_control=False, file_associations=False, rooms=False, rooms_rejoin_control=False,
            agents=False):
    app = work / "app"
    shutil.copytree(ROOT / "app", app)
    if app_id or file_associations:
        manifest_path = app / "app.json"
        manifest = json.loads(manifest_path.read_text())
        if app_id:
            manifest["app"]["id"] = app_id
        if file_associations:
            handlers = manifest.get("protocol_handlers", [])
            manifest["protocol_handlers"] = [handler for handler in handlers
                                             if handler.get("protocol") != "file"]
            manifest["protocol_handlers"].append(
                {"protocol": "file", "url": "/open?source=%s"})
        manifest_path.write_text(json.dumps(manifest))
    if launch_control:
        workspace = app / "modules/workspace/macos/Workspace.swift"
        source = workspace.read_text()
        assert source.count("board.openLaunch(props.launch)") == 1
        workspace.write_text(source.replace("board.openLaunch(props.launch)", "_ = props.launch"))
    module = app / "modules/workspace/macos"
    assets = module / "Resources/Engine.bundle"
    bundle(work, assets, test, "mac-host.mjs", "engine.js", constant_credential=automation_reopen_control,
           native_room_fixture=rooms, agents=agents)
    web.bundle_web_helpers(app / "modules/workspace/web")
    for cursor in ("hand", "hand-grab", "zoom-in", "zoom-out"):
        shutil.copy(SOURCE / "packages/vue/src/shared/assets/cursors" / (cursor + ".svg"), assets)
    web.bundle_palette(assets / "palette.js", native=True)
    # JavaScriptCore has no TextEncoder. The report builder only reads
    # encode(JSON.stringify(...)).byteLength to enforce the UTF-8 limit.
    subprocess.run([SOURCE / "node_modules/.bin/esbuild", ROOT / "engine/report-preview.mjs",
                    "--bundle", "--format=iife", "--global-name=Report",
                    "--alias:@=" + str(SOURCE / "src"),
                    "--banner:js=class TextEncoder { encode(s) { return { byteLength: unescape(encodeURIComponent(s)).length }; } }",
                    "--outfile=" + str(assets / "report.js")], check=True,
                   env=dict(os.environ, NODE_PATH=str(SOURCE / "node_modules")))
    room_keys = {"share", "shareThisFile", "copyLink", "leaveRoom", "join", "pasteRoomLinkOrId",
                 "roomLink", "joiningTitle", "invalidRoomLink", "sharedFile",
                 "inThisRoom", "yourName", "enterYourName", "follow", "followingPerson", "stopFollowing"}
    locales = SOURCE / "packages/vue/src/i18n/locales"
    room_labels = {path.parent.name: {key: value for key, value in json.loads(path.read_text()).items()
                                    if key in room_keys}
                   for path in sorted(locales.glob("*/collaboration.json"))}
    room_disclosure = {
        "ar": "يمكن لأي شخص لديه هذا الرابط تعديل هذا المستند.",
        "de": "Alle, die diesen Link haben, können dieses Dokument bearbeiten.",
        "es": "Cualquiera que tenga este enlace puede editar este documento.",
        "fr": "Toute personne disposant de ce lien peut modifier ce document.",
        "it": "Chiunque abbia questo link può modificare il documento.",
        "ja": "このリンクを知っている人は誰でもこのドキュメントを編集できます。",
        "ko": "이 링크가 있는 사람은 누구나 이 문서를 편집할 수 있습니다.",
        "pl": "Każda osoba mająca ten link może edytować ten dokument.",
        "pt-br": "Qualquer pessoa com este link pode editar este documento.",
        "ru": "Любой, у кого есть эта ссылка, может редактировать документ.",
        "zh-cn": "知道此链接的任何人都可以编辑此文档。",
    }
    for code, disclosure in room_disclosure.items():
        room_labels[code]["disclosure"] = disclosure
    room_labels["pt-BR"] = room_labels.pop("pt-br")
    room_labels["zh-CN"] = room_labels.pop("zh-cn")
    subprocess.run([SOURCE / "node_modules/.bin/esbuild",
                    "--bundle", "--format=iife", "--global-name=PencilLocale",
                    "--outfile=" + str(assets / "locale.js")], check=True, cwd=module.parent / "web",
                   input=('export * from "./locale.mjs"; export { channelValues, channelPaint } from "./paint-channels.mjs";'
                          'export { parseColor, tryParseColor, linkFromInput, evaluateNumberExpression, '
                          'normalizeNumberValue, stepNumberValue } from "./text-input.mjs";'
                          'export const nativeRoomLabels = ' + json.dumps(room_labels) + ';'
                          'export const diagnosticMessages = ' + json.dumps(web.diagnostic_messages())).encode())
    web.palette_notices(assets)
    if test and board_specs:
        with (assets / "engine.js").open("a") as script:
            script.write("\n" + (ROOT / "tools/parity/spec-tokens.mjs").read_text().removeprefix("export "))
            script.write("\n" + (ROOT / "tools/parity/spec-instance.mjs").read_text().replace("export function ", "function "))
            script.write("""
const boardSpecExchange = window.exchange;
window.exchange = async message => {
  if (message.op === "testSeedBadge") return JSON.stringify(seedBadge());
  if (message.op === "testSpecInstance") {
    const { id, phase, markdown } = message;
    const data = instanceSnapshot(id);
    return JSON.stringify({ iconId: data.iconId, minusId: data.minusId, trace: JSON.stringify({ phase, markdown, data }) });
  }
  if (message.op === "testSpecTokens") {
    const { phase, markdown, undo, redo } = message;
    const data = tokenSnapshot(message.id);
    return JSON.stringify({ ...data, trace: JSON.stringify({ phase, markdown, undo, redo, data }) });
  }
  if (message.op === "testSpecLinks") {
    const graph = self.viewportTestGraph();
    return JSON.stringify(graph.getChildren(message.id).map(({ text, styleRuns }) => ({
      text,
      runs: styleRuns.flatMap(({ start, length, style }) => {
        const token = style.boundVariables?.characters;
        const link = style.hyperlink;
        return token || link ? [{ start, length, token, link, decoration: style.textDecoration }] : [];
      })
    })));
  }
  if (message.op !== "testBoardSpecNode") return boardSpecExchange(message);
  const graph = self.viewportTestGraph();
  const visit = id => {
    const { type, text, x, y, width, height, childIds, textParagraphs, shapeWithTextType,
      connectorStart, connectorEnd } = graph.getNode(id);
    const kinds = type === "SPEC" ? childIds.map(child => {
      const block = graph.getNode(child).pluginData.find(p => p.pluginId === "open-pencil" && p.key === "specBlock");
      return JSON.parse(block.value).kind;
    }) : undefined;
    return { type, text, box: [x, y, width, height], kinds, blockIds: kinds && childIds, shapeKind: shapeWithTextType,
      start: connectorStart, end: connectorEnd,
      children: childIds.map(visit),
      lists: textParagraphs.map(p => p.listType + (p.checked ? "+" : "")) };
  };
  return JSON.stringify(visit(message.id));
};
""")
    if test:
        # Mutate the fixture through the test engine only. A subsequent
        # ordinary selection projects the changed graph to the real cache.
        with (assets / "engine.js").open("a") as script:
            script.write("""
const gridExchange = window.exchange;
window.exchange = async message => {
  if (message.op === "testHoldPasteDecode") {
    // Only this disposable tab is armed. Keep the real bitmap pending at
    // the decoder boundary while the workspace sends Close to WebKit.
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const exchange = window.exchange;
    const decode = window.createImageBitmap;
    let paste, size;
    window.exchange = async request => {
      if (request.op === "testAwaitDecode") {
        const timeout = setTimeout(() => started.reject(Error("PNG decode did not start")), 3000);
        return started.promise.finally(() => clearTimeout(timeout));
      }
      if (request.op === "testReleaseDecode") {
        release.resolve();
        const outcome = await paste.then(() => "committed", error => error.code ?? String(error));
        const graph = self.viewportTestGraph();
        return JSON.stringify({ outcome, size, nodes: graph.nodes.size, images: graph.images.size });
      }
      if (request.op !== "transfer" || request.action !== "paste") return exchange(request);
      window.createImageBitmap = async (...args) => {
        const pending = decode.apply(window, args);
        if (args[0].type !== "image/png") return pending;
        window.createImageBitmap = decode;
        started.resolve("true");
        const bitmap = await pending;
        size = [bitmap.width, bitmap.height];
        await release.promise;
        return bitmap;
      };
      paste = exchange(request);
      return paste;
    };
    return "true";
  }
  if (message.op === "testTransferFixture") {
    const graph = self.viewportTestGraph();
    const photo = graph.getNode(message.photo);
    const frame = graph.createNode("FRAME", photo.parentId,
      { name: "Clipboard Frame", x: 12, y: 30, width: 160, height: 130 });
    const nested = graph.createNode("FRAME", frame.id,
      { name: "Clipboard Nested", x: 5, y: 8, width: 115, height: 100 });
    graph.createNode("RECTANGLE", nested.id,
      { name: "Clipboard Photo", x: 2, y: 3, width: 100, height: 75, fills: photo.fills });
    return JSON.stringify(frame.id);
  }
  if (message.op === "testTransferTree") {
    const graph = self.viewportTestGraph();
    const inspect = id => {
      const n = graph.getNode(id);
      const hash = n.fills.find(f => f.type === "IMAGE")?.imageHash;
      return { name: n.name, x: n.x, y: n.y, children: n.childIds.map(inspect),
        png: hash && Array.from(graph.images.get(hash)) };
    };
    return JSON.stringify(inspect(message.id));
  }
  if (message.op === "testDeleteLayer") {
    const { reason, revision, visit } = self.testDeleteLayer(message.id);
    if (reason) throw Error(reason);
    return gridExchange({ op: "refreshImages", revision, visit });
  }
  if (message.op === "testIndentation")
    return JSON.stringify(self.viewportTestGraph().getNode(message.id).textParagraphs.map(p => p.indentation));
  if (message.op === "testLabelLists") {
    const node = self.viewportTestGraph().getNode(message.id);
    return JSON.stringify(node.text.split("\\n").map((_, i) => {
      const p = node.textParagraphs[i];
      return (p?.listType ?? "NONE") + (p?.checked ? "+" : "");
    }));
  }
  if (message.op === "testLabelLinks") {
    const node = self.viewportTestGraph().getNode(message.id);
    return JSON.stringify(Array.from({ length: node.text.length }, (_, i) =>
      node.styleRuns.find(r => r.start <= i && i < r.start + r.length)?.style.hyperlink?.value ?? ""));
  }
  if (message.op === "testLabelStyles") {
    const node = self.viewportTestGraph().getNode(message.id);
    return JSON.stringify(Array.from(node.text, (_, i) => {
      const s = node.styleRuns.find(r => r.start <= i && i < r.start + r.length)?.style;
      return ((s?.fontWeight ?? node.fontWeight) === 700 ? 4 : 0) |
        ((s?.italic ?? node.italic) ? 2 : 0) | ((s?.textDecoration ?? node.textDecoration) === "UNDERLINE" ? 1 : 0);
    }));
  }
  if (message.op === "testLabelCase") {
    const node = self.viewportTestGraph().getNode(message.id);
    return JSON.stringify([node.text, node.textCase]);
  }
  if (message.op === "testDecorationRuns") {
    const node = self.viewportTestGraph().getNode(message.id);
    return JSON.stringify(Array.from(node.text, (_, i) => {
      const paint = node.styleRuns.find(r => r.start <= i && i < r.start + r.length)?.style.textDecorationFills?.[0];
      return paint ? { ...paint.color, a: paint.opacity } : null;
    }));
  }
  if (message.op === "testChecklist")
    return JSON.stringify(self.viewportTestGraph().getNode(message.id).textParagraphs.map(p => !!p.checked));
  if (message.op !== "testGridFill") return gridExchange(message);
  const graph = self.viewportTestGraph();
  const color = { r: 0.5, g: 0.5, b: 0.8, a: 1 };
  const fills = message.empty ? [] : [{ type: "SOLID", color, visible: true, opacity: 1 }];
  graph.updateNode(message.id, { fills });
  return "true";
};
""")
        manifest = app / "app.json"
        manifest.write_text(manifest.read_text().replace("dev.exact.openpencil", "dev.exact.openpencil.witness"))
        # Address an exact event in the AppKit script, including the focus target after paging.
        contract = app / "app.contract"
        rows = 'column(max-height=(expandedDiagnostic == "" ? 240 : 400),'
        contract.write_text(contract.read_text()
                            .replace('testId="diagnostics-event"', 'testId=`diagnostic-${entry.id}`')
                            .replace(rows, rows + ' testId="diagnostics-list",'))
        board = module / "Board.swift"
        call = "chooseSaveURL(window, name: name, fileExtension: snapshot.fileExtension) {"
        if board.read_text().count(call) != 1:
            raise RuntimeError("Expected one save panel call to replace in the test board")
        witness_source = (ROOT / "tools/native/Witness.swift").read_text()
        if rooms:
            witness_source = (witness_source.split("@MainActor private var requests", 1)[0] +
                              (ROOT / "tools/native/RoomWitness.swift").read_text())
        elif scoped_files or automation or agents:
            focused = ("AgentWitness.swift" if agents else
                       "AutomationWitness.swift" if automation else "ScopedFilesWitness.swift")
            witness_source = (witness_source.split("@MainActor private var requests", 1)[0] +
                              (ROOT / "tools/native" / focused).read_text())
        elif vectors or board_specs:
            focused = "BoardSpecWitness.swift" if board_specs else "VectorWitness.swift"
            witness_source = (witness_source.split("@MainActor private var requests", 1)[0] +
                              (ROOT / "tools/native" / focused).read_text())
        elif icon_picker or photo_picker:
            witness = "PhotoPickerWitness.swift" if photo_picker else "IconPickerWitness.swift"
            fixture = "photos.mjs" if photo_picker else "iconify.mjs"
            witness_source = (witness_source.split("@MainActor private var requests", 1)[0] +
                              (ROOT / "tools/native" / witness).read_text())
            with (assets / "engine.js").open("a") as script:
                script.write("\n" + (ROOT / "tools/native" / fixture).read_text())
        elif image_replace:
            witness_source = (witness_source.split("@MainActor private var requests", 1)[0] +
                              (ROOT / "tools/native/ImageReplaceWitness.swift").read_text())
        board_source = board.read_text()
        if "func testFIGPreparation(" in witness_source:
            read = "    var data = bytes"
            assert board_source.count(read) == 1
            board_source = board_source.replace(read, "    try await testFIGPreparation(next)\n" + read)
        if icon_picker_negative_control or photo_picker_negative_control:
            anchor = 'message["point"] = ["x": center.x, "y": center.y]'
            assert board_source.count(anchor) == 1
            board_source = board_source.replace(anchor, 'message["point"] = ["x": center.x + 12, "y": center.y]')
        if image_replace:
            board_source = board_source.replace("chooseReplacementImage(window) {", "testReplacementURL {")
        if image_replace_negative_control:
            reset = 'message["resetCrop"] = false'
            assert board_source.count(reset) == 1
            board_source = board_source.replace(reset, 'message["resetCrop"] = true')
        if image_crop_negative_control:
            dispatch = 'transferCanvas("cropImage", imageCrop: (choice.layer, crop))'
            assert board_source.count(dispatch) == 1
            board_source = board_source.replace(dispatch, "_ = crop")
        if automation_projection_control:
            anchor = 'let next: Snapshot = try await target.request(["op": "automationSnapshot"])'
            assert board_source.count(anchor) == 1
            board_source = board_source.replace(anchor, anchor + "\n        if next.revision == 6 { return }")
        if not (scoped_files or automation or agents or board_specs or icon_picker or photo_picker or rooms):
            witness_source += "\n" + (ROOT / "tools/native/SVGPlacementWitness.swift").read_text()
            board_source = board_source.replace("chooseSVGExportURL(window, name: name) {", "testSVGExportURL(name: name) {")
        board.write_text(board_source.replace(call, "testSaveURL {")
                         .replace("let grant = ScopedFile(url, access: .create)",
                                  "try await holdDialogSave()\n      let grant = ScopedFile(url, access: .create)")
                         .replace("active = UUID().uuidString",
                                  'active = trial.hasPrefix("search-close-") ? "probeDoc" : UUID().uuidString')
                         .replace("UserDefaults.standard", "TestRecents()") + "\n" + witness_source)
        if board_specs:
            source = board.read_text()
            start = source.index("  @objc private func editSpecSource()")
            end = source.index("  private func connectorEndpoint", start)
            editor = (source[start:end]
                      .replace("window.attachedSheet === sheet", "self.testMarkdownSheet === sheet")
                      .replace("window.endSheet(sheet)", "self.testMarkdownSheet = nil; window.makeFirstResponder(self)")
                      .replace('window.beginSheet(sheet) { [weak self, weak window] _ in\n'
                               '        if let self, let window { window.makeFirstResponder(self) }\n'
                               '      }', 'testMarkdownSheet = sheet'))
            assert "beginSheet" not in editor
            board.write_text(source[:start] + editor + source[end:])
        cache = module / "FontCache.swift"
        assert cache.read_text().count("URL.cachesDirectory") == 1
        cache.write_text(cache.read_text().replace("URL.cachesDirectory",
                         'URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!)'))
        storage = module / "ScopedFiles.swift"
        storage.write_text(storage.read_text().replace("URL.applicationSupportDirectory",
                           'URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS_RECORDS"] '
                           '?? ProcessInfo.processInfo.environment["WITNESS"]!)'))
        if scoped_files:
            for original, replacement in (
                ("      do { try FileManager.default.linkItem",
                 "      try ScopedFilesRace.beforeLink()\n      do { try FileManager.default.linkItem"),
                ('        case "replace":', '''        case "witness-edit-queued":
          try ScopedFilesRace.mark("edit-queued")
          data = nil
        case "replace":'''),
                ('          try await store.replace(grant, expected: body["expected"] as? String, bytes: bytes)',
                 '''          try await store.replace(grant, expected: body["expected"] as? String, bytes: bytes)
          if ScopedFilesRace.trial == "scoped-files-after-link" {
            try await ScopedFilesRace.hold("after-link")
          }'''),
                ('          try await store.put(id, bytes: bytes, name: body["name"] as? String)',
                 '''          if ScopedFilesRace.trial == "scoped-files-revision-race",
             body["name"] != nil, !ScopedFilesRace.exists("draft-held") {
            try await ScopedFilesRace.hold("draft-held")
          }
          try await store.put(id, bytes: bytes, name: body["name"] as? String)
          if ScopedFilesRace.trial == "scoped-files-revision-race", body["name"] != nil,
             ScopedFilesRace.exists("edit-queued"), ScopedFilesRace.exists("first-draft-written") {
            try ScopedFilesRace.mark("second-draft-written")
          } else if ScopedFilesRace.trial == "scoped-files-revision-race", body["name"] != nil {
            try ScopedFilesRace.mark("first-draft-written")
          }'''),
            ):
                source = storage.read_text()
                assert source.count(original) == 1, original
                storage.write_text(source.replace(original, replacement))
        engine = module / "Engine.swift"
        if board_specs:
            offline, count = re.subn(r"connect-src pencil:.*?;", "connect-src pencil:;",
                                     engine.read_text(), flags=re.S)
            assert count == 1
            engine.write_text(offline)
        address = "URLRequest(url: url)"
        if engine.read_text().count(address) != 1:
            raise RuntimeError("Expected one font download to replace in the test engine")
        transfer_write = "replyHandler(writer.board.writeObjects([item]), nil)"
        if not (scoped_files or automation or agents or vectors or board_specs or image_replace or icon_picker or photo_picker or rooms):
            engine.write_text(engine.read_text().replace(transfer_write,
                              "replyHandler(!denyWitnessTransfer() && writer.board.writeObjects([item]), nil)"))
        engine.write_text(engine.read_text().replace(address, "URLRequest(url: testOnline(url))")
                          .replace('let files = FontFile.list(query["family"])',
                                   'let files = ProcessInfo.processInfo.environment["TRIAL"]?.contains("fallback") == true ? [] : FontFile.list(query["family"])')
                          .replace("  func request<T: Decodable>", "  var witnessNativeReply: (@MainActor ([String: Any]) async -> Void)?\n\n  func request<T: Decodable>")
                          .replace("    return try JSONDecoder().decode(T.self, from: Data(json.utf8))",
                                   "    await witnessNativeReply?(request)\n    return try JSONDecoder().decode(T.self, from: Data(json.utf8))"))
        if scoped_files:
            source = engine.read_text()
            exchange = "try { await window.loaded; return await window.exchange(message) }"
            assert source.count(exchange) == 1
            engine.write_text(source.replace(exchange, """try {
        await window.loaded;
        const reply = window.exchange(message);
        if (message.intent?.kind === "move")
          await window.webkit.messageHandlers.scopedFiles.postMessage({ op: "witness-edit-queued", id: "" });
        return await reply;
      }"""))
        provider = module / "Workspace.swift"
        if rooms:
            source = engine.read_text()
            if rooms_rejoin_control:
                policy = "config.preferences.inactiveSchedulingPolicy = .none"
                assert source.count(policy) == 1
                source = source.replace(policy, "config.preferences.inactiveSchedulingPolicy = .suspend")
            csp = re.search(r"connect-src pencil:.*?;", source, re.S).group()
            request = "    var message = request"
            assert source.count(csp) == source.count(request) == 1
            engine.write_text(source.replace(csp, "connect-src pencil: ws://127.0.0.1:*;").replace(request, request + """
    if message["op"] as? String == "roomAttach" {
      message["witnessRelay"] = ProcessInfo.processInfo.environment["NATIVE_ROOM_RELAY"]!
      message["witnessStun"] = ProcessInfo.processInfo.environment["NATIVE_ROOM_STUN"]!
    }
"""))
            source = provider.read_text()
            assert source.count("NSPasteboard.general") == 2
            provider.write_text(source.replace("NSPasteboard.general", "roomWitnessPasteboard"))
            source = board.read_text()
            canvas = "var canvasClipboard: () -> NSPasteboard = { .general }"
            assert source.count(canvas) == 1
            source = source.replace(canvas, canvas.replace(".general", "roomWitnessPasteboard"))
            for operation, fault in [("body.setString(text, forType: .string)", "stage"),
                                     ("clipboard.writeObjects([body])", "write")]:
                assert source.count(operation) == 1
                source = source.replace(operation, f"(!refuseRoomCopy(.{fault}) && {operation})")
            board.write_text(source.replace("NSPasteboard.general", "roomWitnessPasteboard"))
        if automation:
            consent = "try? self?.emitAutomationConsent(value)"
            assert provider.read_text().count(consent) == 1
            provider.write_text(provider.read_text().replace(
                consent, "self?.board.testAutomationConsent(value); " + consent))
        provider_text = provider.read_text()
        if "func testDiagnosticFields(" in witness_source:
            provider_text = provider_text.replace("emitDiagnosticFields(row.fields)",
                                                  "emitDiagnosticFields(board.testDiagnosticFields(row.fields))")
            provider_text = provider_text.replace("watchReport(shown); return",
                                                  "watchReport(shown); if shown { board.testReportOpened() }; return")
        if negative_control and agents:
            hook = "self?.refreshExternal(tabId, target: target)"
            assert board.read_text().count(hook) == 1
            board.write_text(board.read_text().replace(hook, "_ = target"))
        elif negative_control and board_specs:
            original = 'else if let shape {\n      if !event.isARepeat { armShape(shape) }'
            source = board.read_text()
            assert source.count(original) == 1, original
            board.write_text(source.replace(original, original.replace("!event.isARepeat", "shape != .spec && !event.isARepeat")))
        elif negative_control and alt_duplicate:
            source = board.read_text()
            intent = 'duplicate ? "duplicate" : "move"'
            assert source.count(intent) == 1, intent
            board.write_text(source.replace(intent, '"move"'))
        elif negative_control and shift_resize:
            source = board.read_text()
            constraint = "layer.resizeAspect ?? (shift ? layer.width / layer.height : nil)"
            assert source.count(constraint) == 1, constraint
            board.write_text(source.replace(constraint, "layer.resizeAspect"))
        elif negative_control and nested_placement:
            source = board.read_text()
            original = "if let raster = draft?.images.first, let image = NSImage(data: raster.data) {"
            assert source.count(original) == 1, original
            source = source.replace(original, original.replace("if let raster", "if false, let raster"))
            # Top-level cards move their existing raster instead of requesting a nested draft.
            position = "let box = copying && slot < originalCount ? row.box : displayedBox(row, in: index)"
            assert source.count(position) == 1, position
            frozen = position.replace("displayedBox", "row.ownsGaps == true ? row.box : displayedBox")
            # Keep world coordinates but insert after the first sibling.
            drop = '"parentId": target.layerID, "index": 0'
            assert source.count(drop) == 1, drop
            source = source.replace(drop, '"parentId": target.layerID, "index": 1')
            board.write_text(source.replace(position, frozen))
        elif negative_control and not rooms:
            target_line = 'case .booleanUnion: board.vectorBoolean("UNION")'
            if provider_text.count(target_line) != 1:
                raise RuntimeError("Expected one booleanUnion dispatch to mutate for negative control")
            provider_text = provider_text.replace(target_line, "case .booleanUnion: break")
        provider.write_text(provider_text.replace("board.choose()", "board.testOpen()")
                            .replace("board.startRecents()", "board.startRecents(); board.testFieldTraversal()")
                            .replace("board.saveCopy()", "board.testSave()")
                            .replace("board.dispose()", 'board.reportEditorStatus(); board.dispose(); print("retired", board.closed)'))
    for args in [["check", "app.contract"], ["check", "web"], ["check", "macos"], ["test"],
                 ["build", "macos", "--out", out]]:
        subprocess.run([CLI, *args], check=True, cwd=app)
    product = out / "Pencil.app"
    if file_associations:
        declare_documents(product)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", product], check=True)
    for asset in assets.iterdir():
        assert (product / "Contents/Resources/Engine.bundle" / asset.name).read_bytes() == asset.read_bytes()
    return product


FOREGROUND = False
LAUNCH_ID = "dev.exact.openpencil.launchprobe"
LSREGISTER = ("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework"
              "/Support/lsregister")


def stop_launch_app(product):
    executable = str(product / "Contents/MacOS/Pencil")
    processes = subprocess.check_output(["ps", "-axo", "pid=,command="], text=True)
    pids = []
    for line in processes.splitlines():
        fields = line.strip().split(maxsplit=1)
        if len(fields) == 2 and fields[1].startswith(executable + " "):
            pids.append(int(fields[0]))
    for pid in pids:
        os.kill(pid, signal.SIGTERM)
    if pids:
        time.sleep(0.2)
        processes = subprocess.check_output(["ps", "-axo", "pid=,command="], text=True)
        for line in processes.splitlines():
            fields = line.strip().split(maxsplit=1)
            if len(fields) == 2 and fields[1].startswith(executable + " "):
                os.kill(int(fields[0]), signal.SIGKILL)


def launch_through_system(product, folder, trial, first, later=(), script=""):
    report, errors = folder / (trial + ".json"), folder / (trial + ".err")
    process = subprocess.Popen(
        ["open", "-W", "-n", "-g", "-j", "-a", product, "--stderr", errors, first, "--args",
         "--exact-probe", report, "--exact-appearance", "light", "--exact-snapshot-png",
         folder / (trial + "-host.png"), "--exact-exit-after-probe", "--exact-script",
         "resize:1540:960;wait:6000;" + script + "wait:8000"])
    try:
        for file in later:
            time.sleep(3)
            subprocess.run(["open", "-g", "-j", "-a", product, file], check=True)
        try:
            process.wait(timeout=60)
        except subprocess.TimeoutExpired:
            raise AssertionError(f"{trial}: the app did not finish its script") from None
    finally:
        process.kill()
        process.wait()
        stop_launch_app(product)
    print(errors.read_text(), flush=True)
    data = json.loads(report.read_text())
    assert not data["script"]["missed"], data
    return data["texts"]


def tabs_named(texts, path):
    # macOS hands back decomposed file names.
    wanted = unicodedata.normalize("NFC", path.name + "  ·  Saved")
    return sum(unicodedata.normalize("NFC", text) == wanted for text in texts)


def verify_launch_files(product, folder, negative=False):
    # A space, non-ASCII, and the characters a URL would otherwise split on.
    cold = folder / "Cold ünï #1 & 50%?.fig"
    warm = folder / "warm.jam"
    for file in (cold, warm):
        shutil.copyfile(SOURCE / FIXTURE, file)
    info = plistlib.loads((product / "Contents/Info.plist").read_bytes())
    claimed = {uti for entry in info.get("CFBundleDocumentTypes", []) for uti in entry["LSItemContentTypes"]}
    assert claimed == {"dev.exact.openpencil.fig", "dev.exact.openpencil.jam"}, claimed
    assert not any("file" in entry["CFBundleURLSchemes"] for entry in info.get("CFBundleURLTypes", []))
    print("PASS bundle declares .fig and .jam without claiming file: URL links")

    if negative:
        texts = launch_through_system(product, folder, "negative-control", cold,
                                      script="press:welcome-skip;")
        assert tabs_named(texts, cold) == 0, ("negative control unexpectedly opened the file", texts)
        print("PASS negative control: LaunchServices delivery without workspace routing is rejected")
        return

    texts = launch_through_system(product, folder, "first-run", cold, script="press:welcome-skip;")
    assert tabs_named(texts, cold) == 1, ("cold file did not open after the welcome", texts)
    print("PASS first run opens the launched file once the welcome is dismissed")

    subprocess.run(["defaults", "delete", LAUNCH_ID + ".positive", "pencil.welcome.v1"], check=True)
    texts = launch_through_system(product, folder, "tour", cold,
                                  script="press:welcome-tour;wait:7000;press:tour-next;")
    assert tabs_named(texts, cold) == 1 and any("2 · Slots" in text for text in texts), texts
    print("PASS first-run launch keeps the chosen tour in front")

    texts = launch_through_system(product, folder, "cold-warm", cold, later=(warm, cold, warm))
    assert tabs_named(texts, cold) == 1, ("cold file did not open exactly once", texts)
    assert tabs_named(texts, warm) == 1, ("warm file did not open exactly once", texts)
    print("PASS cold launch opens the file; a running app opens another and reuses open tabs")


def launch_files(negative, visual_out):
    app_id = LAUNCH_ID + (".negative" if negative else ".positive")
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        work = Path(tmp).resolve()
        folder = work / "evidence"
        folder.mkdir()
        support = Path.home() / "Library/Application Support" / app_id
        product = None
        try:
            subprocess.run(["defaults", "delete", app_id], capture_output=True)
            shutil.rmtree(support, ignore_errors=True)
            product = package(work, work / "product", False, app_id=app_id, launch_control=negative,
                              file_associations=True)
            verify_launch_files(product, folder, negative)
        finally:
            if product:
                subprocess.run([LSREGISTER, "-u", product])
            subprocess.run(["defaults", "delete", app_id], capture_output=True)
            shutil.rmtree(support, ignore_errors=True)
            if visual_out:
                visual_out.mkdir(parents=True, exist_ok=True)
                for capture in folder.glob("*.png"):
                    shutil.copy(capture, visual_out / ("launch-files-" + capture.name))


def launch(product, folder, trial, script, appearance=None, *, timeout=40, environment=None):
    report = folder / (trial + ".json")
    opening = "" if trial.startswith("welcome") or (trial.startswith("scoped-files-") and trial.endswith("-relaunch")) else "press:open;"
    panel = trial == "close-real-panel" or trial.startswith("commands-panel-")
    if panel and not FOREGROUND:
        raise RuntimeError("Real panels require --check-panel")
    visible = FOREGROUND and (panel or trial.startswith(("commands-", "welcome-focus-", "view-escape-")))
    flags = [] if visible else ["--exact-background"]
    if appearance:
        flags.extend(["--exact-appearance", appearance, "--exact-snapshot-png", folder / (trial + "-host.png")])
    # Viewport trials share preferences but each starts with the original document.
    records = folder / trial if "page-visits" in folder.parts else folder
    result = subprocess.run([product / "Contents/MacOS/Pencil", *flags,
                             "--exact-probe", report, "--exact-exit-after-probe", "--exact-script",
                             "resize:1540:960;wait:200;" + opening + script],
                            cwd=folder, capture_output=True, text=True, timeout=timeout,
                            env={**os.environ, **(environment or {}),
                                 "TRIAL": trial, "WITNESS": str(folder), "WITNESS_RECORDS": str(records)})
    print(result.stderr, result.stdout, flush=True)
    result.check_returncode()
    data = json.loads(report.read_text())
    assert not data["script"]["missed"], data
    print(trial, data["launch_ms"], data["texts"])
    assert "retired true" in result.stdout
    return result.stdout


def native_room_relay():
    return subprocess.Popen(["node", "--input-type=module", "-e", """
      import { once } from "node:events";
      import { createServer } from "node:http";
      import { attachMqttRelay } from "./mqtt-relay.mjs";
      import { startStunServer } from "./stun-server.mjs";
      const server = createServer();
      attachMqttRelay(server);
      const stun = await startStunServer();
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      console.log(JSON.stringify({
        NATIVE_ROOM_RELAY: "ws://127.0.0.1:" + server.address().port + "/mqtt",
        NATIVE_ROOM_STUN: stun.url
      }));
    """], cwd=ROOT / "tools/rooms", stdout=subprocess.PIPE, text=True)


def verify_rooms(product, folder, bun, negative, visual_out, rejoin_control=False):
    (folder / "welcome.done").touch()
    relay = native_room_relay()
    try:
        environment = json.loads(relay.stdout.readline())
        trial = "native-rooms-negative" if negative else "native-rooms"
        if rejoin_control:
            trial = "native-rooms-rejoin-control"
        output = launch(product, folder, trial,
                        "wait:60000", "light", timeout=75, environment=environment)
    finally:
        relay.terminate()
        relay.wait(timeout=10)
    if negative:
        assert "PASS native Share, copy link, invalid join, new tab and edit to peer" in output, output
        assert "PASS negative-control baseline retained the original component" in output, output
        assert "FAIL native rooms: peer instance swap did not reach native" in output, output
        raise SystemExit("Negative control: blocked Yjs update left the native instance linked to the original component")
    if rejoin_control:
        assert "PASS native Share, copy link, invalid join, new tab and edit to peer" in output, output
        assert "PASS native leave retained the swapped component while the peer reverted; scoped save acknowledged" in output, output
        assert "PASS negative control: second join opened a room tab" in output, output
        assert "FAIL native rooms: Second join did not reopen the room" in output.splitlines(), output
        raise SystemExit("Negative control: suspended WebKit prevented the second native room join")
    assert "PASS native leave retained the swapped component while the peer reverted; scoped save acknowledged" in output, output
    assert "PASS room Save Copy retained the destination after a peer edit" in output, output
    assert "PASS room Save and Close wrote the copy after a peer edit and closed the tab" in output, output
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { parseFigFile } from "@open-pencil/core/io/formats/fig";
      async function page(path) {
        const graph = await parseFigFile(await Bun.file(path).arrayBuffer());
        return graph.getChildren(graph.getPages()[0].id);
      }
      const nodes = await page(process.argv[1]);
      const live = await page(process.argv[2]);
      const closing = await page(process.argv[3]);
      assert.ok(live.some(node => node.name === "Edit during Save Copy" && node.x === 260));
      assert.ok(closing.some(node => node.name === "Edit during Save and Close" && node.x === 450));
      const component = nodes.find(node => node.type === "COMPONENT" && node.name === "Alternate badge");
      const instance = nodes.find(node => node.type === "INSTANCE");
      assert.ok(component && instance);
      assert.equal(instance.componentId, component.id);
      assert.equal(instance.x, 140);
      assert.ok(nodes.some(node => node.name === "Native room edit" && node.x === 16));
      console.log("PASS decoded FIG: saved native edit and instance linked to Alternate badge");
    """, folder / "native-room-copy.fig", folder / "native-room-live.fig",
         folder / "native-room-close.fig"], cwd=SOURCE, check=True)
    png = (folder / "native-rooms.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step30-native-rooms.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")
        png = (folder / "native-rooms-rejoin.png").read_bytes()
        assert png.startswith(b"\x89PNG\r\n\x1a\n")
        capture = visual_out / "0402-step33-native-rooms-rejoin.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_comments(product, folder, bun, negative, visual_out, *, replies=False, resolution=False):
    (folder / "welcome.done").touch()
    subprocess.run([bun, "-e", """
      import { SceneGraph } from "@open-pencil/scene-graph";
      import { figFormat } from "@open-pencil/core/io";
      const graph = new SceneGraph();
      graph.addPage("Review page");
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    """, folder / "Room comments.fig"], cwd=SOURCE, check=True)
    relay = native_room_relay()
    try:
        environment = json.loads(relay.stdout.readline())
        trial = "native-rooms-resolution" if resolution else "native-rooms-replies" if replies else "native-rooms-comments"
        if negative:
            trial += "-negative"
        wait = "wait:60000" if resolution else "wait:35000"
        output = launch(product, folder, trial, wait, "light", timeout=80 if resolution else 55, environment=environment)
    finally:
        relay.terminate()
        relay.wait(timeout=10)
    assert "PASS native guest joined the host document" in output, output
    if resolution:
        verify_rooms_resolution(folder, bun, negative, visual_out, output)
        return
    if replies:
        verify_rooms_replies(folder, bun, negative, visual_out, output)
        return
    assert "PASS native composer and engine rejected blank input and the engine refused a stale page visit" in output, output
    assert "PASS native composer restored its unsent draft only on its original page" in output, output
    if negative:
        assert "PASS negative control: native Share displayed its own post; relay peer retained only its original post" in output, output
        assert "FAIL native rooms: dropped Yjs update left the host without the native post" in output.splitlines(), output
        raise SystemExit("Negative control: blocked Yjs update left the native comment visible only to its author")
    assert "PASS native Share displayed both authors and bodies; Enter and Send posted and cleared the composer" in output, output
    assert "PASS both native room peers saved scoped FIG copies" in output, output
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { figFormat } from "@open-pencil/core/io";
      import { readComments } from "@open-pencil/scene-graph/comments";
      const expected = [
        ["Native Amber", "Native review <24 px>"],
        ["Native Amber", "Sent with the button"],
        ["Peer Indigo", "Check the layout"],
      ];
      async function read(path) {
        const { graph } = await figFormat.readDocument({ name: "Comments.fig", data: await Bun.file(path).arrayBuffer() });
        const threads = readComments(graph);
        assert.deepEqual(threads.map(({ author, text }) => [author, text]).sort(), expected);
        assert.ok(threads.every(thread => thread.pageId === graph.getPages()[0].id &&
          !thread.resolved && !thread.deleted && thread.replies.length === 0));
        return threads.toSorted((a, b) => a.id.localeCompare(b.id));
      }
      assert.deepEqual(await read(process.argv[1]), await read(process.argv[2]));
      console.log("PASS decoded scoped FIGs: both peers retained the same three page comment records");
    """, folder / "native-comments-copy.fig", folder / "peer-comments-copy.fig"], cwd=SOURCE, check=True)
    png = (folder / "native-rooms-comments.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step34-native-room-comments.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_replies(folder, bun, negative, visual_out, output):
    assert "PASS native Reply rejected blank, stale page, wrong room and missing thread requests" in output, output
    assert "PASS native Reply preserved separate drafts on thread and page switches and kept focus through a peer reply" in output, output
    if negative:
        assert "PASS negative control: native Share displayed its own reply; host kept its original replies" in output, output
        assert "FAIL native rooms: dropped Yjs update left the host without the native reply" in output.splitlines(), output
        raise SystemExit("Negative control: blocked Yjs update left the native reply visible only to its author")
    assert "PASS native Enter and Post reply both published to the selected thread and cleared its draft" in output, output
    assert "PASS both native reply peers saved scoped FIG copies" in output, output
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { figFormat } from "@open-pencil/core/io";
      import { readComments } from "@open-pencil/scene-graph/comments";
      async function read(path) {
        const { graph } = await figFormat.readDocument({ name: "Replies.fig", data: await Bun.file(path).arrayBuffer() });
        const threads = readComments(graph).toSorted((a, b) => a.text.localeCompare(b.text));
        assert.deepEqual(threads.map(({ author, text }) => [author, text]),
          [["Peer Indigo", "Check color"], ["Peer Indigo", "Check layout"]]);
        assert.ok(threads.every(thread => thread.pageId === graph.getPages()[0].id && !thread.resolved && !thread.deleted));
        assert.deepEqual(threads[0].replies, []);
        assert.deepEqual(threads[1].replies.map(({ author, text, deleted }) => [author, text, !!deleted]), [
          ["Peer Indigo", "Peer reply", false],
          ["Native Amber", "Native reply <24 px>", false],
          ["Native Amber", "Button reply", false],
        ]);
        return threads;
      }
      assert.deepEqual(await read(process.argv[1]), await read(process.argv[2]));
      console.log("PASS decoded scoped FIGs: both peers retained identical threads and replies");
    """, folder / "native-replies-copy.fig", folder / "peer-replies-copy.fig"], cwd=SOURCE, check=True)
    png = (folder / "native-rooms-replies.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step35-native-room-replies.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_resolution(folder, bun, negative, visual_out, output):
    assert "PASS native resolution refused stale page, wrong room, missing thread and wrong resolution" in output, output
    if negative:
        assert "PASS negative control: native Share hid the resolved thread; the host thread stayed open" in output, output
        assert "FAIL native rooms: dropped Yjs update left the host thread open" in output.splitlines(), output
        raise SystemExit("Negative control: blocked Yjs update left the host thread open")
    assert "PASS native Resolve and Reopen converged, dirtied both copies, and preserved the draft across visibility changes" in output, output
    assert "PASS replying to a visibly resolved thread reopened it on both peers" in output, output
    assert "PASS both native resolution peers saved scoped FIG copies" in output, output
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { figFormat } from "@open-pencil/core/io";
      import { readComments } from "@open-pencil/scene-graph/comments";
      async function read(side, suffix) {
        const path = `${process.argv[1]}/${side}-resolution-${suffix}.fig`;
        const { graph } = await figFormat.readDocument({ name: "Resolution.fig", data: await Bun.file(path).arrayBuffer() });
        const threads = readComments(graph).toSorted((a, b) => a.text.localeCompare(b.text));
        assert.deepEqual(threads.map(({ author, text }) => [author, text]), [
          ["Peer Indigo", "Check contrast"], ["Peer Indigo", "Check spacing"],
        ]);
        assert.ok(threads.every(thread => thread.pageId === graph.getPages()[0].id && !thread.deleted));
        return threads;
      }
      const resolved = await read("native", "resolved");
      assert.deepEqual(resolved, await read("peer", "resolved"));
      assert.deepEqual(resolved.map(({ resolved }) => resolved), [true, false]);
      assert.ok(typeof resolved[0].resolvedAt === "string" && !resolved[1].resolvedAt);
      assert.ok(resolved.every(thread => thread.replies.length === 0));
      const final = await read("native", "copy");
      assert.deepEqual(final, await read("peer", "copy"));
      assert.deepEqual(final.map(({ id }) => id), resolved.map(({ id }) => id));
      assert.deepEqual(final.map(({ resolved }) => resolved), [false, true]);
      assert.ok(!final[0].resolvedAt && typeof final[1].resolvedAt === "string");
      assert.deepEqual(final[0].replies.map(({ author, text }) => [author, text]), [["Native Amber", "Keep this draft"]]);
      assert.deepEqual(final[1].replies, []);
      console.log("PASS decoded scoped FIGs: both peers retained the same resolved and reopened threads and replies");
    """, folder], cwd=SOURCE, check=True)
    png = (folder / "native-rooms-resolution.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step36-native-room-resolution.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_pins(product, folder, bun, negative, visual_out, *, threads=False, clusters=False, drag=False):
    (folder / "welcome.done").touch()
    subprocess.run([bun, "-e", """
      import { SceneGraph } from "@open-pencil/scene-graph";
      import { writeComments } from "@open-pencil/scene-graph/comments";
      import { figFormat } from "@open-pencil/core/io";
      const graph = new SceneGraph();
      const first = graph.getPages()[0];
      first.name = "Anchor review";
      const second = graph.addPage("Second page");
      if (process.argv[2] === "threads") {
        const note = { author: "Ada", resolved: false, replies: [], x: 720, y: -240 };
        const start = "2026-01-01T00:00:00Z", later = "2026-01-02T00:00:00Z";
        writeComments(graph, [
          { ...note, id: "other", text: "Check margins", pageId: second.id, pageName: "Former name",
            createdAt: later, updatedAt: later },
          { ...note, id: "gone", text: "Deleted note", pageId: first.id, deleted: true,
            createdAt: start, updatedAt: later },
        ]);
      }
      for (const page of [first, second]) {
        graph.createNode("RECTANGLE", page.id, { name: "Anchor layer", x: 80, y: 80, width: 260, height: 190,
          fills: [{ type: "SOLID", color: { r: 0.08, g: 0.15, b: 0.23, a: 1 }, opacity: 1, visible: true }] });
      }
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    """, folder / "Room pins.fig", "threads" if threads else "pins"], cwd=SOURCE, check=True)
    relay = native_room_relay()
    try:
        environment = json.loads(relay.stdout.readline())
        trial = "native-rooms-pin-threads" if threads else "native-rooms-pins"
        if clusters:
            trial = "native-rooms-pin-clusters"
        if drag:
            trial = "native-rooms-pin-drag"
        if negative:
            trial += "-negative"
        output = launch(product, folder, trial, "wait:45000", "light", timeout=65, environment=environment)
    finally:
        relay.terminate()
        relay.wait(timeout=10)
    lines = output.splitlines()
    if drag:
        assert "PASS native pin preview stayed local and cancelled" in lines, output
        assert "PASS native pin moved once at 200% in the inactive pane" in lines, output
        if negative:
            assert "FAIL native rooms: dropped move left the peer at the original tip" in lines, output
            raise SystemExit("Negative control: dropped move left the peer at the original tip")
        assert "PASS peer edit cancelled the drag and both copies saved" in lines, output
        assert "PASS pin click preserved peer following" in lines, output
        assert "PASS peer zoom waited for pin release" in lines, output
        assert not any(line.startswith("FAIL native rooms:") for line in lines), output
        subprocess.run([bun, "-e", """
          import assert from "node:assert/strict";
          import { figFormat } from "@open-pencil/core/io";
          import { readComments } from "@open-pencil/scene-graph/comments";
          async function read(path) {
            const { graph } = await figFormat.readDocument({ name: "Pins.fig", data: await Bun.file(path).arrayBuffer() });
            const threads = readComments(graph);
            assert.equal(threads.length, 1);
            const [thread] = threads;
            assert.equal(thread.pageId, graph.getPages()[0].id);
            assert.equal(graph.getNode(thread.nodeId).name, "Anchor layer");
            assert.deepEqual([thread.x, thread.y, thread.offsetX, thread.offsetY], [216, 196, 136, 116]);
            assert.equal(thread.text, "Check the anchor");
            assert.deepEqual(thread.replies.map(reply => reply.text), ["During drag"]);
            return thread;
          }
          assert.deepEqual(await read(process.argv[1]), await read(process.argv[2]));
          console.log("PASS decoded scoped FIGs match at the new layer offset");
        """, folder / "native-pin-drag.fig", folder / "peer-pin-drag.fig"], cwd=SOURCE, check=True)
        png = (folder / "native-rooms-pin-drag.png").read_bytes()
        assert png.startswith(b"\x89PNG\r\n\x1a\n")
        if visual_out:
            visual_out.mkdir(parents=True, exist_ok=True)
            capture = visual_out / "0402-step41-native-room-pin-drag.png"
            capture.write_bytes(png)
            print(f"{hashlib.sha256(png).hexdigest()}  {capture}")
        return
    if threads:
        verify_rooms_pin_threads(folder, bun, negative, visual_out, lines)
        return
    if clusters:
        assert "PASS native bridge formed a count on both peers" in lines, output
        assert "PASS native count fitted three tips in the clicked pane only" in lines, output
        if negative:
            assert "FAIL native rooms: dropped resolution left the peer clustered" in lines, output
            raise SystemExit("Negative control: dropped resolution left the peer clustered")
        assert "PASS native counts split per pane and respected local resolution visibility" in lines, output
        assert "PASS coincident tips remained clustered at 256x" in lines, output
        assert "PASS both overlapping numerals fitted their own pins" in lines, output
        assert not any(line.startswith("FAIL native rooms:") for line in lines), output
        for case in ("clusters", "overlap", "fit"):
            png = (folder / f"native-rooms-pin-{case}.png").read_bytes()
            assert png.startswith(b"\x89PNG\r\n\x1a\n")
            if visual_out:
                visual_out.mkdir(parents=True, exist_ok=True)
                step = 40 if case == "fit" else 39
                capture = visual_out / f"0402-step{step}-native-room-pin-{case}.png"
                capture.write_bytes(png)
                print(f"{hashlib.sha256(png).hexdigest()}  {capture}")
        return
    assert "PASS native room pins followed the layer on the author board" in lines, output
    if negative:
        assert "FAIL native rooms: dropped Yjs update left the peer pin at the old tip" in lines, output
        raise SystemExit("Negative control: dropped Yjs update left the peer pin at the old tip")
    assert "PASS native room pins cleared on leave" in lines, output
    assert not any(line.startswith("FAIL native rooms:") for line in lines), output
    png = (folder / "native-rooms-pins.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step37-native-room-pins.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_pin_threads(folder, bun, negative, visual_out, lines):
    assert "PASS canvas pin opened Share, focused Reply and drew a selected outline" in lines, "\n".join(lines)
    if negative:
        assert "FAIL native rooms: dropped Yjs update left the peer without the pin reply" in lines, "\n".join(lines)
        raise SystemExit("Negative control: dropped Yjs update left the peer without the pin reply")
    assert "PASS pin reply reached the peer under the selected thread" in lines, "\n".join(lines)
    assert "PASS native Share searched text, authors and anchors with local pins, drafts and live reply focus" in lines, "\n".join(lines)
    assert "PASS native Share combined search with remote resolution and Show resolved" in lines, "\n".join(lines)
    assert "PASS native Only my threads followed names, live replies, search and resolution locally" in lines, "\n".join(lines)
    assert "PASS native Share sorted by start time with stable ties, filters, live replies and local drafts" in lines, "\n".join(lines)
    assert "PASS native Share kept document numbers across pages, deletion, filters and sorts" in lines, "\n".join(lines)
    assert "PASS native Share switched pages at destination zoom with local filters, selection cleared and drafts restored" in lines, "\n".join(lines)
    assert "PASS overlap, toggle, pin switches and remote resolution preserved independent drafts" in lines, "\n".join(lines)
    assert "PASS ruler blocked the pin click; hiding it made the same point clickable" in lines, "\n".join(lines)
    assert "PASS inactive-pane pin activated its own page and focused Reply with its draft" in lines, "\n".join(lines)
    assert "PASS both native pin thread peers saved scoped FIG copies" in lines, "\n".join(lines)
    assert "PASS Share centered offscreen and clustered tips at 200% and 50% with Reply focused" in lines, "\n".join(lines)
    assert "PASS Share centered the moved tip after committing Properties" in lines, "\n".join(lines)
    assert "PASS Share preserved Fit zoom when Reply shortened the pane" in lines, "\n".join(lines)
    assert "PASS cross-page Share preserved Fit with a remembered reply" in lines, "\n".join(lines)
    assert "PASS hidden Share received the peer reply and rejected the resolved target" in lines, "\n".join(lines)
    assert "PASS hidden Share centered both pages and restored the destination draft" in lines, "\n".join(lines)
    assert "PASS native pin menu and Shift+C hid and restored split pins and counts" in lines, "\n".join(lines)
    assert "PASS hidden Share followed its view through reindexing and rejected a replacement" in lines, "\n".join(lines)
    assert "PASS peer resolution replaced stale pin actions and dismissed the hidden menu" in lines, "\n".join(lines)
    assert "PASS inactive pin Resolve and Reopen preserved a concurrent reply, drafts and pane focus" in lines, "\n".join(lines)
    assert "PASS native Copy text kept open and resolved pin bodies exact, drafts and focus through refusal" in lines, "\n".join(lines)
    assert "PASS guest Delete invalidated both prompts, preserved other drafts and saved both copies" in lines, "\n".join(lines)
    assert "PASS both peers deleted individual replies and preserved drafts, focus and the resolved pin" in lines, "\n".join(lines)
    assert "PASS selected More actions, peer resolution, Copy text, Cancel and confirmed Delete" in lines, "\n".join(lines)
    assert "PASS inactive Resolve kept canvas focus through a peer move and Zoom In changed only the lower pane" in lines, "\n".join(lines)
    assert "PASS leaving the room cleared the selected pin thread" in lines, "\n".join(lines)
    assert not any(line.startswith("FAIL native rooms:") for line in lines), "\n".join(lines)
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { figFormat } from "@open-pencil/core/io";
      import { byCreatedAt, commentThreadNumbers, readComments } from "@open-pencil/scene-graph/comments";
      async function read(path, stage) {
        const { graph } = await figFormat.readDocument({ name: "Pins.fig", data: await Bun.file(path).arrayBuffer() });
        const threads = readComments(graph).toSorted(byCreatedAt);
        const numbers = commentThreadNumbers(threads);
        const [first, second] = graph.getPages();
        // The pinned schema drops unknown fields, so check the stored JSON for UI metadata.
        const entry = graph.getNode(graph.rootId).pluginData.find(
          item => item.pluginId === "open-pencil" && item.key === "comments");
        const stored = JSON.parse(entry.value);
        assert.equal(stored.length, threads.length);
        assert.ok(stored.every(thread => !("number" in thread) && !("displayPageName" in thread)));
        assert.deepEqual(threads.map(({ id, text, pageId, deleted, resolved, replies }) =>
          [numbers.get(id), text, pageId, !!deleted, resolved, replies.map(({ author, text, deleted }) =>
            [author, text, !!deleted])]), [
          [1, "Deleted note", first.id, true, false, []],
          [2, "Check margins", second.id, false, false, []],
          [3, "Check the anchor", first.id, stage === "removed", true, [
            ["Native Amber", "Native reply from canvas", ["one", "none", "actions", "removed"].includes(stage)],
            ["Peer Indigo", "Adjusted the layout", ["none", "actions", "removed"].includes(stage)]]],
          [4, "Check spacing", first.id, !["threads-copy", "before"].includes(stage), false, [["Peer Indigo", "Spacing reviewed", false],
            ...(stage === "threads-copy" ? [] : [["Peer Indigo", "While confirming", false]])]],
        ]);
        return threads;
      }
      async function pair(stage) {
        const load = owner => read(process.argv[1] + "/" + owner + "-pin-" + stage + ".fig", stage);
        const native = await load("native");
        assert.deepEqual(native, await load("peer"));
        return native;
      }
      await pair("threads-copy");
      console.log("PASS decoded scoped FIGs: both peers kept the pin reply under its resolved thread");
      const before = await pair("before"), after = await pair("delete");
      assert.deepEqual(after, before.map((thread, index) => index === 3
        ? { ...thread, deleted: true, updatedAt: after[index].updatedAt } : thread));
      console.log("PASS both FIGs kept the tombstone, both replies and all other threads");
      for (const stage of ["one", "none"]) {
        const saved = await pair(stage);
        assert.deepEqual(saved, after.map((thread, index) => index !== 2 ? thread : {
          ...thread, updatedAt: saved[index].updatedAt,
          replies: thread.replies.map((reply, i) => i === 0 || stage === "none" ? { ...reply, deleted: true } : reply)
        }));
      }
      console.log("PASS both FIGs retained the resolved thread and only the requested reply tombstones");
      const actions = await pair("actions"), removed = await pair("removed");
      assert.deepEqual(removed, actions.map((thread, index) => index === 2
        ? { ...thread, deleted: true, updatedAt: removed[index].updatedAt } : thread));
      console.log("PASS both FIGs retained the deleted thread with both reply tombstones");
    """, folder], cwd=SOURCE, check=True)
    for step, name in [(38, "pin-threads"), (42, "share-thread"), (43, "search"), (44, "my-threads"),
                       (45, "thread-sort"), (46, "thread-numbers"), (47, "thread-pages"), (48, "hidden"),
                       (49, "pin-resolution"), (50, "pin-copy"), (51, "pin-delete"), (52, "pin-replies"),
                       (53, "thread-actions"), (54, "split-zoom")]:
        png = (folder / f"native-rooms-{name}.png").read_bytes()
        assert png.startswith(b"\x89PNG\r\n\x1a\n")
        if visual_out:
            visual_out.mkdir(parents=True, exist_ok=True)
            capture = visual_out / f"0402-step{step}-native-room-{name}.png"
            capture.write_bytes(png)
            print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_presence(product, folder, bun, negative, visual_out):
    (folder / "welcome.done").touch()
    fixture = folder / "Presence.fig"
    subprocess.run([bun, "-e", """
      import { createDocumentGraph } from "@open-pencil/core";
      import { SceneGraph } from "@open-pencil/scene-graph";
      import { figFormat } from "@open-pencil/core/io";
      const graph = new SceneGraph();
      const first = graph.getPages()[0], second = graph.addPage("Presence review");
      graph.createNode("RECTANGLE", first.id, { name: "First card", x: 20, y: 20, width: 140, height: 80 });
      graph.createNode("RECTANGLE", second.id, { name: "Review card", x: 20, y: 20, width: 140, height: 80 });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
      const mixed = createDocumentGraph("board", "light"), page = mixed.getPages()[0].id;
      const fills = [{ type: "SOLID", color: { r: 0.2, g: 0.4, b: 0.8, a: 1 }, opacity: 1, visible: true }];
      mixed.createNode("RECTANGLE", page, { name: "First", x: 40, y: 30, width: 80, height: 60, fills });
      mixed.createNode("RECTANGLE", page, { name: "Locked", x: 150, y: 30, width: 50, height: 40, locked: true, fills });
      mixed.createNode("RECTANGLE", page, { name: "Last", x: 240, y: 30, width: 50, height: 40, fills });
      mixed.createNode("RECTANGLE", page, { name: "Hidden", x: 340, y: 30, width: 50, height: 40, visible: false, fills });
      await Bun.write(process.argv[2], (await figFormat.writeDocument(mixed)).data);
    """, fixture, folder / "Locked group.jam"], cwd=SOURCE, check=True)
    relay = native_room_relay()
    try:
        environment = json.loads(relay.stdout.readline())
        output = launch(product, folder, "native-rooms-presence-negative" if negative else "native-rooms-presence",
                        "wait:35000", "light", timeout=55, environment=environment)
    finally:
        relay.terminate()
        relay.wait(timeout=10)
    assert "PASS native presence established before mutation" in output, output
    if negative:
        assert "PASS negative control: outbound awareness dropped after join" in output, output
        assert "FAIL native rooms: peer awareness did not reach native" in output, output
        raise SystemExit("Negative control: peer awareness did not reach native")
    assert "PASS native presence cleared and scoped FIG saved without document or history changes" in output, output
    assert "PASS peer deletion retired the native drag before release and preserved both Undo stacks" in output, output
    assert "PASS native drop after peer move preserved both positions through Undo and Redo" in output, output
    assert "PASS native group drop kept both absolute landings and preserved peer history through Undo and Redo" in output, output
    assert "PASS native room group drop moved the ordered movable subset and left the locked layer unchanged" in output, output
    assert "PASS native group drop moved the selected hidden layer" in output, output
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { parseFigFile } from "@open-pencil/core/io/formats/fig";
      for (const [stage, expected] of [
        ["drag-delete", [["Local Undo witness", 180, 30]]],
        ["drop", [["Drag target", 75, 80]]],
        ["drop-undo", [["Drag target", 20, 115]]],
        ["group-drop", [["Drag target", 75, 80], ["Local Undo witness", 215, 80]]],
        ["group-undo", [["Drag target", 20, 115], ["Local Undo witness", 180, 30]]],
        ["group-redo", [["Drag target", 75, 80], ["Local Undo witness", 215, 80]]],
      ]) {
        const copies = [];
        for (const host of ["native", "peer"]) {
          const file = process.argv[1] + "/" + host + "-" + stage + ".jam";
          const graph = await parseFigFile(await Bun.file(file).arrayBuffer());
          const rows = graph.getChildren(graph.getPages()[0].id);
          assert.deepEqual(rows.map(({name, x, y}) => [name, x, y]), expected, file);
          copies.push(rows.map(({id, name, x, y}) => [id, name, x, y]));
        }
        if (stage.startsWith("group-")) assert.deepEqual(copies[0], copies[1], stage);
      }
      console.log("PASS native and peer boards after deletion, drop and Undo");
      console.log("PASS both group layers matched in native and peer copies on drop, Undo and Redo");
    """, folder], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { parseFigBuffer } from "@open-pencil/fig";
      const original = parseFigBuffer(await Bun.file(process.argv[1]).arrayBuffer());
      const saved = parseFigBuffer(await Bun.file(process.argv[2]).arrayBuffer());
      assert.deepEqual(saved.nodeChanges, original.nodeChanges);
      assert.doesNotMatch(JSON.stringify(saved.nodeChanges), /Native Amber|رفيق/);
      console.log("PASS decoded scoped FIG: original page and layer records; zero presence records");
    """, fixture, folder / "native-presence-copy.fig"], cwd=SOURCE, check=True)
    with zipfile.ZipFile(folder / "native-presence-copy.fig") as saved:
        with zipfile.ZipFile(fixture) as original:
            assert set(saved.namelist()) == set(original.namelist())
        for name in saved.namelist():
            data = saved.read(name)
            assert b"Native Amber" not in data and "رفيق".encode() not in data, name
    png = (folder / "native-rooms-presence.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step32-native-presence.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_rooms_interop(product, folder, bun, negative, visual_out):
    (folder / "welcome.done").touch()
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        work = Path(tmp)
        dist = work / "site"
        workspace = dist / "workspace"
        shutil.copytree(ROOT / "app/modules/workspace/web", workspace)
        web.bundle_web_helpers(workspace)
        bundle(work, dist / "engine", False, "fig-worker.mjs", "worker.js")
        for name in ("native-interop.mjs", "mqtt-relay.mjs", "stun-server.mjs"):
            shutil.copyfile(ROOT / "tools/rooms" / name, work / name)
        cmd = ["node", "native-interop.mjs", str(folder)]
        if negative:
            cmd.append("--negative-control")
        peer = subprocess.Popen(cmd, cwd=work, stdout=subprocess.PIPE, text=True)
        try:
            line = peer.stdout.readline()
            assert line, "native-interop browser peer exited before announcing relay/STUN"
            environment = json.loads(line)
            output = launch(product, folder,
                            "native-rooms-interop-negative" if negative else "native-rooms-interop",
                            "wait:90000", "light", timeout=110, environment=environment)
            peer_code = peer.wait(timeout=30)
        finally:
            if peer.poll() is None:
                peer.terminate()
                peer.wait(timeout=10)
    if negative:
        assert "FAIL native rooms: dropped browser update did not reach native" in output, output
        assert peer_code == 1, f"expected browser negative control exit 1, got {peer_code}"
        raise SystemExit("Negative control: blocked WebRTC Yjs update left native without the browser edit")
    assert peer_code == 0, f"native-interop browser peer failed with exit {peer_code}"
    assert "PASS native-to-browser room interop, reconnect convergence, and reverse join" in output, output
    assert "PASS native Share synchronized Resolve and Reopen in both directions" in output, output
    assert "PASS mixed room Delete reply in both directions with native draft intact" in output, output
    assert "PASS mixed room Cancel and whole-thread Delete in both directions" in output, output
    assert "PASS mixed room pin previews, Escape, both drops and stale release" in output, output
    assert "PASS native Share centered the moved pin at 150% and retained the local draft" in output, output
    assert "PASS native Share found the moved pin only by its new layer" in output, output
    assert "PASS native Only my threads matched the filtered pin after replying" in output, output
    assert "PASS native Share and Reply kept independent start order through a live reply and filters" in output, output
    assert "PASS native Share and Reply kept document numbers across pages, deletion and filters" in output, output
    assert "PASS native Share visited off-page pins and restored Reply focus and both pages' drafts" in output, output
    assert "PASS hidden native Share kept picker focus and restored Reply independently" in output, output
    assert "PASS native pin menu followed browser changes and rejected stale Resolve" in output, output
    assert "PASS native pin Copy text kept exact bodies, focus and drafts through peer changes" in output, output
    assert "PASS native pin Delete kept drafts on Cancel and Escape and cleared both pending prompts" in output, output
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { figFormat } from "@open-pencil/core/io";
      import { commentAnchor, commentThreadNumbers, listCommentThreads, readComments } from "@open-pencil/scene-graph/comments";
      const folder = process.argv[1];
      const ids = await Bun.file(folder + "/conversation.json").json();
      const storedComments = new Map();
      async function readThreads(side, stage, drop) {
        const name = `${side}-${stage}.fig`;
        const data = await Bun.file(folder + "/" + name).arrayBuffer();
        const { graph } = await figFormat.readDocument({ name, data });
        const threads = readComments(graph);
        const [first, second] = graph.getPages();
        if (stage.startsWith("numbers-") || stage.startsWith("pages-") || stage.startsWith("menu-")) {
          assert.deepEqual(graph.getPages().map(page => page.name), ["Page 1", "Proofs"], name);
          assert.deepEqual(threads.map(t => t.pageId), [first.id, first.id, first.id, first.id, second.id], name);
          const numbers = commentThreadNumbers(threads);
          assert.deepEqual(threads.map(t => numbers.get(t.id)), [1, 2, 3, 4, 5], name);
          // The reader strips unknown keys, so inspect the stored records too.
          const entry = graph.getNode(graph.rootId).pluginData.find(
            item => item.pluginId === "open-pencil" && item.key === "comments");
          const stored = JSON.parse(entry.value);
          if (stage.startsWith("menu-copy-")) storedComments.set(side, stored);
          if (stage.startsWith("menu-copied-")) assert.deepEqual(stored, storedComments.get(side), name);
          if (stage.startsWith("menu-pending-") && stage.endsWith("-reopened")) {
            const before = storedComments.get(side);
            assert.deepEqual(stored, before.with(2, { ...before[2], updatedAt: threads[2].updatedAt }), name);
            storedComments.set(side, stored);
          }
          if (stage.startsWith("menu-delete-")) {
            if (stage.endsWith("-cancel")) assert.deepEqual(stored, storedComments.get(side), name);
            else storedComments.set(side, stored);
          }
          assert.deepEqual(stored.map(t => t.id), threads.map(t => t.id), name);
          assert.ok(stored.every(t => !("number" in t) && !("displayPageName" in t)), name);
        } else {
          for (const thread of threads) assert.equal(thread.pageId, first.id, name);
        }
        if (drop) {
          const thread = threads.at(-1);
          const anchor = commentAnchor(graph, thread.pageId, drop);
          assert.equal(anchor.nodeName, drop.nodeName, name);
          assert.deepEqual(thread, { ...thread, ...anchor }, name);
          for (const query of ["Browser host layer", "Native guest edit"]) {
            const results = listCommentThreads(threads, { query, pageId: thread.pageId, author: "",
              onlyPage: false, onlyMine: false, showResolved: false, sort: "newest" });
            assert.deepEqual(results.map(t => t.id), query === drop.nodeName ? [thread.id] : [], name);
          }
        }
        return threads;
      }
      async function read(side, stage) {
        const threads = await readThreads(side, stage);
        assert.equal(threads.length, 1, side + "-" + stage);
        return threads[0];
      }
      const seed = await read("native", "seed");
      assert.deepEqual(seed, await read("browser", "seed"));
      assert.ok(ids.thread && ids.reply && !seed.deleted && !seed.resolved && !seed.resolvedAt);
      assert.deepEqual([seed.id, seed.author, seed.text], [ids.thread, "Browser Indigo", "Check spacing"]);
      assert.deepEqual(seed.replies.map(r => [r.id, r.author, r.text, !!r.deleted]),
        [[ids.reply, "Native Amber", "Updated spacing", false]]);
      let previous = seed;
      for (const actor of ["native", "browser"]) {
        for (const resolved of [true, false]) {
          const stage = actor + (resolved ? "-resolved" : "-reopened");
          const thread = await read("native", stage);
          assert.deepEqual(thread, await read("browser", stage), stage);
          assert.ok(thread.updatedAt > previous.updatedAt, stage);
          assert.deepEqual(thread, { ...seed, resolved, resolvedAt: resolved ? thread.updatedAt : null,
            updatedAt: thread.updatedAt }, stage);
          previous = thread;
        }
      }
      console.log("PASS ten mixed room FIGs preserved thread, reply, anchors and resolution timestamps");
      const both = await read("native", "both-replies");
      assert.deepEqual(both, await read("browser", "both-replies"));
      assert.ok(ids.browserReply && ids.browserReply !== ids.reply);
      const [native, browser] = both.replies;
      assert.deepEqual([browser.id, browser.author, browser.text, !!browser.deleted],
        [ids.browserReply, "Browser Indigo", "Looks good", false]);
      assert.ok(both.updatedAt > previous.updatedAt);
      assert.deepEqual(both, { ...previous, replies: [...previous.replies, browser], updatedAt: both.updatedAt });

      previous = both;
      for (const stage of ["native-deleted", "browser-deleted"]) {
        const thread = await read("native", stage);
        assert.deepEqual(thread, await read("browser", stage), stage);
        assert.ok(thread.updatedAt > previous.updatedAt, stage);
        const replies = [stage === "native-deleted" ? native : { ...native, deleted: true },
          { ...browser, deleted: true }];
        assert.deepEqual(thread, { ...both, replies, updatedAt: thread.updatedAt }, stage);
        previous = thread;
      }
      console.log("PASS six mixed room FIGs preserved both reply IDs, bodies and successive tombstones");
      const deleted = [];
      for (const actor of ["native", "browser"]) {
        const target = await Bun.file(folder + "/" + actor + "-target.json").json();
        async function pair(stage) {
          const name = actor + "-" + stage;
          const threads = await readThreads("native", name);
          assert.deepEqual(threads, await readThreads("browser", name), name);
          assert.deepEqual(threads.map(t => t.id), [...deleted.map(t => t.id), target.id], name);
          assert.deepEqual(threads.slice(0, -1), deleted, name);
          return threads.at(-1);
        }
        const before = await pair("before");
        assert.ok(!before.deleted && !before.resolved && before.id);
        assert.deepEqual([before.author, before.text, before.createdAt], [target.author, target.text, target.createdAt]);
        if (actor === "native") {
          const live = before.replies.at(-1);
          assert.ok(live.id && !live.deleted && !previous.replies.some(r => r.id === live.id));
          assert.deepEqual([live.id, live.author, live.text], [target.replies[0].id, "Browser Indigo", "Spacing approved"]);
          assert.ok(before.updatedAt > previous.updatedAt);
          assert.deepEqual(before, { ...previous, updatedAt: live.createdAt, replies: [...previous.replies, live] });
        } else {
          assert.deepEqual(before.replies, []);
        }
        assert.deepEqual(await pair("cancel"), before, actor + " cancellation");
        const removed = await pair("removed");
        assert.ok(removed.updatedAt > before.updatedAt);
        assert.deepEqual(removed, { ...before, deleted: true, updatedAt: removed.updatedAt }, actor);
        deleted.push(removed);
      }
      console.log("PASS twelve mixed room FIGs preserved cancellations, thread tombstones and replies");
      async function pinPair(stage, drop) {
        const threads = await readThreads("native", stage, drop);
        assert.deepEqual(threads, await readThreads("browser", stage, drop), stage);
        assert.deepEqual(threads.slice(0, -1), deleted, stage);
        return threads.at(-1);
      }
      const origin = { x: 80, y: 110, nodeName: "Browser host layer" };
      const target = await Bun.file(folder + "/pin-target.json").json();
      const start = await pinPair("pin-start", origin);
      assert.ok(start.id && !deleted.some(t => t.id === start.id) && !start.deleted && !start.resolved);
      assert.deepEqual([start.id, start.createdAt], [target.id, target.createdAt]);
      assert.deepEqual([start.author, start.text, start.offsetX, start.offsetY, start.replies],
        ["Browser Indigo", "Move  this pin → café", 40, 30, []]);
      assert.deepEqual(await pinPair("pin-cancel", origin), start);
      const canvas = await pinPair("pin-canvas", { x: 140, y: 160, nodeName: null });
      assert.ok(canvas.updatedAt > start.updatedAt);
      assert.deepEqual(canvas, { ...start, x: 140, y: 160, nodeId: null, nodeName: null,
        offsetX: 0, offsetY: 0, updatedAt: canvas.updatedAt });
      const destination = { x: 180, y: 100, nodeName: "Native guest edit" };
      const layer = await pinPair("pin-layer", destination);
      assert.ok(layer.updatedAt > canvas.updatedAt && layer.nodeId && layer.nodeId !== start.nodeId);
      assert.deepEqual(layer, { ...start, x: 180, y: 100, nodeId: layer.nodeId, nodeName: "Native guest edit",
        offsetX: 20, offsetY: 20, updatedAt: layer.updatedAt });
      console.log("PASS eight mixed room FIGs preserved pin cancellation, canvas and layer anchors");
      assert.deepEqual(await pinPair("share-moved", destination), layer, "Share changed the saved thread");
      console.log("PASS both Share FIGs kept the moved layer anchor and conversation unchanged");
      for (const stage of ["search-old", "search-new"]) {
        assert.deepEqual(await pinPair(stage, destination), layer, stage);
      }
      console.log("PASS four search FIGs kept the moved thread and matched only the destination layer");
      assert.deepEqual(await pinPair("mine-before", destination), layer, "Filtering changed the saved thread");
      const replied = await pinPair("mine-replied", destination);
      const [reply] = replied.replies;
      const replyId = await Bun.file(folder + "/pin-reply.txt").text();
      assert.deepEqual([reply.id, reply.author, reply.text, !!reply.deleted],
        [replyId, "Native Amber", "Native pin draft", false]);
      assert.ok(reply.createdAt > layer.updatedAt);
      assert.deepEqual(replied, { ...layer, updatedAt: reply.createdAt, replies: [reply] });
      for (const thread of [layer, replied]) {
        for (const author of ["Browser Indigo", "Native Amber", "native amber"]) {
          const participates = author === layer.author || (thread === replied && author === reply.author);
          for (const query of [origin.nodeName, destination.nodeName]) {
            const results = listCommentThreads([...deleted, thread], { query, author, pageId: layer.pageId,
              onlyPage: false, onlyMine: true, showResolved: false, sort: "newest" });
            assert.deepEqual(results.map(t => t.id), participates && query === destination.nodeName ? [layer.id] : [],
              author + " searching for " + query);
          }
        }
      }
      console.log("PASS four Only my threads FIGs preserved the moved pin and live participation");

      const posted = await Bun.file(folder + "/sort-thread.json").json();
      const liveID = await Bun.file(folder + "/sort-reply.txt").text();
      async function sortPair(stage) {
        const threads = await readThreads("native", stage);
        assert.deepEqual(threads, await readThreads("browser", stage), stage);
        assert.deepEqual(threads.map(t => t.id), [...deleted.map(t => t.id), replied.id, posted.id], stage);
        assert.deepEqual(threads.slice(0, 2), deleted, stage);
        for (const sort of ["newest", "oldest"]) {
          const order = sort === "newest" ? [posted.id, replied.id] : [replied.id, posted.id];
          const options = { pageId: replied.pageId, author: "Browser Indigo", onlyPage: false,
            onlyMine: true, showResolved: false, sort };
          const listed = query => listCommentThreads(threads, { ...options, query }).map(t => t.id);
          assert.deepEqual(listed(""), order, stage);
          assert.deepEqual(listed("margins"), [posted.id], stage);
          assert.deepEqual(listed("browser pin"), stage === "sort-before" ? [] : [replied.id], stage);
        }
        return threads;
      }
      const beforeSort = await sortPair("sort-before");
      const newer = beforeSort.at(-1);
      assert.deepEqual(beforeSort.at(-2), replied);
      assert.ok(newer.createdAt > replied.updatedAt && !newer.nodeId && !newer.deleted && !newer.resolved);
      assert.deepEqual([newer.createdAt, newer.author, newer.text, newer.x, newer.y, newer.replies],
        [posted.createdAt, "Browser Indigo", "Check margins", 140, 160, []]);
      const afterSort = await sortPair("sort-replied");
      const live = afterSort.at(-2).replies.at(-1);
      assert.ok(liveID && liveID !== reply.id && live.createdAt > newer.createdAt && !live.deleted);
      assert.deepEqual([live.id, live.author, live.text], [liveID, "Browser Indigo", "Browser pin draft"]);
      assert.deepEqual(afterSort, [...deleted, { ...replied, replies: [reply, live], updatedAt: live.createdAt }, newer]);
      assert.deepEqual(await sortPair("sort-swapped"), afterSort);
      console.log("PASS six sorted Share FIGs preserved creation order, anchors and the later reply");

      async function numberedPair(stage) {
        const threads = await readThreads("native", stage);
        assert.deepEqual(threads, await readThreads("browser", stage), stage);
        return threads;
      }
      const all = await numberedPair("numbers-all");
      assert.deepEqual(all.slice(0, 4), afterSort);
      const folio = all.at(-1);
      const expected = await Bun.file(folder + "/folio.json").json();
      assert.ok(folio.createdAt > live.createdAt && !folio.deleted && !folio.resolved && !folio.nodeId);
      assert.deepEqual([folio.id, folio.createdAt, folio.author, folio.text, folio.pageName, folio.x, folio.y, folio.replies],
        [expected.id, expected.createdAt, "Browser Indigo", "Review folio", "Proofs", 320, 120, []]);
      const filtered = await numberedPair("numbers-filtered");
      const removed = filtered[3];
      assert.ok(removed.updatedAt > folio.createdAt);
      assert.deepEqual(filtered, [...all.slice(0, 3), { ...newer, deleted: true, updatedAt: removed.updatedAt }, folio]);
      assert.deepEqual(await numberedPair("numbers-restored"), filtered);
      console.log("PASS six mixed FIGs kept #3 and #5 on separate pages and reserved #1, #2 and #4");
      for (const stage of ["pages-open", "pages-return", "pages-revisit"]) {
        assert.deepEqual(await numberedPair(stage), filtered, stage);
      }
      console.log("PASS six mixed FIGs kept all comments unchanged through off-page Share navigation");
      for (const stage of ["pages-hidden", "pages-shown"]) {
        assert.deepEqual(await numberedPair(stage), filtered, stage);
      }
      console.log("PASS four mixed FIGs kept all comments through hidden visits and showing pins");
      let lastUpdate = removed.updatedAt;
      let prior = filtered;
      for (const actor of ["native", "browser", "copy", "pending-browser", "pending-native"]) {
        for (const resolved of [true, false]) {
          const stage = "menu-" + actor + (resolved ? "-resolved" : "-reopened");
          const threads = await numberedPair(stage);
          const { updatedAt } = threads[2];
          assert.ok(updatedAt > lastUpdate, stage);
          const target = { ...filtered[2], resolved, resolvedAt: resolved ? updatedAt : null, updatedAt };
          assert.deepEqual(threads, filtered.with(2, target), stage);
          prior = threads;
          if (actor === "copy") {
            const after = resolved ? "menu-copied-resolved" : "menu-copied-reopened";
            assert.deepEqual(await numberedPair(after), threads, after);
          }
          lastUpdate = updatedAt;
        }
      }
      console.log("PASS eight mixed pin menu FIGs changed only #3 resolution and timestamps");
      console.log("PASS eight mixed Copy text FIGs preserved all comments before and after copying");
      console.log("PASS eight mixed FIGs preserved #3 through pending Delete, peer Resolve and Reopen");
      for (const [actor, index] of [["browser", 2], ["native", 4]]) {
        const stage = "menu-delete-" + actor;
        assert.deepEqual(await numberedPair(stage + "-cancel"), prior, stage + "-cancel");
        const author = actor === "browser" ? "Native Amber" : "Browser Indigo";
        for (const outcome of ["cancel", "confirm"]) {
          const step = "menu-reply-" + actor + "-" + outcome;
          const withdrawn = prior[index].replies.length;
          for (const [name, text] of [[step + "-extra", author + " withdraw before " + outcome],
                                      [step, author + " before " + outcome]]) {
            const pair = await numberedPair(name);
            const id = await Bun.file(folder + "/" + name + "-id.txt").text();
            const posted = pair[index].replies.at(-1);
            assert.ok(id && !prior.some(t => t.replies.some(r => r.id === id)), name);
            assert.ok(posted && !posted.deleted && posted.createdAt > lastUpdate, name);
            assert.deepEqual([posted.id, posted.author, posted.text], [id, author, text], name);
            const target = prior[index];
            const open = target.resolved ? { ...target, resolved: false, resolvedAt: null } : target;
            assert.deepEqual(pair, prior.with(index, { ...open, updatedAt: posted.createdAt,
              replies: [...target.replies, posted] }), name);
            prior = pair;
            lastUpdate = posted.createdAt;
          }
          const removed = await numberedPair(step + "-removed");
          const target = prior[index];
          const { updatedAt } = removed[index];
          assert.ok(updatedAt > lastUpdate, step);
          const replies = target.replies.with(withdrawn, { ...target.replies[withdrawn], deleted: true });
          assert.deepEqual(removed, prior.with(index, { ...target, updatedAt, replies }), step + "-removed");
          const visible = "menu-visible-" + actor + "-" + outcome;
          const resolved = await numberedPair(visible);
          const resolvedAt = resolved[index].updatedAt;
          assert.ok(resolvedAt > updatedAt, visible);
          assert.deepEqual(resolved, removed.with(index, { ...removed[index],
            resolved: true, resolvedAt, updatedAt: resolvedAt }), visible);
          prior = resolved;
          lastUpdate = resolvedAt;
        }
        const threads = await numberedPair(stage);
        const { updatedAt } = threads[index];
        assert.ok(updatedAt > lastUpdate, stage);
        assert.deepEqual(threads, prior.with(index, { ...prior[index], deleted: true, updatedAt }), stage);
        prior = threads;
        lastUpdate = updatedAt;
      }
      console.log("PASS eight mixed pin Delete FIGs kept cancelled threads, tombstones and replies");
      console.log("PASS 24 mixed FIGs kept peer reply tombstones and surviving rows during pin Delete");
      console.log("PASS eight visible Resolve FIGs and both guests' tombstones kept the latest resolution and replies");
    """, folder], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { parseFigFile } from "@open-pencil/core/io/formats/fig";
      async function page(path) {
        const graph = await parseFigFile(await Bun.file(path).arrayBuffer());
        return graph.getChildren(graph.getPages()[0].id);
      }
      for (const [label, path] of [["native", process.argv[1]], ["browser", process.argv[2]]]) {
        const nodes = await page(path);
        const byName = name => nodes.find(node => node.name === name);
        assert.ok(byName("Port witness"), label + ": missing Port witness");
        assert.equal(byName("Browser live edit")?.x, 180, label + ": Browser live edit");
        assert.equal(byName("Native live edit")?.x, 16, label + ": Native live edit");
        assert.equal(byName("Native offline layer")?.x, 20, label + ": Native offline layer");
        assert.equal(byName("Native offline layer")?.y, 190, label + ": Native offline layer y");
        assert.equal(byName("Browser offline layer")?.x, 120, label + ": Browser offline layer");
        assert.equal(byName("Browser offline layer")?.y, 190, label + ": Browser offline layer y");
        assert.equal(byName("Post-leave browser edit"), undefined, label + ": post-leave edit leaked");
      }
      console.log("PASS decoded FIG: native and browser detached copies converged with identical offline and live edits");
    """, folder / "native-interop-copy.fig", folder / "browser-interop-copy.fig"], cwd=SOURCE, check=True)
    png = (folder / "native-browser-rooms.png").read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        capture = visual_out / "0402-step31-native-browser-rooms.png"
        capture.write_bytes(png)
        print(f"{hashlib.sha256(png).hexdigest()}  {capture}")
        for side in ("native", "browser"):
            stages = ["native-resolved", "native-reopened", "both-replies", "native-deleted", "browser-deleted",
                      "native-cancel", "native-removed", "browser-cancel", "browser-removed",
                      "pin-start", "pin-canvas", "pin-layer", "share-moved", "search-old", "search-new",
                      "mine-before", "mine-replied", "sort-before", "sort-replied", "sort-swapped",
                      "numbers-all", "numbers-filtered", "numbers-restored", "pages-return", "pages-revisit",
                      "pages-hidden", "pages-shown", "menu-native-resolved", "menu-native-reopened",
                      "menu-browser-resolved", "menu-browser-reopened",
                      "menu-copy-resolved", "menu-copy-reopened", "menu-copied-resolved", "menu-copied-reopened",
                      *(f"menu-pending-{actor}-{state}" for actor in ("browser", "native")
                        for state in ("resolved", "reopened")),
                      "menu-delete-browser-cancel", "menu-delete-browser", "menu-delete-native-cancel", "menu-delete-native",
                      *(f"menu-visible-{actor}-{outcome}" for actor in ("browser", "native")
                        for outcome in ("cancel", "confirm")),
                      *(f"menu-reply-{actor}-{outcome}{suffix}" for actor in ("browser", "native")
                        for outcome in ("cancel", "confirm") for suffix in ("-extra", "", "-removed"))]
            if side == "browser":
                stages.extend(["confirm", "menu-delete-prompt"])
            for stage in stages:
                png = (folder / f"{side}-{stage}.png").read_bytes()
                assert png.startswith(b"\x89PNG\r\n\x1a\n")
                if stage in ("native-resolved", "native-reopened"):
                    capture = visual_out / f"0402-step55-{side}-{stage.removeprefix('native-')}.png"
                elif stage in ("both-replies", "native-deleted", "browser-deleted"):
                    capture = visual_out / f"0402-step56-{side}-{stage}.png"
                elif stage.startswith("pin-"):
                    capture = visual_out / f"0402-step58-{side}-{stage}.png"
                elif stage == "share-moved":
                    capture = visual_out / f"0402-step59-{side}-{stage}.png"
                elif stage.startswith("search-"):
                    capture = visual_out / f"0402-step60-{side}-{stage}.png"
                elif stage.startswith("mine-"):
                    capture = visual_out / f"0402-step61-{side}-{stage}.png"
                elif stage.startswith("sort-"):
                    capture = visual_out / f"0402-step62-{side}-{stage}.png"
                elif stage.startswith("numbers-"):
                    capture = visual_out / f"0402-step63-{side}-{stage}.png"
                elif stage in ("pages-hidden", "pages-shown"):
                    capture = visual_out / f"0402-step65-{side}-{stage}.png"
                elif stage.startswith("pages-"):
                    capture = visual_out / f"0402-step64-{side}-{stage}.png"
                elif stage.startswith("menu-cop"):
                    capture = visual_out / f"0402-step67-{side}-{stage}.png"
                elif stage.startswith("menu-pending-"):
                    capture = visual_out / f"0402-step71-{side}-{stage}.png"
                elif stage.startswith("menu-visible-"):
                    capture = visual_out / f"0402-step72-{side}-{stage}.png"
                elif stage.startswith("menu-delete-"):
                    capture = visual_out / f"0402-step68-{side}-{stage}.png"
                elif stage.startswith("menu-reply-"):
                    capture = visual_out / f"0402-step70-{side}-{stage}.png"
                elif stage.startswith("menu-"):
                    capture = visual_out / f"0402-step66-{side}-{stage}.png"
                else:
                    capture = visual_out / f"0402-step57-{side}-{stage}.png"
                capture.write_bytes(png)
                print(f"{hashlib.sha256(png).hexdigest()}  {capture}")


def verify_scoped_files(product, folder):
    (folder / "welcome.done").touch()
    source = folder / "gold-preview.fig"
    shutil.copyfile(SOURCE / FIXTURE, source)
    (folder / "recent-paths.json").write_text(json.dumps([str(source)]))
    output = launch(product, folder, "scoped-files-edit", "wait:10000")
    assert "scoped-files migrated path-only recent" in output
    assert "scoped-files draft ready for relaunch" in output
    output = launch(product, folder, "scoped-files-relaunch", "wait:10000", "light")
    assert "scoped-files workspace passed" in output
    assert (folder / "scoped-files-relaunch-host.png").stat().st_size > 0
    assert (folder / "scoped-files-restored.png").stat().st_size > 0
    verify_scoped_file_races(product, folder)


def wait_scoped_marker(process, folder, name):
    deadline = time.monotonic() + 20
    while not (folder / name).is_file():
        assert process.poll() is None, f"app exited before {name}; see {folder / 'interruption.log'}"
        assert time.monotonic() < deadline, f"timed out waiting for {name}; see {folder / 'interruption.log'}"
        time.sleep(0.02)


def verify_scoped_file_races(product, capture):
    original = (SOURCE / FIXTURE).read_bytes()
    for case, marker in (("before-link", "before-link"), ("after-link", "after-link"),
                         ("external-race", "before-link"), ("revision-race", "draft-held")):
        trial = "scoped-files-" + case
        folder = capture / case
        folder.mkdir()
        (folder / "welcome.done").touch()
        source = folder / "gold-preview.fig"
        source.write_bytes(original)
        copy = folder / "copy.fig"
        log = folder / "interruption.log"
        with log.open("w") as output, subprocess.Popen([
            product / "Contents/MacOS/Pencil", "--exact-background",
            "--exact-probe", folder / "interruption.json",
            "--exact-script", "resize:1540:960;wait:200;press:open",
        ], cwd=folder, stdout=output, stderr=subprocess.STDOUT,
            env={**os.environ, "TRIAL": trial, "WITNESS": str(folder)}) as process:
            try:
                wait_scoped_marker(process, folder, marker)
                if case == "external-race":
                    assert not copy.exists(), "destination already existed at the pre-link gate"
                    with copy.open("xb") as writer:
                        writer.write(b"independent writer")
                    (folder / "before-link.release").touch()
                    wait_scoped_marker(process, folder, "conflict-held-dirty")
                if case == "revision-race":
                    wait_scoped_marker(process, folder, "edit-queued")
                    (folder / "draft-held.release").touch()
                    wait_scoped_marker(process, folder, "second-edit-dirty")
            finally:
                if process.poll() is None:
                    process.kill()
            assert process.wait(timeout=10) == -signal.SIGKILL, trial
        print(log.read_text(), end="", flush=True)
        assert source.read_bytes() == original, f"{trial}: original changed"
        partials = list(folder.glob(".pencil-*.partial"))
        assert len(partials) == (1 if case == "before-link" else 0), (trial, partials)
        if case in ("before-link", "revision-race"):
            assert not copy.exists(), f"{trial}: copy unexpectedly published"
        elif case == "after-link":
            assert copy.read_bytes().startswith(b"PK\x03\x04"), f"{trial}: missing FIG archive"
        else:
            assert copy.read_bytes() == b"independent writer", f"{trial}: independent bytes changed"
        print(trial, "SIGKILL observed; staging leftovers:", len(partials), flush=True)
        output = launch(product, folder, trial + "-relaunch", "wait:10000", "light")
        assert "scoped-files race relaunch passed" in output, trial
        assert (folder / "scoped-files-restored.png").stat().st_size > 0


def verify_agents(product, folder, visual_out):
    (folder / "welcome.done").touch()
    web.agent_axes_fixture(runtime(), folder)
    shutil.copy(ROOT / "tools/agents/companion.py", folder)
    output = launch(product, folder, "agents", "wait:120000", "light", timeout=135,
                    environment={"WITNESS_PYTHON": sys.executable})
    assert "agent replay passed" in output, next(
        (line for line in output.splitlines() if line.startswith("agent replay failed")), output)
    for name in ("agent-before.png", "agent-moved.png", "agent-undone.png",
                 "agent-earlier-split.png", "agent-earlier-undone.png", "agent-earlier-restored.png",
                 "agent-context-undo.png", "agent-context-move.png",
                 "agent-edit-message.png", "agent-edit-replaced.png", "agent-edit-manual.png",
                 "agent-resize-preview.png", "agent-resize-commit.png", "agent-resize-undo.png", "agent-resize-redo.png",
                 "agent-width-preview.png", "agent-height-preview.png", "agent-dimensions-commit.png",
                 "agent-dimensions-undo.png", "agent-dimensions-restore.png",
                 "agent-combined-preview.png", "agent-combined-commit.png",
                 "agent-combined-undo.png", "agent-combined-restore.png",
                 "agent-opacity-preview.png", "agent-opacity-commit.png",
                 "agent-opacity-undo.png", "agent-opacity-restore.png",
                 "agent-x-preview.png", "agent-y-preview.png", "agent-axes-commit.png",
                 "agent-axes-undo.png", "agent-axes-restore.png",
                 "agent-process.png", "agent-exit.png", "agent-retry.png",
                 "agent-partial.png", "agent-partial-exit.png", "agent-parked-retry.png",
                 "agent-parked-undo.png", "agent-manual-partial.png", "agent-manual-partial-exit.png",
                 "agent-manual.png", "agent-manual-preview.png", "agent-manual-retry.png", "agent-manual-undo.png",
                 "agent-stale-preview.png", "agent-stale-edit.png", "agent-stale-refused.png",
                 "agent-fresh-preview.png", "agent-fresh-commit.png", "agent-fresh-undo.png",
                 "agent-retry-preview.png", "agent-retry-stopped.png", "agent-lookup-late.png",
                 "agent-lookup-failed-late.png", "agent-lookup-retry-late.png", "agent-retry-late.png",
                 "agent-retry-committed.png", "agent-retry-undone.png",
                 "agent-revoke-preview.png", "agent-revoke-late.png",
                 "agent-lookup-pending.png", "agent-lookup-revoked.png", "agent-lookup-undo.png",
                 "agent-switch-other.png", "agent-switch-preview.png", "agent-switch-commit.png", "agent-switch-undo.png",
                 "agent-close-pending.png", "agent-close-late.png", "agent-close-redo.png",
                 "agent-discard-preview.png", "agent-discard-late.png", "agent-discard-commit.png",
                 "agent-discard-undo.png", "agent-discard-second-preview.png", "agent-discard-second-late.png",
                 "agent-discard-second-commit.png", "agent-discard-second-undo.png",
                 "agent-stop-second-preview.png", "agent-stop-second-late.png",
                 "agent-stop-second-undo.png", "agent-stop-second-document.png",
                 "agent-regenerate-second-preview.png", "agent-regenerate-second-rollback.png",
                 "agent-regenerate-second-late.png", "agent-regenerate-second-commit.png",
                 "agent-regenerate-second-undo.png", "agent-regenerate-second-document.png",
                 "agent-regenerate-manual-preview.png", "agent-regenerate-manual-edit.png",
                 "agent-regenerate-manual-blocked.png", "agent-regenerate-manual-late.png",
                 "agent-regenerate-manual-commit.png", "agent-regenerate-manual-undo.png",
                 "agent-regenerate-manual-stopped.png", "agent-regenerate-manual-original.png",
                 "agent-regenerate-manual-document.png", "agent-regenerate-manual-redo-original.png",
                 "agent-regenerate-manual-redo-stopped.png", "agent-regenerate-manual-redo-edit.png",
                 "agent-regenerate-manual-redo-fresh.png", "agent-regenerate-manual-redo-undo.png",
                 "agent-regenerate-manual-branch.png", "agent-regenerate-manual-branch-undo.png",
                 "agent-regenerate-manual-branch-redo.png", "agent-regenerate-manual-branch-lookup.png",
                 "agent-regenerate-manual-branch-preview.png", "agent-regenerate-manual-branch-commit.png",
                 "agent-regenerate-manual-branch-reverted.png", "agent-regenerate-manual-branch-redone.png",
                 "agent-regenerate-manual-branch-redone-undo.png",
                 "agent-regenerate-manual-branch-before-edit.png", "agent-regenerate-manual-branch-edited.png",
                 "agent-regenerate-manual-branch-edit-undo.png", "agent-regenerate-manual-branch-reply-undo.png",
                 "agent-regenerate-manual-branch-restored.png", "agent-regenerate-manual-branch-manual-redo.png",
                 "agent-regenerate-manual-branch-manual-undo.png", "agent-regenerate-manual-branch-before-replace.png",
                 "agent-regenerate-manual-branch-replaced.png", "agent-regenerate-manual-branch-replacement-undo.png",
                 "agent-pair-committed.png", "agent-pair-partial.png", "agent-pair-restored.png",
                 "agent-pair-undone.png", "agent-pair-partial-redo.png", "agent-pair-remaining.png",
                 "agent-pair-manual.png", "agent-pair-branch-committed.png", "agent-pair-branch-partial.png",
                 "agent-pair-branch-edited.png", "agent-pair-branch-edit-undo.png", "agent-pair-branch-reply-undo.png",
                 "agent-pair-branch-first-redo.png", "agent-pair-branch-edit-redo.png",
                 "agent-pair-retry-committed.png", "agent-pair-retry-partial.png",
                 "agent-pair-retry-edited.png", "agent-pair-retry-edit-undo.png",
                 "agent-pair-retry-lookup.png", "agent-pair-retry-preview.png",
                 "agent-pair-retry-commit.png", "agent-pair-retry-undo.png",
                 "agent-pair-stop-committed.png", "agent-pair-stop-partial.png",
                 "agent-pair-stop-edited.png", "agent-pair-stop-edit-undo.png",
                 "agent-pair-stop-lookup.png", "agent-pair-stop-stopped.png", "agent-pair-stop-late.png",
                 "agent-pair-stop-first-redo.png", "agent-pair-stop-edit-redo.png",
                 "agent-pair-resend-committed.png", "agent-pair-resend-partial.png",
                 "agent-pair-resend-edited.png", "agent-pair-resend-edit-undo.png",
                 "agent-pair-resend-lookup.png", "agent-pair-resend-stopped.png",
                 "agent-pair-resend-waiting.png", "agent-pair-resend-late.png",
                 "agent-pair-resend-preview.png", "agent-pair-resend-commit.png", "agent-pair-resend-undo.png",
                 *(f"agent-pair-{timing}-{stage}.png"
                   for timing in ("cancel", "between", "after", "post-undo", "two-undos", "three-undos", "four-undos",
                                  "recreated", "reedited", "reedited-undo")
                   for stage in ("committed", "partial", "edited", "edit-undo", "lookup", "stopped",
                                 "waiting", "late", "preview", "cancelled", "delivered", "first-redo", "edit-redo")),
                 "agent-pair-after-manual-undo.png", "agent-pair-post-undo-manual-undo.png",
                 "agent-pair-post-undo-manual-redo.png",
                 *(f"agent-pair-{timing}-{stage}.png"
                   for timing in ("two-undos", "three-undos", "four-undos", "recreated")
                   for stage in ("manual-undo", "first-undo", "reply-redo", "manual-redo")),
                 *(f"agent-pair-{timing}-{stage}.png"
                   for timing in ("three-undos", "four-undos", "recreated")
                   for stage in ("initial-undo", "initial-redo")),
                 *(f"agent-pair-{timing}-{stage}.png"
                   for timing in ("four-undos", "recreated", "reedited", "reedited-undo")
                   for stage in ("creation-undo", "creation-redo")),
                 *(f"agent-pair-{timing}-{stage}.png"
                   for timing in ("reedited", "reedited-undo")
                   for stage in ("manual-undo", "first-undo", "initial-undo", "fresh", "fresh-undo", "fresh-redo"))):
        assert (folder / name).stat().st_size > 0
        if visual_out:
            visual_out.mkdir(parents=True, exist_ok=True)
            shutil.copy(folder / name, visual_out)


def verify_automation(product, folder, negative_control, projection_control, reopen_control):
    (folder / "welcome.done").touch()
    subprocess.run([runtime(), "-e", (ROOT / "tools/automation/fixture.mjs").read_text()], cwd=SOURCE, check=True,
                   env={**os.environ, "AUTOMATION_FIXTURE": str(folder / "draft.fig")})
    trial = ("automation-reopen-control" if reopen_control else
             "automation-projection-control" if projection_control else
             "automation-negative-control" if negative_control else "automation")
    script = "wait:10000" if negative_control or projection_control else "wait:12000;press:close-discard;wait:10000"
    output = launch(product, folder, trial, script, "light")
    assert "automation workspace passed" in output, next(
        (line for line in output.splitlines() if line.startswith("automation workspace failed")), output)
    screenshot = folder / (trial + "-host.png")
    assert screenshot.stat().st_size > 0
    report = json.loads((folder / (trial + ".json")).read_text())
    assert report["dialogs_open"] == 1
    if not negative_control and "AUTOMATION_SCREENSHOT" in os.environ:
        shutil.copyfile(screenshot, os.environ["AUTOMATION_SCREENSHOT"])


def verify_palette_history(product, folder):
    history = launch(product, folder, "palette-history", "wait:2500;press:insert;wait:800;"
                     "press:commands;wait:400;type:command-search:undo;wait:300;key:\r:36;wait:800;"
                     "press:home;wait:500;press:home-new-design;wait:2000;press:close;wait:800;"
                     "press:commands;wait:400;press:palette-redo;wait:800;press:undo;wait:1500")
    assert "palette-history true" in history


def verify_palette_focus(product, folder):
    palette = launch(product, folder, "palette", "wait:2500;press:commands;wait:400;type:command-search:split;"
                     "wait:300;key:\uf701:125;wait:150;key:\r:36;wait:650;press:commands;wait:400;"
                     "type:command-search:100;wait:300;press:palette-zoom-100;wait:1500")
    assert "palette-roundtrip true" in palette
    floor = launch(product, folder, "palette-floor",
                   "wait:2500;press:commands;wait:400;type:command-search:zoom out;wait:300;"
                   "press:palette-zoom-out;wait:1500", "dark")
    assert "palette-floor true" in floor


def verify_command_key(product, folder):
    for trial, focus in [("commands-key", "command-search"), ("commands-modal", "close-cancel"),
                         ("commands-return", None)]:
        script = "wait:4500" if focus else "wait:3500;key:\x1b:53;wait:1200"
        output = launch(product, folder, trial, script, "light")
        assert "commands-key true" in output, output
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_presented"] == 1
        if focus:
            assert report["dialogs_open"] == 1 and report["focused_test_id"] == focus
        else:
            assert report["dialogs_open"] == 0 and report["focused_test_id"] == "commands"


def verify_file_shortcuts(product, folder):
    original = (folder / "gold-preview.fig").read_bytes()
    output = launch(product, folder, "shortcuts", "wait-for:view-menu:5000;wait:22000", "light")
    assert "shortcuts true" in output, output
    assert (folder / "gold-preview.fig").read_bytes() == original
    assert (folder / "shortcut-copy-2.fig").is_file()
    report = json.loads((folder / "shortcuts.json").read_text())
    assert report["dialogs_presented"] == report["dialogs_open"] == 1, report["dialogs_presented"]
    assert report["focused_test_id"] == "app-settings-done", report["focused_test_id"]


def verify_view_keys(product, folder):
    result = launch(product, folder, "panel-position", "wait:6000", "light")
    assert "panel-position true" in result
    result = launch(product, folder, "panel-contrast", "wait:4500", "dark")
    assert "panel-contrast true" in result
    result = launch(product, folder, "panel-keys", "wait:6000", "dark")
    assert "panel-keys true" in result
    result = launch(product, folder, "view-keys", "wait:5500", "dark")
    assert "view-keys true" in result


def verify_frame_zoom(product, folder):
    work = folder / "frame-zoom"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    geometry = work / "geometry.fig"
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/geometry.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "GEOMETRY": str(geometry)})
    (work / "geometry.fig.frame-tour.fig").rename(work / "gold-preview.fig")
    result = launch(product, work, "frame-zoom", "wait:9000", "light")
    assert "frame zoom passed" in result, result
    cover = work / "cover"
    cover.mkdir()
    (cover / "welcome.done").touch()
    (work / "geometry.fig.frame-cover.fig").rename(cover / "gold-preview.fig")
    result = launch(product, cover, "frame-cover", "wait:6000", "light")
    assert "frame cover passed" in result, result
    result = launch(product, work, "frame-menu", "wait:2500;press:view-menu;wait:400;press:next-frame;wait:2000;"
                    "press:view-menu;wait:400;press:zoom-selection;wait:1500;press:view-menu;wait:400", "light")
    assert "frame menu passed" in result, result
    labels = json.loads((work / "frame-menu.json").read_text())["texts"]
    assert {"Zoom to selection", "Zoom to previous frame", "Zoom to next frame"} <= set(labels), labels


def verify_select_layers(product, folder):
    work = folder / "select-layers"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    geometry = work / "geometry.fig"
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/geometry.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "GEOMETRY": str(geometry)})
    (work / "geometry.fig.select-all.fig").rename(work / "gold-preview.fig")
    result = launch(product, work, "select-layers", "wait:7000", "light")
    assert "select layers passed" in result, result
    result = launch(product, work, "select-menu", "wait:2500;press:edit-menu;wait:400;press:edit-select-all;wait:1500;"
                    "press:edit-menu;wait:400;press:edit-select-inverse;wait:1500;press:edit-menu;wait:400", "light")
    assert "select menu passed" in result, result
    report = json.loads((work / "select-menu.json").read_text())
    assert {"Select all", "Select inverse"} <= set(report["texts"]), report["texts"]
    assert report["focused_test_id"] == "edit-select-all", report["focused_test_id"]


def verify_history_focus(product, folder):
    # Tab and programmatic focus take different paths in the pinned Mac host.
    for source in ["focus:insert;tab", "focus:undo"]:
        trial = "history-tab" if source.endswith("tab") else "history-programmatic"
        script = ("wait:2700;press:insert;wait:900;" + source + ";wait:350;"
                  "press:commands;wait:450;press:palette-undo;wait:950")
        result = launch(product, folder, trial, script, "light")
        assert "Revision 2" in result, result
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["focused_test_id"] not in ("undo", "redo"), trial


def verify_history_keys(product, folder):
    result = launch(product, folder, "history-keys", "wait:5000", "dark")
    assert "history-keys true" in result


def verify_theme_command(product, folder):
    work = folder / "theme-command"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    trial = "theme-command"
    result = launch(product, work, trial, "wait:2700;press:insert;wait:850;press:commands;wait:500;"
                    "type:command-search:theme;wait:500;press:palette-theme-dark;wait:800;"
                    "press:commands;wait:400;type:command-search:theme;wait:500", "light")
    report = json.loads((work / (trial + ".json")).read_text())
    assert report["is_dark"] and (work / "theme.txt").read_text() == "dark"
    assert "Revision 1" in result and "Theme · Auto" in report["texts"], trial


def verify_palette_ranking(product, folder):
    launch(product, folder, "ranking", "wait:2500;press:commands;wait:400;"
           "type:command-search:zoom ot;wait:500", "light")
    report = json.loads((folder / "ranking.json").read_text())
    assert report["dialogs_open"] == 1 and report["focused_test_id"] == "command-search"
    labels = report["texts"]
    assert "No commands found." not in labels
    start = labels.index("View")
    assert labels[start:start + 13] == [
        "View", "Zoom out", "Cmd + −", "Zoom to 100%", "Cmd + 0", "Zoom to fit", "Shift + 1",
        "Zoom to selection", "Shift + 2", "Zoom to previous frame", "Shift + N", "Zoom to next frame", "N",
    ]


def verify_palette_empty(product, folder):
    launch(product, folder, "empty", "wait:2500;press:commands;wait:400;"
           "type:command-search:zoon;wait:500", "light")
    report = json.loads((folder / "empty.json").read_text())
    assert report["dialogs_open"] == 1 and report["focused_test_id"] == "command-search"
    assert report["texts"].count("No commands found.") == 1


def verify_palette_files(product, folder):
    for trial, action in [("palette-design", "type:command-search:new design;wait:300;key:\r:36"),
                          ("palette-tab", "press:palette-new-tab")]:
        result = launch(product, folder, trial, "wait:2500;press:commands;wait:450;" + action + ";wait:3000", "light")
        assert "palette-file true" in result
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 0
        if trial == "palette-tab":
            assert report["focused_test_id"] == "file-search"


def verify_palette_open(product, folder):
    shutil.copy(folder / "gold-preview.fig", folder / "other.fig")
    for trial, action in [("palette-cancel", "type:command-search:open;wait:400;key:\r:36"),
                          ("palette-open", "press:palette-open")]:
        result = launch(product, folder, trial, "wait:2500;press:insert;wait:800;press:commands;wait:450;"
                        + action + ";wait:2600", "light")
        assert result.count("picker requested") == 1
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 0
        labels = report["texts"]
        assert any("gold-preview.fig" in t and "Unsaved" in t for t in labels)
        assert any("other.fig" in t and "Saved" in t for t in labels) == (trial == "palette-open")


def verify_startup_focus(product, folder):
    for name, script, dialogs, focus in [
        ("first", "", 1, "welcome-skip"),
        ("escape", "key:\x1b:53;", 1, "file-search"),
        ("dismiss", "press:welcome-skip;", 1, "file-search"),
        ("return", "", 0, "file-search"),
    ]:
        if name in ("escape", "dismiss"):
            (folder / "welcome.done").unlink(missing_ok=True)
        trial = "welcome-focus-" + name
        launch(product, folder, trial, script + "wait:700")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_presented"] == dialogs
        assert report["dialogs_open"] == int(name == "first")
        assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])


def verify_search_close(product, folder):
    work = folder / "search-close"
    work.mkdir()
    (work / "welcome.done").touch()
    shutil.copy(folder / "gold-preview.fig", work / "gold-preview.fig")
    for target, finish in [("home", "press:close-cancel"), ("tabbar-new", "key:\x1b:53")]:
        trial = "search-close-" + target
        launch(product, work, trial, f"wait:2600;press:insert;wait:700;press:{target};wait:600;"
               f"type:file-search:draft;wait:450;press:dismiss-probeDoc;wait:600;{finish};wait:650", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_presented"] == 1 and report["dialogs_open"] == 0
        assert "draft" in report["texts"] and report["focused_test_id"] == "file-search", report["focused_test_id"]


def verify_home_focus(product, folder):
    commands = "press:commands;wait:450;"
    for name, action, focus in [
        ("next", commands + "type:command-search:next tab;wait:350;key:\r:36", "file-search"),
        ("close", commands + "press:palette-close-tab", "file-search"),
        ("prompt", "press:insert;wait:750;press:close", "close-cancel"),
        ("discard", "press:insert;wait:750;press:close;wait:600;press:close-discard", "file-search"),
        ("picker", "press:tabbar-new", "file-search"),
    ]:
        trial = "commands-home-" + name
        launch(product, folder, trial, "wait:2500;" + action + ";wait:1000")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])
        assert report["dialogs_open"] == int(name == "prompt")
        if name != "prompt":
            assert ("New tab" if name == "picker" else "Local workspace") in report["texts"]


def verify_palette_adjacent(product, folder):
    previous = "press:commands;wait:400;type:command-search:previous;wait:300;key:\r:36;wait:650;"
    forward = "press:commands;wait:400;press:palette-next-tab;wait:650;"
    for trial, actions in [("palette-single", previous), ("palette-adjacent", previous + forward + forward)]:
        result = launch(product, folder, trial, "wait:4500;" + actions + "wait:500", "light")
        assert "adjacent true" in result
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 0
        assert any("gold-preview.fig" in t and "Unsaved" in t for t in report["texts"])


def verify_palette_save(product, folder):
    trial = folder / "palette-save"
    trial.mkdir()
    original = trial / "gold-preview.fig"
    shutil.copy(folder / original.name, original)
    (trial / "welcome.done").touch()
    result = launch(product, trial, "palette-save",
                    "wait:2500;press:insert;wait:800;press:commands;wait:400;"
                    "type:command-search:save;wait:400;key:\r:36;wait:2200;"
                    "press:commands;wait:400;press:palette-save-copy;wait:4000", "light")
    assert "kept dirty" in result and "reopened copy" in result
    assert original.read_bytes() == (folder / original.name).read_bytes()
    report = json.loads((trial / "palette-save.json").read_text())
    assert report["dialogs_open"] == 0
    assert any("saved.fig" in t and "Saved" in t for t in report["texts"])


def verify_saving_dialog(product, folder):
    for opener in ("commands", "home"):
        for dialog in ("palette", "settings"):
            trial = f"commands-saving-{opener}-{dialog}"
            work = folder / trial
            work.mkdir()
            shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
            (work / "welcome.done").touch()
            start = "focus:home;wait:1500;" if opener == "home" else "press:commands;wait:200;"
            if dialog == "settings":
                start += "press:palette-settings;"
            finish = "press:app-settings-done" if dialog == "settings" else "key:\x1b:53"
            output = launch(product, work, trial,
                            "wait:2400;press:insert;wait:700;press:close;wait:500;press:close-save;wait:850;"
                            + start + "wait:3000;" + finish + ";wait:800", "light")
            report = json.loads((work / (trial + ".json")).read_text())
            assert "saved and closed behind focused sheet" in output
            assert report["dialogs_presented"] == (3 if dialog == "settings" else 2)
            assert report["dialogs_open"] == 0 and "No document" in report["texts"]
            assert (work / "gold-preview.fig").read_bytes() == (SOURCE / FIXTURE).read_bytes()
            assert (work / "closed.fig").stat().st_size > 0
            assert report["focused_test_id"] == ("home" if opener == "home" else "file-search"), trial


def verify_command_settings(product, folder):
    work = folder / "command-settings"
    work.mkdir()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    (work / "welcome.done").touch()
    for name, action, finish in [
        ("open", "type:command-search:settings;wait:350;key:\r:36", ""),
        ("done", "press:palette-settings", "type:custom-limit:37;press:app-settings-done;wait:900"),
        ("escape", "press:palette-settings", "type:custom-limit:81;key:\x1b:53;wait:900"),
    ]:
        trial = "commands-settings-" + name
        output = launch(product, work, trial, "wait:2500;press:commands;wait:500;" + action
                        + ";wait:3500;" + finish + (";wait:200" if finish else "wait:200"), "light")
        assert "settings priority true" in output
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_presented"] == 2 and report["dialogs_open"] == int(not finish)
        assert report["focused_test_id"] == ("commands" if finish else "app-settings-done"), report
        assert any(t.endswith("Unsaved") for t in report["texts"])
        if finish:
            assert (work / "limit.txt").read_text() == "37"
        if name == "escape":
            assert "Home and New tabs · Limit 37" in report["texts"]


def verify_palette_hints(product, folder):
    launch(product, folder, "hints", "wait:2500;press:commands;wait:650", "light")
    report = json.loads((folder / "hints.json").read_text())
    assert report["dialogs_open"] == 1 and report["focused_test_id"] == "command-search"
    labels = report["texts"]
    assert labels[labels.index("File"):labels.index("↑ ↓  Navigate     Enter  Run     Esc  Close")] == [
        "File", "New design", "Cmd + N", "New tab", "Cmd + T", "Open…", "Cmd + O", "Save Copy", "Cmd + S",
        "Save as…", "Cmd + Shift + S", "Close tab", "Cmd + W",
        "Select previous tab", "Ctrl + Shift + Tab", "Select next tab", "Ctrl + Tab", "Settings…", "Cmd + ,",
        "Edit", "Undo", "Cmd + Z", "Redo", "Cmd + Shift + Z",
        "Select all", "Cmd + A",
    ]


def verify_dialog_traversal(product, folder):
    work = folder / "dialog-tabs"
    work.mkdir()
    (work / "language.txt").write_text("en")
    shutil.copy(folder / "gold-preview.fig", work / "gold-preview.fig")
    dirty = "wait:2600;press:insert;wait:750;press:close;wait:550;tab;wait:450"
    for trial, script, expected in [
        ("welcome-tabs", "wait:650;tab;wait:450", "welcome-tour"),
        ("dirty-tabs", dirty, "close-save"),
        ("dirty-next", dirty + ";tab;wait:450", "close-discard"),
        ("shortcuts-tabs", "wait:2600;press:help-menu;wait:450;press:help-shortcuts;wait:600;tab;wait:450",
         "shortcuts-done"),
    ]:
        if trial != "welcome-tabs":
            (work / "welcome.done").touch()
        launch(product, work, trial, script, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 1 and report["focused_test_id"] == expected, (trial, report["focused_test_id"])


def verify_shortcuts(product, folder):
    show = "wait:2500;press:commands;wait:400;type:command-search:keyboard;wait:300;key:\r:36;wait:450"
    for appearance in ["light", "dark"]:
        trial = "shortcuts-" + appearance
        launch(product, folder, trial, show, appearance)
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["is_dark"] == (appearance == "dark")
        assert report["dialogs_open"] == 1 and report["focused_test_id"] == "shortcuts-done"
        labels = report["texts"]
        heading = labels.index("Command palette")
        assert labels.index("Canvas focused") < labels.index("Cmd + Y") < labels.index("Split right") < heading
        assert labels[heading + 1] == "Open commands"
        for text in ["Keyboard shortcuts", "Save as…", "Cmd + Shift + S", "Cmd + Shift + Z", "Cmd + Y", "Cmd + 0", "Shift + 1", "Cmd + Shift + Backslash", "Esc"]:
            assert text in report["texts"], text
    launch(product, folder, "shortcuts-return", show + ";press:shortcuts-done;wait:450")
    closed = json.loads((folder / "shortcuts-return.json").read_text())
    assert closed["dialogs_open"] == 0 and closed["focused_test_id"] == "commands"


def verify_command_panels(product, folder):
    for name, action in [
        ("save-click", "press:palette-save-copy"),
        ("save-enter", "type:command-search:save;wait:350;key:\r:36"),
        ("open-click", "press:palette-open"),
        ("open-enter", "type:command-search:open;wait:350;key:\r:36"),
        ("toolbar", "press:save"),
    ]:
        trial = "commands-panel-" + name
        palette = "" if name == "toolbar" else "press:commands;wait:500;"
        output = launch(product, folder, trial, "wait:2500;press:insert;wait:750;"
                        + palette + action + ";wait:5000")
        assert ("outgoing sheet " + ("true" if palette else "false")) in output, trial
        assert "panel kind correct true" in output and "cancel preserved edit true" in output, trial
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 0 and any(t.endswith("Unsaved") for t in report["texts"])


def verify_panel(product, folder):
    shutil.copy(SOURCE / FIXTURE, folder / "gold-preview.fig")
    (folder / "welcome.done").touch()
    verify_command_panels(product, folder)
    output = launch(product, folder, "close-real-panel",
                    "wait:2500;press:insert;wait:700;press:close;wait:500;press:close-save;wait:4000")
    assert "save panel attached" in output and "panel cancelled true" in output
    report = json.loads((folder / "close-real-panel.json").read_text())
    assert report["dialogs_open"] == 0 and any(t.endswith("Unsaved") for t in report["texts"])


def verify_palette_close(product, folder):
    trial = folder / "palette-close-tab"
    trial.mkdir()
    shutil.copy(folder / "gold-preview.fig", trial)
    (trial / "welcome.done").touch()
    (trial / "exists.fig").write_bytes(b"untouched")
    verify_close(product, trial, palette=True)


def verify_close(product, folder, palette=False):
    request = ("press:commands;wait:400;type:command-search:close tab;wait:400;key:\r:36;wait:600"
               if palette else "press:close;wait:450")
    for appearance in ["light", "dark"]:
        trial = "unsaved-" + appearance
        launch(product, folder, trial, "wait:2500;press:insert;wait:700;" + request, appearance)
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["is_dark"] == (appearance == "dark")
        assert report["dialogs_open"] == 1 and report["focused_test_id"] == "close-cancel"
        assert "gold-preview.fig" in report["texts"]
    for trial in ["close-panel-cancel", "close-failed", "close-discard", "close-saved"]:
        choice = "close-discard" if trial == "close-discard" else "close-save"
        launch(product, folder, trial, f"wait:2500;press:insert;wait:700;{request};"
               f"press:close-cancel;wait:450;{request};press:{choice};wait:1600")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_presented"] == (4 if palette else 2) and report["dialogs_open"] == 0
        kept = trial in ("close-panel-cancel", "close-failed")
        assert any(t.endswith("Unsaved") for t in report["texts"]) == kept
        assert ("No document" in report["texts"]) != kept
        assert (folder / "exists.fig").read_bytes() == b"untouched"
        assert (folder / "closed.fig").exists() == (trial == "close-saved")


def verify_drop(product, folder):
    work = folder / "drop"
    work.mkdir()
    (work / "welcome.done").touch()
    for name in ["gold-preview.fig", "one.fig", "two.fig"]:
        shutil.copy(SOURCE / FIXTURE, work / name)
    (work / "notes.txt").write_text("hello")
    (work / "broken.fig").write_bytes((SOURCE / FIXTURE).read_bytes()[:-10])
    result = launch(product, work, "drop", "wait:12000", "light")
    assert "drops true" in result, result


def verify_transfer(product, folder, bun, visual_out=None):
    pages = folder / "pages"
    pages.mkdir()
    (pages / "welcome.done").touch()
    reference = [bun, "-e", (ROOT / "tools/transfer/pages.mjs").read_text(), pages / "gold-preview.fig"]
    subprocess.run(reference, cwd=SOURCE, check=True)
    result = launch(product, pages, "page-transfer", "wait:8000", "light")
    assert "Passed cross-page Paste" in result, result
    subprocess.run([*reference, pages / "saved.fig", pages / "views.json"], cwd=SOURCE, check=True)
    shutil.copy(SOURCE / FIXTURE, folder / "gold-preview.fig")
    shutil.copy(SOURCE / FIXTURE, folder / "opened.fig")
    (folder / "opened.pen").write_text("{}")
    (folder / "welcome.done").touch()
    result = launch(product, folder, "canvas-transfer", "wait:22000", "light")
    assert "native canvas transfer passed" in result, result
    assert "Passed Close during PNG decode" in result, result
    svg_capture = folder / "svg-placement.png"
    assert "Passed background SVG paste, file drop, history and vector editing" in result and svg_capture.exists(), result
    field_capture = folder / "transfer-field.png"
    assert "Passed native X field paste after PNG Redo" in result and field_capture.exists(), result
    if visual_out is not None:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(folder / "canvas-transfer-host.png", visual_out / "transfer-close.png")
        shutil.copy(pages / "page-transfer-host.png", visual_out / "page-transfer.png")
        for capture in (svg_capture, field_capture):
            shutil.copy(capture, visual_out / capture.name)
    print("Passed background SVG paste, file drop, history and vector editing", flush=True)
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { materializeFigFragment } from "@open-pencil/fig";
      import { parseFigmaClipboard } from "@open-pencil/fig/clipboard";
      const html = await Bun.file(process.argv[1]).text();
      const parsed = await parseFigmaClipboard(html);
      assert.ok(parsed);
      const { graph, rootIds } = materializeFigFragment(parsed.nodes, parsed.blobs);
      const tree = id => {
        const { name, x, y, childIds } = graph.getNode(id);
        return [name, x, y, childIds.map(tree)];
      };
      assert.deepEqual(rootIds.map(tree), [
        ["Clipboard Frame", 12, 30, [["Clipboard Nested", 5, 8, [["Clipboard Photo", 2, 3, []]]]]],
      ]);
      console.log("OpenPencil reader: Figma Kiwi selection materialized");
    """, folder / "transfer.html"], cwd=SOURCE / "packages/core", check=True)
    root = ET.parse(folder / "transfer.svg").getroot()
    assert root.tag == "{http://www.w3.org/2000/svg}svg" and len(root) == 1
    print("Independent XML reader: SVG pasteboard bytes parsed", flush=True)
    if proof := os.environ.get("TRANSFER_PROOF"):
        shutil.copyfile(folder / "canvas-transfer-host.png", proof)


def verify_icon_picker(product, folder, bun, visual_out):
    (folder / "welcome.done").touch()
    result = launch(product, folder, "icon-picker", "wait:15000", "light")
    assert "Passed background icon picker" in result, result
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { parseFigFile } from "@open-pencil/core/io/formats/fig";
      const graph = await parseFigFile(await Bun.file(process.argv[1]).arrayBuffer());
      const page = graph.getPages()[0];
      const [frame] = graph.getChildren(page.id);
      assert.equal(page.childIds.length, 1);
      const [x, y] = JSON.parse(await Bun.file(process.argv[2]).text());
      assert.deepEqual([frame.type, frame.name, frame.x, frame.y, frame.width, frame.height],
        ["FRAME", "star", x, y, 24, 24]);
      const [path] = graph.getChildren(frame.id);
      assert.equal(frame.childIds.length, 1);
      assert.equal(path.type, "VECTOR");
      assert.equal(path.vectorNetwork.vertices.length, 10);
      console.log("OpenPencil reader: centered star frame with a ten-vertex vector");
    """, folder / "icon.fig", folder / "position.json"], cwd=SOURCE, check=True)
    for name in ["icon-picker.png", "icon-placed.png"]:
        assert (folder / name).stat().st_size > 0
        if visual_out:
            visual_out.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(folder / name, visual_out / name)


def verify_photo_picker(product, folder, bun, visual_out):
    (folder / "welcome.done").touch()
    result = launch(product, folder, "photo-picker", "wait:15000", "light")
    assert "Passed background photo picker" in result, result
    subprocess.run([bun, "-e", """
      import assert from "node:assert/strict";
      import { parseFigFile } from "@open-pencil/core/io/formats/fig";
      const graph = await parseFigFile(await Bun.file(process.argv[1]).arrayBuffer());
      const page = graph.getPages()[0];
      assert.equal(page.childIds.length, 1);
      const [layer] = graph.getChildren(page.id);
      const [x, y] = JSON.parse(await Bun.file(process.argv[2]).text());
      assert.deepEqual([layer.type, layer.name, layer.x, layer.y, layer.width, layer.height],
        ["RECTANGLE", "Stock photo", x, y, 160, 100]);
      assert.equal(layer.fills.length, 1);
      const [fill] = layer.fills;
      assert.equal(fill.type, "IMAGE");
      assert.equal(fill.imageScaleMode, "FILL");
      assert.deepEqual(graph.images.get(fill.imageHash), await Bun.file(process.argv[3]).bytes());
      console.log("OpenPencil reader: centered photo with original PNG bytes", x, y);
    """, folder / "photo.fig", folder / "position.json", folder / "original.png"], cwd=SOURCE, check=True)
    with zipfile.ZipFile(folder / "photo.fig") as archive:
        for name in archive.namelist():
            assert b"fixture-key" not in archive.read(name)
    for name in ["photo-picker.png", "photo-placed.png"]:
        assert (folder / name).stat().st_size > 0
        if visual_out:
            visual_out.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(folder / name, visual_out / name)


def verify_image_crop(product, folder, visual_out):
    shutil.copy(SOURCE / FIXTURE, folder / "gold-preview.fig")
    (folder / "welcome.done").touch()
    capture_image_inspector(product, folder, visual_out, "image-crop", "crop")


def capture_image_inspector(product, folder, visual_out, trial, action):
    result = launch(product, folder, trial, "wait:25000", "light")
    assert f"Passed background image {action}" in result, result
    proof = folder / f"{trial}-inspector.png"
    assert proof.stat().st_size > 0
    if visual_out is not None:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(proof, visual_out / proof.name)


def verify_search(product, folder):
    for appearance in ["light", "dark"]:
        for place, opening in [("home", ""), ("new", "press:tabbar-new;wait:450;")]:
            trial = "welcome-search-" + place + "-" + appearance
            search = opening + "type:file-search:missing;wait:400"
            launch(product, folder, trial, search, appearance)
            report = json.loads((folder / (trial + ".json")).read_text())
            assert report["is_dark"] == (appearance == "dark")
            assert ("New tab" if place == "new" else "Local workspace") in report["texts"]
            assert "No files match “missing”." in report["texts"] and "Clear" in report["texts"]
            launch(product, folder, trial + "-clear", search + ";press:clear-search;wait:400", appearance)
            cleared = json.loads((folder / (trial + "-clear.json")).read_text())
            assert "No recent files yet" in cleared["texts"] and "Clear" not in cleared["texts"]


def verify_recent_traversal(product, folder):
    # The built-in tab step bypasses the active AppKit field editor.
    work = folder / "recent-traversal"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    for count in range(1, 5):
        trial = "welcome-rtl-home-event-" + str(count)
        output = launch(product, work, trial, "wait:2300")
        assert "field traversal finished" in output
        focus = json.loads((work / (trial + ".json")).read_text())["focused_test_id"]
        if count % 2:
            assert focus.startswith("recent-"), focus
        else:
            assert focus == "file-actions-" + str(count // 2 - 1), focus


def verify_recent_layout(product, folder):
    for name, steps in [("grid", ""), ("list", "press:recent-list;wait:500;"),
                        ("restart", ""), ("restore", "press:recent-grid;wait:500;")]:
        trial = "welcome-rtl-home-" + name
        launch(product, folder, trial, "wait:600;" + steps + "wait:300", "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert {"Design-تصميم-42.fig", "Other.fig"}.issubset(report["texts"])
        assert report["texts"].count("⋯") == 2
        # At 1540 points, the center cuts through the grid gutter or the white list row.
        image = folder / (trial + "-host.png")
        scale = int.from_bytes(image.read_bytes()[16:20], "big") // 1540
        patch = folder / (trial + "-center.bmp")
        subprocess.run(["sips", "-c", "1", "1", "--cropOffset", str(480 * scale), str(770 * scale),
                        "-s", "format", "bmp", image, "--out", patch], stdout=subprocess.DEVNULL, check=True)
        data = patch.read_bytes()
        offset = int.from_bytes(data[10:14], "little")
        rgb = data[offset:offset + 3][::-1]
        assert len(rgb) == 3 and (min(rgb) > 250) == (name in ("list", "restart")), (trial, list(rgb))
        if name != "grid":
            assert (folder / "home-view.txt").read_text() == ("grid" if name == "restore" else "list")


def verify_recent_menu(product, folder):
    trial = "recent-context"
    launch(product, folder, trial, "wait:2600;press:home;wait:650;contextmenu:file-type-0;wait:500", "light")
    report = json.loads((folder / (trial + ".json")).read_text())
    assert report["last_context_menu"] == ["Remove from recent"], report["last_context_menu"]

    start = "wait:2600;press:home;wait:650;press:file-actions-0;wait:550;"
    for name, suffix, focus in [
        ("open", "", "recent-menu-remove"),
        ("close", "key:\x1b:53;wait:450", "file-actions-0"),
        ("remove", "press:recent-menu-remove;wait:700", "file-search"),
    ]:
        trial = "recent-button-" + name
        launch(product, folder, trial, start + suffix, "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])
        if name == "remove":
            assert "No recent files yet" in report["texts"]
            assert (folder / "gold-preview.fig").read_bytes() == (SOURCE / FIXTURE).read_bytes()


def verify_recent_theme(product, folder):
    for appearance in ["light", "dark"]:
        for place, target in [("home", "home"), ("new", "tabbar-new")]:
            trial = "recent-" + place + "-" + appearance
            launch(product, folder, trial, "wait:2500;press:" + target + ";wait:500", appearance)
            report = json.loads((folder / (trial + ".json")).read_text())
            assert report["is_dark"] == (appearance == "dark")
            assert ("New tab" if place == "new" else "Local workspace") in report["texts"]
            assert "gold-preview.fig" in report["texts"] and "Remove from recent" in report["texts"] and "On this Mac" in report["texts"]

    trial = "recent-remove-language"
    launch(product, folder, trial, "wait:2500;press:tabbar-new;wait:500;press:settings-open;"
           "wait:450;select:settings-language:de;wait:450;press:app-settings-done;wait:500", "light")
    texts = json.loads((folder / (trial + ".json")).read_text())["texts"]
    assert {"gold-preview.fig", "Auf diesem Mac", "Aus „Zuletzt verwendet“ entfernen"}.issubset(texts)
    trial = "recent-location-search"
    launch(product, folder, trial, "wait:2500;press:home;wait:500;type:file-search:diesem Mac;wait:500", "dark")
    texts = json.loads((folder / (trial + ".json")).read_text())["texts"]
    assert {"gold-preview.fig", "Auf diesem Mac"}.issubset(texts)
    trial = "welcome-long-folders"
    launch(product, folder, trial, "resize:640:960;wait:600", "light")
    texts = json.loads((folder / (trial + ".json")).read_text())["texts"]
    assert texts.count("Same.fig") == 2
    assert all("Project" * 25 + suffix in texts for suffix in "AB")
    (folder / "language.txt").unlink()


def verify_menu_keys(product, folder):
    help_item = "wait-for:help-menu:5000;press:help-menu;wait:500;key:\uf701:125;wait:450;"
    enter = "key:\r:36;wait:500;"
    for name, script, expected in [
        ("letter", "key:a:0;wait:500", ("help-shortcuts", 1, 1)),
        ("return", enter, ("shortcuts-done", 1, 2)),
        ("dismiss", enter + "key:\x1b:53;wait:500", ("help-menu", 0, 2)),
    ]:
        trial = "menu-keys-help-" + name
        launch(product, folder, trial, help_item + script, "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        observed = (report["focused_test_id"], report["dialogs_open"], report["dialogs_presented"])
        assert observed == expected, (trial, observed, expected)
        print(trial, "focus/open/presented", observed, flush=True)

    forward = "key:\uf703:124;wait:450;"
    back = "key:\uf702:123;wait:450;"
    start = "wait-for:file-menu:5000;press:file-menu;wait:500;"
    for name, script, focus in [
        ("empty", start + forward, "edit-select-all"),
        ("view", start + forward * 2, "zoom-100"),
        ("help", start + forward * 4, "help-docs"),
        ("edit", "wait-for:view-menu:5000;press:insert;wait:800;press:view-menu;wait:500;" + back, "edit-undo"),
    ]:
        trial = "menu-keys-" + name
        launch(product, folder, trial, script + "wait:100", "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        observed = (report["focused_test_id"], report["dialogs_open"])
        assert observed == (focus, 1), (trial, observed, (focus, 1))


def verify_workspace_keys(product, folder, visual_out):
    menus = folder / "menus"
    shortcuts = folder / "shortcuts"
    for work in (menus, shortcuts):
        work.mkdir()
        (work / "welcome.done").touch()
        shutil.copyfile(SOURCE / FIXTURE, work / "gold-preview.fig")
    verify_menu_keys(product, menus)
    verify_file_shortcuts(product, shortcuts)
    if visual_out is not None:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(menus / "menu-keys-help-return-host.png",
                        visual_out / "menu-keys-help-return-host.png")
    print("Passed background macOS workspace menu and file keys", flush=True)


def verify_tour_command(product, folder):
    for name, command in [
        ("menu", "press:help-menu;wait:500;press:open-tour"),
        ("search", "press:commands;wait:500;type:command-search:tour;wait:400;press:palette-open-tour"),
    ]:
        trial = "tour-command-" + name
        script = "wait:2500;press:insert;wait:850;" + command + ";wait:4500;press:tour-next;wait:2000"
        if name == "search":
            script += ";press:close;wait:1000;press:undo;wait:1000"
        result = launch(product, folder, trial, script, "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        if name == "menu":
            assert any("2 · Slots" in text for text in report["texts"])
            # Sample the caption's left padding over the dark tour page in Light.
            image = folder / (trial + "-host.png")
            scale = int.from_bytes(image.read_bytes()[16:20], "big") // 1540
            patch = folder / "caption.bmp"
            subprocess.run(["sips", "-c", "1", "1", "--cropOffset", str(78 * scale), str(17 * scale),
                            "-s", "format", "bmp", image, "--out", patch], stdout=subprocess.DEVNULL, check=True)
            data = patch.read_bytes()
            offset = int.from_bytes(data[10:14], "little")
            assert min(data[offset:offset + 3]) > 200, "Dark caption backing in Light"
        else:
            assert "Revision 2" in result, trial


def verify_help_menu(product, folder):
    show = "wait:2500;press:help-menu;wait:450;press:help-shortcuts;wait:600"
    for name, suffix, dialogs, focus in [
        ("open", "", 1, "shortcuts-done"),
        ("escape", ";key:\x1b:53;wait:500", 0, "help-menu"),
        ("done", ";press:shortcuts-done;wait:500", 0, "help-menu"),
    ]:
        trial = "help-menu-" + name
        launch(product, folder, trial, show + suffix, "dark")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == dialogs, trial
        assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])


def verify_file_menu(product, folder):
    show = "press:file-menu;wait:450;"
    dismiss = "key:\x1b:53;wait:600"
    for name, script, dialogs, focus in [
        ("open", show, 1, "file-new-design"),
        ("settings", show + "press:file-settings;wait:500;" + dismiss, 0, "file-menu"),
        ("cancel", "press:insert;wait:850;" + show + "press:file-close-tab;wait:500;" + dismiss, 0, "file-menu"),
        ("picker", show + "press:file-new-tab;wait:800", 0, "file-search"),
    ]:
        trial = "file-menu-" + name
        launch(product, folder, trial, "wait:2500;" + script, "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == dialogs, trial
        assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])


def verify_edit_menu(product, folder):
    opened = "wait:2500;press:insert;wait:800;press:edit-menu;wait:450;"
    undo = opened + "press:edit-undo;wait:850;"
    for name, script, revision, dialogs, focus in [
        ("undo", opened, 1, 1, "edit-undo"),
        ("redo", undo + "press:edit-menu;wait:450;", 2, 1, "edit-redo"),
        ("escape", opened + "key:\x1b:53;wait:500", 1, 0, "edit-menu"),
        ("roundtrip", undo + "press:edit-menu;wait:450;press:edit-redo;wait:850", 3, 0, None),
    ]:
        trial = "edit-menu-" + name
        result = launch(product, folder, trial, script, "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert "Revision " + str(revision) in result, trial
        assert report["dialogs_open"] == dialogs, trial
        if focus:
            assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])


def verify_view_escape(product, folder):
    show = "press:view-menu;wait:450;"
    move = "key:\uf701:125;wait:300;"
    escape = "key:\x1b:53;wait:500"
    for name, keys, dialogs, focus in [
        ("open", move, 1, "zoom-fit"),
        ("first", escape, 0, "view-menu"),
        ("moved", move + escape, 0, "view-menu"),
    ]:
        trial = "view-escape-" + name
        launch(product, folder, trial, "wait:2500;" + show + keys, "light")
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["dialogs_open"] == dialogs, trial
        assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])


def verify_menu_actions(product, folder):
    menu = launch(product, folder, "menu", "wait:2500;press:view-menu;wait:250;press:zoom-100;"
                  "wait:450;press:view-menu;wait:250;press:zoom-fit;"
                  "wait:450;press:view-menu;wait:250;press:split-right;"
                  "wait:450;press:view-menu;wait:250;press:split-down;"
                  "wait:450;press:view-menu;wait:250;press:split-right;"
                  "wait:450;press:view-menu;wait:250;press:zoom-100;"
                  "wait:450;press:view-menu;wait:250;press:zoom-in;"
                  "wait:450;press:view-menu;wait:250;press:zoom-out;wait:1200")
    assert "menu-roundtrip true" in menu


def verify_mirror_view(product, folder):
    work = folder / "mirror-view"
    work.mkdir()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    opening = "wait:2500;press:view-menu;wait:450;key:\uf700:126;wait:400"
    for mode in ["on", "off"]:
        (work / "mirror.txt").write_text(mode)
        trial = "view-ar-" + mode
        launch(product, work, trial, opening, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["focused_test_id"] == "split-down"
        assert {"تقسيم إلى اليمين", "تقسيم إلى الأسفل"} <= set(report["texts"])
    (work / "mirror.txt").write_text("on")
    launch(product, work, "view-ar-return", opening + ";key:\x1b:53;wait:450")
    report = json.loads((work / "view-ar-return.json").read_text())
    assert report["dialogs_open"] == 0 and report["focused_test_id"] == "view-menu"
    verify_menu_actions(product, work)


def verify_view_theme(product, folder):
    work = folder / "view-appearance"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    for value, label in [("dark", "Dark"), ("light", "Light"), ("auto", "Auto")]:
        trial = "view-appearance-" + value
        launch(product, work, trial, "wait:2600;press:view-menu;wait:450;press:theme-" + value +
               ";wait:650;press:view-menu;wait:500", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 1 and report["is_dark"] == (value == "dark"), trial
        assert (work / "theme.txt").read_text() == value, trial
        assert "✓  Theme · " + label in report["texts"], trial


def verify_view_menu(product, folder):
    show = "press:view-menu;wait:400;"
    splits = "".join(show + "press:split-" + side + ";wait:650;" for side in ["right", "down", "right"])
    for appearance in ["light", "dark"]:
        for state, script, expected in [
            ("open", show + "key:\uf701:125", "zoom-fit"),
            ("cap", splits + show + "key:\uf700:126", "view-pixel-grid"),
        ]:
            trial = "view-" + state + "-" + appearance
            launch(product, folder, trial, "wait:2500;" + script + ";wait:400", appearance)
            report = json.loads((folder / (trial + ".json")).read_text())
            assert report["is_dark"] == (appearance == "dark")
            assert report["focused_test_id"] == expected, trial


def verify_workspace_scenario(product, folder, visual_out=None):
    work = folder / "workspace-scenario"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("de")
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    geometry = work / "Plan.fig"
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/geometry.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "GEOMETRY": str(geometry)})
    result = launch(product, work, "workspace-scenario", "wait:12000", "light")
    assert "workspace scenario passed" in result, result
    report = json.loads((work / "workspace-scenario.json").read_text())
    assert report["dialogs_presented"] == 19 and report["dialogs_open"] == 1, report
    assert report["focused_test_id"] == "edit-select-all", report["focused_test_id"]
    if visual_out is not None:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(work / "workspace-scenario-host.png", visual_out / "workspace-scenario-host.png")


def verify_minimap_marker(folder):
    # 1540 × 960 host, 200-point inspector. Both vertical edges of
    # the blue viewport should cross the middle of this square map.
    image = folder / "minimap-host.png"
    scale, extra = divmod(int.from_bytes(image.read_bytes()[16:20], "big"), 1540)
    assert scale and not extra
    crop = folder / "minimap-edge.bmp"
    subprocess.run(["sips", "-c", "1", str(120 * scale), "--cropOffset",
                    str(888 * scale), str(1208 * scale), "-s", "format", "bmp", image, "--out", crop],
                   stdout=subprocess.DEVNULL, check=True)
    data = crop.read_bytes()
    offset = int.from_bytes(data[10:14], "little")
    stride = int.from_bytes(data[28:30], "little") // 8
    blue = [x for x in range(120 * scale)
            if data[offset + x * stride] > 215 and data[offset + x * stride + 1] < 130
            and data[offset + x * stride + 2] < 65]
    assert blue and blue[-1] - blue[0] >= 80 * scale, ("Minimap marker edges", blue)


def verify_card_profiles(work):
    profiles = []
    for count in (500, 2000):
        runs = json.loads((work / str(count) / "pointer.json").read_text())
        assert len(runs) == 5
        medians = {}
        for field in ("missMs", "hitMs", "pathMs"):
            times = sorted(run[field] for run in runs)
            assert all(0 < value < float("inf") for value in times), times
            medians[field] = times[2]
        profiles.append(medians)
        print("card profile", count, medians)
    small, large = profiles
    ratio = 2000 / 500
    assert large["missMs"] <= max(1, small["missMs"] * ratio * 2), profiles
    assert large["pathMs"] <= max(10, small["pathMs"] * ratio * 2), profiles


def verify_card_reversals(product, case, children=None, *, trial="wheel-reversals"):
    gestures = SOURCE / "tests/fixtures/navigation/gestures"
    for trace, name in (("momentum-pan", "momentum"), ("pinch", "pinch"), ("repeated-pinch", "repeated-pinch")):
        shutil.copy(gestures / f"synthetic-{trace}-reversal.json", case / f"{name}.json")
    wait = "wait:30000" if children else "wait:12500"
    result = launch(product, case, trial, wait, "light")
    if children:
        assert f'"children":"{children}"' in result, result
    assert "wheel reversals passed 49 10" in result, result


def verify_cover_reversals(product, work):
    for name, children in (("material3", "55870:2704"), ("nuxtui", "3740:114479,3724:67")):
        case = work / name
        case.mkdir()
        (case / "welcome.done").touch()
        shutil.copy(SOURCE / f"tests/fixtures/{name}.fig", case / "gold-preview.fig")
        verify_card_reversals(product, case, children)
        if name == "material3":
            result = launch(product, case, "material-selection", "wait:30000", "light")
            assert "material selection passed" in result, result
            assert "wheel reversals passed 49 10" in result, result


def blend_samples(target, filename, width, y, xs):
    image = target / filename
    scale, remainder = divmod(int.from_bytes(image.read_bytes()[16:20], "big"), width)
    assert not remainder and scale in (1, 2)
    line = target / "sample.bmp"
    subprocess.run(["sips", "--matchTo", "/System/Library/ColorSync/Profiles/sRGB Profile.icc",
                    "-c", "1", str(width * scale), "--cropOffset", str(y * scale), "0",
                    "-s", "format", "bmp", image, "--out", line],
                   stdout=subprocess.DEVNULL, check=True)
    data = line.read_bytes()
    start = int.from_bytes(data[10:14], "little")
    stride = int.from_bytes(data[28:30], "little") // 8
    samples = [list(data[i:i + 3][::-1]) for i in
               (start + x * scale * stride for x in xs)]
    return scale, samples


def verify_p3_frame(product, work, name, count):
    points = json.loads((work / f"overlap-{name}.json").read_text())
    assert len(points) == count
    target = work / name
    target.mkdir()
    (target / "welcome.done").touch()
    (work / f"overlap-{name}.fig").rename(target / "gold-preview.fig")
    # Reuse the blend witness's 850 by 340 crop. All sample rows lie inside.
    result = launch(product, target, "paint-modes", "wait:5000", "light")
    assert "paint roots passed" in result, result
    for filename in ("roots.png", "direct.png"):
        for y in sorted({point["y"] for point in points}):
            row = [point for point in points if point["y"] == y]
            scale, samples = blend_samples(target, filename, 850, y, [p["x"] for p in row])
            assert all(len(rgb) == 3 for rgb in samples)
            errors = [max(abs(a - b) for a, b in zip(rgb, point["rgba"]))
                      for rgb, point in zip(samples, row)]
            print(filename, name, "frame", scale, y, samples, errors, flush=True)
            assert max(errors) <= 3, errors


def verify_small_caps(product, work):
    """Supply one verified face to a private witness without installing it on the Mac."""
    font = "tests/fixtures/fonts/SmallCapsTest.ttf"
    check_asset(SOURCE / font, LEDGER["sha256"][font])
    def ink(folder, stage):
        bounds = {}
        for picture in ("direct", "roots"):
            shown = page_reader(folder, picture)
            # Through the interior of the first glyph in each label, then
            # the second glyph of the mixed-case label.
            heights = [sum(shown(x, y + row) < 128 for row in range(120))
                       for x, y in [(40, 30), (300, 30), (560, 30), (40, 180), (300, 180), (355, 180)]]
            print(stage, picture, "small caps", heights, flush=True)
            assert heights == [50, 60, 70, 60, 60, 50], (stage, picture, heights)
            boxes = []
            for left, top in [(20, 30), (280, 30), (540, 30), (20, 180), (280, 180)]:
                pixels = [(x, y) for y in range(top, top + 120) for x in range(left, left + 240)
                          if shown(x, y) < 128]
                xs, ys = zip(*pixels)
                boxes.append((min(xs), min(ys), max(xs) + 1, max(ys) + 1))
            bounds[picture] = boxes
            print(stage, picture, "small caps bounds", boxes, flush=True)
        return bounds

    def verify_copy(trial):
        edit_trial = trial == "small-caps-edit"
        range_trial = trial == "small-caps-range"
        target = work / ("small-caps" if trial == "small-caps-save" else trial)
        target.mkdir()
        (target / "welcome.done").touch()
        original = target / "gold-preview.fig"
        fixture = "overlap-mac-small-caps-edit.fig" if edit_trial else "overlap-mac-small-caps.fig"
        shutil.copy(work / fixture, original)
        initial = original.read_bytes()
        reopened = target / "reopened"
        reopened.mkdir()
        (reopened / "welcome.done").touch()

        before_save = "wait:12000" if range_trial else "wait:6000"
        result = launch(clone, target, trial, before_save + ";press:save;wait:4000", "light")
        assert "small caps copy saved" in result, result
        if edit_trial:
            assert "small caps draft, commit, undo and redo captured" in result, result
            for stage, expected in (("draft", 60), ("open", 0), ("commit", 60), ("undo", 0), ("redo", 60)):
                check_edit_ink(target / stage, stage, expected)
        elif range_trial:
            assert "small caps range commit, undo and redo captured" in result, result
            for stage, expected in (("open", 50), ("commit", 60), ("undo", 50), ("redo", 60)):
                check_range_ink(target / stage, stage, expected)
        else:
            assert "paint roots passed" in result, result
            before = ink(target, "before Save Copy")

        assert original.read_bytes() == initial, "Save Copy changed the original FIG"
        trial = "small-caps-reopen" if trial == "small-caps-save" else trial + "-reopen"
        result = launch(clone, reopened, trial, "wait:6000", "light")
        assert "small caps copy reopened" in result, result
        if edit_trial:
            check_edit_ink(reopened, "reopen", 60)
        elif range_trial:
            check_range_ink(reopened, "reopen", 60)
        else:
            assert "paint roots passed" in result, result
            after = ink(reopened, "after reopen")
            assert after == before, (before, after)
        subprocess.run([runtime(), "-e", (ROOT / "tools/file/read-small-caps.mjs").read_text()], cwd=SOURCE,
                       check=True, env={**os.environ, "ORIGINAL_FIG": str(original), "SAVED_FIG": str(target / "saved.fig"),
                                        "SMALL_CAPS_EDIT": str(int(edit_trial)), "SMALL_CAPS_RANGE": str(int(range_trial))})

    def check_edit_ink(folder, stage, expected):
        for picture in ("direct", "roots"):
            shown = page_reader(folder, picture)
            # The fourth glyph starts beyond the original three; the sixth checks that the edit fits.
            heights = [sum(shown(x, y) < 128 for y in range(40, 120)) for x in (300, 460, 565)]
            print(stage, picture, "small caps first, fourth, sixth glyph rows", heights, flush=True)
            assert heights == [60, expected, expected], (stage, picture, heights)

    def check_range_ink(folder, stage, expected):
        for picture in ("direct", "roots"):
            shown = page_reader(folder, picture)
            heights = [sum(shown(x, y) < 128 for y in range(40, 120)) for x in (40, 95, 150)]
            print(stage, picture, "small caps range glyph rows", heights, flush=True)
            assert heights == [50, expected, 50], (stage, picture, heights)

    with tempfile.TemporaryDirectory(dir=work) as tmp:
        clone = shutil.copytree(product, Path(tmp) / "Pencil.app", symlinks=True)
        with (clone / "Contents/Resources/Engine.bundle/engine.js").open("a") as js:
            js.write("""
;(() => {
  const bytes = Uint8Array.from(atob("%s"), c => c.charCodeAt(0));
  const original = window.fetch.bind(window);
  window.fetch = (url, init) => {
    if (typeof url === "string" && url.startsWith("fonts?") &&
        new URL(url, location.href).searchParams.get("family") === "Small Caps Test")
      return Promise.resolve(Response.json([{ path: "SmallCapsTest.ttf", size: bytes.length }]));
    if (typeof url === "string" && url.startsWith("font?")) {
      const q = new URL(url, location.href).searchParams;
      if (q.get("path") === "SmallCapsTest.ttf") {
        const from = Number(q.get("from"));
        return Promise.resolve(new Response(bytes.slice(from, from + Number(q.get("length")))));
      }
    }
    return original(url, init);
  };
})();
""" % base64.b64encode((SOURCE / font).read_bytes()).decode())
        subprocess.run(["codesign", "--force", "--sign", "-", clone], check=True)
        subprocess.run(["codesign", "--verify", "--deep", "--strict", clone], check=True)
        verify_copy("small-caps-edit")
        verify_copy("small-caps-save")
        verify_copy("small-caps-range")
        menu = work / "small-caps-menu"
        menu.mkdir()
        (menu / "welcome.done").touch()
        shutil.copy(work / "overlap-mac-small-caps.fig", menu / "gold-preview.fig")
        result = launch(clone, menu, "small-caps-menu", "wait:4000", "light")
        assert "installed font names passed" in result, result
        assert "small caps menu passed" in result, result


def verify_installed(product, work):
    """Compare text in installed fonts with Core, line by line."""
    for case, lines in (("lines", 7), ("undrawable", 1), ("missing", 1)):
        verify_installed_case(product, work, case, lines)


def verify_installed_case(product, work, case, lines):
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/installed.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "PAINT": str(work / "overlap"), "CASE": case})
    target = work / ("installed-" + case)
    target.mkdir()
    (target / "welcome.done").touch()
    (work / "overlap-installed.fig").rename(target / "gold-preview.fig")
    result = launch(product, target, "paint-modes", "wait:8000", "light")
    assert "paint roots passed" in result, result
    compare_lines(target, work, ("installed", "installed-plain"), range(lines))


def page_reader(target, picture="direct"):
    """Read one channel of a captured picture at the page's own scale."""
    subprocess.run(["sips", "--matchTo", "/System/Library/ColorSync/Profiles/sRGB Profile.icc",
                    "-s", "format", "bmp", target / (picture + ".png"), "--out", target / (picture + ".bmp")],
                   stdout=subprocess.DEVNULL, check=True)
    data = (target / (picture + ".bmp")).read_bytes()
    start, width, height = (int.from_bytes(data[at:at + 4], "little", signed=True) for at in (10, 18, 22))
    size = int.from_bytes(data[28:30], "little") // 8
    stride = (width * size + 3) // 4 * 4
    scale = width // 850
    assert scale in (1, 2) and abs(height) == 340 * scale, (width, height)

    # The bitmap stores blue first.
    def shown(x, y, channel=2):
        total = 0
        for row in range(y * scale, (y + 1) * scale):
            at = start + (row if height < 0 else height - 1 - row) * stride + x * scale * size
            total += sum(data[at + 2 - channel:at + scale * size:size])
        return total / scale ** 2

    return shown


def compare_lines(target, work, references, lines):
    """Each line looks far more like the first reference than the second."""
    shown = page_reader(target)
    want, plain = ((work / f"overlap-{name}.rgba").read_bytes() for name in references)
    for line in lines:
        wrong = apart = 0
        for y in range(line * 48, (line + 1) * 48):
            for x in range(600):
                at = (y * 850 + x) * 4
                wrong += abs(shown(x, y) - want[at])
                apart += abs(plain[at] - want[at])
        print(target.name, line, round(wrong), round(apart), flush=True)
        # Drawing at the display's scale only softens edges.
        assert wrong < apart / 4, (line, wrong, apart)


def verify_emoji(product, work):
    """Compare each emoji with the one macOS draws at the place Core gives it."""
    texts = json.loads((work / "overlap-emoji.json").read_text())
    marks = (work / "overlap-emoji.rgba").read_bytes()
    boxes = []
    for index, text in enumerate(texts):
        blue, faint = 255 - (index + 1) * 10, text == "\U0001f30d"
        inside = [(at // 4 % 850, at // 4 // 850) for at in range(0, len(marks), 4)
                  if marks[at] == 255 and abs(marks[at + 1] - (128 if faint else 0)) < 3
                  and abs(marks[at + 2] - ((blue + 255) / 2 if faint else blue)) < 3]
        assert inside, text
        left, top = (min(point[i] for point in inside) for i in (0, 1))
        right = max(point[0] for point in inside) + 1
        size = 36 if right - left > 28 else 24
        # The pixel before the mark's first full one holds the rest of its edge.
        edge = lambda x, y: (255 - marks[(y * 850 + x) * 4 + 1]) / (127 if faint else 255)
        # Beside another emoji only the other side shows it.
        across = right + edge(right, top + 5) - size if edge(left - 2, top + 5) else left - edge(left - 1, top + 5)
        boxes.append([across, top - edge(left + 5, top - 1), size])
    pictures = json.loads(subprocess.run(["swift", ROOT / "tools/native/emoji.swift"], text=True, check=True,
        input=json.dumps([dict(text=text, x=x % 1, y=y % 1, size=size) for text, (x, y, size) in zip(texts, boxes)]),
        stdout=subprocess.PIPE).stdout)
    target = work / "emoji"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-emoji.fig", target / "gold-preview.fig")
    result = launch(product, target, "paint-modes", "wait:5000", "light")
    assert "paint roots passed" in result, result
    shown = page_reader(target)
    for text, (x, y, size), picture in zip(texts, boxes, pictures):
        wrong = ink = 0
        for row in range(size + 1):
            for column in range(size + 1):
                for channel in range(3):
                    value = picture[(row * (size + 1) + column) * 4 + channel]
                    if text == "\U0001f30d":
                        value = (value + 255) / 2
                    wrong += abs(shown(int(x) + column, int(y) + row, channel) - value)
                    ink += 255 - value
        print("emoji", ascii(text), round(wrong), round(ink), flush=True)
        # macOS shrinks pictures more smoothly than Core. The next emoji would differ far more.
        assert ink and wrong < ink / 4, (ascii(text), wrong, ink)


def verify_online_fonts(product, work):
    """Download a missing font from a stand-in for Fontsource on this Mac."""
    script = """
const { fontsource } = await import(process.env.STAND_IN);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
  const url = new URL(request.url);
  console.log(JSON.stringify({ path: url.pathname, headers: Object.fromEntries(request.headers) }));
  await Bun.sleep(Number(process.env.DELAY));
  if (process.env.LARGE && url.pathname.includes("/roboto-mono:")) return new Response(new Uint8Array(9 * 1024 * 1024));
  if (process.env.DROP_SHARD && url.pathname.includes("/noto-sans-sc:vf@latest/1-")) return new Response(null, { status: 403 });
  const file = await fontsource("https:/" + url.pathname + url.search, "tests/fixtures/fonts", process.env.FALLBACK);
  return file ? new Response(file.body, { headers: { "Content-Type": file.type, "Set-Cookie": "seen=1" } }) : new Response(null, { status: 404 });
} });
console.log(server.port);
"""
    # A font that is too large must not hold up another. Their order varies, so try three times.
    for trial, delay in [("online-fonts", 0), ("online-fonts-kept", 0), ("online-fonts-stop", 1000),
                         *((f"online-fonts-large-{i}", 0) for i in range(3))]:
        large = "large" in trial
        target = work / trial
        target.mkdir()
        (target / "welcome.done").touch()
        if trial.endswith("kept"):
            (target / "online.txt").write_text("on")
        shutil.copy(work / ("overlap-font-two.fig" if large else "overlap-online.fig"), target / "gold-preview.fig")
        server = subprocess.Popen([runtime(), "-e", script], cwd=SOURCE, stdout=subprocess.PIPE, text=True,
                                  env={**os.environ, "STAND_IN": str(ROOT / "tools/file/fontsource.mjs"), "DELAY": str(delay), "LARGE": "1" if large else ""})
        try:
            os.environ["WITNESS_FONTS"] = "http://127.0.0.1:" + server.stdout.readline().strip()
            result = launch(product, target, trial, "wait:6000", "light")
        finally:
            del os.environ["WITNESS_FONTS"]
            server.terminate()
            asked = [json.loads(line) for line in server.stdout]
        print(trial, [request["path"] for request in asked], flush=True)
        assert "failure" not in result, result
        for request in asked:
            assert not {"cookie", "referer", "authorization"} & set(request["headers"]), request
            assert request["headers"]["user-agent"] == "Mozilla/5.0", request
        if large:
            assert 'online fonts large ["Roboto Mono"]' in result, result
        elif trial.endswith("stop"):
            assert "online fonts stopped true [\"Roboto Mono\"] false" in result, result
            assert len(asked) == 1, asked
            assert (target / "online.txt").read_text() == "off"
        else:
            assert asked and len({request["path"] for request in asked}) == len(asked), asked
            compare_lines(target, work, ("online", "online-off"), [0])
    verify_fallbacks(product, work, script)
    verify_font_cache(product, work)
    target = work / "online-setting"
    target.mkdir()
    (target / "welcome.done").touch()
    (target / "language.txt").write_text("en")
    for expected in ("on", "off"):
        trial = "welcome-online-" + expected
        launch(product, target, trial, "press:settings-open;wait:700;press:settings-online-fonts;wait:500", "light")
        report = json.loads((target / (trial + ".json")).read_text())
        assert (target / "online.txt").read_text() == expected
        assert ("✓  Online fonts" in report["texts"]) == (expected == "on"), report["texts"]


def verify_fallbacks(product, work, script):
    """Exercise the Mac-only action with no installed fonts and no open document."""
    target = work / "fallbacks"
    target.mkdir()
    (target / "welcome.done").touch()
    (target / "language.txt").write_text("en")
    def press(name, expected):
        trial = "welcome-fallback-" + name
        launch(product, target, trial, "press:settings-open;wait:650;press:settings-fallbacks;wait:4500", "light")
        texts = json.loads((target / (trial + ".json")).read_text())["texts"]
        assert "Fallback packs" in texts and expected in texts, texts
        return texts

    texts = press("disabled", "Online fonts")
    assert "Could not download fallback fonts." not in texts and "Fallback fonts downloaded." not in texts
    (target / "online.txt").write_text("on")
    press("offline", "Could not download fallback fonts.")
    for partial in (True, False):
        server = subprocess.Popen([runtime(), "-e", script], cwd=SOURCE, stdout=subprocess.PIPE, text=True,
                                  env={**os.environ, "STAND_IN": str(ROOT / "tools/file/fontsource.mjs"), "DELAY": "0",
                                       "FALLBACK": "1", "DROP_SHARD": "1" if partial else ""})
        try:
            os.environ["WITNESS_FONTS"] = "http://127.0.0.1:" + server.stdout.readline().strip()
            if partial:
                press("partial", "Could not download fallback fonts.")
            else:
                press("download", "Fallback fonts downloaded.")
        finally:
            del os.environ["WITNESS_FONTS"]
            server.terminate()
            asked = [json.loads(line)["path"] for line in server.stdout]
        if partial:
            for family in ("noto-sans-sc", "noto-sans-tc", "noto-sans-jp", "noto-sans-kr", "noto-naskh-arabic"):
                assert any("/" + family + ":" in path for path in asked), asked
        else:
            assert any("/noto-sans-sc:vf@latest/1-" in path for path in asked), asked
    press("cached", "Fallback fonts downloaded.")
    # The normal resolver asks for just Chinese, with a different metadata key.
    (target / "online.txt").write_text("off")
    shutil.copy(work / "overlap-online.fig", target / "gold-preview.fig")
    result = launch(product, target, "online-fonts-fallback", "wait:6000", "light")
    assert "prepared font passed" in result, result
    compare_lines(target, work, ("online", "online-off"), [1])


def verify_font_cache(product, work):
    """Relaunch offline, clear the downloaded font in Settings and relaunch again."""
    target = work / "online-fonts"
    (target / "online.txt").write_text("off")
    (target / "language.txt").write_text("en")

    def reopen(state, references):
        (target / "direct.png").unlink()
        result = launch(product, target, "online-fonts-" + state, "wait:6000", "light")
        assert "offline check passed" in result, result
        compare_lines(target, work, references, [0])

    reopen("offline", ("online", "online-off"))
    for name, action, count in [("stored", "", "1 font"), ("clear", "press:settings-clear-fonts;wait:600", "0 fonts")]:
        trial = "welcome-cache-" + name
        launch(product, target, trial, "press:settings-open;wait:700;" + action, "light")
        texts = json.loads((target / (trial + ".json")).read_text())["texts"]
        assert any(text.startswith(count + " · ") for text in texts), texts
        assert ("Downloaded font cache cleared." in texts) == bool(action), texts
    reopen("cleared", ("online-off", "online"))


def verify_font_notice(product, work):
    """Compare the notice for missing fonts with Core's list for the same file."""
    want = json.loads((work / "overlap-font-issues.json").read_text())
    for trial, language, appearance in [("font-notice", "en", "light"), ("font-notice-list", "ar", "dark")]:
        target = work / trial
        target.mkdir()
        (target / "welcome.done").touch()
        (target / "language.txt").write_text(language)
        shutil.copy(work / "overlap-font-issues.fig", target / "gold-preview.fig")
        result = launch(product, target, trial, "wait:9000", appearance)
        shown = json.loads(result.split("font notice ", 1)[1].splitlines()[0])
        if language == "ar":
            assert len(shown) == 1 + 2 * len(want) and "Figma Hand Regular\u200f ← \u200fCaveat" in shown, shown
            continue
        assert "font notice passed" in result, result
        expected = ["3 font faces are unavailable or substituted"]
        for issue in want:
            count = len(issue["layers"])
            detail = (" · looks as saved; edits switch to " if issue["status"] == "saved-glyphs" else " → ")
            expected += [issue["family"] + " " + issue["name"] + detail + issue["substitute"],
                         f"{count} affected layer" + ("s" if count > 1 else "")]
        assert shown == expected, shown
    target = work / "font-notice-install"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-font-new.fig", target / "gold-preview.fig")
    shutil.copy(SOURCE / "tests/fixtures/fonts/NotoSansSC-Regular.ttf", target / "new.ttf")
    result = launch(product, target, "font-notice-install", "wait:9000", "light")
    assert "font notice after true 0.0 true 0" in result, result


def verify_label_marked(product, work):
    target = work / "marked-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "marked-label", "wait:8500", "light")
    assert "native label composition passed" in result, result


def verify_label_preview(product, work):
    target = work / "preview-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "preview-label", "wait:5500", "light")
    assert "native label preview passed" in result, result


def verify_label_point(product, work):
    target = work / "point-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "point-label", "wait:5500", "light")
    assert "native label point passed" in result, result


def verify_label_double_click(product, work):
    target = work / "double-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "double-label", "wait:5500", "light")
    assert "native label double click passed" in result, result


def verify_label_typing(product, work):
    target = work / "type-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "type-label", "wait:7500", "light")
    assert "native label typing passed" in result, result


def verify_label_navigation(product, work):
    target = work / "navigate-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "navigate-label", "wait:7000", "light")
    assert "native label navigation passed" in result, result


def verify_label_delete(product, work):
    target = work / "delete-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "delete-label", "wait:6500", "light")
    assert "native label deletion passed" in result, result


def verify_label_clipboard(product, work):
    target = work / "clipboard-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "clipboard-label", "wait:6500", "light")
    assert "native label clipboard passed" in result, result


def verify_label_caret(product, work):
    target = work / "caret-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "caret-label", "wait:6500", "light")
    assert "native label caret passed" in result, result


def verify_label_indent(product, work):
    target = work / "indent-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-tasks.fig", target / "gold-preview.fig")
    result = launch(product, target, "indent-label", "wait:5500", "light")
    assert "native label indentation passed" in result, result


def verify_label_lists(product, work):
    target = work / "list-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-tasks.fig", target / "gold-preview.fig")
    result = launch(product, target, "list-label", "wait:5500", "light")
    assert "native label lists passed" in result, result


def verify_label_links(product, work):
    for trial, fixture in [("range-link", "runs"), ("range-node", "node-link")]:
        target = work / trial
        target.mkdir()
        (target / "welcome.done").touch()
        shutil.copy(work / f"overlap-{fixture}.fig", target / "gold-preview.fig")
        result = launch(product, target, trial, "wait:7500", "light")
        assert "native range link passed" in result, result


def verify_label_formats(product, work):
    target = work / "format-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "format-label", "wait:5500", "light")
    assert "native label formatting passed" in result, result


def verify_label_selection(product, work):
    target = work / "select-label"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-turned.fig", target / "gold-preview.fig")
    result = launch(product, target, "select-label", "wait:5500", "light")
    assert "native label selection passed" in result, result


def verify_case_inspector(product, work):
    position = work / "range-length-position-focus"
    position.mkdir()
    (position / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", position / "gold-preview.fig")
    result = launch(product, position, "range-length-position-focus", "wait:5500", "light")
    assert "native range length position focus passed" in result, result

    automatic = work / "auto-underline-inspector"
    automatic.mkdir()
    (automatic / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", automatic / "gold-preview.fig")
    result = launch(product, automatic, "auto-underline-inspector", "wait:5500", "light")
    assert "native automatic underline editing passed" in result, result

    target = work / "case-inspector"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "case-inspector", "wait:20000", "light")
    assert "case inspector passed" in result and "range case passed" in result, result
    assert "native decorations passed" in result and "native underline options passed" in result, result
    assert "native underline lengths passed" in result, result
    assert "native typed lengths passed" in result, result
    assert "native typed range lengths passed" in result, result
    assert "native length previews passed" in result, result
    assert "native length drags passed" in result, result
    assert "native decoration colors passed" in result, result
    assert "native decoration hex passed" in result, result
    assert "native decoration channels passed" in result, result
    assert "native decoration draft pixels passed" in result, result
    assert "native partial hex preview passed" in result, result
    assert "native transparent swatch passed" in result, result
    assert "native decoration channel drags passed" in result, result
    assert "native decoration formats passed" in result, result
    assert "native decoration sample passed" in result, result
    assert "native sampling pan passed" in result, result
    assert "native pending format switch passed" in result, result
    assert "native decoration loupe passed" in result, result
    assert "native box alignment passed" in result, result
    assert "native box options passed" in result, result
    assert "native face buttons passed" in result, result
    assert "native line limit passed" in result, result
    assert "native list buttons passed" in result, result
    assert "native paragraph spacing passed" in result, result
    assert "native common features passed" in result, result
    assert "native number styles passed" in result, result
    assert "native named features passed" in result, result
    assert "native additional features passed" in result, result
    assert "native font size passed" in result, result
    assert "native size bounds passed" in result, result
    assert "native text lengths passed" in result, result
    assert "native height mode passed" in result, result
    assert "native font axes passed" in result, result
    assert "native named font face passed" in result, result
    assert "native font family passed" in result, result
    assert "native axis switch committed" in result, result
    assert "native mixed underline normalization and Undo passed" in result, result
    assert "native relative height after unit step and Undo passed" in result, result
    assert "native caret underline retyping preserved the layer default" in result, result
    assert "native inspector scroll passed" in result, result
    assert "native single line alpha passed" in result, result

    for trial in ("path-label", "path-mirror"):
        target = work / trial
        target.mkdir()
        (target / "welcome.done").touch()
        shutil.copy(work / f"overlap-{trial}.fig", target / "gold-preview.fig")
        result = launch(product, target, trial, "wait:5500", "light")
        assert "native path selection passed" in result, result

    for fixture in ("grow", "grow-turned", "grow-mirror", "grow-skew"):
        target = work / (fixture + "-label")
        target.mkdir()
        (target / "welcome.done").touch()
        shutil.copy(work / f"overlap-{fixture}.fig", target / "gold-preview.fig")
        result = launch(product, target, "grow-label", "wait:5500", "light")
        assert "native third line caret" in result, result
        assert "native text resizing passed" in result, result
        assert "native line height preview passed" in result, result

    target = work / "bound-size"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-bound-size.fig", target / "gold-preview.fig")
    result = launch(product, target, "bound-size", "wait:5500", "light")
    assert "native bound size passed" in result, result

    target = work / "p3-swatch"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs-p3.fig", target / "gold-preview.fig")
    result = launch(product, target, "p3-swatch", "wait:5500", "light")
    assert "native P3 decoration swatch passed" in result, result


def verify_link_inspector(product, work):
    target = work / "link-inspector"
    target.mkdir()
    (target / "welcome.done").touch()
    shutil.copy(work / "overlap-runs.fig", target / "gold-preview.fig")
    result = launch(product, target, "link-inspector", "wait:5500", "light")
    assert "link inspector passed" in result, result


def verify_checklists(product, work):
    for name in ("tasks", "hanging-tasks"):
        target = work / name
        target.mkdir()
        (target / "welcome.done").touch()
        shutil.copy(work / f"overlap-{name}.fig", target / "gold-preview.fig")
        result = launch(product, target, "check-" + name, "wait:5500", "light")
        assert "checklist clicks passed" in result, result


def verify_paint(product, work):
    work.mkdir(exist_ok=True)
    (work / "welcome.done").touch()
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/paint.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "PAINT": str(work / "overlap"),
                                           "EFFECTS": str(ROOT / "engine/layer-effects.mjs")})
    verify_checklists(product, work)
    verify_link_inspector(product, work)
    for trial, fixture, proof in [
        ("decoration-removal", "overlap-decoration.fig", "native imported decoration removal passed"),
        ("decoration-focus", "overlap-runs.fig", "native mirrored decoration focus passed"),
        ("decoration-sampling", "overlap-runs.fig", "native pending decoration sampling passed"),
        ("decoration-sampled-channel", "overlap-runs.fig", "native queued sampled decoration passed"),
        ("decoration-loupe", "overlap-runs.fig", "native coalesced decoration loupe passed"),
    ]:
        target = work / trial
        target.mkdir()
        (target / "welcome.done").touch()
        shutil.copy(work / fixture, target / "gold-preview.fig")
        result = launch(product, target, trial, "wait:4000", "light")
        assert proof in result, result
    verify_case_inspector(product, work)
    verify_label_selection(product, work)
    verify_label_links(product, work)
    verify_label_formats(product, work)
    verify_label_lists(product, work)
    verify_label_indent(product, work)
    verify_label_caret(product, work)
    verify_label_navigation(product, work)
    verify_label_clipboard(product, work)
    verify_label_delete(product, work)
    verify_label_marked(product, work)
    verify_label_preview(product, work)
    verify_label_point(product, work)
    verify_label_double_click(product, work)
    verify_label_typing(product, work)
    verify_installed(product, work)
    verify_small_caps(product, work)
    verify_font_notice(product, work)
    verify_online_fonts(product, work)
    verify_emoji(product, work)
    # Text in Inter's italics and a stand-in, at points upright Inter gets wrong.
    verify_p3_frame(product, work, "faces", 10)
    verify_p3_frame(product, work, "axes", 8)
    verify_p3_frame(product, work, "features", 11)
    verify_p3_frame(product, work, "leading", 12)
    verify_p3_frame(product, work, "decorations", 6)
    verify_p3_frame(product, work, "lists", 12)
    verify_p3_frame(product, work, "loose", 12)
    verify_p3_frame(product, work, "turned", 5)
    verify_p3_frame(product, work, "wide", 10)
    verify_p3_frame(product, work, "muted", 15)
    (work / "overlap-p3-strips.json").rename(work / "overlap-p3-layers.json")
    verify_p3_frame(product, work, "p3-layers", 17)
    (work / "overlap-p3-pair.json").rename(work / "overlap-p3-normal.json")
    verify_p3_frame(product, work, "p3-normal", 2)
    page = json.loads((work / "overlap-p3-page.json").read_text())
    assert len(page) == 3 and page[0] > 185
    # Blue Screen leaves red and green intact over the opaque P3 page.
    colors = [[255, 0, 0], [255, 0, 255], [*page[:2], 255], page]
    points = [dict(x=x, y=50, rgba=[*rgb, 255]) for x, rgb in zip([25, 75, 125, 190], colors)]
    (work / "overlap-p3-roots.json").write_text(json.dumps(points))
    verify_p3_frame(product, work, "p3-roots", 4)
    blends = json.loads((work / "overlap-roots.json").read_text())
    for mode, name in [("MULTIPLY", "roots"), ("SCREEN", "screen")]:
        target = work / name
        target.mkdir()
        (target / "welcome.done").touch()
        (work / f"overlap-{name}.fig").rename(target / "gold-preview.fig")
        result = launch(product, target, "paint-roots", "wait:5000", "light")
        assert "paint roots passed" in result, result
        for filename in ("roots.png", "direct.png"):
            scale, samples = blend_samples(target, filename, 150, 50, (25, 75, 125))
            print(mode, scale, samples, "Core", blends[mode])
            assert len(samples) == len(blends[mode])
            for sample, expected in zip(samples, blends[mode]):
                # A pure cyan control round-trips through 8-bit Display P3 as (3, 255, 255).
                if expected[:3] == [0, 255, 255] and sample == [3, 255, 255]:
                    continue
                assert len(sample) == 3 and max(abs(a - b) for a, b in zip(sample, expected)) <= 2, sample
    rows = json.loads((work / "overlap-modes.json").read_text())
    target = work / "modes"
    target.mkdir()
    (target / "welcome.done").touch()
    (work / "overlap-modes.fig").rename(target / "gold-preview.fig")
    result = launch(product, target, "paint-modes", "wait:5000", "light")
    assert "paint roots passed" in result, result
    errors = []
    for filename in ("roots.png", "direct.png"):
        for index, y in enumerate((60, 140)):
            scale, samples = blend_samples(target, filename, 850, y, [row["x"] for row in rows])
            for row, sample in zip(rows, samples):
                expected = row["pixels"][index][:3]
                assert len(sample) == 3
                error = max(abs(a - b) for a, b in zip(sample, expected))
                print(filename, row["mode"], y, error, sample, "Core", expected)
                errors.append(error)
    swatches = json.loads((work / "overlap-swatches.json").read_text())
    for filename in ("roots.png", "direct.png"):
        for y in sorted({point["y"] for point in swatches}):
            points = [point for point in swatches if point["y"] == y]
            _, samples = blend_samples(target, filename, 850, y, [point["x"] for point in points])
            deltas = []
            for point, sample in zip(points, samples):
                assert len(sample) == 3
                deltas.append(max(abs(a - b) for a, b in zip(sample, point["rgba"])))
            print(filename, "swatches", y, deltas)
            errors.extend(deltas)
    assert max(errors) <= 2, errors
    web.boolean_matrix(runtime(), work)
    cycles = work / "cycles"
    cycles.mkdir()
    (cycles / "welcome.done").touch()
    (work / "overlap-cycles.fig").rename(cycles / "gold-preview.fig")
    result = launch(product, cycles, "paint-cycles", "wait:60000", "light", timeout=70)
    assert "paint cycles passed" in result, result
    shader = work / "shader"
    shader.mkdir()
    (shader / "welcome.done").touch()
    (work / "overlap-shader.fig").rename(shader / "gold-preview.fig")
    result = launch(product, shader, "paint-roots", "wait:5000", "light")
    assert "paint roots passed" in result, result
    for filename in ("roots.png", "direct.png"):
        scale, samples = blend_samples(shader, filename, 150, 10, (10, 32, 70, 92))
        print("shader", filename, scale, samples)
        # ColorSync's Display P3 round trip can add up to 3 red levels to pure
        # green. Keep the direct sRGB control exact.
        red, green, blue = samples[0]
        assert red <= (3 if filename == "roots.png" else 0) and (green, blue) == (255, 0), samples
        assert samples[1:] == [[0, 0, 255], [255, 0, 0], [255, 0, 0]], samples
    matrix = work / "boolean"
    matrix.mkdir()
    (matrix / "welcome.done").touch()
    (work / "overlap-boolean.fig").rename(matrix / "gold-preview.fig")
    (work / "overlap-boolean-export.png").rename(matrix / "reference.png")
    result = launch(product, matrix, "paint-boolean", "wait:5000", "light")
    assert "paint boolean passed 3456000" in result, result
    ramps = work / "ramps"
    ramps.mkdir()
    (ramps / "welcome.done").touch()
    (work / "overlap-ramps.fig").rename(ramps / "gold-preview.fig")
    (work / "overlap-gradient.json").rename(ramps / "gradient.json")
    result = launch(product, ramps, "paint-ramps", "wait:5000", "light")
    assert "paint ramps passed" in result, result
    filters = work / "filters"
    filters.mkdir()
    (filters / "welcome.done").touch()
    (work / "overlap-filters.fig").rename(filters / "gold-preview.fig")
    (work / "overlap-filters.json").rename(filters / "filters.json")
    result = launch(product, filters, "paint-filters", "wait:5000", "light")
    assert "paint filters passed" in result, result
    images = work / "images"
    images.mkdir()
    (images / "welcome.done").touch()
    (work / "overlap-images.fig").rename(images / "gold-preview.fig")
    result = launch(product, images, "paint-images", "wait:5000", "light")
    assert "paint images passed" in result, result
    dashes = work / "dashes"
    dashes.mkdir()
    (dashes / "welcome.done").touch()
    (work / "overlap-dashes.fig").rename(dashes / "gold-preview.fig")
    (work / "overlap-dashes.json").rename(dashes / "rows.json")
    result = launch(product, dashes, "paint-dashes", "wait:5000", "light")
    assert "paint dashes passed" in result, result
    sticky = work / "stroked-sticky"
    sticky.mkdir()
    (sticky / "welcome.done").touch()
    (work / "overlap-stroked-sticky.fig").rename(sticky / "gold-preview.fig")
    result = launch(product, sticky, "stroked-sticky", "wait:5000", "light")
    assert "stroked sticky passed" in result, result
    (work / "overlap.fig").rename(work / "gold-preview.fig")
    reference = json.loads((work / "overlap.json").read_text())
    result = launch(product, work, "paint-overlap", "wait:5000", "light")
    assert "paint overlap passed" in result, result
    assert "paint history passed" in result, result
    for stage in ("scene", "hover", "unhovered", "marquee", "cancelled", "selected", "restored"):
        report = json.loads((work / f"{stage}.json").read_text())
        selected = stage == "selected"
        layer = {"selected": "full", "hover": "hover", "marquee": "marquee"}.get(stage, "scene")
        expected = reference[str(report["scale"])][layer]
        print(stage, report, "expected", expected)
        assert report["selection"] == ([reference["id"]] if selected else [])
        assert len(report["pixels"]) == len(expected)
        for i, (actual, target) in enumerate(zip(report["pixels"], expected)):
            # Compare only the marquee border and interior away from live
            # selection outlines. The display profile can shift a channel
            # by one level on conversion back to sRGB.
            if stage == "marquee" and i not in (3, 5):
                continue
            if stage == "marquee" and i == 3:
                allowance = (0, 0, 1, 0)
            elif (selected and i == 6) or (stage in ("selected", "hover") and i == 2) or stage == "marquee":
                edge = i != 6
                allowance = (1, 0, int(edge and report["scale"] == 1), 0)
            else:
                allowance = (0, 0, 0, 0)
            assert len(actual) == len(target) == 4
            assert all(abs(a - b) <= limit for a, b, limit in zip(actual, target, allowance)), (stage, i, actual, target)
    for stage in ("unhovered", "cancelled", "restored"):
        assert (work / "scene.png").read_bytes() == (work / f"{stage}.png").read_bytes()


def verify_page_visits(product, folder):
    work = folder / "page-visits"
    work.mkdir()
    (work / "welcome.done").touch()
    geometry = work / "geometry.fig"
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/geometry.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "GEOMETRY": str(geometry)})
    for flags in ("00", "01", "10", "11"):
        target = work / f"reflect-{flags}"
        target.mkdir()
        (target / "welcome.done").touch()
        (work / f"geometry.fig.reflect-{flags}.fig").rename(target / "gold-preview.fig")
        (work / f"geometry.fig.reflect-{flags}.json").rename(target / "targets.json")
        result = launch(product, target, "reflected-section", "wait:5000", "light")
        assert "reflected section passed" in result, result
    result = launch(product, work / "reflect-11", "reflected-box", "wait:5000", "light")
    assert "reflected box passed" in result, result
    verify_card_reversals(product, work / "reflect-11", trial="reflected-reversals")
    depth = work / "nested-board"
    depth.mkdir()
    (depth / "welcome.done").touch()
    (work / "geometry.fig.nested-board.fig").rename(depth / "gold-preview.fig")
    result = launch(product, depth, "nested-board", "wait:5000", "light")
    assert "nested board passed" in result, result
    round_card = work / "round-card"
    round_card.mkdir()
    (round_card / "welcome.done").touch()
    (work / "geometry.fig.round-card.fig").rename(round_card / "gold-preview.fig")
    result = launch(product, round_card, "round-card", "wait:5000", "light")
    assert "round card passed" in result, result
    clicks = work / "click-cards"
    clicks.mkdir()
    (clicks / "welcome.done").touch()
    (work / "geometry.fig.click-cards.fig").rename(clicks / "gold-preview.fig")
    result = launch(product, clicks, "click-cards", "wait:5000", "light")
    assert "click cards passed" in result, result
    stacked = work / "stacked"
    stacked.mkdir()
    (stacked / "welcome.done").touch()
    (work / "geometry.fig.stacked.fig").rename(stacked / "gold-preview.fig")
    result = launch(product, stacked, "stacked-cards", "wait:5000", "light")
    assert "stacked cards passed" in result, result
    hug = work / "hug"
    hug.mkdir()
    (hug / "welcome.done").touch()
    (work / "geometry.fig.hug.fig").rename(hug / "gold-preview.fig")
    result = launch(product, hug, "hug-card", "wait:5000", "light")
    assert "hug card passed" in result, result
    for count in (500, 2000):
        case = work / str(count)
        case.mkdir()
        (case / "welcome.done").touch()
        (work / f"geometry.fig.{count}.fig").rename(case / "gold-preview.fig")
        trial = f"frame-cards-{count}"
        result = launch(product, case, trial, "wait:12500", "light")
        assert trial + " passed" in result, result
        verify_card_reversals(product, case)
        # Replay the same recordings with a nested selection.
        result = launch(product, case, "label-reversals", "wait:12500", "light")
        assert "wheel reversals passed 49 10" in result, result
    verify_card_profiles(work)
    if os.environ.get("PENCIL_LARGE_FIG") == "1":
        verify_cover_reversals(product, work)
    for kind in ("hidden", "clear", "turnclip", "turnoverflow"):
        case = work / kind
        case.mkdir()
        (case / "welcome.done").touch()
        (work / f"geometry.fig.{kind}.fig").rename(case / "gold-preview.fig")
        trial = kind if kind.startswith("turn") else kind + "-rectangles"
        result = launch(product, case, trial, "wait:4000", "light")
        assert trial + " passed" in result, result
    turned_group = work / "hidden-turned"
    turned_group.mkdir()
    (turned_group / "welcome.done").touch()
    (work / "geometry.fig.hidden-turned.fig").rename(turned_group / "gold-preview.fig")
    result = launch(product, turned_group, "hidden-size", "wait:7500", "light")
    assert "hidden size passed" in result, result
    result = launch(product, work / "hidden", "middle-pan", "wait:5000", "light")
    assert "middle pan passed" in result, result
    result = launch(product, work / "hidden", "space-pan", "wait:5000", "light")
    assert "space pan passed" in result, result
    result = launch(product, work / "hidden", "split-pan", "wait:5000", "light")
    assert "split pan passed" in result, result
    for trial in ("pixel-snap-disable", "pixel-snap-enable"):
        result = launch(product, work / "hidden", trial, "wait:5000", "light")
        assert "pixel snap passed" in result, result
    toggles = "".join("press:view-menu;wait:400;press:view-" + aid + ";wait:400;"
                      for aid in ("rulers", "guides", "pixel-grid"))
    result = launch(product, work / "hidden", "canvas-aids",
                    "wait:2200;" + toggles + "wait:1500;press:view-menu;wait:500", "light")
    assert "canvas aids passed" in result, result
    labels = json.loads((work / "hidden/canvas-aids.json").read_text())["texts"]
    assert "✓  Rulers" in labels and "Layout guides" in labels and "Pixel grid" in labels, labels
    result = launch(product, work / "hidden", "minimap-hide",
                    "wait:2200;press:view-menu;wait:400;key:\uf700:126;wait:300;press:view-minimap;wait:500", "light")
    assert "minimap focus passed" in result, result
    assert (work / "hidden/minimap.txt").read_text() == "off"
    result = launch(product, work / "hidden", "minimap-menu", "wait:5000", "light")
    assert "minimap menu passed" in result, result
    result = launch(product, work / "hidden", "canvas-line", "wait:5000", "light")
    assert "canvas line passed" in result, result
    result = launch(product, work / "hidden", "minimap-line", "wait:5000", "light")
    assert "minimap line passed" in result, result
    result = launch(product, work / "hidden", "minimap", "wait:5000", "light")
    assert "minimap passed" in result, result
    verify_minimap_marker(work / "hidden")
    result = launch(product, work / "hidden", "minimap-split", "wait:5000", "light")
    assert "minimap split passed" in result, result
    result = launch(product, work / "hidden", "guide-snap", "wait:5000", "light")
    assert "guide snap passed" in result, result
    result = launch(product, work / "hidden", "first-move", "wait:5000", "light")
    assert "first move passed" in result, result
    result = launch(product, work / "hidden", "switch-pending", "wait:5000", "light")
    assert "switch pending passed" in result, result
    result = launch(product, work / "hidden", "switch-move", "wait:5000", "light")
    assert "switch move passed" in result, result
    result = launch(product, work / "hidden", "move-threshold", "wait:5000", "light")
    assert "move threshold passed" in result, result
    shutil.copy(SOURCE / "tests/fixtures/navigation/gestures/synthetic-momentum-pan-reversal.json",
                work / "hidden/momentum.json")
    result = launch(product, work / "hidden", "page-guide", "wait:5000", "light")
    assert "page guide passed" in result, result
    result = launch(product, work / "hidden", "ruler-ticks", "wait:5000", "light")
    assert "ruler ticks passed" in result, result
    result = launch(product, work / "hidden", "pixel-grid", "wait:5000", "light")
    assert "pixel grid passed" in result, result
    result = launch(product, work / "hidden", "wheel-pan", "wait:7500", "light")
    assert "wheel pan passed" in result, result
    shutil.copy(SOURCE / "tests/fixtures/navigation/gestures/synthetic-pinch-reversal.json",
                work / "hidden/pinch.json")
    shutil.copy(SOURCE / "tests/fixtures/navigation/gestures/synthetic-repeated-pinch-reversal.json",
                work / "hidden/repeated-pinch.json")
    result = launch(product, work / "hidden", "temporary-zoom", "wait:5000", "light")
    assert "temporary zoom passed" in result, result
    result = launch(product, work / "hidden", "wheel-reversals", "wait:7500", "light")
    assert "wheel reversals passed 49 10" in result, result
    result = launch(product, work / "hidden", "wheel-zoom", "wait:7500", "light")
    assert "wheel zoom passed" in result, result
    result = launch(product, work / "hidden", "wheel-split", "wait:7500", "light")
    assert "wheel split passed" in result, result
    cards = work / "card-inspector"
    cards.mkdir()
    (cards / "welcome.done").touch()
    (work / "geometry.fig.cards.fig").rename(cards / "gold-preview.fig")
    result = launch(product, cards, "frame-guide", "wait:5000", "light")
    assert "frame guide passed" in result, result
    result = launch(product, cards, "mixed-card", "wait:5000", "light")
    assert "mixed card passed" in result, result
    result = launch(product, cards, "card-inspector", "wait:5000", "light")
    assert "card inspector passed" in result, result
    rounded = work / "rounded-hover"
    rounded.mkdir()
    (rounded / "welcome.done").touch()
    (work / "geometry.fig.shapes.fig").rename(rounded / "gold-preview.fig")
    result = launch(product, rounded, "object-snap", "wait:5000", "light")
    assert "object snap passed" in result, result
    result = launch(product, rounded, "rounded-hover", "wait:5000", "light")
    assert "rounded hover passed" in result, result
    smooth = work / "smooth-hover"
    smooth.mkdir()
    (smooth / "welcome.done").touch()
    (work / "geometry.fig.smooth.fig").rename(smooth / "gold-preview.fig")
    result = launch(product, smooth, "smooth-hover", "wait:5000", "light")
    assert "smooth hover passed" in result, result
    sides = work / "sides-hover"
    sides.mkdir()
    (sides / "welcome.done").touch()
    (work / "geometry.fig.sides.fig").rename(sides / "gold-preview.fig")
    result = launch(product, sides, "sides-hover", "wait:5000", "light")
    assert "sides hover passed" in result, result
    narrow = work / "narrow-frame"
    narrow.mkdir()
    (narrow / "welcome.done").touch()
    (work / "geometry.fig.narrow.fig").rename(narrow / "gold-preview.fig")
    result = launch(product, narrow, "narrow-frame", "wait:5000", "light")
    assert "narrow frame passed 8192 80" in result, result
    tall = work / "tall-frame"
    tall.mkdir()
    (tall / "welcome.done").touch()
    (work / "geometry.fig.tall.fig").rename(tall / "gold-preview.fig")
    result = launch(product, tall, "tall-frame", "wait:5000", "light")
    assert "tall frame passed" in result, result
    section = work / "section-cover"
    section.mkdir()
    (section / "welcome.done").touch()
    (work / "geometry.fig.section.fig").rename(section / "gold-preview.fig")
    result = launch(product, section, "section-cover", "wait:5000", "light")
    assert "section cover passed" in result, result
    clicks = work / "section-clicks"
    clicks.mkdir()
    (clicks / "welcome.done").touch()
    (work / "geometry.fig.section-clicks.fig").rename(clicks / "gold-preview.fig")
    result = launch(product, clicks, "section-clicks", "wait:5000", "light")
    assert "section clicks passed" in result, result
    painted = work / "section-painted"
    painted.mkdir()
    (painted / "welcome.done").touch()
    (work / "geometry.fig.section-painted.fig").rename(painted / "gold-preview.fig")
    result = launch(product, painted, "section-painted", "wait:5000", "light")
    assert "section painted passed" in result, result
    for trial in ("stack-clip", "stack-open", "stack-locked", "empty-clear", "both-clear", "section-pair", "over-solid", "over-glass", "section-swatches", "section-order", "painted-parent", "painted-row", "text-stack", "mixed-row", "mixed-marquee", "turned-title", "diagonal-caption"):
        stack = work / trial
        stack.mkdir()
        (stack / "welcome.done").touch()
        (work / f"geometry.fig.{trial}.fig").rename(stack / "gold-preview.fig")
        result = launch(product, stack, trial, "wait:5000", "light")
        assert trial + " passed" in result, result
    verify_card_reversals(product, work / "diagonal-caption", trial="caption-reversals")
    grid = work / "grid-wheel"
    grid.mkdir()
    (grid / "welcome.done").touch()
    (work / "geometry.fig.viewport.fig").rename(grid / "gold-preview.fig")
    result = launch(product, grid, "group-size", "wait:7500", "light")
    assert "group size passed" in result, result
    result = launch(product, grid, "grid-size", "wait:7500", "light")
    assert "grid size passed" in result, result
    result = launch(product, grid, "grid-wheel", "wait:7500", "light")
    assert "grid wheel passed" in result, result
    low = work / "low-zoom"
    low.mkdir()
    (low / "welcome.done").touch()
    (work / "geometry.fig.low-zoom.fig").rename(low / "gold-preview.fig")
    result = launch(product, low, "low-zoom", "wait:7500", "light")
    assert "low zoom passed" in result, result
    turned = work / "nested-turn"
    turned.mkdir()
    (turned / "welcome.done").touch()
    (work / "geometry.fig.depth-turn.fig").rename(turned / "gold-preview.fig")
    result = launch(product, turned, "nested-turn", "wait:5000", "light")
    assert "nested turn passed" in result, result
    nested = work / "nested-frame"
    nested.mkdir()
    (nested / "welcome.done").touch()
    (work / "geometry.fig.depth.fig").rename(nested / "gold-preview.fig")
    result = launch(product, nested, "nested-frame", "wait:5000", "light")
    assert "nested frame passed" in result, result
    keys = work / "keys"
    keys.mkdir()
    (keys / "welcome.done").touch()
    (work / "geometry.fig.scope.fig").rename(keys / "gold-preview.fig")
    result = launch(product, keys, "frame-guide", "wait:5000", "light")
    assert "frame guide passed" in result, result
    result = launch(product, keys, "child-shift", "wait:5000", "light")
    assert "child shift passed" in result, result
    result = launch(product, keys, "guide-move", "wait:5000", "light")
    assert "guide move passed" in result, result
    result = launch(product, keys, "guide-lines", "wait:5000", "light")
    assert "guide lines passed" in result, result
    result = launch(product, keys, "frame-box", "wait:5000", "light")
    assert "frame box passed" in result, result
    result = launch(product, keys, "selection-keys", "wait:5000", "light")
    assert "selection keys passed" in result, result
    result = launch(product, keys, "secondary-frame", "wait:5000", "light")
    assert "secondary-frame passed" in result, result
    for name, kind in (("clear", "clearscope"), ("locked", "lockedclear")):
        case = work / ("secondary-" + name)
        case.mkdir()
        (case / "welcome.done").touch()
        (work / ("geometry.fig." + kind + ".fig")).rename(case / "gold-preview.fig")
        result = launch(product, case, case.name, "wait:5000", "light")
        assert case.name + " passed" in result, result
    locked = work / "locked"
    locked.mkdir()
    (locked / "welcome.done").touch()
    (work / "geometry.fig.stack.fig").rename(locked / "gold-preview.fig")
    result = launch(product, locked, "split-box", "wait:5000", "light")
    assert "split box passed" in result, result
    result = launch(product, locked, "box-select", "wait:5000", "light")
    assert "box select passed" in result, result
    result = launch(product, locked, "split-move", "wait:5000", "light")
    assert "split move passed" in result, result
    result = launch(product, locked, "shift-move", "wait:5000", "light")
    assert "shift move passed" in result, result
    result = launch(product, locked, "locked-rectangles", "wait:4000", "light")
    assert "locked rectangles passed" in result, result
    turned = work / "turned"
    turned.mkdir()
    (turned / "welcome.done").touch()
    (work / "geometry.fig.turned.fig").rename(turned / "gold-preview.fig")
    result = launch(product, turned, "turned-rectangle", "wait:4000", "light")
    assert "turned rectangle passed" in result, result
    (work / "geometry.fig.pages.fig").rename(work / "gold-preview.fig")
    result = launch(product, work, "page-visits", "wait:8500", "light")
    assert "page-visits passed" in result, result
    menu = "wait:2700;press:view-menu;wait:350;press:next-page;wait:800"
    result = launch(product, work, "page-menu-history",
                    "wait:2700;press:insert;wait:850;press:view-menu;wait:350;"
                    "press:undo;press:next-page;wait:900", "light")
    assert "editor-status Details" in result and "Revision 2" in result, result
    result = launch(product, work, "page-menu", menu, "light")
    assert "editor-status Details" in result, result
    result = launch(product, work, "page-palette",
                    menu + ";press:commands;wait:500;type:command-search:Previous page;"
                    "wait:500;press:palette-previous-page;wait:850", "light")
    assert "editor-status Page 1" in result, result
    result = launch(product, work, "page-error",
                    menu + ";press:view-menu;wait:400;press:next-page;wait:800;"
                    "press:commands;wait:400;press:palette-settings;wait:600;"
                    "select:settings-language:fr;wait:500;press:app-settings-done;wait:700", "light")
    assert "editor-status Cette page contient des calques non pris en charge." in result, result


def verify_pane_labels(product, folder):
    work = folder / "pane-labels"
    work.mkdir()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("fr")
    single = launch(product, work, "pane-labels-single", "wait:3000", "light")
    assert "drawing Dessin" in single and "zoom Zoom du canevas Ajuster à l'écran" in single, single
    nested = launch(product, work, "pane-labels-nested",
                    "wait:3000;press:view-menu;wait:300;press:split-right;wait:700;"
                    "press:view-menu;wait:300;press:split-down;wait:700;"
                    "press:commands;wait:400;press:palette-settings;wait:700;"
                    "select:settings-language:de;wait:500;press:app-settings-done;wait:700", "light")
    assert "drawing Zeichnung" in nested, nested
    assert "divider Ansichtsgrößen ändern · rechts" in nested, nested
    for path in ["links", "rechts, oben", "rechts, unten"]:
        assert f"pane Ansicht aktivieren · {path} Ansicht schließen · {path}" in nested, nested
        assert f"zoom Ansicht zoomen · {path} Einpassen" in nested, nested


def verify_mirror_editor(product, folder):
    work = folder / "mirror-editor"
    work.mkdir()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    settings = ";press:commands;wait:450;press:palette-settings;wait:600;"
    for name, script, expected in [
        ("default", "", "Page 1\nالمراجعة 0\nعدد العقد 2,369"),
        ("hidden", ";press:view-menu;wait:400;press:toggle-ui;wait:500", "Page 1 · المراجعة 0 · عدد العقد 2,369"),
        ("restored", ";press:view-menu;wait:400;press:toggle-ui;wait:500;"
         "press:view-menu;wait:400;press:toggle-ui;wait:500", "Page 1\nالمراجعة 0\nعدد العقد 2,369"),
        ("off", settings + "press:settings-mirror-interface;wait:400;press:app-settings-done;wait:500;"
         "press:insert;wait:900", "Page 1\nالمراجعة 1\nعدد العقد 2,370"),
        ("english", settings + "select:settings-language:en;wait:500;press:app-settings-done;wait:600",
         "Page 1 · Revision 0 · 2,369 nodes"),
    ]:
        result = launch(product, work, "revision-ar-" + name, "wait:3000" + script, "light")
        assert "editor-status " + expected in result, result
    assert (work / "mirror.txt").read_text() == "off"


def verify_editor_status(product, folder):
    work = folder / "editor-status"
    work.mkdir()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    (work / "welcome.done").touch()
    switch = ("press:commands;wait:400;press:palette-settings;wait:650;"
              "select:settings-language:de;wait:500;press:app-settings-done;wait:600")
    for name, script, expected in [
        ("panel", "", "Revision 0 · 2,369 nodes"),
        ("operation", "", "Révision 1 · 2\u202f370 nœuds"),
        ("open", "", "Révision 0 · 2\u202f369 nœuds"),
        ("switch", switch, "Revision 0 · 2.369 Knoten"),
        ("edit", switch + ";press:insert;wait:850", "Revision 1 · 2.370 Knoten"),
    ]:
        (work / "language.txt").write_text("fr")
        result = launch(product, work, "revision-" + name, "wait:3000;" + script + ";wait:300", "light")
        if name == "panel":
            for text in ["save-panel fr Enregistrer une copie gold-preview copie.fig Choisissez un nouveau nom de fichier. Les fichiers existants ne peuvent pas être remplacés.",
                         "save-panel de Kopie speichern gold-preview Kopie.fig Wähle einen neuen Dateinamen.",
                         "save-panel ja コピーを保存 gold-previewのコピー.fig 新しいファイル名を指定してください。",
                         "save-name ja Résumé.v2のコピー.fig",
                         "save-panel en Save Copy gold-preview copy.fig Choose a new filename. Existing files cannot be replaced."]:
                assert text in result, result
            assert "probe failure" not in result
        if name == "operation":
            for text in ["working-fr Traitement en cours…", "working-de Wird verarbeitet…",
                         "finished-de Page 1 · Revision 0 · 2.369 Knoten",
                         "suffix-de Wähle einen Dateinamen mit der Endung .fig.",
                         "suffix-fr Choisissez un nom de fichier se terminant par .fig."]:
                assert text in result, result
        assert any(line.startswith("editor-status ") and line.endswith(expected)
                   for line in result.splitlines()), result


def verify_mirror_toolbar(product, folder):
    work = folder / "mirror-toolbar"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    opening = "press:home-new-design;wait:2000"
    overflow = opening + ";press:tabbar-new;wait:300" * 12 + ";type:file-search:42;wait:400"
    for mode in ["on", "off"]:
        (work / "mirror.txt").write_text(mode)
        trial = "welcome-toolbar-" + mode
        launch(product, work, trial, overflow + ";press:settings-open;wait:450;"
               "press:settings-mirror-interface;wait:450;press:app-settings-done;wait:550", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["focused_test_id"] == "file-search" and "42" in report["texts"]
        assert (work / "mirror.txt").read_text() == ("off" if mode == "on" else "on")
    launch(product, work, "welcome-toolbar-editor", opening, "light")
    for edge, offset in [("save", 0), ("home", 1200)]:
        launch(product, work, "welcome-toolbar-" + edge,
               opening + f";resize:710:800;wait:550;scroll:toolbar:{offset};wait:600", "light")
    launch(product, work, "welcome-toolbar-tour", "press:home-tour;wait:4500;press:tour-next;wait:1800", "light")
    report = json.loads((work / "welcome-toolbar-tour.json").read_text())
    assert any("2 · Slots" in label for label in report["texts"])


def verify_toolbar_traversal(product, folder):
    work = folder / "toolbar-tabs"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    shutil.copy(folder / "gold-preview.fig", work / "gold-preview.fig")
    for name, before, start, target in [
        ("home", "", "home", "open"),
        ("close", "", "close", "commands"),
        ("commands", "", "commands", "file-menu"),
        ("insert", "", "insert", "save"),
        ("undo", "press:insert;wait:800;", "insert", "undo"),
        ("tour", "press:help-menu;wait:500;press:open-tour;wait:4500;", "tour-prev", "tour-next"),
    ]:
        trial = "tab-" + name
        launch(product, work, trial, f"wait:2600;{before}focus:{start};wait:350;tab;wait:450", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["focused_test_id"] == target, (trial, report["focused_test_id"])


def verify_tab_keys(product, folder):
    work = folder / "tab-keys"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    opening = ("press:home-new-design;wait:2000;press:insert;wait:800;press:tabbar-new;wait:450;"
               "type:file-search:42;wait:450;focus:home;wait:400;")
    left, right = "key:\uf702:123;wait:500;", "key:\uf703:124;wait:500;"
    for mode, keys, name in [("on", left, "design"), ("on", right, "picker"),
                             ("off", right * 3, "home"), ("off", left + left, "editor")]:
        (work / "mirror.txt").write_text(mode)
        trial = "welcome-keys-" + name
        result = launch(product, work, trial, opening + keys, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        focus = report["focused_test_id"]
        assert (focus == "home" if name == "home" else focus.startswith("tab-")), (trial, focus)
        assert ("42" in report["texts"]) == (name == "picker"), trial
        assert ("editor-status Page 1" in result) == (name in ("design", "editor")), trial


def verify_clear_search(product, folder):
    work = folder / "clear-search"
    work.mkdir()
    (work / "welcome.done").touch()
    for language in ["en", "ar"]:
        (work / "language.txt").write_text(language)
        for name, opening, clear in [("home", "", "press:clear-search"),
                                     ("picker", "press:tabbar-new;wait:500;", "focus:clear-search;wait:400;press:clear-search")]:
            trial = f"welcome-clear-{language}-{name}"
            launch(product, work, trial, opening + "type:file-search:42;wait:400;" + clear + ";wait:500", "light")
            report = json.loads((work / (trial + ".json")).read_text())
            assert report["focused_test_id"] == "file-search" and "42" not in report["texts"], trial


def verify_settings_opener(product, folder):
    work = folder / "settings-opener"
    work.mkdir()
    (work / "welcome.done").touch()
    for language in ["en", "ar"]:
        (work / "language.txt").write_text(language)
        for name, opening, close, focus in [
            ("home", "type:file-search:draft", "press:app-settings-done", "file-search"),
            ("picker", "press:tabbar-new;wait:500;type:file-search:draft", "key:\x1b:53", "file-search"),
            ("button", "focus:home", "press:app-settings-done", "home"),
            ("settings", "focus:settings-open", "key:\x1b:53", "settings-open"),
        ]:
            trial = f"welcome-custom-{language}-{name}"
            launch(product, work, trial, opening + ";wait:400;press:settings-open;wait:500;"
                   "type:custom-limit:37;wait:400;" + close + ";wait:650", "light")
            report = json.loads((work / (trial + ".json")).read_text())
            assert report["dialogs_open"] == 0 and report["focused_test_id"] == focus, trial
            if focus == "file-search":
                assert "draft" in report["texts"], trial


def verify_tab_language(product, folder):
    work = folder / "tab-language"
    work.mkdir()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    launch(product, work, "localized-tabs",
           "wait:3200;press:insert;wait:850;press:home;wait:550;press:home-new-design;wait:2800;"
           "press:home;wait:550;press:settings-open;wait:450;select:settings-language:fr;wait:500;"
           "press:app-settings-done;wait:500", "light")
    report = json.loads((work / "localized-tabs.json").read_text())
    labels = [" ".join(t.split()) for t in report["texts"]]
    assert {"Aucun document", "gold-preview.fig • Non enregistré", "Untitled.fig · Enregistré"} <= set(labels), labels


def verify_tour_language(product, folder):
    work = folder / "tour-language"
    work.mkdir()
    (work / "language.txt").write_text("fr")
    start = "press:home-tour;wait:4500;press:tour-prev;wait:1800"
    (work / "welcome.done").touch()
    for name, script, expected in [
        ("previous", start, "8 · Yours"),
        ("next", start + ";press:tour-next;wait:1800", "1 · Hello"),
        ("home", start + ";press:close;wait:700", "Espace de travail local"),
    ]:
        trial = "welcome-chapter-" + name
        launch(product, work, trial, script, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert any(expected in text for text in report["texts"]), trial
        if name == "home":
            assert "Lecture seule" not in report["texts"] and report["focused_test_id"] == "file-search"
        else:
            assert {"Lecture seule", "Précédent", "Suivant"} <= set(report["texts"])


def verify_toolbar(product, folder):
    for appearance in ["light", "dark"]:
        for state, script, label in [
            ("home", "wait:400", "Local workspace"),
            ("editor", "press:home-new-design;wait:2400;press:insert;wait:800", "Untitled.fig"),
            ("tour", "press:home-tour;wait:4500;press:tour-next;wait:1800", "2 · Slots"),
        ]:
            trial = "welcome-toolbar-" + state + "-" + appearance
            launch(product, folder, trial, script, appearance)
            report = json.loads((folder / (trial + ".json")).read_text())
            assert report["is_dark"] == (appearance == "dark")
            assert any(label in text for text in report["texts"]), trial


def search_prompt_pixels(work, trial):
    # The host report omits placeholders. Compare the text inside the field,
    # excluding the focus ring and insertion point, at the probe's 1540 × 960 size.
    image = work / (trial + "-host.png")
    width = int.from_bytes(image.read_bytes()[16:20], "big")
    scale, extra = divmod(width, 1540)
    assert scale and not extra, width
    crop = work / (trial + "-prompt.bmp")
    subprocess.run(["sips", "-c", str(25 * scale), str(160 * scale), "--cropOffset",
                    str(383 * scale), str(334 * scale), "-s", "format", "bmp", image, "--out", crop],
                   stdout=subprocess.DEVNULL, check=True)
    data = crop.read_bytes()
    return data[int.from_bytes(data[10:14], "little"):]


def verify_home_actions(product, folder):
    work = folder / "home-actions"
    work.mkdir()
    (work / "welcome.done").touch()
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    start = "resize:480:960;wait:400;press:settings-open;wait:450;select:settings-language:fr;wait:450;press:app-settings-done;wait:500"
    for name, script, expected in [
        ("labels", start, "Nouveau design"),
        ("picker", "resize:320:960;wait:400;press:tabbar-new;wait:450", "Nouvel onglet"),
        ("tabs", "resize:880:840;wait:400;press:tabbar-new;wait:450;type:file-search:draft;"
         "press:tabbar-new;wait:450;press:tabbar-new;wait:500;"
         "press:settings-open;wait:400;select:settings-language:pl;wait:450;press:app-settings-done;wait:500", "Strona główna"),
        ("tour", "press:tabbar-new;wait:450;press:home-tour;wait:4500;press:tour-next;wait:1800", "2 · Slots"),
        # Check a new document before the editing cases leave a recoverable draft.
        ("new", "press:tabbar-new;wait:450;press:home-new-design;wait:2800", "Untitled.fig"),
        ("open", start + ";press:home-open;wait:3200", "gold-preview.fig"),
        ("toolbar", "press:open;wait:3200;press:insert;wait:900;press:close;wait:600", "gold-preview.fig"),
        ("help", "press:open;wait:3200;press:commands;wait:500;type:command-search:raccourcis;"
         "wait:450;key:\r:36;wait:600", "Raccourcis clavier"),
        ("files", "press:open;wait:3200;press:commands;wait:500", "Enregistrer une copie"),
        ("view", "press:open;wait:3200;press:view-menu;wait:450;key:\uf701:125;wait:400", "Affichage"),
        ("history", "press:open;wait:3200;press:insert;wait:900;press:undo;wait:850;press:redo;wait:900", "Non enregistré"),
    ]:
        trial = "welcome-actions-" + name
        launch(product, work, trial, script, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert any(expected in text for text in report["texts"]), trial
        if name == "labels":
            assert "Espace de travail local" in report["texts"]
            assert {"Paramètres", "Faites la visite"} <= set(report["texts"]), trial
            assert "Ouvrir…" in report["texts"] and report["dialogs_open"] == 0
        if name == "help":
            assert {"Palette de commandes", "Terminé", "Exécuter la commande"} <= set(report["texts"])
            assert report["focused_test_id"] == "shortcuts-done"
        if name == "files":
            assert {"Fichier", "Édition", "Affichage", "Fermer l’onglet", "Paramètres…"} <= set(report["texts"])
            # The unsaved prompt, File menu, Commands and toolbar each offer it.
            assert report["texts"].count("Enregistrer une copie") == 4
        if name == "view":
            assert {"Zoom 100 %", "Ajuster à l'écran", "Diviser à droite"} <= set(report["texts"])
            assert report["focused_test_id"] == "zoom-fit"
        if name == "history":
            assert {"Annuler", "Rétablir"} <= set(report["texts"])
        if name == "toolbar":
            assert {"Modifications non enregistrées", "Ne pas enregistrer", "Annuler", "Enregistrer une copie",
                    "Si vous fermez sans enregistrer, vos modifications seront perdues."} <= set(report["texts"])
            assert {"Ouvrir…", "Fermer"} <= set(report["texts"])
            assert report["dialogs_open"] == 1 and report["focused_test_id"] == "close-cancel"
        if name == "tabs":
            # The mounted command palette also contains a New tab action.
            toolbar = report["texts"][report["texts"].index("Strona główna"):report["texts"].index("+")]
            assert toolbar.count("Nowa karta") == 3, toolbar
            assert "Nowa karta" in report["texts"][report["texts"].index("Pencil"):]
        if name in ("labels", "picker"):
            assert "Accueil" in report["texts"]
            assert "Créez un design vierge ou ouvrez un fichier FIG sur cet appareil." in report["texts"]


def verify_mirror_commands(product, folder):
    work = folder / "mirror-commands"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    opening = "press:home-new-design;wait:2000;press:commands;wait:500"
    help_steps = opening + ";type:command-search:اختصارات;wait:450;key:\r:36;wait:500"
    for mode in ["on", "off"]:
        (work / "mirror.txt").write_text(mode)
        for name, script, focus in [
            ("search", opening, "command-search"),
            ("help", help_steps, "shortcuts-done"),
            ("return", help_steps + (";key:\x1b:53" if mode == "on" else ";press:shortcuts-done") + ";wait:500", "commands"),
        ]:
            trial = f"welcome-commands-{mode}-{name}"
            launch(product, work, trial, script, "light")
            report = json.loads((work / (trial + ".json")).read_text())
            assert report["dialogs_open"] == int(name != "return")
            assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])
            if name == "help":
                labels = report["texts"]
                assert "اختصارات لوحة المفاتيح" in labels
                assert labels.index("Cmd + Z") < labels.index("Cmd + Shift + Z") < labels.index("Cmd + Y")


def verify_mirror_dialogs(product, folder):
    work = folder / "mirror-dialogs"
    work.mkdir()
    (work / "language.txt").write_text("ar")
    original = work / "Design-تصميم-42.fig"
    shutil.copy(SOURCE / FIXTURE, original)
    launch(product, work, "welcome-rtl-first", "wait:650", "light")
    report = json.loads((work / "welcome-rtl-first.json").read_text())
    assert report["dialogs_open"] == 1 and report["focused_test_id"] == "welcome-skip"
    assert not (work / "welcome.done").exists()
    launch(product, work, "welcome-rtl-escape", "wait:500;key:\x1b:53;wait:650")
    assert (work / "welcome.done").read_text() == "pencil.welcome.v1"

    request = "wait:2600;press:insert;wait:800;press:close;wait:600"
    launch(product, work, "rtl-close-prompt", request, "light")
    report = json.loads((work / "rtl-close-prompt.json").read_text())
    assert report["dialogs_open"] == 1 and report["focused_test_id"] == "close-cancel"
    assert original.name in report["texts"]
    for choice in ["discard", "save"]:
        trial = "rtl-close-" + choice
        launch(product, work, trial, request + ";press:close-cancel;wait:450;press:close;wait:500;"
               f"press:close-{choice};wait:1900")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_presented"] == 2 and report["dialogs_open"] == 0
        assert "لا يوجد مستند" in report["texts"]
        assert (work / "closed.fig").exists() == (choice == "save")
        assert original.read_bytes() == (SOURCE / FIXTURE).read_bytes()


def verify_mirror_home(product, folder):
    work = folder / "mirror-home"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    for name, steps in [
        ("default", "type:file-search:Design;wait:450"),
        ("picker", "press:tabbar-new;wait:500;type:file-search:42;wait:450;press:settings-open;"
                   "wait:450;press:settings-mirror-interface;wait:450;press:app-settings-done;wait:550"),
        ("reset", "type:file-search:Design;wait:450;press:settings-open;wait:450;"
                  "press:settings-mirror-reset;wait:450;key:\x1b:53;wait:550"),
    ]:
        trial = "welcome-rtl-home-" + name
        launch(product, work, trial, steps, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert "Design-تصميم-42.fig" in report["texts"] and "Other.fig" not in report["texts"], name
        assert report["dialogs_open"] == 0 and report["focused_test_id"] == "file-search", (name, report["focused_test_id"])
        if name != "default":
            assert (work / "mirror.txt").read_text() == ("off" if name == "picker" else "on")


def check_settings_panel(work, trial, dark):
    # Exact captures the 440-point settings dialog. Sample its clear left padding.
    image = work / (trial + "-host.png")
    scale = int.from_bytes(image.read_bytes()[16:20], "big") // 440
    assert scale > 0
    patch = work / (trial + "-padding.bmp")
    subprocess.run(["sips", "-c", "1", "1", "--cropOffset", str(80 * scale), str(9 * scale),
                    "-s", "format", "bmp", image, "--out", patch],
                   stdout=subprocess.DEVNULL, check=True)
    data = patch.read_bytes()
    offset = int.from_bytes(data[10:14], "little")
    rgb = data[offset:offset + 3][::-1]
    expected = 42 if dark else 255
    assert len(rgb) == 3 and all(abs(channel - expected) < 8 for channel in rgb), (trial, list(rgb))


def verify_theme_preference(product, folder):
    work = folder / "appearance"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "theme.txt"
    preference.write_text("invalid")
    for name, host, change, saved, dark in [
        ("invalid", "light", "", "invalid", False),
        ("dark", "light", "dark", "dark", True),
        ("restart", "light", "", "dark", True),
        ("light", "dark", "light", "light", False),
        ("auto", "dark", "reset", "auto", True),
        ("follow", "light", "", "auto", False),
    ]:
        trial = "welcome-appearance-" + name
        script = "press:settings-open;wait:700"
        if change == "reset":
            script += ";press:settings-theme-reset;wait:650"
        elif change:
            script += ";select:settings-theme:" + change + ";wait:650"
        launch(product, work, trial, script, host)
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 1 and "Theme" in report["texts"], trial
        assert report["is_dark"] == dark and preference.read_text() == saved, trial
        check_settings_panel(work, trial, dark)
        if change == "reset":
            assert report["focused_test_id"] == "settings-theme", trial


def verify_limit_tabs(product, folder):
    work = folder / "limit-tabs"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    # Native popup buttons may be skipped when Full Keyboard Access is off.
    buttons = ["settings-diagnostics", "settings-clear-diagnostics", "settings-report", "settings-online-fonts",
               "settings-clear-fonts", "settings-fallbacks"]
    limits = ["limit-10", "limit-25", "limit-50", "limit-100", "custom-limit"]
    order = ["settings-theme", "settings-motion", buttons[0], "settings-diagnostics-retention",
             *buttons[1:], "settings-zoom-speed", *limits]
    for steps in range(1, len(order) + 1):
        name = "welcome-limit-tabs-" + str(steps)
        launch(product, work, name, "press:settings-open;wait:550;" + "tab;wait:100;" * steps + "wait:200")
        focus = json.loads((work / (name + ".json")).read_text())["focused_test_id"]
        if steps == 1 and focus == buttons[0]:
            order = buttons + limits
        assert focus == order[steps - 1], (steps, focus)
        if steps == len(order):
            break


def verify_zoom_speed(product, folder):
    work = folder / "zoom-speed"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    launch(product, work, "welcome-speed", "press:settings-open;wait:600;select:settings-zoom-speed:0.5;wait:500", "light")
    value = work / "zoom-speed.txt"
    assert value.read_text() == "0.5"
    shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
    result = launch(product, work, "zoom-speed", "wait:5000", "light")
    assert "zoom speed passed" in result and value.read_text() == "2", result
    launch(product, work, "welcome-speed-reset", "press:settings-open;wait:600;press:settings-zoom-speed-reset;wait:500", "light")
    assert value.read_text() == "1"


def verify_motion(product, folder):
    work = folder / "motion"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("de")
    for name, change, expected in [("off", "off", "off"), ("restart", "", "off"), ("reset", "", "system"), ("system", "system", "system")]:
        trial = "welcome-motion-" + name
        script = "press:settings-open;wait:700"
        if name == "reset":
            script += ";press:settings-motion-reset;wait:500"
        if change:
            script += ";select:settings-motion:" + change + ";wait:500"
        launch(product, work, trial, script, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 1 and "Animationen" in report["texts"], report
        assert (work / "motion.txt").read_text() == expected
        if name == "reset":
            assert report["focused_test_id"] == "settings-motion"


def verify_mirror(product, folder):
    work = folder / "mirror"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("ar")
    for name, steps, enabled in [
        ("default", "", True),
        ("off", "press:settings-mirror-interface;wait:400;select:settings-language:en;"
                "wait:400;select:settings-language:ar;wait:400", False),
        ("restart", "", False),
        ("toggle-tab", "tab;wait:250", False),
        ("reset-tab", "tab;wait:250;tab;wait:250", False),
        ("reset", "press:settings-mirror-reset;wait:400", True),
        ("restored", "", True),
    ]:
        trial = "welcome-mirror-" + name
        launch(product, work, trial, "press:settings-open;wait:550;" + steps, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 1
        assert any("عكس اتجاه الواجهة" in text for text in report["texts"])
        assert any("الإحداثيات" in text for text in report["texts"])
        if name == "reset-tab":
            assert report["focused_test_id"] == "settings-mirror-reset", report["focused_test_id"]
        if name in ("reset", "toggle-tab"):
            assert report["focused_test_id"] == "settings-mirror-interface", report["focused_test_id"]
        assert ("إعادة التعيين إلى الافتراضي" in report["texts"]) != enabled
        if name != "default":
            assert (work / "mirror.txt").read_text() == ("on" if enabled else "off")
        assert (work / "language.txt").read_text() == "ar"


def verify_language(product, folder):
    work = folder / "language"
    work.mkdir()
    (work / "welcome.done").touch()
    launch(product, work, "welcome-language",
           "type:file-search:draft;press:settings-open;wait:400;type:custom-limit:37;"
           "select:settings-language:pt-BR;wait:400;press:app-settings-done;wait:450", "light")
    result = json.loads((work / "welcome-language.json").read_text())
    assert result["dialogs_open"] == 0 and "draft" in result["texts"] and "Nenhum arquivo corresponde a “draft”." in result["texts"] and "Limpar" in result["texts"]
    assert "Arquivos recentes" in result["texts"] and "Ainda não há arquivos recentes" not in result["texts"]
    assert result["focused_test_id"] == "file-search"
    assert (work / "language.txt").read_text() == "pt-BR"
    assert (work / "limit.txt").read_text() == "37"
    (work / "language.txt").write_text("en")
    launch(product, work, "welcome-language-before", "wait:450", "light")
    launch(product, work, "welcome-language-clear",
           "type:file-search:draft;press:settings-open;wait:450;select:settings-language:pt-BR;"
           "wait:450;press:app-settings-done;wait:500;press:clear-search;wait:500", "light")
    launch(product, work, "welcome-language-return", "wait:450", "light")
    for name in ("clear", "return"):
        home = json.loads((work / f"welcome-language-{name}.json").read_text())
        assert home["focused_test_id"] == "file-search"
        assert {"Arquivos recentes", "Ainda não há arquivos recentes",
                "Os arquivos que você abrir no app desktop aparecerão aqui."}.issubset(home["texts"])
    before = search_prompt_pixels(work, "welcome-language-before")
    cleared = search_prompt_pixels(work, "welcome-language-clear")
    relaunched = search_prompt_pixels(work, "welcome-language-return")
    # Focus changes glyph antialiasing. Bound the difference relative to the English control.
    def distance(pixels):
        assert len(pixels) == len(relaunched)
        return sum(abs(a - b) for a, b in zip(pixels, relaunched))
    assert 4 * distance(cleared) < distance(before), "stale search placeholder after Clear"
    launch(product, work, "welcome-language-settings", "press:settings-open;wait:450", "dark")
    reopened = json.loads((work / "welcome-language-settings.json").read_text())
    assert reopened["dialogs_open"] == 1 and "Início e novas abas · Limite de 37" in reopened["texts"]

    launch(product, work, "welcome-language-invalid",
           "resize:320:660;wait:400;press:settings-open;wait:500;type:custom-limit:1001;"
           "press:apply-limit;wait:500;select:settings-language:fr;wait:550", "light")
    invalid = json.loads((work / "welcome-language-invalid.json").read_text())
    assert {"Paramètres généraux", "1001", "Saisissez un nombre entier entre 1 et 1000.",
            "Accueil et nouveaux onglets · Maximum 37"} <= set(invalid["texts"])
    assert (work / "limit.txt").read_text() == "37"

    for name, start, end, focus in [
        ("escape", "press:tabbar-new;wait:550;type:file-search:draft", "key:\x1b:53", "file-search"),
        ("home", "focus:home", "press:app-settings-done", "home"),
    ]:
        (work / "language.txt").write_text("en")
        trial = "welcome-language-" + name
        launch(product, work, trial, start + ";wait:250;press:settings-open;wait:450;"
               "select:settings-language:de;wait:450;" + end + ";wait:650", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert (work / "language.txt").read_text() == "de"
        assert report["dialogs_open"] == 0 and report["focused_test_id"] == focus, trial
        if name == "escape":
            assert "draft" in report["texts"] and "Keine Dateien entsprechen „draft“." in report["texts"] and "Löschen" in report["texts"]

    for name, start, end in [
        ("home", "focus:file-search;wait:300", "press:app-settings-done"),
        ("new-tab", "press:tabbar-new;wait:900", "key:\x1b:53"),
    ]:
        (work / "language.txt").write_text("en")
        trial = "welcome-focus-language-design-" + name
        launch(product, work, trial, start + ";press:home-new-design;wait:2500;"
               "press:commands;wait:600;type:command-search:settings;wait:600;key:\r:36;wait:900;"
               "select:settings-language:de;wait:500;" + end + ";wait:900", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert (work / "language.txt").read_text() == "de"
        assert report["dialogs_presented"] == 2 and report["dialogs_open"] == 0, trial
        assert report["focused_test_id"] == "commands", trial


def verify_short_settings(product, folder):
    work = folder / "short-settings"
    work.mkdir()
    (work / "welcome.done").touch()
    for locale, mirror in [("de", "on"), ("ar", "on"), ("ar", "off")]:
        (work / "language.txt").write_text(locale)
        (work / "mirror.txt").write_text(mirror)
        opening = "resize:320:420;wait:400;press:settings-open;wait:500;"
        invalid = opening + "type:custom-limit:1001;wait:400;press:app-settings-done;wait:500"
        trial = f"welcome-footer-{locale}-{mirror}"
        launch(product, work, trial, invalid, "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 1 and "1001" in report["texts"], trial
        launch(product, work, trial + "-reset",
               invalid + ";press:reset-limit;wait:400;press:app-settings-done;wait:500", "light")
        report = json.loads((work / (trial + "-reset.json")).read_text())
        assert report["dialogs_open"] == 0 and (work / "limit.txt").read_text() == "10", trial


def verify_save_focus(product, folder):
    work = folder / "save-focus"
    work.mkdir()
    (work / "welcome.done").touch()
    for locale, width in [("de", 1024), ("fr", 880), ("ru", 710)]:
        (work / "language.txt").write_text(locale)
        trial = "welcome-save-focus-" + locale
        launch(product, work, trial, f"resize:{width}:820;wait:400;press:home-new-design;wait:2000;"
               "focus:home;wait:400;focus:save;wait:500", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["focused_test_id"] == "save" and report["dialogs_open"] == 0, trial


def verify_resize_commands(product, folder):
    work = folder / "resize-commands"
    work.mkdir()
    (work / "welcome.done").touch()
    design = "press:home-new-design;wait:2000;"
    for language in ["pl", "ar"]:
        (work / "language.txt").write_text(language)
        trial = "welcome-resize-" + language
        launch(product, work, trial, design + ("press:tabbar-new;wait:450;" + design) * 2 +
               "press:commands;wait:500;resize:710:820;wait:550;key:\x1b:53;wait:650", "light")
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == 0 and report["focused_test_id"] == "commands", trial


def verify_runtime_diagnostics(product, folder, visual_out=None):
    work = folder / "runtime"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    burst = subprocess.check_output(["node", "--input-type=module", "-e", """
      import { runtimeBurst } from "./tools/diagnostics/workspace.mjs";
      console.log(runtimeBurst.toString());
    """], cwd=ROOT, text=True)
    (work / "burst.js").write_text(burst + """
      let inspected = false, requests = 0;
      const blocked = () => { requests++; throw new Error("unexpected request"); };
      window.fetch = XMLHttpRequest.prototype.send = blocked;
      navigator.sendBeacon = blocked;
      let now = Date.now();
      Date.now = () => now;
      const settle = () => new Promise(resolve => setTimeout(resolve, 200));
      await runtimeBurst(false, true);
      await settle();
      const report = error => dispatchEvent(new ErrorEvent("error", { error }));
      now += 1999;
      report("password=PRIVATE_CHANGED");
      await settle();
      now++;
      report("password=PRIVATE_CHANGED");
      const failure = Object.assign(new RangeError("PRIVATE_TEXT"), { stack: "PRIVATE_FRAME" });
      Object.defineProperty(failure, "code", { get() { inspected = true; return 22; } });
      report(failure);
      report(Object.assign(new Error("PRIVATE_CONTENT"), {
        name: "PRIVATE_NAME", code: "PRIVATE_CODE", stack: "PRIVATE_STACK"
      }));
      await settle();
      return JSON.stringify({ inspected, requests });
    """)
    expected = [("TypeError", "window", None), ("UnknownError", "window", None),
                ("Error", "rejection", None), ("UnknownError", "window", None),
                ("RangeError", "window", "22"), ("Error", "window", None)]
    events = []

    def replay(name, enabled):
        started = time.time_ns() // 1_000_000
        trial = "welcome-diagnostics-runtime-" + name
        preview = "press:settings-open;wait:500;press:settings-report;wait:400;type:report-note:Burst;wait:400"
        output = launch(product, work, trial, "press:open;wait:4000;press:home;wait:550;" + preview)
        assert "unexpected diagnostics request" not in output and "runtime burst " in output, trial
        texts = json.loads((work / (trial + ".json")).read_text())["texts"]
        report, = [json.loads(text) for text in texts if text.startswith("{")]
        assert report["note"] == "Burst" and "PRIVATE_" not in json.dumps(report), trial
        if enabled:
            assert [step["attributes"] for step in report["steps"]] == [
                {"source": source} for _, source, _ in expected], trial
        else:
            assert "steps" not in report, trial
        status = json.loads(output.split("runtime burst ", 1)[1].splitlines()[0])
        logs = list(work.glob("*/storage-v1/diagnostics.json"))
        assert len(logs) == 1, f"{trial}: expected one local diagnostics log"
        assert status == {"inspected": enabled, "requests": 0}, (trial, status)
        stored = json.loads(logs[0].read_bytes())
        if enabled:
            added = stored[len(events):]
            assert len(added) == len(expected), (trial, len(added))
            for entry, (error, source, code) in zip(added, expected):
                assert re.fullmatch(r"[a-f0-9-]{36}", entry["id"])
                assert all(event["id"] != entry["id"] for event in events)
                assert started <= entry["timestamp"] <= time.time_ns() // 1_000_000
                events.append({
                    "id": entry["id"], "timestamp": entry["timestamp"],
                    "category": "runtime", "name": "runtime.error", "level": "error",
                    "attributes": {"source": source, "errorName": error, "errorCode": code},
                })
        assert stored == events, f"{trial}: unexpected runtime fields or count"
        return logs[0]

    log = replay("default", True)
    previous = log.read_bytes()
    sibling = log.parent / "sibling"
    sibling.write_bytes(b"other storage record")
    row = "diagnostic-" + events[-2]["id"]
    show = "press:settings-open;wait:500"
    toggle = ";press:settings-diagnostics;wait:400"
    for name, action, value in [
        ("expanded", f";focus:{row};press:{row};wait:400", None),
        ("disabled", toggle, "false"), ("enabled", toggle, "true"),
    ]:
        trial = "welcome-diagnostics-runtime-" + name
        output = launch(product, work, trial, show + action, "light", environment={"TZ": "UTC"})
        assert "unexpected diagnostics request" not in output, trial
        texts = json.loads((work / (trial + ".json")).read_text())["texts"]
        assert not any("PRIVATE_" in text for text in texts), trial
        assert texts.count("Error: UnknownError") == 2 and texts.count("Error: Error") == 2, trial
        assert ("✓  Local diagnostics" in texts) == (value != "false"), trial
        assert (preference.read_text() if preference.exists() else None) == value, trial
        if name == "expanded":
            assert "errorName: RangeError · errorCode: 22 · source: window" in texts, trial
        if name == "disabled":
            replay("optout", False)
        assert log.read_bytes() == previous, trial
    replay("resumed", True)
    assert sibling.read_bytes() == b"other storage record" and preference.read_text() == "true"
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / "welcome-diagnostics-runtime-expanded-host.png", visual_out / "0404-native-runtime.png")
    print("Passed native runtime recording, repeat suppression, opt-out and re-enable")


def check_fig_preparation(added, outcome, phase, code=None, *, kind="document-open"):
    entry, = [event for event in added if event["name"] == "editor.preparation.finished"]
    bucket = entry["attributes"]["durationBucket"]
    assert bucket in ("under-100ms", "100ms-1s", "1s-5s", "5s-30s", "over-30s")
    assert entry == {
        "id": entry["id"], "timestamp": entry["timestamp"], "name": "editor.preparation.finished",
        "category": "document", "level": "error" if code else "info",
        "attributes": {"kind": kind, "outcome": outcome, "terminalPhase": phase,
                       "failureCode": code, "cancellationReason": "tab-closed" if outcome == "cancelled" else None,
                       "durationBucket": bucket},
    }
    return entry


def verify_fig_preparations(product, folder, visual_out):
    work = folder / "preparations"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    fixture = work / "PRIVATE_NAME.fig"
    overflow = work / "overflow.fig"
    unsupported = work / "unsupported.fig"
    subprocess.run([runtime(), "-e", (ROOT / "tools/file/find-fixture.mjs").read_text(),
                    fixture, "PRIVATE_FONT", overflow, unsupported], cwd=SOURCE, check=True)
    for path in (fixture, overflow, unsupported):
        print(path.name, hashlib.sha256(path.read_bytes()).hexdigest())
    original = fixture.read_bytes()
    for kind in ("font-retry", "page-switch"):
        verify_pane_preparations(product, work / kind, original, visual_out, kind)
    events = []
    prefix = "welcome-diagnostics-preparation-"

    def replay(name, outcome, phase="preparing-render", code=None):
        started = time.time_ns() // 1_000_000
        before = fixture.read_bytes()
        trial = prefix + name
        output = launch(product, work, trial, "press:open;wait:4000")
        assert "unexpected diagnostics request" not in output and before == fixture.read_bytes(), trial
        if not code:
            assert "held FIG reply" in output, trial
            assert ("editor-status Find Source" in output) == (outcome != "cancelled"), trial
        log, = work.glob("*/storage-v1/diagnostics.json")
        stored = json.loads(log.read_bytes())
        assert stored[:len(events)] == events, trial
        added = stored[len(events):]
        if outcome is None:
            assert not added, trial
            return
        # UnsupportedPage has no operation error. The layout rejection
        # also produces Step 20's document.operation.failed.
        assert len(added) == (2 if code == "layout-failed" else 1), (trial, added)
        if code == "layout-failed":
            assert any(entry["name"] == "document.operation.failed" for entry in added)
        for entry in added:
            assert re.fullmatch(r"[a-f0-9-]{36}", entry["id"])
            assert all(event["id"] != entry["id"] for event in events)
            assert started <= entry["timestamp"] <= time.time_ns() // 1_000_000
            events.append(entry)
        assert "PRIVATE_" not in json.dumps(events)
        return check_fig_preparation(added, outcome, phase, code)

    timed = replay("timed", "completed")
    assert timed["attributes"]["durationBucket"] == "1s-5s"
    log, = work.glob("*/storage-v1/diagnostics.json")
    previous = log.read_bytes()
    replay("toggle", None)
    replay("disable", None)
    assert preference.read_text() == "false"
    replay("disabled", None)
    replay("enable", None)
    assert log.read_bytes() == previous and preference.read_text() == "true"
    replay("recent", "completed")
    replay("launch", "completed")
    replay("cancel", "cancelled")
    fixture.write_bytes(unsupported.read_bytes())
    replay("layout", "failed", "populating-page", "layout-failed")
    fixture.write_bytes(overflow.read_bytes())
    failure = replay("render", "failed", code="render-failed")
    fixture.write_bytes(original)

    row = "diagnostic-" + failure["id"]
    trial = prefix + "expanded"
    script = f"press:settings-open;wait:500;focus:{row};press:{row};wait:400"
    output = launch(product, work, trial, script, "light")
    assert "unexpected diagnostics request" not in output
    texts = json.loads((work / (trial + ".json")).read_text())["texts"]
    assert not any("PRIVATE_" in text or "Find Source" in text for text in texts)
    assert texts.count("Open document") == 6 and "Completed · 1–5 s" in texts
    for label in ("Cancelled: tab-closed", "Failed: layout-failed", "Failed: render-failed"):
        assert any(text.startswith(label + " · ") for text in texts), label
    assert ("kind: document-open · outcome: failed · failureCode: render-failed · terminalPhase: preparing-render"
            " · durationBucket: " + failure["attributes"]["durationBucket"]) in texts
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / (trial + "-host.png"), visual_out / "0404-native-preparation.png")
    print("Passed native FIG preparation phases, timing, cancellation and opt-out")
    verify_recovery_preparations(product, work / "recovery", log.relative_to(work), original,
                                 unsupported.read_bytes(), overflow.read_bytes(), visual_out)


def verify_pane_preparations(product, work, original, visual_out, kind):
    fonts = kind == "font-retry"
    prefix = "welcome-diagnostics-fonts-" if fonts else "welcome-diagnostics-pages-"
    phase = "reading" if fonts else "populating-page"
    code = "font-failed" if fonts else "layout-failed"
    title = "Retry fonts" if fonts else "Switch page"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    fixture = work / "PRIVATE_NAME.fig"
    fixture.write_bytes(original)
    started = time.time_ns() // 1_000_000

    def replay(name):
        wait = 11000 if fonts and name == "retry" else 6000
        output = launch(product, work, prefix + name, f"press:open;wait:{wait}")
        marker = "font preparations settled" if fonts else "page preparations settled"
        assert marker in output and "unexpected diagnostics request" not in output
        assert fixture.read_bytes() == original
        log, = work.glob("*/storage-v1/diagnostics.json")
        events = json.loads(log.read_bytes())
        assert len(set(entry["id"] for entry in events)) == len(events)
        for entry in events:
            assert re.fullmatch(r"[a-f0-9-]{36}", entry["id"])
            assert started <= entry["timestamp"] <= time.time_ns() // 1_000_000
        for marker in ("PRIVATE_", "Find Source", "Find Destination", "Unsupported", "Blocked layer"):
            assert marker not in json.dumps(events)
        return events

    events = replay("retry" if fonts else "switch")
    assert preference.read_text() == "false"
    opened, timed, failure, last = events
    check_fig_preparation([opened], "completed", "preparing-render")
    check_fig_preparation([timed], "completed", "preparing-render", kind=kind)
    assert timed["attributes"]["durationBucket"] == ("5s-30s" if fonts else "1s-5s")
    check_fig_preparation([failure], "failed", phase, code, kind=kind)
    if fonts:
        check_fig_preparation([last], "failed", "preparing-render", code, kind=kind)
    else:
        check_fig_preparation([last], "completed", "preparing-render", kind=kind)
    resumed = replay("resume")
    assert preference.read_text() == "true" and resumed[:-1] == events
    check_fig_preparation(resumed[-1:], "cancelled", phase, kind=kind)

    row = "diagnostic-" + failure["id"]
    trial = prefix + "expanded"
    script = f"press:settings-open;wait:500;focus:{row};press:{row};wait:400;scroll:settings-scroll:350;wait:250"
    output = launch(product, work, trial, script, "light")
    assert "unexpected diagnostics request" not in output
    texts = json.loads((work / (trial + ".json")).read_text())["texts"]
    assert not any("PRIVATE_" in text or "Find Source" in text or "Find Destination" in text for text in texts)
    assert texts.count(title) == 4 and ("Completed · 5–30 s" if fonts else "Completed · 1–5 s") in texts
    assert any(text.startswith("Cancelled: tab-closed · ") for text in texts)
    assert sum(text.startswith(f"Failed: {code} · ") for text in texts) == (2 if fonts else 1)
    assert (f"kind: {kind} · outcome: failed · failureCode: {code} · terminalPhase: {phase}"
            " · durationBucket: " + failure["attributes"]["durationBucket"]) in texts
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / (trial + "-host.png"), visual_out / f"0404-native-{kind}.png")
    print(f"Passed native {kind} timing, failure, cancellation and opt-out")


def verify_recovery_preparations(product, work, log_path, valid, layout, overflow, visual_out):
    log = work / log_path
    drafts = log.parent / "drafts"
    drafts.mkdir(parents=True)
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    prefix = "welcome-diagnostics-preparation-recovery-"

    # The native store restores in filename order. Put a valid draft after
    # three different failures, with a fourth invalid record it must skip.
    ids = [json.dumps(["draft", f"PRIVATE_ID_{i}"], separators=(",", ":")) for i in range(5)]
    records = sorted((hashlib.sha256(key.encode()).hexdigest(), key) for key in ids)
    inputs = [b"PRIVATE_INVALID", b"fig-kiwiPRIVATE_BODY", layout, overflow, valid]
    for (filename, key), data in zip(records, inputs):
        record = {"id": key, "name": "PRIVATE_RECOVERY.fig", "bytes": data}
        (drafts / filename).write_bytes(plistlib.dumps(record, fmt=plistlib.FMT_BINARY))

    def replay(name):
        before = {file: file.read_bytes() for file in drafts.iterdir()}
        output = launch(product, work, prefix + name, "wait:9000" if name == "mixed" else "wait:4000")
        assert "unexpected diagnostics request" not in output
        assert ("restored one dirty draft without a destination" in output) == (name != "cancel"), name
        assert "held FIG reply" in output, name
        assert {file: file.read_bytes() for file in drafts.iterdir()} == before
        assert b"PRIVATE_" not in log.read_bytes()
        return json.loads(log.read_bytes())

    def check(entry, outcome, phase="preparing-render", code=None):
        check_fig_preparation([entry], outcome, phase, code, kind="recovery-restore")

    events = replay("mixed")
    decode, rejected, render, restored = events
    check(decode, "failed", "decoding", "decode-failed")
    check(rejected, "failed", "populating-page", "layout-failed")
    check(render, "failed", code="render-failed")
    check(restored, "completed")
    for filename, _ in records[:-1]:
        (drafts / filename).unlink()
    previous = log.read_bytes()
    for name in ("toggle", "disable", "disabled", "enable"):
        replay(name)
        assert preference.read_text() == ("true" if name in ("toggle", "enable") else "false")
        assert log.read_bytes() == previous
    cancelled = replay("cancel")
    assert cancelled[:-1] == events
    check(cancelled[-1], "cancelled")
    timed = replay("timed")
    assert timed[:-1] == cancelled
    check(timed[-1], "completed")
    assert timed[-1]["attributes"]["durationBucket"] == "1s-5s"

    # Inspect the saved history without starting another recovery.
    drafts.rename(work / "saved-drafts")
    row = "diagnostic-" + decode["id"]
    trial = prefix + "expanded"
    script = f"press:settings-open;wait:500;focus:{row};press:{row};wait:400;scroll:settings-scroll:500;wait:250"
    output = launch(product, work, trial, script, "light")
    assert "unexpected diagnostics request" not in output
    texts = json.loads((work / (trial + ".json")).read_text())["texts"]
    assert not any("PRIVATE_" in text or "Find Source" in text for text in texts)
    assert texts.count("Restore recovered document") == 6 and "Completed · 1–5 s" in texts
    for label in ("Cancelled: tab-closed", "Failed: decode-failed", "Failed: layout-failed", "Failed: render-failed"):
        assert any(text.startswith(label + " · ") for text in texts), label
    assert ("kind: recovery-restore · outcome: failed · failureCode: decode-failed · terminalPhase: decoding"
            " · durationBucket: " + decode["attributes"]["durationBucket"]) in texts
    if visual_out:
        shutil.copy(work / (trial + "-host.png"), visual_out / "0404-native-recovery.png")
    print("Passed native recovery phases, timing, cancellation, draft preservation and opt-out")


def check_document_failures(events, expected, started):
    assert len(events) == len(expected) == len({entry["id"] for entry in events}), events
    for entry, (operation, fmt) in zip(events, expected):
        assert re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}", entry["id"])
        assert started <= entry["timestamp"] <= time.time_ns() // 1_000_000
        assert entry == {
            "id": entry["id"], "timestamp": entry["timestamp"],
            "category": "document", "level": "error", "name": "document.operation.failed",
            "attributes": {"operation": operation, "format": fmt, "errorName": "Error",
                           "errorCode": None, "retryable": None},
        }, entry


def verify_document_failures(product, folder, visual_out=None):
    work = folder / "document-diagnostics"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    original = work / "PRIVATE_FILE.SVG"
    original.write_bytes(b"<svg>PRIVATE_CONTENT")
    existing = work / "PRIVATE_EXISTING.svg"
    existing.write_bytes(b"PRIVATE_EXISTING")
    started = time.time_ns() // 1_000_000
    prefix = "welcome-diagnostics-documents-"

    def replay(name):
        output = launch(product, work, prefix + name, "press:open;wait:6000")
        assert "document diagnostics settled" in output and "unexpected diagnostics request" not in output
        assert original.read_bytes() == b"<svg>PRIVATE_CONTENT" and existing.read_bytes() == b"PRIVATE_EXISTING"
        assert not (work / "PRIVATE_ENGINE.svg").exists() and not (work / "PRIVATE_LATE.svg").exists()
        log, = work.glob("*/storage-v1/diagnostics.json")
        # Keep the synthetic rectangle from triggering draft recovery on relaunch.
        drafts = log.parent / "drafts"
        if drafts.exists():
            drafts.rename(work / (name + "-drafts"))
        return json.loads(log.read_bytes())

    failures = [("import", "svg"), ("import", "unknown"), ("import", "unknown"), ("export", "svg")]
    initial = replay("enabled")
    assert preference.read_text() == "false"
    check_document_failures(initial, failures, started)
    resumed = replay("resume")
    assert preference.read_text() == "true" and resumed[:-1] == initial
    check_document_failures(resumed, failures + [("export", "svg")], started)
    assert ET.parse(work / "retry.svg").getroot().tag == "{http://www.w3.org/2000/svg}svg"

    for index in (0, 1, 4):
        trial = prefix + str(index)
        row = "diagnostic-" + resumed[index]["id"]
        script = f"press:settings-open;wait:500;focus:{row};press:{row};wait:400;scroll:settings-scroll:350;wait:250"
        output = launch(product, work, trial, script, "light")
        assert "unexpected diagnostics request" not in output
        texts = json.loads((work / (trial + ".json")).read_text())["texts"]
        assert texts.count("Document operation failed") == 5 and not any("PRIVATE_" in text for text in texts)
        attributes = resumed[index]["attributes"]
        assert f"operation: {attributes['operation']} · format: {attributes['format']} · errorName: Error" in texts
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / (prefix + "4-host.png"), visual_out / "0404-native-documents.png")
    print("Passed native drop and export diagnostics, opt-out, cancellation and retry")


def check_ai_event(event, started, name, level, attributes):
    assert re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}", event["id"])
    assert started <= event["timestamp"] <= time.time_ns() // 1_000_000
    assert event == {
        "id": event["id"], "timestamp": event["timestamp"], "category": "ai",
        "name": name, "level": level, "attributes": attributes,
    }


def check_chat_diagnostics(events, outcomes, started):
    attributes = {
        "failed": {"errorName": "AgentTurnError", "errorCode": None, "message": None, "stack": None},
        "stopped": {},
        "completed": {"finishReason": None},
    }
    assert len(events) == len({event["id"] for event in events}) == len(outcomes)
    for event, outcome in zip(events, outcomes):
        level = "error" if outcome == "failed" else "info"
        check_ai_event(event, started, "chat." + outcome, level, attributes[outcome])


def check_tool_diagnostics(events, started):
    # Commits precede Stop. The six validation exceptions precede completion.
    check_chat_diagnostics([events[3], events[-1]], ["stopped", "completed"], started)
    moves = events[:3] + events[4:-1]
    expected = [
        ("info", None), ("info", None), ("warning", None),
        ("warning", "Error"), ("warning", "TypeError"), ("error", "TypeError"),
        ("error", "RangeError"), ("error", "ReferenceError"), ("warning", "UnknownError"),
    ]
    assert len(moves) == len(expected)
    for event, (level, error) in zip(moves, expected):
        ms = event["attributes"]["durationMs"]
        assert type(ms) is int and ms >= 0
        attributes = {"tool": "move", "durationMs": ms, "mutates": True, "failed": level != "info"}
        if error:
            attributes["errorName"] = error
        assert type(event["attributes"]["mutates"]) is bool and type(event["attributes"]["failed"]) is bool
        check_ai_event(event, started, "tool.completed", level, attributes)


def verify_chat_diagnostics(product, folder, visual_out=None):
    work = folder / "chat-diagnostics"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    started = time.time_ns() // 1_000_000
    prefix = "welcome-diagnostics-chat-"

    def replay(name, outcomes):
        output = launch(product, work, prefix + name, "press:open;wait:6000")
        assert "chat diagnostics settled" in output and "unexpected diagnostics request" not in output
        log, = work.glob("*/storage-v1/diagnostics.json")
        events = json.loads(log.read_bytes())
        check_chat_diagnostics(events, outcomes, started)
        return events

    initial = replay("enabled", ["failed"])
    assert preference.read_text() == "false"
    resumed = replay("resume", ["failed", "stopped", "completed", "failed"])
    assert preference.read_text() == "true" and resumed[:1] == initial
    trial = prefix + "expanded"
    row = "diagnostic-" + resumed[-1]["id"]
    script = f"press:settings-open;wait:500;focus:{row};press:{row};wait:400;scroll:settings-scroll:350;wait:250"
    output = launch(product, work, trial, script, "light")
    assert "unexpected diagnostics request" not in output
    texts = json.loads((work / (trial + ".json")).read_text())["texts"]
    assert texts.count("AI chat failed") == 2 and not any("PRIVATE_" in text for text in texts)
    assert texts.count("AI chat stopped") == texts.count("AI chat completed") == 1
    assert "errorName: AgentTurnError" in texts
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / (trial + "-host.png"), visual_out / "0404-native-chat.png")
    print("Passed native chat failure, Stop and completion diagnostics, opt-out, late replies and retry")

    output = launch(product, work, prefix + "tools", "press:open;wait:8000")
    assert "tool diagnostics settled" in output and "unexpected diagnostics request" not in output
    log, = work.glob("*/storage-v1/diagnostics.json")
    events = json.loads(log.read_bytes())
    assert len({event["id"] for event in events}) == len(events) and events[:4] == resumed
    check_tool_diagnostics(events[4:], started)
    trial = prefix + "tool-fields"
    row = "diagnostic-" + events[6]["id"]
    script = (f"press:settings-open;wait:500;focus:{row};press:{row};wait:400;"
              "scroll:settings-scroll:350;scroll:diagnostics-list:350;wait:250")
    output = launch(product, work, trial, script, "light")
    assert "unexpected diagnostics request" not in output
    texts = json.loads((work / (trial + ".json")).read_text())["texts"]
    assert texts.count("Tool: move") == 2 and texts.count("Tool failed: move") == 7
    assert not any("PRIVATE_" in text for text in texts)
    ms = events[6]["attributes"]["durationMs"]
    assert f"tool: move · durationMs: {ms} · mutates: true · failed: true" in texts
    if visual_out:
        shutil.copy(work / (trial + "-host.png"), visual_out / "0404-native-tools.png")
    print("Passed native move diagnostics, duplicate calls, exceptions, reply undo and restore")


def report_body():
    return {"kind": "problem", "app": "desktop", "version": "0.0.0-exact", "platform": "macos",
            "arch": "arm64" if os.uname().machine == "arm64" else "x64", "browser": "unknown",
            "note": "Example problem"}


def verify_document_report(product, folder, operation, visual_out=None):
    prefix = f"welcome-diagnostics-{operation}-report-"
    fmt = "fig" if operation == "save" else "svg"
    files = {"PRIVATE_LAYER.svg": (b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">'
                                   b'<path id="PRIVATE_CONTENT" fill="#e97922" d="M10 65L50 10L90 65Z"/></svg>')}
    if operation == "import":
        # Put a valid file first so a partial commit would leave a circle.
        files["PRIVATE_PARTIAL.svg"] = (b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">'
                                        b'<circle cx="10" cy="10" r="8"/></svg>')
        files["PRIVATE_BAD.SVG"] = b"<svg>PRIVATE_REJECTED"
    else:
        files[f"PRIVATE_EXISTING.{fmt}"] = b"PRIVATE_DESTINATION"
    recovery, exported = ("retry", "retry.svg") if operation == "export" else ("recover", "before.svg")
    preview = ("press:open;wait:4000;press:commands;wait:400;press:palette-settings;wait:500;"
               "press:settings-report;wait:400;type:report-note:Example problem;wait:400")
    exclude = ";press:report-activity;wait:300"
    cancel = ";press:report-cancel;wait:300"
    retry = ";press:app-settings-done;wait:400;press:save;wait:3500"
    trials = [("included", ""), ("excluded", exclude), (recovery, exclude + cancel + retry)]
    if operation == "save":
        trials.extend([("disabled", ""), ("cancel", cancel)])
    for name, actions in trials:
        trial = prefix + name
        work = folder / trial
        work.mkdir()
        (work / "welcome.done").touch()
        (work / "language.txt").write_text("en")
        if name == "disabled":
            (work / "open-pencil:diagnostics-enabled").write_text("false")
        for filename, data in files.items():
            (work / filename).write_bytes(data)
        started = time.time_ns() // 1_000_000
        output = launch(product, work, trial, preview + actions, "light")
        assert "unexpected diagnostics request" not in output and "document report failed" not in output, trial
        stages = [json.loads(line[6:]) for line in output.splitlines() if line.startswith("stage ")]
        expected = ["before-failure", "after-failure"]
        if name == recovery:
            expected += ["after-cancel", "after-retry" if operation == "export" else "after-redo"]
        assert [row["stage"] for row in stages] == expected, stages
        before = stages[0]
        assert before["nodes"] == "4" and before["dirty"] == "true" and before["revision"] == "1", before
        for row in stages:
            revision = "3" if row["stage"] == "after-redo" else "1"
            assert row == dict(before, stage=row["stage"], revision=revision), row
        assert all((work / filename).read_bytes() == data for filename, data in files.items())
        if operation == "save":
            copies = {path.name for path in work.glob("*.fig")} - {"PRIVATE_EXISTING.fig"}
            assert copies == ({"closed.fig"} if name == recovery else set()), copies
        probe = json.loads((work / (trial + ".json")).read_text())
        previews = [json.loads(text) for text in probe["texts"] if text.startswith("{")]
        if name in ("included", "excluded", "disabled"):
            assert probe["dialogs_open"] == 2
            assert not any("PRIVATE_" in text for text in probe["texts"])
        else:
            assert not previews and not any("Example problem" in text for text in probe["texts"])
        logs = list(work.glob("*/storage-v1/diagnostics.json"))
        if name == "disabled":
            assert not logs and previews == [report_body()], trial
            continue
        assert len(logs) == 1, trial
        log, = logs
        assert b"PRIVATE_" not in log.read_bytes() and b"Example problem" not in log.read_bytes()
        events = json.loads(log.read_bytes())
        check_document_failures(events, [(operation, fmt)], started)
        if name == "cancel":
            assert probe["dialogs_open"] == 1 and probe["focused_test_id"] == "settings-report", trial
            continue
        if name == recovery:
            assert "document report saved" in output and probe["dialogs_open"] == 0
            artwork = (work / exported).read_bytes()
            path, = ET.fromstring(artwork).iter("{http://www.w3.org/2000/svg}path")
            assert path.get("d") == "M0 55L40 0L80 55L0 55Z" and path.get("fill") == "#E97922"
            result = launch(product, work, prefix + "reopen", "press:open;wait:4000")
            assert "document report reopened" in result and "unexpected diagnostics request" not in result
            assert (work / "reopened.svg").read_bytes() == artwork
            reopened = json.loads(log.read_bytes())
            preparation = check_fig_preparation(reopened, "completed", "preparing-render")
            assert reopened == events + [preparation]
            assert all((work / filename).read_bytes() == data for filename, data in files.items())
            continue
        body = report_body()
        if name == "included":
            event, = events
            timestamp = datetime.fromtimestamp(event["timestamp"] / 1000, timezone.utc)
            body["steps"] = [{"timestamp": timestamp.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                              "name": event["name"], "level": event["level"], "category": event["category"],
                              "attributes": event["attributes"]}]
            if visual_out:
                visual_out.mkdir(parents=True, exist_ok=True)
                shutil.copy(work / (trial + "-host.png"), visual_out / f"0404-native-{operation}-report.png")
        assert previews == [body], previews
    print(f"Passed native {operation} report privacy, exclusion, cancellation, recovery and FIG reopen")


def reference_open_report(events, include):
    build = {key: value for key, value in report_body().items() if key not in ("kind", "note")}
    return json.loads(subprocess.check_output([runtime(), "-e", """
      import { diagnostics } from './src/app/diagnostics/recorder.ts';
      import { recordPreparationOutcome } from './src/app/diagnostics/events/preparation.ts';
      import { recordDocumentFailure } from './src/app/diagnostics/events/document.ts';
      import { buildReport } from './src/app/reports/build.ts';
      const [events, build, include] = JSON.parse(process.argv.at(-1));
      const duration = { 'under-100ms': 50, '100ms-1s': 500, '1s-5s': 2000,
        '5s-30s': 10000, 'over-30s': 35000 };
      for (const event of events) {
        if (event.name === 'editor.preparation.finished') {
          recordPreparationOutcome({ kind: 'document-open', outcome: 'failed',
            cancellationReason: null, failureCode: 'decode-failed', terminalPhase: 'decoding',
            durationMs: duration[event.attributes.durationBucket], subject: 'PRIVATE_NAME.fig' });
        } else {
          recordDocumentFailure({ operation: 'open', format: 'fig', errorName: 'Error',
            errorCode: null, retryable: null, message: 'PRIVATE_BODY' });
        }
      }
      const activity = diagnostics.recent().map(event => {
        const actual = events.find(({ name }) => name === event.name);
        const expected = { ...event, id: actual.id, timestamp: actual.timestamp };
        const { name, category, level, attributes } = actual;
        if (JSON.stringify([name, category, level]) !== JSON.stringify([expected.name, expected.category, expected.level]) ||
            JSON.stringify(Object.entries(attributes).sort()) !== JSON.stringify(Object.entries(expected.attributes).sort()))
          throw Error('Native activity does not match the pinned recorder');
        return expected;
      });
      if (activity.length !== 2) throw Error('Missing pinned failed-open events');
      console.log(JSON.stringify(buildReport({ exceptions: null, note: 'Example problem', email: '',
        activity: include ? activity : null, attachments: [] }, { build, installId: null })));
    """, json.dumps([events, build, include])], cwd=SOURCE))


def check_failed_open_report(log, previews, expected):
    assert b"PRIVATE_" not in log and b"Example problem" not in log, "Private content in the local log"
    assert "PRIVATE_" not in json.dumps(previews), "Private content in the report preview"
    assert previews == [expected], "Failed-open preview differs from the pinned builder"


def check_failed_open_sink(output):
    assert "unexpected diagnostics request" not in output, "The native request sink was not silent"


def verify_failed_open_report(product, folder, visual_out=None):
    prefix = "welcome-diagnostics-open-report-"
    preview = (";press:commands;wait:400;press:palette-settings;wait:500;"
               "press:settings-report;wait:400;type:report-note:Example problem;wait:400")
    exclude = ";press:report-activity;wait:300"
    cancel = ";press:report-cancel;wait:300"
    recover = ";press:app-settings-done;wait:400;press:save;wait:4500"
    for name, actions in [
        ("included", preview), ("excluded", preview + exclude), ("cancel", preview + cancel),
        ("recover", preview + exclude + cancel + recover),
        ("lost-draft", ""), ("lost-selection", ""), ("stray-request", ""),
    ]:
        trial = prefix + name
        work = folder / trial
        work.mkdir()
        (work / "welcome.done").touch()
        (work / "language.txt").write_text("en")
        (work / "PRIVATE_NAME.fig").write_bytes(b"PRIVATE_BODY")
        (work / "PRIVATE_LAYER.svg").write_bytes(
            b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">'
            b'<path id="PRIVATE_CONTENT" fill="#e97922" d="M10 65L50 10L90 65Z"/></svg>')
        started = time.time_ns() // 1_000_000
        capture = name == "included" and visual_out is not None
        output = launch(product, work, trial, "press:open;wait:6500" + actions,
                        environment={"OPEN_REPORT_CAPTURE": "1"} if capture else None)
        if name == "lost-draft":
            assert "open report failed" in output and "Changed open-report draft" in output, output
            assert "after-failure" not in output, output
            check_failed_open_sink(output)
            print("PASS native failed-open fault control: lost-draft")
            continue
        assert "open report failed" not in output, output
        if name != "stray-request":
            check_failed_open_sink(output)
        stages = [json.loads(line[6:]) for line in output.splitlines() if line.startswith("stage ")]
        expected_stages = ["before-failure", "after-failure"]
        if actions:
            expected_stages.append("report-opened")
        if name == "recover":
            expected_stages += ["after-cancel", "after-redo"]
        assert [row["stage"] for row in stages] == expected_stages, stages
        before = stages[0]
        assert (before["nodes"], before["dirty"], before["revision"], before["undo"], before["redo"]) == (
            "4", "true", "3", "Drop files", "Create rectangle"), before
        assert before["children"] == before["selection"] and before["selection"], before
        for row in stages:
            revision = "5" if row["stage"] == "after-redo" else "3"
            expected_row = dict(before, stage=row["stage"], revision=revision)
            if name == "lost-selection" and row["stage"] == "after-failure":
                assert row == dict(expected_row, selection=""), row
                expect_open_report_fault(name, "Failed-open editor state changed",
                                         lambda: check_failed_open_state(row, expected_row))
            else:
                check_failed_open_state(row, expected_row)
        if name == "lost-selection":
            continue
        if name == "stray-request":
            expect_open_report_fault(name, "The native request sink was not silent",
                                     lambda: check_failed_open_sink(output))
            continue
        assert [path.name for path in work.glob("*.fig")] == ["PRIVATE_NAME.fig"]
        assert (work / "PRIVATE_NAME.fig").read_bytes() == b"PRIVATE_BODY"
        log, = work.glob("*/storage-v1/diagnostics.json")
        raw = log.read_bytes()
        events = json.loads(raw)
        assert len(events) == 2, events
        prep = check_fig_preparation(events, "failed", "decoding", "decode-failed")
        assert re.fullmatch(r"[a-f0-9-]{36}", prep["id"])
        assert started <= prep["timestamp"] <= time.time_ns() // 1_000_000
        assert len({event["id"] for event in events}) == 2
        check_document_failures([event for event in events if event != prep], [("open", "fig")], started)
        probe = json.loads((work / (trial + ".json")).read_text())
        previews = [json.loads(value) for value in probe["texts"] if value.startswith("{")]
        expected = reference_open_report(events, name == "included") if name in ("included", "excluded") else None
        if expected is not None:
            assert probe["dialogs_open"] == 2 and (("steps" in expected) == (name == "included"))
            check_failed_open_report(raw, previews, expected)
        else:
            assert b"PRIVATE_" not in raw and b"Example problem" not in raw and not previews
            assert not any("Example problem" in value for value in probe["texts"])
        if name == "included":
            missing = dict(previews[0], steps=previews[0]["steps"][:-1])
            expect_open_report_fault("missing-activity", "Failed-open preview differs from the pinned builder",
                                     lambda: check_failed_open_report(raw, [missing], expected))
            private = json.dumps([events[0] | {"attributes": events[0]["attributes"] | {"message": "PRIVATE_BODY"}},
                                  events[1]]).encode()
            expect_open_report_fault("private-activity", "Private content in the local log",
                                     lambda: check_failed_open_report(private, previews, expected))
            if capture:
                visual_out.mkdir(parents=True, exist_ok=True)
                shutil.copy(work / "open-report-window.png", visual_out / "0404-native-open-report.png")
        elif name == "cancel":
            assert probe["dialogs_open"] == 1 and probe["focused_test_id"] == "settings-report", probe
        elif name == "recover":
            assert probe["dialogs_open"] == 0 and "open report ready to recover" in output, output
            artwork = (work / "before.svg").read_bytes()
            path, = ET.fromstring(artwork).iter("{http://www.w3.org/2000/svg}path")
            assert path.get("d") == "M0 55L40 0L80 55L0 55Z" and path.get("fill") == "#E97922"
            result = launch(product, work, prefix + "relaunch", "wait:6500")
            check_failed_open_sink(result)
            assert "open report recovered" in result, result
            assert (work / "reopened.svg").read_bytes() == artwork
            reopened = json.loads(log.read_bytes())
            assert reopened == events + [check_fig_preparation(
                reopened[2:], "completed", "preparing-render", kind="recovery-restore")]
    print("Passed native failed FIG open, private report, draft recovery and silent sink")


def check_failed_open_state(actual, expected):
    assert actual == expected, "Failed-open editor state changed"


def expect_open_report_fault(name, message, check):
    try:
        check()
    except AssertionError as error:
        assert str(error) == message, error
    else:
        raise AssertionError(f"Accepted open-report fault: {name}")
    print(f"PASS native failed-open fault control: {name}")


def verify_report_preview(product, folder, visual_out=None):
    work = folder / "report"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    show = "press:settings-open;wait:500"
    begin = ";press:settings-report;wait:400"
    note = ";type:report-note:  Example problem  ;wait:400"
    email = "reply+local@example.org"
    address = ";type:report-email:  " + email + "  ;wait:400"
    malformed = ";type:report-email:reply@example;wait:400"
    longest = "a" * 242 + "@example.org"
    toggle = ";press:report-activity;wait:300"
    cancel = ";press:report-cancel;wait:300"
    clear = ";press:settings-clear-diagnostics;wait:300;press:confirm-diagnostics;wait:600"
    body = report_body()

    def replay(name, actions, *, seed=False, closed=False, invalid=False, activity=True):
        trial = "welcome-diagnostics-report-" + name
        script = ("press:open;wait:1800;" if seed else "") + show + actions
        output = launch(product, work, trial, script, "light")
        assert "unexpected diagnostics request" not in output, trial
        assert ("report events ready" in output) == seed, trial
        probe = json.loads((work / (trial + ".json")).read_text())
        assert probe["dialogs_open"] == (1 if closed else 2), trial
        if closed:
            assert probe["focused_test_id"] == "settings-report", trial
        texts = probe["texts"]
        if not closed:
            assert "Email (optional)" in texts, trial
            assert ("Only if you want us to follow up." in texts) != invalid, trial
            assert ("Enter an email address, or leave it empty." in texts) == invalid, trial
        for path in work.glob("*/storage-v1/*"):
            if path.is_file():
                data = path.read_bytes()
                assert b"@example" not in data and b"Example problem" not in data, (trial, path.name)
        if name in ("blank", "discard"):
            assert probe["focused_test_id"] == "report-note", trial
        if closed or name in ("blank", "discard"):
            assert not any("Example problem" in text for text in texts), trial
            assert not any("@example" in text for text in texts), trial
        assert ("✓  Include recent activity" in texts) == activity, trial
        assert not any("PRIVATE_" in text for text in texts), trial
        previews = [json.loads(text) for text in texts if text.startswith("{")]
        assert len(previews) <= 1, trial
        return previews[0] if previews else None

    assert replay("blank", begin) is None
    assert replay("contact-only", begin + address) is None
    assert replay("whitespace", begin + note + ";type:report-email:   ;wait:400") == body
    assert replay("malformed", begin + note + address + malformed, invalid=True) is None
    assert replay("too-long", begin + note + ";type:report-email:a" + longest + ";wait:400") is None
    assert replay("maximum", begin + note + ";type:report-email:" + longest + ";wait:400") == {**body, "email": longest}
    assert replay("erase", begin + note + address + ";type:report-email:;wait:400") == body
    preview = replay("snapshot", begin + note + malformed + address + toggle + toggle, seed=True)
    log, = work.glob("*/storage-v1/diagnostics.json")
    stored = json.loads(log.read_bytes())
    # 51 window events, a different window's event and a same-window event after open.
    assert len(stored) == 53 and [event["name"] for event in stored[-2:]] == ["chat.failed", "chat.stopped"]
    steps = []
    for event in stored[1:51]:
        timestamp = datetime.fromtimestamp(event["timestamp"] / 1000, timezone.utc)
        steps.append({"timestamp": timestamp.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                      "level": "error", "category": "runtime", "name": "runtime.error",
                      "attributes": {"source": event["attributes"]["source"]}})
    assert preview == {**body, "email": email, "steps": steps}, "report snapshot or privacy"
    assert replay("relaunch", begin + note) == body
    assert json.loads(log.read_bytes()) == stored
    assert replay("excluded", begin + note + toggle, seed=True, activity=False) == body
    assert replay("excluded-contact", begin + address + note + toggle, seed=True, activity=False) == {**body, "email": email}
    assert replay("cancel", begin + note + address + toggle + cancel, closed=True) is None
    escape = ";key:\x1b:53;wait:400"
    assert replay("escape", begin + note + address + escape, closed=True) is None
    assert replay("escape-reset", begin + note + malformed + escape + begin + note) == body
    assert replay("discard", begin + note + address + cancel + begin) is None
    reopened = replay("restore", begin + note + address + toggle + cancel + begin + note, seed=True)
    assert len(reopened["steps"]) == 50 and "email" not in reopened
    assert replay("clear", begin + note + address + cancel + clear + begin + note, seed=True) == body
    assert not log.exists()
    assert replay("cleared-relaunch", begin + note) == body
    assert not log.exists()
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / "welcome-diagnostics-report-snapshot-host.png", visual_out / "0404-native-report.png")
    print("Passed native report snapshot, privacy, exclusion, cancellation, clear, relaunch and silent sink")


def verify_diagnostics(product, folder, visual_out=None):
    verify_failed_open_report(product, folder, visual_out)
    verify_report_preview(product, folder, visual_out)
    verify_document_report(product, folder, "import", visual_out)
    verify_document_report(product, folder, "save", visual_out)
    verify_document_report(product, folder, "export", visual_out)
    verify_chat_diagnostics(product, folder, visual_out)
    verify_document_failures(product, folder, visual_out)
    verify_fig_preparations(product, folder, visual_out)
    verify_runtime_diagnostics(product, folder, visual_out)
    work = folder / "diagnostics"
    work.mkdir()
    (work / "welcome.done").touch()
    (work / "language.txt").write_text("en")
    preference = work / "open-pencil:diagnostics-enabled"
    fixture = work / "PRIVATE_NAME.fig"
    fixture.write_bytes(b"PRIVATE_BODY")
    events = []
    previous = None

    viewports = {}

    def summary(expected):
        compact = json.dumps(expected, ensure_ascii=False, separators=(",", ":"))
        kb = (len(compact.encode("utf-16-le")) + 2047) // 2048
        return f"{len(expected)} events · {kb} KB"

    def settings(trial, script, expected, *, dialogs=1, focus=None):
        output = launch(product, work, trial, script, "light", environment={"TZ": "UTC"})
        if "fields viewport " in output:
            viewports[trial] = list(map(float, output.split("fields viewport ", 1)[1].splitlines()[0].split()))
        assert "unexpected diagnostics request" not in output, trial
        report = json.loads((work / (trial + ".json")).read_text())
        assert report["dialogs_open"] == dialogs, trial
        if focus:
            assert report["focused_test_id"] == focus, (trial, report["focused_test_id"])
        texts = report["texts"]
        assert not any("PRIVATE_" in text or "𐐀" in text or "検" in text for text in texts), trial
        summaries = [text for text in texts if "events ·" in text or "événements ·" in text]
        assert summaries == ([expected] if expected else []), (trial, summaries)
        return texts

    for name, change, enabled, saved in [
        ("default", False, True, None),
        ("disable", True, False, "false"),
        ("relaunch", False, False, "false"),
        ("refused", True, False, "false"),
        ("enable", True, True, "true"),
        ("restored", False, True, "true"),
        ("recorded", False, True, "true"),
    ]:
        trial = "welcome-diagnostics-" + name
        script = "press:settings-open;wait:500"
        if change:
            script += ";press:settings-diagnostics;wait:400"
        texts = settings(trial, script, summary(events))
        assert texts.count("Document operation failed") == texts.count("Open document") == len(events) // 2, trial
        assert "Keep recent technical events on this device." in texts, trial
        assert [text for text in texts if "Local diagnostics" in text] == [
            "✓  Local diagnostics" if enabled else "Local diagnostics"
        ], trial
        assert ("Could not save this setting on this device." in texts) == (name == "refused"), trial
        # Probe texts include the heading of the closed confirmation dialog.
        assert texts.count("Clear diagnostics") == 2, trial
        assert "Diagnostics retention" in texts and "✓  Online fonts" not in texts, trial
        assert (preference.read_text() if preference.exists() else None) == saved, trial
        if name not in ("default", "relaunch", "restored"):
            continue

        trial += "-open"
        started = time.time_ns() // 1_000_000
        output = launch(product, work, trial, "press:open;wait:3000", "light")
        assert "unexpected diagnostics request" not in output, trial
        assert "Invalid FIG chunks" in output and fixture.read_bytes() == b"PRIVATE_BODY", trial
        logs = list(work.glob("*/storage-v1/diagnostics.json"))
        assert len(logs) == 1, f"{trial}: expected one local diagnostics log"
        stored = logs[0].read_bytes()
        if enabled:
            added = json.loads(stored)[len(events):]
            assert len(added) == 2
            check_fig_preparation(added, "failed", "decoding", "decode-failed")
            entry, = [event for event in added if event["name"] == "document.operation.failed"]
            assert entry == {
                "id": entry["id"], "timestamp": entry["timestamp"],
                "category": "document", "level": "error", "name": "document.operation.failed",
                "attributes": {"operation": "open", "format": "fig", "errorName": "Error",
                               "errorCode": None, "retryable": None},
            }
            for entry in added:
                assert re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}", entry["id"])
                assert all(event["id"] != entry["id"] for event in events)
                assert started <= entry["timestamp"] <= time.time_ns() // 1_000_000
                events.append(entry)
        else:
            assert stored == previous, f"{trial}: log changed during opt-out"
        assert json.loads(stored) == events, f"{trial}: unexpected diagnostics fields or count"
        previous = stored

    # FigJam uses the same engine path but must not produce a FIG event.
    fixture.with_suffix(".jam").write_bytes(fixture.read_bytes())
    output = launch(product, work, "welcome-diagnostics-jam", "press:open;wait:3000")
    assert "unexpected diagnostics request" not in output
    assert "Invalid FIG chunks" in output and logs[0].read_bytes() == previous, "FigJam failure"

    subprocess.run([runtime(), "-e", """
      import { SceneGraph } from "@open-pencil/scene-graph";
      import { figFormat } from "@open-pencil/core/io";
      const graph = new SceneGraph();
      graph.updateNode(graph.getPages()[0].id, { name: "Retry page" });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    """, fixture], cwd=SOURCE, check=True)
    output = launch(product, work, "welcome-diagnostics-success", "press:open;wait:3000")
    assert "unexpected diagnostics request" not in output
    assert "editor-status Retry page" in output
    stored = json.loads(logs[0].read_bytes())
    assert stored[:-1] == events
    check_fig_preparation(stored[-1:], "completed", "preparing-render")

    events = [event for event in events if event["name"] == "document.operation.failed"]
    # The two events use 497 UTF-16 units, the sessionId field adds 15
    # and its value adds 512. Cross the 1024 boundary by one unit.
    events[0]["sessionId"] = "/𐐀" * 170 + "ab"
    for name, expected in [
        ("boundary", "2 events · 1 KB"),
        ("larger", "2 événements · 2 Ko"),
        ("malformed", None),
    ]:
        script = "press:settings-open;wait:500"
        if name == "larger":
            events[0]["sessionId"] += "x"
            script += f";press:diagnostic-{events[-1]['id']};wait:250;select:settings-language:fr;wait:500"
        data = b"{" if name == "malformed" else json.dumps(events, indent=2).encode()
        logs[0].write_bytes(data)
        trial = "welcome-diagnostics-" + name
        texts = settings(trial, script, expected)
        if name == "larger":
            assert texts.count("Échec de l’opération sur le document") == 2, trial
            assert "operation: open · format: fig · errorName: Error" in texts, trial
        if name in ("larger", "malformed"):
            # The retention section keeps the disabled Clear visible even without stats.
            assert texts.count("Effacer les diagnostics") == 2, trial
        assert logs[0].read_bytes() == data, trial

    log = logs[0]
    open_failure = events[1].copy()
    (work / "language.txt").write_text("en")
    # UUID parsing can accept a NUL-terminated prefix. Never forward the suffix.
    invalid_id = open_failure["id"] + "\0|PRIVATE_ID\nextra"
    log.write_text(json.dumps([dict(open_failure, id=invalid_id)]))
    texts = settings("welcome-diagnostics-invalid-id", "press:settings-open;wait:500", "1 events · 1 KB")
    assert "Document operation failed" not in texts
    # Same timestamp: IndexedDB returns the higher primary key first.
    events.sort(key=lambda event: event["id"], reverse=True)
    events[0]["timestamp"] = events[1]["timestamp"]
    events[0]["attributes"] = dict(events[0]["attributes"], operation="save", errorName="QuotaExceededError",
                                   errorCode="22", retryable=False, message="PRIVATE_MESSAGE", stack="PRIVATE_STACK")
    retained = json.dumps(events, indent=2).encode()
    log.write_bytes(retained)
    sibling = log.with_name("unrelated")
    sibling.write_bytes(b"other storage record")
    original = fixture.read_bytes()
    show = "press:settings-open;wait:500"
    ask = ";press:settings-clear-diagnostics;wait:300"
    confirm = ";press:confirm-diagnostics;wait:500"
    try_empty = ";focus:settings-clear-diagnostics;wait:200;key:\r:36;wait:300"
    failed = "Could not clear diagnostics. Try again."
    cleared = "Diagnostics cleared."
    first = "diagnostic-" + events[0]["id"]
    expand = f";focus:{first};wait:200;press:{first};wait:300"
    fields = "operation: save · format: fig · errorName: QuotaExceededError · errorCode: 22 · retryable: false"

    def check_rows(texts, *, removed=False, expanded=True):
        assert texts.count("Document operation failed") == (0 if removed else 2)
        assert [t for t in texts if t in ("QuotaExceededError", "Error")] == (
            [] if removed else ["QuotaExceededError", "Error"])
        assert [t for t in texts if t.startswith("operation:")] == ([fields] if expanded and not removed else [])

    check_rows(settings("welcome-diagnostics-expanded", show + expand, "2 events · 2 KB", focus=first))
    check_rows(settings("welcome-diagnostics-collapsed", show + expand + f";press:{first};wait:300",
                        "2 events · 2 KB", focus=first), expanded=False)
    check_rows(settings("welcome-diagnostics-reopened", show + expand + ";press:app-settings-done;wait:400;" + show,
                        "2 events · 2 KB"), expanded=False)

    def check_clear(name, script, *, removed=False, enabled=False, prompt=False, message=None):
        trial = "welcome-diagnostics-" + name
        inspect = expand if log.exists() else ""
        texts = settings(trial, show + inspect + script, "0 events · 1 KB" if removed else "2 events · 2 KB",
                         dialogs=2 if prompt else 1,
                         focus="cancel-diagnostics" if prompt else "settings-clear-diagnostics")
        check_rows(texts, removed=removed)
        if prompt:
            assert {"Cancel", "Clear", "This removes locally stored diagnostic events from this device."} <= set(texts)
        assert [text for text in texts if text in (failed, cleared)] == ([message] if message else []), trial
        assert ("✓  Local diagnostics" if enabled else "Local diagnostics") in texts, trial
        assert preference.read_text() == ("true" if enabled else "false"), trial
        assert (not log.exists() if removed else log.read_bytes() == retained), trial
        assert sibling.read_bytes() == b"other storage record" and fixture.read_bytes() == original, trial

    check_clear("prompt", ";press:settings-diagnostics;wait:300" + ask, prompt=True)
    check_clear("cancel", ask + ";press:cancel-diagnostics;wait:300")
    check_clear("escape", ask + ";key:\x1b:53;wait:300")
    permissions = log.parent.stat().st_mode
    try:
        log.parent.chmod(0o500)
        check_clear("failed", ask + confirm, message=failed)
        check_clear("retry", ask + confirm + ask, message=failed, prompt=True)
    finally:
        log.parent.chmod(permissions)
    check_clear("cleared", ask + confirm, removed=True, message=cleared)
    check_clear("empty", try_empty, removed=True)
    log.write_bytes(retained)
    check_clear("cleared-enabled", ";press:settings-diagnostics;wait:300" + ask + confirm,
                removed=True, enabled=True, message=cleared)
    check_clear("empty-enabled", try_empty, removed=True, enabled=True)

    # Reverse insertion order and primary keys relative to timestamps, as on web.
    seeded = [dict(open_failure, timestamp=i * 1000, id=open_failure["id"][:-3] + f"{103-i:03}",
                   sessionId="検" * (1021 if i == 53 else 17)) for i in range(1, 103)]
    seeded[-21]["attributes"] = dict(events[0]["attributes"], errorName="PRIVATE_ERROR", errorCode="PRIVATE_CODE")
    older_fields = "operation: save · format: fig · errorName: Error · retryable: false"
    row21 = "diagnostic-" + seeded[-21]["id"]
    row41 = "diagnostic-" + seeded[-41]["id"]
    more = ";scroll:settings-scroll:300;wait:200;focus:diagnostics-more;wait:150;press:diagnostics-more;wait:400"
    inspect_older = more + f";press:{row21};wait:300"
    log.write_text(json.dumps(seeded[::-1]))
    limit = log.parent / "preferences/diagnostics-retention"
    choose = ";select:settings-diagnostics-retention:"
    custom = choose + "custom;wait:250"
    edit = ";type:retention-input:"
    enter = ";wait:150;submit:retention-input"
    invalid = "Enter a whole number from 50 to 20000."
    refused = "Could not save this setting on this device."
    overflow = "Older events could not be removed."

    def retention(name, script, saved, expected, *, error=None, focus=None, enabled=False, draft=None,
                  shown=20, expanded=False):
        trial = "welcome-diagnostics-retention-" + name
        texts = settings(trial, show + script + ";wait:500", summary(expected), focus=focus)
        assert texts.count("Open document") == (1 if name == "appended" else 0), trial
        assert texts.count("Document operation failed") + texts.count("Open document") == shown, trial
        assert ("Show more" in texts) == (shown < len(expected)), trial
        progress = [t for t in texts if re.fullmatch(r"\d+ of \d+", t)]
        assert progress == ([f"{shown} of {len(expected)}"] if shown < len(expected) else []), trial
        assert [t for t in texts if t.startswith("operation:")] == ([older_fields] if expanded else []), trial
        if name != "appended":
            clocks = [re.sub(r"\s+", " ", t) for t in texts if re.match(r"^\d+:\d\d:\d\d", t)]
            seconds = range(102, 102 - shown, -1)
            assert clocks == [time.strftime("%I:%M:%S %p", time.gmtime(i)) for i in seconds], (trial, clocks)
        assert [t for t in texts if t in (invalid, refused, overflow, failed)] == ([error] if error else []), trial
        assert ("Retry" in texts) == (error == overflow), trial
        selected = texts[texts.index("Diagnostics retention") + 1]
        if draft is not None or saved not in ("100", "500", "1000"):
            # The native probe omits empty field text.
            value = saved if draft is None else draft
            assert selected == "custom", trial
            assert texts[texts.index("Custom…") + 1:texts.index("Apply")] == ([value] if value else []), trial
        else:
            assert selected == saved, trial
        assert ("✓  Local diagnostics" if enabled else "Local diagnostics") in texts, trial
        assert preference.read_text() == ("true" if enabled else "false"), trial
        assert (limit.read_text() if limit.exists() else None) == saved, trial
        assert json.loads(log.read_bytes()) == expected, trial
        assert sibling.read_bytes() == b"other storage record" and fixture.read_bytes() == original, trial

    retention("default", ";press:settings-diagnostics" + custom, None, seeded[::-1], focus="retention-input", draft="500")
    retention("preset", choose + "1000", "1000", seeded[::-1])
    kept = seeded[-100:]
    retention("lower", choose + "100", "100", kept)
    retention("reset", custom + edit + "50;press:retention-reset", "500", kept)
    retention("restore", choose + "100", "100", kept)
    for index, value in enumerate(["49", "20001", "50.5", "0x32", ""]):
        retention(f"invalid-{index}", custom + edit + value + enter, "100", kept, error=invalid, draft=value)
    retention("tab", custom + edit + "50;tab", "100", kept, focus="retention-apply", draft="50")
    # An unreadable log cannot supply a count. Keep Retry across launches
    # without enabling Clear or overwriting the malformed bytes.
    log.write_bytes(b"{")
    for name, action in [("save", choose + "1000"), ("relaunch", try_empty), ("retry", ";press:retention-retry")]:
        texts = settings("welcome-diagnostics-unreadable-" + name, show + action + ";wait:500", None)
        assert overflow in texts and "Retry" in texts, name
        assert limit.read_text() == "1000" and log.read_bytes() == b"{", name
    log.write_text(json.dumps(kept))
    retention("maximum", custom + edit + "20000;press:retention-apply", "20000", kept)
    before = log.read_bytes()
    lower = ";focus:retention-input" + edit + "50" + enter
    try:
        limit.parent.chmod(0o500)
        retention("refused", lower, "20000", kept, error=refused)
        assert log.read_bytes() == before
    finally:
        limit.parent.chmod(0o700)
    try:
        log.parent.chmod(0o500)
        retention("overflow", lower + ";wait:500" + more, "50", kept, error=overflow, shown=40, focus=row21)
        assert log.read_bytes() == before
    finally:
        log.parent.chmod(permissions)
    retention("interrupted", "", "50", kept, error=overflow)
    retention("retry", inspect_older + ";press:retention-retry", "50", seeded[-50:], shown=40, expanded=True)
    retention("relaunch", ";focus:retention-input", "50", seeded[-50:], focus="retention-input")
    retention("older", inspect_older, "50", seeded[-50:], shown=40, expanded=True, focus=row21)
    retention("last", inspect_older + more, "50", seeded[-50:], shown=50, expanded=True, focus=row41)
    retention("reopen", inspect_older + ";press:app-settings-done;wait:400;" + show, "50", seeded[-50:])
    retention("cancel", inspect_older + ask + ";press:cancel-diagnostics", "50", seeded[-50:],
              shown=40, expanded=True, focus="settings-clear-diagnostics")
    before = log.read_bytes()
    try:
        log.parent.chmod(0o500)
        retention("failed", inspect_older + ask + confirm + more, "50", seeded[-50:],
                  error=failed, shown=50, expanded=True, focus=row41)
        assert log.read_bytes() == before
    finally:
        log.parent.chmod(permissions)
    french = settings("welcome-diagnostics-french", show + inspect_older + ";select:settings-language:fr;wait:500",
                      summary(seeded[-50:]).replace("events", "événements").replace("KB", "Ko"))
    assert french.count("Échec de l’opération sur le document") == 40
    assert {"Afficher plus", "40 sur 50", older_fields} <= set(french)
    (work / "language.txt").write_text("en")
    retention("enable", ";press:settings-diagnostics", "50", seeded[-50:], enabled=True)
    fixture.write_bytes(b"PRIVATE_BODY")
    try:
        output = launch(product, work, "welcome-diagnostics-retention-open", "press:open;wait:3000")
        assert "unexpected diagnostics request" not in output and "Invalid FIG chunks" in output
        assert fixture.read_bytes() == b"PRIVATE_BODY"
    finally:
        fixture.write_bytes(original)
    appended = json.loads(log.read_bytes())[-2:]
    check_fig_preparation(appended, "failed", "decoding", "decode-failed")
    assert all(event["timestamp"] > seeded[-1]["timestamp"] for event in appended)
    retention("appended", "", "50", seeded[-48:] + appended, enabled=True)
    texts = settings("welcome-diagnostics-refill", show + inspect_older + ask + confirm + ";wait:1500",
                     "21 events · 6 KB", focus="settings-clear-diagnostics")
    assert len(json.loads(log.read_bytes())) == 21
    assert texts.count("Document operation failed") == 20 and {"20 of 21", "Show more"} <= set(texts)
    assert not any(t.startswith("operation:") for t in texts)
    assert preference.read_text() == "true" and limit.read_text() == "50"
    assert sibling.read_bytes() == b"other storage record" and fixture.read_bytes() == original

    # Use the same 24 cycles as the reference and web workspace, with native UUIDs.
    mixed, long_event = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", """
      import { mixedEvents, longEvent } from "./tools/diagnostics/workspace.mjs";
      console.log(JSON.stringify([mixedEvents, longEvent]));
    """], cwd=ROOT))
    for index, event in enumerate(mixed, 1):
        event["id"] = f"00000000-0000-0000-0000-{index:012}"
    mixed[-2]["attributes"].update(message="PRIVATE_MESSAGE", stack="PRIVATE_STACK", prompt="PRIVATE_PROMPT")
    mixed[-2]["sessionId"] = "PRIVATE_SESSION"
    mixed[-6]["attributes"]["tool"] = "PRIVATE_TOOL"
    limit.write_text("100")
    before = json.dumps(mixed).encode()
    log.write_bytes(before)
    newest = mixed[::-1]
    issues = [event for event in newest if event["level"] in ("warning", "error")]
    warnings = [event for event in issues if event["category"] == "ai"]
    renderer = [event for event in newest if event["category"] == "renderer"]
    problems = ";focus:diagnostics-problems;press:diagnostics-problems;wait:300"
    ai = ";focus:diagnostics-category;select:diagnostics-category:ai;wait:350"
    debug = ";select:diagnostics-category:renderer;wait:350"
    expand_error = f";press:diagnostic-{newest[0]['id']};wait:300"
    expand_tool = f";press:diagnostic-{warnings[0]['id']};wait:300"
    tool_fields = "tool: get_selection · durationMs: 12 · mutates: false · failed: true"

    def filtered(name, actions, matches, shown, *, focus=None, expected=mixed, error=None):
        trial = "welcome-diagnostics-filter-" + name
        texts = settings(trial, show + actions, summary(expected), focus=focus)
        clocks = [re.sub(r"\s+", " ", t) for t in texts if re.match(r"^\d+:\d\d:\d\d", t)]
        assert clocks == [time.strftime("%I:%M:%S %p", time.gmtime(event["timestamp"] / 1000))
                          for event in matches[:shown]], (trial, clocks)
        assert ("Show more" in texts) == (shown < len(matches)), trial
        progress = [t for t in texts if re.fullmatch(r"\d+ of \d+", t)]
        assert progress == ([f"{shown} of {len(matches)}"] if shown < len(matches) else []), trial
        assert ("No events match these filters." in texts) == (bool(expected) and not matches), trial
        assert [t for t in texts if t in (overflow, failed)] == ([error] if error else []), trial
        assert ("Retry" in texts) == (error == overflow), trial
        if expected:
            start = texts.index("All categories")
            assert texts[start:start + 4] == ["All categories", "Runtime", "AI", "Renderer"], trial
            if expected is mixed:
                assert log.read_bytes() == before, trial
            else:
                assert json.loads(log.read_bytes()) == expected, trial
        else:
            assert cleared in texts and "Errors and warnings" not in texts and not log.exists(), trial
        assert sibling.read_bytes() == b"other storage record" and fixture.read_bytes() == original
        assert preference.read_text() == "true"
        return texts

    filtered("older", more, newest, 40)
    texts = filtered("level", more + expand_error + problems, issues, 20, focus="diagnostics-problems")
    assert {"Error: TypeError", "errorName: TypeError · source: window"} <= set(texts)
    texts = filtered("category", more + expand_error + problems + more + ai, warnings, 20,
                     focus="diagnostics-category")
    assert texts[texts.index("All categories") - 1] == "ai"
    assert "errorName: TypeError · source: window" not in texts
    assert "Tool failed: get_selection" in texts and "Tool failed: ?" in texts
    selected = problems + ai + expand_tool
    texts = filtered("expanded", selected + ";scroll:settings-scroll:180;wait:250", warnings, 20)
    assert tool_fields in texts
    texts = filtered("last", selected + more, warnings, 24, focus="diagnostic-" + warnings[20]["id"])
    assert tool_fields in texts
    french = settings("welcome-diagnostics-filter-french", show + selected + more + ";select:settings-language:fr;wait:500",
                      summary(mixed).replace("events", "événements").replace("KB", "Ko"))
    assert {"Erreurs et avertissements", "IA", "Moteur de rendu", tool_fields} <= set(french)
    assert french.count("Échec de l’outil : get_selection") == 23 and "Afficher plus" not in french
    (work / "language.txt").write_text("en")
    texts = filtered("empty", selected + debug, [], 0, focus="diagnostics-category")
    assert texts[texts.index("All categories") - 1] == "renderer"
    assert tool_fields not in texts
    filtered("renderer", problems + debug + ";press:diagnostics-all;wait:300", renderer, 20)
    filtered("all", problems + ai + more + ";select:diagnostics-category:all;wait:350", issues, 20)
    filtered("reopen", selected + more + ";press:app-settings-done;wait:400;" + show, newest, 20)
    filtered("cancel", selected + ask + ";press:cancel-diagnostics;wait:300", warnings, 20,
             focus="settings-clear-diagnostics")
    try:
        log.parent.chmod(0o500)
        filtered("refused", problems + debug + ask + confirm + ai + more, warnings, 24, error=failed)
        filtered("overflow", custom + lower + ";wait:500" + problems + ai + more, warnings, 24, error=overflow)
    finally:
        log.parent.chmod(permissions)
    texts = filtered("retry", selected + ";press:retention-retry;wait:500", warnings[:13], 13, expected=mixed[-50:])
    assert tool_fields in texts and limit.read_text() == "50"
    filtered("clear", problems + debug + ask + confirm, [], 0, expected=[], focus="settings-clear-diagnostics")
    assert limit.read_text() == "50"

    # Step 13's 500-character message and 4,000-character stack must stay local.
    long_event["id"] = "00000000-0000-0000-0000-000000000100"
    long_event["sessionId"] = "PRIVATE_SESSION"
    details_log = [newest[0], long_event]
    stored = json.dumps(details_log).encode()
    log.write_bytes(stored)
    row = "diagnostic-" + long_event["id"]
    next_row = "diagnostic-" + newest[0]["id"]
    narrow = "resize:390:720;wait:250;" + show + f";focus:{row};wait:200;press:{row};wait:300"
    fields = "errorName: TypeError · retryable: false · durationMs: 0"
    tab = ";tab;wait:300"

    def details(name, actions, focus, expected, *, offset=None):
        trial = "welcome-diagnostics-" + name
        texts = settings(trial, narrow + actions, summary(details_log), focus=focus)
        assert [t for t in texts if t.startswith("errorName:")] == ([expected] if expected else []), trial
        for marker in ("Invalid layer", "drawLayer", "scene.ts", "trace-42", "group_42"):
            assert not any(marker in text for text in texts), trial
        assert log.read_bytes() == stored and preference.read_text() == "true", trial
        assert sibling.read_bytes() == b"other storage record" and fixture.read_bytes() == original
        if offset is not None:
            viewport = viewports[trial]
            y, top, height, content, width, line, panel = viewport
            assert 0 < line <= width < panel <= 390 and y > 0, (trial, viewport)
            if name == "fields":
                assert top == 0 and height == content > 16, viewport
            else:
                assert height == 112 and content > 208, viewport
                assert top == (content - height if offset == "end" else offset), (trial, viewport)
            return y

    details("details", "", row, fields)
    details("fields", tab, "diagnostics-fields", fields, offset=0)
    details("back", tab + ";tab:back;wait:300", row, fields)
    details("collapse", tab + f";tab:back;press:{row};wait:300", row, None)
    details("replace", tab + tab + f";press:{next_row};wait:300", next_row, "errorName: TypeError · source: window")
    wrapped = " · ".join([fields] * 12)
    page = ";key:\uf72d:121;wait:300"
    end = ";key:\uf72b:119;wait:300"
    home = ";key:\uf729:115;wait:300"
    y = details("wrap-top", tab, "diagnostics-fields", wrapped, offset=0)
    assert details("wrap-page", tab + page, "diagnostics-fields", wrapped, offset=96) == y
    assert details("wrap-end", tab + end, "diagnostics-fields", wrapped, offset="end") == y
    assert details("wrap-home", tab + end + home, "diagnostics-fields", wrapped, offset=0) == y
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(work / "welcome-diagnostics-relaunch-host.png", visual_out / "0404-native-diagnostics.png")
        shutil.copy(work / "welcome-diagnostics-recorded-host.png", visual_out / "0404-native-stats.png")
        shutil.copy(work / "welcome-diagnostics-relaunch-open-host.png", visual_out / "0404-native-open.png")
        for name in ("expanded", "prompt", "failed", "cleared", "retention-overflow", "retention-relaunch",
                     "retention-older", "retention-last", "refill", "filter-expanded", "filter-empty",
                     "fields", "wrap-top", "wrap-end"):
            shutil.copy(work / f"welcome-diagnostics-{name}-host.png", visual_out / f"0404-native-{name}.png")
    print("Passed native diagnostics preference, FIG failures, sizes, filters, paging, details, Clear, retention and retry")


def verify_settings(product, folder):
    launch(product, folder, "welcome-limit", "press:settings-open;wait:400;press:limit-25;wait:400;press:app-settings-done;wait:300")
    assert (folder / "limit.txt").read_text() == "25"
    for appearance in ["light", "dark"]:
        trial = "welcome-limit-" + appearance
        launch(product, folder, trial, "press:settings-open;wait:400", appearance)
        preset = json.loads((folder / (trial + ".json")).read_text())
        assert preset["is_dark"] == (appearance == "dark") and preset["dialogs_open"] == 1
        assert "Home and New tabs · Limit 25" in preset["texts"]
        # The probe includes text in the closed local report dialog.
        assert [t for t in preset["texts"] if "✓" in t] == [
            "✓  Local diagnostics", "✓  25", "✓  Include recent activity"]
        launch(product, folder, trial + "-invalid",
               "press:settings-open;wait:400;type:custom-limit:1001;press:app-settings-done;wait:400", appearance)
        invalid = json.loads((folder / (trial + "-invalid.json")).read_text())
        assert invalid["is_dark"] == (appearance == "dark") and invalid["dialogs_open"] == 1
        assert "Enter a whole number from 1 to 1000." in invalid["texts"]
        assert (folder / "limit.txt").read_text() == "25"
    launch(product, folder, "welcome-limit-custom",
           "press:settings-open;wait:400;type:custom-limit:37;press:app-settings-done;wait:400")
    custom = json.loads((folder / "welcome-limit-custom.json").read_text())
    assert custom["dialogs_open"] == 0 and (folder / "limit.txt").read_text() == "37"
    assert [t for t in custom["texts"] if "✓" in t] == ["✓  Local diagnostics", "✓  Include recent activity"]
    launch(product, folder, "welcome-limit-reset", "press:settings-open;wait:400;press:reset-limit;wait:300")
    assert (folder / "limit.txt").read_text() == "10"


def verify_welcome_language(product, folder):
    work = folder / "first-launch"
    work.mkdir()
    (work / "language.txt").write_text("fr")
    launch(product, work, "welcome-fr", "wait:600", "light")
    report = json.loads((work / "welcome-fr.json").read_text())
    assert report["dialogs_open"] == 1 and report["focused_test_id"] == "welcome-skip"
    assert {"Bienvenue dans OpenPencil", "Commencer à concevoir", "Faites la visite",
            "La visite en huit chapitres fonctionne hors ligne."} <= set(report["texts"])
    assert not (work / "welcome.done").exists()
    launch(product, work, "welcome-fr-start", "press:welcome-skip;wait:600")
    assert (work / "welcome.done").read_text() == "pencil.welcome.v1"


def verify_vectors(product, folder, bun, visual_out=None):
    (folder / "welcome.done").touch()
    image_folder = folder / "vectorize-image"
    image_folder.mkdir()
    (image_folder / "welcome.done").touch()
    web.vectorize_fixture(bun, image_folder / "vectorize.fig")
    result = launch(product, image_folder, "vectorize-image", "wait:6500", "light")
    screenshot = image_folder / "native-image-vectorized.png"
    assert "Passed background canvas image vectorization, refusals and history" in result and screenshot.exists(), result
    assert "Passed background nested vectorization sibling and transformed path hits" in result, result
    if visual_out is not None:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(screenshot, visual_out / screenshot.name)
    shutil.copy(SOURCE / FIXTURE, folder / "gold-preview.fig")
    result = launch(product, folder, "vector-gestures", "wait:6000", "light")
    assert "Passed background vector gestures" in result, result
    assert (folder / "vector-pen-preview.png").exists(), "Missing pen preview capture"
    assert (folder / "vector-drawing.png").exists(), "Missing vector drawing capture"
    assert (folder / "vector-resumed-close.png").exists(), "Missing resumed closure capture"
    if visual_out is not None:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(folder / "vector-pen-preview.png", visual_out / "vector-pen-preview.png")
        shutil.copy(folder / "vector-drawing.png", visual_out / "vector-drawing.png")
        shutil.copy(folder / "vector-resumed-close.png", visual_out / "vector-resumed-close.png")
    cmd_folder = folder / "commands"
    cmd_folder.mkdir()
    (cmd_folder / "welcome.done").touch()
    cmd_script = (
        "wait:3500;"
        "press:commands;wait:400;type:command-search:reverse open;wait:450;press:palette-reverseOpenPath;wait:500;"
        "press:commands;wait:400;type:command-search:swap start;wait:450;press:palette-swapStrokeEndpoints;wait:500;"
        "press:commands;wait:400;type:command-search:select all;wait:450;press:palette-select-all;wait:500;"
        "press:commands;wait:400;type:command-search:union selection;wait:450;press:palette-booleanUnion;wait:500;"
        "press:commands;wait:400;type:command-search:flatten;wait:450;press:palette-flatten;wait:700"
    )
    result = launch(product, cmd_folder, "vector-commands", cmd_script, "light")
    assert "vector-commands-ready" in result, result
    assert "vector-commands-ops penCommit,penCommit,setStrokeEndpoint,reverseOpenPath,swapStrokeEndpoints,boolean,flatten" in result, result
    inspector_folder = folder / "inspector"
    inspector_folder.mkdir()
    (inspector_folder / "welcome.done").touch()
    result = launch(product, inspector_folder, "vector-inspector", "wait:6000", "light")
    assert "Passed background vector inspector edits and history" in result, result
    screenshot = inspector_folder / "vector-inspector.png"
    assert screenshot.exists(), "Missing vector inspector capture"
    if visual_out is not None:
        shutil.copy(screenshot, visual_out / screenshot.name)
    shared_folder = folder / "shared-inspector"
    shared_folder.mkdir()
    (shared_folder / "welcome.done").touch()
    web.vector_inspector_fixture(bun, shared_folder / "vector-inspector.fig")
    result = launch(product, shared_folder, "vector-shared-inspector", "wait:6000", "light")
    assert "Passed background branched and mixed vector inspector edits and history" in result, result
    screenshot = shared_folder / "vector-mixed-inspector.png"
    assert screenshot.exists(), "Missing mixed vector inspector capture"
    if visual_out is not None:
        shutil.copy(screenshot, visual_out / screenshot.name)
    svg_folder = folder / "svg-placement"
    svg_folder.mkdir()
    (svg_folder / "welcome.done").touch()
    result = launch(product, svg_folder, "svg-placement", "wait:12000", "light")
    screenshot = svg_folder / "svg-placement.png"
    assert "Passed background SVG paste, file drop, history and vector editing" in result and screenshot.exists(), result
    export_capture = svg_folder / "svg-export.png"
    assert "Passed background macOS SVG export and cancellation" in result and export_capture.exists(), result
    if visual_out is not None:
        shutil.copy(screenshot, visual_out / screenshot.name)
        shutil.copy(export_capture, visual_out / export_capture.name)
    frame_folder = folder / "frame-boolean"
    frame_folder.mkdir()
    (frame_folder / "welcome.done").touch()
    result = launch(product, frame_folder, "vector-frame-boolean", "wait:6500", "light")
    screenshot = frame_folder / "nested-frame-boolean.png"
    assert "Passed background nested frame Boolean authoring and history" in result and screenshot.exists(), result
    if visual_out is not None:
        shutil.copy(screenshot, visual_out / screenshot.name)
    print("Passed background macOS vector authoring and commands", flush=True)


def verify_board_specs(product, folder, visual_out):
    (folder / "welcome.done").touch()
    shutil.copy(ROOT / "tools/parity/spec-links.md", folder)
    shutil.copy(ROOT / "tools/parity/spec-tokens.md", folder)
    output = launch(product, folder, "board-specs", "wait:45000", "light", timeout=60)
    assert "Passed background macOS boards and Markdown specs" in output, output
    for name in ("0302-macos-board.png", "0302-macos-spec.png", "0302-macos-links.png",
                 "0302-macos-tokens.png", "0302-macos-design-md.png", "0302-macos-instance.png",
                 "0302-macos-design-r.png", "0302-macos-board-r.png",
                 "0302-macos-connected.png", "0302-macos-moved.png",
                 "0302-macos-deleted.png", "0302-macos-restored.png",
                 "0302-macos-jam-reopen.png", "0302-macos-jam-moved.png", "0302-macos-jam-resaved.png",
                 "0302-macos-post-draw.png"):
        capture = folder / name
        assert capture.is_file(), f"Missing {name}"
        if visual_out:
            shutil.copy(capture, visual_out / name)


def verify_nested_placement(product, folder, bun, visual_out, *, negative=False):
    (folder / "welcome.done").touch()
    geometry = folder / "geometry.fig"
    subprocess.run([bun, "-e", (ROOT / "tools/file/geometry.mjs").read_text()], cwd=SOURCE,
                   check=True, env={**os.environ, "GEOMETRY": str(geometry)})
    failures = []
    for fixture, trial in (("nested-board", "placement-frame"), ("click-cards", "placement-gap")):
        shutil.copyfile(folder / f"geometry.fig.{fixture}.fig", folder / "gold-preview.fig")
        if "Passed " + trial not in launch(product, folder, trial, "wait:9000", "light"):
            failures.append(trial)
    web.placement_fixtures(bun, folder, locked_control=True)
    for fixture in (("transformed-placement",) if negative else ("nested-placement", "transformed-placement")):
        shutil.copyfile(folder / (fixture + ".fig"), folder / "gold-preview.fig")
        for route in (("canvas",) if negative else ("canvas", "single", "layers", "properties")):
            trial = f"placement-{fixture}-{route}"
            result = launch(product, folder, trial, "wait:9000", "light")
            if "Passed " + trial not in result:
                failures.append(trial)
    if not negative:
        for control in ("locked", "rounded"):
            trial = "placement-" + control
            shutil.copyfile(folder / (control + "-placement.fig"), folder / "gold-preview.fig")
            if "Passed " + trial not in launch(product, folder, trial, "wait:9000", "light"):
                failures.append(trial)
    # Run last because the wrong-index control exits with an unsaved draft.
    shutil.copyfile(folder / "geometry.fig.nested-board.fig", folder / "gold-preview.fig")
    trial = "placement-reversal"
    if "Passed " + trial not in launch(product, folder, trial, "wait:9000", "light"):
        failures.append(trial)
    assert not failures, "Native placement failed: " + ", ".join(failures)
    if visual_out and not negative:
        visual_out.mkdir(parents=True, exist_ok=True)
        for capture in folder.glob("placement-*.png"):
            shutil.copy(capture, visual_out)


def verify_canvas_gesture(product, folder, visual_out, trial):
    (folder / "welcome.done").touch()
    shutil.copy(SOURCE / FIXTURE, folder / "gold-preview.fig")
    result = launch(product, folder, trial, "wait:12000", "light")
    assert "Passed " + trial in result, result
    if visual_out:
        visual_out.mkdir(parents=True, exist_ok=True)
        shutil.copy(folder / (trial + ".png"), visual_out)


def verify_authoring(product, folder):
    (folder / "welcome.done").touch()
    shutil.copy(SOURCE / FIXTURE, folder / "gold-preview.fig")
    result = launch(product, folder, "authoring-rectangle", "wait:9000", "light")
    assert "Passed background rectangle authoring" in result, result
    assert "Passed background ellipse authoring" in result, result
    assert "Passed background line authoring" in result, result
    assert "Passed background frame authoring" in result, result
    assert "Passed background section authoring" in result, result
    result = launch(product, folder, "authoring-polygon", "wait:9000", "light")
    assert "Passed background polygon authoring" in result, result
    result = launch(product, folder, "authoring-star", "wait:9000", "light")
    assert "Passed background star authoring" in result, result
    result = launch(product, folder, "authoring-nested-rectangle", "wait:9000", "light")
    assert "Passed background nested rectangle authoring" in result, result


def verify(product, folder, bun):
    verify_welcome_language(product, folder)
    original = folder / "gold-preview.fig"
    shutil.copy(SOURCE / FIXTURE, original)
    existing = folder / "exists.fig"
    existing.write_bytes(b"untouched")
    marker = folder / "welcome.done"
    for appearance in ["light", "dark"]:
        trial = "welcome-" + appearance
        launch(product, folder, trial, "wait:400", appearance)
        report = json.loads((folder / (trial + ".json")).read_text())
        assert report["is_dark"] == (appearance == "dark")
        assert report["dialogs_open"] == 1 and "Take the tour" in report["texts"]
        assert not marker.exists()
    verify_startup_focus(product, folder)
    marker.unlink()
    launch(product, folder, "welcome", "press:welcome-skip;wait:500;press:home-new-design;wait:2800")
    first = json.loads((folder / "welcome.json").read_text())
    assert first["dialogs_presented"] == 1 and first["dialogs_open"] == 0
    assert any("Untitled.fig" in text for text in first["texts"])
    assert marker.read_text() == "pencil.welcome.v1"
    launch(product, folder, "welcome-return", "wait:400")
    assert json.loads((folder / "welcome-return.json").read_text())["dialogs_presented"] == 0
    launch(product, folder, "welcome-picker", "press:tabbar-new;wait:500")
    picker = json.loads((folder / "welcome-picker.json").read_text())
    assert "New tab" in picker["texts"] and picker["focused_test_id"] == "file-search", picker
    verify_search(product, folder)
    verify_recent_traversal(product, folder)
    verify_recent_layout(product, folder)
    verify_recent_menu(product, folder)
    verify_recent_theme(product, folder)
    verify_resize_commands(product, folder)
    verify_save_focus(product, folder)
    verify_settings(product, folder)
    verify_diagnostics(product, folder)
    verify_short_settings(product, folder)
    verify_mirror_commands(product, folder)
    verify_mirror_dialogs(product, folder)
    verify_mirror_home(product, folder)
    verify_mirror(product, folder)
    verify_theme_preference(product, folder)
    verify_limit_tabs(product, folder)
    verify_motion(product, folder)
    verify_zoom_speed(product, folder)
    verify_language(product, folder)
    verify_home_actions(product, folder)
    verify_workspace_scenario(product, folder)
    verify_page_visits(product, folder)
    verify_paint(product, folder / "paint-overlap")
    verify_pane_labels(product, folder)
    verify_mirror_editor(product, folder)
    verify_editor_status(product, folder)
    verify_mirror_toolbar(product, folder)
    for choice in ["cancel", "discard", "save", "failed"]:
        work = folder / ("inactive-" + choice)
        work.mkdir()
        shutil.copy(SOURCE / FIXTURE, work / "gold-preview.fig")
        (work / "welcome.done").touch()
        if choice == "failed":
            (work / "closed.fig").write_bytes(b"keep")
        assert "inactive-dirty true" in launch(product, work, "inactive-" + choice, "wait:6500", "light")
        if choice == "failed":
            assert (work / "closed.fig").read_bytes() == b"keep"
        elif choice == "save":
            # Reopen through the test provider to distinguish the target from the blank owner.
            shutil.copy(work / "closed.fig", work / "gold-preview.fig")
            report = launch(product, work, "reopened-inactive", "wait:3000")
            assert '"nodes":"2370"' in report and '"x":16' in report and '"y":20' in report
        else:
            assert not (work / "closed.fig").exists()
    assert "inactive true" in launch(product, folder, "inactive", "wait:6000", "light")
    verify_toolbar_traversal(product, folder)
    verify_tab_keys(product, folder)
    verify_clear_search(product, folder)
    verify_settings_opener(product, folder)
    verify_tab_language(product, folder)
    verify_tour_language(product, folder)
    verify_toolbar(product, folder)
    verify_close(product, folder)
    verify_drop(product, folder)
    verify_file_shortcuts(product, folder)
    verify_palette_close(product, folder)
    if FOREGROUND:
        verify_command_key(product, folder)
        verify_command_settings(product, folder)
        verify_saving_dialog(product, folder)
    else:
        print("Skipped key-window checks (Cmd+K, Settings priority, save behind dialog). Opt in with --foreground.", flush=True)
    verify_view_keys(product, folder)
    verify_history_keys(product, folder)
    verify_history_focus(product, folder)
    verify_theme_command(product, folder)
    verify_palette_ranking(product, folder)
    verify_frame_zoom(product, folder)
    verify_select_layers(product, folder)
    verify_palette_empty(product, folder)
    verify_palette_files(product, folder)
    verify_palette_open(product, folder)
    verify_palette_adjacent(product, folder)
    verify_home_focus(product, folder)
    verify_search_close(product, folder)
    verify_palette_save(product, folder)
    verify_palette_hints(product, folder)
    verify_dialog_traversal(product, folder)
    verify_shortcuts(product, folder)
    launch(product, folder, "palette-close", "wait:2500;press:commands;wait:400;type:command-search:zoom;"
           "wait:300;key:\x1b:53;wait:500")
    dismissed = json.loads((folder / "palette-close.json").read_text())
    print("palette-dismiss", dismissed["dialogs_open"], dismissed["focused_test_id"], flush=True)
    assert dismissed["dialogs_open"] == 0 and dismissed["focused_test_id"] == "commands"
    verify_palette_focus(product, folder)
    verify_palette_history(product, folder)
    verify_view_theme(product, folder)
    verify_view_menu(product, folder)
    verify_menu_keys(product, folder)
    verify_tour_command(product, folder)
    verify_help_menu(product, folder)
    verify_file_menu(product, folder)
    verify_edit_menu(product, folder)
    verify_view_escape(product, folder)
    verify_menu_actions(product, folder)
    verify_mirror_view(product, folder)
    for direction in ["split", "down"]:
        split = launch(product, folder, direction, "wait:8000")
        assert "split-roundtrip true" in split and (folder / (direction + ".png")).is_file()
    assert "zoom-roundtrip true" in split and (folder / "zoom.png").is_file()
    assert "divider-controls true" in split
    assert "nested-roundtrip true" in split and (folder / "nested.png").is_file()
    marker.unlink()
    launch(product, folder, "welcome-tour", "press:welcome-tour;wait:4500;press:tour-next;wait:2000")
    assert marker.exists()
    guided = json.loads((folder / "welcome-tour.json").read_text())
    assert guided["dialogs_presented"] == 1 and guided["dialogs_open"] == 0
    assert any("2 · Slots" in text for text in guided["texts"])
    tour = launch(product, folder, "tour", "wait:12000")
    assert "tour-isolated true" in tour
    edit = launch(product, folder, "edit",
                  "wait:4000;press:insert;wait:1500;press:redo;wait:500;press:save;wait:3000")
    assert existing.read_bytes() == b"untouched"
    check_asset(original, LEDGER["sha256"][FIXTURE])
    subprocess.run([bun, "-e", (ROOT / "tools/file/read.mjs").read_text()], cwd=SOURCE, check=True,
                   env={**os.environ, "COPY": str(folder / "copy.fig"),
                        "REFERENCE": str(ROOT / "evidence/reference.json")})
    restart = launch(product, folder, "restart", "wait:3000")

    (folder / "other").mkdir()
    shutil.copy(original, folder / "other/gold-preview.fig")
    tabs = launch(product, folder, "tabs", "wait:7000")
    assert "tabs-isolated true" in tabs

    home = launch(product, folder, "home", "wait:11000")
    assert "home-roundtrip true" in home

    first = launch(product, folder, "firstUndo", "wait:3500;press:undo;wait:2000")
    assert "first-undo true" in first

    keyboard = launch(product, folder, "keyboard",
                      "wait:2500;press:insert;wait:1300;press:save;wait:2500")
    for line in ["immediate-undo true", "removed true", "pending-y true",
                 "suffix true Choose a filename ending in .fig.", "typed-saved true",
                 "typed-reopened true (37.0, 27.0)"]:
        assert line in keyboard, line
    assert not (folder / "draft.txt").exists()
    expected = json.loads((ROOT / "evidence/reference.json").read_text())
    expected["actual"].update(x=37, y=27)
    (folder / "typed.json").write_text(json.dumps(expected))
    subprocess.run([bun, "-e", (ROOT / "tools/file/read.mjs").read_text()], cwd=SOURCE, check=True,
                   env={**os.environ, "COPY": str(folder / "typed.fig"),
                        "REFERENCE": str(folder / "typed.json")})
    for stage in ["insert", "cancel", "move", "undo", "redo", "refused", "saved"]:
        assert f"inspector-match {stage} true" in edit, stage
        assert f"composited {stage} true true" in edit, stage
    for line in ["inspector true", "command-z true", "second-disposed true", "refusal "]:
        assert line in edit, line
    for line in ["composited open true true", "numeric 56.0 true", "checkpoint 48.0 true"]:
        assert line in restart, line
    for log in [edit, restart]:
        assert "metrics 94 20" in log

    # Omit one asset only from a separate, re-signed throwaway copy.
    broken = shutil.copytree(product, folder / "Missing.app", symlinks=True)
    (broken / "Contents/Resources/Engine.bundle/InterVariable.ttf").unlink()
    subprocess.run(["codesign", "--force", "--sign", "-", broken], check=True)
    missing = launch(broken, folder, "missing", "wait:900")
    assert "missing Missing engine resource: InterVariable.ttf" in missing
    assert "stage " not in missing

    def stages(log):
        return [json.loads(line[6:]) for line in log.splitlines() if line.startswith("stage ")]

    rows = stages(edit)
    reopened, = stages(restart)
    assert reopened == dict(stage="open", revision="0", page="0:1", nodes="2370", dirty="false",
                            children="1:3461,4242:1", selection="", x=48, y=12, undo="", redo="")
    assert [r["stage"] for r in rows] == [
        "open", "second", "insert", "cancel", "move", "undo", "isolated", "redo", "refused", "saved"]
    for index in [1, 6]:
        assert dict(rows[index], stage="open") == rows[0]
    (folder / "interaction.json").write_text(json.dumps(rows + [dict(reopened, stage="restart")],
                                                       indent=2) + "\n")
    shadow(folder)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        dist = Path(tmp) / "dist"
        web.build(Path(tmp), dist, True)
        capture = web.verify(dist, bun, folder)
        trace = {r["stage"]: r for r in json.loads((capture / "interaction.json").read_text())}
        for row in rows:
            label = {"second": "open", "isolated": "open", "refused": "write-failed"}.get(
                row["stage"], row["stage"])
            for key, value in row.items():
                if key == "stage" or (label == "open" and key in ["x", "y"]):
                    continue
                assert trace[label][key] == value, (label, key, value, trace[label])
        print("Matched native and web projections", len(rows), flush=True)


def shadow(folder):
    target = SOURCE / "target/debug"
    subprocess.run(["cargo", "build", "--locked", "-p", "open-pencil-fig", "--lib"],
                   cwd=SOURCE, check=True)
    subprocess.run(["rustc", "--edition=2024", ROOT / "tools/native/reader.rs", "-L",
                    "dependency=" + str(target / "deps"), "--extern",
                    "open_pencil_fig=" + str(target / "libopen_pencil_fig.rlib"),
                    "-o", folder / "reader"], cwd=SOURCE, check=True)
    lines = subprocess.check_output([folder / "reader", folder / "gold-preview.fig",
                                     folder / "copy.fig"], text=True).splitlines()
    print("Rust archive check", lines, flush=True)
    assert lines == ["3519 2 0:1 1:3461", "3520 2 0:1 1:3461,4242:1"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--paint", action="store_true", help="compare background AppKit drawing with Core")
    mode.add_argument("--viewport", action="store_true", help="run only background page and viewport tests")
    mode.add_argument("--authoring", action="store_true", help="run only the background shape drawing tests")
    mode.add_argument("--nested-placement", action="store_true", help="replay background nested placement")
    mode.add_argument("--shift-resize", action="store_true", help="replay background canvas handle resizing")
    mode.add_argument("--alt-duplicate", action="store_true", help="replay background Option-drag duplication")
    mode.add_argument("--vectors", action="store_true", help="run only the background vector drawing and command tests")
    mode.add_argument("--workspace-keys", action="store_true", help="run the background workspace menu and file keys")
    mode.add_argument("--workspace-scenario", action="store_true", help="run the background two-document workspace scenario")
    mode.add_argument("--board-specs", action="store_true", help="run the background board and Markdown spec workflows")
    mode.add_argument("--scoped-files", action="store_true", help="run the background macOS storage workflow")
    mode.add_argument("--diagnostics", action="store_true", help="verify local diagnostics settings across background launches")
    mode.add_argument("--rooms", action="store_true", help="verify account-free rooms in background AppKit")
    mode.add_argument("--rooms-interop", action="store_true",
                      help="verify native-to-browser room interoperability and reconnect convergence")
    mode.add_argument("--rooms-presence", action="store_true",
                      help="verify transient native room presence and following in background AppKit")
    mode.add_argument("--rooms-comments", action="store_true",
                      help="verify native room page comments in background AppKit")
    mode.add_argument("--rooms-replies", action="store_true",
                      help="verify native room replies in background AppKit")
    mode.add_argument("--rooms-resolution", action="store_true",
                      help="verify native room comment resolution and reopening in background AppKit")
    mode.add_argument("--rooms-pins", action="store_true",
                      help="verify native room canvas comment pins in background AppKit")
    mode.add_argument("--rooms-pin-threads", action="store_true",
                      help="verify native room pin selection and Reply in background AppKit")
    mode.add_argument("--rooms-pin-clusters", action="store_true",
                      help="verify native room pin clustering in background AppKit")
    mode.add_argument("--rooms-pin-drag", action="store_true",
                      help="verify native room pin dragging and cancellation in background AppKit")
    mode.add_argument("--automation", action="store_true", help="verify background macOS automation")
    mode.add_argument("--agents", action="store_true", help="replay an offline companion in background AppKit")
    mode.add_argument("--launch-files", action="store_true",
                      help="open files in the packaged app through LaunchServices, hidden")
    mode.add_argument("--launch-files-negative-control", action="store_true",
                      help="drop the workspace's delivery of launched files")
    mode.add_argument("--automation-negative-control", action="store_true", help="allowlist the probe's foreign origin")
    mode.add_argument("--automation-projection-control", action="store_true", help="drop the reparent workspace refresh")
    mode.add_argument("--automation-reopen-control", action="store_true", help="mint the same credential after reopen")
    mode.add_argument("--transfer", action="store_true", help="run background canvas and File Open drop tests")
    mode.add_argument("--image-crop", action="store_true", help="verify background image cropping")
    mode.add_argument("--image-crop-negative-control", action="store_true", help="drop the image crop Apply dispatch")
    mode.add_argument("--image-replace", action="store_true", help="verify background image replacement")
    mode.add_argument("--icon-picker", action="store_true", help="search canned icons and reopen a saved vector")
    mode.add_argument("--icon-picker-negative-control", action="store_true", help="offset icon placement by 12 px")
    mode.add_argument("--photo-picker", action="store_true", help="search canned photos and reopen a saved raster")
    mode.add_argument("--photo-picker-negative-control", action="store_true", help="offset photo placement by 12 px")
    mode.add_argument("--image-replace-negative-control", action="store_true", help="reset the crop on replacement")
    mode.add_argument("--foreground", action="store_true", help="include checks that activate the app and its dialogs")
    mode.add_argument("--check-panel", action="store_true", help="open and cancel real Open and Save panels in the foreground")
    mode.add_argument("--build", type=Path, help="publish an interactive app to a new folder")
    parser.add_argument("--visual-out", type=Path, help="copy verified PNG captures to this directory")
    parser.add_argument("--negative-control", action="store_true", help="mutate disposable tool dispatch to verify failure detection")
    parser.add_argument("--rooms-rejoin-negative-control", action="store_true",
                        help="restore WebKit suspension in the disposable --rooms witness")
    args = parser.parse_args()
    if args.rooms_rejoin_negative_control and (not args.rooms or args.negative_control):
        parser.error("--rooms-rejoin-negative-control requires --rooms without --negative-control")
    FOREGROUND = args.foreground or args.check_panel
    out = args.build
    automation = (args.automation or args.automation_negative_control or args.automation_projection_control
                  or args.automation_reopen_control)
    image_crop = args.image_crop or args.image_crop_negative_control
    image_replace = args.image_replace or args.image_replace_negative_control
    icon_picker = args.icon_picker or args.icon_picker_negative_control
    photo_picker = args.photo_picker or args.photo_picker_negative_control
    rooms = (args.rooms or args.rooms_interop or args.rooms_presence or args.rooms_comments
             or args.rooms_replies or args.rooms_resolution or args.rooms_pins or args.rooms_pin_threads
             or args.rooms_pin_clusters or args.rooms_pin_drag)
    if subprocess.check_output(["git", "-C", SDK, "rev-parse", "HEAD"], text=True).strip() != PIN:
        raise SystemExit("Wrong SDK")
    os.environ["EXACT_ROOT"] = str(SDK)
    bun = runtime()
    check_asset(SOURCE / FIXTURE, LEDGER["sha256"][FIXTURE])
    if args.launch_files or args.launch_files_negative_control:
        raise SystemExit(launch_files(args.launch_files_negative_control,
                                      args.visual_out.resolve() if args.visual_out else None))
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        if out and out.exists():
            raise SystemExit("Choose a new output folder")
        target = out.resolve() if out else WORK / "native-test"
        if (args.viewport or args.paint or args.authoring or args.nested_placement or args.shift_resize
                or args.alt_duplicate or args.vectors
                or args.workspace_keys or args.workspace_scenario
                or args.board_specs or args.scoped_files or args.transfer or automation or image_crop or image_replace
                or icon_picker or photo_picker or rooms or args.agents or args.diagnostics):
            target = Path(tmp) / "scoped-test"
        product = package(Path(tmp), target, not out, scoped_files=args.scoped_files, automation=automation,
                          vectors=args.vectors, board_specs=args.board_specs, negative_control=args.negative_control,
                          automation_projection_control=args.automation_projection_control,
                          automation_reopen_control=args.automation_reopen_control,
                          image_crop_negative_control=args.image_crop_negative_control, image_replace=image_replace,
                          image_replace_negative_control=args.image_replace_negative_control,
                          icon_picker=icon_picker, icon_picker_negative_control=args.icon_picker_negative_control,
                          photo_picker=photo_picker, photo_picker_negative_control=args.photo_picker_negative_control,
                          nested_placement=args.nested_placement, shift_resize=args.shift_resize,
                          alt_duplicate=args.alt_duplicate, rooms=rooms,
                          rooms_rejoin_control=args.rooms_rejoin_negative_control, agents=args.agents)
        if not out:
            folder = Path(tempfile.mkdtemp(prefix="native-", dir=WORK))
            print("Capture", folder, flush=True)
            if args.rooms:
                verify_rooms(product, folder, bun, args.negative_control, args.visual_out,
                             rejoin_control=args.rooms_rejoin_negative_control)
            elif args.rooms_interop:
                verify_rooms_interop(product, folder, bun, args.negative_control, args.visual_out)
            elif args.rooms_presence:
                verify_rooms_presence(product, folder, bun, args.negative_control, args.visual_out)
            elif args.rooms_pins or args.rooms_pin_threads or args.rooms_pin_clusters or args.rooms_pin_drag:
                verify_rooms_pins(product, folder, bun, args.negative_control, args.visual_out,
                                  threads=args.rooms_pin_threads, clusters=args.rooms_pin_clusters, drag=args.rooms_pin_drag)
            elif args.rooms_comments or args.rooms_replies or args.rooms_resolution:
                verify_rooms_comments(product, folder, bun, args.negative_control, args.visual_out,
                                      replies=args.rooms_replies, resolution=args.rooms_resolution)
            elif args.scoped_files:
                verify_scoped_files(product, folder)
            elif args.diagnostics:
                verify_diagnostics(product, folder, args.visual_out)
                (folder / "welcome.done").touch()
                verify_settings(product, folder)
                verify_short_settings(product, folder)
                verify_limit_tabs(product, folder)
            elif args.agents:
                verify_agents(product, folder, args.visual_out)
            elif automation:
                verify_automation(product, folder, args.automation_negative_control, args.automation_projection_control,
                                  args.automation_reopen_control)
            elif args.paint:
                verify_paint(product, folder)
            elif args.authoring:
                verify_authoring(product, folder)
            elif args.shift_resize or args.alt_duplicate:
                trial = "shift-resize" if args.shift_resize else "alt-duplicate"
                verify_canvas_gesture(product, folder, args.visual_out, trial)
            elif args.nested_placement:
                verify_nested_placement(product, folder, bun, args.visual_out.resolve() if args.visual_out else None,
                                        negative=args.negative_control)
            elif args.vectors:
                verify_vectors(product, folder, bun, visual_out=args.visual_out.resolve() if args.visual_out else None)
            elif args.workspace_keys:
                verify_workspace_keys(product, folder, args.visual_out.resolve() if args.visual_out else None)
            elif args.workspace_scenario:
                verify_workspace_scenario(product, folder, args.visual_out.resolve() if args.visual_out else None)
            elif args.board_specs:
                verify_board_specs(product, folder, args.visual_out.resolve() if args.visual_out else None)
            elif args.transfer:
                verify_transfer(product, folder, bun, args.visual_out)
                verify_drop(product, folder)
            elif image_crop:
                verify_image_crop(product, folder, args.visual_out)
            elif icon_picker:
                verify_icon_picker(product, folder, bun, args.visual_out)
            elif photo_picker:
                verify_photo_picker(product, folder, bun, args.visual_out)
            elif image_replace:
                (folder / "welcome.done").touch()
                capture_image_inspector(product, folder, args.visual_out, "image-replace", "replacement")
            elif args.viewport:
                verify_page_visits(product, folder)
                print("Passed macOS page and viewport tests", flush=True)
                if os.environ.get("PENCIL_LARGE_FIG") != "1":
                    print("Skipped Material 3 and Nuxt UI (PENCIL_LARGE_FIG=1)")
            elif args.check_panel:
                verify_panel(product, folder)
            else:
                verify(product, folder, bun)
