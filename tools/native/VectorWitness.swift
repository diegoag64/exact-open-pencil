extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) {
    completion(trial == "vector-host-replay" ? folder.appendingPathComponent("output.fig") : nil)
  }
  private func holdDialogSave() async throws {}
  func testSave() {
    if trial == "vector-host-replay" { saveCopy() }
  }

  func testOpen() {
    Task { @MainActor in
      do {
        if trial == "vector-shared-inspector" {
          open(folder.appendingPathComponent("vector-inspector.fig"))
        } else if trial == "vector-host-replay" {
          open(folder.appendingPathComponent("input.fig"))
        } else if trial == "vectorize-image" {
          open(folder.appendingPathComponent("vectorize.fig"))
        } else {
          newDesign()
        }
        try await settleVector()
        for _ in 0..<100 {
          if superview?.bounds.height == 902 { break }
          try await Task.sleep(for: .milliseconds(10))
        }
        guard superview?.bounds.height == 902 else { throw Failure("Editor did not replace Home") }
        layoutSubtreeIfNeeded()
        guard let window, window.makeFirstResponder(self) else { throw Failure("Vector witness responder") }
        if trial == "vector-host-replay" {
          try await captureVectorOutputs()
          return
        }
        if trial == "svg-placement" {
          try await verifySVGPlacement()
          return
        }
        var intents = [[String: Any]]()
        engine?.witnessNativeReply = { request in
          if let intent = request["intent"] as? [String: Any], intent["kind"] as? String == "vector" {
            intents.append(intent)
          }
        }

        @MainActor func key(_ code: UInt16, _ text: String, _ modifiers: NSEvent.ModifierFlags = []) {
          keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: modifiers,
            timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: text,
            charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
        }
        @MainActor func pointer(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat,
                                _ modifiers: NSEvent.ModifierFlags = [], clicks: Int = 1) {
          let point = singlePane.project(CGRect(x: x, y: y, width: 0, height: 0)).origin
          let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: modifiers,
            timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1,
            clickCount: clicks, pressure: 1)!
          switch type {
          case .leftMouseDown: mouseDown(with: event)
          case .leftMouseDragged: mouseDragged(with: event)
          case .rightMouseDown: rightMouseDown(with: event)
          case .mouseMoved: mouseMoved(with: event)
          default: mouseUp(with: event)
          }
        }
        @MainActor func snapshot(_ view: NSView, in area: CGRect? = nil) throws -> Data {
          view.layoutSubtreeIfNeeded()
          let rect = area ?? view.bounds
          guard let bitmap = view.bitmapImageRepForCachingDisplay(in: rect) else {
            throw Failure("Missing bitmap capture")
          }
          view.cacheDisplay(in: rect, to: bitmap)
          guard let png = bitmap.representation(using: .png, properties: [:]) else {
            throw Failure("Missing PNG representation")
          }
          return png
        }

        guard let before = state else { throw Failure("Missing initial vector state") }

        if trial == "vectorize-image" {
          let svg = """
          <svg viewBox="0 0 96 72"><path fill="#275adb" d="M4 4H92V68H4Z"/><path fill="#ffd143" d="M12 24H28V40H12Z"/></svg>
          """
          guard let photo = before.rows.first(where: { $0.name == "Raster artwork" }) else {
            throw Failure("Missing raster artwork")
          }
          var menu: NSMenu?
          var target = photo
          presentVectorizeMenu = { captured, _, _ in menu = captured }
          defer { presentVectorizeMenu = { NSMenu.popUpContextMenu($0, with: $1, for: $2) } }
          @MainActor func rightClick() async throws {
            menu = nil
            pointer(.rightMouseDown, target.worldBox.midX, target.worldBox.midY)
            try await settleVector()
          }
          @MainActor func convert() async throws {
            try await rightClick()
            guard let item = menu?.item(withTitle: "Convert to vector"), let action = item.action,
                  NSApp.sendAction(action, to: item.target, from: item) else {
              throw Failure("Missing native Convert to vector menu action")
            }
          }
          @MainActor func awaitConversion() async throws {
            for _ in 0..<200 {
              if vectorizing.isEmpty && !busy { return }
              try await Task.sleep(for: .milliseconds(10))
            }
            throw Failure("Conversion did not finish")
          }
          try await rightClick()
          guard menu == nil, state?.selection == [photo.id], state?.canVectorizeImage == true else {
            throw Failure("Unavailable provider offered conversion or raster was not selected")
          }
          @MainActor func artworkPixels() throws -> Data {
            let center = singlePane.project(photo.worldBox)
            return try snapshot(self, in: CGRect(x: floor(center.midX) - 8, y: floor(center.midY) - 8,
                                                 width: 16, height: 16))
          }
          let original = try artworkPixels()
          var mode = "failure"
          var calls = 0
          var release: CheckedContinuation<String, Never>?
          vectorizeProvider = { { png in
            calls += 1
            guard png.starts(with: [137, 80, 78, 71]) else { throw Failure("Missing native PNG") }
            switch mode {
            case "failure": throw Failure("Fixture vectorization failed")
            case "invalid": return "not SVG"
            case "wait": return await withCheckedContinuation { release = $0 }
            default: return svg
            }
          } }
          defer { vectorizeProvider = { nil } }
          try await convert()
          try await awaitConversion()
          guard notice.stringValue == "Fixture vectorization failed", state?.revision == before.revision,
                state?.undo == nil, state?.selection == [photo.id] else {
            throw Failure("Provider failure changed native state")
          }
          mode = "invalid"
          try await convert()
          try await awaitConversion()
          guard notice.stringValue.contains("vector-refused"), state?.revision == before.revision,
                state?.undo == nil, state?.selection == [photo.id], try artworkPixels() == original else {
            throw Failure("Invalid SVG changed native state")
          }
          mode = "wait"
          try await convert()
          for _ in 0..<200 {
            if release != nil { break }
            try await Task.sleep(for: .milliseconds(10))
          }
          guard let release else { throw Failure("Provider did not suspend") }
          try await rightClick()
          guard menu == nil, calls == 3 else { throw Failure("Pending conversion was offered again") }
          changePage(next: true)
          try await settleVector()
          guard state?.page != before.page else { throw Failure("Pending provider blocked navigation") }
          changePage(next: false)
          try await settleVector()
          try await rightClick()
          guard menu == nil, state?.selection == [photo.id], state?.visit != before.visit else {
            throw Failure("Returning to raster did not establish a new page visit")
          }
          release.resume(returning: svg)
          try await awaitConversion()
          guard state?.rows.first?.id == photo.id, state?.revision == before.revision, state?.undo == nil else {
            throw Failure("Stale native conversion replaced artwork")
          }
          mode = "success"
          try await convert()
          try await awaitConversion()
          guard let result = state, let frame = result.selected, frame.frame == true, frame.id != photo.id,
                let children = frame.parts ?? frame.contents, children.count == 2,
                result.revision == before.revision + 1, !result.canVectorizeImage else {
            throw Failure("Missing selected native vector frame")
          }
          let replacement = try artworkPixels()
          guard replacement != original else { throw Failure("Conversion did not change pixels") }
          try snapshot(self).write(to: folder.appendingPathComponent("native-image-vectorized.png"))
          apply(["kind": "select", "ids": [children[0].id]])
          try await settleVector()
          guard !(state?.vectorVertices?.isEmpty ?? true) else { throw Failure("Vector child is not editable") }
          history("undo")
          try await settleVector()
          guard state?.selection == [photo.id], state?.canVectorizeImage == true, state?.undo == nil else {
            throw Failure("Native undo did not restore raster selection and history")
          }
          guard try artworkPixels() == original else { throw Failure("Native undo did not restore raster pixels") }
          history("redo")
          try await settleVector()
          guard state?.selection == [frame.id] else { throw Failure("Native redo did not restore frame selection") }
          guard try artworkPixels() == replacement else { throw Failure("Native redo did not restore vector pixels") }
          print("Passed background canvas image vectorization, refusals and history")

          changePage(next: true)
          try await settleVector()
          changePage(next: true)
          try await settleVector()
          guard let parent = state?.rows.last, parent.name == "Plain frame",
                let nestedPhoto = parent.contents?.first, nestedPhoto.name == "Raster artwork" else {
            throw Failure("Missing raster in non-leading frame")
          }
          target = nestedPhoto
          try await convert()
          try await awaitConversion()
          guard let nested = state, let parent = nested.rows.last,
                let rows = parent.contents, rows.contains(where: { $0.name == "Existing sibling" }),
                let converted = rows.first, let path = converted.contents?.last,
                path.name == "path 2", path.axes != nil else {
            throw Failure("Nested conversion lost sibling rows or path placement")
          }
          let center = CGPoint(x: path.worldBox.midX, y: path.worldBox.midY)
          guard nested.layerHit(in: 0, at: center, scale: singlePane.scale, deep: true)?.id == path.id else {
            throw Failure("Transformed nested path did not hit")
          }
          print("Passed background nested vectorization sibling and transformed path hits")
          return
        }

        if trial == "vector-frame-boolean" {
          @MainActor func create(_ name: String, _ x: Int, _ y: Int, _ w: Int, _ h: Int,
                                 parent: String? = nil) async throws -> String {
            var intent: [String: Any] = ["kind": "create", "shape": parent == nil ? "FRAME" : "RECTANGLE",
              "name": name, "x": x, "y": y, "width": w, "height": h]
            if let parent { intent["parentId"] = parent }
            apply(intent)
            try await settleVector()
            guard let id = state?.selection.first else { throw Failure("Missing " + name) }
            return id
          }
          let frame = try await create("Artwork", 120, 100, 220, 160)
          let base = try await create("Base", 24, 20, 100, 74, parent: frame)
          let cutter = try await create("Cutter", 56, 40, 44, 34, parent: frame)
          @MainActor func children() -> [Layer] {
            let row = state?.rows.first(where: { $0.id == frame })
            return row?.parts ?? row?.contents ?? []
          }
          guard children().map(\.id) == [base, cutter], state?.selection == [cutter]
          else { throw Failure("Missing sibling rectangle rows") }
          pointer(.leftMouseDown, 168, 135, .shift)
          pointer(.leftMouseUp, 168, 135, .shift)
          try await settleVector()
          guard state?.selection == [cutter, base] else { throw Failure("Frame sibling selection") }
          vectorBoolean("SUBTRACT")
          try await settleVector()
          guard state?.revision == before.revision + 4, let result = state?.selection.first,
                children().map(\.id) == [result], let layer = children().first,
                layer.parentId == frame, [layer.x, layer.y, layer.width, layer.height] == [144, 120, 100, 74]
          else { throw Failure("Frame Subtract did not create a correctly placed child") }
          history("undo")
          try await settleVector()
          guard state?.selection == [cutter, base], children().map(\.id) == [base, cutter]
          else { throw Failure("Frame Subtract undo") }
          history("redo")
          try await settleVector()
          guard state?.selection == [result], children().map(\.id) == [result]
          else { throw Failure("Frame Subtract redo") }
          if let content = window.contentView {
            try snapshot(content).write(to: folder.appendingPathComponent("nested-frame-boolean.png"))
          }
          print("Passed background nested frame Boolean authoring and history")
          return
        }

        @MainActor func inspectorControl(_ identifier: String) throws -> NSControl {
          guard let control = inspectorContent.subviews.first(where: {
            $0.accessibilityIdentifier() == identifier
          }) as? NSControl else { throw Failure("Missing vector inspector control: " + identifier) }
          return control
        }
        @MainActor func field<T: NSControl>(_ identifier: String) throws -> T {
          guard let control = try inspectorControl(identifier) as? T, !control.isHidden else {
            throw Failure("Unavailable vector inspector control: " + identifier)
          }
          return control
        }
        @MainActor func choose(_ menu: NSPopUpButton, _ cap: String) throws {
          guard let item = menu.itemArray.first(where: { $0.representedObject as? String == cap }),
                item.isEnabled, menu.isEnabled else { throw Failure("Unavailable cap " + cap) }
          menu.select(item)
          guard menu.sendAction(menu.action, to: menu.target) else { throw Failure("Cap action not wired") }
        }

        if trial == "vector-shared-inspector" {
          guard let branch = before.rows.first(where: { $0.name == "Branched path" })?.id,
                let line = before.rows.first(where: { $0.name == "Simple line" })?.id else {
            throw Failure("Missing shared-cap fixture paths")
          }
          let start = try inspectorControl("vector-cap-start")
          let end = try inspectorControl("vector-cap-end")
          let swap = try inspectorControl("vector-swap")
          @MainActor func expectShared(_ value: String, revision: Int) throws {
            let shared: NSPopUpButton = try field("vector-cap-all")
            guard state?.revision == before.revision + revision, state?.vectorEndpoints?.kind == "all",
                  shared.selectedItem?.representedObject as? String == value,
                  start.isHidden, end.isHidden, swap.isHidden else {
              throw Failure("Expected shared cap \(value) without pair controls at revision \(revision)")
            }
          }
          @MainActor func setShared(_ cap: String, revision: Int, ids: [String]) async throws {
            let shared: NSPopUpButton = try field("vector-cap-all")
            try choose(shared, cap)
            try await settleVector()
            try expectShared(cap, revision: revision)
            guard let intent = intents.last, intent["op"] as? String == "setStrokeEndpoint",
                  intent["end"] as? String == "all", intent["cap"] as? String == cap,
                  Set(intent["ids"] as? [String] ?? []) == Set(ids) else {
              throw Failure("Shared cap did not target the selected paths")
            }
          }
          apply(["kind": "select", "ids": [branch]])
          try await settleVector()
          try expectShared("NONE", revision: 0)
          try await setShared("ROUND", revision: 1, ids: [branch])
          history("undo")
          try await settleVector()
          try expectShared("NONE", revision: 2)
          history("redo")
          try await settleVector()
          try expectShared("ROUND", revision: 3)

          selectAll(nil)
          try await settleVector()
          try expectShared("MIXED", revision: 3)
          let shared: NSPopUpButton = try field("vector-cap-all")
          guard shared.selectedItem?.title == "Mixed", shared.selectedItem?.isEnabled == false,
                try inspectorControl("vector-vertex").isHidden else {
            throw Failure("Mixed selection did not display a disabled Mixed option and hide vertices")
          }
          if let content = window.contentView {
            try snapshot(content).write(to: folder.appendingPathComponent("vector-mixed-inspector.png"))
          }
          try await setShared("SQUARE", revision: 4, ids: [branch, line])
          history("undo")
          try await settleVector()
          try expectShared("MIXED", revision: 5)
          history("redo")
          try await settleVector()
          try expectShared("SQUARE", revision: 6)

          apply(["kind": "select", "ids": [line]])
          try await settleVector()
          let lineStart: NSPopUpButton = try field("vector-cap-start")
          let lineEnd: NSPopUpButton = try field("vector-cap-end")
          guard lineStart.selectedItem?.representedObject as? String == "SQUARE",
                lineEnd.selectedItem?.representedObject as? String == "SQUARE", shared.isHidden else {
            throw Failure("Both simple line endpoints must be Square after the mixed-selection edit")
          }
          apply(["kind": "select", "ids": [String]()])
          try await settleVector()
          guard state?.selection.isEmpty == true, start.isHidden, end.isHidden, shared.isHidden, swap.isHidden else {
            throw Failure("Empty selection left endpoint controls visible")
          }
          print("Passed background branched and mixed vector inspector edits and history")
          return
        }

        if trial == "vector-inspector" {
          key(35, "p")
          for (x, y): (CGFloat, CGFloat) in [(90, 170), (155, 90), (230, 170)] {
            pointer(.leftMouseDown, x, y)
            pointer(.leftMouseUp, x, y)
          }
          key(36, "\r")
          try await settleVector()
          layoutSubtreeIfNeeded()
          let startCap: NSPopUpButton = try field("vector-cap-start")
          let endCap: NSPopUpButton = try field("vector-cap-end")
          let swap: NSButton = try field("vector-swap")
          let vertex: NSPopUpButton = try field("vector-vertex")
          let radius: NSTextField = try field("vector-radius")
          @MainActor func enterRadius(_ text: String) throws {
            guard window.makeFirstResponder(radius), let editor = radius.currentEditor() as? NSTextView else {
              throw Failure("Radius did not accept the field editor")
            }
            editor.selectAll(nil)
            editor.insertText(text, replacementRange: editor.selectedRange())
            guard control(radius, textView: editor, doCommandBy: #selector(NSResponder.insertNewline(_:))) else {
              throw Failure("Radius did not handle Return")
            }
          }
          guard state?.revision == before.revision + 1, !swap.isEnabled else {
            throw Failure("Equal caps must disable Swap")
          }
          try choose(startCap, "ROUND")
          try await settleVector()
          try choose(endCap, "ARROW_EQUILATERAL")
          try await settleVector()
          guard state?.vectorEndpoints?.start == "ROUND", state?.vectorEndpoints?.end == "ARROW_EQUILATERAL",
                swap.isEnabled else { throw Failure("Cap menu did not update the correct endpoint") }
          swap.performClick(nil)
          try await settleVector()
          guard state?.vectorEndpoints?.start == "ARROW_EQUILATERAL", state?.vectorEndpoints?.end == "ROUND",
                state?.revision == before.revision + 4 else { throw Failure("Swap did not update cap menus") }
          vertex.selectItem(withTag: 1)
          guard vertex.sendAction(vertex.action, to: vertex.target) else { throw Failure("Vertex action not wired") }
          try enterRadius("-1")
          try await settleVector()
          guard state?.revision == before.revision + 4, Double(radius.stringValue) == 0 else {
            throw Failure("Invalid radius left revision \(state?.revision ?? -1) and value \(radius.stringValue)")
          }
          try enterRadius("12")
          try await settleVector()
          guard state?.revision == before.revision + 5,
                state?.vectorVertices?.first(where: { $0.index == 1 })?.cornerRadius == 12,
                intents.last?["vertexIndex"] as? Int == 1, intents.last?["radius"] as? Double == 12 else {
            throw Failure("Radius did not update the chosen vertex")
          }
          history("undo")
          try await settleVector()
          guard Double(radius.stringValue) == 0 else { throw Failure("Radius undo did not update inspector") }
          history("redo")
          try await settleVector()
          guard Double(radius.stringValue) == 12 else { throw Failure("Radius redo did not update inspector") }
          if let content = window.contentView {
            try snapshot(content).write(to: folder.appendingPathComponent("vector-inspector.png"))
          }
          print("Passed background vector inspector edits and history")
          return
        }

        if trial == "vector-commands" {
          // Prepare an open pen path and a closed pen path for shell command tests.
          key(35, "p")
          pointer(.leftMouseDown, 90, 90)
          pointer(.leftMouseUp, 90, 90)
          pointer(.leftMouseDown, 190, 110)
          pointer(.leftMouseUp, 190, 110)
          key(36, "\r")
          try await settleVector()
          guard state?.revision == before.revision + 1 else { throw Failure("Command fixture open path") }
          key(35, "p")
          pointer(.leftMouseDown, 270, 100)
          pointer(.leftMouseUp, 270, 100)
          pointer(.leftMouseDown, 345, 110)
          pointer(.leftMouseUp, 345, 110)
          pointer(.leftMouseDown, 305, 175)
          pointer(.leftMouseUp, 305, 175)
          pointer(.leftMouseDown, 275, 102)
          pointer(.leftMouseUp, 275, 102)
          try await settleVector()
          guard state?.revision == before.revision + 2, let rows = state?.rows, rows.count == 2 else {
            throw Failure("Command fixture closed path")
          }
          // Select the first (open) path and give it an asymmetric cap so reverseOpenPath & swapStrokeEndpoints mutate it.
          apply(["kind": "select", "ids": [rows[0].id]])
          try await settleVector()
          apply(["kind": "vector", "op": "setStrokeEndpoint", "ids": [rows[0].id], "end": "start", "cap": "ARROW_LINES"])
          try await settleVector()
          print("vector-commands-ready", rows[0].id, rows[1].id, "sel", state?.selection ?? [])
          fflush(stdout)
          // Wait for shell script to invoke palette commands and log received vector intents.
          for _ in 0..<240 {
            try await Task.sleep(for: .milliseconds(50))
            let ops = intents.compactMap { $0["op"] as? String }
            if ops.contains("flatten") {
              print("vector-commands-ops", ops.joined(separator: ","))
              fflush(stdout)
              return
            }
          }
          let ops = intents.compactMap { $0["op"] as? String }
          throw Failure("Missing shell vector commands, saw: " + ops.joined(separator: ","))
        }

        let blank = try snapshot(self)

        // 1. Pen preview paints and Escape cancels without dispatching.
        key(35, "p")
        pointer(.leftMouseDown, 90, 90)
        pointer(.leftMouseUp, 90, 90)
        pointer(.mouseMoved, 145, 135)
        let preview = try snapshot(self)
        guard preview != blank else { throw Failure("Pen draft did not paint") }
        key(53, "\u{1b}")
        let afterEscape = try snapshot(self)
        guard afterEscape == blank else { throw Failure("Escape left a pen preview") }

        // 2. Incomplete pen path (< 2 anchors) must not dispatch on Enter.
        key(35, "p")
        pointer(.leftMouseDown, 90, 90)
        pointer(.leftMouseUp, 90, 90)
        key(36, "\r")
        try await settleVector()
        guard state?.revision == before.revision, intents.isEmpty else {
          throw Failure("Cancelled or incomplete pen path dispatched")
        }

        // 3. Open pen path with drag tangent, live preview capture, and Enter commit.
        key(35, "p")
        pointer(.leftMouseDown, 90, 90)
        pointer(.leftMouseDragged, 110, 130)
        pointer(.leftMouseUp, 110, 130)
        pointer(.leftMouseDown, 190, 110)
        pointer(.leftMouseUp, 190, 110)
        pointer(.mouseMoved, 225, 140)
        if let content = window.contentView {
          try snapshot(content).write(to: folder.appendingPathComponent("vector-pen-preview.png"))
        }
        guard intents.isEmpty else { throw Failure("Pen anchors committed before Enter") }
        key(36, "\r")
        try await settleVector()
        guard state?.revision == before.revision + 1, intents.count == 1,
              intents[0]["op"] as? String == "penCommit",
              intents[0]["closed"] as? Bool == false,
              let penPoints = intents[0]["points"] as? [[String: Any]], penPoints.count == 2,
              let tangent = penPoints[0]["tangent"] as? [String: Any],
              let dx = tangent["dx"] as? CGFloat, let dy = tangent["dy"] as? CGFloat,
              dx > 0, dy > 0 else {
          throw Failure("Open pen commit failed")
        }
        guard let openPathID = state?.openVectorPath?.id else { throw Failure("Missing open path") }

        // 4. Closed pen path by clicking within 8 screen px of first anchor.
        key(35, "p")
        pointer(.leftMouseDown, 270, 100)
        pointer(.leftMouseUp, 270, 100)
        pointer(.leftMouseDown, 345, 110)
        pointer(.leftMouseUp, 345, 110)
        pointer(.leftMouseDown, 305, 175)
        pointer(.leftMouseUp, 305, 175)
        pointer(.leftMouseDown, 275, 102)
        pointer(.leftMouseUp, 275, 102)
        try await settleVector()
        guard state?.revision == before.revision + 2, intents.count == 2,
              intents[1]["op"] as? String == "penCommit",
              intents[1]["closed"] as? Bool == true,
              let closedPoints = intents[1]["points"] as? [[String: Any]], closedPoints.count == 3 else {
          throw Failure("Closed pen commit failed")
        }

        // 5. Cancelled and empty pencil strokes must not dispatch.
        key(35, "P", .shift)
        pointer(.leftMouseDown, 150, 240)
        pointer(.leftMouseDragged, 220, 265)
        key(53, "\u{1b}")
        pointer(.leftMouseUp, 220, 265)
        try await settleVector()
        guard state?.revision == before.revision + 2, intents.count == 2 else {
          throw Failure("Cancelled pencil stroke dispatched")
        }
        key(35, "P", .shift)
        pointer(.leftMouseDown, 150, 240)
        pointer(.leftMouseUp, 150, 240)
        try await settleVector()
        guard state?.revision == before.revision + 2, intents.count == 2 else {
          throw Failure("Empty pencil stroke dispatched")
        }

        // 6. Pencil Shift straight-line commit + visual capture + undo/redo.
        pointer(.leftMouseDown, 150, 240, .shift)
        pointer(.leftMouseDragged, 190, 260, .shift)
        pointer(.leftMouseDragged, 270, 265, .shift)
        pointer(.leftMouseUp, 270, 265, .shift)
        try await settleVector()
        guard state?.revision == before.revision + 3, intents.count == 3,
              intents[2]["op"] as? String == "pencilCommit",
              intents[2]["straight"] as? Bool == true,
              let pencilPoints = intents[2]["points"] as? [[String: Any]], pencilPoints.count == 3,
              state?.rows.count == 3 else {
          throw Failure("Pencil commit failed")
        }
        if let content = window.contentView {
          try snapshot(content).write(to: folder.appendingPathComponent("vector-drawing.png"))
        }
        history("undo")
        try await settleVector()
        guard state?.rows.count == 2 else { throw Failure("Pencil undo failed") }
        history("redo")
        try await settleVector()
        guard state?.rows.count == 3 else { throw Failure("Pencil redo failed") }

        apply(["kind": "select", "ids": [openPathID]])
        try await settleVector()
        guard let current = state, let network = current.openVectorPath,
              let from = network.endpoints.first, let to = network.endpoints.last else {
          throw Failure("Missing selected open path endpoints")
        }
        let count = intents.count
        let area = singlePane.project(CGRect(x: 70, y: 70, width: 175, height: 90)).integral
        let open = try snapshot(self, in: area)
        key(35, "p")
        pointer(.leftMouseDown, 80, 145)
        pointer(.leftMouseUp, 80, 145)
        pointer(.leftMouseDown, from.x, from.y)
        pointer(.leftMouseUp, from.x, from.y)
        pointer(.leftMouseDown, from.x, from.y, clicks: 2)
        pointer(.leftMouseUp, from.x, from.y, clicks: 2)
        guard penDraft?.points.count == 3, pathEdit == nil, intents.count == count else {
          throw Failure("Double-click replaced an ordinary Pen draft")
        }
        key(53, "\u{1b}")
        guard try snapshot(self, in: area) == open else { throw Failure("Escape left an ordinary Pen draft") }

        key(36, "\r")
        key(35, "p")
        pointer(.leftMouseDown, from.x, from.y)
        pointer(.leftMouseUp, from.x, from.y)
        pointer(.mouseMoved, 225, 155)
        guard try snapshot(self, in: area) != open, intents.count == count else { throw Failure("Missing local resume preview") }
        key(53, "\u{1b}")
        guard try snapshot(self, in: area) == open else { throw Failure("Escape left a resumed preview") }

        key(36, "\r")
        key(35, "p")
        pointer(.leftMouseDown, from.x, from.y)
        pointer(.leftMouseUp, from.x, from.y)
        guard penDraft?.path?.id == openPathID else { throw Failure("Path did not resume before selection change") }
        apply(["kind": "select", "ids": [String]()])
        try await settleVector()
        guard penDraft == nil, pathEdit == nil, state?.revision == current.revision,
              intents.count == count else { throw Failure("Selection change did not discard the local draft") }
        apply(["kind": "select", "ids": [openPathID]])
        try await settleVector()

        pointer(.leftMouseDown, from.x, from.y, clicks: 2)
        pointer(.leftMouseUp, from.x, from.y, clicks: 2)
        key(35, "p")
        pointer(.leftMouseDown, from.x, from.y)
        pointer(.leftMouseUp, from.x, from.y)
        pointer(.leftMouseDown, to.x, to.y)
        pointer(.leftMouseDragged, to.x + 10 / singlePane.scale, to.y)
        pointer(.leftMouseUp, to.x + 10 / singlePane.scale, to.y)
        guard intents.count == count else { throw Failure("Release outside the close target dispatched") }
        pointer(.leftMouseDown, to.x, to.y)
        guard intents.count == count else { throw Failure("Close dispatched before release") }
        let dragX = to.x + 3 / singlePane.scale, dragY = to.y + 4 / singlePane.scale
        pointer(.leftMouseDragged, dragX, dragY)
        pointer(.leftMouseUp, dragX, dragY)
        try await settleVector()
        guard state?.revision == current.revision + 1, state?.selection == [openPathID],
              state?.rows.count == 3, state?.openVectorPath == nil, intents.count == count + 1,
              let close = intents.last, close["op"] as? String == "closeOpenPath",
              close["id"] as? String == openPathID, close["endpoint"] as? Int == from.index,
              let drag = close["tangent"] as? [String: CGFloat], drag["dx", default: 0] > 0,
              drag["dy", default: 0] > 0 else { throw Failure("Resumed in-place closure failed") }
        let closed = try snapshot(self, in: area)
        guard closed != open else { throw Failure("In-place closure did not repaint") }
        try closed.write(to: folder.appendingPathComponent("vector-resumed-close.png"))
        history("undo")
        try await settleVector()
        guard state?.openVectorPath?.id == openPathID, try snapshot(self, in: area) == open else {
          throw Failure("Closure undo did not restore the open path")
        }
        history("redo")
        try await settleVector()
        guard state?.openVectorPath == nil, try snapshot(self, in: area) == closed else {
          throw Failure("Closure redo did not restore the closed path")
        }

        print("Passed background vector gestures")
      } catch {
        print("vector witness failed:", error, notice.stringValue)
        fflush(stdout)
      }
    }
  }

  private func captureVectorOutputs() async throws {
    guard let state, state.rows.count == 1, let layer = state.rows.first else {
      throw Failure("Expected one replay layer")
    }
    testSave()
    try await settleVector()
    let fig = folder.appendingPathComponent("output.fig")
    guard try !Data(contentsOf: fig).isEmpty else { throw Failure("Host did not save FIG") }
    apply(["kind": "select", "ids": [layer.id]])
    try await settleVector()
    guard self.state?.selection == [layer.id] else { throw Failure("Replay layer not selected") }
    let svg = folder.appendingPathComponent("output.svg")
    try await captureSVGExport(to: svg)
    print("Captured macOS FIG and SVG")
  }

  private func settleVector() async throws {
    try await Task.sleep(for: .milliseconds(30))
    while busy { try await Task.sleep(for: .milliseconds(10)) }
  }
}
