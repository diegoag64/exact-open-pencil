extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"]! }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSave() { saveCopy() }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) { completion(folder.appendingPathComponent("icon.fig")) }
  private func holdDialogSave() async throws {}

  func testOpen() {
    Task { @MainActor in
      do { try await verifyIconPicker() }
      catch { fputs("\(error)\n", stderr); exit(1) }
    }
  }

  private func verifyIconPicker() async throws {
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure("Icon picker " + label + ": " + notice.stringValue) }
    }
    func waitFor(_ label: String, _ ready: () -> Bool) async throws {
      for _ in 0..<300 {
        layoutSubtreeIfNeeded()
        if ready() { return }
        try await Task.sleep(for: .milliseconds(10))
      }
      throw Failure("Timed out waiting for " + label + ": " + notice.stringValue)
    }
    func settle() async throws { try await waitFor("document") { !busy } }
    func control(_ id: String, in view: NSView) -> NSView? {
      if view.accessibilityIdentifier() == id { return view }
      for child in view.subviews {
        if let found = control(id, in: child) { return found }
      }
      return nil
    }
    func capture(_ name: String) throws {
      guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Icon capture") }
      cacheDisplay(in: bounds, to: rep)
      guard let png = rep.representation(using: .png, properties: [:]) else { throw Failure("Icon PNG") }
      try png.write(to: folder.appendingPathComponent(name))
    }
    newDesign()
    try await waitFor("Design inspector") { !busy && superview?.bounds.height == 902 }
    guard let insert = control("insert-icon", in: inspectorContent) as? NSButton,
          !insert.isHiddenOrHasHiddenAncestor, insert.isEnabled, insert.title == "Insert icon"
      else { throw Failure("Insert icon control missing in Design inspector") }
    split(down: false)
    try await settle()
    zoomActive(to: 4)
    try await settle()
    try expect(state?.activePane == 1 && panes.count == 2, "split pane")
    let right = panes[1].bounds
    wheelInput(at: CGPoint(x: right.midX, y: right.midY), dx: -40, dy: 20, flags: [])
    try await settle()
    let pane = panes[1]
    let center = pane.unproject(CGPoint(x: pane.bounds.midX, y: pane.bounds.midY))
    let left = panes[0]
    try expect(pane.scale == 4 && center != left.unproject(CGPoint(x: left.bounds.midX, y: left.bounds.midY)),
               "distinct pane centers")
    let box = CGRect(x: floor(center.x - 12 + 0.5), y: floor(center.y - 12 + 0.5), width: 24, height: 24)
    try JSONEncoder().encode([box.minX, box.minY]).write(to: folder.appendingPathComponent("position.json"))
    insert.performClick(nil)
    guard let search = control("icon-search", in: inspectorContent) as? NSSearchField,
          let status = control("icon-status", in: inspectorContent) as? NSTextField,
          search.accessibilityLabel() == "Search icons" else { throw Failure("Icon search field missing") }
    func type(_ query: String) throws {
      guard let editor = search.currentEditor() as? NSTextView else { throw Failure("Icon search focus") }
      editor.insertText(query, replacementRange: NSRange(location: 0, length: editor.string.utf16.count))
    }
    func result(_ name: String) -> NSButton? { control("icon-" + name, in: inspectorContent) as? NSButton }
    func findStar() async throws -> NSButton {
      try type("star & moon")
      try await waitFor("filtered results and previews") {
        result("test:star")?.image != nil && result("test:missing")?.image != nil
      }
      try expect(result("test:star")?.image?.isTemplate == true &&
                 result("test:missing")?.image?.isTemplate == false, "preserve flag colors and tint the star")
      guard let star = result("test:star"), star.accessibilityLabel() == "test:star",
            !star.isHiddenOrHasHiddenAncestor, star.isEnabled, result("../escape:x") == nil
        else { throw Failure("Icon search results") }
      return star
    }
    try type("empty")
    try await waitFor("empty results") { status.stringValue == "No icons found." }
    try type("offline")
    try await waitFor("search failure") { status.stringValue == "Icons could not be loaded." }
    let stale = try await findStar()
    try expect(result("test:missing")?.nextKeyView === photoButton, "Tab from last result to Insert photo")
    try type("empty")
    stale.performClick(nil)
    try expect(result("test:star") == nil, "stale result after typing")
    (search.currentEditor() as? NSTextView)?.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try expect(search.isHiddenOrHasHiddenAncestor && window?.firstResponder === self &&
               !busy && state?.revision == 0, "Escape")
    try expect(insert.nextKeyView === search && search.nextKeyView === photoButton, "Tab path after closing icons")
    insert.performClick(nil)
    _ = try await findStar()
    guard let missing = result("test:missing") else { throw Failure("Missing icon fixture") }
    missing.performClick(nil)
    try await settle()
    try expect(state?.revision == 0 && notice.stringValue.contains("The icon could not be inserted."), "missing icon")
    insert.performClick(nil)
    let star = try await findStar()
    try expect(!notice.stringValue.contains("could not be inserted"), "retry clears prior error")
    try capture("icon-picker.png")
    star.performClick(nil)
    try await settle()
    try expect(state?.revision == 1 && state?.selected?.name == "star" && state?.selected?.box == box,
               "single centered placement, expected \(box), got \(String(describing: state?.selected?.box))")
    try expect(window?.firstResponder === self && search.isHiddenOrHasHiddenAncestor, "canvas focus")
    history("undo")
    try await settle()
    try expect(state?.revision == 2 && state?.rows.isEmpty == true && state?.dirty == false, "one Undo")
    history("redo")
    try await settle()
    try expect(state?.revision == 3 && state?.selected?.box == box, "one Redo")
    try capture("icon-placed.png")
    saveCopy()
    try await waitFor("saved FIG") { !busy && state?.dirty == false }
    print("Passed background icon picker: search, previews, Escape, refusal, centered insert, Undo/Redo, save")
  }
}
