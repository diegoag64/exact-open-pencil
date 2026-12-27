@MainActor private var svgExportDestination: URL?
@MainActor private var svgExportSuggestion: String?

extension Board {
  private func testSVGExportURL(name: String, _ completion: @escaping (URL?) -> Void) {
    svgExportSuggestion = name
    completion(svgExportDestination)
  }

  fileprivate func captureSVGExport(to destination: URL) async throws {
    guard let button = inspectorContent.subviews.first(where: {
      $0.accessibilityIdentifier() == "export-svg"
    }) as? NSButton, !button.isHidden, button.isEnabled else { throw Failure("SVG export action unavailable") }
    svgExportDestination = destination
    defer { svgExportDestination = nil }
    guard button.sendAction(button.action, to: button.target) else { throw Failure("SVG export action not wired") }
    while busy { try await Task.sleep(for: .milliseconds(10)) }
    guard try !Data(contentsOf: destination).isEmpty else { throw Failure("Host did not export SVG") }
  }

  private func verifySVGExport(_ folder: URL) async throws {
    guard let button = inspectorContent.subviews.first(where: {
      $0.accessibilityIdentifier() == "export-svg"
    }) as? NSButton else { throw Failure("SVG export inspector action missing") }
    guard let before = state, before.dirty, !button.isHidden, button.isEnabled else {
      throw Failure("SVG export action unavailable")
    }
    func click() throws {
      guard button.sendAction(button.action, to: button.target) else {
        throw Failure("SVG export action not wired")
      }
    }
    func checkState() throws {
      guard state?.dirty == before.dirty, state?.revision == before.revision,
            state?.undo == before.undo, state?.redo == before.redo,
            state?.selection == before.selection else { throw Failure("SVG export changed document or history") }
    }
    svgExportDestination = nil
    try click()
    guard svgExportSuggestion == "Triangle.svg", !busy else { throw Failure("SVG export cancellation or filename") }
    try checkState()
    let wrongType = folder.appendingPathComponent("native-export.fig")
    svgExportDestination = wrongType
    try click()
    while busy { try await Task.sleep(for: .milliseconds(10)) }
    guard !FileManager.default.fileExists(atPath: wrongType.path) else { throw Failure("SVG wrote to a FIG filename") }
    try checkState()

    let existing = folder.appendingPathComponent("existing.svg")
    let sentinel = Data("Existing file".utf8)
    try sentinel.write(to: existing)
    svgExportDestination = existing
    try click()
    while busy { try await Task.sleep(for: .milliseconds(10)) }
    guard try Data(contentsOf: existing) == sentinel else { throw Failure("SVG export overwrote an existing file") }
    try checkState()

    let destination = folder.appendingPathComponent("native-export.svg")
    svgExportDestination = destination
    try click()
    while busy { try await Task.sleep(for: .milliseconds(10)) }
    guard let bytes = try? Data(contentsOf: destination),
          let markup = String(data: bytes, encoding: .utf8), !markup.isEmpty else {
      throw Failure("SVG export did not write nonempty UTF-8")
    }
    let xml = try XMLDocument(xmlString: markup, options: [])
    let paths = try xml.nodes(forXPath: "//*[local-name()='path']")
    guard xml.rootElement()?.localName == "svg", xml.rootElement()?.uri == "http://www.w3.org/2000/svg",
          paths.count == 1, let path = paths.first as? XMLElement,
          path.attribute(forName: "d")?.stringValue == "M0 55L40 0L80 55L0 55Z",
          path.attribute(forName: "fill")?.stringValue?.lowercased() == "#e97922" else {
      throw Failure("SVG export did not preserve the selected triangle path and paint")
    }
    try checkState()
    layoutSubtreeIfNeeded()
    guard let capture = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("SVG export capture") }
    cacheDisplay(in: bounds, to: capture)
    guard let png = capture.representation(using: .png, properties: [:]) else { throw Failure("SVG export PNG") }
    try png.write(to: folder.appendingPathComponent("svg-export.png"))
    print("Passed background macOS SVG export and cancellation")
  }

  private final class TransferDrag: NSObject, NSDraggingInfo {
      let draggingPasteboard = NSPasteboard(name: .init("pencil-test-" + UUID().uuidString))
      var draggingSourceOperationMask: NSDragOperation = .copy
      weak var draggingDestinationWindow: NSWindow?
      var draggingLocation = NSPoint.zero
      var draggedImageLocation = NSPoint.zero
      var draggedImage: NSImage? { nil }
      var draggingSource: Any? { nil }
      var draggingSequenceNumber = 1
      var draggingFormation = NSDraggingFormation.default
      var animatesToDestination = false
      var numberOfValidItemsForDrop = 1
      var springLoadingHighlight = NSSpringLoadingHighlight.none
      func slideDraggedImage(to screenPoint: NSPoint) {}
      func resetSpringLoading() {}
      func enumerateDraggingItems(options: NSDraggingItemEnumerationOptions = [], for view: NSView?, classes: [AnyClass],
                                  searchOptions: [NSPasteboard.ReadingOptionKey: Any] = [:],
                                  using block: @escaping (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
  }

  private func transferDrag(_ names: [String]) -> TransferDrag {
    let drag = TransferDrag()
    drag.draggingPasteboard.clearContents()
    let folder = URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!)
    drag.draggingPasteboard.writeObjects(names.map { folder.appendingPathComponent($0) as NSURL })
    return drag
  }

  private func verifySVGPlacement() async throws {
    let folder = URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!)
    let board = NSPasteboard(name: .init("pencil-svg-test-" + UUID().uuidString))
    canvasClipboard = { board }
    defer { board.releaseGlobally(); canvasClipboard = { .general } }
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure(label + ": " + notice.stringValue) }
    }
    func settleSVG() async throws {
      while busy { try await Task.sleep(for: .milliseconds(10)) }
      layoutSubtreeIfNeeded()
    }
    let svg = NSPasteboard.PasteboardType("public.svg-image")
    let markup = """
    <svg id="Pasted mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80"><g id="Badge"><path id="Triangle" fill="#1279b0" d="M10 65L50 10L90 65Z"/></g></svg>
    """
    try expect(board.setData(Data(markup.utf8), forType: svg), "SVG pasteboard write")
    guard let svgBytes = board.data(forType: svg) else { throw Failure("SVG pasteboard read") }
    try svgBytes.write(to: folder.appendingPathComponent("transfer.svg"))
    paste(nil)
    try await settleSVG()
    guard let svgPasted = state?.rows.first else { throw Failure("SVG paste: " + notice.stringValue) }
    try expect(svgPasted.name == "Pasted mark" && state?.selection == [svgPasted.id] && state?.undo == "Paste", "SVG paste")
    history("undo")
    try await settleSVG()
    try expect(state?.rows.isEmpty == true, "SVG paste undo")
    history("redo")
    try await settleSVG()
    try expect(state?.selection == [svgPasted.id], "SVG paste redo")

    let svgName = "Dropped mark.svg"
    try Data(markup.replacingOccurrences(of: "#1279b0", with: "#e97922").utf8)
      .write(to: folder.appendingPathComponent(svgName))
    let svgDrag = transferDrag([svgName])
    defer { svgDrag.draggingPasteboard.releaseGlobally() }
    let svgOrigin = CGPoint(x: 190, y: 160)
    svgDrag.draggingLocation = convert((panes.first ?? singlePane).project(CGRect(origin: svgOrigin, size: .zero)).origin, to: nil)
    try expect(draggingEntered(svgDrag) == .copy && performDragOperation(svgDrag), "SVG file drop")
    try await settleSVG()
    guard let dropped = state?.rows.first(where: { $0.name == "Dropped mark" }) else {
      throw Failure("SVG drop: " + notice.stringValue)
    }
    try expect(dropped.box.origin == svgOrigin && state?.selection == [dropped.id] && state?.undo == "Drop files",
               "SVG drop position, selection and name")
    history("undo")
    try await settleSVG()
    try expect(state?.rows.map(\.id) == [svgPasted.id] && state?.selection == [svgPasted.id], "SVG drop undo")
    history("redo")
    try await settleSVG()
    try expect(state?.selection == [dropped.id], "SVG drop redo")
    guard let triangle = state?.rows.first(where: { $0.id == dropped.id })?.selectionRows.first(where: { $0.name == "Triangle" }) else {
      throw Failure("SVG drop vector layer")
    }
    apply(["kind": "select", "ids": [triangle.id]])
    try await settleSVG()
    try expect(state?.selection == [triangle.id] && state?.vectorVertices?.count == 3, "SVG vector selection")
    if ProcessInfo.processInfo.environment["TRIAL"] == "svg-placement" {
      try await verifySVGExport(folder)
    }
    apply(["kind": "vector", "op": "setVertexCornerRadius", "id": triangle.id, "vertexIndex": 1, "radius": 12])
    try await settleSVG()
    try expect(state?.vectorVertices?[1].cornerRadius == 12, "SVG vertex edit")
    guard let capture = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("SVG placement capture") }
    cacheDisplay(in: bounds, to: capture)
    guard let svgPNG = capture.representation(using: .png, properties: [:]) else { throw Failure("SVG placement PNG") }
    try svgPNG.write(to: folder.appendingPathComponent("svg-placement.png"))
    print("Passed background SVG paste, file drop, history and vector editing")
    for _ in 0..<3 {
      history("undo")
      try await settleSVG()
    }
    try expect(state?.rows.isEmpty == true, "SVG edits fully undone")
    if ProcessInfo.processInfo.environment["TRIAL"] == "svg-placement" {
      let button = inspectorContent.subviews.first { $0.accessibilityIdentifier() == "export-svg" }
      try expect(button?.isHidden == true, "SVG export must be unavailable for empty selection")
    }
  }
}
