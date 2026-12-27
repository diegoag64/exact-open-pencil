extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"]! }
  private var proofFolder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSave() { saveCopy() }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) { completion(nil) }
  private func holdDialogSave() async throws {}

  private static var replacementReply: ((URL?) -> Void)?

  private func testReplacementURL(_ completion: @escaping (URL?) -> Void) {
    Self.replacementReply = completion
  }

  func testOpen() {
    Task { @MainActor in
      do { try await verifyImageReplacement() }
      catch { fputs("\(error)\n", stderr); exit(1) }
    }
  }

  private func verifyImageReplacement() async throws {
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure("Image replacement " + label + ": " + notice.stringValue) }
    }
    func settle() async throws {
      while busy { try await Task.sleep(for: .milliseconds(10)) }
      layoutSubtreeIfNeeded()
    }
    func photo(_ name: String, _ size: CGSize, _ left: NSColor, _ right: NSColor,
               format: NSBitmapImageRep.FileType = .png) throws -> URL {
      let url = proofFolder.appendingPathComponent(name)
      let image = NSImage(size: size, flipped: false) { rect in
        left.setFill()
        rect.fill()
        right.setFill()
        CGRect(x: rect.midX, y: 0, width: rect.width / 2, height: rect.height).fill()
        return true
      }
      guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
            let data = rep.representation(using: format, properties: [:]) else { throw Failure("Image replacement fixture") }
      try data.write(to: url)
      return url
    }
    func button(_ id: String) -> NSButton? {
      inspectorContent.subviews.first { $0.accessibilityIdentifier() == id } as? NSButton
    }
    _ = try photo("original.png", CGSize(width: 120, height: 80), .red, .green)
    let replacement = try photo("replacement.png", CGSize(width: 60, height: 90), .magenta, .blue)
    let jpeg = try photo("replacement.jpg", CGSize(width: 60, height: 90), .magenta, .blue, format: .jpeg)
    let webp = proofFolder.appendingPathComponent("replacement.webp")
    let webpFixture = "UklGRioAAABXRUJQVlA4TB0AAAAvO0AWAA8Q8z//8x8OCLONanb+VHO4V0T/oxr8GAA="
    try Data(base64Encoded: webpFixture)!.write(to: webp)
    let corrupt = proofFolder.appendingPathComponent("corrupt.png")
    try Data("Not a PNG".utf8).write(to: corrupt)
    let oversized = proofFolder.appendingPathComponent("oversized.png")
    try Data().write(to: oversized)
    let handle = try FileHandle(forWritingTo: oversized)
    try handle.truncate(atOffset: 50 * 1024 * 1024 + 1)
    try handle.close()
    newDesign()
    try await settle()
    let drag = transferDrag(["original.png"])
    defer { drag.draggingPasteboard.releaseGlobally() }
    drag.draggingLocation = convert(project(CGRect(x: 40, y: 50, width: 0, height: 0)).origin, to: nil)
    try expect(draggingEntered(drag) == .copy && performDragOperation(drag), "fixture drop")
    try await settle()
    guard let replace = button("replace-image"), !replace.isHiddenOrHasHiddenAncestor, replace.isEnabled else {
      throw Failure("Image replacement control missing for selected image")
    }
    guard let layer = state?.selected, let before = state?.revision else { throw Failure("Image replacement fixture not selected") }
    transferCanvas("cropImage", imageCrop: (layer.id, ["x": 0.5, "y": 0, "width": 0.5, "height": 1]))
    try await settle()
    let revision = before + 1
    try expect(state?.revision == revision, "fixture crop committed")

    func openPicker() throws -> (URL?) -> Void {
      replace.performClick(nil)
      guard let reply = Self.replacementReply else { throw Failure("Image replacement picker not called") }
      Self.replacementReply = nil
      return reply
    }
    func pixels(replaced: Bool, saving: Bool = false) throws {
      try expect(state?.selected?.id == layer.id && state?.selected?.box == layer.box, "layer geometry unchanged")
      guard let window = state?.imageCropWindow else { throw Failure("Image replacement lost crop window") }
      try expect(window.percentages == [50, 0, 50, 100], "crop window must survive replacement")
      guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Image replacement capture") }
      cacheDisplay(in: bounds, to: rep)
      let box = project(layer.box)
      let scale = CGFloat(rep.pixelsWide) / bounds.width
      for fraction: CGFloat in [0.25, 0.75] {
        guard let color = rep.colorAt(x: Int((box.minX + box.width * fraction) * scale),
                                     y: Int(box.midY * scale))?.usingColorSpace(.sRGB) else {
          throw Failure("Image replacement missing canvas pixels")
        }
        let wanted = replaced ? color.blueComponent : color.greenComponent
        let other = replaced ? color.greenComponent : color.blueComponent
        try expect(wanted - max(color.redComponent, other) > 0.3,
                   replaced ? "expected cropped blue replacement" : "expected cropped green original")
      }
      if saving {
        guard let png = rep.representation(using: .png, properties: [:]) else { throw Failure("Image replacement PNG") }
        try png.write(to: proofFolder.appendingPathComponent("image-replace-inspector.png"))
      }
    }

    try openPicker()(nil)
    try expect(!busy && state?.revision == revision, "cancel must not commit")
    for invalid in [corrupt, oversized] {
      try openPicker()(invalid)
      try await settle()
      try expect(state?.revision == revision && notice.stringValue.contains("The image could not be replaced"),
                 "invalid file must be refused without an edit")
      try pixels(replaced: false)
    }
    let staleReply = try openPicker()
    apply(["kind": "select", "ids": [String]()])
    try await settle()
    try expect(replace.isHidden, "no picker for an empty selection")
    staleReply(replacement)
    try expect(!busy && state?.revision == revision, "stale picker must not commit")
    apply(["kind": "select", "ids": [layer.id]])
    try await settle()
    try openPicker()(replacement)
    try await settle()
    try expect(state?.revision == revision + 1, "must commit exactly once")
    try pixels(replaced: true)
    history("undo")
    try await settle()
    try expect(state?.revision == revision + 2, "single Undo revision")
    try pixels(replaced: false)
    history("redo")
    try await settle()
    try expect(state?.revision == revision + 3, "single Redo revision")
    try pixels(replaced: true)
    for (index, file) in [jpeg, webp].enumerated() {
      history("undo")
      try await settle()
      try pixels(replaced: false)
      try openPicker()(file)
      try await settle()
      try expect(state?.revision == revision + 5 + 2 * index, "\(file.pathExtension) must commit exactly once")
      try pixels(replaced: true)
    }
    button("crop-image")?.performClick(nil)
    try await settle()
    try pixels(replaced: true, saving: true)
    print("Passed background image replacement: PNG, JPEG, WebP; crop, geometry and pixels; canceled, corrupt, oversized and stale picker; Undo/Redo")
  }
}
