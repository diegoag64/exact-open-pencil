import AppKit
import UniformTypeIdentifiers

final class Board: NSView, NSTextFieldDelegate {
  var welcome: ((String) -> Void)?
  private let welcomeKey = "pencil.welcome.v1"
  func finishWelcome() { recentStore.set(true, forKey: welcomeKey) }

  var recents: ((String) -> Void)?
  private let recentStore = UserDefaults.standard
  var limitChanged: ((String) -> Void)?
  private let limitKey = "pencil.recent.limit"
  private var recentLimit = 10
  private func parseLimit(_ value: String) -> Int? {
    guard let number = Double(value), let count = Int(exactly: number), (1...1000).contains(count) else { return nil }
    return count
  }
  func setRecentLimit(_ value: String) {
    guard let count = parseLimit(value) else { limitChanged?("invalid"); return }
    recentLimit = count
    recentStore.set(String(count), forKey: limitKey)
    limitChanged?(String(count))
    publishRecents()
  }

  private let recentKey = "pencil.recent.paths"
  private var recentFiles = [(token: String, path: String)]()
  private var started = false
  private var untitled = 0

  func startRecents() {
    guard !started else { return }
    started = true
    recentLimit = parseLimit(recentStore.string(forKey: limitKey) ?? "") ?? 10
    recentFiles = (recentStore.stringArray(forKey: recentKey) ?? []).prefix(1000).map { (UUID().uuidString, $0) }
    DispatchQueue.main.async { [weak self] in
      guard let self, !closed else { return }
      limitChanged?(String(recentLimit))
      publishRecents()
      if !recentStore.bool(forKey: welcomeKey) { welcome?("home") }
    }
  }

  private func publishRecents() {
    guard !closed else { return }
    recents?(recentRows().joined(separator: "\n"))
  }

  private func recentRows() -> [String] {
    func clean(_ text: String) -> String {
      text.replacingOccurrences(of: "|", with: "¦").components(separatedBy: .newlines).joined(separator: " ")
    }
    let visible = recentFiles.prefix(recentLimit)
    let groups = Dictionary(grouping: visible.map { URL(fileURLWithPath: $0.path) }) { clean($0.lastPathComponent) }
    return visible.map { item in
      let url = URL(fileURLWithPath: item.path)
      let label = clean(url.lastPathComponent)
      let peers = (groups[label] ?? []).filter { $0.path != item.path }
      var detail = "On this Mac"
      if !peers.isEmpty {
        // Reveal only enough of the parent path to distinguish matching names.
        let parts = url.deletingLastPathComponent().pathComponents
        for count in 1...max(1, parts.count) {
          detail = clean(NSString.path(withComponents: Array(parts.suffix(count))))
          if !peers.contains(where: {
            clean(NSString.path(withComponents: Array($0.deletingLastPathComponent().pathComponents.suffix(count)))) == detail
          }) { break }
        }
      }
      return item.token + "|" + label + "|" + detail
    }
  }

  private func remember(_ url: URL) {
    let path = url.standardizedFileURL.path
    let token = recentFiles.first { $0.path == path }?.token ?? UUID().uuidString
    recentFiles.removeAll { $0.path == path }
    recentFiles.insert((token, path), at: 0)
    recentFiles = Array(recentFiles.prefix(recentLimit))
    recentStore.set(recentFiles.map { $0.path }, forKey: recentKey)
    publishRecents()
  }

  func forget(_ token: String) {
    recentFiles = recentFiles.prefix(recentLimit).filter { $0.token != token }
    recentStore.set(recentFiles.map { $0.path }, forKey: recentKey)
    publishRecents()
  }

  func reopen(_ token: String) {
    guard let item = recentFiles.first(where: { $0.token == token }) else { return }
    open(URL(fileURLWithPath: item.path))
  }

  func tour() {
    load(nil, name: "Demo.fig", tour: true)
  }

  func chapter(forward: Bool) {
    guard state?.tour == true, let engine else { return }
    run { [self] in
      let next: Snapshot = try await engine.request(["op": "chapter", "forward": forward])
      guard !closed else { return }
      try show(next)
    }
  }

  func newDesign() {
    untitled += 1
    load(nil, name: untitled == 1 ? "Untitled.fig" : "Untitled \(untitled).fig")
  }

  var status: ((String) -> Void)?
  var picker: ((String) -> Void)?
  private var pickers = Set<String>()
  func newTab() {
    guard !busy, !closed, start == nil else { return }
    let id = UUID().uuidString
    pickers.insert(id)
    order.append(id)
    activate(id)
  }

  var selected: ((String) -> Void)?
  var removed: ((String) -> Void)?
  var historyState: ((String) -> Void)?
  private struct Document {
    let engine: Engine
    let filename: String
    let state: Snapshot
    let pictures: [String: (NSImage, CGPoint)]
  }
  private var tabs = [String: Document]()
  private var order = [String]()
  private var paths = [String: URL]()
  private var active = ""
  private var engine: Engine?
  private var pending: Engine?
  private var filename = ""
  private(set) var state: Snapshot?
  private(set) var busy = false
  private(set) var closed = false
  private var pictures = [String: (NSImage, CGPoint)]()
  private var editingPosition = false
  private var pendingPosition: CGPoint?
  private var afterPosition: (() -> Void)?
  private var start: CGPoint?
  private var preview: CGRect?
  private let title = NSTextField(labelWithString: "Open a FIG to start")
  private let xLabel = NSTextField(labelWithString: "X")
  private let yLabel = NSTextField(labelWithString: "Y")
  private let xField = NSTextField()
  private let yField = NSTextField()
  private let notice = NSTextField(wrappingLabelWithString: "")
  private var scale: CGFloat = 1
  private var origin = CGPoint.zero

  override var isFlipped: Bool { true }
  override var acceptsFirstResponder: Bool { true }
  override init(frame: NSRect) {
    super.init(frame: frame)
    for (field, label) in [(xField, "X"), (yField, "Y")] {
      field.placeholderString = label
      field.setAccessibilityLabel(label)
      field.cell?.sendsActionOnEndEditing = true
      field.delegate = self
      field.target = self
      field.action = #selector(position(_:))
      field.isEnabled = false
    }
    title.lineBreakMode = .byTruncatingTail
    for view in [title, xLabel, xField, yLabel, yField, notice] { addSubview(view) }
    xField.nextKeyView = yField
    setAccessibilityLabel("Drawing")
  }
  required init?(coder: NSCoder) { nil }

  override func layout() {
    super.layout()
    for item in [title, xLabel, yLabel, xField, yField] { item.isHidden = state == nil }
    if state == nil {
      notice.frame = CGRect(x: 20, y: 12, width: max(0, bounds.width - 40), height: 34)
      return
    }
    if state?.tour == true, let first = state?.rows.first {
      for item in [title, xLabel, yLabel, xField, yField] { item.isHidden = true }
      notice.frame = CGRect(x: 20, y: 8, width: max(0, bounds.width - 40), height: 24)
      let frame = first.box.insetBy(dx: -80, dy: -80)
      scale = min(1, max(1, bounds.width - 64) / frame.width, max(1, bounds.height - 80) / frame.height)
      origin = CGPoint(x: bounds.midX - frame.midX * scale, y: bounds.midY - frame.midY * scale)
      return
    }
    let left = bounds.width - 186
    title.frame = CGRect(x: left, y: 20, width: 176, height: 24)
    xLabel.frame = CGRect(x: left, y: 61, width: 16, height: 22)
    xField.frame = CGRect(x: left + 16, y: 58, width: 64, height: 24)
    yLabel.frame = CGRect(x: left + 90, y: 61, width: 16, height: 22)
    yField.frame = CGRect(x: left + 106, y: 58, width: 64, height: 24)
    notice.frame = CGRect(x: left, y: 100, width: 172, height: 160)
    guard let state, let first = state.rows.first else {
      scale = 1
      origin = CGPoint(x: 32, y: 32)
      return
    }
    let frame = state.framed ? first.box : state.rows.reduce(first.box) { $0.union($1.box) }
    scale = min(1, max(1, left - 48) / frame.width, max(1, bounds.height - 48) / frame.height)
    if !state.framed {
      // Preserve the normal origin until the content would leave the canvas.
      origin = CGPoint(x: max(16 - frame.minX * scale, min(32, left - 32 - frame.maxX * scale)),
                       y: max(24 - frame.minY * scale, min(32, bounds.height - 24 - frame.maxY * scale)))
      return
    }
    scale = max(0.01, scale)
    origin = CGPoint(x: (left - frame.width * scale) / 2 - frame.minX * scale,
                     y: (bounds.height - frame.height * scale) / 2 - frame.minY * scale)
    needsDisplay = true
  }

  func project(_ box: CGRect) -> CGRect {
    CGRect(x: origin.x + box.minX * scale, y: origin.y + box.minY * scale,
           width: box.width * scale, height: box.height * scale)
  }
  override func draw(_ dirtyRect: NSRect) {
    NSColor.windowBackgroundColor.setFill()
    bounds.fill()
    guard let state else { return }
    NSGraphicsContext.saveGraphicsState()
    NSBezierPath(rect: CGRect(x: 0, y: 0, width: state.tour ? bounds.width : max(0, bounds.width - 200), height: bounds.height)).addClip()
    for row in state.rows {
      guard let (image, offset) = pictures[row.id] else { continue }
      let selected = state.selection.contains(row.id)
      let box = selected ? preview ?? row.box : row.box
      let raster = CGRect(origin: CGPoint(x: box.minX + offset.x, y: box.minY + offset.y),
                          size: image.size)
      image.draw(in: project(raster), from: .zero, operation: .sourceOver, fraction: 1,
                 respectFlipped: true, hints: nil)
      if selected {
        NSColor.controlAccentColor.setStroke()
        let border = NSBezierPath(rect: project(box))
        border.lineWidth = 2
        border.stroke()
      }
    }
    NSGraphicsContext.restoreGraphicsState()
  }

  private func inspect() {
    let row = state?.selected
    title.stringValue = row?.name ?? state?.pageName ?? "Open a FIG to start"
    for (field, value) in [(xField, row?.x), (yField, row?.y)] {
      field.isEnabled = !busy && (state?.framed != true || row?.id != state?.rows.first?.id) && row != nil
      if field.currentEditor() != nil && field.isEnabled { continue }
      field.stringValue = value.map { String(Double($0)) } ?? ""
    }
  }
  private func show(_ next: Snapshot, replacing: Bool = false, consumePicker: Bool = false) throws {
    var cache = replacing ? [:] : pictures
    for raster in next.images {
      guard let image = NSImage(data: raster.data) else { throw Failure("Invalid raster") }
      cache[raster.id] = (image, CGPoint(x: raster.dx, y: raster.dy))
    }
    if replacing {
      if !consumePicker || pickers.remove(active) == nil {
        active = UUID().uuidString
        order.append(active)
      }
      selected?(active)
    }
    pictures = cache
    state = next
    present(next)
  }

  func controlTextDidChange(_ notification: Notification) {
    guard let field = notification.object as? NSTextField, let state, let row = state.selected else { return }
    if let value = Double(field.stringValue), value.isFinite,
       value != (field === xField ? row.x : row.y) {
      historyState?("undo")
    } else {
      publishHistory(state)
    }
  }

  private func publishHistory(_ next: Snapshot) {
    if next.tour { historyState?("tour"); return }
    historyState?(next.undo != nil ? (next.redo != nil ? "both" : "undo") :
                  (next.redo != nil ? "redo" : "none"))
  }

  private func present(_ next: Snapshot) {
    publishHistory(next)
    needsLayout = true
    needsDisplay = true
    notice.stringValue = "\(next.pageName) · Revision \(next.revision) · \(next.nodes) nodes"
    if next.tour { status?(filename + "  ·  " + next.pageName); return }
    status?(filename + (next.dirty ? "  •  Unsaved" : "  ·  Saved"))
  }

  private func run(_ action: @escaping @MainActor () async throws -> Void) {
    guard !closed, !busy, start == nil else { return }
    busy = true
    if !editingPosition { inspect() }
    notice.stringValue = "Working…"
    Task { @MainActor in
      var followUp: (() -> Void)?
      do {
        try await action()
        followUp = afterPosition
      } catch {
        if !closed { notice.stringValue = error.localizedDescription }
      }
      busy = false
      pendingPosition = nil
      editingPosition = false
      afterPosition = nil
      if !closed {
        if let state { publishHistory(state) }
        inspect()
        followUp?()
      }
    }
  }

  private func park() {
    if let state, let engine {
      tabs[active] = Document(engine: engine, filename: filename, state: state, pictures: pictures)
    }
  }

  func activate(_ id: String) {
    guard !busy, !closed, start == nil, active != id, id.isEmpty || pickers.contains(id) || tabs[id] != nil else { return }
    park()
    let tab = tabs.removeValue(forKey: id)
    active = id
    engine = tab?.engine
    state = tab?.state
    pictures = tab?.pictures ?? [:]
    filename = tab?.filename ?? ""
    if pickers.contains(id) { picker?(id) } else { selected?(id) }
    if let state { present(state) }
    else { notice.stringValue = ""; needsLayout = true; needsDisplay = true }
    inspect()
    if state != nil { window?.makeFirstResponder(self) }
  }

  func closeTab() {
    guard !busy, !closed, start == nil, let index = order.firstIndex(of: active) else { return }
    if state?.dirty == true {
      let prompt = NSAlert()
      prompt.messageText = "Discard unsaved edits to " + filename + "?"
      prompt.addButton(withTitle: "Cancel")
      prompt.addButton(withTitle: "Discard")
      guard prompt.runModal() == .alertSecondButtonReturn else { return }
    }
    let id = order.remove(at: index)
    pickers.remove(id)
    paths.removeValue(forKey: id)
    removed?(id)
    activate(order.isEmpty ? "" : order[min(index, order.count - 1)])
    tabs.removeValue(forKey: id)?.engine.close()
  }

  func choose() {
    guard !busy, let window else { return }
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [UTType(filenameExtension: "fig") ?? .data]
    panel.beginSheetModal(for: window) { [weak self] result in
      guard let self, result == .OK, let url = panel.url else { return }
      self.open(url)
    }
  }
  func open(_ url: URL) {
    let path = url.standardizedFileURL
    if let existing = paths.first(where: { $0.value == path }) {
      activate(existing.key)
      remember(path)
      return
    }
    load(path, name: url.lastPathComponent)
  }
  private func load(_ path: URL?, name: String, tour: Bool = false) {
    run { [self] in
      let next = Engine()
      pending = next
      defer {
        if next !== engine {
          next.close()
          if tour && !closed { welcome?("failed") }
        }
        pending = nil
      }
      try await next.start()
      guard !closed else { return }
      var message: [String: Any] = ["op": tour ? "tour" : "new"]
      if let path {
        message = ["op": "open", "name": name, "data": try Data(contentsOf: path).base64EncodedString()]
      }
      let snapshot: Snapshot = try await next.request(message)
      guard !closed else { return }
      park()
      let previous = filename
      filename = name
      do { try show(snapshot, replacing: true, consumePicker: path == nil && !tour) }
      catch { tabs.removeValue(forKey: active); filename = previous; throw error }
      if let path { paths[active] = path; remember(path) }
      engine = next
    }
  }

  // A toolbar press can end field editing before its command reaches the module.
  func afterInspector(_ command: @escaping () -> Void) {
    if xField.currentEditor() != nil || yField.currentEditor() != nil {
      window?.makeFirstResponder(self)
    }
    if editingPosition {
      if afterPosition == nil { afterPosition = command }
    } else if !busy && !closed {
      command()
    }
  }

  func saveCopy() {
    guard state?.tour != true else { return }
    guard !busy, state != nil, let window else { return }
    let panel = NSSavePanel()
    panel.allowedContentTypes = [UTType(filenameExtension: "fig") ?? .data]
    panel.allowsOtherFileTypes = false
    panel.nameFieldStringValue = String(filename.dropLast(4)) + " copy.fig"
    panel.prompt = "Save New Copy"
    panel.message = "Choose a new filename. Existing files cannot be replaced."
    panel.beginSheetModal(for: window) { [weak self] result in
      if result == .OK, let url = panel.url { self?.save(to: url) }
    }
  }
  func save(to url: URL) {
    guard url.pathExtension.lowercased() == "fig" else {
      notice.stringValue = "Choose a filename ending in .fig."
      return
    }
    guard let state, let engine else { return }
    run { [self] in
      let copy: Copy = try await engine.request(["op": "save", "revision": state.revision])
      guard !closed else { return }
      var failure: Error?
      do { try copy.data.write(to: url, options: .withoutOverwriting) }
      catch { failure = error }
      let ack: Snapshot = try await engine.request(["op": "ack", "revision": copy.revision,
                                                    "written": failure == nil])
      guard !closed else { return }
      try show(ack)
      if let failure { throw failure }
      remember(url)
    }
  }
  private func submit(_ intent: [String: Any]) async throws {
    guard let state, let engine else { return }
    let result: Snapshot = try await engine.request(["op": "apply", "intent": intent,
      "revision": state.revision, "requestId": UUID().uuidString])
    guard !closed else { return }
    try show(result)
    if intent["kind"] as? String == "create" { window?.makeFirstResponder(self) }
  }

  private func apply(_ intent: [String: Any]) {
    guard state != nil else { return }
    run { [self] in try await submit(intent) }
  }
  func insert() {
    guard state?.tour != true else { return }
    apply(["kind": "create", "name": "Port witness", "x": 16, "y": 20, "width": 80, "height": 60])
  }
  func history(_ kind: String) {
    guard (kind == "undo" ? state?.undo : state?.redo) != nil else { return }
    apply(["kind": kind])
  }
  @objc private func position(_ field: NSTextField) {
    guard !closed, start == nil, let row = state?.selected,
          let number = Double(field.stringValue), number.isFinite else {
      inspect()
      return
    }
    // Tab can commit the other axis before the previous move returns.
    var point = pendingPosition ?? row.box.origin
    if field === xField { point.x = number } else { point.y = number }
    if editingPosition {
      pendingPosition = point
      return
    }
    guard !busy, point != row.box.origin else { return }
    pendingPosition = point
    editingPosition = true
    run { [self] in
      while !closed, let target = pendingPosition, target != state?.selected?.box.origin {
        try await submit(["kind": "move", "id": row.id, "x": target.x, "y": target.y])
        if pendingPosition == target { break }
      }
    }
  }
  override func keyDown(with event: NSEvent) {
    if event.keyCode == 53 && start != nil {
      cancelOperation(nil)
    } else {
      super.keyDown(with: event)
    }
  }
  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    guard window?.firstResponder === self, event.charactersIgnoringModifiers?.lowercased() == "z",
          event.modifierFlags.contains(.command) else { return super.performKeyEquivalent(with: event) }
    history(event.modifierFlags.contains(.shift) ? "redo" : "undo")
    return true
  }
  override func mouseDown(with event: NSEvent) {
    guard !busy, let state, !state.tour else { return }
    let p = convert(event.locationInWindow, from: nil)
    window?.makeFirstResponder(self)
    guard !busy else { return }
    let hit = state.rows.reversed().first { project($0.box).contains(p) }
    if let hit, hit.id == state.selected?.id, (!state.framed || hit.id != state.rows.first?.id) {
      start = p
    } else {
      apply(["kind": "select", "ids": hit.map { [$0.id] } ?? []])
    }
  }
  override func mouseDragged(with event: NSEvent) {
    guard let start, let row = state?.selected else { return }
    let p = convert(event.locationInWindow, from: nil)
    preview = row.box.offsetBy(dx: ((p.x - start.x) / scale).rounded(),
                               dy: ((p.y - start.y) / scale).rounded())
    needsDisplay = true
  }
  override func mouseUp(with event: NSEvent) {
    mouseDragged(with: event)
    guard let box = preview, let row = state?.selected else { return }
    cancelOperation(nil)
    if row.box != box { apply(["kind": "move", "id": row.id, "x": box.minX, "y": box.minY]) }
  }
  override func cancelOperation(_ sender: Any?) {
    preview = nil
    start = nil
    needsDisplay = true
  }
  func dispose() {
    closed = true
    afterPosition = nil
    for tab in tabs.values { tab.engine.close() }
    tabs.removeAll()
    paths.removeAll()
    order.removeAll()
    pickers.removeAll()
    pending?.close()
    engine?.close()
    engine = nil
    pictures.removeAll()
    state = nil
    status = nil
  }
}
