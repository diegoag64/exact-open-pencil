extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"]! }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSave() { saveCopy() }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) { completion(folder.appendingPathComponent("photo.fig")) }
  private func holdDialogSave() async throws {}

  func testOpen() {
    Task { @MainActor in
      do { try await verifyPhotoPicker() }
      catch { fputs("\(error)\n", stderr); exit(1) }
    }
  }

  private func verifyPhotoPicker() async throws {
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure("Photo picker " + label + ": " + notice.stringValue) }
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
      guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Photo capture") }
      cacheDisplay(in: bounds, to: rep)
      guard let png = rep.representation(using: .png, properties: [:]) else { throw Failure("Photo PNG") }
      try png.write(to: folder.appendingPathComponent(name))
    }
    newDesign()
    try await waitFor("Design inspector") { !busy && superview?.bounds.height == 902 }
    guard let insert = control("insert-photo", in: inspectorContent) as? NSButton,
          !insert.isHiddenOrHasHiddenAncestor, insert.isEnabled, insert.title == "Insert photo"
      else { throw Failure("Insert photo control missing in Design inspector") }
    split(down: false)
    try await settle()
    zoomActive(to: 2)
    try await settle()
    try expect(state?.activePane == 1 && panes.count == 2, "split pane")
    let right = panes[1].bounds
    wheelInput(at: CGPoint(x: right.midX, y: right.midY), dx: -40, dy: 20, flags: [])
    try await settle()
    let pane = panes[1]
    let center = pane.unproject(CGPoint(x: pane.bounds.midX, y: pane.bounds.midY))
    let left = panes[0]
    try expect(pane.scale == 2 && center != left.unproject(CGPoint(x: left.bounds.midX, y: left.bounds.midY)),
               "distinct pane centers")
    let box = CGRect(x: floor(center.x - 80 + 0.5), y: floor(center.y - 50 + 0.5), width: 160, height: 100)
    try JSONEncoder().encode([box.minX, box.minY]).write(to: folder.appendingPathComponent("position.json"))
    insert.performClick(nil)
    guard let key = control("photo-key", in: inspectorContent) as? NSSecureTextField,
          let service = control("photo-service", in: inspectorContent) as? NSPopUpButton,
          let search = control("photo-search", in: inspectorContent) as? NSSearchField,
          let status = control("photo-status", in: inspectorContent) as? NSTextField,
          let engine, search.accessibilityLabel() == "Search photos", key.accessibilityLabel() == "API key",
          key.currentEditor() != nil, status.stringValue.contains("Enter an API key")
      else { throw Failure("Photo controls or key prompt missing") }
    func type(_ field: NSTextField, _ text: String) throws {
      window?.makeFirstResponder(field)
      guard let editor = field.currentEditor() as? NSTextView else { throw Failure("Photo field focus") }
      editor.insertText(text, replacementRange: NSRange(location: 0, length: editor.string.utf16.count))
    }
    func result(_ index: Int) -> NSButton? { control("photo-result-\(index)", in: inspectorContent) as? NSButton }
    func findSummit() async throws -> NSButton {
      try type(search, "sun & snow")
      try await waitFor("photo previews") { result(0)?.image != nil && result(1)?.image != nil }
      guard let summit = result(0), summit.accessibilityLabel() == "Summit — Mira",
            !summit.isHiddenOrHasHiddenAncestor, summit.isEnabled, result(2) == nil
        else { throw Failure("Unexpected photo results") }
      return summit
    }
    try type(key, "fixture-key-u")
    try type(search, "empty")
    try await waitFor("empty results") { status.stringValue == "No photos found." }
    try type(search, "offline")
    try await waitFor("search failure") { status.stringValue == "Photos could not be loaded." }
    let stale = try await findSummit()
    service.selectItem(at: 1)
    service.sendAction(service.action, to: service.target)
    stale.performClick(nil)
    try expect(key.stringValue.isEmpty && result(0) == nil && !busy, "isolate credentials and invalidate results")
    try type(key, "fixture-key-p")
    try await waitFor("Pexels preview") { result(0)?.image != nil && result(0)?.accessibilityLabel() == "Summit — Lin" }
    service.selectItem(at: 0)
    service.sendAction(service.action, to: service.target)
    try expect(key.stringValue == "fixture-key-u", "restore Unsplash key")
    window?.makeFirstResponder(search)
    (search.currentEditor() as? NSTextView)?.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try expect(search.isHiddenOrHasHiddenAncestor && window?.firstResponder === self &&
               !busy && state?.revision == 0, "Escape")
    insert.performClick(nil)
    _ = try await findSummit()
    guard let bad = result(1) else { throw Failure("Missing invalid photo fixture") }
    bad.performClick(nil)
    try await settle()
    try expect(state?.revision == 0 && notice.stringValue.contains("The photo could not be inserted."), "bad raster")
    insert.performClick(nil)
    let summit = try await findSummit()
    try expect(!notice.stringValue.contains("could not be inserted"), "retry clears prior error")
    try capture("photo-picker.png")
    summit.performClick(nil)
    try await settle()
    try expect(state?.revision == 1 && state?.selected?.name == "Stock photo" && state?.selected?.box == box,
               "single centered placement, expected \(box), got \(String(describing: state?.selected?.box))")
    try expect(window?.firstResponder === self && search.isHiddenOrHasHiddenAncestor, "canvas focus")
    history("undo")
    try await settle()
    try expect(state?.revision == 2 && state?.rows.isEmpty == true && state?.dirty == false, "one Undo")
    history("redo")
    try await settle()
    try expect(state?.revision == 3 && state?.selected?.box == box, "one Redo")
    try capture("photo-placed.png")
    saveCopy()
    try await waitFor("saved FIG") { !busy && state?.dirty == false }
    insert.performClick(nil)
    service.selectItem(at: 1)
    service.sendAction(service.action, to: service.target)
    try expect(key.stringValue == "fixture-key-p", "restore Pexels key")
    try type(search, "sun & snow")
    try await waitFor("second provider") { result(0)?.image != nil && result(0)?.accessibilityLabel() == "Summit — Lin" }
    (search.currentEditor() as? NSTextView)?.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await settle()
    try expect(state?.revision == 4 && state?.rows.count == 2 && state?.selected?.box == box,
               "Return places Pexels beside existing layer")
    history("undo")
    try await settle()
    try expect(state?.rows.count == 1 && state?.dirty == false, "Undo returns to saved photo")
    struct Log: Decodable {
      let original: Data
      let reports: [String]
      let downloads, violations: Int
    }
    let log: Log = try await engine.request(["op": "photoLog"])
    try expect(log.reports == ["/photos/peak/download?ixid=fixture"] && log.downloads == 3 && log.violations == 0,
               "scoped requests and one report after successful placement")
    try log.original.write(to: folder.appendingPathComponent("original.png"))
    print("Passed background photo picker: scoped search, previews, Escape, refusal, placement, Undo/Redo, report, save")
  }
}
