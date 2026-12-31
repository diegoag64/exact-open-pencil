@MainActor private var witnessMarkdownSheet: NSPanel?

extension Board {
  private var testMarkdownSheet: MarkdownSheet? {
    get { witnessMarkdownSheet as? MarkdownSheet }
    set { witnessMarkdownSheet = newValue }
  }
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) {
    guard let state else { completion(nil); return }
    completion(folder.appendingPathComponent(savePanel.suggestion(for: filename, fileExtension: state.fileExtension)))
  }
  private func holdDialogSave() async throws {}
  func testSave() { saveCopy() }

  private struct Endpoint: Codable, Equatable {
    struct Point: Codable, Equatable { let x, y: CGFloat }
    let nodeId: String?
    let magnet: String
    let position: Point
  }
  private struct GraphNode: Codable, Equatable {
    let type: String
    let text: String?
    let box: [CGFloat]
    let children: [GraphNode]
    let lists: [String]
    let kinds, blockIds: [String]?
    let shapeKind: String?
    let start, end: Endpoint?
  }
  private struct SpecSource: Decodable { let markdown: String }
  private struct InstanceSnapshot: Decodable { let iconId, minusId, trace: String }
  private struct SpecExport: Decodable {
    let fileName: String
    let data: Data
  }
  private struct TokenSnapshot: Decodable {
    let collectionId, modeId, trace: String
    let variableId: String?
  }
  private struct MarkdownTrace: Encodable {
    let phase, markdown, undo, redo: String
    let tree: GraphNode
  }
  private struct LinkTrace: Encodable {
    struct Block: Codable {
      struct Run: Codable {
        struct Link: Codable { let type, value: String }
        let start, length: Int
        let token, decoration: String?
        let link: Link?
      }
      let text: String
      let runs: [Run]
    }
    let phase, markdown: String
    let blocks: [Block]
  }
  private struct ModeTrace: Encodable {
    let mode, tool, type: String
    let thin: Bool
    let box: [CGFloat]
    let shapeKind: String
  }

  private struct ConnectorTrace: Encodable {
    struct End: Encodable {
      let node: String?
      let magnet: String
      let position: [CGFloat]
    }
    struct Route: Encodable {
      let box: [CGFloat]
      let start, end: End?
      let path: String
    }
    let phase: String
    let a, b: [CGFloat]?
    let connector: Route?
  }
  private struct PostDrawTrace: Encodable {
    let step: String
    let editingBeforeEscape: Bool?
    let toolAfterDraw: String
    let selectionCountAfterEscape: Int?
    let text: String?
    let box: [CGFloat]?
    let selectionCountAfterDraw: Int?
    let toolAfterV: String?
  }

  func testOpen() {
    Task { @MainActor in
      do {
        try await witnessBoardSpecs()
        print("Passed background macOS boards and Markdown specs")
      } catch {
        print("Board/spec witness failed:", error.localizedDescription, "·", notice.stringValue)
      }
      fflush(stdout)
    }
  }

  private func witnessBoardSpecs() async throws {
    func expect(_ condition: @autoclosure () -> Bool, _ failure: String) throws {
      guard condition() else { throw Failure(failure) }
    }
    func waitFor(_ description: String, _ condition: () -> Bool) async throws {
      for _ in 0..<250 {
        if condition() { return }
        try await Task.sleep(for: .milliseconds(10))
      }
      throw Failure(description)
    }
    func settle() async throws {
      try await Task.sleep(for: .milliseconds(20))
      try await waitFor("Engine did not settle") { !busy }
      layoutSubtreeIfNeeded()
    }
    newDesign()
    try await settle()
    try await waitFor("Editor did not replace Home") { superview?.bounds.height == 902 }
    layoutSubtreeIfNeeded()
    guard let window, window.makeFirstResponder(self) else { throw Failure("Board/spec witness responder") }
    func key(_ code: UInt16, _ text: String, _ modifiers: NSEvent.ModifierFlags = []) {
      let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: modifiers,
        timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: text,
        charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!
      if !performKeyEquivalent(with: event) { keyDown(with: event) }
    }
    func pointer(_ type: NSEvent.EventType, _ point: CGPoint) {
      let frame = singlePane.project(CGRect(origin: point, size: .zero))
      let event = NSEvent.mouseEvent(with: type, location: convert(frame.origin, to: nil), modifierFlags: [],
        timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1,
        clickCount: 1, pressure: 1)!
      switch type {
      case .leftMouseDown: mouseDown(with: event)
      case .leftMouseDragged: mouseDragged(with: event)
      default: mouseUp(with: event)
      }
    }
    func draw(_ from: CGPoint, _ to: CGPoint? = nil) async throws {
      pointer(.leftMouseDown, from)
      if let to { pointer(.leftMouseDragged, to) }
      pointer(.leftMouseUp, to ?? from)
      try await settle()
    }
    func center(_ row: Layer) -> CGPoint { CGPoint(x: row.worldBox.midX, y: row.worldBox.midY) }
    func node(_ row: Layer) async throws -> GraphNode {
      guard let engine else { throw Failure("Missing document engine") }
      return try await engine.request(["op": "testBoardSpecNode", "id": row.id])
    }
    func selected(_ type: String) async throws -> Layer {
      guard let row = state?.selected, try await node(row).type == type else {
        throw Failure("Expected selected " + type)
      }
      return row
    }
    func markdown() async throws -> String {
      guard let engine, let state, let id = state.specTarget else { throw Failure("Missing selected spec") }
      let source: SpecSource = try await engine.request(["op": "readSpec", "id": id,
                                                       "revision": state.revision, "visit": state.visit])
      return source.markdown
    }
    func capture(_ name: String) throws {
      guard let content = window.contentView else { throw Failure("Missing window content") }
      content.layoutSubtreeIfNeeded()
      guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
        throw Failure("Missing board/spec bitmap")
      }
      content.cacheDisplay(in: content.bounds, to: bitmap)
      guard let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("Missing PNG") }
      try png.write(to: folder.appendingPathComponent(name))
    }
    func recordMode(_ tool: DrawShape, _ row: Layer, thin: Bool = false) async throws {
      guard let mode = state?.documentKind, state?.selection == [row.id] else {
        throw Failure("Expected the drawn node selected in its document mode")
      }
      let node = try await node(row)
      let entry = ModeTrace(mode: mode, tool: tool.rawValue, type: node.type, thin: thin, box: node.box,
                            shapeKind: mode == "board" ? (node.shapeKind ?? "") : "")
      if !thin { try capture("0302-macos-" + mode + "-r.png") }
      print("0302 R " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
    }
    func recordConnector(_ phase: String, _ a: Layer, _ b: Layer, _ connector: Layer) async throws {
      func box(_ row: Layer) async throws -> [CGFloat]? {
        guard let current = state?.rows.layer(row.id) else { return nil }
        return try await node(current).box
      }
      func end(_ value: Endpoint?) -> ConnectorTrace.End? {
        value.map {
          ConnectorTrace.End(node: $0.nodeId == a.id ? "a" : $0.nodeId == b.id ? "b" : $0.nodeId,
                             magnet: $0.magnet, position: [$0.position.x, $0.position.y])
        }
      }
      var route: ConnectorTrace.Route?
      if let row = state?.rows.layer(connector.id) {
        guard let path = row.connector?.path else { throw Failure("Connector shows no route") }
        let graph = try await node(row)
        route = ConnectorTrace.Route(box: graph.box, start: end(graph.start), end: end(graph.end), path: path)
      }
      let entry = try await ConnectorTrace(phase: phase, a: box(a), b: box(b), connector: route)
      try capture("0302-macos-" + phase + ".png")
      print("0302 C " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
    }
    func reopen(_ ext: String) async throws {
      let url = folder.appendingPathComponent(savePanel.suggestion(for: filename, fileExtension: ext))
      let tab = active
      testSave()
      try await settle()
      try expect(state?.dirty == false && FileManager.default.fileExists(atPath: url.path), "No saved ." + ext)
      open(url)
      try await settle()
      try expect(active != tab && state?.fileExtension == ext, "Did not reopen ." + ext + " as a new tab")
    }

    key(15, "r")
    guard let designTool = drawTool, designTool == .rectangle else {
      throw Failure("Design R must arm Rectangle")
    }
    try await draw(CGPoint(x: 80, y: 70), CGPoint(x: 210, y: 145))
    let rectangle = try await selected("RECTANGLE")
    try await recordMode(designTool, rectangle)
    key(2, "d")
    try expect(drawTool == .spec, "Design D must arm Spec")
    try await draw(CGPoint(x: 250, y: 165))
    let spec = try await selected("SPEC")
    let initialSource = try await markdown()
    let initialRevision = state?.revision
    try expect(!editSpecButton.isHidden, "Selected spec must expose the Markdown editor")
    key(36, "\r")
    try await settle()
    guard let sheet = testMarkdownSheet else { throw Failure("Markdown sheet did not open") }
    sheet.source.string = ""
    sheet.apply.performClick(nil)
    try await settle()
    try expect(testMarkdownSheet === sheet && state?.revision == initialRevision && !sheet.error.stringValue.isEmpty,
               "Empty Markdown must keep the editor open without publishing")
    let edited = "# Release notes\n\nVerify the workspace.\n\n- [x] Native edit\n"
    // Keep the original no-newline input and require the canonical newline on readback.
    sheet.source.string = String(edited.dropLast())
    sheet.apply.performClick(nil)
    try await settle()
    try await waitFor("Valid Markdown did not close the editor") { testMarkdownSheet == nil }
    let editedSource = try await markdown()
    let editedTree = try await node(spec)
    try expect(editedSource == edited && !editedTree.children.isEmpty, "Markdown did not rebuild the spec")
    key(6, "z", .command)
    try await settle()
    if state?.specTarget == nil { try await draw(center(spec)) }
    let undone = try await markdown()
    try expect(undone == initialSource, "Undo did not restore Markdown")
    key(6, "z", [.command, .shift])
    try await settle()
    if state?.specTarget == nil { try await draw(center(spec)) }
    let redone = try await markdown()
    try expect(redone == edited, "Redo did not restore Markdown edit")
    func recordMarkdown(_ phase: String, _ expected: String) async throws -> GraphNode {
      if state?.specTarget == nil { try await draw(center(spec)) }
      let row = try await selected("SPEC")
      let source = try await markdown()
      try expect(row.id == spec.id && source == expected, "Spec identity or source changed at " + phase)
      let tree = try await node(row)
      let entry = MarkdownTrace(phase: phase, markdown: source, undo: state?.undo ?? "",
                                redo: state?.redo ?? "", tree: tree)
      print("0302 M " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
      return tree
    }
    let before = try await recordMarkdown("before", edited)
    try expect(before == editedTree, "Redo changed the generated tree")
    editSpecButton.performClick(nil)
    try await settle()
    guard let editor = testMarkdownSheet, editor.source.string == edited else {
      throw Failure("Edit Markdown did not show the current source")
    }
    let extra = " Review the updated toolbar and confirm that saved designs reopen with their latest edits."
    let end = NSMaxRange((edited as NSString).range(of: "workspace."))
    editor.source.insertText(extra, replacementRange: NSRange(location: end, length: 0))
    editor.apply.performClick(nil)
    try await settle()
    try await waitFor("Paragraph edit did not close the editor") { testMarkdownSheet == nil }
    let wrapped = edited.replacingOccurrences(of: "workspace.", with: "workspace." + extra)
    let after = try await recordMarkdown("edited", wrapped)
    key(6, "z", .command)
    try await settle()
    let restoredSpec = try await recordMarkdown("undo", edited)
    try expect(restoredSpec == before, "Undo did not restore generated blocks and bounds")
    key(6, "z", [.command, .shift])
    try await settle()
    let repeated = try await recordMarkdown("redo", wrapped)
    try expect(repeated == after, "Redo did not restore generated blocks and bounds")
    try await reopen("fig")
    let reopenedTree = try await recordMarkdown("reopen", wrapped)
    try expect(reopenedTree == after, "FIG lost the generated tree and bounds")
    try capture("0302-macos-spec.png")
    print("Design R draws Rectangle; D places Spec; empty source refused; Markdown undo/redo and FIG reopen preserve source and tree")

    let links = try String(contentsOf: folder.appendingPathComponent("spec-links.md"), encoding: .utf8)
    editSpecButton.performClick(nil)
    try await settle()
    guard let linksEditor = testMarkdownSheet else { throw Failure("Missing link editor") }
    linksEditor.source.string = links
    linksEditor.apply.performClick(nil)
    try await settle()
    try await waitFor("Link edit did not close the editor") { testMarkdownSheet == nil }
    for phase in ["edited", "reopen"] {
      if phase == "reopen" { try await reopen("fig") }
      if state?.specTarget == nil { try await draw(center(spec)) }
      let row = try await selected("SPEC")
      let source = try await markdown()
      try expect(row.id == spec.id && source == links, "Changed link source or spec at " + phase)
      guard let engine else { throw Failure("Missing link document") }
      let blocks: [LinkTrace.Block] = try await engine.request(["op": "testSpecLinks", "id": row.id])
      let entry = LinkTrace(phase: phase, markdown: source, blocks: blocks)
      print("0302 L " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
    }
    try capture("0302-macos-links.png")

    try await submit(["kind": "variableCollectionAdd", "name": "Theme"])
    let tokens = try String(contentsOf: folder.appendingPathComponent("spec-tokens.md"), encoding: .utf8)
    editSpecButton.performClick(nil)
    try await settle()
    guard let tokensEditor = testMarkdownSheet else { throw Failure("Missing token editor") }
    tokensEditor.source.string = tokens
    tokensEditor.apply.performClick(nil)
    try await settle()
    try await waitFor("Token edit did not close the editor") { testMarkdownSheet == nil }
    @discardableResult
    func recordTokens(_ phase: String) async throws -> TokenSnapshot {
      if state?.specTarget == nil { try await draw(center(spec)) }
      guard let engine, let state, state.specTarget == spec.id else { throw Failure("Missing token spec") }
      let source = try await markdown()
      let result: TokenSnapshot = try await engine.request(["op": "testSpecTokens", "id": spec.id,
        "phase": phase, "markdown": source, "undo": state.undo ?? "", "redo": state.redo ?? ""])
      print("0302 T " + result.trace)
      try expect(source == tokens, "Changed token source at " + phase)
      return result
    }
    func tokenHistory(_ edit: String) async throws {
      key(6, "z", .command)
      try await settle()
      try await recordTokens("undo-" + edit)
      key(6, "z", [.command, .shift])
      try await settle()
      try await recordTokens("redo-" + edit)
    }
    let theme = try await recordTokens("missing")
    try await submit(["kind": "variableAdd", "type": "COLOR", "collectionId": theme.collectionId,
      "name": "colors/accent", "value": ["r": 0, "g": 0.4, "b": 1, "a": 1]])
    guard let accent = try await recordTokens("resolved").variableId else { throw Failure("Missing accent") }
    try await tokenHistory("add")
    try await submit(["kind": "variableValue", "id": accent, "modeId": theme.modeId,
      "value": ["r": 0.6, "g": 0.2, "b": 1, "a": 1]])
    try await recordTokens("changed")
    try await tokenHistory("change")
    try await reopen("fig")
    try await recordTokens("reopen")
    try capture("0302-macos-tokens.png")

    func exportSpec(_ target: [String: Any]) async throws -> SpecExport {
      guard let engine, let state else { throw Failure("Missing export document") }
      return try await engine.request(["op": "export", "target": target,
        "revision": state.revision, "visit": state.visit])
    }
    let target: [String: Any] = ["scope": "selection", "nodeIds": [spec.id]]
    try await submit(["kind": "exportSetting", "target": target, "op": "add"])
    var design: SpecExport?
    for format in ["md", "spec", "design-md"] {
      try await submit(["kind": "exportSetting", "target": target, "op": "format", "index": 0, "format": format])
      let file = try await exportSpec(target)
      let entry = ["format": format, "data": String(decoding: file.data, as: UTF8.self), "fileName": file.fileName]
      print("0302 E " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
      if format == "design-md" { design = file }
    }

    guard let design, design.fileName == "DESIGN.md" else { throw Failure("Missing DESIGN.md export") }
    newDesign()
    try await settle()
    try await submit(["kind": "specPlaceMarkdown", "name": "DESIGN", "designSystem": true,
                      "markdown": String(decoding: design.data, as: UTF8.self), "x": 0, "y": 0])
    let placed = try await selected("SPEC")
    guard let designEngine = engine else { throw Failure("Missing DESIGN.md document") }
    let imported: TokenSnapshot = try await designEngine.request(["op": "testSpecTokens", "id": placed.id,
                                                                  "markdown": try await markdown()])
    print("0302 D " + imported.trace)
    try capture("0302-macos-design-md.png")

    newDesign()
    try await settle()
    guard let badgeEngine = engine else { throw Failure("Missing Badge document") }
    let badgeSource: String = try await badgeEngine.request(["op": "testSeedBadge"])
    try await submit(["kind": "specPlaceMarkdown", "markdown": badgeSource, "x": 180, "y": 0])
    let badgeSpec = try await selected("SPEC")
    let badgeTarget: [String: Any] = ["scope": "selection", "nodeIds": [badgeSpec.id]]
    try await submit(["kind": "exportSetting", "target": badgeTarget, "op": "add"])
    try await submit(["kind": "exportSetting", "target": badgeTarget, "op": "format", "index": 0, "format": "spec"])
    @discardableResult
    func recordInstance(_ phase: String) async throws -> InstanceSnapshot {
      guard let engine else { throw Failure("Missing instance spec") }
      let result: InstanceSnapshot = try await engine.request(["op": "testSpecInstance", "id": badgeSpec.id,
        "phase": phase, "markdown": try await markdown()])
      print("0302 I " + result.trace)
      let bundle = try await exportSpec(badgeTarget)
      let entry = ["phase": phase, "data": String(decoding: bundle.data, as: UTF8.self), "fileName": bundle.fileName]
      print("0302 B " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
      return result
    }
    let initial = try await recordInstance("placed")
    try await submit(["kind": "instanceSwap", "id": initial.iconId, "componentId": initial.minusId])
    try await recordInstance("swapped")
    key(6, "z", .command)
    try await settle()
    try await recordInstance("undo")
    key(6, "z", [.command, .shift])
    try await settle()
    try await recordInstance("redo")
    try await reopen("fig")
    try await submit(["kind": "select", "ids": [badgeSpec.id]])
    try await recordInstance("reopen")
    try capture("0302-macos-instance.png")

    newBoard()
    try await settle()
    try expect(state?.boardMode == true, "New Board did not open a board")
    try expect(boardTools.first(where: { $0.0 == .spec })?.1.isHidden == true && editSpecButton.isHidden,
               "Board must hide Spec and Edit Markdown")
    key(2, "d")
    try expect(drawTool == nil, "Board D must not arm Spec")
    print("Negative control: D in board does not arm Spec, and its controls are hidden")
    key(15, "r")
    guard let boardTool = drawTool, boardTool == .shapeWithText else {
      throw Failure("Board R must arm Shape")
    }
    try await draw(CGPoint(x: 90, y: 75), CGPoint(x: 230, y: 150))
    let a = try await selected("SHAPE_WITH_TEXT")
    try await recordMode(boardTool, a)
    key(53, "\u{1b}")
    try await settle()
    key(1, "s")
    try expect(drawTool == .sticky, "Board S must arm Sticky")
    try await draw(CGPoint(x: 370, y: 210))
    let b = try await selected("STICKY")
    key(53, "\u{1b}")
    try await settle()
    key(7, "x")
    try expect(drawTool == .connector, "Board X must arm Connector")
    try await draw(center(a), center(b))
    try expect(drawTool == .connector && state?.selection.isEmpty == true,
               "Connector draw must keep the connector tool armed with nothing selected")
    key(9, "v")
    try await settle()
    try expect(drawTool == nil, "V must return to Select after drawing a connector")
    guard let connector = state?.rows.first(where: { $0.connector != nil }) else {
      throw Failure("Expected one connector")
    }
    try expect(connector.connector?.start?.nodeId == a.id && connector.connector?.end?.nodeId == b.id,
               "Connector did not bind both nodes")
    try await recordConnector("connected", a, b, connector)
    let p = center(a)
    try await draw(p, CGPoint(x: p.x + 15, y: p.y + 42))
    guard let moved = state?.rows.layer(a.id), moved.y != a.y,
          let routed = state?.rows.layer(connector.id)?.connector, let path = routed.path,
          path != connector.connector?.path, routed.start?.nodeId == a.id, routed.end?.nodeId == b.id else {
      throw Failure("Move did not synchronously reroute the connector")
    }
    try await recordConnector("moved", a, b, connector)
    key(117, "\u{7f}")
    try await settle()
    try expect(state?.rows.layer(a.id) == nil && state?.rows.layer(connector.id) == nil,
               "Delete did not remove shape and dependent connector")
    try await recordConnector("deleted", a, b, connector)
    key(6, "z", .command)
    try await settle()
    let restored = state?.rows.layer(connector.id)?.connector
    try expect(restored?.start?.nodeId == a.id && restored?.end?.nodeId == b.id && restored?.path == path,
               "Undo did not restore the connector's bindings and route")
    try await recordConnector("restored", a, b, connector)

    func reopenBoard(_ phase: String, expectedPath: String) async throws {
      try await reopen("jam")
      guard let state, state.boardMode, !state.dirty, state.undo == nil, state.redo == nil,
            let shape = state.rows.layer(a.id), let sticky = state.rows.layer(b.id),
            let link = state.rows.layer(connector.id)?.connector,
            link.start?.nodeId == a.id, link.end?.nodeId == b.id, link.path == expectedPath,
            try await node(shape).type == "SHAPE_WITH_TEXT", try await node(sticky).type == "STICKY" else {
        throw Failure("Expected a clean board with the original layers, bindings and route at " + phase)
      }
      try await recordConnector(phase, a, b, connector)
    }
    try await reopenBoard("jam-reopen", expectedPath: path)
    try await draw(center(moved), center(a))
    guard let rerouted = state?.rows.layer(connector.id)?.connector?.path, rerouted != path,
          rerouted == connector.connector?.path else {
      throw Failure("Moving the reopened shape back did not restore the original route")
    }
    try await recordConnector("jam-moved", a, b, connector)
    try await reopenBoard("jam-resaved", expectedPath: rerouted)

    key(1, "S", .shift)
    try expect(drawTool == .section, "Board Shift+S must arm Section")
    try await draw(CGPoint(x: 65, y: 320), CGPoint(x: 235, y: 445))
    _ = try await selected("SECTION")

    let shortcuts: [(String, [UInt16], String)] = [
      ("-", [27], "UNORDERED"), ("*", [28], "UNORDERED"), ("1.", [18, 47], "ORDERED"),
      ("[]", [33, 30], "CHECKLIST"), ("[ ]", [33, 49, 30], "CHECKLIST"), ("[x]", [33, 7, 30], "CHECKLIST+"),
    ]
    var lists = [String: GraphNode]()
    for (index, entry) in shortcuts.enumerated() {
      let (prefix, codes, list) = entry
      guard let text = boardTools.first(where: { $0.0 == .text })?.1, !text.isHidden else {
        throw Failure("Board Text button is not visible")
      }
      text.performClick(nil)
      let x = CGFloat(565 + (index % 2) * 145), y = CGFloat(80 + (index / 2) * 80)
      try await draw(CGPoint(x: x, y: y), CGPoint(x: x + 125, y: y + 28))
      let row = try await selected("TEXT")
      key(36, "\r")
      try await settle()
      for (character, code) in zip(prefix, codes) {
        key(code, String(character), character == "*" ? .shift : [])
        try await settle()
      }
      key(49, " ")
      try await settle()
      let converted = try await node(row)
      try expect(converted.lists == [list] && selectedText?.offset == 0,
                 "Could not convert the typed list prefix " + prefix)
      key(11, "b")
      try await settle()
      key(53, "\u{1b}")
      try await settle()
      lists[row.id] = try await node(row)
    }
    key(15, "r")
    guard let thinTool = drawTool, thinTool == .shapeWithText else {
      throw Failure("Board R must arm Shape for a thin drag")
    }
    try await draw(CGPoint(x: 250, y: 420), CGPoint(x: 365, y: 422))
    let thin = try await selected("SHAPE_WITH_TEXT")
    try await recordMode(thinTool, thin, thin: true)
    key(53, "\u{1b}")
    try await settle()
    let thinNode = try await node(thin)
    try await reopen("jam")
    guard let reopenedThin = state?.rows.layer(thin.id) else { throw Failure("JAM lost the thin shape") }
    let reopenedThinNode = try await node(reopenedThin)
    try expect(reopenedThinNode == thinNode, "JAM changed the thin shape")
    print("JAM reopen preserves thin shape bounds")
    let reopened = state?.rows.layer(connector.id)?.connector
    try expect(state?.boardMode == true && reopened?.start?.nodeId == a.id && reopened?.end?.nodeId == b.id &&
               reopened?.path == rerouted, "JAM lost document kind, connector bindings or route")
    for (id, before) in lists {
      guard let row = state?.rows.layer(id) else { throw Failure("JAM lost a text node") }
      let after = try await node(row)
      try expect(before == after, "JAM lost text or list metadata")
    }
    try capture("0302-macos-board.png")
    print("Board R/S/X/Shift+S create board nodes; move and delete/undo restore connector routing; six typed lists and JAM reopen preserve metadata")

    newBoard()
    try await settle()
    func typeWord(_ letters: [(UInt16, String)]) async throws {
      for (code, ch) in letters {
        key(code, ch)
        try await settle()
      }
    }
    func recordPostDraw(_ entry: PostDrawTrace) throws {
      print("0302 P " + String(decoding: try JSONEncoder().encode(entry), as: UTF8.self))
    }
    func childText(_ row: Layer) async throws -> String {
      let g = try await node(row)
      return g.children.first(where: { $0.type == "TEXT" })?.text ?? ""
    }

    key(15, "r")
    try await draw(CGPoint(x: 90, y: 75), CGPoint(x: 230, y: 150))
    let shapeEditing = selectedText != nil
    let shapeTool = drawTool?.rawValue ?? "SELECT"
    try await typeWord([(15, "r"), (1, "s")])
    key(53, "\u{1b}")
    try await settle()
    let postShape = try await selected("SHAPE_WITH_TEXT")
    let postShapeNode = try await node(postShape)
    try recordPostDraw(PostDrawTrace(
      step: "shape", editingBeforeEscape: shapeEditing, toolAfterDraw: shapeTool,
      selectionCountAfterEscape: state?.selection.count ?? 0,
      text: try await childText(postShape), box: postShapeNode.box,
      selectionCountAfterDraw: nil, toolAfterV: nil))

    key(1, "s")
    try await draw(CGPoint(x: 370, y: 210))
    let stickyClickEditing = selectedText != nil
    let stickyClickTool = drawTool?.rawValue ?? "SELECT"
    try await typeWord([(15, "r"), (7, "x")])
    let stickyOwner = try await selected("STICKY")
    let stickyGraph = try await node(stickyOwner)
    guard let label = stickyGraph.children.first(where: { $0.type == "TEXT" }),
          let axes = selectedText?.axes else { throw Failure("Missing sticky label placement") }
    try expect(abs(axes[4] - label.box[0]) < 0.01 && abs(axes[5] - label.box[1]) < 0.01,
               "Caret must include the sticky label inset")
    try await draw(CGPoint(x: stickyOwner.x + axes[4] + 1, y: stickyOwner.y + axes[5] + 5))
    try expect(selectedText?.offset == 0 && state?.selected?.id == stickyOwner.id,
               "Clicking the start of the label must move the caret without leaving editing")
    key(53, "\u{1b}")
    try await settle()
    let postStickyClick = try await selected("STICKY")
    let postStickyClickNode = try await node(postStickyClick)
    try recordPostDraw(PostDrawTrace(
      step: "stickyClick", editingBeforeEscape: stickyClickEditing, toolAfterDraw: stickyClickTool,
      selectionCountAfterEscape: state?.selection.count ?? 0,
      text: try await childText(postStickyClick), box: postStickyClickNode.box,
      selectionCountAfterDraw: nil, toolAfterV: nil))

    key(1, "s")
    try await draw(CGPoint(x: 90, y: 310), CGPoint(x: 230, y: 410))
    let stickyDragEditing = selectedText != nil
    let stickyDragTool = drawTool?.rawValue ?? "SELECT"
    try await typeWord([(1, "s"), (7, "x")])
    key(53, "\u{1b}")
    try await settle()
    let postStickyDrag = try await selected("STICKY")
    let postStickyDragNode = try await node(postStickyDrag)
    try recordPostDraw(PostDrawTrace(
      step: "stickyDrag", editingBeforeEscape: stickyDragEditing, toolAfterDraw: stickyDragTool,
      selectionCountAfterEscape: state?.selection.count ?? 0,
      text: try await childText(postStickyDrag), box: postStickyDragNode.box,
      selectionCountAfterDraw: nil, toolAfterV: nil))

    key(7, "x")
    try await draw(center(postShape), center(postStickyClick))
    let connTool = drawTool?.rawValue ?? "SELECT"
    let connSelCount = state?.selection.count ?? 0
    key(9, "v")
    try await settle()
    let connToolAfterV = drawTool?.rawValue ?? "SELECT"
    try capture("0302-macos-post-draw.png")
    try recordPostDraw(PostDrawTrace(
      step: "connector", editingBeforeEscape: nil, toolAfterDraw: connTool,
      selectionCountAfterEscape: nil, text: nil, box: nil,
      selectionCountAfterDraw: connSelCount, toolAfterV: connToolAfterV))
    try await draw(center(postStickyClick))
    try expect(state?.selected?.id == postStickyClick.id, "Expected sticky for link inspection")
    linkField.stringValue = "https://example.org/"
    editLink(linkField)
    try await settle()
    try expect(state?.textLink?.value == "https://example.org/", "Inspector lost generated label link")
  }
}
