import AppKit
import UniformTypeIdentifiers

final class Board: NSView, NSTextFieldDelegate, NSMenuItemValidation, @MainActor NSTextInputClient {
  private final class InspectorContent: NSView {
    override var isFlipped: Bool { true }
    func revealInspectorControl(_ control: NSView) {
      guard !control.isHiddenOrHasHiddenAncestor else { return }
      scrollToVisible(convert(control.bounds, from: control).insetBy(dx: 0, dy: -4).intersection(bounds))
    }
  }
  private let inspectorContent = InspectorContent()
  private let inspectorScroll = NSScrollView()
  private final class LayerButton: NSButton {
    weak var board: Board?
    var layerID = ""
    override func mouseDown(with event: NSEvent) {
      if isEnabled { board?.beginLayerPress(layerID, event) }
    }
    override func mouseDragged(with event: NSEvent) { board?.trackLayerPress(layerID, event) }
    override func mouseUp(with event: NSEvent) { board?.endLayerPress(layerID, event) }
  }
  private let layersScroll = NSScrollView()
  private let layersContent = InspectorContent()
  private let layersHeading = NSTextField(labelWithString: "Layers")
  var layersTitle: String {
    get { layersHeading.stringValue }
    set { layersHeading.stringValue = newValue }
  }
  private var layerButtons = [String: LayerButton]()
  private var layerAnchor: (id: String, tab: String, visit: Int, pane: Int?)?
  private var layersHeight: CGFloat { layersScroll.isHidden ? 0 : min(180, bounds.height / 3) }

  private func layoutLayers() {
    var tree = [(Layer, Int)]()
    func walk(_ rows: [Layer], depth: Int) {
      for row in rows {
        tree.append((row, depth))
        walk(row.parts ?? row.contents ?? [], depth: depth + 1)
      }
    }
    if !panelsHidden, let state, !state.tour { walk(state.rows, depth: 0) }
    layersScroll.isHidden = !tree.contains { $0.1 > 0 }
    if layersScroll.isHidden { tree = [] }
    let ids = Set(tree.map { $0.0.id })
    for id in layerButtons.keys.filter({ !ids.contains($0) }) {
      layerButtons.removeValue(forKey: id)?.removeFromSuperview()
    }
    guard !layersScroll.isHidden else { return }
    layersScroll.frame = CGRect(x: bounds.width - 198, y: bounds.height - layersHeight, width: 198, height: layersHeight)
    layersContent.frame = CGRect(x: 0, y: 0, width: 198, height: max(layersHeight, CGFloat(tree.count) * 24 + 28))
    layersHeading.frame = CGRect(x: 8, y: 4, width: 176, height: 20)
    let selected = Set(state?.selection ?? [])
    for (index, entry) in tree.enumerated() {
      let (row, depth) = entry
      let id = row.id
      let button: LayerButton
      if let existing = layerButtons[id] { button = existing }
      else {
        button = LayerButton(frame: .zero)
        button.identifier = NSUserInterfaceItemIdentifier("layer-" + id)
        button.setButtonType(.pushOnPushOff)
        button.bezelStyle = .accessoryBarAction
        button.alignment = .natural
        button.target = self
        button.action = #selector(activateLayer(_:))
        button.board = self
        button.layerID = id
        layersContent.addSubview(button)
        layerButtons[id] = button
      }
      button.tag = index
      button.title = row.name
      button.state = selected.contains(id) ? .on : .off
      let left = 6 + CGFloat(min(depth, 8)) * 12
      button.frame = CGRect(x: left, y: CGFloat(index) * 24 + 28, width: 176 - left, height: 23)
    }
  }

  @objc private func activateLayer(_ sender: LayerButton) {
    pickLayer(sender.layerID, flags: [])
  }

  // Defer picking until release. Dragging an unselected row keeps the current selection.
  private var layerPress: (id: String, point: CGPoint, flags: NSEvent.ModifierFlags, moved: Bool)?
  private weak var layerDrop: LayerButton? {
    didSet {
      oldValue?.highlight(false)
      layerDrop?.highlight(true)
    }
  }
  private func cancelLayerPress() {
    layerPress = nil
    layerDrop = nil
  }
  private func beginLayerPress(_ id: String, _ event: NSEvent) {
    cancelLayerPress()
    if (busy && !editingInspector) || hasMarkedText() {
      pickLayer(id, flags: event.modifierFlags)
      return
    }
    guard !closed, start == nil, state?.tour == false, window?.makeFirstResponder(self) == true else { return }
    layerPress = (id, event.locationInWindow, event.modifierFlags, false)
  }
  private func trackLayerPress(_ id: String, _ event: NSEvent) {
    guard let press = layerPress, press.id == id else { return }
    let point = event.locationInWindow
    guard press.moved || hypot(point.x - press.point.x, point.y - press.point.y) >= 4 else { return }
    layerPress?.moved = true
    layerDrop = nil
    guard !busy || editingInspector, let state, let target = window?.contentView?.hitTest(point) as? LayerButton,
          target.board === self, target.layerID != id else { return }
    let y = target.convert(point, from: nil).y
    guard abs(y - target.bounds.midY) <= target.bounds.height / 4,
          let root = state.rows.first, let source = state.rows.layer(id),
          source.movableFrame == true, state.rows.ancestors(of: id).contains(root.id),
          let parent = state.rows.layer(target.layerID), parent.frame == true,
          parent.locked != true, parent.ownsGaps != true || (parent.id == root.id && parent.parts != nil),
          !state.rows.ancestors(of: parent.id).contains(id) else { return }
    // Only nest where the engine can still project both subtrees in Layers.
    if parent.id != root.id {
      guard let destination = parent.acceptsFrame, let requirement = source.nestInto,
            destination == .clipped || requirement == .contained else { return }
    }
    layerDrop = target
  }
  private func endLayerPress(_ id: String, _ event: NSEvent) {
    defer { cancelLayerPress() }
    trackLayerPress(id, event)
    guard let press = layerPress, press.id == id, !closed, !panelsHidden else { return }
    if !press.moved {
      pickLayer(id, flags: press.flags)
    } else if let target = layerDrop {
      afterInspector { [weak self] in
        guard let self, self.layerButtons[target.layerID] === target, self.layerButtons[id] != nil else { return }
        self.apply(["kind": "reparent", "id": id, "parentId": target.layerID, "index": 0])
      }
    }
  }

  private func pickLayer(_ id: String, flags: NSEvent.ModifierFlags) {
    afterInspector { [weak self] in
      guard let self, let state = self.state, self.start == nil, !state.tour else { return }
      let order = self.layerButtons.sorted { $0.value.tag < $1.value.tag }.map(\.key)
      guard let to = order.firstIndex(of: id) else { return }
      let current = state.selection
      let additive = flags.contains(.command) || flags.contains(.control)
      let anchor = self.layerAnchor
      let anchorId = anchor?.tab == self.active && anchor?.visit == state.visit && anchor?.pane == state.activePane
        ? anchor?.id : current.first
      var ids = [id]
      if flags.contains(.shift), let anchorId, let from = order.firstIndex(of: anchorId) {
        let range = order[min(from, to)...max(from, to)]
        ids = additive ? current + range.filter { !current.contains($0) } : Array(range)
      } else {
        self.layerAnchor = (id, self.active, state.visit, state.activePane)
        if additive {
          if current.contains(id) { ids = current.filter { $0 != id } }
          else {
            let related = state.rows.ancestors(of: id).union(state.rows.layer(id)?.selectionRows.map(\.id) ?? [])
            ids = current.filter { !related.contains($0) } + [id]
          }
        }
      }
      self.window?.makeFirstResponder(self)
      if ids != current { self.apply(["kind": "select", "ids": ids]) }
    }
  }
  var welcome: ((String) -> Void)?
  private let welcomeKey = "pencil.welcome.v1"
  var themeChanged: ((String) -> Void)?
  private let themeKey = "open-pencil:theme"
  private var themeSetting = "auto"
  private var inheritedAppearance: NSAppearance?
  private var inheritedContentAppearance: NSAppearance?
  private weak var themedContent: NSView?
  private weak var themedWindow: NSWindow?

  private func restoreAppearance() {
    for sheet in themedWindow?.sheets ?? [] {
      sheet.appearance = inheritedAppearance ?? inheritedContentAppearance
    }
    themedWindow?.appearance = inheritedAppearance
    themedContent?.appearance = inheritedContentAppearance
    themedContent = nil
    inheritedContentAppearance = nil
    themedWindow = nil
    inheritedAppearance = nil
  }
  private func applyAppearance() {
    guard !closed, let window, themeSetting != "auto" else { restoreAppearance(); return }
    if themedWindow !== window || themedContent !== window.contentView {
      restoreAppearance()
      inheritedAppearance = window.appearance
      themedWindow = window
      // Exact can set an explicit appearance on both the window and its content.
      themedContent = window.contentView
      inheritedContentAppearance = themedContent?.appearance
    }
    let scheme = NSAppearance(named: themeSetting == "dark" ? .darkAqua : .aqua)
    // Exact refreshes field colors when the host view's appearance changes.
    for sheet in window.sheets { sheet.appearance = scheme }
    window.appearance = scheme
    themedContent?.appearance = scheme
  }
  @objc private func lostMoveWindow(_ notification: Notification) {
    roomPinPress = nil
    cancelLayerPress()
    cancelPaintSample()
    resetCaretBlink()
    clearHover()
    roomPointer = nil
    scheduleRoomPresence()
    hand = false
    zoomKey = nil
    holdingDragEscape = false
    for field in lengthFields + channels { field.cancelDrag() }
    wheelSteps.removeAll()
    if start != nil || drawTool != nil { cancelOperation(nil) }
  }
  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    roomPinPress = nil
    hand = false
    zoomKey = nil
    holdingDragEscape = false
    let center = NotificationCenter.default
    removeCaretObservers()
    center.removeObserver(self, name: NSWindow.didResignKeyNotification, object: nil)
    if start != nil || drawTool != nil { cancelOperation(nil) }
    if let window, !closed {
      center.addObserver(self, selector: #selector(caretEnvironmentChanged(_:)),
                         name: NSWindow.didBecomeKeyNotification, object: window)
      NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(caretEnvironmentChanged(_:)),
        name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
      center.addObserver(self, selector: #selector(lostMoveWindow(_:)),
                         name: NSWindow.didResignKeyNotification, object: window)
    }
    resetCaretBlink()
    applyAppearance()
  }
  private func removeCaretObservers() {
    NotificationCenter.default.removeObserver(self, name: NSWindow.didBecomeKeyNotification, object: nil)
    NSWorkspace.shared.notificationCenter.removeObserver(self, name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
  }
  @objc private func caretEnvironmentChanged(_ notification: Notification) {
    resetCaretBlink()
  }
  func setTheme(_ value: String) {
    guard ["auto", "light", "dark"].contains(value) else { return }
    themeSetting = value
    recentStore.set(value, forKey: themeKey)
    applyAppearance()
    themeChanged?(value)
  }
  var recentViewChanged: ((String) -> Void)?
  private let recentViewKey = "open-pencil:home-files-view"
  func setRecentView(_ value: String) {
    guard value == "list" || value == "grid" else { return }
    recentStore.set(value, forKey: recentViewKey)
  }
  var zoomSpeedChanged: ((String) -> Void)?
  private let speedKey = "pencil.zoomSpeed"
  private var zoomSpeed = 1.0
  private let speeds = ["0.1", "0.25", "0.5", "0.75", "1", "1.5", "2"]
  func setZoomSpeed(_ value: String) {
    guard speeds.contains(value), let speed = Double(value) else { return }
    zoomSpeed = speed
    recentStore.set(value, forKey: speedKey)
    zoomSpeedChanged?(value)
  }
  var motionChanged: ((String) -> Void)?
  private let motionKey = "pencil.animations"
  func setMotion(_ value: String) {
    guard value == "system" || value == "off" else { return }
    recentStore.set(value, forKey: motionKey)
    resetCaretBlink()
    motionChanged?(value)
  }
  // Only an absent local preference defaults on. Sharing has separate consent.
  private let diagnosticsKey = "open-pencil:diagnostics-enabled"
  let reportActivity = ReportActivity()
  private var diagnosticsSince = ContinuousClock.now
  var diagnosticsEnabled: Bool {
    get {
      guard let value = recentStore.object(forKey: diagnosticsKey) else { return true }
      return value as? Bool == true
    }
    set {
      recentStore.set(newValue, forKey: diagnosticsKey)
      if !newValue {
        diagnosticsSince = .now
        figPreparation = nil
      }
    }
  }
  // Off until asked for. The engine reads the choice with every request.
  var onlineFontsChanged: ((String) -> Void)?
  private let onlineFontsKey = "pencil.onlineFonts"
  func setOnlineFonts(_ value: String) {
    guard value == "on" || value == "off" else { return }
    recentStore.set(value, forKey: onlineFontsKey)
    onlineFontsChanged?(value)
    let on = value == "on"
    guard OnlineFonts.allowed != on else { return }
    OnlineFonts.allowed = on
    // Draw the open page again with the fonts it lacked. A busy document, or
    // another tab, does so with its next change.
    if on { paneCommand("fonts", index: state?.activePane ?? 0) }
    else { for engine in tabs.values.map(\.engine) + [engine, pending].compactMap({ $0 }) { engine.stopOnlineFonts() } }
  }
  var mirrorChanged: ((String) -> Void)?
  private let mirrorKey = "pencil.mirrorInterface"
  private var mirrorInterface = true
  var arabic = false {
    didSet { updatePanelDirection() }
  }
  private func updatePanelDirection() {
    let alignment: NSTextAlignment = arabic && mirrorInterface ? .right : .left
    title.alignment = alignment
    linkLabel.alignment = alignment
    caseLabel.alignment = alignment
    underlineLabel.alignment = alignment
    colorLabel.alignment = alignment
    colorValue.alignment = alignment
    for label in boxLabels { label.alignment = alignment }
    for label in lengthLabels { label.alignment = alignment }
    for label in vectorLabels { label.alignment = alignment }
    for label in imageCropLabels { label.alignment = alignment }
    notice.baseWritingDirection = arabic ? .rightToLeft : .natural
    notice.alignment = alignment
    needsLayout = true
  }
  func setMirror(_ value: String) {
    guard value == "on" || value == "off" else { return }
    mirrorInterface = value == "on"
    updatePanelDirection()
    recentStore.set(value, forKey: mirrorKey)
    mirrorChanged?(value)
  }
  private let languageKey = "open-pencil-locale"
  func saveLanguage(_ code: String) {
    recentStore.set(code, forKey: languageKey)
  }
  var localize: (([String], String) -> Void)?
  var focusToolbar: ((String) -> Void)?
  var focusHome: (() -> Void)?
  func finishWelcome() {
    recentStore.set(true, forKey: welcomeKey)
    Task { @MainActor [weak self] in
      // Skip can arrive while Take the tour is still loading its first tab.
      while self?.closed == false, self?.busy == true {
        try? await Task.sleep(nanoseconds: 50_000_000)
      }
      guard let self, !closed else { return }
      guard active.isEmpty else {
        acceptLaunches()
        if state?.tour == true { openDrops(returningTo: active) }
        return
      }
      focusHome?()
      restoreDrafts()
    }
  }

  var recents: ((String) -> Void)?
  private let recentStore = UserDefaults.standard
  var limitChanged: ((String) -> Void)?
  var minimapChanged: ((Bool) -> Void)?
  private let minimapKey = "pencil.showMinimap"
  private var showMinimap = true
  var minimapLabels = ["Minimap", "Hide minimap"] {
    didSet { updateMinimapMenus() }
  }
  private func updateMinimapMenus() {
    for menu in zoomMenus { menu.menu?.item(withTag: -3)?.title = minimapLabels[showMinimap ? 1 : 0] }
  }
  @objc func toggleMinimap(_ sender: Any?) {
    guard !closed, state?.tour == false, start == nil, resizing == nil else { return }
    showMinimap.toggle()
    recentStore.set(showMinimap ? "on" : "off", forKey: minimapKey)
    updateMinimapMenus()
    minimapChanged?(showMinimap)
    clearHover()
    needsDisplay = true
  }
  private let pixelSnapKey = "pencil.snapToPixelGrid"
  private var snapToPixels = true {
    didSet {
      for menu in zoomMenus { menu.menu?.item(withTag: -2)?.state = snapToPixels ? .on : .off }
    }
  }
  var pixelSnapLabel = "Snap to pixel grid" {
    didSet {
      for menu in zoomMenus { menu.menu?.item(withTag: -2)?.title = pixelSnapLabel }
    }
  }
  @objc private func togglePixelSnap(_ sender: Any?) {
    guard state?.tour == false, start == nil, resizing == nil else { return }
    snapToPixels.toggle()
    recentStore.set(snapToPixels ? "on" : "off", forKey: pixelSnapKey)
  }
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
    showMinimap = recentStore.string(forKey: minimapKey) != "off"
    updateMinimapMenus()
    snapToPixels = recentStore.string(forKey: pixelSnapKey) != "off"
    recentLimit = parseLimit(recentStore.string(forKey: limitKey) ?? "") ?? 10
    recentFiles = (recentStore.stringArray(forKey: recentKey) ?? []).prefix(1000).map { (UUID().uuidString, $0) }
    DispatchQueue.main.async { [weak self] in
      guard let self, !closed else { return }
      if let saved = recentStore.string(forKey: themeKey), saved == "dark" || saved == "light" {
        themeSetting = saved
        applyAppearance()
      }
      themeChanged?(themeSetting)
      recentViewChanged?(recentStore.string(forKey: recentViewKey) == "list" ? "list" : "grid")
      minimapChanged?(showMinimap)
      let savedSpeed = recentStore.string(forKey: speedKey) ?? "1"
      let speed = speeds.contains(savedSpeed) ? savedSpeed : "1"
      zoomSpeed = Double(speed) ?? 1
      zoomSpeedChanged?(speed)
      motionChanged?(recentStore.string(forKey: motionKey) == "off" ? "off" : "system")
      OnlineFonts.allowed = recentStore.string(forKey: onlineFontsKey) == "on"
      onlineFontsChanged?(OnlineFonts.allowed ? "on" : "off")
      mirrorInterface = recentStore.string(forKey: mirrorKey) != "off"
      mirrorChanged?(mirrorInterface ? "on" : "off")
      localize?(Locale.preferredLanguages, recentStore.string(forKey: languageKey) ?? "")
      limitChanged?(String(recentLimit))
      publishRecents()
      if !recentStore.bool(forKey: welcomeKey) { welcome?("home") }
      else {
        if active.isEmpty { focusHome?() }
        restoreDrafts()
      }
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
      var detail = ""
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

  private func remember(_ url: URL, replacing previous: String? = nil, refreshBookmark: Bool = false) async {
    let store = ScopedFileRecords.shared
    let path = url.standardizedFileURL.path
    if refreshBookmark || previous != path {
      do { try await store.remember(url) }
      catch { return }
    }
    guard !closed else { return }
    let token = recentFiles.first { $0.path == path || $0.path == previous }?.token ?? UUID().uuidString
    recentFiles.removeAll { $0.path == path || $0.path == previous }
    recentFiles.insert((token, path), at: 0)
    let evicted = recentFiles.dropFirst(recentLimit).map { $0.path }
    recentFiles = Array(recentFiles.prefix(recentLimit))
    recentStore.set(recentFiles.map { $0.path }, forKey: recentKey)
    publishRecents()
    if let previous, previous != path { try? await store.forget(path: previous) }
    for path in evicted { try? await store.forget(path: path) }
  }

  func forget(_ token: String) {
    run(onSuccess: { [weak self] in self?.clearStorageNotice() }) { [self] in
      await forgetRecent(token)
    }
  }

  private func forgetRecent(_ token: String) async {
    let removed = recentFiles.enumerated().filter { $0.offset >= recentLimit || $0.element.token == token }
    recentFiles = recentFiles.prefix(recentLimit).filter { $0.token != token }
    recentStore.set(recentFiles.map { $0.path }, forKey: recentKey)
    publishRecents()
    for (_, item) in removed { try? await ScopedFileRecords.shared.forget(path: item.path) }
  }

  func reopen(_ token: String) {
    guard let item = recentFiles.first(where: { $0.token == token }) else { return }
    run(onSuccess: { [weak self] in self?.clearStorageNotice() }) { [self] in
      beginFIGPreparation(URL(fileURLWithPath: item.path))
      let store = ScopedFileRecords.shared
      let grant: ScopedFile
      let data: Data
      let needsBookmark: Bool
      do {
        let resolved = try await store.reopen(path: item.path)
        needsBookmark = resolved == nil
        grant = resolved ?? ScopedFile(URL(fileURLWithPath: item.path), access: .read)
        guard let bytes = try await store.read(grant) else {
          throw CocoaError(.fileReadNoSuchFile)
        }
        data = bytes
      } catch {
        guard !closed else { return }
        finishFIGPreparation(.failed)
        await forgetRecent(token)
        throw Failure((documentErrors["open"] ?? "Could not open FIG.") + " " + error.localizedDescription)
      }
      guard !closed else { return }
      let url = grant.url
      let path = url.standardizedFileURL
      if let existing = paths.first(where: { $0.value == path }) {
        figPreparation = nil
        switchTab(existing.key)
      } else {
        try await loadDocument(url, name: url.lastPathComponent, bytes: data, rememberFile: false)
      }
      await remember(url, replacing: item.path, refreshBookmark: needsBookmark)
    }
  }

  private func restoreDrafts() {
    run(onSuccess: { [weak self] in self?.clearStorageNotice() }) { [self] in
      // Launched files join the queued drops, which open after the drafts are back.
      defer { acceptLaunches() }
      var failures: [String] = []
      for draft in try await ScopedFileRecords.shared.drafts() {
        guard !closed else { return }
        do { try await loadDocument(nil, name: draft.name, bytes: draft.bytes, draftId: draft.id) }
        catch { failures.append(error.localizedDescription) }
      }
      if !failures.isEmpty { throw Failure(failures.joined(separator: "\n")) }
    }
  }

  private let launches = LaunchRouter()
  private var launched = ""

  // The value counts deliveries, so opening the same file again is a new value.
  func openLaunch(_ value: String) {
    guard value != launched else { return }
    launched = value
    guard let url = URL(string: String(value.drop { $0 != ":" }.dropFirst())) else { return }
    launches.route([url])
  }

  private func acceptLaunches() {
    launches.attach { [weak self] intent in
      guard let self, case .openFile(let file) = intent else { return }
      drops.append(file)
      // A file panel keeps its tab until it ends.
      Task { @MainActor [weak self] in
        while self?.closed == false, self?.window?.attachedSheet != nil {
          try? await Task.sleep(nanoseconds: 100_000_000)
        }
        self?.openDrops()
      }
    }
  }

  private func clearStorageNotice() {
    guard operationKey == "working" else { return }
    if let state { showRevision(state) }
    else { showNotice("") }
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

  func newBoard() {
    untitledBoards += 1
    load(nil, name: untitledBoards == 1 ? "Untitled.jam" : "Untitled \(untitledBoards).jam", board: true)
  }

  private var untitledBoards = 0
  var boardModeChanged: ((Bool) -> Void)?
  var documentStatus: ((String, Bool) -> Void)?
  var tourStatus: ((String) -> Void)?
  var picker: ((String, Bool) -> Void)?
  private var pickers = Set<String>()
  func newTab() {
    guard !busy, !closed, start == nil else { return }
    let id = UUID().uuidString
    pickers.insert(id)
    order.append(id)
    activate(id)
  }

  var selected: ((String, Bool) -> Void)?
  var unsaved: ((String) -> Void)?
  private var pendingClose: (id: String, revision: Int, owner: String)?
  // Keep companion writes out of the gap between a storage acknowledgement
  // in WebKit and AppKit retiring the tab or presenting the saved revision.
  private var finishingDocument: String?
  var onAutomationConsent: ((String) -> Void)?
  private var pendingAutomationConsent: (tabId: String, reply: ([String: Any]) -> Void)?
  private var automationCalls = Set<String>()
  private var automationRefreshes = Set<String>()
  var removed: ((String) -> Void)?
  var canSplit: ((Bool) -> Void)?
  var historyState: ((String) -> Void)?
  private struct Document {
    let engine: Engine
    let filename: String
    var state: Snapshot
    let anchors: [Int: PanelAnchor]
    let ratios: [String: CGFloat]
    var pictures: [String: (NSImage, CGPoint)]
    var checks: [String: Checklist]
  }
  private var tabs = [String: Document]()
  private var order = [String]()
  private var paths = [String: URL]()
  private var active = "" {
    didSet { if active != oldValue { invalidLinkDraft = nil } }
  }
  private var hiddenGuides = Set<String>()
  private var hiddenRulers = Set<String>()
  private var hiddenGrids = Set<String>()
  private var hiddenPanels = Set<String>()
  private var panelsHidden: Bool { hiddenPanels.contains(active) }
  let restorePanels = NSButton(title: "Show UI (⌘ + Backslash)", target: nil, action: nil)

  @objc func toggleUI() {
    if sendingWheel {
      afterInspector { [weak self] in self?.toggleUI() }
      return
    }
    guard !busy, !closed, start == nil, resizing == nil, state?.tour == false else { return }
    iconPicker.close()
    photoPicker.close()
    layoutSubtreeIfNeeded()
    beforeToggle = panes.isEmpty ? [singlePane] : panes
    anchors.removeAll()
    if panelsHidden { hiddenPanels.remove(active) } else { hiddenPanels.insert(active) }
    if showingRevision, let state { showRevision(state) }
    window?.makeFirstResponder(self)
    needsLayout = true
    layoutSubtreeIfNeeded()
  }
  // The notice above the board lists these.
  var fontsChanged: (() -> Void)?
  var fontIssues: [FontIssue] { state?.fontIssues ?? [] }
  private var openFonts = Set<String>()
  var fontsOpen: Bool { openFonts.contains(active) }
  private(set) var retryingFonts = false { didSet { fontsChanged?() } }
  func toggleFonts() {
    if openFonts.remove(active) == nil { openFonts.insert(active) }
    fontsChanged?()
  }
  func selectFontLayers() { paneCommand("selectFontIssues", index: state?.activePane ?? 0) }
  func retryFonts() {
    // Include time waiting for an inspector edit. Enabling online fonts also
    // redraws the page, but only the notice's Retry starts a preparation.
    paneCommand("fonts", index: state?.activePane ?? 0, retryStart: diagnosticsEnabled ? .now : nil)
  }
  private var engine: Engine? {
    didSet {
      if oldValue !== engine { oldValue?.agent.chat?.removeFromSuperview() }
      roomPresenceChanged()
      roomsChanged?()
    }
  }
  var roomsChanged: (() -> Void)?
  var roomPinOpened: ((String?) -> Void)?
  private struct RoomPinSelection: Equatable {
    let tab, room, page, thread: String
    let pane: Int
  }
  private struct RoomPinPress {
    let pin: RoomPinSelection
    let revision, visit: Int
    let pane: Pane
    let start, origin: CGPoint
    var preview: CGPoint?

    mutating func track(_ point: CGPoint) {
      let dx = point.x - start.x, dy = point.y - start.y
      guard preview != nil || hypot(dx, dy) >= 3 else { return }
      preview = CGPoint(x: origin.x + dx / pane.scale, y: origin.y + dy / pane.scale)
    }
  }
  private var roomPinPress: RoomPinPress? {
    didSet {
      if oldValue?.preview != roomPinPress?.preview { needsDisplay = true }
      if oldValue != nil, roomPinPress == nil { scheduleRoomPresence() }
    }
  }
  private var selectedRoomPin: RoomPinSelection? {
    didSet { if oldValue != selectedRoomPin { needsDisplay = true } }
  }
  private let hideCommentsKey = "pencil.hideComments"
  private(set) lazy var hideRoomComments = recentStore.bool(forKey: hideCommentsKey)
  private var hiddenRoomPin: (pin: RoomPinSelection, view: String, visit: Int)?

  // A sibling can close and renumber the pane while its pins are hidden.
  var hiddenRoomThread: String? {
    guard let target = hiddenRoomPin, let state,
          target.pin.tab == active, target.pin.room == room?.id, target.pin.page == state.page,
          target.view == state.view, target.visit == state.visit,
          roomComments.contains(where: { $0.id == target.pin.thread }) else { return nil }
    return target.pin.thread
  }

  func clearHiddenRoomPin() { hiddenRoomPin = nil }

  func toggleRoomComments() {
    guard room?.hasDocument == true else { return }
    hideRoomComments.toggle()
    refreshRoomPinMenu()
    recentStore.set(hideRoomComments, forKey: hideCommentsKey)
    roomPinPress = nil
    needsDisplay = true
    let thread = hiddenRoomThread
    hiddenRoomPin = nil
    if !hideRoomComments, let thread, let room, let state {
      selectedRoomPin = RoomPinSelection(tab: active, room: room.id, page: state.page,
                                         thread: thread, pane: state.activePane ?? 0)
      roomPinOpened?(thread)
    } else {
      roomsChanged?()
    }
  }

  private var openRoomThread: String?

  func retainRoomPin(for thread: String?) {
    if openRoomThread != thread {
      openRoomThread = thread
      refreshRoomPinMenu()
    }
    guard let pin = selectedRoomPin else { return }
    if pin.tab != active || pin.room != room?.id || pin.page != state?.page ||
       pin.pane != (state?.activePane ?? 0) || pin.thread != thread {
      selectedRoomPin = nil
    }
  }

  func centerRoomPin(_ thread: String, zoom: CGFloat) {
    // Focusing Reply can start a Properties commit. paneCommand queues
    // navigation behind that edit and resolves the updated anchor.
    guard let state, let room, room.hasDocument else { return }
    let pin = RoomPinSelection(tab: active, room: room.id, page: state.page,
                               thread: thread, pane: state.activePane ?? 0)
    if hideRoomComments {
      hiddenRoomPin = (pin, state.view, state.visit)
      roomsChanged?()
    } else {
      selectedRoomPin = pin
    }
    paneCommand("zoomPane", index: pin.pane, zoom: zoom, pin: pin)
  }

  func visitRoomThread(_ thread: RoomComment, then open: @escaping () -> Void) {
    guard let source = state, let roomID = room?.id else { return }
    afterInspector { [weak self, tab = active] in
      guard let self, active == tab, room?.id == roomID, let engine, let state,
            state.activePane == source.activePane, state.visit == source.visit,
            roomComments(on: thread.pageId).contains(where: { $0.id == thread.id }) else { return }
      followRoomPeer(nil)
      run(onSuccess: { [weak self] in
        guard let self, active == tab, room?.id == roomID, self.state?.page == thread.pageId,
              self.state?.activePane == source.activePane, roomComments.contains(where: { $0.id == thread.id }) else { return }
        open()
      }) { [self] in
        let result: Snapshot = try await engine.request(["op": "roomViewport", "roomId": roomID,
          "threadId": thread.id, "pageId": thread.pageId, "revision": state.revision, "visit": state.visit])
        guard !closed else { return }
        anchors.removeValue(forKey: state.activePane ?? 0)
        try show(result)
      }
    }
  }

  var room: RoomStatus? { engine?.room }
  var openTabIds: Set<String> { Set(order) }
  var roomCommentTab: String { active }
  var roomCommentPage: String? { state?.page }
  private let onlyMineKey = "pencil.onlyMyThreads"
  lazy var onlyMyThreads = recentStore.bool(forKey: onlyMineKey) {
    didSet { recentStore.set(onlyMyThreads, forKey: onlyMineKey) }
  }
  private let onlyPageKey = "pencil.onlyCurrentPage"
  lazy var onlyCurrentPage = recentStore.bool(forKey: onlyPageKey) {
    didSet { recentStore.set(onlyCurrentPage, forKey: onlyPageKey) }
  }
  private let oldestFirstKey = "pencil.oldestCommentsFirst"
  lazy var oldestCommentsFirst = recentStore.bool(forKey: oldestFirstKey) {
    didSet { recentStore.set(oldestCommentsFirst, forKey: oldestFirstKey) }
  }
  private var defaultGuestName = ""
  var showResolvedRoomComments = false {
    didSet {
      if oldValue != showResolvedRoomComments {
        refreshRoomPinMenu()
        needsDisplay = true
      }
    }
  }
  var roomComments: [RoomComment] {
    guard let page = state?.page else { return [] }
    return roomComments(on: page)
  }

  var listedRoomComments: [RoomComment] {
    onlyCurrentPage ? roomComments : roomComments(on: nil)
  }

  private func roomComments(on page: String?) -> [RoomComment] {
    (room?.comments?.threads ?? []).filter {
      (page == nil || $0.pageId == page) && (showResolvedRoomComments || !$0.resolved)
    }
  }
  var canPostRoomComment: Bool { canShareRoom && room?.hasDocument == true && state != nil }
  var canShareRoom: Bool { !busy && state?.tour == false && engine != nil }
  var canJoinRoom: Bool { !busy && !closed && state?.tour != true }
  var roomLabels: [String: String] = [:]
  private var roomPointer: CGPoint?
  private var roomPresenceTask: Task<Void, Never>?
  private var sentRoomPresence: RoomPeer.Presence?
  private var appliedRoomFollow: RoomPeer?
  private var stoppingRoomFollow = false

  func setRoomGuestName(_ name: String) {
    sendRoomAction(["op": "roomSetGuestName", "name": name])
  }

  func addRoomComment(text: String) async throws -> Bool {
    guard canPostRoomComment, let state, let room, let engine,
          !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
    layoutSubtreeIfNeeded()
    let index = state.activePane ?? 0
    let pane = panes.indices.contains(index) ? panes[index] : singlePane
    let point = pane.unproject(CGPoint(x: pane.bounds.midX, y: pane.bounds.midY))
    return try await engine.addRoomComment(text: text, roomId: room.id, pageId: state.page, visit: state.visit, at: point)
  }

  private func roomCommentEngine(tab: String, roomId: String, pageId: String, visit: Int,
                                 threadId: String, resolved: Bool) -> Engine? {
    guard canPostRoomComment, active == tab, room?.id == roomId, state?.page == pageId, state?.visit == visit,
          roomComments.contains(where: { $0.id == threadId && $0.resolved == resolved }) else { return nil }
    return engine
  }

  func addRoomReply(text: String, tab: String, roomId: String, pageId: String, visit: Int, threadId: String,
                    replyToResolved: Bool) async throws -> Bool {
    guard let engine = roomCommentEngine(tab: tab, roomId: roomId, pageId: pageId, visit: visit,
                                         threadId: threadId, resolved: replyToResolved),
          !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
    return try await engine.addRoomReply(text: text, roomId: roomId, pageId: pageId, visit: visit,
                                         threadId: threadId, replyToResolved: replyToResolved)
  }

  func setRoomCommentResolved(_ resolved: Bool, tab: String, roomId: String, pageId: String, visit: Int,
                              threadId: String) async throws -> Bool {
    guard let engine = roomCommentEngine(tab: tab, roomId: roomId, pageId: pageId, visit: visit,
                                         threadId: threadId, resolved: !resolved) else { return false }
    return try await engine.setRoomCommentResolved(resolved, roomId: roomId, pageId: pageId, visit: visit,
                                                  threadId: threadId)
  }

  func deleteRoomReply(tab: String, roomId: String, pageId: String, view: String, visit: Int,
                       threadId: String, replyId: String) async throws -> Bool {
    guard canPostRoomComment, !closed, active == tab, room?.id == roomId, let state,
          state.page == pageId, state.view == view, state.visit == visit, let engine,
          let thread = roomComments.first(where: { $0.id == threadId }),
          thread.replies.contains(where: { $0.id == replyId }) else { return false }
    return try await engine.deleteRoomReply(roomId: roomId, pageId: pageId, visit: visit,
                                            threadId: threadId, replyId: replyId, pane: state.activePane ?? 0)
  }

  func followRoomPeer(_ peerId: String?) {
    guard room != nil else { return }
    if peerId == nil {
      guard room?.followedPeerId != nil, !stoppingRoomFollow else { return }
      stoppingRoomFollow = true
    }
    sendRoomAction(["op": "roomFollow", "peerId": peerId.map { $0 as Any } ?? NSNull()])
  }

  private func sendRoomAction(_ action: [String: Any]) {
    guard let engine, let room else { return }
    var message = action
    message["roomId"] = room.id
    Task { @MainActor in
      let _: Bool? = try? await engine.request(message)
    }
  }

  private func roomPresenceChanged() {
    refreshRoomPinMenu()
    if let press = roomPinPress, room?.id != press.pin.room ||
       !roomComments(on: press.pin.page).contains(where: { $0.id == press.pin.thread }) {
      roomPinPress = nil
    }
    guard let room else {
      sentRoomPresence = nil
      appliedRoomFollow = nil
      stoppingRoomFollow = false
      needsDisplay = true
      return
    }
    if room.followedPeerId == nil {
      appliedRoomFollow = nil
      stoppingRoomFollow = false
    }
    needsDisplay = true
    scheduleRoomPresence()
  }

  private func scheduleRoomPresence() {
    guard room != nil, roomPresenceTask == nil else { return }
    roomPresenceTask = Task { @MainActor [weak self] in
      try? await Task.sleep(for: .milliseconds(33))
      guard let self else { return }
      roomPresenceTask = nil
      guard !closed, let state, let room, room.hasDocument, let engine else { return }
      layoutSubtreeIfNeeded()
      let index = state.activePane ?? 0
      let pane = panes.indices.contains(index) ? panes[index] : singlePane
      let origin = pane.origin
      guard pane.scale.isFinite, pane.scale > 0 else { return }
      let point = roomPointer.map { convert($0, from: nil) }
      let cursor = point.flatMap { point -> RoomPeer.Point? in
        guard pane.bounds.contains(point) else { return nil }
        return .init(x: (point.x - origin.x) / pane.scale, y: (point.y - origin.y) / pane.scale)
      }
      let camera = PaneCamera(x: (pane.bounds.midX - origin.x) / pane.scale,
                              y: (pane.bounds.midY - origin.y) / pane.scale, zoom: pane.scale)
      let page = state.panePages?[index].page ?? state.page
      let newPage = page != sentRoomPresence?.pageId
      let newCursor = newPage || cursor != sentRoomPresence?.cursor
      let newView = newPage || camera != sentRoomPresence?.viewport || state.selection != sentRoomPresence?.selection
      if newCursor || newView {
        sentRoomPresence = .init(name: room.guestName, pageId: page, cursor: cursor,
                                 viewport: camera, selection: state.selection, color: nil)
        var publish: [String: Any] = ["op": "roomPresence", "pageId": page]
        if newCursor { publish["cursor"] = cursor.map { ["x": $0.x, "y": $0.y] as Any } ?? NSNull() }
        if newView {
          publish["viewport"] = ["x": camera.x, "y": camera.y, "zoom": camera.zoom]
          publish["selection"] = state.selection
        }
        sendRoomAction(publish)
      }
      guard !busy, start == nil, resizing == nil, roomPinPress == nil,
            !hasMarkedText(), !inspectorFocused, !stoppingRoomFollow,
            let peer = room.peers.first(where: { $0.peerId == room.followedPeerId }),
            peer.presence.pageId != nil || peer.presence.viewport != nil else { return }
      if let appliedRoomFollow, appliedRoomFollow.peerId == peer.peerId,
         appliedRoomFollow.presence.pageId == peer.presence.pageId,
         appliedRoomFollow.presence.viewport == peer.presence.viewport { return }
      appliedRoomFollow = peer
      run(keepingLabel: peer.presence.pageId == nil || state.page == peer.presence.pageId) { [self] in
        let result: Snapshot? = try await engine.request(["op": "roomViewport", "roomId": room.id, "peerId": peer.peerId])
        guard let result, !closed, self.engine === engine else { return }
        if result.page != state.page {
          appliedRoomFollow = nil
          try show(result)
        } else if !stoppingRoomFollow, self.room?.followedPeerId == peer.peerId {
          try show(result)
        }
      }
    }
  }

  func shareRoom() {
    guard canShareRoom, let engine, engine.room == nil else { return }
    run(keepingLabel: true) { [self] in
      let room: RoomStatus = try await engine.request(["op": "roomAttach", "seed": true, "defaultGuestName": defaultGuestName])
      guard !closed, self.engine === engine else { return }
      defaultGuestName = room.guestName
      engine.room = room
      if let state { showRevision(state) }
    }
  }

  func joinRoom(_ input: String, joined: @escaping () -> Void) {
    guard canJoinRoom else { return }
    run(keepingLabel: true) { [self] in
      let next = documentEngine()
      pending = next
      defer {
        pending = nil
        if engine !== next { next.close() }
      }
      try await next.start()
      guard !closed else { return }
      let parsed: String? = try await next.request(["op": "roomParse", "value": input.trimmingCharacters(in: .whitespacesAndNewlines)])
      guard let id = parsed else { throw Failure(roomLabels["invalidRoomLink"] ?? "Enter a valid room link or ID.") }
      if engine?.room?.id == id {
        if let state { showRevision(state) }
        joined()
        return
      }
      if let existing = order.first(where: { tabs[$0]?.engine.room?.id == id }) {
        switchTab(existing)
        joined()
        return
      }
      let name = (roomLabels["sharedFile"] ?? "Shared file") + ".fig"
      let snapshot: Snapshot = try await next.request(["op": "new", "name": name])
      let room: RoomStatus = try await next.request(["op": "roomAttach", "roomId": id, "seed": false,
                                                    "defaultGuestName": defaultGuestName])
      guard !closed else { return }
      defaultGuestName = room.guestName
      park()
      let previous = filename
      filename = name
      do { try show(snapshot, replacing: true) }
      catch { tabs.removeValue(forKey: active); filename = previous; throw error }
      next.room = room
      engine = next
      bindEngine(next, tabId: active)
      next.room = try await next.request(["op": "roomStatus"])
      guard !closed else { return }
      if next.room?.hasDocument == true { refreshExternal(active, target: next) }
      joined()
    }
  }

  func leaveRoom() {
    guard canShareRoom, let engine, engine.room != nil else { return }
    run(keepingLabel: true) { [self] in
      let _: Bool = try await engine.request(["op": "roomLeave"])
      engine.room = nil
      if !closed, let state { showRevision(state) }
    }
  }
  var vectorizeProvider: () -> VectorizeProvider? = { nil }
  private var vectorizing = Set<String>()
  var presentVectorizeMenu: (NSMenu, NSEvent, NSView) -> Void = {
    NSMenu.popUpContextMenu($0, with: $1, for: $2)
  }
  private var pending: Engine?
  private var filename = ""
  private(set) var state: Snapshot? {
    didSet {
      roomPinPress = nil
      refreshRoomPinMenu()
      if let agent = engine?.agent, let chat = agent.chat, let state,
         oldValue?.revision != state.revision || oldValue?.page != state.page ||
         chat.superview == nil {
        refreshChat()
        // Manual edits and page changes can invalidate a preview or reply undo.
        Task { try? await agent.control("snapshot") }
      }
      if let resize = resizeDraft, state?.selection != [resize.layer.id] ||
         state?.revision != resize.revision || state?.visit != resize.visit ||
         state?.page != resize.page || (state?.activePane ?? 0) != resize.index {
        cancelOperation(nil)
      }
      // Blurring a Properties field can commit between mouse-down and release.
      if !editingInspector { cancelLayerPress() }
      if oldValue?.selection != state?.selection || oldValue?.textTarget != state?.textTarget ||
         oldValue?.page != state?.page || oldValue?.activePane != state?.activePane ||
         oldValue?.textLink?.value != state?.textLink?.value || oldValue?.textLink?.type != state?.textLink?.type {
        invalidLinkDraft = nil
      }
      if !preservingPaintSample { cancelPaintSample() }
      // A selection or camera reply invalidates the outline, but the
      // pointer can stay in place until the next modifier change.
      clearHover(resetPointer: oldValue?.page != state?.page || oldValue?.visit != state?.visit ||
        oldValue?.activePane != state?.activePane || oldValue?.revision != state?.revision)
      fontsChanged?()
      if oldValue?.activePane != state?.activePane || oldValue?.paneSelections?.count != state?.paneSelections?.count {
        selectedRoomPin = nil
      }
      if oldValue?.tour != state?.tour || (room != nil && oldValue?.page != state?.page) { roomsChanged?() }
    }
  }
  private(set) var busy = false {
    didSet {
      chat?.syncControls()
      roomsChanged?()
      if !busy { scheduleRoomPresence() }
    }
  }
  private(set) var closed = false
  private var requestingText = false
  private var selectedText: LabelSelection? {
    didSet {
      cancelPaintSample()
      if (oldValue == nil) != (selectedText == nil) { needsLayout = true }
      inspectTypography()
      resetCaretBlink()
    }
  }
  private var caretHidden = false
  private var caretBlink: Task<Void, Never>?
  // Match Vue's createCaretBlink. Only the overlay changes on a tick.
  private func resetCaretBlink() {
    updateCaretBlink(active: window?.isKeyWindow == true,
      reduceMotion: recentStore.string(forKey: motionKey) == "off" || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
  }
  private func updateCaretBlink(active: Bool, reduceMotion: Bool) {
    caretBlink?.cancel()
    caretBlink = nil
    if caretHidden { caretHidden = false; needsDisplay = true }
    guard !closed, selectedText?.caret != nil || selectedText?.pathCaret != nil, active, !reduceMotion else { return }
    caretBlink = Task { @MainActor [weak self] in
      while !Task.isCancelled {
        do { try await Task.sleep(for: .milliseconds(530)) } catch { return }
        guard !Task.isCancelled, let self else { return }
        self.caretHidden.toggle()
        self.needsDisplay = true
      }
    }
  }
  private func clearSelectedText(keepMark: Bool = false) {
    if !keepMark { discardPreview() }
    if !measuringLabel && resumeWheelLabel == nil { typingGroup = nil }
    labelDrag = nil
    openingKeys = nil
    requestingText = false
    if selectedText != nil { selectedText = nil; needsDisplay = true }
  }
  private var checks = [String: Checklist]()
  private final class ChecklistPresses {
    var targets = [(id: String, start: Int, pane: Int, page: String)]()
  }
  // Only the deferred inspector command or the running edit owns a batch.
  // Dropping either on failure also discards the presses that depended on it.
  private weak var ticks: ChecklistPresses?
  private var pictures = [String: (NSImage, CGPoint)]()
  private var editingInspector = false
  private var applyingHistory = false
  private enum TypographyValue {
    case choice(String)
    case flag(Bool)
    case color(DecorationColor)
    case fixed(Double)
    case length(Double, String)
    case axis(String, Double)
    case optical(Bool)
    case automatic
    var input: Any {
      switch self {
      case .choice(let value): return value
      case .flag(let value): return value
      case .color(let c): return ["r": c.r, "g": c.g, "b": c.b, "a": c.a]
      case .fixed(let value): return value
      case .axis(let tag, let value): return ["tag": tag, "value": value] as [String: Any]
      case .optical(let auto): return ["tag": "opsz", "value": auto ? "AUTO" : "FIXED"]
      case .length(let value, let unit): return ["value": value, "unit": unit] as [String: Any]
      case .automatic: return NSNull()
      }
    }
  }
  private enum InspectorEdit {
    case vectorRadius(index: Int, radius: Double)
    case positionSelection(ids: [String], axis: String, value: Double)
    case link(String)
    case typography(String, TypographyValue)
  }
  private var inspectorEdits = [(String?, InspectorEdit)]()
  private var pendingLink: String?
  private var invalidLinkDraft: String?
  // The field takes focus immediately, even before the queued caret
  // arrives. Never substitute the layer's first link for a missing one.
  private struct RangeLink {
    var selection: LabelSelection?
    var typed = false
  }
  private var rangeLink: RangeLink?
  private var inspectedLink: Snapshot.TextLink? {
    if let rangeLink { return rangeLink.selection?.textLink }
    return state?.textLink
  }
  private var afterEdit: (() -> Void)?
  private struct ToolZoom {
    let index: Int
    var out: Bool
    var box: CGRect?
  }
  private var zoomKey: UInt16? {
    didSet { window?.invalidateCursorRects(for: self) }
  }
  private var zoomOutCursor = false {
    didSet { if oldValue != zoomOutCursor { window?.invalidateCursorRects(for: self) } }
  }
  private static func viewportCursor(_ name: String, fallback: NSCursor) -> NSCursor {
    let path = Bundle.main.resourceURL?.appendingPathComponent("Engine.bundle/" + name + ".svg")
    // AppKit's SVG decoder ignores feDropShadow. Remove the reference
    // before adding the same shadow, including on future decoders.
    guard let path, let svg = try? String(contentsOf: path, encoding: .utf8),
          let image = NSImage(data: Data(svg.replacingOccurrences(of: "filter=\"url(#shadow)\"", with: "").utf8)),
          image.isValid else { return fallback }
    let artwork = NSImage(size: CGSize(width: 32, height: 32), flipped: false) { rect in
      NSGraphicsContext.saveGraphicsState()
      defer { NSGraphicsContext.restoreGraphicsState() }
      let shadow = NSShadow()
      shadow.shadowColor = NSColor.black.withAlphaComponent(0.5)
      shadow.shadowOffset = CGSize(width: 0, height: -1.25)
      shadow.shadowBlurRadius = 2
      shadow.set()
      image.draw(in: rect, from: .zero, operation: .sourceOver, fraction: 1)
      return true
    }
    return NSCursor(image: artwork, hotSpot: CGPoint(x: 16, y: 16))
  }
  private static let zoomInCursor = viewportCursor("zoom-in", fallback: .crosshair)
  private static let zoomAwayCursor = viewportCursor("zoom-out", fallback: .crosshair)
  private static let panCursor = viewportCursor("hand", fallback: .openHand)
  private static let draggingCursor = viewportCursor("hand-grab", fallback: .closedHand)
  private var navigationCursor: NSCursor? {
    if panDrag != nil { return Self.draggingCursor }
    if hand { return Self.panCursor }
    if zoomKey != nil || toolZoom != nil { return zoomOutCursor ? Self.zoomAwayCursor : Self.zoomInCursor }
    return nil
  }
  private var toolZoom: ToolZoom?
  private var hand = false {
    didSet { if hand != oldValue { window?.invalidateCursorRects(for: self) } }
  }
  private var panDrag: (index: Int, delta: CGPoint, middle: Bool)? {
    didSet {
      if (panDrag == nil) != (oldValue == nil) { window?.invalidateCursorRects(for: self) }
    }
  }
  private struct Marquee {
    let index: Int
    let pane: Pane
    let rows: [Layer]
    let nested: Bool
    let sectionOnClick: String?
    var rect: CGRect?
    var ids = [String]()
  }
  private struct GuideDrag {
    let index: Int
    let pane: Pane
    let axis: String
    var source: GuideHit?
    var owner: Layer?
    var lastPoint: CGPoint?
    var position: CGFloat?
  }
  private var guideDrag: GuideDrag? {
    didSet { if oldValue?.axis != guideDrag?.axis { window?.invalidateCursorRects(for: self) } }
  }
  private var marquee: Marquee?
  enum VectorTool: String {
    case pen = "PEN", pencil = "PENCIL"
  }
  private enum DrawShape: String {
    case rectangle = "RECTANGLE", ellipse = "ELLIPSE", line = "LINE", frame = "FRAME", section = "SECTION", polygon = "POLYGON", star = "STAR", pen = "PEN", pencil = "PENCIL"
    case shapeWithText = "SHAPE_WITH_TEXT", sticky = "STICKY", connector = "CONNECTOR", text = "TEXT", spec = "SPEC"

    var name: String { rawValue.capitalized }
  }
  private var drawTool: DrawShape? {
    didSet {
      for (shape, button) in boardTools { button.state = drawTool == shape ? .on : .off }
    }
  }
  private final class ToolButton: NSButton {
    weak var board: Board?
    override func keyDown(with event: NSEvent) {
      if board?.traverseStops(event, from: self) != true { super.keyDown(with: event) }
    }
  }
  private let boardTools: [(DrawShape, ToolButton)] = [
    (.shapeWithText, ToolButton()), (.sticky, ToolButton()), (.connector, ToolButton()),
    (.section, ToolButton()), (.text, ToolButton()), (.spec, ToolButton()),
  ]
  private let editSpecButton = ToolButton()
  private var markdownLabels = ["Edit Markdown", "Cancel", "Apply"]

  func configureBoardTools(_ labels: [String]) {
    guard labels.count == 10 else { return }
    for (i, entry) in boardTools.enumerated() {
      entry.1.title = labels[i + 1]
      entry.1.toolTip = labels[i + 1]
    }
    markdownLabels = Array(labels.suffix(3))
    editSpecButton.title = markdownLabels[0]
    editSpecButton.toolTip = markdownLabels[0]
  }
  private func showsBoardTool(_ shape: DrawShape) -> Bool {
    guard let state, !state.tour, state.toolProfile?.allows(shape.rawValue) != false else { return false }
    return state.boardMode ? shape != .spec : state.documentKind == "design" && shape == .spec
  }
  @objc private func chooseBoardTool(_ button: NSButton) {
    guard let shape = boardTools.first(where: { $0.1 === button })?.0, showsBoardTool(shape) else { return }
    armShape(shape)
  }

  private final class MarkdownSheet: NSPanel {
    let source = NSTextView()
    let error = NSTextField(wrappingLabelWithString: "")
    let apply = NSButton()
    let cancel = NSButton()
    var onApply: (() -> Void)?

    init(labels: [String], markdown: String) {
      super.init(contentRect: CGRect(x: 0, y: 0, width: 560, height: 370),
                 styleMask: [.titled], backing: .buffered, defer: false)
      title = labels[0]
      let scroll = NSScrollView(frame: CGRect(x: 20, y: 82, width: 520, height: 268))
      scroll.hasVerticalScroller = true
      scroll.borderType = .bezelBorder
      source.frame.size = scroll.contentSize
      source.minSize = scroll.contentSize
      source.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
      source.isVerticallyResizable = true
      source.autoresizingMask = [.width]
      source.textContainer?.widthTracksTextView = true
      source.isRichText = false
      source.isAutomaticQuoteSubstitutionEnabled = false
      source.isAutomaticDashSubstitutionEnabled = false
      source.isAutomaticTextReplacementEnabled = false
      source.allowsUndo = true
      source.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
      source.setAccessibilityLabel(labels[0])
      source.string = markdown
      scroll.documentView = source
      error.frame = CGRect(x: 20, y: 48, width: 520, height: 30)
      error.textColor = .systemRed
      cancel.title = labels[1]
      cancel.keyEquivalent = "\u{1b}"
      cancel.action = #selector(cancelEdit)
      apply.title = labels[2]
      apply.action = #selector(applyEdit)
      var right: CGFloat = 540
      for button in [apply, cancel] {
        button.bezelStyle = .rounded
        button.target = self
        button.sizeToFit()
        button.setFrameOrigin(CGPoint(x: right - button.frame.width, y: 12))
        right = button.frame.minX - 8
      }
      for view in [scroll, error, cancel, apply] as [NSView] { contentView?.addSubview(view) }
      initialFirstResponder = source
    }

    @objc private func cancelEdit() { sheetParent?.endSheet(self) }
    @objc private func applyEdit() { onApply?() }
  }
  @objc private func editSpecSource() {
    guard !busy, let state, let id = state.specTarget, let engine, let window,
          window.attachedSheet == nil else { return }
    struct Source: Decodable { let markdown: String }
    let tab = active
    func current(_ board: Board) -> Bool {
      !board.closed && board.active == tab && board.engine === engine && board.state?.specTarget == id &&
        board.state?.revision == state.revision && board.state?.visit == state.visit &&
        board.state?.activePane == state.activePane
    }
    run { [self] in
      let source: Source = try await engine.request(["op": "readSpec", "id": id,
                                                   "revision": state.revision, "visit": state.visit])
      guard current(self), window.attachedSheet == nil else { return }
      let sheet = MarkdownSheet(labels: markdownLabels, markdown: source.markdown)
      sheet.onApply = { [weak self, weak sheet, weak window] in
        guard let self, let sheet, let window, window.attachedSheet === sheet, !self.busy else { return }
        let markdown = sheet.source.string
        guard current(self), markdown != source.markdown else { window.endSheet(sheet); return }
        self.run {
          sheet.source.isEditable = false
          sheet.apply.isEnabled = false
          sheet.cancel.isEnabled = false
          defer {
            sheet.source.isEditable = true
            sheet.apply.isEnabled = true
            sheet.cancel.isEnabled = true
          }
          do {
            try await self.submit(["kind": "specSetMarkdown", "id": id, "markdown": markdown])
            if window.attachedSheet === sheet { window.endSheet(sheet) }
          } catch {
            if !current(self) {
              if window.attachedSheet === sheet { window.endSheet(sheet) }
              throw error
            }
            sheet.error.stringValue = error.localizedDescription
            sheet.makeFirstResponder(sheet.source)
          }
        }
      }
      window.beginSheet(sheet) { [weak self, weak window] _ in
        if let self, let window { window.makeFirstResponder(self) }
      }
    }
  }

  private func connectorEndpoint(_ point: CGPoint, pane: Pane, index: Int, state: Snapshot) -> [String: Any] {
    let world = pane.unproject(point)
    var endpoint: [String: Any] = ["position": ["x": world.x, "y": world.y]]
    if pane.bounds.contains(point),
       let hit = state.layerHit(in: index, at: world, scale: pane.scale, deep: true, skipConnectors: true) {
      endpoint = ["nodeId": hit.id]
    }
    return endpoint
  }
  private struct VectorPoint {
    var x: CGFloat
    var y: CGFloat
    var tangent: CGVector?

    var payload: [String: Any] {
      var point: [String: Any] = ["x": x, "y": y]
      if let tangent { point["tangent"] = ["dx": tangent.dx, "dy": tangent.dy] }
      return point
    }
  }
  private struct VectorDraft {
    let tool: VectorTool
    let tab, page: String
    let index, visit, revision: Int
    let pane: Pane
    var points = [VectorPoint]()
    var cursor: CGPoint?
    var straight = false
    var path: OpenVectorPath?
    var endpoint: Int?
    var tangent: CGVector?
  }
  private struct PenClose {
    let target, press: CGPoint

    func tangent(at point: CGPoint) -> CGVector? {
      guard point != press, point != target else { return nil }
      return CGVector(dx: point.x - target.x, dy: point.y - target.y)
    }
  }
  private var penDraft: VectorDraft?
  private var pathEdit: String?
  private var penClose: PenClose?
  private var penAnchor = false
  private var pencilDraft: VectorDraft?
  private struct ShapeGeometry {
    let box: CGRect
    var rotation: CGFloat? = nil
  }
  private struct ShapeDraft {
    let shape: DrawShape
    let tab, page: String
    let index, visit, revision: Int
    let pane: Pane
    let snapGrid: CGFloat?
    let parent: (id: String, transform: CGAffineTransform)?
    var connectorStart: [String: Any]?
    var point: CGPoint?
    var geometry = ShapeGeometry(box: .zero)
    var box: CGRect { geometry.box }

    func geometry(from start: CGPoint, to point: CGPoint, constrain: Bool) -> ShapeGeometry {
      func local(_ point: CGPoint) -> CGPoint {
        let world = pane.unproject(point)
        let local = parent.map { world.applying($0.transform.inverted()) } ?? world
        guard let snapGrid else { return local }
        return CGPoint(x: floor(local.x / snapGrid + 0.5) * snapGrid,
                       y: floor(local.y / snapGrid + 0.5) * snapGrid)
      }
      let origin = local(start), end = local(point)
      let x = origin.x, y = origin.y
      var dx = end.x - x, dy = end.y - y
      if shape == .line || shape == .connector {
        let angle = atan2(dy, dx) * 180 / .pi
        return ShapeGeometry(box: CGRect(x: x, y: y, width: hypot(dx, dy), height: 0),
                             rotation: constrain && shape == .line ? floor(angle / 45 + 0.5) * 45 : angle)
      }
      if shape == .sticky {
        let size = max(abs(dx), abs(dy))
        return ShapeGeometry(box: CGRect(x: dx < 0 ? x - size : x, y: dy < 0 ? y - size : y,
                                         width: size, height: size))
      }
      if constrain {
        let size = max(abs(dx), abs(dy))
        dx = dx == 0 ? 0 : dx < 0 ? -size : size
        dy = dy == 0 ? 0 : dy < 0 ? -size : size
      }
      return ShapeGeometry(box: CGRect(x: x + min(0, dx), y: y + min(0, dy), width: abs(dx), height: abs(dy)))
    }
  }
  private var shapeDraft: ShapeDraft?
  private struct ResizeHandle {
    // Direction from the center. Zero leaves that axis centered.
    let x, y: CGFloat
    static let all = [
      ResizeHandle(x: -1, y: -1), ResizeHandle(x: 0, y: -1), ResizeHandle(x: 1, y: -1),
      ResizeHandle(x: 1, y: 0), ResizeHandle(x: 1, y: 1), ResizeHandle(x: 0, y: 1),
      ResizeHandle(x: -1, y: 1), ResizeHandle(x: -1, y: 0)
    ]

    func center(in box: CGRect) -> CGPoint {
      CGPoint(x: box.midX + x * box.width / 2, y: box.midY + y * box.height / 2)
    }

    static func hit(_ point: CGPoint, in box: CGRect) -> ResizeHandle? {
      guard max(box.width, box.height) >= 10 else { return nil }
      var closest: ResizeHandle?
      var reach: CGFloat = 7.5
      for handle in all {
        let center = handle.center(in: box)
        let distance = hypot(point.x - center.x, point.y - center.y)
        if distance <= reach {
          closest = handle
          reach = distance
        }
      }
      return closest
    }

    func resize(_ box: CGRect, dx: CGFloat, dy: CGFloat, aspect: CGFloat?) -> CGRect {
      var width = box.width + x * dx
      var height = box.height + y * dy
      // Keep sizes signed until the opposite anchor is fixed, even when crossing it.
      if let aspect {
        let signX: CGFloat = width < 0 ? -1 : 1
        let signY: CGFloat = height < 0 ? -1 : 1
        if y == 0 || (x != 0 && abs(width) >= abs(height) * aspect) {
          width = signX * max(abs(width), 1, aspect)
          height = signY * abs(width) / aspect
        } else {
          height = signY * max(abs(height), 1, 1 / aspect)
          width = signX * abs(height) * aspect
        }
      }
      let left = box.minX + (1 - x) * (box.width - width) / 2
      let top = box.minY + (1 - y) * (box.height - height) / 2
      return CGRect(x: left + min(0, width), y: top + min(0, height),
                    width: max(1, abs(width)), height: max(1, abs(height)))
    }
  }
  private struct ResizeDraft {
    let tab, page: String
    let index, visit, revision: Int
    let pane: Pane
    let layer: Layer
    let handle: ResizeHandle
    var point: CGPoint?
    var box: CGRect

    func bounds(from start: CGPoint, to point: CGPoint, shift: Bool) -> CGRect {
      let aspect = layer.resizeAspect ?? (shift ? layer.width / layer.height : nil)
      return handle.resize(layer.box, dx: (point.x - start.x) / pane.scale,
                           dy: (point.y - start.y) / pane.scale, aspect: aspect)
    }
  }
  private var resizeDraft: ResizeDraft?
  private var moveTarget: Layer?
  private var moveScale: CGFloat = 1
  private var movePane = 0
  private var moveBounds = CGRect.null
  private var moveGuides = [CanvasGuide]()
  private var moveTargets = [(box: CGRect, selected: Bool)]()
  private var duplicatePoint: CGPoint?
  private var duplicating = false
  private var nestedMoveRequest: UUID?
  private var nestedMoveDelta: CGPoint?
  private var nestedMovePainting = false
  private var nestedMoveRaster: (id: String, picture: (NSImage, CGPoint)?)?
  private var nudgeGesture: (id: String, time: TimeInterval, tab: String, visit: Int, pane: Int?, ids: [String])?
  private var nudging = false
  private var pendingNudges = [[String: Any]]()
  private struct SnapLine {
    let axis: String
    let position: CGFloat
    var from: CGFloat
    var to: CGFloat
  }
  private var snapLines = [SnapLine]()
  private var moveSelection = [String]()
  private var movable = [String]()
  private var boardGroupOrigins = [String: CGPoint]()
  private var removeOnClick: [String]?
  private var start: CGPoint?
  private var cardRemoval: (index: Int, ids: [String], dragged: Bool)?
  private var preview: CGRect?
  private let title = NSTextField(labelWithString: "Open a FIG to start")
  private let xLabel = NSTextField(labelWithString: "X")
  private let yLabel = NSTextField(labelWithString: "Y")
  private let xField = NSTextField()
  private let yField = NSTextField()
  private let caseLabel = NSTextField(labelWithString: "Text case")
  // A popup click must not resign the board and discard the range
  // before AppKit sends the action.
  private class CaseMenu: NSPopUpButton {
    var keepsSelection = false
    override var acceptsFirstResponder: Bool { !keepsSelection && super.acceptsFirstResponder }
    override func mouseDown(with event: NSEvent) {
      guard isEnabled else { return }
      super.mouseDown(with: event)
    }
    override func becomeFirstResponder() -> Bool {
      guard super.becomeFirstResponder() else { return false }
      (superview as? InspectorContent)?.revealInspectorControl(self)
      return true
    }
  }
  private final class InspectorOptionMenu: CaseMenu {
    private final class Cell: NSPopUpButtonCell {
      private func wrapped(_ title: NSAttributedString, width: CGFloat) -> NSAttributedString? {
        guard width > 0, title.size().width > width else { return nil }
        let text = NSMutableAttributedString(attributedString: title)
        let paragraph = (title.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle)?
          .mutableCopy() as? NSMutableParagraphStyle ?? NSMutableParagraphStyle()
        paragraph.lineBreakMode = .byWordWrapping
        text.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: text.length))
        return text
      }
      private func titleHeight(_ title: NSAttributedString, width: CGFloat) -> CGFloat {
        ceil(title.boundingRect(with: NSSize(width: width, height: .greatestFiniteMagnitude),
                                options: [.usesLineFragmentOrigin, .usesFontLeading]).height)
      }
      func fittingHeight(for width: CGFloat) -> CGFloat {
        let frame = titleRect(forBounds: NSRect(x: 0, y: 0, width: width, height: 26))
        guard let text = wrapped(attributedTitle, width: frame.width) else { return 26 }
        return 26 + max(0, titleHeight(text, width: frame.width) - frame.height)
      }
      override func drawTitle(_ title: NSAttributedString, withFrame frame: NSRect, in view: NSView) -> NSRect {
        guard let text = wrapped(title, width: frame.width) else {
          return super.drawTitle(title, withFrame: frame, in: view)
        }
        let height = titleHeight(text, width: frame.width)
        let rect = NSRect(x: frame.minX, y: frame.midY - height / 2, width: frame.width, height: height)
        text.draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading])
        return rect
      }
    }
    override class var cellClass: AnyClass? {
      get { Cell.self }
      set {}
    }
    override init(frame: NSRect, pullsDown: Bool) {
      super.init(frame: frame, pullsDown: pullsDown)
      bezelStyle = .flexiblePush
    }
    required init?(coder: NSCoder) { nil }
    func fittingHeight(for width: CGFloat) -> CGFloat { (cell as? Cell)?.fittingHeight(for: width) ?? 26 }
  }
  private final class DecorationButton: NSButton {
    var keepsSelection = false
    var keyboardStop = false
    var emphasizesSelection = false
    override var acceptsFirstResponder: Bool { !keepsSelection && super.acceptsFirstResponder }
    override var canBecomeKeyView: Bool {
      keyboardStop ? isEnabled && !isHiddenOrHasHiddenAncestor && acceptsFirstResponder : super.canBecomeKeyView
    }
    override func keyDown(with event: NSEvent) {
      guard keyboardStop, event.keyCode == 48, event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
            let window else { super.keyDown(with: event); return }
      if event.modifierFlags.contains(.shift) { window.selectKeyView(preceding: self) }
      else { window.selectKeyView(following: self) }
    }
    override var state: NSControl.StateValue {
      didSet {
        guard emphasizesSelection, (state == .on) != (symbolConfiguration != nil) else { return }
        updateSelectionSymbol()
        needsDisplay = true
      }
    }
    override func viewDidChangeEffectiveAppearance() {
      super.viewDidChangeEffectiveAppearance()
      if emphasizesSelection { updateSelectionSymbol() }
    }
    private func updateSelectionSymbol() {
      guard state == .on else { symbolConfiguration = nil; return }
      effectiveAppearance.performAsCurrentDrawingAppearance {
        let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        let accent = NSColor.controlAccentColor
        let tint = accent.blended(withFraction: 0.25, of: dark ? .white : .black) ?? accent
        symbolConfiguration = NSImage.SymbolConfiguration(paletteColors: [tint])
      }
    }
    override func draw(_ dirtyRect: NSRect) {
      super.draw(dirtyRect)
      guard emphasizesSelection, state == .on else { return }
      let appearance = effectiveAppearance.name
      let highContrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast ||
        appearance == .accessibilityHighContrastAqua || appearance == .accessibilityHighContrastDarkAqua
      let outline = NSBezierPath(roundedRect: bounds.insetBy(dx: 2.5, dy: 2.5), xRadius: 5, yRadius: 5)
      outline.lineWidth = highContrast ? 2 : 1
      NSColor.labelColor.withAlphaComponent(highContrast ? 1 : 0.72).setStroke()
      outline.stroke()
    }
    override func mouseDown(with event: NSEvent) {
      guard isEnabled else { return }
      super.mouseDown(with: event)
    }
    override func becomeFirstResponder() -> Bool {
      guard super.becomeFirstResponder() else { return false }
      (superview as? InspectorContent)?.revealInspectorControl(self)
      return true
    }
  }
  private let boxLabels = ["Direction", "Vertical trim"].map { NSTextField(labelWithString: $0) }
  private let boxMenus = (0..<2).map { _ in InspectorOptionMenu(frame: .zero, pullsDown: false) }
  private let vectorLabels = (0..<5).map { _ in NSTextField(labelWithString: "") }
  private let vectorMenus = (0..<4).map { _ in InspectorOptionMenu(frame: .zero, pullsDown: false) }
  private let vectorSwap = NSButton()
  private let vectorRadius = InspectorField()
  private let svgExportButton = NSButton(title: "Export SVG", target: nil, action: nil)
  private let iconButton = NSButton(title: "Insert icon", target: nil, action: nil)
  private let iconPicker = IconPicker(frame: .zero)
  private var iconFailure = "The icon could not be inserted."
  private let photoButton = NSButton(title: "Insert photo", target: nil, action: nil)
  private let photoPicker = PhotoPicker(frame: .zero)
  private var photoFailure = "The photo could not be inserted."
  private let imageReplaceButton = NSButton(title: "Replace image", target: nil, action: nil)
  private var imageReplaceFailure = "The image could not be replaced. Choose a valid PNG, JPEG, or WebP image."
  private let imageCropButton = NSButton(title: "Crop image", target: nil, action: nil)
  private let imageCropLabels = ["X (%)", "Y (%)", "Width (%)", "Height (%)"].map { NSTextField(labelWithString: $0) }
  private let imageCropFields = (0..<4).map { _ in InspectorField() }
  private let imageCropApply = NSButton(title: "Apply crop", target: nil, action: nil)
  private let imageCropCancel = NSButton(title: "Cancel", target: nil, action: nil)
  private var imageCropFailure = "The image could not be cropped."
  private struct ImageChoice: Equatable {
    let tab, page, layer: String
    let engine: ObjectIdentifier
    let revision, visit, pane: Int
  }
  private var imageCropDraft: (choice: ImageChoice, initial: [Double])?
  private var svgEffectWarning = "Unsupported effects"
  private let vectorCaps = ["MIXED", "NONE", "ROUND", "SQUARE", "ARROW_LINES", "ARROW_EQUILATERAL",
                            "TRIANGLE_FILLED", "CIRCLE_FILLED", "DIAMOND_FILLED"]
  private var vectorCapTitles = ["Mixed", "None", "Round", "Square", "Open arrow", "Equilateral arrow",
                                 "Filled triangle", "Filled circle", "Filled diamond"]
  private var vectorLocale = Locale(identifier: "en")
  private var vectorVertexTarget: (tab: String, layer: String)?
  private var vertexIndex = 0
  private struct VectorRadiusContext: Equatable {
    let tab, page, layer: String
    let revision, visit, pane, index: Int
  }
  private var vectorRadiusDraft: VectorRadiusContext?

  func configureVectorInspector(_ labels: [String], swap: String, locale: String) {
    guard labels.count == vectorLabels.count + vectorCaps.count else { return }
    for (label, text) in zip(vectorLabels, labels) {
      label.stringValue = text
      label.toolTip = text
    }
    for (menu, text) in zip(vectorMenus, labels) { menu.setAccessibilityLabel(text) }
    vectorRadius.setAccessibilityLabel(labels[4])
    vectorSwap.title = swap
    vectorSwap.toolTip = swap
    vectorCapTitles = Array(labels.dropFirst(vectorLabels.count))
    vectorLocale = Locale(identifier: locale)
    for menu in vectorMenus { menu.removeAllItems() }
    inspectVector()
    needsLayout = true
  }

  func configureSVGExport(label: String, warning: String) {
    svgExportButton.title = label + " SVG"
    svgEffectWarning = warning
  }

  func configureImageCrop(_ labels: [String]) {
    imageCropButton.title = labels[0]
    for i in imageCropFields.indices {
      imageCropLabels[i].stringValue = labels[i + 1]
      imageCropFields[i].setAccessibilityLabel(labels[i + 1])
    }
    imageCropApply.title = labels[5]
    imageCropCancel.title = labels[6]
    imageCropFailure = labels[7]
  }

  func configureImageReplacement(label: String, failure: String) {
    imageReplaceButton.title = label
    imageReplaceFailure = failure
  }

  private func inspectVector() {
    let endpoints = state?.tour == false ? state?.vectorEndpoints : nil
    for (index, value) in [endpoints?.start, endpoints?.end, endpoints?.cap].enumerated() {
      let menu = vectorMenus[index]
      vectorLabels[index].isHidden = value == nil
      menu.isHidden = value == nil
      menu.isEnabled = value != nil && !busy
      guard let value else { continue }
      let first = value == "MIXED" ? 0 : 1
      if menu.numberOfItems != vectorCaps.count - first {
        menu.removeAllItems()
        for i in first..<vectorCaps.count {
          let item = NSMenuItem(title: vectorCapTitles[i], action: nil, keyEquivalent: "")
          item.representedObject = vectorCaps[i]
          item.isEnabled = i != 0
          menu.menu?.addItem(item)
        }
      }
      menu.selectItem(at: (vectorCaps.firstIndex(of: value) ?? first) - first)
    }
    vectorSwap.isHidden = endpoints?.kind != "pair"
    vectorSwap.isEnabled = !busy && endpoints?.canSwap == true
    let vertices = state?.tour == false ? state?.vectorVertices ?? [] : []
    let layer = vertices.isEmpty ? nil : state?.selection.first
    if vectorVertexTarget?.tab != active || vectorVertexTarget?.layer != layer {
      vectorVertexTarget = layer.map { (active, $0) }
      vertexIndex = 0
    }
    let vertex = vertices.first { $0.index == vertexIndex } ?? vertices.first
    vertexIndex = vertex?.index ?? 0
    let menu = vectorMenus[3]
    if menu.numberOfItems != vertices.count {
      menu.removeAllItems()
      let style = IntegerFormatStyle<Int>(locale: vectorLocale)
      for vertex in vertices {
        menu.addItem(withTitle: (vertex.index + 1).formatted(style))
        menu.lastItem?.tag = vertex.index
      }
    }
    menu.selectItem(withTag: vertexIndex)
    vectorLabels[3].isHidden = vertex == nil
    vectorLabels[4].isHidden = vertex == nil
    menu.isHidden = vertex == nil
    vectorRadius.isHidden = vertex == nil
    menu.isEnabled = vertex != nil && !busy
    vectorRadius.isEnabled = vertex != nil && !busy
    if vectorRadius.currentEditor() == nil {
      vectorRadius.stringValue = vertex.map { String($0.cornerRadius) } ?? ""
    }
  }

  @objc private func changeVectorOption(_ sender: NSPopUpButton) {
    guard !closed, !busy, start == nil, sender.isEnabled, !sender.isHidden, let state,
          let index = vectorMenus.firstIndex(where: { $0 === sender }) else { return }
    if index == 3 {
      vertexIndex = sender.selectedTag()
      inspectVector()
    } else if let cap = sender.selectedItem?.representedObject as? String, cap != "MIXED" {
      apply(["kind": "vector", "op": "setStrokeEndpoint", "ids": state.selection,
             "end": ["start", "end", "all"][index], "cap": cap])
    }
  }

  @objc private func swapVectorCaps(_ sender: NSButton) {
    guard sender.isEnabled, !sender.isHidden, state?.vectorEndpoints?.canSwap == true else { return }
    vectorCommand("swapStrokeEndpoints")
  }

  private func vectorRadiusContext() -> VectorRadiusContext? {
    guard let state, state.vectorVertices?.contains(where: { $0.index == vertexIndex }) == true,
          let layer = state.selection.first else { return nil }
    return VectorRadiusContext(tab: active, page: state.page, layer: layer, revision: state.revision,
                               visit: state.visit, pane: state.activePane ?? 0, index: vertexIndex)
  }

  func controlTextDidBeginEditing(_ notification: Notification) {
    if notification.object as? NSTextField === vectorRadius {
      vectorRadiusDraft = vectorRadiusContext()
    }
  }
  private let boxKeys = ["textDirection", "leadingTrim"]
  private let boxChoices = [["AUTO", "LTR", "RTL"], ["NONE", "CAP_HEIGHT"]]
  func configureTextBox(_ labels: [String]) {
    guard labels.count == 5 else { return }
    for (i, menu) in boxMenus.enumerated() {
      let name = labels[i * 2]
      boxLabels[i].stringValue = name
      menu.setAccessibilityLabel(name)
      menu.removeAllItems()
      menu.addItems(withTitles: i == 0 ? [labels[1], "LTR", "RTL"] : [labels[3], labels[4]])
    }
    inspectTypography()
    needsLayout = true
  }
  @objc private func changeBoxOption(_ sender: NSPopUpButton) {
    let choice = sender.indexOfSelectedItem
    guard let i = boxMenus.firstIndex(where: { $0 === sender }), boxChoices[i].indices.contains(choice),
          !sender.isHidden, sender.isEnabled, !closed, !busy || editingInspector, start == nil,
          !measuringLabel, markedInput == nil, let id = state?.textTarget else { inspectTypography(); return }
    applyTypography(boxKeys[i], .choice(boxChoices[i][choice]), id: id)
  }
  private let alignValues = ["LEFT", "CENTER", "RIGHT", "JUSTIFIED", "TOP", "CENTER", "BOTTOM"]
  private let featureMenu = CaseMenu(frame: .zero, pullsDown: true)
  var detailLabels = [String: String]()
  var setLabels = [String]()
  var figureLabels = [String: String]()
  private let figureKeys = ["numberStyle", "numberPosition"]
  private let featureTags = ["LIGA", "CALT", "KERN"]
  func configureFeatures(_ title: String, _ labels: [String]) {
    guard labels.count == featureTags.count, setLabels.count == 5 else { return }
    featureMenu.setAccessibilityLabel(title)
    featureMenu.toolTip = title
    featureMenu.removeAllItems()
    featureMenu.addItem(withTitle: "")
    featureMenu.item(at: 0)?.image = NSImage(systemSymbolName: "textformat", accessibilityDescription: title)
    for (i, label) in labels.enumerated() {
      let item = NSMenuItem(title: label, action: #selector(changeFeature(_:)), keyEquivalent: "")
      item.target = self
      item.tag = i
      featureMenu.menu?.addItem(item)
    }
    let groups = ["letterCase", "numbers", "letterforms"].map { detailLabels[$0] ?? $0 }
      + [setLabels[1], setLabels[3], detailLabels["other"] ?? "other"]
    for label in figureKeys.map({ figureLabels[$0] ?? $0 }) + groups {
      let item = NSMenuItem(title: label, action: nil, keyEquivalent: "")
      item.submenu = NSMenu(title: item.title)
      featureMenu.menu?.addItem(item)
    }
    inspectTypography()
  }
  private func inspectNamed(_ index: Int, _ features: [NamedFeature]) {
    let offset = 1 + featureTags.count + figureKeys.count + index
    guard let item = featureMenu.item(at: offset), let menu = item.submenu else { return }
    item.isHidden = features.isEmpty
    if menu.items.compactMap({ $0.representedObject as? String }) != features.map({ $0.tag }) {
      menu.removeAllItems()
      for feature in features {
        let choice = NSMenuItem(title: "", action: #selector(changeNamed(_:)), keyEquivalent: "")
        choice.target = self
        choice.representedObject = feature.tag
        menu.addItem(choice)
      }
    }
    for (choice, feature) in zip(menu.items, features) {
      var fallback = detailLabels[feature.tag] ?? feature.tag.lowercased()
      if index == 3 || index == 4 {
        let number = String(Int(feature.tag.dropFirst(2)) ?? 0)
        fallback = setLabels[index == 3 ? 2 : 4].replacingOccurrences(of: "{number}", with: number)
      }
      choice.title = feature.name.flatMap { $0.isEmpty ? nil : $0 } ?? fallback
      choice.state = feature.enabled ? .on : .off
    }
  }
  @objc private func changeNamed(_ item: NSMenuItem) {
    guard let tag = item.representedObject as? String, !featureMenu.isHidden, featureMenu.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    item.state = item.state == .on ? .off : .on
    applyTypography(tag, .flag(item.state == .on), id: id)
  }
  private func inspectFigures(_ index: Int, _ choices: [String], _ selected: String?) {
    guard let item = featureMenu.item(at: featureTags.count + 1 + index), let menu = item.submenu else { return }
    item.isHidden = choices.isEmpty
    if menu.items.compactMap({ $0.representedObject as? String }) != choices {
      menu.removeAllItems()
      for value in choices {
        let choice = NSMenuItem(title: figureLabels[value] ?? value, action: #selector(changeFigure(_:)), keyEquivalent: "")
        choice.target = self
        choice.tag = index
        choice.representedObject = value
        menu.addItem(choice)
      }
    }
    for choice in menu.items {
      choice.state = (choice.representedObject as? String) == selected ? .on : .off
    }
  }
  @objc private func changeFigure(_ choice: NSMenuItem) {
    guard figureKeys.indices.contains(choice.tag), let value = choice.representedObject as? String,
          !featureMenu.isHidden, featureMenu.isEnabled, !closed, !busy || editingInspector, start == nil,
          !measuringLabel, markedInput == nil, let id = state?.textTarget else { inspectTypography(); return }
    applyTypography(figureKeys[choice.tag], .choice(value), id: id)
  }
  @objc private func changeFeature(_ item: NSMenuItem) {
    guard featureTags.indices.contains(item.tag), !featureMenu.isHidden, featureMenu.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    item.state = item.state == .on ? .off : .on
    applyTypography(featureTags[item.tag], .flag(item.state == .on), id: id)
  }
  private let listTypes = ["NONE", "UNORDERED", "ORDERED", "CHECKLIST"]
  private let listButtons = (0..<5).map { _ in DecorationButton() }
  func configureLists(_ labels: [String]) {
    guard labels.count == listButtons.count + 1 else { return }
    for (i, button) in listButtons.enumerated() {
      button.toolTip = labels[i + 1]
      button.setAccessibilityLabel(labels[i + 1])
    }
  }
  @objc private func changeList(_ sender: NSButton) {
    guard let i = listButtons.firstIndex(where: { $0 === sender }), !sender.isHidden, sender.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    if i == listTypes.count {
      applyTypography("hangingList", .flag(sender.state == .on), id: id)
    } else {
      sender.state = .on
      applyTypography("listType", .choice(listTypes[i]), id: id)
    }
  }
  private let alignButtons = (0..<7).map { _ in DecorationButton() }
  func configureAlignment(_ labels: [String]) {
    guard labels.count == 8 else { return }
    for (i, label) in [2, 3, 4, 0, 5, 6, 7].enumerated() {
      alignButtons[i].toolTip = labels[label]
      alignButtons[i].setAccessibilityLabel(labels[label])
    }
  }
  @objc private func changeAlignment(_ sender: NSButton) {
    guard let i = alignButtons.firstIndex(where: { $0 === sender }), !sender.isHidden, sender.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    applyTypography(i < 4 ? "textAlignHorizontal" : "textAlignVertical", .choice(alignValues[i]), id: id)
  }
  private let faceButtons = [DecorationButton(), DecorationButton()]
  func configureFaces(_ labels: [String]) {
    guard labels.count == faceButtons.count else { return }
    for (i, button) in faceButtons.enumerated() {
      button.toolTip = labels[i] + (i == 0 ? " (⌘B)" : " (⌘I)")
      button.setAccessibilityLabel(labels[i])
    }
  }
  private let decorations = ["UNDERLINE", "STRIKETHROUGH"]
  private let decorationButtons = [DecorationButton(), DecorationButton()]
  func configureDecorations(_ labels: [String]) {
    guard labels.count == decorations.count else { return }
    for (i, button) in decorationButtons.enumerated() {
      button.toolTip = labels[i]
      button.setAccessibilityLabel(labels[i])
    }
  }
  @objc private func changeDecoration(_ sender: NSButton) {
    guard !sender.isHidden, sender.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    if let index = decorationButtons.firstIndex(where: { $0 === sender }) {
      applyTypography("decoration", .choice(decorations[index]), id: id)
    } else if let index = faceButtons.firstIndex(where: { $0 === sender }) {
      applyTypography("face", .choice(index == 0 ? "BOLD" : "ITALIC"), id: id)
    }
  }
  private let underlineLabel = NSTextField(labelWithString: "Underline style")
  private let underlineMenu = InspectorOptionMenu(frame: .zero, pullsDown: false)
  private let underlineStyles = ["SOLID", "DOTTED", "WAVY"]
  private let skipInk = DecorationButton()
  private let colorLabel = NSTextField(labelWithString: "")
  private let colorValue = NSTextField(labelWithString: "")
  private let colorSwatch = DecorationButton()
  private let channels = (0..<4).map { _ in StyleField() }
  private let channelLabels = ["R", "G", "B", "%"].map { NSTextField(labelWithString: $0) }
  private let sampleButton = DecorationButton()
  private var sampleToken: UUID?
  private var sampleBlurToken: UUID?
  private var pendingSamplePoint: CGPoint?
  private var preservingPaintSample = false
  private var samplingPoint = false
  private var loupePoint: CGPoint?
  private var loupeVisit = 0
  private var loupePixels: [UInt8]? {
    didSet {
      if (oldValue == nil) != (loupePixels == nil) { window?.invalidateCursorRects(for: self) }
      needsDisplay = true
    }
  }
  private var loupeDrawing = false
  private let loupeCursor = NSCursor(image: NSImage(size: NSSize(width: 1, height: 1)), hotSpot: .zero)
  private func clearLoupe() {
    if loupePoint != nil { loupeVisit &+= 1 }
    loupePoint = nil
    if loupePixels != nil { loupePixels = nil }
  }
  private func moveLoupe(to point: CGPoint) {
    guard let state, sampleToken != nil, pendingSamplePoint == nil, !samplingPoint else { clearLoupe(); return }
    let surfaces = panes.isEmpty ? [singlePane] : panes
    let index = state.activePane ?? 0
    guard surfaces.indices.contains(index), surfaces[index].bounds.contains(point) else { clearLoupe(); return }
    guard point != loupePoint else { return }
    loupePoint = point
    needsDisplay = true
    refreshLoupe()
  }
  private func refreshLoupe() {
    guard !loupeDrawing, let token = sampleToken, let point = loupePoint,
          let engine, let state, !closed, !busy, !samplingPoint else { return }
    let visit = loupeVisit
    let index = state.activePane ?? 0
    let pane = panes.isEmpty ? singlePane : panes[index]
    let delta = displayedPan(in: index)
    let x = (point.x - pane.origin.x - delta.x) / pane.scale
    let y = (point.y - pane.origin.y - delta.y) / pane.scale
    loupeDrawing = true
    Task { @MainActor [weak self] in
      struct Grid: Decodable { let pixels: [UInt8]? }
      let grid: Grid? = try? await engine.request(["op": "sampleLoupe", "revision": state.revision,
        "page": state.page, "visit": state.visit, "x": x, "y": y, "scale": pane.scale])
      guard let self else { return }
      self.loupeDrawing = false
      guard self.sampleToken == token, self.loupeVisit == visit else { self.refreshLoupe(); return }
      guard !self.closed, !self.samplingPoint, let bytes = grid?.pixels, bytes.count == 9 * 9 * 4
        else {
          if self.loupePoint != point { self.refreshLoupe() } else { self.clearLoupe() }
          return
        }
      self.loupePixels = bytes
      if self.loupePoint != point { self.refreshLoupe() }
    }
  }
  private func drawLoupe() {
    guard let point = loupePoint, let bytes = loupePixels else { return }
    let wide = state?.colorSpace == "display-p3"
    let left = point.x - 42, top = point.y - 42
    let card = CGRect(x: left, y: top, width: 84, height: 106)
    let outline = NSBezierPath(roundedRect: card, xRadius: 8, yRadius: 8)
    NSColor.windowBackgroundColor.setFill()
    outline.fill()
    NSColor.separatorColor.setStroke()
    outline.stroke()
    for i in 0..<81 {
      let offset = i * 4
      let r = CGFloat(bytes[offset]) / 255, g = CGFloat(bytes[offset + 1]) / 255, b = CGFloat(bytes[offset + 2]) / 255
      let color = wide ? NSColor(displayP3Red: r, green: g, blue: b, alpha: 1)
                       : NSColor(srgbRed: r, green: g, blue: b, alpha: 1)
      let pixel = CGRect(x: left + 6 + CGFloat(i % 9) * 8, y: top + 6 + CGFloat(i / 9) * 8, width: 8, height: 8)
      color.setFill()
      pixel.fill()
      NSColor.black.withAlphaComponent(0.12).setStroke()
      NSBezierPath(rect: pixel).stroke()
      if i == 40 { CGRect(x: left + 7, y: top + 86, width: 12, height: 12).fill() }
    }
    let center = CGRect(x: point.x - 4, y: point.y - 4, width: 8, height: 8)
    NSColor.white.setStroke()
    NSBezierPath(rect: center.insetBy(dx: -1, dy: -1)).stroke()
    NSColor.black.setStroke()
    NSBezierPath(rect: center).stroke()
    let hex = bytes[160...162].map { String(format: "%02X", $0) }.joined()
    (hex as NSString).draw(at: CGPoint(x: left + 24, y: top + 85), withAttributes: [
      .font: NSFont.monospacedSystemFont(ofSize: 11, weight: .regular), .foregroundColor: NSColor.labelColor])
  }
  private func cancelPaintSample() {
    guard sampleToken != nil else { return }
    sampleToken = nil
    sampleBlurToken = nil
    pendingSamplePoint = nil
    clearLoupe()
    samplingPoint = false
    sampleButton.state = .off
    window?.invalidateCursorRects(for: self)
  }
  @objc private func togglePaintSample(_ sender: NSButton) {
    if sampleToken != nil { cancelPaintSample(); return }
    guard !sender.isHidden, sender.isEnabled, !busy, shownColor != nil
      else { sender.state = .off; return }
    let layerDraft = selectedText == nil && styleRange == nil && changedColor?.currentEditor() != nil
    guard window?.makeFirstResponder(self) == true
      else { sender.state = .off; return }
    clearHover()
    let token = UUID()
    sampleToken = token
    if layerDraft, editingInspector, queuedPaint != nil { sampleBlurToken = token }
    sender.state = .on
    window?.invalidateCursorRects(for: self)
  }
  private func samplePaint(at point: CGPoint) -> Bool {
    guard let token = sampleToken, let state, let engine, let id = state.textTarget,
          let color = shownColor else { return false }
    let surfaces = panes.isEmpty ? [singlePane] : panes
    let index = state.activePane ?? 0
    guard surfaces.indices.contains(index), surfaces[index].bounds.contains(point) else {
      cancelPaintSample()
      return false
    }
    if busy {
      if sampleBlurToken == token && pendingSamplePoint == nil {
        pendingSamplePoint = point
        clearLoupe()
      }
      return true
    }
    if samplingPoint { return true }
    let pane = surfaces[index], delta = displayedPan(in: index)
    let x = (point.x - pane.origin.x - delta.x) / pane.scale
    let y = (point.y - pane.origin.y - delta.y) / pane.scale
    clearLoupe()
    samplingPoint = true
    Task { @MainActor [weak self] in
      struct Sample: Decodable { let color: DecorationColor? }
      let result: Sample? = try? await engine.request(["op": "sampleColor", "revision": state.revision,
        "page": state.page, "visit": state.visit, "x": x, "y": y, "scale": pane.scale])
      guard let self, self.sampleToken == token else { return }
      self.cancelPaintSample()
      guard !self.closed, !self.busy, self.engine === engine, self.window?.firstResponder === self,
            let pixel = result?.color, self.shownColor == color else { return }
      let paint = DecorationColor(r: pixel.r, g: pixel.g, b: pixel.b, a: color.a)
      if paint != color {
        if self.selectedText == nil { self.queuedPaint = paint }
        self.applyTypography("decorationColor", .color(paint), id: id)
      }
    }
    return true
  }
  private let channelMenu = CaseMenu(frame: .zero, pullsDown: false)
  private var channelFormat = "rgb"
  private var pickerNames: [String] = []
  var readChannels: ((DecorationColor, String) -> [Double]?)?
  var editChannel: ((DecorationColor, String, String, Double) -> DecorationColor?)?
  private var channelTarget: String?
  private weak var rangeColorField: StyleField?
  func configurePicker(_ names: [String]) {
    guard names.count >= 9 else { return }
    pickerNames = names
    if names.count > 11 {
      sampleButton.toolTip = names[11]
      sampleButton.setAccessibilityLabel(names[11])
    }
    colorSwatch.setAccessibilityLabel(names[0])
    colorSwatch.toolTip = names[0]
    updateChannelLabels()
  }
  private func updateChannelLabels() {
    guard pickerNames.count >= 9 else { return }
    let indices = channelFormat == "rgb" ? [1, 2, 3, 4] : [5, 6, channelFormat == "hsl" ? 8 : 7, 4]
    let labels = Array(channelFormat.uppercased() + "%")
    for (i, field) in channels.enumerated() {
      channelLabels[i].stringValue = String(labels[i])
      field.setAccessibilityLabel(pickerNames[indices[i]])
      field.toolTip = pickerNames[indices[i]]
    }
  }
  @objc private func changeChannelFormat(_ sender: NSPopUpButton) {
    guard !sender.isHidden, sender.isEnabled, let name = sender.titleOfSelectedItem else { return }
    // A popup action can arrive while the old channel editor is live.
    // Interpret the draft with the label and limits it was typed under.
    if let field = channels.first(where: { $0.currentEditor() != nil }), let editor = field.currentEditor() {
      finishPaint(field, editor.string, resume: true)
    }
    channelFormat = name.lowercased()
    updateChannelLabels()
    inspectTypography()
  }
  @objc private func showChannels(_ sender: NSButton) {
    guard sender.isEnabled, !sender.isHidden, let id = state?.textTarget, shownColor != nil else { return }
    cancelPaintSample()
    channelTarget = channelTarget == id ? nil : id
    needsLayout = true
  }
  private let colorHex = StyleField()
  var parseDecorationHex: ((String, CGFloat, Bool) -> DecorationColor?)?
  private weak var changedColor: StyleField? {
    didSet { if changedColor == nil && oldValue != nil { clearDecorationPreview() } }
  }
  private var queuedPaint: DecorationColor?
  private var shownColor: DecorationColor? {
    if let style = (styleRange ?? selectedText)?.caseStyle { return style.decorationColor }
    return queuedPaint ?? state?.decorationColor
  }
  private func channelMaximum(_ i: Int) -> Double {
    if i == 3 { return 100 }
    return channelFormat == "rgb" ? 255 : (i == 0 ? 360 : 100)
  }
  private func channelValue(_ color: DecorationColor, _ i: Int) -> Double {
    readChannels?(color, channelFormat)?[i] ?? 0
  }
  private func editedPaint(_ field: StyleField, _ text: String, _ color: DecorationColor,
                           preview: Bool = false) -> DecorationColor? {
    if field === colorHex { return parseDecorationHex?(text, color.a, preview) }
    guard let i = channels.firstIndex(where: { $0 === field }) else { return nil }
    let current = channelValue(color, i)
    let maximum = channelMaximum(i)
    guard let value = evaluateNumber?(text, current, 0, maximum, 1, 0, []), value != current else { return nil }
    let key = String(Array(channelFormat + "a")[i])
    return editChannel?(color, channelFormat, key, value)
  }
  private func finishPaint(_ field: StyleField, _ text: String, resume: Bool) {
    let range = styleRange
    let current = shownColor
    let next = changedColor === field ? current.flatMap { editedPaint(field, text, $0) } : nil
    changedColor = nil
    styleRange = nil
    if resume {
      field.abortEditing()
      window?.makeFirstResponder(self)
    }
    if let range { selectedText = range }
    if let next, next != current, let id = state?.textTarget, !closed, !busy || editingInspector, start == nil {
      if range != nil, let engine {
        requestLabelSelection(id, engine: engine, edit: .format("decorationColor", nil, value: .color(next)))
      } else if range == nil, selectedText == nil {
        queuedPaint = next
        applyTypography("decorationColor", .color(next), id: id)
      }
    }
    if range != nil && !resume { clearSelectedText() }
    inspectTypography()
    needsDisplay = true
  }
  private let colorToggle = DecorationButton()
  private var colorLabels = ["Decoration color", "Text color", "Add decoration color", "Remove decoration color"]
  private var pendingColor: Bool?
  func configureDecorationColor(_ labels: [String]) {
    guard labels.count == 4 else { return }
    colorLabels = labels
    inspectTypography()
  }
  @objc private func changeDecorationColor(_ sender: NSButton) {
    guard !sender.isHidden, sender.isEnabled, !closed, !busy || editingInspector, start == nil,
          !measuringLabel, markedInput == nil, let id = state?.textTarget else { inspectTypography(); return }
    let add = selectedText == nil ? !(pendingColor ?? (state?.decorationColor != nil)) : selectedText?.caseStyle?.decorationColor == nil
    if selectedText == nil { pendingColor = add }
    applyTypography("decorationColor", add ? .choice("TEXT") : .automatic, id: id)
    inspectTypography()
  }
  // AppKit normally resigns the board before mouseDown. Take the
  // selection first, then let the shared field editor receive focus.
  private class InspectorField: NSTextField {
    override func mouseDown(with event: NSEvent) {
      guard isEnabled else { return }
      super.mouseDown(with: event)
    }
    override func becomeFirstResponder() -> Bool {
      guard super.becomeFirstResponder() else { return false }
      (superview as? InspectorContent)?.revealInspectorControl(self)
      return true
    }
  }
  private final class StyleField: InspectorField {
    var keepsSelection = false
    var beginRange: (() -> Void)?
    var editingValue: (() -> String)?
    var restoreDisplay: (() -> Void)?
    private func showNumber() {
      guard let editingValue, let editor = currentEditor() as? NSTextView else { return }
      editor.string = editingValue()
      editor.selectAll(nil)
    }
    override func becomeFirstResponder() -> Bool {
      let starting = currentEditor() == nil
      guard super.becomeFirstResponder() else { return false }
      if starting { showNumber() }
      return true
    }
    // A routed mouse press normally installs the editor before mouseDown.
    // Let mouseDown select the value itself. Tab still uses AppKit focus.
    private var selecting = false
    override var acceptsFirstResponder: Bool {
      (selecting || (!keepsSelection && NSApp.currentEvent?.type != .leftMouseDown)) && super.acceptsFirstResponder
    }
    var scrubStep: Double = 1
    var scrub: ((Double) -> Void)?
    private var drag: (start: CGFloat, last: CGFloat, distance: CGFloat?)?
    var isScrubbing: Bool { drag?.distance != nil }
    override func resetCursorRects() {
      if scrub != nil && isEnabled && currentEditor() == nil { addCursorRect(bounds, cursor: .resizeLeftRight) }
      else { super.resetCursorRects() }
    }
    override func mouseDown(with event: NSEvent) {
      guard isEnabled else { return }
      if currentEditor() != nil { super.mouseDown(with: event); return }
      selectText(nil)
      if scrub != nil, currentEditor() != nil {
        let x = event.locationInWindow.x
        drag = (x, x, nil)
      }
    }
    override func mouseDragged(with event: NSEvent) {
      guard var tracking = drag, currentEditor() != nil else { return }
      let x = event.locationInWindow.x
      let dx = x - tracking.last
      tracking.last = x
      if tracking.distance != nil || abs(x - tracking.start) > 2 {
        tracking.distance = (tracking.distance ?? 0) + dx
      }
      drag = tracking
      if let distance = tracking.distance { scrub?(floor(Double(distance) + 0.5) * scrubStep) }
    }
    override func mouseUp(with event: NSEvent) {
      let moved = drag?.distance != nil
      drag = nil
      if moved { (currentEditor() as? NSTextView)?.doCommand(by: #selector(NSResponder.insertNewline(_:))) }
    }
    func cancelDrag() {
      guard drag != nil else { return }
      drag = nil
      (currentEditor() as? NSTextView)?.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    }
    override func textDidEndEditing(_ notification: Notification) {
      drag = nil
      super.textDidEndEditing(notification)
      // The delegate runs before AppKit detaches the editor. Restore
      // units and Auto after it has released the bare number.
      restoreDisplay?()
    }
    override func abortEditing() -> Bool {
      drag = nil
      return super.abortEditing()
    }
    override func selectText(_ sender: Any?) {
      if keepsSelection && isEnabled { beginRange?() }
      selecting = true
      defer { selecting = false }
      let starting = currentEditor() == nil
      super.selectText(sender)
      if starting { showNumber() }
    }
  }
  private var rangeField: Int?
  private var styleRange: LabelSelection? {
    didSet { if styleRange == nil { rangeField = nil; rangeColorField = nil } }
  }
  private let fontFamilyMenu = CaseMenu(frame: .zero, pullsDown: false)
  func configureFontFamily(_ label: String) { fontFamilyMenu.setAccessibilityLabel(label) }
  private let fontFaceMenu = CaseMenu(frame: .zero, pullsDown: false)
  private let fontFaceLabel = NSTextField(labelWithString: "")
  func configureFontFace(_ label: String) {
    fontFaceLabel.stringValue = label
    fontFaceLabel.lineBreakMode = .byTruncatingTail
    fontFaceLabel.toolTip = label
    fontFaceMenu.setAccessibilityLabel(label)
  }
  @objc private func changeFontFace(_ sender: NSPopUpButton) {
    guard !sender.isHidden, sender.isEnabled, !closed, !busy || editingInspector,
          start == nil, !measuringLabel, markedInput == nil, let id = state?.textTarget,
          let face = sender.titleOfSelectedItem else { inspectTypography(); return }
    applyTypography(sender === fontFamilyMenu ? "fontFamily" : "fontFace", .choice(face), id: id)
  }
  private let sizeField = 6
  private let sizeIcon = NSImageView()
  func configureFontSize(_ label: String) {
    sizeIcon.image = NSImage(systemSymbolName: "textformat.size", accessibilityDescription: nil)
    sizeIcon.toolTip = label
    lengthFields[sizeField].setAccessibilityLabel(label)
    lengthFields[sizeField].toolTip = label
  }
  // Keep the native row bounded even for families with many custom axes.
  private let axisField = 9
  private let axisMenu = CaseMenu(frame: .zero, pullsDown: false)
  private let opticalToggle = DecorationButton()
  var axisLabels = [String: String]()
  private var selectedAxisTag = "wght"
  private var shownAxes: [PanelFontAxis] {
    (styleRange ?? selectedText)?.caseStyle?.fontAxes ?? state?.fontAxes ?? []
  }
  private var currentAxis: PanelFontAxis? {
    let axes = shownAxes
    return axes.first { $0.tag == selectedAxisTag } ?? axes.first
  }
  private var pendingOpticalAuto: Bool?
  private var followsSize: Bool {
    if let pendingOpticalAuto { return pendingOpticalAuto }
    return (styleRange ?? selectedText)?.caseStyle?.opticalSizeAuto ?? state?.opticalSizeAuto ?? false
  }
  private func inspectAxes() {
    let field = lengthFields[axisField]
    axisMenu.keepsSelection = caseMenu.keepsSelection
    opticalToggle.keepsSelection = caseMenu.keepsSelection
    axisMenu.isEnabled = !measuringLabel && (caseMenu.isEnabled || rangeField == axisField)
    opticalToggle.isEnabled = axisMenu.isEnabled
    field.keepsSelection = selectedText != nil
    field.isEnabled = !measuringLabel && (caseMenu.isEnabled || rangeField == axisField)
    guard let axis = currentAxis else { return }
    let titles = shownAxes.map { item in
      item.tag != "mode" ? (axisLabels[item.tag] ?? item.name) : item.name
    }
    if axisMenu.itemTitles != titles {
      axisMenu.removeAllItems()
      for title in titles { axisMenu.menu?.addItem(withTitle: title, action: nil, keyEquivalent: "") }
    }
    if let i = shownAxes.firstIndex(where: { $0.tag == axis.tag }) {
      axisMenu.selectItem(at: i)
      field.setAccessibilityLabel(titles[i])
      field.toolTip = titles[i]
      axisMenu.toolTip = titles[i]
      axisMenu.setAccessibilityLabel(titles[i])
    }
    opticalToggle.state = followsSize ? .on : .off
    opticalToggle.toolTip = axisLabels["mode"]
    opticalToggle.setAccessibilityLabel(axisLabels["mode"])
    if field.currentEditor() == nil {
      field.stringValue = axis.tag == "opsz" && followsSize ? automaticHeight :
        NSNumber(value: inspectedLength(axisField) ?? axis.value).stringValue
    }
  }
  @objc private func changeAxis(_ sender: NSPopUpButton) {
    let index = sender.indexOfSelectedItem
    guard !sender.isHidden, sender.isEnabled, shownAxes.indices.contains(index) else { return }
    // Switching fields commits the old coordinate just like Tab. Capture
    // the destination before ending editing refreshes the popup.
    let next = shownAxes[index].tag
    let field = lengthFields[axisField]
    if let editor = field.currentEditor() {
      if styleRange != nil {
        finishRangeLength(axisField, text: editor.string, resume: true)
      } else if window?.makeFirstResponder(self) != true {
        inspectAxes()
        return
      }
    }
    selectedAxisTag = next
    inspectAxes()
    needsLayout = true
  }
  @objc private func changeOpticalSize(_ sender: NSButton) {
    guard !sender.isHidden, sender.isEnabled, currentAxis?.tag == "opsz",
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    discardLengthDraft(axisField)
    applyTypography("fontAxis", .optical(!followsSize), id: id)
  }
  private let heightField = 7
  private let textLengths = 7...8
  private var automaticHeight = "Auto"
  private let heightMenu = CaseMenu(frame: .zero, pullsDown: false)
  private let heightLabel = NSTextField(labelWithString: "")
  private let heightChoices = ["AUTO", "FIXED"]
  @objc private func changeHeightMode(_ sender: NSPopUpButton) {
    let i = sender.indexOfSelectedItem
    guard heightChoices.indices.contains(i), !sender.isHidden, sender.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    discardLengthDraft(heightField)
    applyTypography("lineHeightMode", .choice(heightChoices[i]), id: id)
  }
  private let textLengthIcons = (0..<2).map { _ in NSImageView() }
  func configureTextLengths(_ labels: [String]) {
    guard labels.count == 5 else { return }
    automaticHeight = labels[2]
    heightLabel.stringValue = labels[0]
    heightLabel.toolTip = labels[3]
    heightLabel.lineBreakMode = .byTruncatingTail
    heightMenu.setAccessibilityLabel(labels[3])
    heightMenu.removeAllItems()
    heightMenu.addItems(withTitles: [labels[2], labels[4]])
    for (n, i) in textLengths.enumerated() {
      let symbol = n == 0 ? "arrow.up.and.down" : "arrow.left.and.right"
      textLengthIcons[n].image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
      textLengthIcons[n].toolTip = labels[n]
      lengthFields[i].toolTip = labels[n]
      lengthFields[i].setAccessibilityLabel(labels[n])
    }
  }
  private let lengthFields = (0..<10).map { _ in StyleField() }
  private let spacingFields = 3...5
  private let spacingIcons = (0..<3).map { _ in NSImageView() }
  func configureSpacing(_ labels: [String]) {
    guard labels.count == 4 else { return }
    lengthFields[sizeField].placeholderString = labels[3]
    for i in textLengths { lengthFields[i].placeholderString = labels[3] }
    for (n, i) in spacingFields.enumerated() {
      spacingIcons[n].toolTip = labels[n]
      lengthFields[i].toolTip = labels[n]
      lengthFields[i].setAccessibilityLabel(labels[n])
      lengthFields[i].placeholderString = labels[3]
    }
  }
  private let lineLimit = 2
  private let resizeMenu = CaseMenu(frame: .zero, pullsDown: false)
  private let resizeChoices = ["WIDTH_AND_HEIGHT", "HEIGHT", "NONE"]
  private var resizeTitle = ""
  func configureTextResize(_ labels: [String]) {
    guard labels.count == 4 else { return }
    resizeTitle = labels[0]
    resizeMenu.setAccessibilityLabel(resizeTitle)
    resizeMenu.removeAllItems()
    resizeMenu.addItems(withTitles: Array(labels.dropFirst()))
    inspectTypography()
  }
  @objc private func changeTextResize(_ sender: NSPopUpButton) {
    let i = sender.indexOfSelectedItem
    guard resizeChoices.indices.contains(i), !sender.isHidden, sender.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    applyTypography("textAutoResize", .choice(resizeChoices[i]), id: id)
  }
  private let truncationMenu = CaseMenu(frame: .zero, pullsDown: false)
  private let truncationChoices = ["DISABLED", "ENDING"]
  private var truncationTitle = ""
  func configureTruncation(_ labels: [String]) {
    guard labels.count == 4 else { return }
    truncationTitle = labels[0]
    truncationMenu.setAccessibilityLabel(labels[0])
    truncationMenu.removeAllItems()
    truncationMenu.addItems(withTitles: [labels[1], labels[2]])
    lengthFields[lineLimit].setAccessibilityLabel(labels[3])
    lengthFields[lineLimit].toolTip = labels[3]
    inspectTypography()
  }
  @objc private func changeTruncation(_ sender: NSPopUpButton) {
    let i = sender.indexOfSelectedItem
    guard truncationChoices.indices.contains(i), !sender.isHidden, sender.isEnabled,
          !closed, !busy || editingInspector, start == nil, !measuringLabel, markedInput == nil,
          let id = state?.textTarget else { inspectTypography(); return }
    applyTypography("textTruncation", .choice(truncationChoices[i]), id: id)
  }
  var evaluateNumber: ((String, Double?, Double, Double?, Double, Int, NSEvent.ModifierFlags) -> Double?)?
  private var workingSize: Double?
  private var workingUnit: String?
  private var changedLength: NSTextField? {
    didSet { if changedLength == nil { workingSize = nil; workingUnit = nil; clearDecorationPreview() } }
  }
  private var decorationPicture: (id: String, rasterId: String, picture: (NSImage, CGPoint)?, box: LabelDraft.Box, selection: LabelSelection?)?
  private func previewBox(_ id: String) -> LabelDraft.Box? {
    if decorationPicture?.id == id { return decorationPicture?.box }
    return markedPreview?.id == id ? markedPreview?.box : nil
  }
  private var nextDecorationPreview: (toggle: String, value: TypographyValue)?
  private var drawingDecoration = false
  private var decorationGeneration = 0
  private func clearDecorationPreview() {
    decorationGeneration &+= 1
    nextDecorationPreview = nil
    if decorationPicture != nil { decorationPicture = nil; needsDisplay = true }
  }
  private func previewLength(_ index: Int, _ number: Double) {
    if index == sizeField || index == axisField || textLengths.contains(index) { workingSize = number }
    nextDecorationPreview = (lengthKeys[index], lengthValue(index, number, ""))
    drawDecorationPreview()
  }
  private func previewPaint(_ field: StyleField, _ text: String) {
    guard let color = shownColor else { clearDecorationPreview(); return }
    let paint = editedPaint(field, text, color, preview: true)
    if field === colorHex && paint == nil { return }
    guard let paint, paint != color else {
      clearDecorationPreview()
      return
    }
    nextDecorationPreview = ("decorationColor", .color(paint))
    drawDecorationPreview()
  }
  private func drawDecorationPreview() {
    guard !drawingDecoration, !busy, !closed, nextDecorationPreview != nil else { return }
    drawingDecoration = true
    Task { @MainActor [weak self] in
      guard let self else { return }
      defer { self.drawingDecoration = false }
      while let next = self.nextDecorationPreview, !self.closed, !self.busy,
            let engine = self.engine, let state = self.state, let id = state.textTarget {
        self.nextDecorationPreview = nil
        let generation = self.decorationGeneration
        let range = self.styleRange
        let preview: [String: Any] = ["toggle": next.toggle, "input": next.value.input, "layer": range == nil]
        let key = next.toggle == "decorationColor" ? "colorPreview" : "lengthPreview"
        var request: [String: Any] = ["op": "draftText", "id": id, "revision": state.revision,
          "visit": state.visit, "start": range?.start ?? 0, "end": range?.end ?? 0, key: preview]
        if let range { request["text"] = range.text }
        do {
          let draft: LabelDraft = try await engine.request(request)
          guard generation == self.decorationGeneration, self.nextDecorationPreview == nil, !self.closed, !self.busy,
                self.engine === engine, self.state?.revision == state.revision, self.state?.textTarget == id else { continue }
          var picture: (NSImage, CGPoint)?
          if let image = draft.images.first {
            guard let pixels = NSImage(data: image.data) else { throw Failure("Invalid decoration preview") }
            picture = (pixels, CGPoint(x: image.dx, y: image.dy))
          }
          let selection = range.map {
            LabelSelection(caseStyle: $0.caseStyle, textLink: $0.textLink, caret: draft.caret,
              offset: $0.offset, anchor: $0.anchor, text: $0.text, axes: draft.box.axes ?? $0.axes, rects: draft.rects)
          }
          self.decorationPicture = (id, draft.rasterId ?? id, picture, draft.box, selection)
          self.needsDisplay = true
        } catch {
          if generation == self.decorationGeneration, self.nextDecorationPreview == nil, !self.closed { self.showNotice(error.localizedDescription) }
        }
      }
    }
  }
  private let lengthKeys = ["textDecorationThickness", "textUnderlineOffset", "maxLines",
                            "listSpacing", "paragraphSpacing", "paragraphIndent", "fontSize", "lineHeight", "letterSpacing", "fontAxis"]
  // A second expression can start before the first worker reply.
  private var pendingLengths = [String: TypographyValue]()
  private func textLength(_ i: Int) -> (length: PanelTextLength?, binding: String?, base: Double) {
    let style = (styleRange ?? selectedText)?.caseStyle
    let height = i == heightField
    let length: PanelTextLength?
    let binding: String?
    if let style {
      length = height ? style.lineHeight : style.letterSpacing
      binding = height ? style.lineHeightBinding : style.letterSpacingBinding
    } else if case .length(let value, let unit) = pendingLengths[lengthKeys[i]] {
      return (PanelTextLength(value: value, unit: unit), "unbound", value)
    } else {
      length = height ? state?.lineHeight : state?.letterSpacing
      binding = height ? state?.lineHeightBinding : state?.letterSpacingBinding
    }
    let size = style?.fontSize ?? state?.fontSize ?? 14
    return (length, binding, length?.value ?? (height ? ((size == 0 ? 14 : size) * 1.2).rounded() : 0))
  }
  private func lengthUnit(_ text: String) -> String? {
    let source = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if source.hasSuffix("%") { return "PERCENT" }
    return source.hasSuffix("px") ? "PIXELS" : nil
  }
  private func lengthValue(_ i: Int, _ value: Double, _ text: String) -> TypographyValue {
    if i == axisField, let axis = currentAxis { return .axis(axis.tag, value) }
    guard textLengths.contains(i) else { return .fixed(value) }
    return .length(value, lengthUnit(text) ?? workingUnit ?? textLength(i).length?.unit ?? "PIXELS")
  }
  private func layerLength(_ i: Int) -> Double? {
    if i == axisField {
      guard let axis = currentAxis else { return nil }
      if case .axis(let tag, let value) = pendingLengths["fontAxis"], tag == axis.tag { return value }
      return axis.value
    }
    if textLengths.contains(i) { return textLength(i).base }
    switch pendingLengths[lengthKeys[i]] {
    case .fixed(let value): return value
    case .automatic: return nil
    default:
      if spacingFields.contains(i) {
        return [state?.listSpacing, state?.paragraphSpacing, state?.paragraphIndent][i - spacingFields.lowerBound]
      }
      if i == sizeField { return state?.fontSize }
      if i == lineLimit { return state?.maxLines }
      return i == 0 ? state?.textDecorationThickness : state?.textUnderlineOffset
    }
  }
  // Option+Up can become two paragraph commands. Handle arrows in
  // this field's own editor before AppKit translates them.
  private final class NumberEditor: NSTextView {
    var step: ((Int, NSEvent.ModifierFlags) -> Void)?
    override func keyDown(with event: NSEvent) {
      guard event.keyCode == 125 || event.keyCode == 126,
            event.modifierFlags.isDisjoint(with: [.control, .command]), !hasMarkedText(), let step
        else { super.keyDown(with: event); return }
      step(event.keyCode == 126 ? 1 : -1, event.modifierFlags)
    }
  }
  private final class NumberCell: NSTextFieldCell {
    let editor = NumberEditor()
    override func fieldEditor(for controlView: NSView) -> NSTextView? {
      editor.isFieldEditor = true
      return editor
    }
  }
  private func lengthNumber(_ i: Int, _ text: String, direction: Int = 0, modifiers: NSEvent.ModifierFlags = []) -> Double? {
    if i == axisField {
      guard let axis = currentAxis else { return nil }
      let initial = inspectedLength(i)
      if direction != 0, let base = workingSize,
         evaluateNumber?(text, initial, axis.min, axis.max, 1, 0, []) == nil {
        return evaluateNumber?(String(base), initial, axis.min, axis.max, 1, direction, modifiers)
      }
      return evaluateNumber?(text, initial, axis.min, axis.max, 1, direction, modifiers)
    }
    if textLengths.contains(i) {
      let unit = lengthUnit(text)
      let count = unit == "PERCENT" ? 1 : unit == "PIXELS" ? 2 : 0
      let source = String(text.trimmingCharacters(in: .whitespacesAndNewlines).dropLast(count))
      let minimum: Double = i == heightField ? 0 : -.infinity
      let initial = inspectedLength(i)
      if direction != 0 {
        if let unit { workingUnit = unit }
        if evaluateNumber?(source, initial, minimum, nil, 1, 0, []) == nil {
          return evaluateNumber?(String(workingSize ?? textLength(i).base), initial, minimum, nil, 1, direction, modifiers)
        }
      }
      return evaluateNumber?(source, initial, minimum, nil, 1, direction, modifiers)
    }
    if spacingFields.contains(i) {
      return evaluateNumber?(text, inspectedLength(i), 0, nil, 1, direction, modifiers)
    }
    if i == sizeField {
      let initial = inspectedLength(i)
      // Relative expressions keep the initial base. Only an invalid draft
      // steps from the last valid preview instead.
      if direction != 0, let base = workingSize ?? (styleRange ?? selectedText)?.caseStyle?.fontSize,
         evaluateNumber?(text, initial, 1, 1000, 1, 0, []) == nil {
        return evaluateNumber?(String(base), initial, 1, 1000, 1, direction, modifiers)
      }
      return evaluateNumber?(text, initial, 1, 1000, 1, direction, modifiers)
    }
    if i == lineLimit {
      // The storage limit is not a percentage base for a line count.
      guard !text.contains("%") else { return nil }
      return evaluateNumber?(text, layerLength(i) ?? 1, 1, Double(Int32.max), 1, direction, modifiers)?.rounded()
    }
    guard let automatic = automaticUnderlineLength(i) else { return nil }
    return evaluateNumber?(text, inspectedLength(i) ?? automatic, i == 0 ? 0 : -1000, nil, 0.5,
                           direction, modifiers)
  }
  private func automaticUnderlineLength(_ i: Int) -> Double? {
    guard let metrics = (styleRange ?? selectedText)?.caseStyle?.automaticUnderline ?? state?.automaticUnderline
      else { return nil }
    let value = i == 0 ? metrics.thickness : metrics.offset
    // JavaScript Math.round resolves negative ties toward positive infinity.
    return floor(value * 100 + 0.5) / 100
  }
  private func scrubBase(_ i: Int) -> Double? {
    if textLengths.contains(i) { return textLength(i).base }
    if i == sizeField { return (styleRange ?? selectedText)?.caseStyle?.fontSize ?? layerLength(i) }
    if spacingFields.contains(i) { return inspectedLength(i) ?? 0 }
    return lengthNumber(i, "*1")
  }
  private func inspectedLength(_ i: Int) -> Double? {
    if i == axisField { return layerLength(i) }
    if textLengths.contains(i) {
      let shown = textLength(i)
      return shown.binding == "mixed" ? nil : shown.base
    }
    if spacingFields.contains(i) {
      if let style = (styleRange ?? selectedText)?.caseStyle {
        return [style.listSpacing, style.paragraphSpacing, style.paragraphIndent][i - spacingFields.lowerBound]
      }
      return layerLength(i)
    }
    if i == sizeField {
      if let style = (styleRange ?? selectedText)?.caseStyle {
        return style.sizeBinding == "mixed" ? nil : style.fontSize
      }
      return layerLength(i)
    }
    if i == lineLimit { return layerLength(i) }
    if let style = styleRange?.caseStyle { return i == 0 ? style.textDecorationThickness : style.textUnderlineOffset }
    return layerLength(i)
  }
  // A popup can leave the editor active. A later blur must not apply
  // its stale draft over an explicit choice.
  private func discardLengthDraft(_ i: Int, restoreFocus: Bool = false) {
    guard lengthFields[i].currentEditor() != nil else { return }
    changedLength = nil
    if styleRange != nil { finishRangeLength(i, text: "", resume: true) }
    else if lengthFields[i].abortEditing(), restoreFocus { window?.makeFirstResponder(self) }
  }
  private func finishRangeLength(_ i: Int, text: String, resume: Bool) {
    guard let range = styleRange else { return }
    let value = changedLength === lengthFields[i] ? lengthNumber(i, text) : nil
    let unchanged = lengthModes.indices.contains(i) && range.start == range.end &&
      inspectedLength(i).map { lengthNumber(i, String($0)) == value } == true
    let input = unchanged ? nil : value.map { lengthValue(i, $0, text) }
    changedLength = nil
    styleRange = nil
    if resume {
      lengthFields[i].abortEditing()
      window?.makeFirstResponder(self)
    }
    selectedText = range
    if let input, let id = state?.textTarget, let engine {
      requestLabelSelection(id, engine: engine, edit: .format(lengthKeys[i], nil, value: input), rangeLengthBlur: !resume)
    }
    if !resume { clearSelectedText() }
    needsDisplay = true
  }
  func controlTextDidEndEditing(_ notification: Notification) {
    if notification.object as? NSTextField === vectorRadius {
      let edit = vectorRadiusDraft
      vectorRadiusDraft = nil
      defer {
        Task { @MainActor [weak self] in self?.inspectVector() }
      }
      guard !closed, !busy, start == nil, let edit, edit == vectorRadiusContext(),
            let radius = Double(vectorRadius.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)),
            radius.isFinite, radius >= 0,
            let vertex = state?.vectorVertices?.first(where: { $0.index == edit.index }),
            radius != vertex.cornerRadius else { return }
      queueInspector(.vectorRadius(index: edit.index, radius: radius), id: edit.layer)
      return
    }
    if let field = notification.object as? StyleField, field === colorHex || channels.contains(field) {
      return finishPaint(field, field.stringValue, resume: false)
    }
    guard let field = notification.object as? NSTextField,
          let i = lengthFields.firstIndex(where: { $0 === field }) else { return }
    if styleRange != nil { return finishRangeLength(i, text: field.stringValue, resume: false) }
    defer { changedLength = nil; inspectTypography() }
    guard changedLength === field, !closed, !busy || editingInspector, start == nil,
          selectedText == nil, let id = state?.textTarget, let value = lengthNumber(i, field.stringValue),
          i == axisField || textLengths.contains(i) || value != layerLength(i) || (i == sizeField && state?.sizeBinding == "bound") else { return }
    applyTypography(lengthKeys[i], lengthValue(i, value, field.stringValue), id: id)
  }
  private let lengthLabels = [NSTextField(labelWithString: "Thickness"), NSTextField(labelWithString: "Offset")]
  private let lengthModes = [CaseMenu(frame: .zero, pullsDown: false), CaseMenu(frame: .zero, pullsDown: false)]
  func configureLengthModes(_ labels: [String]) {
    guard labels.count == 6 else { return }
    for (i, menu) in lengthModes.enumerated() {
      lengthLabels[i].stringValue = labels[2 * i]
      lengthFields[i].setAccessibilityLabel(labels[2 * i])
      lengthFields[i].placeholderString = labels[4]
      menu.setAccessibilityLabel(labels[2 * i + 1])
      menu.removeAllItems()
      menu.addItems(withTitles: Array(labels.suffix(2)))
    }
    inspectTypography()
  }
  func configureUnderline(_ labels: [String]) {
    guard labels.count == underlineStyles.count + 2 else { return }
    underlineLabel.stringValue = labels[0]
    underlineMenu.setAccessibilityLabel(labels[0])
    underlineMenu.removeAllItems()
    underlineMenu.addItems(withTitles: Array(labels.dropFirst().dropLast()))
    skipInk.title = labels[labels.count - 1]
    skipInk.toolTip = skipInk.title
    skipInk.setAccessibilityLabel(skipInk.title)
    inspectTypography()
    needsLayout = true
  }
  @objc private func changeUnderline(_ sender: NSControl) {
    guard !closed, !busy || editingInspector, start == nil, !sender.isHidden, sender.isEnabled,
          !measuringLabel, markedInput == nil, let id = state?.textTarget else { inspectTypography(); return }
    if sender === skipInk {
      applyTypography("decorationSkipInk", .flag(skipInk.state == .on), id: id)
    } else if let i = lengthModes.firstIndex(where: { $0 === sender }) {
      let automatic = lengthModes[i].indexOfSelectedItem == 0
      discardLengthDraft(i, restoreFocus: true)
      guard let fixed = automaticUnderlineLength(i) else {
        inspectTypography()
        return
      }
      applyTypography(lengthKeys[i],
                      automatic ? .automatic : .fixed(fixed), id: id)
    } else if underlineStyles.indices.contains(underlineMenu.indexOfSelectedItem) {
      applyTypography("decorationStyle", .choice(underlineStyles[underlineMenu.indexOfSelectedItem]), id: id)
    }
  }
  private let caseMenu = CaseMenu(frame: .zero, pullsDown: false)
  private let cases = ["ORIGINAL", "UPPER", "LOWER", "TITLE", "SMALL_CAPS", "SMALL_CAPS_FORCED"]
  func configureCases(_ labels: [String]) {
    guard labels.count == cases.count + 1 else { return }
    caseLabel.stringValue = labels[0]
    caseLabel.lineBreakMode = .byTruncatingTail
    caseLabel.toolTip = labels[0]
    caseMenu.setAccessibilityLabel(labels[0])
    caseMenu.removeAllItems()
    caseMenu.addItems(withTitles: Array(labels.dropFirst()))
    caseMenu.menu?.autoenablesItems = false
    inspectTypography()
  }

  private func inspectTypography() {
    let style = (styleRange ?? selectedText)?.caseStyle
    caseMenu.keepsSelection = selectedText != nil || measuringLabel || styleRange != nil
    let editable = (!busy || editingInspector) && state?.textTarget != nil && markedInput == nil
    caseMenu.isEnabled = editable && styleRange == nil
    for (i, menu) in boxMenus.enumerated() {
      menu.keepsSelection = caseMenu.keepsSelection
      menu.isEnabled = caseMenu.isEnabled && !measuringLabel
      if let value = i == 0 ? state?.textDirection : state?.leadingTrim,
         let index = boxChoices[i].firstIndex(of: value), index < menu.numberOfItems {
        menu.selectItem(at: index)
        let tip = "\(boxLabels[i].stringValue): \(menu.titleOfSelectedItem ?? "")"
        if menu.toolTip != tip {
          menu.toolTip = tip
          needsLayout = true
        }
      }
    }
    for (i, button) in alignButtons.enumerated() {
      button.keepsSelection = caseMenu.keepsSelection
      button.isEnabled = caseMenu.isEnabled && !measuringLabel
      let value = i < 4 ? state?.textAlignHorizontal : state?.textAlignVertical
      button.state = value == alignValues[i] ? .on : .off
    }
    featureMenu.keepsSelection = caseMenu.keepsSelection
    featureMenu.isEnabled = caseMenu.isEnabled && !measuringLabel
    if let features = style?.commonFeatures ?? state?.commonFeatures, featureMenu.numberOfItems == featureTags.count + 7 + figureKeys.count {
      inspectNamed(0, style?.letterCase ?? state?.letterCase ?? [])
      inspectNamed(1, style?.numbers ?? state?.numbers ?? [])
      inspectNamed(2, style?.letterforms ?? state?.letterforms ?? [])
      inspectNamed(3, style?.stylisticSets ?? state?.stylisticSets ?? [])
      inspectNamed(4, style?.characterVariants ?? state?.characterVariants ?? [])
      inspectNamed(5, style?.other ?? state?.other ?? [])
      inspectFigures(0, style?.numberStyles ?? state?.numberStyles ?? [], style?.numberStyle ?? state?.numberStyle)
      inspectFigures(1, style?.numberPositions ?? state?.numberPositions ?? [], style?.numberPosition ?? state?.numberPosition)
      for (i, tag) in featureTags.enumerated() {
        featureMenu.item(at: i + 1)?.state = features[tag] == true ? .on : .off
      }
    }
    // A mixed selection can have no common list style.
    let listType = style == nil ? state?.listType : style?.listType
    for (i, button) in listButtons.enumerated() {
      button.keepsSelection = caseMenu.keepsSelection
      button.isEnabled = caseMenu.isEnabled && !measuringLabel
      let active = i == listTypes.count ? state?.hangingList == true : listType == listTypes[i]
      button.state = active ? .on : .off
    }
    for (i, button) in faceButtons.enumerated() {
      button.keepsSelection = caseMenu.keepsSelection
      button.isEnabled = caseMenu.isEnabled
      if !measuringLabel {
        let active = i == 0 ? (style?.bold ?? state?.bold) : (style?.italic ?? state?.italic)
        button.state = active == true ? .on : .off
      }
    }
    for (i, button) in decorationButtons.enumerated() {
      button.keepsSelection = caseMenu.keepsSelection
      button.isEnabled = caseMenu.isEnabled
      if !measuringLabel {
        button.state = (style?.textDecoration ?? state?.textDecoration) == decorations[i] ? .on : .off
      }
    }
    func populate(_ menu: CaseMenu, _ names: [String], _ current: String?) {
      menu.keepsSelection = caseMenu.keepsSelection
      menu.isEnabled = caseMenu.isEnabled && !measuringLabel && !names.isEmpty
      if menu.itemTitles != names {
        menu.removeAllItems()
        menu.addItems(withTitles: names)
      }
      if let current {
        menu.selectItem(withTitle: current)
        menu.toolTip = current
      }
    }
    let family = style?.fontFamily ?? state?.fontFamily
    var families = state?.fontFamilies ?? []
    if let family, !families.contains(family) { families.append(family) }
    populate(fontFamilyMenu, families, family)
    populate(fontFaceMenu, style?.faceNames ?? state?.faceNames ?? [], style?.faceName ?? state?.faceName)
    inspectAxes()
    heightMenu.keepsSelection = caseMenu.keepsSelection
    heightMenu.isEnabled = editable && !measuringLabel && (styleRange == nil || rangeField == heightField)
    if let mode = style?.lineHeightMode ?? state?.lineHeightMode,
       let i = heightChoices.firstIndex(of: mode), i < heightMenu.numberOfItems {
      heightMenu.selectItem(at: i)
      heightMenu.toolTip = heightMenu.titleOfSelectedItem
    }
    resizeMenu.keepsSelection = caseMenu.keepsSelection
    resizeMenu.isEnabled = caseMenu.isEnabled && state?.textAutoResize != nil
    if let mode = state?.textAutoResize, let i = resizeChoices.firstIndex(of: mode), i < resizeMenu.numberOfItems {
      resizeMenu.selectItem(at: i)
      resizeMenu.toolTip = resizeTitle + " – " + (resizeMenu.titleOfSelectedItem ?? "")
    }
    truncationMenu.keepsSelection = caseMenu.keepsSelection
    truncationMenu.isEnabled = caseMenu.isEnabled
    if let mode = state?.textTruncation, let i = truncationChoices.firstIndex(of: mode), i < truncationMenu.numberOfItems {
      truncationMenu.selectItem(at: i)
      truncationMenu.toolTip = truncationTitle + " – " + (truncationMenu.titleOfSelectedItem ?? "")
    }
    let limit = lengthFields[lineLimit]
    limit.keepsSelection = selectedText != nil
    limit.isEnabled = editable && !measuringLabel && (styleRange == nil || rangeField == lineLimit)
    if limit.currentEditor() == nil { limit.stringValue = String(Int(layerLength(lineLimit) ?? 1)) }
    for i in spacingFields.lowerBound...textLengths.upperBound {
      let field = lengthFields[i]
      field.keepsSelection = selectedText != nil
      field.isEnabled = editable && !measuringLabel && (styleRange == nil || rangeField == i) &&
        (i != spacingFields.lowerBound || listType != "NONE")
      if textLengths.contains(i) {
        let shown = textLength(i)
        if shown.binding == "unresolved" {
          field.isEnabled = false
          field.stringValue = "—"
        } else if field.currentEditor() == nil {
          let suffix = shown.length?.unit == "PERCENT" ? "%" : "px"
          let display = shown.length == nil && i == heightField ? automaticHeight : NSNumber(value: shown.base).stringValue + suffix
          field.stringValue = shown.binding == "mixed" ? "" : display
        }
      } else if i == sizeField && (style?.sizeBinding ?? state?.sizeBinding) == "unresolved" {
        field.isEnabled = false
        field.stringValue = "—"
      } else if field.currentEditor() == nil {
        field.stringValue = inspectedLength(i).map { NSNumber(value: $0).stringValue } ?? ""
      }
    }
    // A selected range can explicitly choose Auto over a fixed layer.
    let lengths = style.map { [$0.textDecorationThickness, $0.textUnderlineOffset] }
      ?? [layerLength(0), layerLength(1)]
    for (i, menu) in lengthModes.enumerated() {
      let field = lengthFields[i]
      field.keepsSelection = selectedText != nil
      field.isEnabled = editable && !measuringLabel && (styleRange == nil || rangeField == i)
      if field.currentEditor() == nil {
        field.stringValue = lengths[i].map { String($0) } ?? ""
      }
      menu.keepsSelection = caseMenu.keepsSelection
      menu.isEnabled = caseMenu.isEnabled || (editable && rangeField == i)
      if !measuringLabel, !editingInspector, menu.numberOfItems == 2 {
        menu.selectItem(at: lengths[i] == nil ? 0 : 1)
      }
    }
    for field in [colorHex] + channels {
      field.keepsSelection = selectedText != nil || measuringLabel
      field.isEnabled = editable && !measuringLabel && (styleRange == nil || rangeColorField === field) && pendingColor == nil
    }
    sampleButton.keepsSelection = caseMenu.keepsSelection
    sampleButton.isEnabled = caseMenu.isEnabled && !measuringLabel && pendingColor == nil &&
      (!busy || sampleBlurToken != nil)
    if !sampleButton.isEnabled { cancelPaintSample() }
    channelMenu.keepsSelection = caseMenu.keepsSelection
    channelMenu.isEnabled = caseMenu.isEnabled && !measuringLabel && pendingColor == nil
    colorSwatch.keepsSelection = caseMenu.keepsSelection
    colorSwatch.isEnabled = caseMenu.isEnabled && !measuringLabel && pendingColor == nil
    colorToggle.keepsSelection = caseMenu.keepsSelection
    colorToggle.isEnabled = caseMenu.isEnabled && !measuringLabel
    if !measuringLabel {
      // An explicit empty range paint overrides the layer's custom color.
      let color = shownColor
      let custom = pendingColor ?? (color != nil)
      colorToggle.title = custom ? "−" : "+"
      colorToggle.toolTip = colorLabels[custom ? 3 : 2]
      colorToggle.setAccessibilityLabel(colorToggle.toolTip)
      colorHex.setAccessibilityLabel(colorLabels[0])
      colorLabel.stringValue = colorLabels[0]
      colorLabel.toolTip = colorLabels[0]
      if let color, custom {
        let hex = [color.r, color.g, color.b].map {
          String(format: "%02X", Int((max(0, min(1, $0)) * 255).rounded()))
        }.joined()
        if colorHex.currentEditor() == nil { colorHex.stringValue = hex }
        let values = readChannels?(color, channelFormat) ?? []
        for (i, field) in channels.enumerated() where field.currentEditor() == nil {
          field.stringValue = values.indices.contains(i) ? String(Int(values[i])) : ""
        }
        let swatch = state?.colorSpace == "display-p3"
          ? NSColor(displayP3Red: color.r, green: color.g, blue: color.b, alpha: color.a)
          : NSColor(srgbRed: color.r, green: color.g, blue: color.b, alpha: color.a)
        colorSwatch.layer?.backgroundColor = swatch.cgColor
      } else {
        colorValue.stringValue = custom ? "…" : colorLabels[1]
        channelTarget = nil
        changedColor = nil
        colorSwatch.layer?.backgroundColor = nil
      }
      needsLayout = true
    }
    skipInk.keepsSelection = caseMenu.keepsSelection
    underlineMenu.keepsSelection = caseMenu.keepsSelection
    skipInk.isEnabled = caseMenu.isEnabled
    underlineMenu.isEnabled = caseMenu.isEnabled
    if !measuringLabel {
      let show = decorationButtons[0].state == .on
      if show == underlineMenu.isHidden { needsLayout = true }
      if let name = style?.textDecorationStyle ?? state?.textDecorationStyle,
         let index = underlineStyles.firstIndex(of: name), index < underlineMenu.numberOfItems {
        underlineMenu.selectItem(at: index)
        if underlineMenu.toolTip != underlineMenu.titleOfSelectedItem { needsLayout = true }
        underlineMenu.toolTip = underlineMenu.titleOfSelectedItem
      }
      if !editingInspector {
        skipInk.state = (style?.textDecorationSkipInk ?? state?.textDecorationSkipInk) == true ? .on : .off
      }
    }
    guard !measuringLabel, let value = style?.textCase ?? state?.textCase, let index = cases.firstIndex(of: value),
          caseMenu.numberOfItems == cases.count else { return }
    caseMenu.item(at: 4)?.isEnabled = style?.smallCaps ?? (state?.smallCaps == true)
    caseMenu.item(at: 5)?.isEnabled = style?.forcedSmallCaps ?? (state?.forcedSmallCaps == true)
    caseMenu.selectItem(at: index)
    caseMenu.toolTip = caseMenu.titleOfSelectedItem
  }

  @objc private func changeCase(_ sender: NSPopUpButton) {
    let index = sender.indexOfSelectedItem
    guard !closed, !busy || editingInspector, start == nil, !sender.isHidden,
          !measuringLabel, markedInput == nil, let id = state?.textTarget,
          cases.indices.contains(index), sender.selectedItem?.isEnabled == true else {
      inspectTypography()
      return
    }
    applyTypography("case", .choice(cases[index]), id: id)
  }

  private func applyTypography(_ toggle: String, _ input: TypographyValue, id: String) {
    if selectedText != nil {
      guard window?.firstResponder === self, let engine else { inspectTypography(); return }
      requestLabelSelection(id, engine: engine, edit: .format(toggle, nil, value: input))
    } else {
      if toggle == "fontAxis" {
        switch input {
        case .optical(let auto): pendingOpticalAuto = auto
        case .axis("opsz", _): pendingOpticalAuto = false
        default: break
        }
      }
      if lengthKeys.contains(toggle) { pendingLengths[toggle] = input }
      queueInspector(.typography(toggle, input), id: id)
    }
  }

  private let linkLabel = NSTextField(labelWithString: "Link")
  private let linkField = InspectorField()
  private let unlink = DecorationButton()
  private var validLink: ((String) -> Bool)?
  private var inspectorFocused: Bool {
    photoPicker.editing || iconPicker.search.currentEditor() != nil || xField.currentEditor() != nil ||
      yField.currentEditor() != nil || linkField.currentEditor() != nil ||
      colorHex.currentEditor() != nil || vectorRadius.currentEditor() != nil ||
      (channels + lengthFields + imageCropFields).contains { $0.currentEditor() != nil }
  }
  func configureLinks(_ labels: [String], validate: @escaping (String) -> Bool) {
    validLink = validate
    linkLabel.stringValue = labels[0]
    linkField.setAccessibilityLabel(labels[0])
    linkField.placeholderString = labels[1]
    unlink.toolTip = labels[2]
    unlink.setAccessibilityLabel(labels[2])
  }
  private var paneLabels = [String: [String: String]]()
  var paneNames: ((String) -> [String: String])? {
    didSet {
      paneLabels.removeAll()
      guard let paneNames else { return }
      let single = paneNames("")
      setAccessibilityLabel(single["canvas"] ?? "Drawing")
      for menu in zoomMenus {
        menu.item(at: 1)?.title = single["fit"] ?? "Fit page"
      }
      paneLabels[""] = single
      needsLayout = true
    }
  }
  private var operationKey: String?
  var operationLabels = ["working": "Working…", "suffix": "Choose a filename ending in .fig."] {
    didSet {
      if let operationKey, let text = operationLabels[operationKey] { notice.stringValue = text; needsLayout = true }
    }
  }
  private var showingRevision = false
  var formatEditor: ((Int, Int) -> String?)? {
    didSet {
      if showingRevision, let state { showRevision(state) }
    }
  }
  private func showRevision(_ snapshot: Snapshot) {
    let detail = formatEditor?(snapshot.revision, snapshot.nodes)
      ?? "Revision \(snapshot.revision) · \(snapshot.nodes) nodes"
    if arabic && !snapshot.tour && !panelsHidden {
      // Keep the page name and each count together in the narrow inspector.
      notice.stringValue = snapshot.pageName + "\n" + detail.replacingOccurrences(of: " · ", with: "\n")
    } else {
      notice.stringValue = snapshot.pageName + " · " + detail
    }
    operationKey = nil
    showingRevision = true
  }
  private func showNotice(_ text: String, key: String? = nil) {
    operationKey = key
    showingRevision = false
    notice.stringValue = text
    needsLayout = true
  }
  private let notice = NSTextField(wrappingLabelWithString: "")
  private let headers = (0..<4).map { _ in NSButton(title: "", target: nil, action: nil) }
  private let closes = (0..<4).map { _ in NSButton(title: "×", target: nil, action: nil) }
  private let zoomMenus = (0..<4).map { _ in NSPopUpButton(frame: .zero, pullsDown: true) }
  private let minZoom: CGFloat = 0.02
  private final class SplitHandle: NSView {
    var down = false
    var adjust: ((Int) -> Bool)?
    override var acceptsFirstResponder: Bool { !isHidden }
    override func becomeFirstResponder() -> Bool { needsDisplay = true; return true }
    override func resignFirstResponder() -> Bool { needsDisplay = true; return true }
    override func draw(_ dirtyRect: NSRect) {
      if window?.firstResponder === self {
        NSColor.keyboardFocusIndicatorColor.setFill()
        bounds.fill()
      }
    }
    override func mouseDown(with event: NSEvent) { superview?.mouseDown(with: event) }
    override func mouseDragged(with event: NSEvent) { superview?.mouseDragged(with: event) }
    override func mouseUp(with event: NSEvent) { superview?.mouseUp(with: event) }
    override func accessibilityPerformIncrement() -> Bool { adjust?(5) ?? false }
    override func accessibilityPerformDecrement() -> Bool { adjust?(-5) ?? false }
    override func keyDown(with event: NSEvent) {
      if let board = superview as? Board, board.traverseStops(event, from: self) { return }
      guard event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty else {
        super.keyDown(with: event)
        return
      }
      switch event.keyCode {
      case down ? 126 : 123: _ = accessibilityPerformDecrement()
      case down ? 125 : 124: _ = accessibilityPerformIncrement()
      default: super.keyDown(with: event)
      }
    }
  }
  private let handles = (0..<3).map { _ in SplitHandle(frame: .zero) }
  private struct Divider {
    let id: String
    let down: Bool
    let area: CGRect
    let bar: CGRect
  }
  private var ratios = [String: CGFloat]()
  private var resizing: Divider?
  private var dividers = [Divider]()
  // Keep the old drawing transform with the new hit bounds until a refit,
  // camera change or resize produces a different layout for that pane.
  private struct PanelAnchor {
    let before: Pane
    let after: Pane
  }
  private var anchors = [Int: PanelAnchor]()
  private var beforeToggle: [Pane]?
  private func anchored(_ pane: Pane, at index: Int) -> Pane {
    if let beforeToggle, beforeToggle.indices.contains(index) {
      anchors[index] = PanelAnchor(before: beforeToggle[index], after: pane)
    }
    guard let anchor = anchors[index] else { return pane }
    guard anchor.after == pane else {
      anchors.removeValue(forKey: index)
      return pane
    }
    return Pane(bounds: pane.bounds, origin: anchor.before.origin, scale: anchor.before.scale)
  }
  private struct Pane: Equatable {
    let bounds: CGRect
    let origin: CGPoint
    let scale: CGFloat

    func applying(_ camera: PaneCamera?) -> Pane {
      guard let camera else { return self }
      let point = CGPoint(x: bounds.midX - camera.x * camera.zoom, y: bounds.midY - camera.y * camera.zoom)
      return Pane(bounds: bounds, origin: point, scale: camera.zoom)
    }

    func project(_ box: CGRect) -> CGRect {
      CGRect(x: origin.x + box.minX * scale, y: origin.y + box.minY * scale,
             width: box.width * scale, height: box.height * scale)
    }

    func unproject(_ point: CGPoint) -> CGPoint {
      CGPoint(x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale)
    }

    // The graphics context already includes the live pan translation.
    func visibleRaster(_ raster: CGRect, delta: CGPoint) -> CGRect? {
      let target = project(raster)
      let moved = target.offsetBy(dx: delta.x, dy: delta.y)
      return moved.maxX > bounds.minX && moved.minX < bounds.maxX &&
        moved.maxY > bounds.minY && moved.minY < bounds.maxY ? target : nil
    }
  }
  private struct OverviewFit {
    let tab: String
    let page: String
    var viewport: CGRect
    var world: CGRect
    var settle: Task<Void, Never>?
  }
  private var overviewFits = [Int: OverviewFit]()
  private func resetOverview(_ index: Int) {
    overviewFits.removeValue(forKey: index)?.settle?.cancel()
  }
  private struct Overview {
    let map: Pane
    let viewport: CGRect
  }
  // A subsequent click can advance an outstanding drill before its
  // first selection reply. Never replace a different queued command.
  private final class DrillTarget {
    var id: String
    init(_ id: String) { self.id = id }
  }
  private var queuedDrill: DrillTarget?
  private var labelPress: (index: Int, id: String)?
  private var openingKeys: [NSEvent]?
  private var nestedPress: (index: Int, id: String)?
  private var activatingMap: Int?
  private var mapGrab: (view: Overview, ratio: CGFloat, offset: CGPoint)?

  // Match minimap/geometry.ts. Work in board points so split panes
  // share the same hit and draw transform.
  private func overview(_ pane: Pane, _ index: Int, _ state: Snapshot) -> Overview? {
    guard showMinimap, !panelsHidden, !state.tour else { resetOverview(index); return nil }
    let content = state.visibleLayers(in: index).reduce(CGRect.null) { $0.union($1.worldBox) }
    guard !content.isNull else { resetOverview(index); return nil }
    let w = max(1, content.width), h = max(1, content.height)
    let fit = min(144 / w, 104 / h)
    let width = max(56, (w * fit + 16).rounded()), height = max(56, (h * fit + 16).rounded())
    let area = pane.bounds
    guard width + 32 <= area.width, height + 32 <= area.height else { resetOverview(index); return nil }
    let bounds = CGRect(x: arabic && mirrorInterface ? area.minX + 20 : area.maxX - width - 12,
                        y: area.maxY - height - 12, width: width, height: height)
    let delta = displayedPan(in: index)
    let viewport = CGRect(x: (area.minX - pane.origin.x - delta.x) / pane.scale,
                          y: (area.minY - pane.origin.y - delta.y) / pane.scale,
                          width: area.width / pane.scale, height: area.height / pane.scale)
    let page = state.panePages?[index].page ?? state.page
    if overviewFits[index]?.page != page || overviewFits[index]?.tab != active { resetOverview(index) }
    let fitted = content.union(viewport)
    var cache = overviewFits[index] ?? OverviewFit(tab: active, page: page, viewport: viewport, world: fitted)
    if cache.viewport != viewport {
      cache.viewport = viewport
      cache.settle?.cancel()
      cache.settle = Task { @MainActor [weak self] in
        do { try await Task.sleep(for: .milliseconds(400)) } catch { return }
        guard !Task.isCancelled else { return }
        self?.overviewFits[index]?.settle = nil
        self?.needsDisplay = true
      }
    }
    if panDrag?.index != index || mapGrab == nil {
      cache.world = cache.settle == nil ? fitted : cache.world.union(fitted)
    }
    overviewFits[index] = cache
    let world = cache.world
    let scale = min((width - 16) / max(1, world.width), (height - 16) / max(1, world.height))
    let origin = CGPoint(x: bounds.midX - world.midX * scale, y: bounds.midY - world.midY * scale)
    let map = panDrag?.index == index ? mapGrab?.view.map : nil
    return Overview(map: map ?? Pane(bounds: bounds, origin: origin, scale: scale), viewport: viewport)
  }

  private func blend(_ layer: Layer) -> CGBlendMode {
    switch layer.blendMode ?? layer.p3Blend {
    case "LINEAR_DODGE": return .plusLighter
    case "LINEAR_BURN": return .plusDarker
    case "COLOR_BURN": return .colorBurn
    case "SOFT_LIGHT": return .softLight
    case "DARKEN": return .darken
    case "MULTIPLY": return .multiply
    case "LIGHTEN": return .lighten
    case "SCREEN": return .screen
    case "COLOR_DODGE": return .colorDodge
    case "OVERLAY": return .overlay
    case "HARD_LIGHT": return .hardLight
    case "DIFFERENCE": return .difference
    case "EXCLUSION": return .exclusion
    case "HUE": return .hue
    case "SATURATION": return .saturation
    case "COLOR": return .color
    case "LUMINOSITY": return .luminosity
    default: return .normal
    }
  }

  // For modes that differ in Quartz, sample the source only where it
  // intersects this patch. Both pixel buffers are premultiplied document-profile RGBA.
  private func blendPixels(_ image: CGImage, in rect: CGRect, mode: CGBlendMode,
                           onto buffer: CGContext, space: CGColorSpace) -> Bool {
    let box = rect.applying(buffer.ctm)
    let area = box.integral.intersection(CGRect(x: 0, y: 0, width: buffer.width, height: buffer.height))
    if area.isEmpty { return true }
    guard let source = CGContext(data: nil, width: Int(area.width), height: Int(area.height),
                                 bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                 bitmapInfo: buffer.bitmapInfo.rawValue) else { return false }
    source.draw(image, in: box.offsetBy(dx: -area.minX, dy: -area.minY))
    source.flush()
    buffer.flush()
    // The contexts own the storage borrowed for the entire pixel loop.
    defer { withExtendedLifetime((source, buffer)) {} }
    guard let src = source.data, let dst = buffer.data else { return false }
    let top = buffer.height - Int(area.maxY)
    for y in 0..<source.height {
      let input = src.advanced(by: y * source.bytesPerRow).assumingMemoryBound(to: UInt8.self)
      let out = dst.advanced(by: (top + y) * buffer.bytesPerRow + Int(area.minX) * 4)
                   .assumingMemoryBound(to: UInt8.self)
      for offset in stride(from: 0, to: source.width * 4, by: 4) {
        let alpha = Double(input[offset + 3])
        if alpha == 0 { continue }
        for k in offset..<(offset + 3) {
          let d = Double(out[k]) / 255, s = Double(input[k]) / alpha
          let delta: Double
          if mode == .colorBurn {
            let burn = d == 1 ? 1 : s == 0 ? 0 : max(0, 1 - (1 - d) / s)
            delta = burn - d
          } else if mode == .colorDodge {
            let dodge = d == 0 ? 0 : s == 1 ? 1 : min(1, d / (1 - s))
            delta = dodge - d
          } else {
            let curve = s >= 0.5 ? d * (1 - d) :
              d <= 0.25 ? ((16 * d - 12) * d + 3) * d : sqrt(d) - d
            delta = (2 * s - 1) * curve
          }
          out[k] = UInt8(clamping: Int((255 * d + alpha * delta).rounded()))
        }
      }
    }
    return true
  }

  // Quartz otherwise blends in the display profile. Composite in the document profile
  // before the final color conversion, one device-aligned patch at a time.
  private func composite(_ layers: [Layer], profile: String?, page: PagePaint,
                         imageFor: ((String) -> (NSImage, CGPoint)?)? = nil, target: (Int, Layer) -> CGRect?) -> Bool {
    // Source-over also needs the document profile when the destination is sRGB.
    guard profile == "display-p3" || layers.contains(where: { blend($0) != .normal }),
          let display = NSGraphicsContext.current?.cgContext,
          let space = CGColorSpace(name: profile == "display-p3" ? CGColorSpace.displayP3 : CGColorSpace.sRGB) else { return false }
    let clip = display.convertToDeviceSpace(display.boundingBoxOfClipPath).integral
    guard !clip.isEmpty, !clip.isInfinite, !clip.isNull else { return false }
    var sources: [(CGImage, CGRect, CGBlendMode)] = []
    for (slot, row) in layers.enumerated() {
      guard let box = target(slot, row), let (image, _) = (imageFor ?? picture)(row.id) else { continue }
      let rect = display.convertToDeviceSpace(box)
      if !clip.intersects(rect) { continue }
      guard let pixels = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return false }
      let mode = blend(row)
      sources.append((pixels, box, mode))
    }
    display.saveGState()
    defer { display.restoreGState() }
    // Board is flipped. Keep AppKit's base transform (different for
    // layer drawing and cacheDisplay) and return each patch in view points.
    display.scaleBy(x: 1, y: -1)
    for y in stride(from: clip.minY, to: clip.maxY, by: 1024) {
      for x in stride(from: clip.minX, to: clip.maxX, by: 1024) {
        let patch = CGRect(x: x, y: y, width: 1024, height: 1024).intersection(clip)
        guard let buffer = CGContext(data: nil, width: Int(patch.width), height: Int(patch.height),
                                     bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                     bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
        let view = display.convertToUserSpace(patch)
        buffer.scaleBy(x: patch.width / view.width, y: patch.height / view.height)
        buffer.translateBy(x: -view.minX, y: -view.minY)
        buffer.setFillColor(page.background(profile).cgColor)
        buffer.fill(view)
        for (image, box, mode) in sources {
          let rect = CGRect(x: box.minX, y: -box.maxY, width: box.width, height: box.height)
          if !view.intersects(rect) { continue }
          if mode == .softLight || mode == .colorBurn || mode == .colorDodge {
            guard blendPixels(image, in: rect, mode: mode, onto: buffer, space: space) else { return false }
            continue
          }
          buffer.setBlendMode(mode)
          buffer.draw(image, in: rect)
        }
        guard let result = buffer.makeImage() else { return false }
        display.draw(result, in: view)
      }
    }
    return true
  }

  private func drawOverview(_ view: Overview, _ index: Int, _ state: Snapshot) {
    let map = view.map
    let edge = NSBezierPath(roundedRect: map.bounds, xRadius: 8, yRadius: 8)
    NSGraphicsContext.saveGraphicsState()
    edge.addClip()
    (state.panePages?[index].pageColor ?? state.pageColor).background(state.colorSpace).setFill()
    let rows = state.visibleLayers(in: index)
    func position(_ row: Layer) -> CGRect? {
      guard let (image, offset) = picture(row.id) else { return nil }
      let raster = CGRect(origin: CGPoint(x: row.x + offset.x, y: row.y + offset.y), size: image.size)
      return map.project(raster)
    }
    if !composite(rows, profile: state.colorSpace, page: state.panePages?[index].pageColor ?? state.pageColor,
                  target: { _, row in position(row) }) {
      edge.fill()
      for row in rows {
        guard let box = position(row) else { continue }
        picture(row.id)?.0.draw(in: box, from: .zero, operation: .sourceOver, fraction: 1,
                                respectFlipped: true, hints: nil)
      }
    }
    let marker = NSBezierPath(roundedRect: map.project(view.viewport), xRadius: 3, yRadius: 3)
    let color = NSColor(srgbRed: 40/255, green: 93/255, blue: 246/255, alpha: 1)
    color.withAlphaComponent(0.1).setFill()
    marker.fill()
    color.setStroke()
    marker.lineWidth = 2
    marker.stroke()
    NSGraphicsContext.restoreGraphicsState()
    NSColor.separatorColor.setStroke()
    edge.stroke()
  }

  private var panes = [Pane]()
  private(set) var scale: CGFloat = 1
  private var origin = CGPoint.zero

  override var isFlipped: Bool { true }
  override var acceptsFirstResponder: Bool { true }
  override init(frame: NSRect) {
    super.init(frame: frame)
    registerForDraggedTypes([.fileURL])
    for (field, label) in [(xField, "X"), (yField, "Y")] {
      field.placeholderString = label
      field.setAccessibilityLabel(label)
      field.cell?.sendsActionOnEndEditing = true
      field.delegate = self
      field.target = self
      field.action = #selector(position(_:))
      field.isEnabled = false
    }
    linkField.cell?.sendsActionOnEndEditing = true
    linkField.delegate = self
    linkField.target = self
    linkField.action = #selector(editLink(_:))
    linkField.lineBreakMode = .byClipping
    unlink.image = NSImage(systemSymbolName: "link.badge.minus", accessibilityDescription: nil)
      ?? NSImage(systemSymbolName: "minus.circle", accessibilityDescription: nil)
    unlink.imagePosition = .imageOnly
    unlink.bezelStyle = .accessoryBarAction
    unlink.target = self
    unlink.action = #selector(editLink(_:))
    inspectorScroll.drawsBackground = false
    inspectorScroll.hasVerticalScroller = true
    inspectorScroll.autohidesScrollers = true
    inspectorScroll.documentView = inspectorContent
    addSubview(inspectorScroll)
    layersScroll.hasVerticalScroller = true
    layersScroll.autohidesScrollers = true
    layersScroll.documentView = layersContent
    layersContent.addSubview(layersHeading)
    addSubview(layersScroll)
    for (shape, button) in boardTools {
      button.board = self
      button.target = self
      button.action = #selector(chooseBoardTool(_:))
      button.setButtonType(.pushOnPushOff)
      button.bezelStyle = .rounded
      button.setAccessibilityIdentifier("tool-" + shape.rawValue)
      inspectorContent.addSubview(button)
    }
    editSpecButton.board = self
    editSpecButton.target = self
    editSpecButton.action = #selector(editSpecSource)
    editSpecButton.bezelStyle = .rounded
    editSpecButton.setAccessibilityIdentifier("edit-spec")
    inspectorContent.addSubview(editSpecButton)
    configureBoardTools(["Canvas tools", "Shape", "Sticky note", "Connector", "Section", "Text",
                         "Spec", "Edit Markdown", "Cancel", "Apply"])
    for (label, menu) in zip(boxLabels, boxMenus) {
      inspectorContent.addSubview(label)
      menu.target = self
      menu.action = #selector(changeBoxOption(_:))
      inspectorContent.addSubview(menu)
    }
    for (index, menu) in vectorMenus.enumerated() {
      menu.setAccessibilityIdentifier(["vector-cap-start", "vector-cap-end", "vector-cap-all", "vector-vertex"][index])
      menu.target = self
      menu.action = #selector(changeVectorOption(_:))
      menu.menu?.autoenablesItems = false
      inspectorContent.addSubview(menu)
    }
    for label in vectorLabels { inspectorContent.addSubview(label) }
    vectorSwap.setAccessibilityIdentifier("vector-swap")
    vectorSwap.bezelStyle = .regularSquare
    vectorSwap.cell?.wraps = true
    vectorSwap.target = self
    vectorSwap.action = #selector(swapVectorCaps(_:))
    inspectorContent.addSubview(vectorSwap)
    vectorRadius.setAccessibilityIdentifier("vector-radius")
    vectorRadius.isEditable = true
    vectorRadius.isBezeled = true
    vectorRadius.drawsBackground = true
    vectorRadius.delegate = self
    vectorRadius.baseWritingDirection = .leftToRight
    inspectorContent.addSubview(vectorRadius)
    svgExportButton.setAccessibilityIdentifier("export-svg")
    svgExportButton.target = self
    svgExportButton.action = #selector(exportSVG(_:))
    svgExportButton.isHidden = true
    inspectorContent.addSubview(svgExportButton)
    iconButton.setAccessibilityIdentifier("insert-icon")
    iconButton.target = self
    iconButton.action = #selector(toggleIconPicker)
    iconButton.isHidden = true
    inspectorContent.addSubview(iconButton)
    inspectorContent.addSubview(iconPicker)
    iconPicker.onResize = { [weak self] in
      self?.needsLayout = true
      self?.layoutSubtreeIfNeeded()
    }
    iconPicker.onFinish = { [weak self] name in
      guard let self else { return }
      self.iconPicker.close()
      self.window?.makeFirstResponder(self)
      if let name { self.transferCanvas("insertIcon", icon: name) }
    }
    inspectorContent.addSubview(photoPicker)
    photoPicker.onResize = iconPicker.onResize
    photoPicker.onFinish = { [weak self] photo in
      guard let self else { return }
      self.photoPicker.close()
      self.window?.makeFirstResponder(self)
      if let photo { self.transferCanvas("insertPhoto", photo: photo) }
    }
    for (button, id, action) in [
      (photoButton, "insert-photo", #selector(togglePhotoPicker)),
      (imageReplaceButton, "replace-image", #selector(replaceImage)),
      (imageCropButton, "crop-image", #selector(toggleImageCrop)),
      (imageCropApply, "apply-image-crop", #selector(applyImageCrop)),
      (imageCropCancel, "cancel-image-crop", #selector(cancelImageCrop))
    ] {
      button.setAccessibilityIdentifier(id)
      button.target = self
      button.action = action
      button.isHidden = true
      inspectorContent.addSubview(button)
    }
    for (i, name) in ["x", "y", "width", "height"].enumerated() {
      let field = imageCropFields[i], label = imageCropLabels[i]
      field.delegate = self
      field.setAccessibilityIdentifier("image-crop-" + name)
      field.setAccessibilityLabel(label.stringValue)
      field.isHidden = true
      label.isHidden = true
      inspectorContent.addSubview(label)
      inspectorContent.addSubview(field)
      field.nextKeyView = i == 3 ? imageCropApply : imageCropFields[i + 1]
    }
    svgExportButton.nextKeyView = imageReplaceButton
    imageReplaceButton.nextKeyView = imageCropButton
    imageCropButton.nextKeyView = imageCropFields[0]
    imageCropApply.nextKeyView = imageCropCancel
    imageCropCancel.nextKeyView = iconButton
    iconButton.nextKeyView = iconPicker.search
    iconPicker.search.nextKeyView = photoButton
    photoButton.nextKeyView = photoPicker.service
    let symbols = ["text.alignleft", "text.aligncenter", "text.alignright", "text.justify",
                   "arrow.up.to.line", "arrow.up.and.down", "arrow.down.to.line"]
    for (i, button) in alignButtons.enumerated() {
      button.setButtonType(.pushOnPushOff)
      button.bezelStyle = .accessoryBarAction
      button.image = NSImage(systemSymbolName: symbols[i], accessibilityDescription: nil)
      button.imagePosition = .imageOnly
      button.target = self
      button.action = #selector(changeAlignment(_:))
      inspectorContent.addSubview(button)
    }
    inspectorContent.addSubview(featureMenu)
    let listSymbols = ["minus", "list.bullet", "list.number", "checklist", "decrease.indent"]
    for (i, button) in listButtons.enumerated() {
      button.setButtonType(.pushOnPushOff)
      button.bezelStyle = .accessoryBarAction
      button.image = NSImage(systemSymbolName: listSymbols[i], accessibilityDescription: nil)
      button.imagePosition = .imageOnly
      button.target = self
      button.action = #selector(changeList(_:))
      inspectorContent.addSubview(button)
    }
    let formattingSymbols = ["bold", "italic", "underline", "strikethrough"]
    for (i, button) in (faceButtons + decorationButtons).enumerated() {
      button.emphasizesSelection = i >= faceButtons.count
      button.setButtonType(.pushOnPushOff)
      button.bezelStyle = .accessoryBarAction
      button.image = NSImage(systemSymbolName: formattingSymbols[i], accessibilityDescription: nil)
      button.imagePosition = .imageOnly
      button.target = self
      button.action = #selector(changeDecoration(_:))
      inspectorContent.addSubview(button)
    }
    for (i, menu) in lengthModes.enumerated() {
      menu.target = self
      menu.action = #selector(changeUnderline(_:))
      inspectorContent.addSubview(menu)
      inspectorContent.addSubview(lengthLabels[i])
    }
    fontFamilyMenu.target = self
    fontFamilyMenu.action = #selector(changeFontFace(_:))
    inspectorContent.addSubview(fontFamilyMenu)
    fontFaceMenu.target = self
    fontFaceMenu.action = #selector(changeFontFace(_:))
    inspectorContent.addSubview(fontFaceMenu)
    inspectorContent.addSubview(fontFaceLabel)
    axisMenu.target = self
    axisMenu.action = #selector(changeAxis(_:))
    inspectorContent.addSubview(axisMenu)
    opticalToggle.setButtonType(.toggle)
    opticalToggle.bezelStyle = .rounded
    opticalToggle.title = "A"
    opticalToggle.target = self
    opticalToggle.action = #selector(changeOpticalSize(_:))
    inspectorContent.addSubview(opticalToggle)
    heightMenu.target = self
    heightMenu.action = #selector(changeHeightMode(_:))
    inspectorContent.addSubview(heightLabel)
    inspectorContent.addSubview(heightMenu)
    resizeMenu.target = self
    resizeMenu.action = #selector(changeTextResize(_:))
    inspectorContent.addSubview(resizeMenu)
    truncationMenu.target = self
    truncationMenu.action = #selector(changeTruncation(_:))
    inspectorContent.addSubview(truncationMenu)
    inspectorContent.addSubview(sizeIcon)
    for icon in textLengthIcons { inspectorContent.addSubview(icon) }
    for (i, symbol) in ["list.bullet", "arrow.up.and.down", "increase.indent"].enumerated() {
      spacingIcons[i].image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
      inspectorContent.addSubview(spacingIcons[i])
    }
    for i in lengthFields.indices {
      if i == axisField || textLengths.contains(i) || lengthModes.indices.contains(i) {
        lengthFields[i].restoreDisplay = { [weak self] in self?.inspectTypography() }
        lengthFields[i].editingValue = { [weak self] in
          guard let self else { return "" }
          let value = self.inspectedLength(i) ?? (self.lengthModes.indices.contains(i) ? self.automaticUnderlineLength(i) : nil)
          return value.map { NSNumber(value: $0).stringValue } ?? ""
        }
      }
      lengthFields[i].scrubStep = i >= lineLimit ? 1 : 0.5
      lengthFields[i].scrub = { [weak self] delta in
        guard let self, let editor = self.lengthFields[i].currentEditor(),
              let base = self.scrubBase(i),
              let value = self.lengthNumber(i, String(base + delta)) else { return }
        editor.string = self.lengthDraft(i, value)
        self.changedLength = self.lengthFields[i]
        self.previewLength(i, value)
      }
      lengthFields[i].beginRange = { [weak self] in
        guard let self, let range = self.selectedText else { return }
        self.rangeField = i
        self.styleRange = range
        self.clearSelectedText()
      }
      let cell = NumberCell(textCell: "")
      cell.isEditable = true
      cell.isBezeled = true
      cell.drawsBackground = true
      cell.editor.step = { [weak self, weak editor = cell.editor] direction, modifiers in
        guard let self, let editor, let value = self.lengthNumber(i, editor.string, direction: direction,
                                                                modifiers: modifiers) else { return }
        editor.string = self.lengthDraft(i, value)
        editor.selectAll(nil)
        self.changedLength = self.lengthFields[i]
        self.previewLength(i, value)
      }
      lengthFields[i].cell = cell
      lengthFields[i].delegate = self
      lengthFields[i].lineBreakMode = .byClipping
      lengthFields[i].baseWritingDirection = .leftToRight
      inspectorContent.addSubview(lengthFields[i])
    }
    sampleButton.setButtonType(.toggle)
    sampleButton.bezelStyle = .regularSquare
    sampleButton.title = ""
    sampleButton.image = NSImage(systemSymbolName: "eyedropper", accessibilityDescription: nil)
    sampleButton.target = self
    sampleButton.action = #selector(togglePaintSample(_:))
    inspectorContent.addSubview(sampleButton)
    channelMenu.addItems(withTitles: ["RGB", "HSL", "HSB"])
    channelMenu.setAccessibilityLabel("RGB / HSL / HSB")
    channelMenu.target = self
    channelMenu.action = #selector(changeChannelFormat(_:))
    inspectorContent.addSubview(channelMenu)
    for (i, channel) in channels.enumerated() {
      channel.scrub = { [weak self, weak channel] delta in
        guard let self, let channel, let editor = channel.currentEditor(), let color = self.shownColor else { return }
        let value = min(self.channelMaximum(i), max(0, self.channelValue(color, i) + delta))
        editor.string = String(Int(value))
        self.changedColor = channel
        self.previewPaint(channel, editor.string)
      }
      let cell = NumberCell(textCell: "")
      cell.isEditable = true
      cell.isBezeled = true
      cell.drawsBackground = true
      cell.usesSingleLineMode = true
      cell.wraps = false
      cell.isScrollable = true
      cell.editor.step = { [weak self, weak editor = cell.editor] direction, modifiers in
        guard let self, let editor, let color = self.shownColor,
              let value = self.evaluateNumber?(editor.string, self.channelValue(color, i), 0, self.channelMaximum(i), 1,
                                               direction, modifiers) else { return }
        editor.string = String(value)
        editor.selectAll(nil)
        self.changedColor = self.channels[i]
        self.previewPaint(self.channels[i], editor.string)
      }
      channel.cell = cell
    }
    for field in [colorHex] + channels {
      field.beginRange = { [weak self, weak field] in
        guard let self, let range = self.selectedText else { return }
        self.rangeColorField = field
        self.styleRange = range
        self.clearSelectedText()
      }
      field.delegate = self
      field.baseWritingDirection = .leftToRight
      field.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
      inspectorContent.addSubview(field)
    }
    for label in channelLabels {
      label.font = .systemFont(ofSize: 11)
      label.alignment = .center
      inspectorContent.addSubview(label)
    }
    colorSwatch.isBordered = false
    colorSwatch.title = ""
    colorSwatch.target = self
    colorSwatch.action = #selector(showChannels(_:))
    colorSwatch.wantsLayer = true
    colorSwatch.layer?.cornerRadius = 3
    // Keep the trigger visible even when the decoration is transparent.
    colorSwatch.layer?.borderWidth = 1
    colorSwatch.layer?.borderColor = NSColor.systemGray.cgColor
    colorToggle.target = self
    colorToggle.action = #selector(changeDecorationColor(_:))
    colorToggle.keyboardStop = true
    for view in [colorLabel, colorValue, colorSwatch, colorToggle] as [NSView] { inspectorContent.addSubview(view) }
    skipInk.setButtonType(.switch)
    skipInk.keyboardStop = true
    skipInk.usesSingleLineMode = false
    skipInk.lineBreakMode = .byWordWrapping
    skipInk.cell?.wraps = true
    for control in [skipInk, underlineMenu] as [NSControl] {
      control.target = self
      control.action = #selector(changeUnderline(_:))
      inspectorContent.addSubview(control)
    }
    inspectorContent.addSubview(underlineLabel)
    caseMenu.target = self
    caseMenu.action = #selector(changeCase(_:))
    for view in [linkLabel, linkField, unlink, caseLabel, caseMenu] as [NSView] { inspectorContent.addSubview(view) }
    title.lineBreakMode = .byTruncatingTail
    notice.isSelectable = false
    for view in [title, xLabel, xField, yLabel, yField, notice] { addSubview(view) }
    for button in headers + closes {
      button.target = self
      button.action = #selector(paneButton(_:))
      button.isHidden = true
      addSubview(button)
    }
    for index in headers.indices {
      headers[index].tag = index
      closes[index].tag = index
      let control = zoomMenus[index]
      control.isHidden = true
      control.addItem(withTitle: "")
      for percent in [0, 50, 100, 200] {
        let item = NSMenuItem(title: percent == 0 ? "Fit page" : "\(percent)%",
                              action: #selector(chooseZoom(_:)), keyEquivalent: "")
        item.target = self
        item.tag = percent
        control.menu?.addItem(item)
      }
      let snap = NSMenuItem(title: pixelSnapLabel, action: #selector(togglePixelSnap(_:)), keyEquivalent: "")
      snap.target = self
      snap.tag = -2
      snap.state = snapToPixels ? .on : .off
      control.menu?.addItem(.separator())
      control.menu?.addItem(snap)
      let mapItem = NSMenuItem(title: minimapLabels[1], action: #selector(toggleMinimap(_:)), keyEquivalent: "")
      mapItem.target = self
      mapItem.tag = -3
      control.menu?.addItem(mapItem)
      addSubview(control)
    }
    for handle in handles {
      handle.isHidden = true
      handle.setAccessibilityElement(true)
      handle.setAccessibilityRole(.splitter)
      addSubview(handle)
    }
    restorePanels.target = self
    restorePanels.action = #selector(toggleUI)
    restorePanels.isHidden = true
    addSubview(restorePanels)
    xField.nextKeyView = yField
    yField.nextKeyView = vectorMenus[0]
    vectorMenus[0].nextKeyView = vectorMenus[1]
    vectorMenus[1].nextKeyView = vectorMenus[2]
    vectorMenus[2].nextKeyView = vectorSwap
    vectorSwap.nextKeyView = vectorMenus[3]
    vectorMenus[3].nextKeyView = vectorRadius
    vectorRadius.nextKeyView = fontFamilyMenu
    fontFamilyMenu.nextKeyView = fontFaceMenu
    fontFaceMenu.nextKeyView = lengthFields[sizeField]
    lengthFields[sizeField].nextKeyView = linkField
    linkField.nextKeyView = boxMenus[0]
    boxMenus[0].nextKeyView = boxMenus[1]
    boxMenus[1].nextKeyView = alignButtons[0]
    for (i, button) in alignButtons.enumerated() {
      button.nextKeyView = i + 1 < alignButtons.count ? alignButtons[i + 1] : caseMenu
    }
    caseMenu.nextKeyView = resizeMenu
    resizeMenu.nextKeyView = truncationMenu
    truncationMenu.nextKeyView = lengthFields[lineLimit]
    lengthFields[lineLimit].nextKeyView = faceButtons[0]
    faceButtons[0].nextKeyView = faceButtons[1]
    faceButtons[1].nextKeyView = decorationButtons[0]
    decorationButtons[0].nextKeyView = decorationButtons[1]
    decorationButtons[1].nextKeyView = featureMenu
    featureMenu.nextKeyView = listButtons[0]
    for (i, button) in listButtons.enumerated() {
      button.nextKeyView = i + 1 < listButtons.count ? listButtons[i + 1] : lengthFields[spacingFields.lowerBound]
    }
    for i in spacingFields {
      lengthFields[i].nextKeyView = i == spacingFields.upperBound ? heightMenu : lengthFields[i + 1]
    }
    heightMenu.nextKeyView = lengthFields[heightField]
    lengthFields[heightField].nextKeyView = lengthFields[textLengths.upperBound]
    lengthFields[textLengths.upperBound].nextKeyView = axisMenu
    axisMenu.nextKeyView = lengthFields[axisField]
    lengthFields[axisField].nextKeyView = opticalToggle
    opticalToggle.nextKeyView = underlineMenu
    underlineMenu.nextKeyView = lengthFields[0]
    lengthFields[0].nextKeyView = lengthModes[0]
    lengthModes[0].nextKeyView = lengthFields[1]
    lengthFields[1].nextKeyView = lengthModes[1]
    lengthModes[1].nextKeyView = skipInk
    skipInk.nextKeyView = colorToggle
    colorToggle.nextKeyView = colorHex
    colorHex.nextKeyView = colorSwatch
    colorSwatch.nextKeyView = channelMenu
    channelMenu.nextKeyView = sampleButton
    sampleButton.nextKeyView = channels[0]
    for (i, field) in channels.enumerated() {
      field.nextKeyView = i < 3 ? channels[i + 1] : svgExportButton
    }
    setAccessibilityLabel("Drawing")
  }
  required init?(coder: NSCoder) { nil }

  @objc private func paneButton(_ button: NSButton) {
    let op = button === closes[button.tag] ? "closePane" : "focusPane"
    paneCommand(op, index: button.tag)
  }

  func zoomActive(to level: CGFloat?) {
    paneCommand("zoomPane", index: state?.activePane ?? 0, zoom: level)
  }

  // Also the app menu's own Select All while the canvas has focus.
  override func selectAll(_ sender: Any?) { selectLayers("selectAll") }
  func selectLayers(_ op: String) {
    guard state?.tour == false else { return }
    if state?.rows.isEmpty != false {
      window?.makeFirstResponder(self)
      return
    }
    paneCommand(op, index: state?.activePane ?? 0)
  }

  func frameCommand(_ op: String) {
    if op == "zoomSelection", state?.selection.isEmpty != false {
      window?.makeFirstResponder(self)
      return
    }
    paneCommand(op, index: state?.activePane ?? 0)
  }

  func stepZoom(out: Bool) {
    // Resolving an inactive pin switches the engine's pane before the
    // queued room snapshot updates the active pane and scale here.
    if room != nil, state?.activePane != nil, automationRefreshes.contains(active) { return }
    layoutSubtreeIfNeeded()
    if out && scale <= minZoom {
      // A fitted view can be below the manual floor. Keep its camera intact
      // and return focus just as a completed zoom would.
      window?.makeFirstResponder(self)
      return
    }
    zoomActive(to: scale * (out ? 0.75 : 1.25))
  }

  @objc private func chooseZoom(_ item: NSMenuItem) {
    guard let index = zoomMenus.firstIndex(where: { $0.menu === item.menu }) else { return }
    paneCommand("zoomPane", index: index, zoom: item.tag == 0 ? nil : CGFloat(item.tag) / 100)
  }

  private func paneCommand(_ op: String, index: Int, ids: [String]? = nil, zoom: CGFloat? = nil,
                           cluster: RoomCount? = nil, pin: RoomPinSelection? = nil,
                           retryStart: ContinuousClock.Instant? = nil) {
    guard start == nil, resizing == nil else { return }
    let splitting = op == "splitRight" || op == "splitDown"
    afterInspector { [weak self, tab = active, roomID = room?.id] in
      guard let self, let state, !state.tour, let engine else { return }
      if !splitting && !(0..<(state.paneSelections?.count ?? 1)).contains(index) { return }
      if splitting && (state.paneSelections?.count ?? 1) >= 4 { return }
      if (op == "focusPane" || op == "closePane") && state.activePane == nil { return }
      if (op == "previousPage" && !state.hasPreviousPage) || (op == "nextPage" && !state.hasNextPage) {
        self.window?.makeFirstResponder(self)
        return
      }
      var message: [String: Any] = ["op": op, "revision": state.revision, "visit": state.visit, "index": index]
      if let ids { message["ids"] = ids }
      if op == "fonts" { message["retry"] = true }
      if ["zoomSelection", "previousFrame", "nextFrame"].contains(op) {
        self.layoutSubtreeIfNeeded()
        let size = (self.panes.isEmpty ? self.singlePane : self.panes[index]).bounds.size
        message["size"] = ["width": size.width, "height": size.height]
      }
      if op == "zoomPane" {
        self.layoutSubtreeIfNeeded()
        let pane = self.panes.isEmpty ? self.singlePane : self.panes[index]
        if let pin, let zoom {
          // Resolve the live tip after any inspector commit. Closing Share
          // or switching panes while the edit settles clears the selection.
          guard selectedRoomPin == pin || (hiddenRoomPin?.pin == pin && hiddenRoomThread != nil),
                let thread = roomComments.first(where: { $0.id == pin.thread }) else { return }
          let scale = min(256, max(minZoom, zoom))
          guard (thread.x * scale).isFinite, (thread.y * scale).isFinite else { return }
          clearHover()
          message["camera"] = ["x": thread.x, "y": thread.y, "zoom": scale]
        } else if let cluster {
          // An inspector commit can move a layer before the click runs.
          // Re-read the clicked members in this pane's current projection.
          guard active == tab, room?.id == roomID, room?.hasDocument == true,
                (state.panePages?[index].page ?? state.page) == cluster.page else { return }
          let tips = roomComments(on: cluster.page).filter { cluster.ids.contains($0.id) }
            .map { CGPoint(x: $0.x, y: $0.y) }
          guard tips.count == cluster.ids.count,
                let camera = RoomPinCluster.camera(for: tips, in: pane.bounds.size) else { return }
          clearHover()
          message["camera"] = ["x": camera.x, "y": camera.y, "zoom": camera.zoom]
        } else if let zoom {
          message["camera"] = ["x": (pane.bounds.midX - pane.origin.x) / pane.scale,
                               "y": (pane.bounds.midY - pane.origin.y) / pane.scale,
                               "zoom": min(256, max(self.minZoom, zoom))]
        } else {
          message["camera"] = NSNull()
        }
      }
      let switchingPage = op == "previousPage" || op == "nextPage"
      if switchingPage || ["zoomPane", "zoomSelection", "previousFrame", "nextFrame"].contains(op) {
        followRoomPeer(nil)
      }
      let preparing = switchingPage || retryStart != nil
      self.run { [self] in
        guard !self.closed else { return }
        if switchingPage && self.diagnosticsEnabled {
          self.figPreparation = (.now, .pageSwitch, .populating)
        } else if let retryStart, retryStart >= self.diagnosticsSince, self.diagnosticsEnabled {
          self.figPreparation = (retryStart, .fontRetry, .reading)
        }
        self.retryingFonts = op == "fonts"
        defer {
          self.retryingFonts = false
          if preparing { self.finishFIGPreparation(.failed) }
        }
        let result: Snapshot = try await engine.request(message)
        guard !self.closed else { return }
        if preparing { self.figPreparation?.phase = .rendering }
        if splitting || op == "closePane" { self.anchors.removeAll() }
        else if !["focusPane", "selectAll", "selectInverse", "selectFontIssues", "fonts"].contains(op) { self.anchors.removeValue(forKey: index) }
        try self.show(result)
        if preparing { self.finishFIGPreparation(.completed) }
        // Leave focus with Retry fonts or the Reply field in Share.
        if op != "fonts", pin == nil { self.window?.makeFirstResponder(self) }
      }
    }
  }

  private func layoutSplit(_ state: Snapshot, tree: PaneLayout) {
    func minimumSpan(_ node: PaneLayout, down: Bool) -> CGFloat {
      guard let children = node.children else { return down ? 86 : 160 }
      let a = minimumSpan(children[0], down: down)
      let b = minimumSpan(children[1], down: down)
      return node.down == down ? a + 6 + b : max(a, b)
    }
    func place(_ node: PaneLayout, in area: CGRect, path: [String]) {
      if let children = node.children, let id = node.id, let down = node.down {
        let edge: CGRectEdge = down ? .minYEdge : .minXEdge
        let span = max(0, (down ? area.height : area.width) - 6)
        let a = minimumSpan(children[0], down: down)
        let b = minimumSpan(children[1], down: down)
        let desired = span * (ratios[id] ?? 0.5)
        let cut = (span < a + b ? span * a / (a + b) : min(span - b, max(a, desired))).rounded()
        let (first, rest) = area.divided(atDistance: cut, from: edge)
        let (bar, second) = rest.divided(atDistance: 6, from: edge)
        let handle = handles[dividers.count]
        let side = path.joined(separator: " ")
        if paneLabels[side] == nil { paneLabels[side] = paneNames?(side) }
        handle.frame = bar
        handle.down = down
        handle.isHidden = false
        handle.setAccessibilityLabel(paneLabels[side]?["resize"] ?? "Resize views")
        handle.setAccessibilityOrientation(down ? .horizontal : .vertical)
        // Report the rendered split, including minimum sizes of nested children.
        let percent = Int((100 * cut / max(1, span)).rounded())
        let lower = min(percent, max(20, Int((100 * a / max(1, span)).rounded(.up))))
        let upper = max(percent, min(80, Int((100 * (span - b) / max(1, span)).rounded(.down))))
        handle.setAccessibilityMinValue(lower)
        handle.setAccessibilityMaxValue(upper)
        handle.setAccessibilityValue(percent)
        handle.setAccessibilityEnabled(lower < upper)
        handle.adjust = { [weak self, weak handle] step in
          guard let self, let handle, !handle.isHiddenOrHasHiddenAncestor, !self.busy else { return false }
          let value = min(upper, max(lower, percent + step))
          guard value != percent else { return false }
          self.ratios[id] = CGFloat(value) / 100
          self.needsLayout = true
          self.layoutSubtreeIfNeeded()
          NSAccessibility.post(element: handle, notification: .valueChanged)
          return true
        }
        dividers.append(Divider(id: id, down: down, area: area, bar: bar))
        place(children[0], in: first, path: path + [down ? "top" : "left"])
        place(children[1], in: second, path: path + [down ? "bottom" : "right"])
        return
      }
      let i = panes.count
      let content = state.visibleLayers(in: i).reduce(CGRect.null) { $0.union($1.worldBox) }
      let side = path.joined(separator: " ")
      let rect = panelsHidden ? area : area.divided(atDistance: 38, from: .minYEdge).remainder
      if paneLabels[side] == nil { paneLabels[side] = paneNames?(side) }
      let labels = paneLabels[side]
      headers[i].setAccessibilityLabel(labels?["activate"] ?? "Activate " + side + " view")
      closes[i].setAccessibilityLabel(labels?["close"] ?? "Close " + side + " view")
      headers[i].title = (state.activePane == i ? "●  " : "") + (state.panePages?[i].name ?? state.pageName)
      headers[i].contentTintColor = state.activePane == i ? .controlAccentColor : .labelColor
      let menu = zoomMenus[i]
      menu.setAccessibilityLabel(labels?["zoom"] ?? "Zoom " + side + " view")
      let menuWidth = min(94, max(0, rect.width - 68))
      menu.frame = CGRect(x: rect.maxX - 40 - menuWidth, y: area.minY + 4, width: menuWidth, height: 28)
      headers[i].frame = CGRect(x: rect.minX + 4, y: area.minY + 4, width: max(0, rect.width - menuWidth - 46), height: 28)
      closes[i].frame = CGRect(x: rect.maxX - 38, y: area.minY + 4, width: 34, height: 28)
      let fit = content.isEmpty ? 1 : min(1, max(1, rect.width - 48) / content.width, max(1, rect.height - 48) / content.height)
      let point = content.isEmpty ? rect.origin : CGPoint(x: rect.midX - content.midX * fit, y: rect.midY - content.midY * fit)
      let fitted = Pane(bounds: rect, origin: point, scale: fit)
      panes.append(anchored(fitted.applying(state.paneCameras?[i]), at: i))
    }
    place(tree, in: singlePane.bounds, path: [])
    ratios = ratios.filter { key, _ in dividers.contains { $0.id == key } }
    let current = panes[state.activePane ?? 0]
    scale = current.scale
    origin = current.origin
  }

  private var hoverArea: NSTrackingArea?
  private var hover: (index: Int, id: String)?
  private var hoverLocation: CGPoint?

  override func updateTrackingAreas() {
    super.updateTrackingAreas()
    if let hoverArea { removeTrackingArea(hoverArea) }
    let area = NSTrackingArea(rect: .zero,
      options: [.activeInKeyWindow, .inVisibleRect, .mouseMoved, .mouseEnteredAndExited],
      owner: self, userInfo: nil)
    addTrackingArea(area)
    hoverArea = area
  }

  private var selectedGuide: GuideHit? {
    didSet { if oldValue != selectedGuide { needsDisplay = true } }
  }
  private var guideVisibility = 0
  private var clearingGuideLayers = false
  private var hoveredGuide: GuideHit?
  private var guideCursorAxis: String? {
    didSet { if oldValue != guideCursorAxis { window?.invalidateCursorRects(for: self) } }
  }

  private func clearHover(resetPointer: Bool = true) {
    if resetPointer { hoverLocation = nil }
    guideCursorAxis = nil
    guard hover != nil || hoveredGuide != nil else { return }
    hoveredGuide = nil
    hover = nil
    needsDisplay = true
  }

  override func mouseExited(with event: NSEvent) {
    roomPointer = nil
    scheduleRoomPresence()
    clearLoupe()
    clearHover()
    if start == nil && penDraft?.cursor != nil {
      penDraft?.cursor = nil
      needsDisplay = true
    }
  }

  override func mouseMoved(with event: NSEvent) {
    roomPointer = event.locationInWindow
    scheduleRoomPresence()
    if sampleToken != nil { moveLoupe(to: convert(event.locationInWindow, from: nil)); return }
    if start == nil, var draft = penDraft {
      guard vectorCurrent(draft) else { cancelOperation(nil); return }
      let point = vectorPoint(convert(event.locationInWindow, from: nil), in: draft)
      let target = draft.path?.endpoints.first { $0.index != draft.endpoint }?.position
      draft.cursor = target.flatMap { endpointDistance($0, point, scale: draft.pane.scale) <= 8 ? $0 : nil } ?? point
      penDraft = draft
      needsDisplay = true
      return
    }
    updateHover(at: event.locationInWindow, command: event.modifierFlags.contains(.command))
  }

  private func updateHover(at location: CGPoint, command: Bool) {
    guard !hand, zoomKey == nil, let state, !closed, !state.tour, !busy, start == nil, resizing == nil
      else { clearHover(); return }
    layoutSubtreeIfNeeded()
    let p = convert(location, from: nil)
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let index = surfaces.firstIndex(where: { $0.bounds.contains(p) }),
          hitTest(convert(p, to: superview)) === self else { clearHover(); return }
    let pane = surfaces[index]
    if p.y >= pane.bounds.maxY - 132, (p.x >= pane.bounds.maxX - 172 || p.x <= pane.bounds.minX + 180),
       overview(pane, index, state)?.map.bounds.contains(p) == true { clearHover(); return }
    let editable = editableGuides(in: index, state: state)
    let left = p.x < pane.bounds.minX + 20, top = p.y < pane.bounds.minY + 20
    if rulersVisible && (left || top) {
      clearHover()
      if editable && left != top { guideCursorAxis = left ? "x" : "y" }
      return
    }
    if editable, let hit = guideHit(p, in: pane, state: state) {
      if hoveredGuide == hit { return }
      hoverLocation = nil
      hover = nil
      hoveredGuide = hit
      guideCursorAxis = hit.axis
      needsDisplay = true
      return
    }
    if guideCursorAxis != nil { clearHover() }
    defer { hoverLocation = location }
    let world = CGPoint(x: (p.x - pane.origin.x) / pane.scale, y: (p.y - pane.origin.y) / pane.scale)
    guard let row = state.layerHit(in: index, at: world, scale: pane.scale,
                                   deep: command),
          row.frame != true || row.movableFrame == true || row.ownsGaps == true || (row.nested == true && row.contents != nil) ||
            (command && row.hasPaint == true),
          !(state.paneSelections?[index] ?? state.selection).contains(row.id)
      else { clearHover(); return }
    if hover?.index == index && hover?.id == row.id { return }
    hover = (index, row.id)
    needsDisplay = true
  }

  override func resetCursorRects() {
    super.resetCursorRects()
    if sampleToken != nil {
      let surfaces = panes.isEmpty ? [singlePane] : panes
      let index = state?.activePane ?? 0
      if surfaces.indices.contains(index) { addCursorRect(surfaces[index].bounds, cursor: loupePixels == nil ? .crosshair : loupeCursor) }
    } else if let cursor = navigationCursor {
      for pane in panes.isEmpty ? [singlePane] : panes {
        addCursorRect(pane.bounds, cursor: cursor)
      }
    } else if let axis = guideDrag?.axis ?? guideCursorAxis {
      let surfaces = panes.isEmpty ? [singlePane] : panes
      let index = state?.activePane ?? 0
      if surfaces.indices.contains(index) {
        addCursorRect(surfaces[index].bounds, cursor: axis == "x" ? .resizeLeftRight : .resizeUpDown)
      }
    }
    for d in dividers { addCursorRect(d.bar, cursor: d.down ? .resizeUpDown : .resizeLeftRight) }
  }

  private func layoutInspectorOption(_ label: NSTextField, _ menu: InspectorOptionMenu,
                                     x: CGFloat, y: CGFloat) -> CGFloat {
    let width: CGFloat = 172
    label.frame = CGRect(x: x, y: y, width: width, height: 18)
    menu.frame = CGRect(x: x, y: y + 20, width: width, height: menu.fittingHeight(for: width))
    return menu.frame.maxY + 2
  }

  override func layout() {
    super.layout()
    // Selection and zoom also lay out the board. The stored window
    // point is converted and hit-tested again on the next flags change.
    clearHover(resetPointer: false)
    defer {
      for handle in handles.dropFirst(dividers.count) where !handle.isHidden {
        if window?.firstResponder === handle { window?.makeFirstResponder(self) }
        handle.isHidden = true
        handle.adjust = nil
      }
      window?.invalidateCursorRects(for: self)
    }
    panes.removeAll()
    dividers.removeAll()
    let count = state?.paneSelections?.count ?? 0
    for (index, header) in headers.enumerated() {
      let active = state?.activePane == index
      header.isHidden = panelsHidden || index >= count
      closes[index].isHidden = header.isHidden
      zoomMenus[index].isHidden = panelsHidden || state?.tour != false || index >= max(1, count)
      header.setAccessibilitySelected(active)
      header.setAccessibilityValue(NSNumber(value: active))
    }
    if count == 0 { resizing = nil; ratios.removeAll() }
    for item in [title, xLabel, yLabel, xField, yField] { item.isHidden = panelsHidden || state == nil }
    // As in the browser, keep the whole-label control out of reach
    // during a text selection. Mod+K opens it for the measured range.
    let showLink = !panelsHidden && state?.textTarget != nil && state?.tour == false &&
      (rangeLink != nil || (selectedText == nil && !measuringLabel && styleRange == nil))
    let showCase = !panelsHidden && state?.tour == false && rangeLink == nil && state?.textCase != nil
    for (label, menu) in zip(boxLabels, boxMenus) {
      label.isHidden = !showCase
      menu.isHidden = !showCase
    }
    for button in alignButtons + listButtons { button.isHidden = !showCase }
    for i in spacingFields { lengthFields[i].isHidden = !showCase }
    for icon in spacingIcons { icon.isHidden = !showCase }
    fontFamilyMenu.isHidden = !showCase
    fontFaceMenu.isHidden = !showCase
    fontFaceLabel.isHidden = !showCase
    sizeIcon.isHidden = !showCase
    for icon in textLengthIcons { icon.isHidden = !showCase }
    for i in textLengths { lengthFields[i].isHidden = !showCase }
    lengthFields[sizeField].isHidden = !showCase
    featureMenu.isHidden = !showCase
    caseLabel.isHidden = !showCase
    caseMenu.isHidden = !showCase
    for button in faceButtons + decorationButtons { button.isHidden = !showCase }
    let showColor = showCase && decorationButtons.contains { $0.state == .on }
    for view in [colorLabel, colorValue, colorToggle] as [NSView] { view.isHidden = !showColor }
    colorSwatch.isHidden = !showColor || colorSwatch.layer?.backgroundColor == nil
    colorHex.isHidden = colorSwatch.isHidden
    if colorSwatch.isHidden || channelTarget != state?.textTarget { channelTarget = nil }
    sampleButton.isHidden = channelTarget == nil
    channelMenu.isHidden = channelTarget == nil
    for i in channels.indices {
      channels[i].isHidden = channelTarget == nil
      channelLabels[i].isHidden = channelTarget == nil
    }
    colorValue.isHidden = !showColor || !colorHex.isHidden
    let showUnderline = showCase && decorationButtons[0].state == .on
    for control in [underlineLabel, underlineMenu, skipInk] as [NSView] { control.isHidden = !showUnderline }
    for label in lengthLabels { label.isHidden = !showUnderline }
    for i in lengthModes.indices { lengthFields[i].isHidden = !showUnderline }
    axisMenu.isHidden = !showCase || shownAxes.isEmpty
    lengthFields[axisField].isHidden = axisMenu.isHidden
    opticalToggle.isHidden = axisMenu.isHidden || currentAxis?.tag != "opsz"
    heightMenu.isHidden = !showCase
    heightLabel.isHidden = !showCase
    resizeMenu.isHidden = !showCase || state?.textAutoResize == nil
    truncationMenu.isHidden = !showCase
    lengthFields[lineLimit].isHidden = !showCase || state?.textTruncation != "ENDING"
    for menu in lengthModes { menu.isHidden = !showUnderline }
    linkLabel.isHidden = !showLink
    linkField.isHidden = !showLink
    unlink.isHidden = !showLink || inspectedLink == nil
    restorePanels.isHidden = !panelsHidden
    if panelsHidden {
      restorePanels.sizeToFit()
      restorePanels.setFrameOrigin(CGPoint(x: 12, y: 10))
    }
    inspectorScroll.isHidden = panelsHidden || state == nil || state?.tour == true
    layoutLayers()
    let noticeParent: NSView = inspectorScroll.isHidden ? self : inspectorContent
    if notice.superview !== noticeParent { noticeParent.addSubview(notice) }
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
    let left = panelsHidden ? bounds.width : bounds.width - 198 + 4
    title.frame = CGRect(x: left, y: 20, width: 176, height: 24)
    xLabel.frame = CGRect(x: left, y: 61, width: 16, height: 22)
    xField.frame = CGRect(x: left + 16, y: 58, width: 64, height: 24)
    yLabel.frame = CGRect(x: left + 90, y: 61, width: 16, height: 22)
    yField.frame = CGRect(x: left + 106, y: 58, width: 64, height: 24)
    if count == 0 {
      zoomMenus[0].setAccessibilityLabel(paneLabels[""]?["zoom"] ?? "Canvas zoom")
      zoomMenus[0].frame = CGRect(x: left, y: 94, width: 168, height: 28)
    }
    let inspectorTop: CGFloat = count == 0 ? 124 : 90
    if panelsHidden {
      let space = CGRect(x: 0, y: 0, width: max(0, bounds.width - 32), height: 160)
      let size = notice.cell?.cellSize(forBounds: space) ?? space.size
      let width = min(space.width, ceil(size.width) + 4)
      let height = min(space.height, ceil(size.height) + 2)
      let x = notice.alignment == .right ? bounds.width - width - 16 : 16
      notice.frame = CGRect(x: x, y: max(0, bounds.height - height - 12), width: width, height: height)
    } else {
      let mirrored = title.alignment == .right
      inspectorScroll.frame = CGRect(x: bounds.width - 198, y: inspectorTop, width: 198,
                                     height: max(0, bounds.height - inspectorTop - layersHeight))
      let left: CGFloat = 4
      var toolsBottom: CGFloat = 4
      if let chat {
        chat.setFrameOrigin(CGPoint(x: left, y: toolsBottom))
        toolsBottom = chat.frame.maxY
      }
      for button in boardTools.map({ $0.1 }) + [editSpecButton] where !button.isHidden {
        button.frame = CGRect(x: left, y: toolsBottom, width: 172, height: 28)
        toolsBottom += 30
      }
      let paneShift = toolsBottom - 94
      fontFamilyMenu.frame = CGRect(x: left - 3, y: 94 + paneShift, width: 176, height: 26)
      fontFaceLabel.frame = CGRect(x: left + (mirrored ? 100 : 0), y: 126 + paneShift, width: 72, height: 18)
      fontFaceMenu.frame = CGRect(x: left + (mirrored ? -3 : 73), y: 122 + paneShift, width: 102, height: 26)
      var shift = paneShift + (showCase ? 56 : 0)
      linkLabel.frame = CGRect(x: left + (mirrored && showCase ? 84 : 0), y: 98 + shift, width: showCase ? 88 : 172, height: 18)
      linkLabel.toolTip = linkLabel.stringValue
      linkLabel.lineBreakMode = .byTruncatingTail
      sizeIcon.frame = CGRect(x: left + (mirrored ? 62 : 92), y: 98 + shift, width: 18, height: 16)
      lengthFields[sizeField].frame = CGRect(x: left + (mirrored ? 0 : 114), y: 95 + shift, width: 58, height: 22)
      linkField.frame = CGRect(x: left, y: 120 + shift, width: unlink.isHidden ? 170 : 140, height: 24)
      unlink.frame = CGRect(x: left + 143, y: 118 + shift, width: 28, height: 28)
      if showCase {
        var top = 150 + shift
        for (label, menu) in zip(boxLabels, boxMenus) {
          top = layoutInspectorOption(label, menu, x: left, y: top)
        }
        shift = top - 178
      }
      for (i, button) in alignButtons.enumerated() {
        let x = left + CGFloat(i * 24 + (i < 4 ? 0 : 4))
        button.frame = CGRect(x: x, y: 178 + shift, width: 23, height: 24)
      }
      if showCase { shift += 56 }
      caseLabel.frame = CGRect(x: left + (mirrored ? 98 : 0), y: 153 + shift, width: 74, height: 18)
      caseMenu.frame = CGRect(x: left + (mirrored ? -3 : 74), y: 150 + shift, width: 99, height: 26)
      if !resizeMenu.isHidden {
        resizeMenu.frame = CGRect(x: left - 3, y: 178 + shift, width: 176, height: 26)
        shift += 28
      }
      let limit = lengthFields[lineLimit]
      truncationMenu.frame = CGRect(x: left + (mirrored && !limit.isHidden ? 52 : -3), y: 178 + shift,
                                    width: limit.isHidden ? 176 : 121, height: 26)
      limit.frame = CGRect(x: left + (mirrored ? 0 : 122), y: 180 + shift, width: 50, height: 22)
      for (i, button) in (faceButtons + decorationButtons).enumerated() {
        let x = left + (mirrored ? 144 - CGFloat(i) * 31 : CGFloat(i) * 31)
        button.frame = CGRect(x: x, y: 208 + shift, width: 28, height: 28)
      }
      featureMenu.frame = CGRect(x: left + (mirrored ? -3 : 124), y: 209 + shift, width: 51, height: 26)
      for (i, button) in listButtons.enumerated() {
        let x = left + CGFloat((mirrored ? 4 - i : i) * 35)
        button.frame = CGRect(x: x, y: 238 + shift, width: 32, height: 24)
      }
      for (n, i) in spacingFields.enumerated() {
        let x = left + CGFloat((mirrored ? 2 - n : n) * 58)
        spacingIcons[n].frame = CGRect(x: x + (mirrored ? 42 : 0), y: 269 + shift, width: 14, height: 16)
        lengthFields[i].frame = CGRect(x: x + (mirrored ? 0 : 16), y: 266 + shift, width: 40, height: 22)
      }
      heightLabel.frame = CGRect(x: left + (mirrored ? 94 : 0), y: 295 + shift, width: 78, height: 18)
      heightMenu.frame = CGRect(x: left + (mirrored ? -3 : 79), y: 291 + shift, width: 95, height: 26)
      if showCase { shift += 28 }
      for (n, i) in textLengths.enumerated() {
        let x = left + CGFloat((mirrored ? 1 - n : n) * 88)
        textLengthIcons[n].frame = CGRect(x: x + (mirrored ? 68 : 0), y: 295 + shift, width: 16, height: 16)
        lengthFields[i].frame = CGRect(x: x + (mirrored ? 0 : 18), y: 292 + shift, width: 66, height: 22)
      }
      if showCase { shift += 52 }
      if !axisMenu.isHidden {
        let optical = !opticalToggle.isHidden
        let width: CGFloat = optical ? 86 : 112
        axisMenu.frame = CGRect(x: left + (mirrored ? 175 - width : -3), y: 265 + shift, width: width, height: 26)
        lengthFields[axisField].frame = CGRect(x: left + (mirrored ? (optical ? 30 : 4) : width), y: 266 + shift, width: 56, height: 22)
        opticalToggle.frame = CGRect(x: left + (mirrored ? 0 : 144), y: 264 + shift, width: 28, height: 26)
        shift += 28
      }
      if showUnderline {
        underlineLabel.toolTip = underlineLabel.stringValue
        shift = layoutInspectorOption(underlineLabel, underlineMenu, x: left, y: 267 + shift) - 294
      }
      for (i, menu) in lengthModes.enumerated() {
        let y = 294 + shift + CGFloat(i) * 50
        lengthLabels[i].frame = CGRect(x: left, y: y, width: 172, height: 18)
        let rtl = title.alignment == .right
        lengthFields[i].frame = CGRect(x: left + (rtl ? 94 : 0), y: y + 22, width: 78, height: 22)
        menu.frame = CGRect(x: left + (rtl ? -3 : 81), y: y + 21, width: 92, height: 26)
      }
      let skipInkBounds = CGRect(x: 0, y: 0, width: 172, height: 22)
      let skipInkHeight = max(skipInkBounds.height, ceil(skipInk.cell?.cellSize(forBounds: skipInkBounds).height ?? 0))
      skipInk.frame = CGRect(x: left, y: 394 + shift, width: skipInkBounds.width, height: skipInkHeight)
      if showUnderline { shift += skipInkHeight - skipInkBounds.height }
      let colorTop: CGFloat = showUnderline ? 424 : 268
      let rtl = title.alignment == .right
      colorLabel.frame = CGRect(x: left, y: colorTop + shift, width: 172, height: 18)
      colorSwatch.frame = CGRect(x: left + (rtl ? 152 : 0), y: colorTop + shift + 24, width: 18, height: 18)
      colorValue.frame = CGRect(x: left + (rtl ? 34 : (colorSwatch.isHidden ? 0 : 24)), y: colorTop + shift + 23,
                                width: colorSwatch.isHidden ? 136 : 112, height: 22)
      colorHex.frame = colorValue.frame
      colorToggle.frame = CGRect(x: left + (rtl ? 0 : 142), y: colorTop + shift + 19, width: 28, height: 28)
      channelMenu.frame = CGRect(x: left + (rtl ? 29 : -3), y: colorTop + shift + 47, width: 144, height: 26)
      sampleButton.frame = CGRect(x: left + (rtl ? 0 : 144), y: colorTop + shift + 48, width: 26, height: 24)
      for i in channels.indices {
        let x = left + CGFloat(i * 44)
        channelLabels[i].frame = CGRect(x: x, y: colorTop + shift + 74, width: 40, height: 16)
        channels[i].frame = CGRect(x: x, y: colorTop + shift + 91, width: 40, height: 22)
      }
      var vectorBottom = toolsBottom
      for (index, menu) in vectorMenus.prefix(3).enumerated() where !menu.isHidden {
        vectorBottom = layoutInspectorOption(vectorLabels[index], menu, x: left, y: vectorBottom)
      }
      if !vectorSwap.isHidden {
        vectorSwap.frame = CGRect(x: left, y: vectorBottom, width: 172, height: 40)
        vectorBottom = vectorSwap.frame.maxY + 4
      }
      if !vectorRadius.isHidden {
        vectorBottom = layoutInspectorOption(vectorLabels[3], vectorMenus[3], x: left, y: vectorBottom)
        vectorLabels[4].frame = CGRect(x: left, y: vectorBottom, width: 172, height: 18)
        vectorRadius.frame = CGRect(x: left, y: vectorBottom + 20, width: 172, height: 24)
        vectorBottom = vectorRadius.frame.maxY + 4
      }
      let noticeTop: CGFloat = showColor ? colorTop + (channelTarget == nil ? 50 : 118) : (showCase ? 268 : (showLink ? 156 : 98))
      var inspectorBottom = max(noticeTop + shift, vectorBottom)
      if !svgExportButton.isHidden {
        svgExportButton.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 30)
        inspectorBottom = svgExportButton.frame.maxY + 4
      }
      if !imageReplaceButton.isHidden {
        imageReplaceButton.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 30)
        inspectorBottom = imageReplaceButton.frame.maxY + 4
      }
      if !imageCropButton.isHidden {
        imageCropButton.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 30)
        inspectorBottom = imageCropButton.frame.maxY + 4
      }
      if imageCropDraft != nil {
        for i in imageCropFields.indices {
          imageCropLabels[i].frame = CGRect(x: left + (mirrored ? 76 : 0), y: inspectorBottom + 3, width: 96, height: 20)
          imageCropFields[i].frame = CGRect(x: left + (mirrored ? 0 : 104), y: inspectorBottom, width: 68, height: 24)
          inspectorBottom += 28
        }
        for button in [imageCropApply, imageCropCancel] {
          button.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 30)
          inspectorBottom = button.frame.maxY + 4
        }
      }
      if !iconButton.isHidden {
        iconButton.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 30)
        inspectorBottom = iconButton.frame.maxY + 4
        if !iconPicker.isHidden {
          iconPicker.arrange(at: CGPoint(x: left, y: inspectorBottom))
          inspectorBottom = iconPicker.frame.maxY
        }
        photoButton.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 30)
        inspectorBottom = photoButton.frame.maxY + 4
        if !photoPicker.isHidden {
          photoPicker.arrange(at: CGPoint(x: left, y: inspectorBottom))
          inspectorBottom = photoPicker.frame.maxY
        }
      }
      notice.frame = CGRect(x: left, y: inspectorBottom, width: 172, height: 160)
      let bottom = notice.stringValue.isEmpty ? notice.frame.minY : notice.frame.maxY
      inspectorContent.setFrameSize(NSSize(width: 180, height: max(bottom, inspectorScroll.contentSize.height)))
      let clip = inspectorScroll.contentView
      clip.scroll(to: clip.constrainBoundsRect(clip.bounds).origin)
      inspectorScroll.reflectScrolledClipView(clip)
    }
    defer {
      if panes.isEmpty {
        let adjusted = anchored(singlePane, at: 0)
        origin = adjusted.origin
        scale = adjusted.scale
      }
      beforeToggle = nil
      for (index, pane) in (panes.isEmpty ? [singlePane] : panes).enumerated() {
        let percent = Int((pane.scale * 100).rounded())
        let label = percent == 0 ? "<1%" : "\(percent)%"
        if zoomMenus[index].title != label { zoomMenus[index].title = label }
      }
      needsDisplay = true
    }
    if let state, let tree = state.layout {
      layoutSplit(state, tree: tree)
      return
    }
    if let camera = state?.paneCameras?[0] {
      let pane = singlePane.applying(camera)
      origin = pane.origin
      scale = pane.scale
      return
    }
    guard let state, let first = state.rows.first(where: { $0.hidden != true }) else {
      scale = 1
      origin = CGPoint(x: 32, y: 32)
      return
    }
    let frame = state.visibleLayers(in: 0).reduce(first.worldBox) { $0.union($1.worldBox) }
    scale = min(1, max(1, left - 48) / frame.width, max(1, bounds.height - 48) / frame.height)
    if !state.framed {
      // Share the 48-point fit allowance equally so the leftmost
      // layer clears the ruler even when its world X is negative.
      origin = CGPoint(x: max(24 - frame.minX * scale, min(32, left - 24 - frame.maxX * scale)),
                       y: max(24 - frame.minY * scale, min(32, bounds.height - 24 - frame.maxY * scale)))
      return
    }
    origin = CGPoint(x: (left - frame.width * scale) / 2 - frame.minX * scale,
                     y: (bounds.height - frame.height * scale) / 2 - frame.minY * scale)
  }

  private var singlePane: Pane {
    let width = panelsHidden || state?.tour == true ? bounds.width : max(0, bounds.width - 200)
    return Pane(bounds: CGRect(x: 0, y: 0, width: width, height: bounds.height), origin: origin, scale: scale)
  }
  func project(_ box: CGRect) -> CGRect { singlePane.project(box) }

  private struct GuideHit: Equatable {
    let owner: String?
    let index: Int
    let axis: String
  }

  private func editableGuides(in index: Int, state: Snapshot) -> Bool {
    index == (state.activePane ?? 0) && !hiddenGuides.contains(active) &&
      (!state.framed || (state.rows.first?.parts != nil && state.rows.first?.section != true))
  }

  private func guideHit(_ p: CGPoint, in pane: Pane, state: Snapshot) -> GuideHit? {
    var best: GuideHit?
    var distance = CGFloat.infinity
    func scan(_ guides: [CanvasGuide]?, _ owner: Layer?) {
      let area = owner.map { pane.project($0.box) } ?? pane.bounds
      let origin = owner == nil ? pane.origin : area.origin
      for (index, guide) in (guides ?? []).enumerated() where guide.axis == "x" || guide.axis == "y" {
        let vertical = guide.axis == "x"
        let offset = (vertical ? p.x - origin.x : p.y - origin.y) - guide.position * pane.scale
        let across = vertical ? max(0, area.minY - p.y, p.y - area.maxY) : max(0, area.minX - p.x, p.x - area.maxX)
        let d = hypot(offset, across)
        if d <= 5 && d < distance {
          best = GuideHit(owner: owner?.id, index: index, axis: guide.axis)
          distance = d
        }
      }
    }
    scan(state.guides, nil)
    if let frame = state.rows.first, frame.parts != nil, frame.hidden != true { scan(frame.guides, frame) }
    return best
  }

  private func drawGuides(_ guides: [CanvasGuide]?, index: Int, in pane: Pane, owner: Layer?, delta: CGPoint) {
    guard let guides, !guides.isEmpty else { return }
    let area = owner.map { pane.project($0.box) } ?? pane.bounds.offsetBy(dx: -delta.x, dy: -delta.y)
    let origin = owner == nil ? pane.origin : area.origin
    let normal = NSColor(srgbRed: 217/255, green: 74/255, blue: 51/255, alpha: 0.78)
    let hot = NSColor(srgbRed: 245/255, green: 102/255, blue: 66/255, alpha: 1)
    for (slot, guide) in guides.enumerated() {
      if let drag = guideDrag, drag.index == index, drag.position != nil,
         let source = drag.source, source.owner == owner?.id, source.index == slot { continue }
      let highlighted = index == (state?.activePane ?? 0) && hoveredGuide?.owner == owner?.id && hoveredGuide?.index == slot
      let selected = index == (state?.activePane ?? 0) && selectedGuide?.owner == owner?.id && selectedGuide?.index == slot
      (selected ? NSColor(srgbRed: 26/255, green: 115/255, blue: 242/255, alpha: 1) : highlighted ? hot : normal).setStroke()
      let offset = guide.position * pane.scale
      guard offset.isFinite else { continue }
      let path = NSBezierPath()
      if guide.axis == "x" {
        let x = origin.x + offset
        path.move(to: CGPoint(x: x, y: area.minY))
        path.line(to: CGPoint(x: x, y: area.maxY))
      } else if guide.axis == "y" {
        let y = origin.y + offset
        path.move(to: CGPoint(x: area.minX, y: y))
        path.line(to: CGPoint(x: area.maxX, y: y))
      }
      path.stroke()
    }
  }

  private var rulersVisible: Bool { state?.tour == false && !hiddenRulers.contains(active) }

  private func drawGuidePositions(in pane: Pane, delta: CGPoint, state: Snapshot) {
    let area = pane.bounds.offsetBy(dx: -delta.x, dy: -delta.y)
    let attributes: [NSAttributedString.Key: Any] = [
      .font: NSFont.systemFont(ofSize: 10), .foregroundColor: NSColor(srgbRed: 242/255, green: 72/255, blue: 34/255, alpha: 1)
    ]
    func label(_ axis: String, _ position: CGFloat, _ owner: Layer?) {
      let origin = owner.map { pane.project($0.box).origin } ?? pane.origin
      let x = axis == "x"
      let at = (x ? origin.x : origin.y) + position * pane.scale
      guard at.isFinite, at >= (x ? area.minX : area.minY) + 20, at <= (x ? area.maxX : area.maxY) else { return }
      let rounded = floor(position * 100 + 0.5) / 100
      let text = (rounded == floor(rounded) ? String(format: "%.0f", Double(rounded)) : String(Double(rounded))) as NSString
      NSGraphicsContext.saveGraphicsState()
      let context = NSGraphicsContext.current?.cgContext
      if x {
        context?.translateBy(x: at - text.size(withAttributes: attributes).width / 2, y: area.minY + 3)
      } else {
        context?.translateBy(x: area.minX + 6, y: at - 2)
        context?.rotate(by: -.pi / 2)
      }
      text.draw(at: .zero, withAttributes: attributes)
      NSGraphicsContext.restoreGraphicsState()
    }
    if let drag = guideDrag, let position = drag.position {
      label(drag.axis, position, drag.owner)
      return
    }
    func mark(_ hit: GuideHit?) {
      guard let hit else { return }
      let frame = hit.owner == nil ? nil : state.rows.first
      guard frame?.id == hit.owner, let guides = frame == nil ? state.guides : frame?.guides,
            guides.indices.contains(hit.index) else { return }
      label(hit.axis, guides[hit.index].position, frame)
    }
    mark(selectedGuide)
    if hoveredGuide != selectedGuide { mark(hoveredGuide) }
  }

  // Core labels/selection.ts uses layer units for the text and screen
  // points for the gap, font and background, independent of zoom.
  private func sizeText(_ size: CGSize) -> String {
    func number(_ value: CGFloat) -> String {
      let rounded = floor(value * 100 + 0.5) / 100
      return rounded == floor(rounded) ? String(format: "%.0f", Double(rounded)) : String(Double(rounded))
    }
    return number(size.width) + " × " + number(size.height)
  }

  private static let selectionColor = NSColor(srgbRed: 59/255, green: 130/255, blue: 245/255, alpha: 1)

  private func drawLetterPath(_ path: Layer.LetterPath, placement: CGAffineTransform, in pane: Pane) {
    guard let context = NSGraphicsContext.current?.cgContext, let first = path.points.first else { return }
    context.saveGState()
    defer { context.restoreGState() }
    context.translateBy(x: pane.origin.x, y: pane.origin.y)
    context.scaleBy(x: pane.scale, y: pane.scale)
    context.concatenate(placement)
    let unit = 1 / pane.scale
    let box = CGRect(x: path.box.x, y: path.box.y, width: path.box.width, height: path.box.height)
    context.setLineWidth(unit)
    context.saveGState()
    context.setAlpha(0.6)
    context.setLineDash(phase: 0, lengths: [4 * unit, 4 * unit])
    context.stroke(box)
    context.restoreGState()
    context.beginPath()
    context.move(to: CGPoint(x: first.x, y: first.y))
    for p in path.points.dropFirst() { context.addLine(to: CGPoint(x: p.x, y: p.y)) }
    if path.closed { context.closePath() }
    let arm = 6 * unit
    context.move(to: CGPoint(x: box.midX - arm, y: box.midY))
    context.addLine(to: CGPoint(x: box.midX + arm, y: box.midY))
    context.move(to: CGPoint(x: box.midX, y: box.midY - arm))
    context.addLine(to: CGPoint(x: box.midX, y: box.midY + arm))
    context.strokePath()
    let marker = CGRect(x: path.start.x - arm / 2, y: path.start.y - arm / 2, width: arm, height: arm)
    context.setFillColor(NSColor.white.cgColor)
    context.fill(marker)
    context.stroke(marker)
  }

  private func drawSizeLabel(_ box: CGRect, layer: Layer?, in pane: Pane, delta: CGPoint) {
    let projected = pane.project(box)
    guard max(projected.width, projected.height) >= 10 else { return }
    let text = sizeText(box.size) as NSString
    let font = NSFont.systemFont(ofSize: 10)
    let attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.white]
    let width = text.size(withAttributes: attributes).width + 12
    var at = CGPoint(x: projected.midX, y: projected.maxY)
    var angle: CGFloat = 0
    let anchor = layer.flatMap { previewBox($0.id)?.sizeAnchor ?? $0.sizeAnchor }
    if let anchor, anchor.count == 3 {
      at = CGPoint(x: projected.minX + anchor[0] * pane.scale, y: projected.minY + anchor[1] * pane.scale)
      angle = anchor[2] * .pi / 180
    }
    // Match labelScreenMatrix. Only an upright label snaps to whole points.
    if layer != nil && abs(sin(angle)) < 1e-9 {
      at.x = floor(at.x + delta.x + 0.5) - delta.x
      at.y = floor(at.y + delta.y + 0.5) - delta.y
    }
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    guard let context = NSGraphicsContext.current?.cgContext else { return }
    context.translateBy(x: at.x, y: at.y)
    context.rotate(by: angle)
    let pill = CGRect(x: -width / 2, y: 6, width: width, height: 18)
    Self.selectionColor.setFill()
    NSBezierPath(roundedRect: pill, xRadius: 4, yRadius: 4).fill()
    text.draw(at: CGPoint(x: pill.minX + 6, y: pill.minY + 13 - font.ascender), withAttributes: attributes)
  }

  private func drawRulers(in pane: Pane, delta: CGPoint, selection: CGRect) {
    let raw = 100 / pane.scale
    let magnitude = pow(10.0, floor(log10(Double(raw))))
    let step = CGFloat(magnitude * ([1.0, 2, 5, 10].first { Double(raw) <= $0 * magnitude } ?? 10))
    let spacing = step * pane.scale / 5
    let area = pane.bounds
    let panel = NSColor.windowBackgroundColor.withAlphaComponent(1)
    let attributes: [NSAttributedString.Key: Any] = [
      .font: NSFont.systemFont(ofSize: 10), .foregroundColor: NSColor.secondaryLabelColor
    ]
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current?.cgContext.translateBy(x: area.minX - delta.x, y: area.minY - delta.y)
    panel.setFill()
    CGRect(x: 0, y: 0, width: area.width, height: 20).fill()
    CGRect(x: 0, y: 0, width: 20, height: area.height).fill()
    NSColor.separatorColor.setFill()
    CGRect(x: 0, y: 19, width: area.width, height: 1).fill()
    CGRect(x: 19, y: 0, width: 1, height: area.height).fill()
    for vertical in [false, true] {
      let extent = vertical ? area.height : area.width
      let offset = vertical ? pane.origin.y + delta.y - area.minY : pane.origin.x + delta.x - area.minX
      let marked = vertical ? [selection.minY, selection.maxY] : [selection.minX, selection.maxX]
      let start = ceil((20 - offset) / spacing)
      for i in 0...Int(ceil(extent / spacing)) {
        let index = start + CGFloat(i)
        let at = index * spacing + offset
        guard at >= 20 && at <= extent else { continue }
        let major = index.truncatingRemainder(dividingBy: 5) == 0
        let size: CGFloat = major ? 10 : 5
        NSColor.secondaryLabelColor.setFill()
        let tick = vertical ? CGRect(x: 20 - size, y: floor(at), width: size, height: 1)
                            : CGRect(x: floor(at), y: 20 - size, width: 1, height: size)
        tick.fill()
        guard major, selection.isNull || !marked.contains(where: { abs($0 * pane.scale + offset - at) < 30 })
          else { continue }
        let label = String(format: "%.0f", Double(floor(index * step / 5 + 0.5))) as NSString
        NSGraphicsContext.saveGraphicsState()
        let context = NSGraphicsContext.current?.cgContext
        if vertical {
          context?.translateBy(x: 4, y: at - 2)
          context?.rotate(by: -.pi / 2)
        } else {
          context?.translateBy(x: at + 2, y: 4)
        }
        label.draw(at: .zero, withAttributes: attributes)
        NSGraphicsContext.restoreGraphicsState()
      }
      guard !selection.isNull else { continue }
      let values = vertical ? [selection.minY, selection.maxY] : [selection.minX, selection.maxX]
      let edges = values.map { $0 * pane.scale + offset }
      guard edges[1] >= 20 && edges[0] <= extent else { continue }
      let near = max(20, edges[0]), far = min(extent, edges[1])
      let blue = NSColor(srgbRed: 40/255, green: 93/255, blue: 246/255, alpha: 1)
      blue.withAlphaComponent(0.3).setFill()
      let band = vertical ? CGRect(x: 0, y: near, width: 20, height: far - near)
                          : CGRect(x: near, y: 0, width: far - near, height: 20)
      band.fill()
      var text = attributes
      text[.foregroundColor] = NSColor.white
      let labels = values.map { value -> NSString in
        let n = floor(value * 1000 + 0.5) / 1000
        return (n == floor(n) ? String(format: "%.0f", Double(n)) : String(Double(n))) as NSString
      }
      let widths = labels.map { $0.size(withAttributes: text).width + 6 }
      let separation = (widths[0] + widths[1]) / 2 + 2
      let gap = max(0, separation - (edges[1] - near))
      let first = max(20 + widths[0] / 2, near - gap / 2)
      for (i, at) in [first, max(first + separation, edges[1] + gap / 2)].enumerated() where at <= extent {
        NSGraphicsContext.saveGraphicsState()
        let context = NSGraphicsContext.current?.cgContext
        context?.translateBy(x: vertical ? 10 : at, y: vertical ? at : 10)
        if vertical { context?.rotate(by: -.pi / 2) }
        let box = CGRect(x: -widths[i] / 2, y: -7, width: widths[i], height: 14)
        blue.setFill()
        NSBezierPath(roundedRect: box, xRadius: 2, yRadius: 2).fill()
        labels[i].draw(at: CGPoint(x: box.minX + 3, y: -6), withAttributes: text)
        NSGraphicsContext.restoreGraphicsState()
      }
    }
    panel.setFill()
    CGRect(x: 0, y: 0, width: 19, height: 19).fill()
    NSGraphicsContext.restoreGraphicsState()
  }

  // Use one nonzero-winding fill so crossings have the same alpha as
  // the lines. Round in device pixels, including any live pan offset.
  private func drawGrid(in pane: Pane, page: PagePaint, delta: CGPoint) {
    guard let ratio = window?.backingScaleFactor, pane.scale * ratio >= 8 else { return }
    let step = pane.scale * ratio
    let area = pane.bounds.offsetBy(dx: -delta.x, dy: -delta.y)
    let lines = CGMutablePath()
    func positions(_ offset: CGFloat, _ length: CGFloat, _ append: (CGFloat) -> Void) {
      var pixel = (offset * ratio).truncatingRemainder(dividingBy: step) - step
      while pixel < length * ratio {
        append(floor(pixel + 0.5) / ratio)
        pixel += step
      }
    }
    positions(pane.origin.x - area.minX, area.width) { x in
      lines.addRect(CGRect(x: area.minX + x, y: area.minY, width: 1 / ratio, height: area.height))
    }
    positions(pane.origin.y - area.minY, area.height) { y in
      lines.addRect(CGRect(x: area.minX, y: area.minY + y, width: area.width, height: 1 / ratio))
    }
    let dark = 0.2126 * page.r + 0.7152 * page.g + 0.0722 * page.b < 0.5
    NSColor(white: dark ? 1 : 0, alpha: dark ? 0.142 : 0.053).setFill()
    guard let context = NSGraphicsContext.current?.cgContext else { return }
    context.addPath(lines)
    context.fillPath()
  }

  private func drawRoomCursors(in pane: Pane, page: String) {
    for peer in room?.peers ?? [] {
      guard peer.presence.pageId == page, let cursor = peer.presence.cursor else { continue }
      let x = pane.origin.x + cursor.x * pane.scale
      let y = pane.origin.y + cursor.y * pane.scale
      guard pane.bounds.contains(CGPoint(x: x, y: y)) else { continue }
      let pointer = NSBezierPath()
      pointer.move(to: CGPoint(x: x, y: y))
      pointer.line(to: CGPoint(x: x + 3, y: y + 16))
      pointer.line(to: CGPoint(x: x + 7, y: y + 10))
      pointer.line(to: CGPoint(x: x + 14, y: y + 8))
      pointer.close()
      peer.tint.setFill()
      pointer.fill()
      NSColor.white.setStroke()
      pointer.stroke()
      let attrs: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: 11, weight: .medium), .foregroundColor: NSColor.white
      ]
      let name = NSAttributedString(string: peer.presence.name, attributes: attrs)
      let width = min(pane.bounds.width, ceil(name.size().width) + 10)
      let tag = CGRect(x: min(x + 10, pane.bounds.maxX - width), y: min(y + 13, pane.bounds.maxY - 19),
                       width: width, height: 19)
      NSBezierPath(roundedRect: tag, xRadius: 4, yRadius: 4).fill()
      name.draw(in: tag.insetBy(dx: 5, dy: 2))
    }
  }

  private struct RoomPin {
    let thread: RoomComment
    let frame: CGRect
    let selected: Bool

    var path: CGPath {
      let path = CGMutablePath()
      path.move(to: CGPoint(x: frame.minX, y: frame.maxY))
      path.addArc(tangent1End: frame.origin, tangent2End: CGPoint(x: frame.maxX, y: frame.minY), radius: 16)
      path.addArc(tangent1End: CGPoint(x: frame.maxX, y: frame.minY),
                  tangent2End: CGPoint(x: frame.maxX, y: frame.maxY), radius: 16)
      path.addArc(tangent1End: CGPoint(x: frame.maxX, y: frame.maxY),
                  tangent2End: CGPoint(x: frame.minX, y: frame.maxY), radius: 16)
      path.closeSubpath()
      return path
    }
  }

  private struct RoomCount {
    let page: String
    let ids: Set<String>
    let frame: CGRect

    func numeral(avoiding selected: RoomPin?) -> (text: NSAttributedString, frame: CGRect) {
      // The open pin can cover the mean. Move the numeral to the free rim.
      var offset: CGFloat = 0
      if let selected, selected.frame.intersects(frame.insetBy(dx: 20, dy: 24)) {
        offset = selected.frame.midY < frame.midY ? 24 : -24
      }
      let text = NSAttributedString(string: String(ids.count), attributes: [
        .font: NSFont.systemFont(ofSize: offset == 0 ? 14 : 12, weight: .medium), .foregroundColor: NSColor.labelColor
      ])
      let size = text.size()
      let origin = CGPoint(x: frame.midX - size.width / 2, y: frame.midY + offset - size.height / 2)
      return (text, CGRect(origin: origin, size: size))
    }
  }

  private func roomPins(in pane: Pane, index: Int, page: String, pan: CGPoint) -> (pins: [RoomPin], counts: [RoomCount]) {
    guard !hideRoomComments else { return ([], []) }
    let threads = roomComments(on: page)
    guard !threads.isEmpty else { return ([], []) }
    let selected = selectedRoomPin.flatMap { pin -> Int? in
      guard pin.tab == active, pin.room == room?.id, pin.pane == index, pin.page == page else { return nil }
      return threads.firstIndex { $0.id == pin.thread }
    }
    // Group before clipping or translating. Pan can reveal part of a count
    // even when all its original pins are outside the pane.
    let centers = threads.map { CGPoint(x: $0.x * pane.scale + 16, y: $0.y * pane.scale - 16) }
    func frame(_ center: CGPoint, size: CGFloat) -> CGRect {
      CGRect(x: pane.origin.x + pan.x + center.x - size / 2, y: pane.origin.y + pan.y + center.y - size / 2,
             width: size, height: size)
    }
    let clusters = RoomPinCluster.clusters(centers, excluding: selected)
    let grouped = Set(clusters.flatMap(\.members))
    let counts = clusters.compactMap { cluster -> RoomCount? in
      let box = frame(cluster.center, size: 64)
      guard pane.bounds.intersects(box) else { return nil }
      return RoomCount(page: page, ids: Set(cluster.members.map { threads[$0].id }), frame: box)
    }
    // Cluster the resting tips. A captured pin can pass over another pin
    // without becoming a count or disappearing behind it during the drag.
    var moving: RoomPin?
    var pins = threads.indices.compactMap { i -> RoomPin? in
      guard !grouped.contains(i) else { return nil }
      if let press = roomPinPress, press.pin.pane == index, press.pin.thread == threads[i].id,
         let at = press.preview {
        let box = frame(CGPoint(x: at.x * pane.scale + 16, y: at.y * pane.scale - 16), size: 32)
        moving = RoomPin(thread: threads[i], frame: box, selected: i == selected)
        return nil
      }
      let box = frame(centers[i], size: 32)
      guard pane.bounds.intersects(box) else { return nil }
      return RoomPin(thread: threads[i], frame: box, selected: i == selected)
    }
    if let moving { pins.append(moving) }
    return (pins, counts)
  }

  private func drawRoomPins(in pane: Pane, index: Int, page: String, pan: CGPoint) {
    let (pins, counts) = roomPins(in: pane, index: index, page: page, pan: pan)
    guard !pins.isEmpty || !counts.isEmpty, let context = NSGraphicsContext.current?.cgContext else { return }
    context.saveGState()
    context.translateBy(x: -pan.x, y: -pan.y)
    context.clip(to: pane.bounds)
    func drawBubble(_ path: CGPath, selected: Bool) {
      context.saveGState()
      context.setShadow(offset: CGSize(width: 0, height: -1), blur: 3,
                        color: NSColor.black.withAlphaComponent(0.28).cgColor)
      context.setFillColor(NSColor.windowBackgroundColor.cgColor)
      context.addPath(path)
      context.fillPath()
      context.restoreGState()
      context.setStrokeColor((selected ? NSColor.controlAccentColor : NSColor.separatorColor).cgColor)
      context.setLineWidth(selected ? 3 : 1)
      context.addPath(path)
      context.strokePath()
    }

    // Nearby count backgrounds can overlap. Keep all numerals above them.
    for count in counts {
      drawBubble(CGPath(ellipseIn: count.frame, transform: nil), selected: false)
    }
    let selected = pins.first(where: \.selected)
    for count in counts {
      let label = count.numeral(avoiding: selected)
      label.text.draw(at: label.frame.origin)
    }

    for pin in pins {
      let box = pin.frame
      drawBubble(pin.path, selected: pin.selected)
      let thread = pin.thread
      let rgb = thread.fill
      let gray = 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b
      let fill = thread.resolved ? NSColor(srgbRed: gray, green: gray, blue: gray, alpha: 1)
        : NSColor(srgbRed: rgb.r, green: rgb.g, blue: rgb.b, alpha: 1)
      fill.setFill()
      NSBezierPath(ovalIn: box.insetBy(dx: 4, dy: 4)).fill()
      let initials = thread.author.split(whereSeparator: \.isWhitespace).prefix(2)
        .compactMap(\.first).map(String.init).joined().uppercased()
      let text = NSAttributedString(string: initials.isEmpty ? "?" : initials, attributes: [
        .font: NSFont.systemFont(ofSize: 10, weight: .semibold), .foregroundColor: NSColor.white
      ])
      let size = text.size()
      text.draw(at: CGPoint(x: box.midX - size.width / 2, y: box.midY - size.height / 2))
    }
    context.restoreGState()
  }

  override func draw(_ dirtyRect: NSRect) {
    guard let state else {
      // Match the Forma canvas behind the Home footer.
      let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
      let canvas = dark ? NSColor(srgbRed: 30/255, green: 30/255, blue: 30/255, alpha: 1)
                        : NSColor(srgbRed: 243/255, green: 244/255, blue: 246/255, alpha: 1)
      canvas.setFill()
      bounds.fill()
      return
    }
    NSColor.windowBackgroundColor.setFill()
    bounds.fill()
    if !panes.isEmpty {
      NSColor.separatorColor.setFill()
      for d in dividers { d.bar.fill() }
      NSColor.controlAccentColor.setFill()
      let active = panes[state.activePane ?? 0].bounds
      CGRect(x: active.minX, y: active.minY - 2, width: active.width, height: 2).fill()
    }
    for i in overviewFits.keys where i >= max(1, panes.count) { resetOverview(i) }
    let moving = Set(movable)
    func displayedBox(_ row: Layer, in index: Int) -> CGRect {
      if let box = previewBox(row.id) { return CGRect(origin: row.box.origin, size: box.size) }
      guard index == movePane, let preview, let target = moveTarget, moving.contains(row.id) else { return row.box }
      return row.box.offsetBy(dx: preview.minX - target.x, dy: preview.minY - target.y)
    }
    for (index, pane) in (panes.isEmpty ? [singlePane] : panes).enumerated() {
      NSGraphicsContext.saveGraphicsState()
      NSBezierPath(rect: pane.bounds).addClip()
      (state.panePages?[index].pageColor ?? state.pageColor).background(state.colorSpace).setFill()
      let delta = displayedPan(in: index)
      NSGraphicsContext.current?.cgContext.translateBy(x: delta.x, y: delta.y)
      let boxDrag = marquee?.index == index ? marquee : nil
      let selection = Set(boxDrag?.ids ?? state.paneSelections?[index] ?? state.selection)
      var rows = state.visibleLayers(in: index)
      // Reuse the source raster at the top of the stack, including in the document-profile compositor.
      let originalCount = rows.count
      let copying = duplicating && index == movePane
      if copying, let moveTarget { rows.append(moveTarget) }
      func raster(_ id: String) -> (NSImage, CGPoint)? {
        if index == movePane, let draft = nestedMoveRaster, draft.id == id { return draft.picture }
        return picture(id)
      }
      func position(_ slot: Int, _ row: Layer) -> CGRect? {
        guard let (image, offset) = raster(row.id) else { return nil }
        let box = copying && slot < originalCount ? row.box : displayedBox(row, in: index)
        let raster = CGRect(origin: CGPoint(x: box.minX + offset.x, y: box.minY + offset.y), size: image.size)
        return pane.visibleRaster(raster, delta: delta)
      }
      if !composite(rows, profile: state.colorSpace, page: state.panePages?[index].pageColor ?? state.pageColor,
                    imageFor: raster, target: position) {
        pane.bounds.offsetBy(dx: -delta.x, dy: -delta.y).fill()
        for (slot, row) in rows.enumerated() {
          guard let box = position(slot, row) else { continue }
          raster(row.id)?.0.draw(in: box, from: .zero, operation: .sourceOver, fraction: 1,
                                  respectFlipped: true, hints: nil)
        }
      }
      if !state.tour && !hiddenGrids.contains(active) {
        drawGrid(in: pane, page: state.panePages?[index].pageColor ?? state.pageColor, delta: delta)
      }
      if index == (state.activePane ?? 0), let row = state.selected, let selectedText = decorationPicture?.selection ?? markedPreview?.selection ?? rangeLink?.selection ?? styleRange ?? selectedText,
         selectedText.axes.count == 6, let context = NSGraphicsContext.current?.cgContext {
        let axes = selectedText.axes
        context.saveGState()
        context.translateBy(x: pane.origin.x, y: pane.origin.y)
        context.scaleBy(x: pane.scale, y: pane.scale)
        context.concatenate(CGAffineTransform(a: axes[0], b: axes[1], c: axes[2], d: axes[3],
                                              tx: row.x + axes[4], ty: row.y + axes[5]))
        context.setFillColor(Self.selectionColor.withAlphaComponent(0.3).cgColor)
        if !caretHidden, let caret = selectedText.caret, pane.scale > 0 {
          let width = 1 / pane.scale
          context.setFillColor(Self.selectionColor.cgColor)
          context.fill(CGRect(x: caret.x - width / 2, y: caret.y0, width: width, height: caret.y1 - caret.y0))
        }
        if !caretHidden, let segment = selectedText.pathCaret, pane.scale > 0 {
          context.setStrokeColor(Self.selectionColor.cgColor)
          context.setLineWidth(1.5 / pane.scale)
          context.beginPath()
          context.move(to: CGPoint(x: segment.from.x, y: segment.from.y))
          context.addLine(to: CGPoint(x: segment.to.x, y: segment.to.y))
          context.strokePath()
        }
        for quad in selectedText.pathQuads ?? [] where quad.count == 4 {
          context.beginPath()
          context.addLines(between: quad.map { CGPoint(x: $0.x, y: $0.y) })
          context.fillPath()
        }
        for box in selectedText.rects {
          context.fill(CGRect(x: box.x, y: box.y, width: box.width, height: box.height))
        }
        context.restoreGState()
      }
      var sizeLayer: Layer?
      let resize = resizeDraft.flatMap { $0.index == index ? $0 : nil }
      var selectedBounds = CGRect.null
      let page = state.panePages?[index].page ?? state.page
      var peerBorders: [String: [NSColor]] = [:]
      for peer in room?.peers ?? [] where !state.tour && peer.presence.pageId == page && peer.presence.cursor != nil {
        for id in Set(peer.presence.selection ?? []) {
          peerBorders[id, default: []].append(peer.tint.withAlphaComponent(0.6))
        }
      }
      for row in state.visibleLayers(in: index) {
        let targets = row.selectionRows
        for row in targets where row.hidden != true {
          let highlighted = hover?.index == index && hover?.id == row.id
          let local = highlighted || selection.contains(row.id)
          guard local || peerBorders[row.id] != nil else { continue }
          let box = resize.flatMap { $0.layer.id == row.id ? $0.box : nil } ?? displayedBox(row, in: index)
          let axes = previewBox(row.id)?.axes
          let placement = row.transform(at: box.origin, using: axes)
          let border = NSBezierPath()
          for corner in [CGPoint.zero, CGPoint(x: box.width, y: 0), CGPoint(x: box.width, y: box.height),
                         CGPoint(x: 0, y: box.height)] {
            let world = corner.applying(placement)
            let point = pane.project(CGRect(origin: world, size: .zero)).origin
            if border.isEmpty { border.move(to: point) } else { border.line(to: point) }
          }
          border.close()
          if let colors = peerBorders[row.id] {
            border.lineWidth = 1.5
            for color in colors {
              color.setStroke()
              border.stroke()
            }
          }
          guard local else { continue }
          if selection.contains(row.id) {
            if selection.count == 1 { sizeLayer = row }
            selectedBounds = selectedBounds.union(CGRect(origin: .zero, size: box.size).applying(placement))
          }
          Self.selectionColor.setStroke()
          if selection.count == 1, selection.contains(row.id), let path = row.letterPath {
            drawLetterPath(path, placement: placement, in: pane)
            continue
          }
          let stroke: CGFloat = highlighted && row.section == true && !selection.contains(row.id) ? 2 : 1
          if (highlighted || row.outline?.type == "LINE"), let path = row.hoverPath,
             let context = NSGraphicsContext.current?.cgContext {
            context.saveGState()
            context.translateBy(x: pane.origin.x, y: pane.origin.y)
            context.scaleBy(x: pane.scale, y: pane.scale)
            context.concatenate(placement)
            context.addPath(path)
            context.setLineWidth(stroke / pane.scale)
            context.strokePath()
            context.restoreGState()
            continue
          }
          border.lineWidth = stroke
          border.stroke()
        }
      }
      if !state.tour && boxDrag == nil {
        if let sizeLayer {
          let box = resize?.box ?? displayedBox(sizeLayer, in: index)
          drawSizeLabel(box, layer: resize == nil ? sizeLayer : nil, in: pane, delta: delta)
          let projected = pane.project(box)
          if sizeLayer.resizable == true, index == (state.activePane ?? 0),
             start == nil || resize != nil, max(projected.width, projected.height) >= 10 {
            for handle in ResizeHandle.all {
              let center = handle.center(in: projected)
              let marker = CGRect(x: center.x - 4, y: center.y - 4, width: 8, height: 8)
              Self.selectionColor.setFill()
              marker.fill()
              NSColor.white.setFill()
              marker.insetBy(dx: 1, dy: 1).fill()
            }
          }
        } else if selection.count > 1 {
          // The label includes hidden members, but outlines and rulers do not.
          var group = CGRect.null
          var remaining = selection
          for root in state.panePages?[index].rows ?? state.rows {
            for member in root.selectionRows where remaining.remove(member.id) != nil {
              let origin = displayedBox(member, in: index).origin
              group = group.union(member.localBox.applying(member.transform(at: origin)))
            }
            if remaining.isEmpty { break }
          }
          if remaining.isEmpty { drawSizeLabel(group, layer: nil, in: pane, delta: delta) }
        }
      }
      let zoomRect = toolZoom?.index == index ? toolZoom?.box : nil
      if let vector = (penDraft ?? pencilDraft), vector.index == index {
        drawVectorDraft(vector)
      } else if index == (state.activePane ?? 0), let path = state.openVectorPath, path.id == pathEdit {
        drawOpenVectorPath(path, pane: pane)
      }
      let draft = shapeDraft.flatMap { $0.index == index ? $0 : nil }
      if let draft, let rotation = draft.geometry.rotation, draft.box.width > 0 {
        let angle = rotation * .pi / 180
        let projected = draft.pane.project(draft.box)
        let line = NSBezierPath()
        line.move(to: projected.origin)
        line.line(to: CGPoint(x: projected.minX + projected.width * cos(angle),
                              y: projected.minY + projected.width * sin(angle)))
        Self.selectionColor.setStroke()
        line.lineWidth = 1
        line.stroke()
      } else if let draft, let parent = draft.parent, !draft.box.isEmpty {
        var transform = parent.transform.concatenating(CGAffineTransform(scaleX: draft.pane.scale, y: draft.pane.scale))
          .concatenating(CGAffineTransform(translationX: draft.pane.origin.x, y: draft.pane.origin.y))
        let border = NSBezierPath(cgPath: CGPath(rect: draft.box, transform: &transform))
        Self.selectionColor.withAlphaComponent(0.08).setFill()
        border.fill()
        Self.selectionColor.setStroke()
        border.lineWidth = 1
        border.stroke()
      } else if let rect = draft.map({ $0.pane.project($0.box) }) ?? zoomRect ?? boxDrag?.rect, !rect.isEmpty {
        let border: NSBezierPath
        switch draft?.shape {
        case .polygon, .star:
          let star = draft?.shape == .star
          NSColor(srgbRed: 217.0 / 255, green: 217.0 / 255, blue: 217.0 / 255, alpha: 1).setFill()
          border = NSBezierPath(cgPath: polygonalPath(in: rect, pointCount: star ? 5 : 3,
                                                    innerRadius: star ? (3 - sqrt(CGFloat(5))) / 2 : nil))
        case .ellipse:
          Self.selectionColor.withAlphaComponent(0.08).setFill()
          border = NSBezierPath(ovalIn: rect)
        default:
          (draft?.shape == .frame || draft?.shape == .section ? NSColor.white : Self.selectionColor.withAlphaComponent(0.08)).setFill()
          border = NSBezierPath(rect: rect)
        }
        border.fill()
        Self.selectionColor.setStroke()
        border.lineWidth = 1
        border.stroke()
      }
      if !state.tour && !hiddenGuides.contains(active) {
        let page = state.panePages?[index]
        drawGuides(page?.guides ?? state.guides, index: index, in: pane, owner: nil, delta: delta)
        if let frame = (page?.rows ?? state.rows).first, frame.parts != nil, frame.hidden != true {
          drawGuides(frame.guides, index: index, in: pane, owner: frame, delta: delta)
        }
      }
      if index == movePane && !snapLines.isEmpty {
        NSColor(srgbRed: 1, green: 0, blue: 143/255, alpha: 1).setStroke()
        for guide in snapLines {
          let line = NSBezierPath()
          if guide.axis == "x" {
            let x = pane.origin.x + guide.position * pane.scale
            line.move(to: CGPoint(x: x, y: pane.origin.y + guide.from * pane.scale))
            line.line(to: CGPoint(x: x, y: pane.origin.y + guide.to * pane.scale))
          } else {
            let y = pane.origin.y + guide.position * pane.scale
            line.move(to: CGPoint(x: pane.origin.x + guide.from * pane.scale, y: y))
            line.line(to: CGPoint(x: pane.origin.x + guide.to * pane.scale, y: y))
          }
          line.stroke()
        }
      }
      if let drag = guideDrag, drag.index == index, let position = drag.position {
        NSColor(srgbRed: 26/255, green: 115/255, blue: 242/255, alpha: 1).setStroke()
        let area = drag.owner.map { pane.project($0.box) }
        let origin = area?.origin ?? pane.origin
        func line(in bounds: CGRect, dashed: Bool) {
          let path = NSBezierPath()
          if dashed { path.setLineDash([3, 4], count: 2, phase: 0) }
          if drag.axis == "x" {
            let x = origin.x + position * pane.scale
            path.move(to: CGPoint(x: x, y: bounds.minY))
            path.line(to: CGPoint(x: x, y: bounds.maxY))
          } else {
            let y = origin.y + position * pane.scale
            path.move(to: CGPoint(x: bounds.minX, y: y))
            path.line(to: CGPoint(x: bounds.maxX, y: y))
          }
          path.stroke()
        }
        if let area { line(in: area, dashed: false) }
        line(in: pane.bounds, dashed: area != nil)
      }
      if !state.tour, index == (state.activePane ?? 0), page == state.page,
         let preview = engine?.agent.state?.preview(on: state) {
        preview.draw(rows: rows, origin: pane.origin, scale: pane.scale)
      }
      if !state.tour { drawRoomPins(in: pane, index: index, page: page, pan: delta) }
      if rulersVisible {
        drawRulers(in: pane, delta: delta, selection: selectedBounds)
        if index == (state.activePane ?? 0), !hiddenGuides.contains(active) {
          drawGuidePositions(in: pane, delta: delta, state: state)
        }
      }
      drawRoomCursors(in: pane, page: page)
      NSGraphicsContext.restoreGraphicsState()
      if let view = overview(pane, index, state) { drawOverview(view, index, state) }
    }
    if panelsHidden || state.tour {
      // Both the button bezel and label are translucent over the drawing.
      NSColor.windowBackgroundColor.withAlphaComponent(1).setFill()
      if !restorePanels.isHidden {
        NSBezierPath(roundedRect: restorePanels.frame, xRadius: 6, yRadius: 6).fill()
      }
      if !notice.stringValue.isEmpty {
        NSBezierPath(roundedRect: notice.frame.insetBy(dx: -6, dy: -4), xRadius: 6, yRadius: 6).fill()
      }
    }
    drawLoupe()
  }

  private func inspect() {
    for (shape, button) in boardTools {
      button.isEnabled = !busy
      button.isHidden = !showsBoardTool(shape)
    }
    editSpecButton.isEnabled = !busy
    editSpecButton.isHidden = state?.specTarget == nil
    let row: Layer?
    if let state, state.selection.count > 1 {
      row = nil
      let ids = Set(state.selection)
      let layers = state.rows.flatMap(\.selectionRows)
      title.stringValue = layers.filter { ids.contains($0.id) }.map(\.name).joined(separator: ", ")
    } else {
      row = state?.selected
      title.stringValue = row?.name ?? state?.pageName ?? "Open a FIG to start"
    }
    inspectTypography()
    inspectVector()
    svgExportButton.isHidden = svgExportContext == nil
    svgExportButton.isEnabled = !busy
    imageReplaceButton.isHidden = imageChoice == nil
    imageReplaceButton.isEnabled = !imageReplaceButton.isHidden && canTransferCanvas
    inspectImageCrop()
    iconButton.isHidden = state?.documentKind != "design" || state?.tour != false
    iconButton.isEnabled = !iconButton.isHidden && canTransferCanvas
    if busy || iconButton.isHidden { iconPicker.close() }
    photoButton.isHidden = iconButton.isHidden
    photoButton.isEnabled = iconButton.isEnabled
    if busy || photoButton.isHidden { photoPicker.close() }
    linkField.isEnabled = rangeLink != nil || (!busy && state?.textTarget != nil && inspectedLink?.type != "NODE")
    unlink.isEnabled = !busy && inspectedLink != nil
    if linkField.currentEditor() == nil {
      let draft = rangeLink == nil ? invalidLinkDraft : nil
      linkField.stringValue = draft ?? inspectedLink?.value ?? ""
      linkField.textColor = draft == nil ? .labelColor : .systemRed
    }
    let positioned = positionRows
    for field in [xField, yField] {
      field.isEnabled = (!busy || editingInspector || row?.id == rangeLengthBlurTarget) &&
        positioned.contains { $0.positionable == true }
      if field.currentEditor() != nil && field.isEnabled { continue }
      field.stringValue = commonPosition(field, positioned).map { String($0) } ?? ""
    }
  }
  private func commonPosition(_ field: NSTextField, _ rows: [Layer]) -> Double? {
    let key = field === xField ? \Layer.Panel.x : \Layer.Panel.y
    guard let value = rows.first?.panel?[keyPath: key],
          rows.allSatisfy({ $0.panel?[keyPath: key] == value }) else { return nil }
    return Double(value)
  }
  private var positionRows: [Layer] {
    guard let state else { return [] }
    return state.selection.compactMap { state.rows.layer($0) }
  }
  private func show(_ next: Snapshot, replacing: Bool = false, consumePicker: Bool = false,
                    keepingPaintSample: Bool = false) throws {
    var cache = replacing ? [:] : pictures
    var markers = replacing ? [:] : checks
    try cacheRasters(next, pictures: &cache, checks: &markers)
    if replacing {
      anchors.removeAll()
      if !consumePicker || pickers.remove(active) == nil {
        active = UUID().uuidString
        order.append(active)
      }
      selected?(active, false)
    }
    // Two different content bounds can clamp to the same fitted origin.
    // An edit must still reveal added or moved layers in automatic fit.
    if let previous = state, previous.revision != next.revision {
      for (index, anchor) in anchors where next.paneCameras?[index] == nil {
        let old = previous.visibleLayers(in: index)
        let clipped = next.visibleLayers(in: index).enumerated().contains { offset, layer in
          let changed = !old.indices.contains(offset) || old[offset].id != layer.id || old[offset].box != layer.box
          return changed && !anchor.after.bounds.contains(anchor.before.project(layer.worldBox))
        }
        if clipped { anchors.removeValue(forKey: index) }
      }
    }
    checks = markers
    pictures = cache
    if replacing || state?.revision != next.revision || state?.page != next.page ||
       state?.activePane != next.activePane || state?.selection != next.selection {
      selectedGuide = nil
    }
    if (drawTool != nil && (replacing || state?.page != next.page || state?.visit != next.visit ||
                            state?.activePane != next.activePane)) ||
       ((penDraft != nil || pencilDraft != nil) && state?.revision != next.revision) ||
       (pathEdit != nil && (replacing || state?.page != next.page || state?.visit != next.visit ||
        state?.activePane != next.activePane || state?.selection != next.selection ||
        state?.revision != next.revision || next.openVectorPath?.id != pathEdit)) { cancelOperation(nil) }
    preservingPaintSample = keepingPaintSample
    state = next
    preservingPaintSample = false
    present(next)
  }

  private func cacheRasters(_ next: Snapshot, pictures: inout [String: (NSImage, CGPoint)],
                            checks: inout [String: Checklist]) throws {
    for id in next.clearedImages {
      pictures.removeValue(forKey: id)
      checks.removeValue(forKey: id)
    }
    for raster in next.images {
      guard let image = NSImage(data: raster.data) else { throw Failure("Invalid raster") }
      checks[raster.id] = raster.checks
      pictures[raster.id] = (image, CGPoint(x: raster.dx, y: raster.dy))
    }
  }

  func controlTextDidChange(_ notification: Notification) {
    if let field = notification.object as? NSTextField, imageCropFields.contains(where: { $0 === field }) {
      imageCropApply.isEnabled = imageCropValue() != nil
      return
    }
    guard let field = notification.object as? NSTextField, let state, let row = state.selected else { return }
    if field === vectorRadius { return }
    if let paint = field as? StyleField, paint === colorHex || channels.contains(paint) {
      changedColor = paint
      guard let editor = field.currentEditor() as? NSTextView, !editor.hasMarkedText() else { return }
      if paint === colorHex && editor.string.utf16.count > 6 {
        editor.string = String(decoding: editor.string.utf16.prefix(6), as: UTF16.self)
        editor.setSelectedRange(NSRange(location: editor.string.utf16.count, length: 0))
      }
      previewPaint(paint, editor.string)
      return
    }
    if let i = lengthFields.firstIndex(where: { $0 === field }) {
      changedLength = field
      let text = (field.currentEditor()?.string ?? field.stringValue).trimmingCharacters(in: .whitespacesAndNewlines)
      if Double(text) != nil, let value = lengthNumber(i, text) { previewLength(i, value) }
      return
    }
    if field === linkField {
      field.textColor = .labelColor
      rangeLink?.typed = true
      if field.stringValue != (inspectedLink?.value ?? "") && validLink?(field.stringValue) == true {
        historyState?("undo")
      } else { publishHistory(state) }
      return
    }
    if let value = Double(field.stringValue), value.isFinite,
       value != (field === xField ? row.panel?.x ?? row.x : row.panel?.y ?? row.y) {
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

  func changePage(next: Bool) {
    // A page key can arrive before the worker returns the new history cursor.
    if applyingHistory {
      if afterEdit == nil { afterEdit = { [weak self] in self?.changePage(next: next) } }
      return
    }
    paneCommand(next ? "nextPage" : "previousPage", index: state?.activePane ?? 0)
  }

  func split(down: Bool) {
    paneCommand(down ? "splitDown" : "splitRight", index: 0)
  }

  private func present(_ next: Snapshot) {
    scheduleRoomPresence()
    boardModeChanged?(next.boardMode)
    hasLayers?(!next.tour && !next.rows.isEmpty)
    hasSelection?(!next.tour && !next.selection.isEmpty)
    canSplit?(!next.tour && (next.paneSelections?.count ?? 1) < 4)
    publishCanvasAids()
    publishHistory(next)
    needsLayout = true
    needsDisplay = true
    showRevision(next)
    if next.tour { tourStatus?(filename + "  ·  " + next.pageName); return }
    documentStatus?(filename, next.dirty)
  }

  private func run(onSuccess: (() -> Void)? = nil, keepingLabel: Bool = false,
                   _ action: @escaping @MainActor () async throws -> Void) {
    guard !closed, !busy, start == nil else { return }
    if !measuringLabel, hasMarkedText() {
      afterInspector { [weak self] in self?.run(onSuccess: onSuccess, keepingLabel: keepingLabel, action) }
      return
    }
    if styleRange != nil {
      styleRange = nil
      changedLength = nil
      changedColor = nil
      colorHex.abortEditing()
      for field in channels + lengthFields { field.abortEditing() }
    }
    if rangeLink != nil {
      linkField.abortEditing()
      rangeLink = nil
    }
    if !keepingLabel { clearSelectedText(keepMark: measuringLabel) }
    busy = true
    if !editingInspector { inspect() }
    if !sendingWheel { showNotice(operationLabels["working"] ?? "Working…", key: "working") }
    Task { @MainActor in
      var followUp: (() -> Void)?
      var failure: String?
      do {
        try await action()
        followUp = onSuccess ?? afterEdit
        if followUp == nil, let keys = openingKeys, let press = labelPress {
          followUp = { [weak self] in
            guard let self else { return }
            self.openLabel(press.id, in: press.index)
            for key in keys where self.canReplaceText { self.keyDown(with: key) }
          }
        }
      } catch is UnsupportedPage {
        failure = operationLabels["page"] ?? "This page has unsupported layers."
        if !closed { showNotice(failure!, key: "page") }
      } catch {
        failure = error.localizedDescription
        if !closed { showNotice(failure!) }
      }
      if failure != nil {
        wheelSteps.removeAll()
        pendingPan = nil
        if sampleBlurToken != nil { cancelPaintSample() }
      }
      sampleBlurToken = nil
      let flushCommittedWheel = wheelCommitPending && failure == nil
      wheelCommitPending = false
      busy = false
      if nestedMoveRequest != nil { paintNestedMove() }
      steppingSibling = false
      activatingMap = nil
      labelPress = nil
      openingKeys = nil
      nestedPress = nil
      queuedDrill = nil
      inspectorEdits.removeAll()
      pendingLengths.removeAll()
      pendingOpticalAuto = nil
      pendingColor = nil
      queuedPaint = nil
      pendingLink = nil
      editingInspector = false
      applyingHistory = false
      afterEdit = nil
      let finishTransfer = afterTransfer
      afterTransfer = nil
      if !closed {
        if let state { publishHistory(state) }
        inspect()
        if let point = pendingSamplePoint {
          pendingSamplePoint = nil
          _ = samplePaint(at: point)
        } else {
          refreshLoupe()
        }
        drawDecorationPreview()
        if flushCommittedWheel { flushWheel(then: followUp) }
        else { followUp?() }
        finishTransfer?()
        openDrops(after: failure)
      }
    }
  }

  private func park() {
    if let sentRoomPresence, sentRoomPresence.cursor != nil, let page = sentRoomPresence.pageId {
      sendRoomAction(["op": "roomPresence", "pageId": page, "cursor": NSNull()])
    }
    roomPointer = nil
    sentRoomPresence = nil
    appliedRoomFollow = nil
    stoppingRoomFollow = false
    clearSelectedText()
    if let state, let engine {
      tabs[active] = Document(engine: engine, filename: filename, state: state, anchors: anchors, ratios: ratios, pictures: pictures, checks: checks)
    }
  }

  func requestActivation(_ id: String, focusTab: Bool) {
    let switchTab: () -> Void = { [weak self] in self?.activate(id, focusTab: focusTab) }
    // A press can send select or focusPane before starting a move.
    // End the gesture now so mouseUp cannot enqueue a move while
    // the selection reply is still destined for the outgoing tab.
    if busy, moveTarget != nil, !closed, active != id,
       id.isEmpty || pickers.contains(id) || tabs[id] != nil, afterEdit == nil {
      cancelOperation(nil)
      afterEdit = switchTab
    } else {
      afterInspector(switchTab)
    }
  }

  func activate(_ id: String, focusTab: Bool = false) {
    if hasMarkedText() {
      afterInspector { [weak self] in self?.activate(id, focusTab: focusTab) }
      return
    }
    guard !busy else { return }
    switchTab(id, focusTab: focusTab)
  }
  private func switchTab(_ id: String, focusTab: Bool = false) {
    guard !closed, active != id, id.isEmpty || pickers.contains(id) || tabs[id] != nil else { return }
    iconPicker.close()
    photoPicker.close()
    // A delayed mouse-up belongs to the outgoing document. Cancel
    // before parking it, even when the board keeps first responder.
    wheelSteps.removeAll()
    hand = false
    zoomKey = nil
    clearHover()
    cancelOperation(nil)
    park()
    let tab = tabs.removeValue(forKey: id)
    active = id
    engine = tab?.engine
    resizing = nil
    anchors = tab?.anchors ?? [:]
    ratios = tab?.ratios ?? [:]
    selectedGuide = nil
    state = tab?.state
    checks = tab?.checks ?? [:]
    pictures = tab?.pictures ?? [:]
    filename = tab?.filename ?? ""
    if pickers.contains(id) { picker?(id, focusTab) } else { selected?(id, focusTab) }
    if let state { present(state) }
    else {
      boardModeChanged?(false)
      showNotice(""); needsLayout = true; needsDisplay = true
    }
    inspect()
    if !focusTab && state != nil { window?.makeFirstResponder(self) }
  }

  func closeTab(prompt: ((String) -> Void)? = nil) {
    if let transfer = canvasTransfer, !closed, let engine {
      engine.cancelTransfer(transfer)
      afterTransfer = { [weak self] in self?.closeTab(prompt: prompt) }
      return
    }
    guard !busy, !closed, start == nil, !awaitingAutomation(active),
          let index = order.firstIndex(of: active) else { return }
    if let state, state.dirty {
      pendingClose = (active, state.revision, active)
      (prompt ?? unsaved)?(filename)
      return
    }
    removeTab(at: index)
  }

  func resolveClose(_ choice: String) {
    let pending = pendingClose
    pendingClose = nil
    guard let pending, active == pending.owner, !busy, !closed, start == nil,
          let index = order.firstIndex(of: pending.id) else { return }
    let target = pending.id == active ? state : tabs[pending.id]?.state
    let targetEngine = pending.id == active ? engine : tabs[pending.id]?.engine
    guard target?.dirty == true else { return }
    if choice == "discard", target?.revision == pending.revision, let engine = targetEngine {
      run(onSuccess: { [weak self] in self?.removeTab(at: index) }) { [self] in
        finishingDocument = pending.id
        defer { finishingDocument = nil }
        let _: Bool = try await engine.request(["op": "scopedDiscard"])
      }
    }
    if choice == "save", target?.revision == pending.revision || targetEngine?.room != nil {
      saveCopy(closeAfter: true, target: pending.id)
    }
  }

  // Exact schedules endSheet after the dialog action. AppKit can silently drop
  // a new file panel if the palette or close prompt is still attached.
  private func presentFilePanel(acceptsNewRevision: Bool = false,
                                _ present: @escaping @MainActor (Board, NSWindow) -> Void) {
    guard !closed, !busy, let window else { return }
    guard let outgoing = window.attachedSheet else {
      present(self, window)
      return
    }
    let id = active
    let revision = state?.revision
    Task { @MainActor [weak self, weak window, weak outgoing] in
      guard let window else { return }
      while (outgoing != nil && window.attachedSheet === outgoing) || (acceptsNewRevision && self?.busy == true) {
        guard self?.closed == false, window.isVisible else { return }
        try? await Task.sleep(nanoseconds: 20_000_000)
      }
      guard let self, !self.closed, !self.busy, self.window === window, window.isVisible,
            window.attachedSheet == nil, self.active == id,
            acceptsNewRevision || self.state?.revision == revision else { return }
      present(self, window)
    }
  }

  func closeInactive(_ id: String) {
    guard !busy, !closed, start == nil, resizing == nil, id != active,
          !awaitingAutomation(id),
          pickers.contains(id) || tabs[id] != nil,
          let index = order.firstIndex(of: id) else { return }
    if let tab = tabs[id], tab.state.dirty {
      pendingClose = (id, tab.state.revision, active)
      unsaved?(tab.filename)
      return
    }
    removeTab(at: index)
  }

  private func removeTab(at index: Int) {
    let id = order.remove(at: index)
    dismissAutomationConsent(for: id)
    hiddenGuides.remove(id)
    hiddenRulers.remove(id)
    hiddenGrids.remove(id)
    hiddenPanels.remove(id)
    pickers.remove(id)
    paths.removeValue(forKey: id)
    removed?(id)
    if id == active { activate(order.isEmpty ? "" : order[min(index, order.count - 1)]) }
    tabs.removeValue(forKey: id)?.engine.close()
    roomsChanged?()
  }

  func choose() {
    presentFilePanel { board, window in
      let panel = NSOpenPanel()
      panel.allowedContentTypes = ["fig", "jam"].compactMap { UTType(filenameExtension: $0) }
      panel.beginSheetModal(for: window) { [weak board] result in
        guard let board, result == .OK, let url = panel.url else { return }
        board.open(url)
      }
    }
  }
  func open(_ url: URL) {
    let path = url.standardizedFileURL
    if let existing = paths.first(where: { $0.value == path }) {
      run(onSuccess: { [weak self] in self?.clearStorageNotice() }) { [self] in
        switchTab(existing.key)
        await remember(url)
      }
      return
    }
    load(url, name: url.lastPathComponent)
  }
  // run serializes opens and page switches. Consume the timer before
  // queuing a write so teardown and a late reply cannot both finish it.
  private var figPreparation: (start: ContinuousClock.Instant, kind: FIGPreparation.Kind, phase: FIGPreparation.Phase)?

  private func beginFIGPreparation(_ path: URL?, recovered: Bool = false) {
    guard !closed, recovered || path?.pathExtension.lowercased() == "fig", diagnosticsEnabled else { return }
    figPreparation = (.now, recovered ? .recoveryRestore : .documentOpen, .decoding)
  }

  private func finishFIGPreparation(_ outcome: FIGPreparation.Outcome) {
    guard let current = figPreparation else { return }
    figPreparation = nil
    guard diagnosticsEnabled else { return }
    let result = FIGPreparation(kind: current.kind, phase: current.phase, outcome: outcome,
                                bucket: .init(current.start.duration(to: .now)))
    Task { [reportActivity] in try? await ScopedFileRecords.shared.recordFIGPreparation(result, in: reportActivity) }
  }

  private func load(_ path: URL?, name: String, tour: Bool = false, board: Bool = false) {
    run { [self] in try await loadDocument(path, name: name, tour: tour, board: board) }
  }
  private func loadDocument(_ path: URL?, name: String, tour: Bool = false, bytes: Data? = nil,
                            draftId: String? = nil, rememberFile: Bool = true, board: Bool = false) async throws {
    // Time each recovered draft separately. Recents already started
    // timing before reading the supplied bytes through the bookmark.
    if bytes == nil || draftId != nil { beginFIGPreparation(path, recovered: draftId != nil) }
    let next = documentEngine()
    pending = next
    defer {
      next.onFIGPhase = nil
      finishFIGPreparation(.failed)
      if next !== engine {
        next.close()
        if tour && !closed { welcome?("failed") }
      }
      pending = nil
    }
    try await next.start()
    guard !closed else { return }
    var data = bytes
    if data == nil, let path {
      let grant = ScopedFile(path, access: .read)
      data = try await ScopedFileRecords.shared.read(grant)
      guard data != nil else {
        throw CocoaError(.fileReadNoSuchFile)
      }
    }
    var message: [String: Any] = ["op": tour ? "tour" : "new", "name": name]
    if board { message["documentKind"] = "board" }
    if let data {
      message = ["op": "open", "name": name, "data": data.base64EncodedString()]
      if figPreparation != nil {
        message["preparationProgress"] = true
        next.onFIGPhase = { [weak self] phase in self?.figPreparation?.phase = phase }
      }
      if let draftId {
        message["recovered"] = true
        message["draftId"] = draftId
      }
    }
    let snapshot: Snapshot
    do {
      snapshot = try await next.request(message)
    } catch let error as Failure {
      finishFIGPreparation(.failed)
      // Recovered drafts and FigJam share this engine path with local FIG files.
      if !closed, path?.pathExtension.lowercased() == "fig", diagnosticsEnabled {
        try? await ScopedFileRecords.shared.recordDocumentFailure(.openFIG, in: reportActivity)
      }
      throw error
    }
    guard !closed else { return }
    figPreparation?.phase = .rendering
    park()
    let previous = filename
    filename = name
    do { try show(snapshot, replacing: true, consumePicker: path == nil && draftId == nil && !tour) }
    catch { tabs.removeValue(forKey: active); filename = previous; throw error }
    engine = next
    bindEngine(next, tabId: active)
    finishFIGPreparation(.completed)
    if let path {
      paths[active] = path.standardizedFileURL
      if rememberFile { await remember(path) }
    }
    if path != nil { window?.makeFirstResponder(self) }
  }

  func automationRequest(_ message: [String: Any], in tabId: String) async throws -> [String: Any] {
    guard !closed, order.contains(tabId), let target = tabId == active ? engine : tabs[tabId]?.engine else {
      return ["ok": false, "error": ["code": "transport_error"]]
    }
    guard message["tabId"] as? String == tabId else {
      return ["ok": false, "error": ["code": "wrong_session"]]
    }
    guard message["op"] as? String == "automationCall" else {
      return try await target.automationRequest(message)
    }
    guard pendingClose?.id != tabId, automationCalls.insert(tabId).inserted else {
      return ["ok": false, "error": ["code": "busy"]]
    }
    defer { automationCalls.remove(tabId) }
    let reply = try await target.automationRequest(message)
    let displayed = active == tabId ? state : tabs[tabId]?.state
    if let result = reply["result"] as? [String: Any], let revision = result["revision"] as? Int,
       let displayed, revision > displayed.revision {
      refreshExternal(tabId, target: target)
    }
    return reply
  }

  var chat: AgentChat? { engine?.agent.chat }

  private func refreshChat() {
    guard let chat else { return }
    if chat.superview == nil {
      chat.board = self
      inspectorContent.addSubview(chat)
      needsLayout = true
    }
    chat.refresh()
    needsDisplay = true
  }

  func agent(in id: String) -> NativeAgent? {
    guard !closed, order.contains(id) else { return nil }
    return (active == id ? engine : tabs[id]?.engine)?.agent
  }

  private func awaitingAutomation(_ id: String) -> Bool {
    automationCalls.contains(id) || automationRefreshes.contains(id) || agent(in: id)?.acting == true
  }

  private func documentEngine() -> Engine {
    let target = Engine()
    target.reportActivity = reportActivity
    target.diagnosticsEnabled = { [weak self] in
      guard let self, !closed else { return false }
      return diagnosticsEnabled
    }
    return target
  }

  private func bindEngine(_ target: Engine, tabId: String) {
    target.agent.changed = { [weak self, weak target] in
      guard let self, let target, engine === target else { return }
      refreshChat()
    }
    target.agent.canEdit = { [weak self, weak target] in
      guard let self, let target else { return false }
      return self.agent(in: tabId) === target.agent && pendingClose?.id != tabId && finishingDocument != tabId
    }
    target.onAutomationConsent = { [weak self, weak target] prompt, reply in
      guard let self, let target, !closed, order.contains(tabId), pendingAutomationConsent == nil,
            pendingClose == nil, window?.attachedSheet == nil, let onAutomationConsent,
            let snapshot = active == tabId ? state : tabs[tabId]?.state,
            target === (active == tabId ? engine : tabs[tabId]?.engine),
            prompt["tabId"] as? String == tabId, prompt["docId"] as? String == snapshot.doc,
            prompt["incarnation"] as? String == snapshot.incarnation,
            let client = prompt["clientName"] as? String, let origin = prompt["origin"] as? String,
            let access = prompt["access"] as? String else {
        reply(["approved": false])
        return
      }
      func label(_ value: String) -> String {
        let clean = value.unicodeScalars.compactMap { scalar -> Unicode.Scalar? in
          switch scalar.value {
          case 0x0A, 0x0D, 0x85, 0x2028, 0x2029: return " "
          case 0x061C, 0x200E, 0x200F, 0x202A...0x202E, 0x2066...0x2069: return nil
          default: return scalar
          }
        }
        return "\u{2068}" + String(String.UnicodeScalarView(clean)) + "\u{2069}"
      }
      let name = active == tabId ? filename : tabs[tabId]?.filename ?? ""
      pendingAutomationConsent = (tabId, reply)
      onAutomationConsent([
        "Client: " + label(client), "Origin: " + label(origin),
        "Tab: " + label(name) + " · " + label(tabId),
        "Document: " + label(snapshot.doc), "Requested access: " + label(access)
      ].joined(separator: "\n"))
    }
    target.onAutomationChanged = { [weak self, weak target] in
      if let target { self?.refreshExternal(tabId, target: target) }
    }
    target.onRoomDocumentChanged = { [weak self, weak target] deletedIds in
      guard let self, let target else { return }
      if engine === target, moveTarget != nil, !Set(moveSelection).isDisjoint(with: deletedIds) {
        cancelOperation(nil)
      }
      refreshExternal(tabId, target: target)
    }
    target.onRoomChanged = { [weak self, weak target] in
      if let self, let target, engine === target {
        roomPresenceChanged()
        roomsChanged?()
      }
    }
  }

  func resolveAutomationConsent(_ choice: String) {
    let pending = pendingAutomationConsent
    pendingAutomationConsent = nil
    pending?.reply(choice == "read" ? ["approved": true, "access": "read"] : ["approved": choice == "edit"])
  }

  private func dismissAutomationConsent(for id: String) {
    guard pendingAutomationConsent?.tabId == id else { return }
    resolveAutomationConsent("deny")
    onAutomationConsent?("")
  }

  private func refreshExternal(_ id: String, target: Engine) {
    guard automationRefreshes.insert(id).inserted else { return }
    Task { @MainActor [weak self, weak target] in
      guard let self else { return }
      while !closed, order.contains(id),
            busy || start != nil || resizing != nil || hasMarkedText() || styleRange != nil || rangeLink != nil {
        try? await Task.sleep(for: .milliseconds(50))
      }
      automationRefreshes.remove(id)
      guard let target, !closed, order.contains(id) else { return }
      run(keepingLabel: true) { [self] in
        let next: Snapshot = try await target.request(["op": "automationSnapshot"])
        guard !closed else { return }
        if active == id, engine === target {
          var refreshed: LabelSelection?
          if let selection = selectedText {
            if let label = next.labelTarget, state?.labelTarget == label,
               state?.textTarget == next.textTarget,
               next.labelText?.utf16.elementsEqual(selection.text.utf16) == true {
              if state?.revision != next.revision {
                do {
                  refreshed = try await target.request(["op": "selectText", "id": label, "revision": next.revision,
                    "visit": next.visit, "position": ["motion": "retain", "extend": false,
                      "offset": selection.offset, "anchor": selection.anchor] as [String: Any]])
                } catch {
                  // The engine already recorded these raster deltas as sent.
                  if !closed { try cacheRasters(next, pictures: &pictures, checks: &checks) }
                  throw error
                }
                guard !closed else { return }
              }
            } else {
              clearSelectedText()
            }
          }
          try show(next)
          if let refreshed, selectedText != nil {
            selectedText = refreshed
            inputContext?.invalidateCharacterCoordinates()
          }
        } else if var tab = tabs[id], tab.engine === target {
          try cacheRasters(next, pictures: &tab.pictures, checks: &tab.checks)
          tab.state = next
          tabs[id] = tab
        }
      }
    }
  }

  // Exact's own drop host takes only text fields, so files land on the canvas.
  var documentErrors: [String: String] = [:]
  private var drops: [URL] = []
  private var canvasTransfer: String?
  private var afterTransfer: (() -> Void)?
  private var canTransferCanvas: Bool {
    !closed && !busy && start == nil && !hasMarkedText() && window?.attachedSheet == nil &&
      state?.tour == false && engine != nil
  }

  private func transferCanvas(_ action: String, board: NSPasteboard? = nil, pasteInPlace: Bool = false, files: [URL] = [],
                              drop: (pane: Int, page: String, point: CGPoint)? = nil,
                              imageCrop: (nodeId: String, crop: [String: Double])? = nil,
                              imageReplacement: (nodeId: String, file: ScopedFile)? = nil,
                              icon: String? = nil,
                              photo: PhotoPicker.Photo? = nil,
                              opening: [URL] = []) {
    guard canTransferCanvas, let state, let engine else { return }
    let id = UUID().uuidString
    let owner = active
    let pasteboardVersion = action == "paste" ? board?.changeCount : nil
    run { [self] in
      defer {
        canvasTransfer = nil
        if !closed, afterTransfer == nil, active == owner, self.engine === engine {
          drops += opening
        }
      }
      guard !closed, afterTransfer == nil else { return }
      var message: [String: Any] = ["op": "transfer", "action": action, "transferId": id,
        "revision": state.revision, "visit": state.visit, "pane": state.activePane ?? 0]
      if let drop {
        message["dropPane"] = drop.pane
        message["dropPage"] = drop.page
        message["point"] = ["x": drop.point.x, "y": drop.point.y]
      }
      if let imageCrop {
        message["nodeId"] = imageCrop.nodeId
        message["crop"] = imageCrop.crop
      }
      if icon != nil || photo != nil {
        let pane = panes.isEmpty ? singlePane : panes[state.activePane ?? 0]
        let center = pane.unproject(CGPoint(x: pane.bounds.midX, y: pane.bounds.midY))
        message["point"] = ["x": center.x, "y": center.y]
      }
      if let icon { message["name"] = icon }
      if let photo {
        message["photo"] = ["provider": photo.provider, "assetUrl": photo.assetUrl]
      }
      if let imageReplacement {
        message["nodeId"] = imageReplacement.nodeId
        message["resetCrop"] = false
      }
      var urls = files
      if action == "paste", let board {
        guard board.changeCount == pasteboardVersion else { throw Failure("Clipboard changed") }
        let pane = panes.isEmpty ? singlePane : panes[state.activePane ?? 0]
        let corner = pane.unproject(pane.bounds.origin)
        message["viewport"] = ["x": corner.x, "y": corner.y,
          "width": pane.bounds.width / pane.scale, "height": pane.bounds.height / pane.scale]
        let entries = try CanvasPasteboard.entries(on: board)
        message["entries"] = entries
        if entries.keys.allSatisfy({ $0 == NSPasteboard.PasteboardType.string.rawValue }) {
          urls = CanvasPasteboard.files(on: board)
        }
        guard board.changeCount == pasteboardVersion else { throw Failure("Clipboard changed") }
      }
      let reply: CanvasTransferReply
      do {
        if !urls.isEmpty || imageReplacement != nil {
          let reading = Task.detached { [urls, file = imageReplacement?.file] in
            if let file { return try file.withAccess { try CanvasPasteboard.read([file.url], deferringDesign: false) } }
            return try CanvasPasteboard.read(urls, deferringDesign: action == "drop")
          }
          let input = try await reading.value
          guard !closed, afterTransfer == nil else { return }
          message["files"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(input))
        }
        reply = try await engine.transfer(message, id: id, writingTo: action == "paste" ? nil : board, pasteInPlace: pasteInPlace)
      } catch where afterTransfer != nil || closed {
        return
      } catch where action == "drop" && !files.isEmpty {
        if active == owner, self.engine === engine, diagnosticsEnabled {
          // Non-media companions go to Open separately but belong to the same drop.
          let svg = opening.isEmpty && files.allSatisfy { ["svg", "svgz"].contains($0.pathExtension.lowercased()) }
          try? await ScopedFileRecords.shared.recordDocumentFailure(.drop(svg: svg), in: reportActivity)
        }
        throw error
      } catch where imageCrop != nil {
        throw Failure(imageCropFailure)
      } catch where imageReplacement != nil {
        throw Failure(imageReplaceFailure)
      } catch where icon != nil {
        throw Failure(iconFailure)
      } catch where photo != nil {
        throw Failure(photoFailure)
      }
      if let photo, reply.state != nil { photoPicker.reportUse(photo, engine: engine) }
      guard !closed, active == owner, self.engine === engine else { return }
      if let next = reply.state { try show(next) }
      else { showRevision(state) }
      if afterTransfer == nil {
        for file in reply.deferredDocuments ?? [] where urls.indices.contains(file.index) {
          drops.append(urls[file.index])
        }
      }
    }
    // Mark the operation before the task starts so Close can cancel it immediately.
    if busy { canvasTransfer = id }
  }

  private func droppedFiles(_ sender: NSDraggingInfo) -> [URL] {
    guard !closed, window?.attachedSheet == nil, sender.draggingSourceOperationMask.contains(.copy) else { return [] }
    return CanvasPasteboard.files(on: sender.draggingPasteboard)
  }
  override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation { draggingUpdated(sender) }
  override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
    acceptsDrop(droppedFiles(sender), at: sender.draggingLocation) ? .copy : []
  }
  private func acceptsDrop(_ files: [URL], at location: CGPoint) -> Bool {
    !files.isEmpty && (!files.contains(where: CanvasPasteboard.isMedia) || mediaDropTarget(at: location) != nil)
  }
  private func mediaDropTarget(at location: CGPoint) -> (pane: Int, page: String, point: CGPoint)? {
    guard canDropMedia, let state else { return nil }
    layoutSubtreeIfNeeded()
    let p = convert(location, from: nil)
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let index = surfaces.firstIndex(where: { $0.bounds.contains(p) }) else { return nil }
    let pane = surfaces[index], delta = displayedPan(in: index)
    let point = CGPoint(x: (p.x - pane.origin.x - delta.x) / pane.scale,
                        y: (p.y - pane.origin.y - delta.y) / pane.scale)
    return (index, state.panePages?[index].page ?? state.page, point)
  }
  private var canDropMedia: Bool {
    canTransferCanvas && !inspectorFocused && !canReplaceText
  }
  override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
    let files = droppedFiles(sender)
    guard !files.isEmpty else { return false }
    let media = files.filter(CanvasPasteboard.isMedia)
    if !media.isEmpty {
      guard let target = mediaDropTarget(at: sender.draggingLocation) else { return false }
      transferCanvas("drop", files: media, drop: target, opening: files.filter { !CanvasPasteboard.isMedia($0) })
    } else if canDropMedia, files.allSatisfy(CanvasPasteboard.isDesign) {
      transferCanvas("drop", files: files)
    } else {
      drops += files
      openDrops()
    }
    return true
  }
  // Open dropped files in order, each in a new tab, once other work is done.
  // Opening them must not hide why that work failed.
  private func openDrops(after earlier: String? = nil, returningTo tab: String? = nil) {
    guard !drops.isEmpty, !closed, !busy else { return }
    // Commit a typed coordinate to its own document. That move opens the files when it ends.
    if inspectorFocused { window?.makeFirstResponder(self) }
    guard !busy else { return }
    if start != nil { cancelOperation(nil) }
    run { [self] in
      var failures = earlier.map { [$0] } ?? []
      // Files dropped meanwhile join this batch, so its report covers them all.
      while !drops.isEmpty, !closed {
        let file = drops.removeFirst()
        let path = file.standardizedFileURL
        let name = "\u{2068}" + path.lastPathComponent + "\u{2069}"
        if let existing = paths.first(where: { $0.value == path }) {
          // The batch already owns the board. Showing the tab again clears Working…
          if existing.key != active { switchTab(existing.key) } else if let state { present(state) }
          await remember(file)
        } else if !["fig", "jam"].contains(path.pathExtension.lowercased()) {
          failures.append((documentErrors["unsupported"] ?? "Unsupported file. Choose a .fig document.") + " " + name)
        } else {
          do { try await loadDocument(file, name: path.lastPathComponent) }
          catch {
            let detail = error is UnsupportedPage ? operationLabels["page"] ?? "This page has unsupported layers." : error.localizedDescription
            failures.append((documentErrors["open"] ?? "Could not open FIG.") + " " + name + ": " + detail)
          }
        }
      }
      if let tab { switchTab(tab) }
      if !failures.isEmpty { throw Failure(failures.joined(separator: " ")) }
    }
  }

  // A toolbar press can end field editing before its command reaches the module.
  func afterInspector(interruptingTransfer: Bool = false, _ command: @escaping () -> Void) {
    finishMarkedInput()
    if inspectorFocused {
      window?.makeFirstResponder(self)
    }
    if editingInspector || sendingWheel || measuringLabel {
      if afterEdit == nil { afterEdit = command }
    } else if !closed && (!busy || (interruptingTransfer && canvasTransfer != nil)) {
      command()
    }
  }

  func saveCopy(closeAfter: Bool = false, target: String? = nil) {
    let id = target ?? active
    let owner = active
    guard let snapshot = id == owner ? state : tabs[id]?.state, !snapshot.tour else { return }
    let targetEngine = id == owner ? engine : tabs[id]?.engine
    let roomID = targetEngine?.room?.id
    let name = id == owner ? filename : tabs[id]?.filename ?? ""
    presentFilePanel(acceptsNewRevision: roomID != nil) { board, window in
      guard !closeAfter || snapshot.dirty else { return }
      board.chooseSaveURL(window, name: name, fileExtension: snapshot.fileExtension) { [weak board, weak targetEngine] url in
        guard let board, let url, board.active == owner else { return }
        if let roomID {
          Task { @MainActor [weak board, weak targetEngine] in
            while let board, !board.closed, board.active == owner, board.busy {
              try? await Task.sleep(for: .milliseconds(30))
            }
            guard let board, let targetEngine, !board.closed, board.active == owner,
                  (id == owner ? board.engine : board.tabs[id]?.engine) === targetEngine,
                  targetEngine.room?.id == roomID else { return }
            board.save(to: url, closeAfter: closeAfter, target: id, roomID: roomID)
          }
          return
        }
        let current = id == owner ? board.state : board.tabs[id]?.state
        guard current?.revision == snapshot.revision else { return }
        board.save(to: url, closeAfter: closeAfter, target: id)
      }
    }
  }

  func configureIconPicker(_ labels: [String]) {
    iconButton.title = labels[0]
    iconPicker.configure(labels)
    iconFailure = labels[4]
  }

  @objc private func toggleIconPicker() {
    guard canTransferCanvas, let engine else { return }
    if iconPicker.isHidden {
      photoPicker.close()
      if notice.stringValue == iconFailure, let state { showRevision(state) }
      iconPicker.open(engine)
    } else {
      iconPicker.close()
      window?.makeFirstResponder(self)
    }
  }

  func configurePhotoPicker(_ labels: [String]) {
    photoButton.title = labels[0]
    photoPicker.configure(labels)
    photoFailure = labels[9]
  }

  @objc private func togglePhotoPicker() {
    guard canTransferCanvas, let engine else { return }
    if photoPicker.isHidden {
      iconPicker.close()
      if notice.stringValue == photoFailure, let state { showRevision(state) }
      photoPicker.open(engine)
    } else {
      photoPicker.close()
      window?.makeFirstResponder(self)
    }
  }

  private var imageChoice: ImageChoice? {
    guard !closed, let state, !state.tour, let engine, let layer = state.imageTarget else { return nil }
    return .init(tab: active, page: state.page, layer: layer, engine: ObjectIdentifier(engine),
                 revision: state.revision, visit: state.visit, pane: state.activePane ?? 0)
  }

  @objc private func replaceImage() {
    guard canTransferCanvas, let choice = imageChoice, let window else { return }
    chooseReplacementImage(window) { [weak self, weak window] url in
      guard let self, let window, self.window === window, let url, self.imageChoice == choice else { return }
      self.presentFilePanel { board, window in
        guard board.canTransferCanvas, board.imageChoice == choice else { return }
        window.makeFirstResponder(board)
        board.transferCanvas("replaceImage", imageReplacement: (choice.layer, ScopedFile(url, access: .read)))
      }
    }
  }

  private func chooseReplacementImage(_ window: NSWindow, completion: @escaping (URL?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.png, .jpeg, .webP]
    panel.allowsOtherFileTypes = false
    panel.prompt = imageReplaceButton.title
    panel.beginSheetModal(for: window) { result in
      completion(result == .OK ? panel.url : nil)
    }
  }

  private var imageCropChoice: ImageChoice? { state?.imageCropWindow == nil ? nil : imageChoice }

  private func imageCropValue() -> [String: Double]? {
    guard let draft = imageCropDraft, draft.choice == imageCropChoice, canTransferCanvas else { return nil }
    let values = imageCropFields.compactMap { field in
      Double(field.currentEditor()?.string ?? field.stringValue)
    }
    guard values.count == 4, values.allSatisfy({ $0.isFinite && (0...100).contains($0) }) else { return nil }
    let unchanged = zip(values, draft.initial).map { $0 == $1 }
    guard unchanged.contains(false) else { return nil }
    let edgeTolerance = 100 * Double(Float.ulpOfOne) / 2
    guard values[0] + values[2] <= 100 + (unchanged[0] && unchanged[2] ? edgeTolerance : 0),
          values[1] + values[3] <= 100 + (unchanged[1] && unchanged[3] ? edgeTolerance : 0) else { return nil }
    let x = values[0] / 100, y = values[1] / 100
    let width = min(values[2] / 100, 1 - x), height = min(values[3] / 100, 1 - y)
    guard Float(width) > 0, Float(height) > 0 else { return nil }
    return ["x": x, "y": y, "width": width, "height": height]
  }

  private func inspectImageCrop() {
    let choice = imageCropChoice
    imageCropButton.isHidden = choice == nil
    imageCropButton.isEnabled = choice != nil && canTransferCanvas
    if let draft = imageCropDraft, draft.choice != choice { closeImageCrop() }
    let isOpen = imageCropDraft != nil
    for field in imageCropFields {
      field.isHidden = !isOpen
      field.isEnabled = !busy
    }
    for label in imageCropLabels { label.isHidden = !isOpen }
    imageCropApply.isHidden = !isOpen
    imageCropCancel.isHidden = !isOpen
    imageCropApply.isEnabled = imageCropValue() != nil
  }

  private func closeImageCrop() {
    imageCropDraft = nil
    for field in imageCropFields { field.abortEditing() }
    needsLayout = true
  }

  @objc private func toggleImageCrop() {
    if imageCropDraft != nil { cancelImageCrop(); return }
    guard canTransferCanvas, let choice = imageCropChoice, let crop = state?.imageCropWindow else { return }
    let text = crop.percentages.map { String(format: "%.8g", $0 == 0 ? 0 : $0) }
    let initial = text.compactMap { Double($0) }
    guard initial.count == imageCropFields.count else { return }
    imageCropDraft = (choice, initial)
    for (field, value) in zip(imageCropFields, text) { field.stringValue = value }
    inspectImageCrop()
    needsLayout = true
    layoutSubtreeIfNeeded()
    window?.makeFirstResponder(imageCropFields[0])
  }

  @objc private func applyImageCrop() {
    guard let choice = imageCropDraft?.choice, let crop = imageCropValue() else { return }
    closeImageCrop()
    inspectImageCrop()
    window?.makeFirstResponder(self)
    transferCanvas("cropImage", imageCrop: (choice.layer, crop))
  }

  @objc private func cancelImageCrop() {
    closeImageCrop()
    inspectImageCrop()
    window?.makeFirstResponder(imageCropButton)
  }

  private struct SVGExportContext: Equatable {
    let tab, layer, name: String
    let revision, visit: Int
  }

  private var svgExportContext: SVGExportContext? {
    guard let state, !state.tour, state.selection.count == 1, let layer = state.selected else { return nil }
    return .init(tab: active, layer: layer.id, name: layer.name, revision: state.revision, visit: state.visit)
  }

  @objc private func exportSVG(_ sender: NSButton) {
    guard let context = svgExportContext else { return }
    let stem = context.name.isEmpty ? (filename as NSString).deletingPathExtension : context.name
    let name = stem.replacingOccurrences(of: "/", with: "-") + ".svg"
    presentFilePanel { board, window in
      guard board.svgExportContext == context else { return }
      board.chooseSVGExportURL(window, name: name) { [weak board] url in
        guard let board, let url, board.svgExportContext == context else { return }
        board.exportSVG(to: url)
      }
    }
  }

  private func chooseSVGExportURL(_ window: NSWindow, name: String, completion: @escaping (URL?) -> Void) {
    let panel = NSSavePanel()
    panel.allowedContentTypes = [.svg]
    panel.allowsOtherFileTypes = false
    panel.nameFieldStringValue = name
    panel.prompt = svgExportButton.title
    panel.message = savePanel.message
    panel.beginSheetModal(for: window) { result in
      completion(result == .OK ? panel.url : nil)
    }
  }

  private struct SVGExportFile: Decodable {
    struct Warning: Decodable {
      let fileName: String
      let layers: [String]
    }
    let data: Data
    let warningSummary: [Warning]
  }

  func exportSVG(to url: URL) {
    guard url.isFileURL, url.pathExtension.lowercased() == "svg",
          let context = svgExportContext, let engine else { return }
    run { [self] in
      guard svgExportContext == context, self.engine === engine else { return }
      let file: SVGExportFile
      do {
        file = try await engine.request(["op": "export", "format": "SVG",
          "revision": context.revision, "visit": context.visit,
          "target": ["scope": "selection", "nodeIds": [context.layer]]])
        guard !closed, svgExportContext == context, self.engine === engine else { return }
        guard !file.data.isEmpty else { throw Failure("SVG export returned no artwork") }
        try await ScopedFileRecords.shared.replace(ScopedFile(url, access: .create), expected: nil, bytes: file.data)
      } catch {
        if !closed, svgExportContext == context, self.engine === engine, diagnosticsEnabled {
          try? await ScopedFileRecords.shared.recordDocumentFailure(.exportSVG, in: reportActivity)
        }
        throw error
      }
      guard !closed, svgExportContext == context, let state else { return }
      if file.warningSummary.isEmpty { showRevision(state) }
      else {
        showNotice(file.warningSummary.map {
          "\($0.fileName) — \(svgEffectWarning): \($0.layers.joined(separator: ", "))"
        }.joined(separator: "\n"))
      }
    }
  }

  struct SavePanelLabels {
    let prompt: String
    let suffix: String
    let message: String

    func suggestion(for filename: String, fileExtension: String = "fig") -> String {
      let stem = [".fig", ".jam"].contains(where: filename.lowercased().hasSuffix)
        ? String(filename.dropLast(4)) : filename
      return stem + suffix + "." + fileExtension
    }
  }
  var savePanel = SavePanelLabels(prompt: "Save Copy", suffix: " copy",
                                  message: "Choose a new filename. Existing files cannot be replaced.")

  private func chooseSaveURL(_ window: NSWindow, name: String? = nil, fileExtension: String? = nil,
                             completion: @escaping (URL?) -> Void) {
    let fileExtension = fileExtension ?? state?.fileExtension ?? "fig"
    let panel = NSSavePanel()
    panel.allowedContentTypes = [UTType(filenameExtension: fileExtension) ?? .data]
    panel.allowsOtherFileTypes = false
    panel.nameFieldStringValue = savePanel.suggestion(for: name ?? filename, fileExtension: fileExtension)
    panel.prompt = savePanel.prompt
    panel.message = savePanel.message
    panel.beginSheetModal(for: window) { result in
      completion(result == .OK ? panel.url : nil)
    }
  }

  func save(to url: URL, closeAfter: Bool = false, target: String? = nil, roomID: String? = nil) {
    let id = target ?? active
    let background = id != active
    guard let state = background ? tabs[id]?.state : self.state,
          let engine = background ? tabs[id]?.engine : self.engine else { return }
    guard url.pathExtension.lowercased() == state.fileExtension else {
      let label = operationLabels["suffix"] ?? "Choose a filename ending in .fig."
      showNotice(label.replacingOccurrences(of: ".fig", with: "." + state.fileExtension), key: "suffix")
      return
    }
    var savedRevision: Int?
    run(onSuccess: { [weak self] in
      guard closeAfter, let self else { return }
      if background {
        if let state = self.state { self.showRevision(state) } else { self.showNotice("") }
      } else if self.active == id, self.state?.revision == savedRevision, self.state?.dirty == false {
        self.closeTab()
      }
    }) { [self] in
      finishingDocument = id
      defer { finishingDocument = nil }
      let grant = ScopedFile(url, access: .create)
      engine.scopedFiles.grant(grant)
      defer { engine.scopedFiles.revoke(grant.id) }
      var request: [String: Any] = ["op": "scopedSave", "id": grant.id,
                                    "revision": state.revision, "visit": state.visit]
      if let roomID { request["roomId"] = roomID }
      let ack: Snapshot
      do {
        ack = try await engine.request(request)
      } catch {
        if !closed, state.fileExtension == "fig", diagnosticsEnabled,
           (id == active ? self.engine : tabs[id]?.engine) === engine {
          try? await ScopedFileRecords.shared.recordDocumentFailure(.saveFIG, in: reportActivity)
        }
        throw error
      }
      guard !closed else { return }
      savedRevision = ack.revision
      if background {
        guard (roomID != nil || ack.revision == state.revision), !ack.dirty else {
          throw Failure("Copy not acknowledged")
        }
        if roomID != nil, automationRefreshes.contains(id), var tab = tabs[id] {
          try cacheRasters(ack, pictures: &tab.pictures, checks: &tab.checks)
          tab.state = ack
          tabs[id] = tab
        } else if let index = order.firstIndex(of: id) { removeTab(at: index) }
      } else {
        try show(ack)
      }
      await remember(url)
    }
  }
  private struct AppliedSnapshot: Decodable {
    let snapshot: Snapshot
    let typingRecorded: Bool?
    private enum CodingKeys: String, CodingKey { case typingRecorded }
    init(from decoder: Decoder) throws {
      snapshot = try Snapshot(from: decoder)
      typingRecorded = try decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(Bool.self, forKey: .typingRecorded)
    }
  }
  @discardableResult
  private func submit(_ intent: [String: Any], visibility: Int? = nil) async throws -> Bool? {
    guard let state, let engine else { return nil }
    let blurToken = sampleBlurToken
    let update: AppliedSnapshot = try await engine.request(["op": "apply", "intent": intent,
      "revision": state.revision, "visit": state.visit, "requestId": UUID().uuidString])
    guard !closed else { return nil }
    let result = update.snapshot
    let keepingPaintSample = blurToken != nil && sampleToken == blurToken && self.engine === engine &&
      intent["kind"] as? String == "formatText" && intent["toggle"] as? String == "decorationColor" &&
      intent["layer"] as? Bool == true && state.textTarget == intent["id"] as? String &&
      state.textTarget == result.textTarget && state.selection == result.selection &&
      state.page == result.page && state.visit == result.visit && state.activePane == result.activePane
    try show(result, keepingPaintSample: keepingPaintSample)
    selectedGuide = nil
    if visibility == guideVisibility, !hiddenGuides.contains(active),
       let kind = intent["kind"] as? String, ["addPageGuide", "addFrameGuide", "moveGuide"].contains(kind) {
      let owner = intent[kind == "moveGuide" ? "to" : "id"] as? String
      let guides = owner == nil ? result.guides : result.rows.first(where: { $0.id == owner })?.guides
      let local = kind == "moveGuide" && (intent["from"] as? String) == owner
      if let guides, let slot = local ? (intent["index"] as? Int) : guides.indices.last, guides.indices.contains(slot) {
        selectedGuide = GuideHit(owner: owner, index: slot, axis: guides[slot].axis)
      }
    }
    if intent["kind"] as? String == "create" { window?.makeFirstResponder(self) }
    return update.typingRecorded
  }

  private func apply(_ intent: [String: Any], startTyping: Bool = false) {
    guard state != nil else { return }
    let visibility = guideVisibility
    let onSuccess: (() -> Void)? = startTyping ? { [weak self] in
      guard let self, !self.closed, let id = self.state?.labelTarget, let engine = self.engine else { return }
      self.requestLabelSelection(id, engine: engine)
    } : nil
    run(onSuccess: onSuccess) { [self] in
      if let kind = intent["kind"] as? String, ["addPageGuide", "addFrameGuide"].contains(kind),
         state?.selection.isEmpty == false {
        try await submit(["kind": "select", "ids": [String]()])
      }
      try await submit(intent, visibility: visibility)
    }
  }
  func insert() {
    guard state?.tour == false, state?.boardMode == false else { return }
    apply(["kind": "create", "name": "Port witness", "x": 16, "y": 20, "width": 80, "height": 60])
  }
  func armPolygon() { armShape(.polygon) }
  func armStar() { armShape(.star) }
  private func armShape(_ shape: DrawShape) {
    guard state?.tour == false, state?.toolProfile?.allows(shape.rawValue) != false,
          !busy, start == nil, !hand, zoomKey == nil, resizing == nil, !canReplaceText,
          window?.makeFirstResponder(self) == true, !busy else { return }
    if penDraft != nil || pathEdit != nil { cancelOperation(nil) }
    else { clearHover() }
    drawTool = shape
  }
  func armVector(_ tool: VectorTool) {
    guard !closed, let state, !state.tour, !busy, start == nil, !hand, zoomKey == nil, resizing == nil,
          state.toolProfile?.allows(tool.rawValue) != false,
          !canReplaceText, !state.page.isEmpty, window?.makeFirstResponder(self) == true, !busy else { return }
    if penDraft != nil { cancelOperation(nil) }
    else { clearHover() }
    if tool != .pen { pathEdit = nil; needsDisplay = true }
    drawTool = tool == .pen ? .pen : .pencil
  }
  func vectorBoolean(_ operation: String) {
    guard !closed, let state, !state.tour, !busy, start == nil, resizing == nil,
          !state.page.isEmpty, state.selection.count >= 2 else { return }
    apply(["kind": "vector", "op": "boolean", "operation": operation, "ids": state.selection])
  }
  func vectorCommand(_ op: String) {
    if op == "vectorizeImage" {
      if let state { convertToVector(from: state) }
      return
    }
    guard !closed, let state, !state.tour, !busy, start == nil, resizing == nil,
          !state.page.isEmpty, !state.selection.isEmpty else { return }
    if op == "reverseOpenPath" {
      guard state.selection.count == 1, let id = state.selection.first else { return }
      apply(["kind": "vector", "op": op, "id": id])
      return
    }
    apply(["kind": "vector", "op": op, "ids": state.selection])
  }
  private func vectorizeCurrent(_ origin: Snapshot) -> Bool {
    guard !closed, let state, !state.tour, state.canVectorizeImage else { return false }
    return state.incarnation == origin.incarnation && state.page == origin.page &&
      state.visit == origin.visit && state.activePane == origin.activePane &&
      state.revision == origin.revision && state.selection == origin.selection
  }
  private func convertToVector(from origin: Snapshot) {
    guard !busy, start == nil, resizing == nil, vectorizeCurrent(origin), let engine,
          let provider = vectorizeProvider(), let id = origin.selection.first,
          vectorizing.insert(origin.incarnation).inserted else { return }
    Task { @MainActor in
      defer { vectorizing.remove(origin.incarnation) }
      do {
        guard let prepared = try await engine.prepareVectorizeImage(id, revision: origin.revision, visit: origin.visit),
              self.engine === engine, vectorizeCurrent(origin) else { return }
        let svg = try await provider(prepared.pngBytes)
        guard !busy, self.engine === engine, vectorizeCurrent(origin) else { return }
        run { [self] in
          guard self.engine === engine, vectorizeCurrent(origin) else { return }
          try await submit(["kind": "vector", "op": "vectorizeImage", "id": prepared.id,
                            "imageHash": prepared.imageHash, "svg": svg])
        }
      } catch {
        if self.engine === engine, vectorizeCurrent(origin) { showNotice(error.localizedDescription) }
      }
    }
  }
  @objc private func convertToVectorMenuItem(_ sender: NSMenuItem) {
    if let origin = sender.representedObject as? Snapshot { convertToVector(from: origin) }
  }
  private func showVectorizeMenu(_ event: NSEvent, id: String, pane: Int, page: String, incarnation: String) {
    guard !busy, let state, state.incarnation == incarnation, state.page == page, (state.activePane ?? 0) == pane,
          state.canVectorizeImage, state.selection == [id], !vectorizing.contains(incarnation),
          vectorizeProvider() != nil else { return }
    let menu = NSMenu()
    let item = menu.addItem(withTitle: "Convert to vector",
                            action: #selector(convertToVectorMenuItem(_:)), keyEquivalent: "")
    item.target = self
    item.representedObject = state
    presentVectorizeMenu(menu, event, self)
  }
  private func vectorCurrent(_ draft: VectorDraft) -> Bool {
    guard !closed, let state, active == draft.tab, state.page == draft.page,
          state.visit == draft.visit, state.revision == draft.revision,
          (state.activePane ?? 0) == draft.index,
          draft.path == nil || state.openVectorPath?.id == draft.path?.id else { return false }
    let surfaces = panes.isEmpty ? [singlePane] : panes
    return surfaces.indices.contains(draft.index) && surfaces[draft.index] == draft.pane
  }
  private func vectorPoint(_ point: CGPoint, in draft: VectorDraft) -> CGPoint {
    CGPoint(x: (point.x - draft.pane.origin.x) / draft.pane.scale,
            y: (point.y - draft.pane.origin.y) / draft.pane.scale)
  }
  private func extendPencil(_ point: CGPoint, straight: Bool, in draft: inout VectorDraft) {
    let world = vectorPoint(point, in: draft)
    if let last = draft.points.last, last.x != world.x || last.y != world.y {
      draft.points.append(VectorPoint(x: world.x, y: world.y))
    }
    draft.straight = straight
  }
  private func finishPen(closed: Bool) {
    guard let draft = penDraft else { return }
    let valid = !busy && vectorCurrent(draft)
    cancelOperation(nil)
    if valid && draft.path == nil && draft.points.count >= (closed ? 3 : 2) {
      apply(["kind": "vector", "op": "penCommit", "points": draft.points.map(\.payload), "closed": closed])
    }
  }
  private func enterPathEdit(in index: Int) -> Bool {
    guard !closed, !busy, start == nil, !hand, zoomKey == nil, resizing == nil,
          let state, !state.tour, let path = state.openVectorPath, index == (state.activePane ?? 0),
          window?.makeFirstResponder(self) == true, !busy else { return false }
    let pen = drawTool == .pen
    cancelOperation(nil)
    pathEdit = path.id
    if pen { drawTool = .pen }
    needsDisplay = true
    return true
  }
  private func endpointDistance(_ a: CGPoint, _ b: CGPoint, scale: CGFloat) -> CGFloat {
    hypot(a.x - b.x, a.y - b.y) * scale
  }
  private func pathEditHit(_ path: OpenVectorPath, at point: CGPoint, pane: Pane, index: Int, state: Snapshot) -> Bool {
    if let hit = state.layerHit(in: index, at: point, scale: pane.scale) { return hit.id == path.id }
    return path.hits(point, scale: pane.scale)
  }
  private func drawOpenVectorPath(_ network: OpenVectorPath, pane: Pane, endpoint: Int? = nil,
                                  cursor: CGPoint? = nil, tangent: CGVector? = nil) {
    func project(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: pane.origin.x + x * pane.scale, y: pane.origin.y + y * pane.scale)
    }
    Self.selectionColor.setStroke()
    Self.selectionColor.setFill()
    let path = NSBezierPath()
    path.lineWidth = 1
    let context = NSGraphicsContext.current?.cgContext
    context?.saveGState()
    context?.translateBy(x: pane.origin.x, y: pane.origin.y)
    context?.scaleBy(x: pane.scale, y: pane.scale)
    context?.setLineWidth(1 / pane.scale)
    context?.addPath(network.outline())
    context?.strokePath()
    context?.restoreGState()
    if let endpoint, let cursor {
      let from = network.vertices[endpoint]
      path.move(to: project(from.x, from.y))
      let to = project(cursor.x, cursor.y)
      if let tangent {
        path.curve(to: to, controlPoint1: project(from.x, from.y),
                   controlPoint2: project(cursor.x - tangent.dx, cursor.y - tangent.dy))
      } else { path.line(to: to) }
    }
    path.stroke()
    for end in network.endpoints {
      let center = project(end.x, end.y)
      NSBezierPath(ovalIn: CGRect(x: center.x - 3, y: center.y - 3, width: 6, height: 6)).fill()
    }
  }
  private func drawVectorDraft(_ draft: VectorDraft) {
    if let path = draft.path {
      drawOpenVectorPath(path, pane: draft.pane, endpoint: draft.endpoint, cursor: draft.cursor, tangent: draft.tangent)
      return
    }
    func project(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: draft.pane.origin.x + x * draft.pane.scale, y: draft.pane.origin.y + y * draft.pane.scale)
    }
    guard let first = draft.points.first, let last = draft.points.last else { return }
    Self.selectionColor.setStroke()
    Self.selectionColor.setFill()
    let path = NSBezierPath()
    path.lineWidth = 1
    path.move(to: project(first.x, first.y))
    if draft.straight {
      if abs(last.x - first.x) >= abs(last.y - first.y) { path.line(to: project(last.x, first.y)) }
      else { path.line(to: project(first.x, last.y)) }
    } else if draft.points.count > 1 {
      for i in 1..<draft.points.count {
        let previous = draft.points[i - 1], point = draft.points[i]
        let a = previous.tangent, b = point.tangent
        if a != nil || b != nil {
          path.curve(to: project(point.x, point.y),
                     controlPoint1: project(previous.x + (a?.dx ?? 0), previous.y + (a?.dy ?? 0)),
                     controlPoint2: project(point.x - (b?.dx ?? 0), point.y - (b?.dy ?? 0)))
        } else {
          path.line(to: project(point.x, point.y))
        }
      }
    }
    path.stroke()
    if draft.tool == .pen {
      if let cursor = draft.cursor {
        let guide = NSBezierPath()
        guide.lineWidth = 1
        guide.move(to: project(last.x, last.y))
        guide.line(to: project(cursor.x, cursor.y))
        guide.stroke()
      }
      func dot(_ center: CGPoint, _ radius: CGFloat) {
        NSBezierPath(ovalIn: CGRect(x: center.x - radius, y: center.y - radius,
                                    width: radius * 2, height: radius * 2)).fill()
      }
      for point in draft.points {
        if let tangent = point.tangent {
          let left = project(point.x - tangent.dx, point.y - tangent.dy)
          let right = project(point.x + tangent.dx, point.y + tangent.dy)
          let handle = NSBezierPath()
          handle.lineWidth = 1
          handle.move(to: left)
          handle.line(to: right)
          handle.stroke()
          dot(left, 2)
          dot(right, 2)
        }
        dot(project(point.x, point.y), 3)
      }
    }
  }
  func queueLabelHistory(_ kind: String) -> Bool {
    finishMarkedInput()
    guard rangeLink == nil, !closed else { return false }
    if measuringLabel || resumeWheelLabel != nil {
      labelEdits.append(.history(kind))
      return true
    }
    guard sendingWheel, afterEdit == nil, canReplaceText, let id = state?.labelTarget, let engine else { return false }
    requestLabelSelection(id, engine: engine, edit: .history(kind))
    return true
  }
  func history(_ kind: String, fromPalette: Bool = false) {
    if queueLabelHistory(kind) { return }
    guard (kind == "undo" ? state?.undo : state?.redo) != nil else { return }
    if sendingWheel {
      afterInspector { [weak self] in self?.history(kind, fromPalette: fromPalette) }
      return
    }
    if fromPalette { window?.makeFirstResponder(self) }
    guard !busy, !closed, start == nil else { return }
    applyingHistory = true
    if selectedText != nil, rangeLink == nil, let id = state?.labelTarget, let engine {
      requestLabelSelection(id, engine: engine, edit: .history(kind, retainCaret: true))
      return
    }
    apply(["kind": kind])
  }
  private func lengthDraft(_ i: Int, _ value: Double) -> String {
    if i == lineLimit { return String(Int(value)) }
    if textLengths.contains(i), let unit = workingUnit { return String(value) + (unit == "PERCENT" ? "%" : "px") }
    return String(value)
  }
  private func stepLength(_ i: Int, _ textView: NSTextView, _ selector: Selector) -> Bool {
    guard selector == #selector(NSResponder.moveUp(_:)) || selector == #selector(NSResponder.moveDown(_:)) else { return false }
    let direction = selector == #selector(NSResponder.moveUp(_:)) ? 1 : -1
    if let value = lengthNumber(i, textView.string, direction: direction) {
      textView.string = lengthDraft(i, value)
      textView.selectAll(nil)
      changedLength = lengthFields[i]
      previewLength(i, value)
    }
    return true
  }
  func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
    if imageCropFields.contains(where: { $0 === control }) {
      switch selector {
      case #selector(NSResponder.cancelOperation(_:)): cancelImageCrop()
      case #selector(NSResponder.insertNewline(_:)): applyImageCrop()
      default: return false
      }
      return true
    }
    if control === vectorRadius {
      switch selector {
      case #selector(NSResponder.cancelOperation(_:)): vectorRadiusDraft = nil
      case #selector(NSResponder.insertNewline(_:)): break
      default: return false
      }
      window?.makeFirstResponder(self)
      return true
    }
    if let field = control as? StyleField, field === colorHex || channels.contains(field) {
      switch selector {
      case #selector(NSResponder.cancelOperation(_:)): changedColor = nil
      case #selector(NSResponder.insertNewline(_:)): break
      case #selector(NSResponder.insertTab(_:)), #selector(NSResponder.insertBacktab(_:)):
        if styleRange == nil { return false }
      default: return false
      }
      finishPaint(field, textView.string, resume: true)
      return true
    }
    if let i = lengthFields.firstIndex(where: { $0 === control }) {
      if styleRange != nil {
        switch selector {
        case #selector(NSResponder.cancelOperation(_:)):
          if lengthModes.indices.contains(i), lengthFields[i].isScrubbing { holdingDragEscape = true }
          changedLength = nil
        case #selector(NSResponder.insertNewline(_:)), #selector(NSResponder.insertTab(_:)),
             #selector(NSResponder.insertBacktab(_:)): break
        default: return stepLength(i, textView, selector)
        }
        finishRangeLength(i, text: textView.string, resume: true)
        return true
      }
      switch selector {
      case #selector(NSResponder.cancelOperation(_:)):
        changedLength = nil
        window?.makeFirstResponder(self)
      case #selector(NSResponder.insertNewline(_:)):
        window?.makeFirstResponder(self)
      default: return stepLength(i, textView, selector)
      }
      return true
    }
    guard control === linkField else { return false }
    if rangeLink != nil {
      switch selector {
      case #selector(NSResponder.cancelOperation(_:)):
        endRangeLink(nil, resume: true)
      // AppKit can tab straight back into the same inspector field.
      // Finish on the board so the field never silently changes scope.
      case #selector(NSResponder.insertNewline(_:)), #selector(NSResponder.insertTab(_:)),
           #selector(NSResponder.insertBacktab(_:)):
        let input = textView.string
        if inspectedLink?.type == "NODE" { endRangeLink(nil, resume: true) }
        else if validLink?(input) == true { endRangeLink(.field(input), resume: true) }
        else { linkField.textColor = .systemRed }
      default: return false
      }
      return true
    }
    guard selector == #selector(NSResponder.cancelOperation(_:)) else { return false }
    invalidLinkDraft = nil
    textView.string = state?.textLink?.value ?? ""
    linkField.textColor = .labelColor
    window?.makeFirstResponder(self)
    if let state { publishHistory(state) }
    return true
  }
  private func beginRangeLink() {
    finishMarkedInput()
    rangeLink = RangeLink(selection: selectedText)
    inspect()
    needsLayout = true
    layoutSubtreeIfNeeded()
    linkField.selectText(nil)
    if let editor = linkField.currentEditor() {
      editor.isEditable = inspectedLink?.type != "NODE"
    } else {
      rangeLink = nil
      inspect()
    }
  }

  private enum LinkEdit {
    case field(String)
    case remove

    func applies(to selection: LabelSelection) -> Bool {
      switch self {
      case .field(let input):
        return selection.textLink?.type != "NODE" && input != (selection.textLink?.value ?? "")
      case .remove: return true
      }
    }
  }

  private func endRangeLink(_ edit: LinkEdit?, resume: Bool) {
    guard let draft = rangeLink, let id = state?.textTarget, let engine else { return }
    linkField.currentEditor()?.isEditable = true
    if resume {
      linkField.abortEditing()
      window?.makeFirstResponder(self)
    }
    rangeLink = nil
    inspect()
    needsLayout = true
    if let state { publishHistory(state) }
    selectedText = draft.selection
    requestingText = measuringLabel && resume
    needsDisplay = true
    // An unchanged field must not make the board busy during a press
    // that can start a move or a marquee.
    if let edit, draft.selection.map(edit.applies) ?? draft.typed {
      requestLabelSelection(id, engine: engine, edit: .format("link", nil, edit))
    }
    // Blur can move focus back to the board before the submission
    // returns. Field commands and Remove resume text editing.
    if !resume { clearSelectedText() }
  }

  @objc private func editLink(_ sender: NSControl) {
    if rangeLink != nil {
      let removing = sender === unlink
      let input = linkField.stringValue
      let edit: LinkEdit? = removing ? .remove : validLink?(input) == true ? .field(input) : nil
      endRangeLink(edit, resume: removing)
      return
    }
    guard !closed, start == nil, !busy || editingInspector, let state, let id = state.textTarget else { return }
    let removing = sender === unlink
    if removing { invalidLinkDraft = nil }
    if removing, linkField.currentEditor() != nil {
      // A button press need not end field editing. Discard even an
      // unsent draft so a later blur cannot put back the removed link.
      linkField.abortEditing()
      window?.makeFirstResponder(self)
    }
    let input = removing ? "" : linkField.stringValue
    guard removing || state.textLink?.type != "NODE" else { return }
    if !removing, input == (pendingLink ?? state.textLink?.value ?? "") {
      invalidLinkDraft = nil
      return
    }
    guard removing || validLink?(input) == true else {
      invalidLinkDraft = input
      linkField.textColor = .systemRed
      publishHistory(state)
      return
    }
    invalidLinkDraft = nil
    pendingLink = input
    queueInspector(.link(input), id: id)
  }

  // A Tab can submit both a position and a link before the first edit
  // returns. Keep their Undo order, then run the command that ended editing.
  private func queueInspector(_ edit: InspectorEdit, id: String? = nil) {
    inspectorEdits.append((id, edit))
    guard !editingInspector else { return }
    editingInspector = true
    run { [self] in
      while !closed, !inspectorEdits.isEmpty {
        let (id, edit) = inspectorEdits.removeFirst()
        switch edit {
        case .vectorRadius(let index, let radius):
          guard let id, state?.selected?.id == id else { continue }
          try await submit(["kind": "vector", "op": "setVertexCornerRadius", "id": id,
                            "vertexIndex": index, "radius": radius])
        case .positionSelection(let ids, let axis, let value):
          guard state?.selection == ids else { continue }
          try await submit(["kind": "positionSelection", "ids": ids, "axis": axis, "value": value])
        case .typography(let toggle, let value):
          guard let id, state?.textTarget == id else { continue }
          try await submit(["kind": "formatText", "id": id, "toggle": toggle, "layer": true,
                            "start": 0, "end": 0, "input": value.input])
        case .link(let input):
          guard let id, state?.textTarget == id else { continue }
          try await submit(["kind": "formatText", "id": id, "toggle": "link", "start": 0, "end": 0, "input": input])
          // Return can leave the shared field editor active. Normalize
          // its text only if the user has not started the next draft.
          if pendingLink == input, let editor = linkField.currentEditor(), editor.string == input {
            editor.string = state?.textLink?.value ?? ""
            editor.selectAll(nil)
          }
        }
      }
    }
  }
  @objc private func position(_ field: NSTextField) {
    let rows = positionRows
    guard !closed, start == nil, rows.contains(where: { $0.positionable == true }),
          let number = Double(field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)), number.isFinite else {
      inspect()
      return
    }
    // Blurring an unchanged field must leave the board ready for the next input.
    // A pending single-layer edit can still move away from this displayed value.
    if (rows.count > 1 || !busy), commonPosition(field, rows) == number { return }
    let axis = field === xField ? "x" : "y"
    guard let row = state?.selected, row.id == rangeLengthBlurTarget else {
      if !busy || editingInspector {
        queueInspector(.positionSelection(ids: state?.selection ?? [], axis: axis, value: number))
      }
      return
    }
    labelEdits.append(.position(axis: axis, value: number))
  }
  // AppKit sends plain keys to keyDown and command chords to performKeyEquivalent.
  var canvasAids: ((String) -> Void)?
  var hasSelection: ((Bool) -> Void)?
  var hasLayers: ((Bool) -> Void)?
  private func publishCanvasAids() {
    canvasAids?([("rulers", hiddenRulers), ("guides", hiddenGuides), ("pixel-grid", hiddenGrids)]
      .filter { !$0.1.contains(active) }.map(\.0).joined(separator: "|"))
  }
  func toggleCanvasAid(_ id: String) {
    guard !closed, state?.tour == false else { return }
    if id == "view-pixel-grid" {
      if !hiddenGrids.insert(active).inserted { hiddenGrids.remove(active) }
    } else {
      if guideDrag != nil { cancelOperation(nil) }
      if id == "view-guides" {
        guideVisibility += 1
        selectedGuide = nil
        if !hiddenGuides.insert(active).inserted { hiddenGuides.remove(active) }
      } else if !hiddenRulers.insert(active).inserted { hiddenRulers.remove(active) }
      clearHover()
    }
    publishCanvasAids()
    needsDisplay = true
  }
  private func viewShortcut(_ event: NSEvent) -> Bool {
    guard window?.firstResponder === self, let state, !state.tour else { return false }
    let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
    let key = event.charactersIgnoringModifiers
    let letter = typesOther(event, comma: false)
      ? [1: "s", 2: "d", 3: "f", 7: "x", 9: "v", 15: "r", 17: "t", 31: "o", 35: "p", 37: "l"][Int(event.keyCode)]
      : key?.lowercased()
    let shapes: [String: DrawShape] = ["r": .rectangle, "o": .ellipse, "l": .line, "f": .frame]
    let shortcut = letter.map { (flags == [.shift] ? "Shift+" : "") + $0.uppercased() }
    let modeKey = shortcut.flatMap { state.toolProfile?.toolKeys[$0] }
    let modeTool = modeKey.flatMap(DrawShape.init(rawValue:))
    var shape: DrawShape?
    if flags.isEmpty || flags == [.shift] {
      if state.boardMode || modeTool == .spec { shape = modeTool }
      else if flags == [.shift] { shape = letter == "s" ? .section : nil }
      else { shape = letter.flatMap { shapes[$0] } }
    }
    if state.boardMode, flags.isEmpty, modeKey == "SELECT" {
      if !event.isARepeat && drawTool != nil { cancelOperation(nil) }
    } else if !state.boardMode, (flags.isEmpty || flags == [.shift]), letter == "p" {
      if !event.isARepeat { armVector(flags == [.shift] ? .pencil : .pen) }
    } else if let shape {
      if !event.isARepeat { armShape(shape) }
    } else if flags == [.shift], event.keyCode == 5 || event.keyCode == 15 {
      if event.isARepeat {
        if guideDrag != nil { cancelOperation(nil) }
      } else { toggleCanvasAid(event.keyCode == 5 ? "view-guides" : "view-rulers") }
    } else if (flags == [.command, .shift] || flags == [.control, .shift]), event.keyCode == 39 {
      if !event.isARepeat { togglePixelSnap(nil) }
    } else if flags == [.shift], event.keyCode == 39 {
      if !event.isARepeat { toggleCanvasAid("view-pixel-grid") }
    } else if flags.isEmpty, event.keyCode == 116 || event.keyCode == 121 {
      changePage(next: event.keyCode == 121)
    } else if flags == [.command], event.keyCode == 42 {
      if !event.isARepeat { toggleUI() }
    } else if flags == [.command, .shift], event.keyCode == 42, (state.paneSelections?.count ?? 1) < 4 {
      split(down: false)
    } else if (flags == [.command] || flags == [.shift]), event.keyCode == 29 || event.keyCode == 18 {
      // The digit row can produce symbols on non-US layouts.
      zoomActive(to: event.keyCode == 29 ? 1 : nil)
    } else if flags == [.command] || flags == [.shift], event.keyCode == 19 {
      frameCommand("zoomSelection")
    } else if flags == [.command] || flags == [.command, .shift],
              typesOther(event, comma: false) ? event.keyCode == 0 : key?.lowercased() == "a" {
      if !event.isARepeat { selectLayers(flags == [.command] ? "selectAll" : "selectInverse") }
    } else if flags.isEmpty || flags == [.shift], event.keyCode == 45 {
      frameCommand(flags.isEmpty ? "nextFrame" : "previousFrame")
    } else if (flags == [.command] || flags == [.command, .shift] || flags == [.shift]),
              key == "=" || key == "+" || (flags.contains(.shift) && event.keyCode == 24) {
      stepZoom(out: false)
    } else if (flags.isEmpty || flags == [.command]), key == "-" {
      stepZoom(out: true)
    } else {
      return false
    }
    return true
  }

  // Exact traverses the workspace as one view. Keep its internal Tab stops local.
  // Exact moves between its own views only. From the canvas, Tab visits the
  // buttons of the font notice, then the dividers, then the toolbar.
  var noticeStops: (() -> [NSView])?
  func traverseStops(_ event: NSEvent, from view: NSView) -> Bool {
    let tools = inspectorScroll.isHidden ? [] : (boardTools.map { $0.1 } + [editSpecButton])
      .filter { !$0.isHidden && $0.isEnabled }
    let chatStops = inspectorScroll.isHidden ? [] : chat?.stops ?? []
    let stops: [NSView] = (noticeStops?() ?? []) + handles.prefix(dividers.count).map { $0 } + chatStops + tools
    guard event.keyCode == 48, event.modifierFlags.isDisjoint(with: [.command, .option, .control]),
          let window, !stops.isEmpty else { return false }
    guard window.firstResponder === view ||
          ((view as? NSTextField)?.currentEditor().map { window.firstResponder === $0 } ?? false) else { return false }
    let backwards = event.modifierFlags.contains(.shift)
    if view === self && backwards { return false }
    let next = (stops.firstIndex(where: { $0 === view }) ?? -1) + (backwards ? -1 : 1)
    if next < 0 { window.makeFirstResponder(self) }
    else if next < stops.count {
      window.makeFirstResponder(stops[next])
      if chatStops.contains(stops[next]) {
        let stop = stops[next]
        inspectorContent.revealInspectorControl((stop as? NSTextView)?.enclosingScrollView ?? stop)
      }
    }
    else { focusToolbar?(active) }
    return true
  }

  private var steppingSibling = false

  private func selectionKey(_ event: NSEvent) -> Bool {
    // Don't let a second Tab fall through to the split divider before
    // the worker acknowledges the first step.
    if steppingSibling, event.keyCode == 48, window?.firstResponder === self,
       event.modifierFlags.isDisjoint(with: [.command, .control, .option]) { return true }
    guard window?.firstResponder === self, let state, !state.tour,
          !state.selection.isEmpty, (!busy || sendingWheel), start == nil, resizing == nil else { return false }
    func select(_ ids: [String]) {
      guard event.keyCode == 48 || !event.isARepeat else { return }
      let pane = state.activePane
      afterInspector { [weak self] in
        guard let self else { return }
        if let pane, pane != self.state?.activePane {
          self.paneCommand("focusPane", index: pane, ids: ids)
        } else {
          self.apply(["kind": "select", "ids": ids])
        }
        if event.keyCode == 48 && self.busy { self.steppingSibling = true }
      }
    }
    let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
    if state.boardMode && flags.isEmpty && [51, 117].contains(event.keyCode) && !hand && zoomKey == nil,
       state.selection.count == 1, let row = state.selected, row.locked != true {
      if !event.isARepeat { apply(["kind": "delete", "id": row.id]) }
      return true
    }
    if flags.isEmpty && [36, 76].contains(event.keyCode) && state.specTarget != nil && !hand && zoomKey == nil {
      if !event.isARepeat { editSpecSource() }
      return true
    }
    if event.keyCode == 53 && flags.isEmpty {
      select([])
      return true
    }
    if event.keyCode == 48, flags.isEmpty || flags == [.shift], !hand, zoomKey == nil {
      let step = flags.contains(.shift) ? 1 : -1
      let ids = state.selection.map { id in
        let parent = state.rows.parentOf(id)
        let siblings = parent?.contents ?? parent?.parts ?? state.rows
        guard let i = siblings.firstIndex(where: { $0.id == id }) else { return id }
        return siblings[(i + step + siblings.count) % siblings.count].id
      }
      guard ids != state.selection else { return false }
      select(ids)
      return true
    }
    if (event.keyCode == 36 || event.keyCode == 76), flags.isEmpty, let id = state.labelTarget,
       !busy, !hand, zoomKey == nil, let engine {
      guard !event.isARepeat, selectedText == nil else { return true }
      clearHover()
      openingReturn = event.keyCode
      requestLabelSelection(id, engine: engine)
      return true
    }
    guard (event.keyCode == 36 || event.keyCode == 76), flags.isEmpty || flags == [.shift],
          state.rows.contains(where: \.opened) else { return false }
    var ids = [String]()
    for id in state.selection {
      if flags.contains(.shift) {
        let parent = state.rows.layer(id)?.selectionParent ?? state.rows.parentOf(id)?.id ?? id
        if !ids.contains(parent) { ids.append(parent) }
      } else if let layer = state.rows.layer(id), let children = layer.parts ?? layer.contents {
        ids.append(contentsOf: children.map(\.id))
      } else {
        ids.append(id)
      }
    }
    guard ids != state.selection else { return false }
    select(ids)
    return true
  }

  private func nudge(_ event: NSEvent) -> Bool {
    guard !closed, (123...126).contains(event.keyCode), window?.firstResponder === self,
          event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
          let state, !state.tour, start == nil, resizing == nil, !hand, zoomKey == nil,
          selectedText == nil else { return false }
    let ids = state.selection.filter { state.rows.layer($0)?.nudgable == true }
    guard !ids.isEmpty else { return false }
    let tab = active, pane = state.activePane, visit = state.visit
    let time = event.timestamp
    let id: String
    if let previous = nudgeGesture, previous.tab == tab, previous.pane == pane, previous.visit == visit,
       previous.ids == ids, (0..<0.3).contains(time - previous.time) {
      id = previous.id
    } else { id = UUID().uuidString }
    let step = event.modifierFlags.contains(.shift) ? 10 : 1
    let intent: [String: Any] = ["kind": "translateSelection", "ids": ids, "gesture": id,
      "dx": event.keyCode == 123 ? -step : event.keyCode == 124 ? step : 0,
      "dy": event.keyCode == 126 ? -step : event.keyCode == 125 ? step : 0]
    if nudging {
      pendingNudges.append(intent)
    } else if !busy {
      pendingNudges.append(intent)
      nudging = true
      run { [self] in
        defer { nudging = false; pendingNudges.removeAll() }
        while !closed, !pendingNudges.isEmpty, active == tab, self.state?.visit == visit,
              self.state?.activePane == pane, self.state?.selection == state.selection {
          try await submit(pendingNudges.removeFirst())
        }
      }
    } else { return true }
    nudgeGesture = (id, time, tab, visit, pane, ids)
    return true
  }

  override func resignFirstResponder() -> Bool {
    roomPinPress = nil
    cancelLayerPress()
    finishMarkedInput()
    clearSelectedText()
    hand = false
    zoomKey = nil
    if start != nil || drawTool != nil { cancelOperation(nil) }
    return super.resignFirstResponder()
  }

  override func flagsChanged(with event: NSEvent) {
    updateDuplicate(event.modifierFlags)
    if let start, let resize = resizeDraft, let point = resize.point {
      resizeDraft?.box = resize.bounds(from: start, to: point, shift: event.modifierFlags.contains(.shift))
      needsDisplay = true
    }
    if pencilDraft != nil {
      pencilDraft?.straight = event.modifierFlags.contains(.shift)
      needsDisplay = true
    }
    if let start, let draw = shapeDraft, let point = draw.point {
      shapeDraft?.geometry = draw.geometry(from: start, to: point, constrain: event.modifierFlags.contains(.shift))
      needsDisplay = true
    }
    if zoomKey != nil || toolZoom != nil {
      zoomOutCursor = event.modifierFlags.contains(.option)
      toolZoom?.out = zoomOutCursor
    }
    if !busy, let hoverLocation {
      updateHover(at: hoverLocation, command: event.modifierFlags.contains(.command))
    }
    super.flagsChanged(with: event)
  }

  private var openingReturn: UInt16?
  private var holdingDragEscape = false
  override func keyUp(with event: NSEvent) {
    if event.keyCode == 53 { holdingDragEscape = false }
    if openingReturn == event.keyCode { openingReturn = nil }
    if zoomKey == event.keyCode { zoomKey = nil; return }
    if event.keyCode == 49 && hand { hand = false; return }
    super.keyUp(with: event)
  }

  // AppKit can give a range for the next syllable before the preceding
  // insertion has returned. Check it against the range at execution.
  private struct InputRange {
    var start: Int?
    var length: Int?
    func matches(_ base: LabelSelection) -> Bool {
      (start == nil || start == base.start) && (length == nil || length == base.end - base.start)
    }
  }
  private struct MarkedInput {
    let expected: InputRange
    let token = UUID()
    let text: String
    let selected: NSRange
    var base: LabelSelection?
  }
  private var markedInput: MarkedInput? { didSet { inspectTypography() } }
  private var markedPreview: LabelPreview?
  private var markedPicture: (NSImage, CGPoint)?
  private func picture(_ id: String) -> (NSImage, CGPoint)? {
    if let decorationPicture, decorationPicture.rasterId == id { return decorationPicture.picture }
    return markedPreview?.rasterId == id ? markedPicture : pictures[id]
  }
  private func discardPreview() {
    markedInput = nil
    if markedPreview != nil {
      markedPreview = nil
      markedPicture = nil
      needsDisplay = true
    }
  }
  func hasMarkedText() -> Bool { markedInput != nil }
  func markedRange() -> NSRange {
    guard let mark = markedInput, let base = mark.base else { return NSRange(location: NSNotFound, length: 0) }
    return NSRange(location: base.start, length: mark.text.utf16.count)
  }
  func selectedRange() -> NSRange {
    if let mark = markedInput, let base = mark.base {
      return NSRange(location: base.start + mark.selected.location, length: mark.selected.length)
    }
    guard let base = selectedText else { return NSRange(location: NSNotFound, length: 0) }
    return NSRange(location: base.start, length: base.end - base.start)
  }
  func validAttributesForMarkedText() -> [NSAttributedString.Key] { [] }
  func attributedSubstring(forProposedRange range: NSRange, actualRange: NSRangePointer?) -> NSAttributedString? {
    let text: NSString
    if let mark = markedInput, let base = mark.base {
      text = (base.text as NSString).replacingCharacters(
        in: NSRange(location: base.start, length: base.end - base.start), with: mark.text) as NSString
    } else if let base = selectedText { text = base.text as NSString }
    else { return nil }
    guard range.location >= 0, range.location < text.length, range.length > 0 else { return nil }
    let valid = NSRange(location: range.location, length: min(range.length, text.length - range.location))
    let result = text.rangeOfComposedCharacterSequences(for: valid)
    actualRange?.pointee = result
    return NSAttributedString(string: text.substring(with: result))
  }
  func firstRect(forCharacterRange range: NSRange, actualRange: NSRangePointer?) -> NSRect {
    guard let window, let state, let row = state.selected,
          let selection = markedPreview?.selection ?? markedInput?.base ?? selectedText else { return .zero }
    let index = state.activePane ?? 0, surfaces = panes.isEmpty ? [singlePane] : panes
    guard surfaces.indices.contains(index) else { return .zero }
    let rect: CGRect
    if let caret = selection.caret {
      rect = CGRect(x: caret.x, y: caret.y0, width: 1 / surfaces[index].scale, height: caret.y1 - caret.y0)
    } else if let segment = selection.pathCaret {
      let width = 1 / surfaces[index].scale
      rect = CGRect(x: min(segment.from.x, segment.to.x), y: min(segment.from.y, segment.to.y),
                    width: max(width, abs(segment.to.x - segment.from.x)), height: max(width, abs(segment.to.y - segment.from.y)))
    } else if let quad = selection.pathQuads?.first {
      rect = quad.reduce(CGRect.null) { $0.union(CGRect(x: $1.x, y: $1.y, width: 0, height: 0)) }
    } else if let box = selection.rects.first {
      rect = CGRect(x: box.x, y: box.y, width: box.width, height: box.height)
    } else { return .zero }
    let delta = displayedPan(in: index)
    let box = surfaces[index].project(rect.applying(row.transform(at: row.box.origin, using: selection.axes)))
    actualRange?.pointee = selectedRange()
    return window.convertToScreen(convert(box.offsetBy(dx: delta.x, dy: delta.y), to: nil))
  }
  func characterIndex(for point: NSPoint) -> Int { NSNotFound }
  private func inputRange(_ range: NSRange) -> InputRange? {
    var expected = markedInput?.expected ?? InputRange()
    guard range.location != NSNotFound else { return expected }
    guard range.location >= 0, range.length >= 0,
          expected.start == nil || expected.start == range.location else { return nil }
    expected.start = range.location
    if let mark = markedInput {
      guard range.length == mark.text.utf16.count else { return nil }
    } else { expected.length = range.length }
    if let base = markedInput?.base ?? selectedText, !expected.matches(base) { return nil }
    return expected
  }
  func setMarkedText(_ value: Any, selectedRange selected: NSRange, replacementRange: NSRange) {
    guard canReplaceText, !sendingWheel || resumeWheelLabel != nil || afterEdit == nil,
          let id = state?.labelTarget, let engine, let expected = inputRange(replacementRange),
          let text = (value as? NSAttributedString)?.string ?? (value as? String) else { return }
    guard !text.isEmpty else { discardPreview(); return }
    guard !text.utf8.contains(0), selected.location >= 0, selected.location <= text.utf16.count,
          selected.length >= 0, selected.length <= text.utf16.count - selected.location else { return }
    let mark = MarkedInput(expected: expected, text: text, selected: selected, base: markedInput?.base ?? selectedText)
    markedInput = mark
    if case .mark = labelEdits.last { labelEdits.removeLast() }
    requestLabelSelection(id, engine: engine, edit: .mark(mark.token))
  }
  private func finishMarkedInput(notify: Bool = true) {
    guard let mark = markedInput, let id = state?.labelTarget, let engine else { return }
    // A middle-button pan can keep the composition active until blur.
    if panDrag != nil { cancelOperation(nil) }
    discardPreview()
    requestLabelSelection(id, engine: engine, edit: .replace(mark.text, typed: true, expected: mark.expected))
    if notify { inputContext?.discardMarkedText() }
  }
  func unmarkText() { finishMarkedInput(notify: false) }

  // Only execute commands the input method passes back. Return may
  // instead confirm a candidate without inserting a line break.
  override func doCommand(by selector: Selector) {
    guard canReplaceText, let id = state?.labelTarget, let engine else { return super.doCommand(by: selector) }
    let command = NSStringFromSelector(selector)
    switch command {
    case "insertNewline:", "insertLineBreak:", "insertNewlineIgnoringFieldEditor:":
      requestLabelSelection(id, engine: engine, edit: .replace("\n"))
    case "deleteBackward:", "deleteForward:":
      requestLabelSelection(id, engine: engine, edit: .move(command == "deleteBackward:" ? "backward" : "forward", true))
      requestLabelSelection(id, engine: engine, edit: .replace(""))
    case "insertTab:", "insertBacktab:":
      let backwards = command == "insertBacktab:"
      let text = backwards ? "\u{19}" : "\t"
      if let window, let event = NSEvent.keyEvent(with: .keyDown, location: .zero,
        modifierFlags: backwards ? .shift : [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, characters: text,
        charactersIgnoringModifiers: text, isARepeat: false, keyCode: 48), handleTab(event) { return }
      super.doCommand(by: selector)
    case "cancelOperation:":
      discardPreview()
    default:
      if let edit = forwardedMovement(command) { requestLabelSelection(id, engine: engine, edit: edit) }
      else { super.doCommand(by: selector) }
    }
  }
  private func forwardedMovement(_ selector: String) -> LabelEdit? {
    let suffix = "AndModifySelection:"
    let extend = selector.hasSuffix(suffix)
    let command = extend ? selector.dropLast(suffix.count) : selector.dropLast()
    let motion: String
    switch command {
    case "moveLeft": motion = "left"
    case "moveRight": motion = "right"
    case "moveUp": motion = "up"
    case "moveDown": motion = "down"
    case "moveWordLeft": motion = "wordLeft"
    case "moveWordRight": motion = "wordRight"
    case "moveToBeginningOfLine", "moveToLeftEndOfLine": motion = "start"
    case "moveToEndOfLine", "moveToRightEndOfLine": motion = "end"
    default: return nil
    }
    return .move(motion, extend)
  }
  func insertText(_ value: Any, replacementRange: NSRange) {
    guard canReplaceText, let expected = inputRange(replacementRange),
          let text = (value as? NSAttributedString)?.string ?? (value as? String),
          !text.utf8.contains(0) else { return }
    discardPreview()
    guard !text.isEmpty, let id = state?.labelTarget, let engine else { return }
    requestLabelSelection(id, engine: engine, edit: .replace(text, typed: true, expected: expected))
  }
  override func insertText(_ value: Any) {
    guard canReplaceText else { return super.insertText(value) }
    insertText(value, replacementRange: NSRange(location: NSNotFound, length: 0))
  }
  private func labelInputKey(_ event: NSEvent) -> Bool {
    let printable = event.modifierFlags.isDisjoint(with: [.command, .control]) &&
      event.characters?.unicodeScalars.first.map { $0.value >= 32 && $0.value != 127 &&
        !(0xF700...0xF8FF).contains($0.value) } == true
    let deadKey = event.characters == "" && event.modifierFlags.isDisjoint(with: [.command, .control, .function]) &&
      ![48, 53, 116, 121].contains(event.keyCode)
    return printable || deadKey
  }

  override func keyDown(with event: NSEvent) {
    if event.keyCode == 53 {
      if roomPinPress != nil {
        roomPinPress = nil
        holdingDragEscape = true
        return
      }
      followRoomPeer(nil)
      if layerPress != nil { cancelLayerPress(); return }
      if holdingDragEscape && event.isARepeat { return }
      holdingDragEscape = false
    }
    if sampleToken != nil {
      cancelPaintSample()
      if event.keyCode == 53 { return }
    }
    if hasMarkedText() {
      if event.keyCode == 53 {
        discardPreview()
        inputContext?.discardMarkedText()
      } else { interpretKeyEvents([event]) }
      return
    }
    if editLabelKey(event) || moveLabel(event) { return }
    // Let AppKit interpret printable keys, including Space and the
    // canvas tool letters. Marked text has a separate input protocol.
    let input = labelInputKey(event)
    // A matching second press may still be waiting on layer selection.
    // Replay only editing keys, and only after the label is confirmed.
    if openingKeys != nil, window?.firstResponder === self, window?.attachedSheet == nil,
       input || [36, 76, 51, 117, 123, 124, 125, 126, 115, 119].contains(event.keyCode) {
      openingKeys?.append(event)
      return
    }
    if canReplaceText, input {
      interpretKeyEvents([event])
      return
    }
    if event.keyCode == 53, openingKeys != nil || requestingText || selectedText != nil {
      clearSelectedText()
      if let state { showRevision(state) }
      return
    }
    if event.charactersIgnoringModifiers?.lowercased() == "c",
       event.modifierFlags.intersection([.command, .control, .option, .shift]) == .shift,
       window?.firstResponder === self, room?.hasDocument == true, state?.tour == false {
      if !event.isARepeat { toggleRoomComments() }
      return
    }
    if event.charactersIgnoringModifiers?.lowercased() == "z",
       event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
       state?.tour == false, window?.firstResponder === self {
      if !hand && !event.isARepeat && start == nil && resizing == nil {
        clearHover()
        zoomOutCursor = false
        zoomKey = event.keyCode
      }
      return
    }
    if zoomKey == nil, event.keyCode == 49, event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
       state?.tour == false, window?.firstResponder === self {
      if !event.isARepeat && start == nil && resizing == nil {
        clearHover()
        hand = true
      }
      return
    }
    if event.keyCode == 48 && handleTab(event) { return }
    if event.keyCode == 53 && (start != nil || drawTool != nil || pathEdit != nil) {
      cancelOperation(nil)
    } else if (event.keyCode == 36 || event.keyCode == 76),
              event.modifierFlags.intersection([.command, .control, .option, .shift]).isEmpty,
              let draft = penDraft, draft.index == (state?.activePane ?? 0) {
      if !event.isARepeat && start == nil { finishPen(closed: false) }
      return
    } else if (event.keyCode == 36 || event.keyCode == 76), !event.isARepeat,
              event.modifierFlags.intersection([.command, .control, .option, .shift]).isEmpty,
              drawTool == nil || drawTool == .pen, enterPathEdit(in: state?.activePane ?? 0) {
      return
    } else if let source = selectedGuide, window?.firstResponder === self, state?.tour == false,
              !hiddenGuides.contains(active), start == nil, resizing == nil,
              event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
              [51, 117].contains(event.keyCode) || (event.keyCode == 53 && !event.modifierFlags.contains(.shift)) {
      guard !event.isARepeat else { return }
      if busy {
        guard clearingGuideLayers, afterEdit == nil else { return }
        afterEdit = { [weak self] in
          guard let self, self.selectedGuide == source, self.window?.firstResponder === self else { return }
          self.keyDown(with: event)
        }
        return
      }
      if event.keyCode == 53 { selectedGuide = nil; return }
      var intent: [String: Any] = ["kind": "removeGuide", "index": source.index]
      if let owner = source.owner { intent["from"] = owner }
      apply(intent)
    } else if !nudge(event) && !selectionKey(event) && !viewShortcut(event) {
      super.keyDown(with: event)
    }
  }
  var runShortcut: ((String) -> Void)?
  private func handleTab(_ event: NSEvent) -> Bool {
    if event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
       window?.firstResponder === self, let id = state?.textTarget, let engine,
       requestingText || selectedText?.touchesList(state?.listParagraphs) == true {
      requestLabelSelection(id, engine: engine, edit: .format(event.modifierFlags.contains(.shift) ? "outdent" : "indent", event))
      return true
    }
    return selectionKey(event) || traverseStops(event, from: self)
  }
  // Other scripts type their own letters, so use the key's position. An accented
  // Latin letter is its own key. Comma has no letter to compare.
  private func typesOther(_ event: NSEvent, comma: Bool) -> Bool {
    guard let key = event.charactersIgnoringModifiers?.unicodeScalars.first?.value, key > 0x7F else { return false }
    return (comma && event.keyCode == 43) || !(key < 0x250 || (0x1E00...0x1EFF).contains(key))
  }
  // Exact matches shortcuts by character. The board gets the rest here, whatever
  // has focus. Declining Cmd+W would let the menu bar close the window.
  private func fileCommand(_ event: NSEvent) -> String? {
    let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
    // AppKit types Shift+Tab as a back-tab.
    if event.keyCode == 48, flags == [.control, .shift] { return "previous-tab" }
    if event.keyCode == 1, flags == [.command, .shift], typesOther(event, comma: false) { return "save-as" }
    guard flags == .command, typesOther(event, comma: true) else { return nil }
    return [45: "new-design", 17: "new-tab", 31: "open", 1: "save-copy", 13: "close-tab", 43: "settings"][event.keyCode]
  }
  private func labelFormat(_ event: NSEvent, _ modifiers: NSEvent.ModifierFlags) -> String? {
    if modifiers == .command && copyKey(event) { return nil }
    let code = event.keyCode
    if modifiers == .command || modifiers == .control {
      return [11: "bold", 34: "italic", 32: "underline"][code]
    }
    if modifiers == [.command, .shift] || modifiers == [.control, .shift] {
      return [26: "numbers", 28: "bullets"][code]
    }
    return nil
  }
  private var labelSession = UUID().uuidString
  private var typingGroup: (key: String, origin: LabelSelection)?
  private var measuringLabel = false
  private var rangeLengthBlurTarget: String?
  private enum LabelEdit {
    case mark(UUID)
    case paste(() -> String?)
    case transfer(cut: Bool, write: (NSPasteboardItem) -> Bool)
    case replace(String, typed: Bool = false, expected: InputRange? = nil)
    case switchTo(String, CGPoint)
    case point(CGPoint, word: Bool, extend: Bool, dragging: Bool = false)
    case move(String, Bool)
    case format(String, NSEvent?, LinkEdit? = nil, value: TypographyValue? = nil)
    case position(axis: String, value: Double)
    case history(String, retainCaret: Bool = false)

    var isPreview: Bool {
      if case .mark = self { return true }
      return false
    }
    var continuesTyping: Bool {
      if case .replace(_, true, _) = self { return true }
      return isPreview
    }
  }
  private var labelEdits = [LabelEdit]()
  // A second press can arrive while the original label is still selected.
  private var destinationLabel: String?
  private func editLabelKey(_ event: NSEvent) -> Bool {
    guard canReplaceText, let id = state?.labelTarget, let engine else { return false }
    let flags = event.modifierFlags
    switch event.keyCode {
    case 36, 76:
      if event.isARepeat, openingReturn == event.keyCode { return true }
      openingReturn = nil
      requestLabelSelection(id, engine: engine, edit: .replace("\n"))
    case 51, 117:
      let forward = event.keyCode == 117
      if !flags.isDisjoint(with: [.command, .control]) {
        requestLabelSelection(id, engine: engine, edit: .move(forward ? "end" : "start", true))
      } else if flags.contains(.option) {
        requestLabelSelection(id, engine: engine, edit: .move(forward ? "wordRight" : "wordLeft", true))
      }
      requestLabelSelection(id, engine: engine, edit: .move(forward ? "forward" : "backward", true))
      requestLabelSelection(id, engine: engine, edit: .replace(""))
    default: return false
    }
    return true
  }
  private func moveLabel(_ event: NSEvent) -> Bool {
    guard requestingText || selectedText != nil, !closed, window?.firstResponder === self,
          window?.attachedSheet == nil, let id = state?.labelTarget, let engine else { return false }
    let flags = event.modifierFlags
    let command = !flags.isDisjoint(with: [.command, .control])
    let motion: String
    switch event.keyCode {
    case 123: motion = command ? "start" : flags.contains(.option) ? "wordLeft" : "left"
    case 124: motion = command ? "end" : flags.contains(.option) ? "wordRight" : "right"
    case 125: motion = "down"
    case 126: motion = "up"
    case 115: motion = "start"
    case 119: motion = "end"
    default:
      guard command, flags.isDisjoint(with: [.option, .shift]), textShortcut(event, "a", code: 0)
        else { return false }
      motion = "all"
    }
    requestLabelSelection(id, engine: engine, edit: .move(motion, flags.contains(.shift)))
    return true
  }
  private func requestLabelSelection(_ id: String, engine: Engine, edit: LabelEdit? = nil, rangeLengthBlur: Bool = false) {
    guard !closed, measuringLabel || (!busy && start == nil) ||
      (sendingWheel && selectedText != nil && edit != nil) else { return }
    if let edit {
      if sendingWheel && resumeWheelLabel == nil {
        guard afterEdit == nil, let selection = selectedText else { return }
        resumeWheelLabel = { [weak self] in
          guard let self, !self.closed,
                self.state?.labelTarget == id, !self.labelEdits.isEmpty else {
            self?.labelEdits.removeAll()
            self?.typingGroup = nil
            self?.destinationLabel = nil
            return false
          }
          self.measureLabel(id, engine: engine, selection: selection,
                            keepEditing: self.selectedText != nil && self.canReplaceText, rangeLengthBlur: rangeLengthBlur)
          return true
        }
      }
      if !edit.isPreview { finishMarkedInput() }
      labelEdits.append(edit)
    }
    else {
      labelSession = UUID().uuidString
      typingGroup = nil
    }
    if !measuringLabel && !sendingWheel {
      measureLabel(id, engine: engine, selection: selectedText, rangeLengthBlur: rangeLengthBlur)
    }
  }

  private func measureLabel(_ id: String, engine: Engine, selection: LabelSelection?, keepEditing: Bool = true,
                            rangeLengthBlur: Bool) {
    measuringLabel = true
    if rangeLengthBlur { rangeLengthBlurTarget = id }
    var current = selection
    var beforeHistory: LabelSelection?
    var caretAfterHistory: (selection: LabelSelection, collapse: Bool)?
    run { [self] in
      // A positionless measurement selects everything. Keep the exact
      // ranges on either side of edits that this queue can undo or redo.
      var id = id
      typealias Change = (before: LabelSelection, after: LabelSelection)
      var undo = [Change](), redo = [Change]()
      var grouped: String?
      var droppedTyping = false
      defer {
        if let draft = rangeLink, draft.selection == nil {
          linkField.abortEditing()
          rangeLink = nil
        }
        measuringLabel = false
        rangeLengthBlurTarget = nil
        needsLayout = true
        destinationLabel = nil
        if selectedText == nil { typingGroup = nil; discardPreview() }
        labelEdits.removeAll()
        requestingText = false
      }
      // Rebuild the selection after layout changes. Commands received while
      // waiting for Enter or an earlier format keep their own Undo steps.
      while !closed, let state {
        let typingOrigin = typingGroup?.origin
        if labelEdits.first?.continuesTyping == false { typingGroup = nil }
        if case .history(let kind, let retainCaret) = labelEdits.first {
          labelEdits.removeFirst()
          if (kind == "undo" ? state.undo : state.redo) != nil {
            try await submit(["kind": kind])
            if retainCaret || (kind == "undo" && undo.isEmpty && droppedTyping), let current {
              droppedTyping = false
              caretAfterHistory = (current, !retainCaret)
              if requestingText, let updated = self.state, updated.labelTarget != id, updated.rows.layer(id) != nil {
                try await submit(["kind": "select", "ids": [id]])
              }
            } else if kind == "undo", let change = undo.popLast() {
              redo.append(change)
              beforeHistory = change.before
            } else if kind == "redo", let change = redo.popLast() {
              undo.append(change)
              beforeHistory = change.after
            } else {
              if let current { beforeHistory = kind == "undo" ? typingOrigin ?? current : current }
              undo.removeAll()
              redo.removeAll()
            }
            current = nil
          }
          continue
        }
        guard state.labelTarget == id else { return }
        if case .position(let axis, let value) = labelEdits.first {
          labelEdits.removeFirst()
          if state.selection == [id] {
            try await submit(["kind": "positionSelection", "ids": [id], "axis": axis, "value": value])
          }
          continue
        }
        if let range = current, case .mark(let token) = labelEdits.first {
          labelEdits.removeFirst()
          guard markedInput?.token == token else { continue }
          guard markedInput?.expected.matches(range) == true else { discardPreview(); continue }
          markedInput?.base = range
          guard let mark = markedInput else { continue }
          guard range.allowsReplacement(mark.text) else { discardPreview(); continue }
          let preview = try await engine.preview(mark.text, in: range, selected: mark.selected, state: state, textSession: labelSession)
          guard !closed else { return }
          if markedInput?.token == token, requestingText {
            markedPicture = nil
            if let image = preview.image {
              guard let pixels = NSImage(data: image.data) else { throw Failure("Invalid marked text preview") }
              markedPicture = (pixels, CGPoint(x: image.dx, y: image.dy))
            }
            markedPreview = preview
            needsDisplay = true
            inputContext?.invalidateCharacterCoordinates()
          }
          if !labelEdits.isEmpty { continue }
          finishLabelMeasurement(range, state)
          return
        }
        if case .switchTo(let target, let point) = labelEdits.first {
          labelEdits.removeFirst()
          try await submit(["kind": "select", "ids": [target]])
          guard !closed, let updated = self.state, updated.labelTarget == target else { return }
          id = target
          labelSession = UUID().uuidString
          undo.removeAll()
          redo.removeAll()
          beforeHistory = nil
          caretAfterHistory = nil
          droppedTyping = false
          let placed: LabelSelection = try await engine.request(["op": "selectText", "id": id,
            "revision": updated.revision, "visit": updated.visit,
            "point": ["x": point.x, "y": point.y, "word": false] as [String: Any]])
          guard !closed else { return }
          current = placed
          if !labelEdits.isEmpty { continue }
          finishLabelMeasurement(placed, updated)
          return
        }
        if current != nil, case .paste(let read) = labelEdits.first {
          labelEdits.removeFirst()
          if let text = read(), !text.isEmpty, !text.utf8.contains(0) {
            labelEdits.insert(.replace(text), at: 0)
          }
          continue
        }
        if let range = current, case .transfer(let cut, let write) = labelEdits.first {
          labelEdits.removeFirst()
          if cut && !range.allowsReplacement("") { continue }
          if let item = copyItem(range), write(item), cut {
            labelEdits.insert(.replace(""), at: 0)
          }
          continue
        }
        if let range = current, case .replace(let replacement, let typed, let expected) = labelEdits.first {
          labelEdits.removeFirst()
          guard expected?.matches(range) != false, range.allowsReplacement(replacement) else { continue }
          if range.start == range.end && replacement.isEmpty { continue }
          var intent: [String: Any] = ["kind": "replaceText", "id": id, "start": range.start,
                                       "end": range.end, "text": replacement, "textSession": labelSession]
          if typed {
            if typingGroup == nil { typingGroup = (UUID().uuidString, range) }
            intent["typing"] = typingGroup?.key
          }
          let typingRecorded = try await submit(intent)
          guard !closed, let updated = self.state, updated.labelTarget == id else { return }
          let offset = range.start + replacement.utf16.count
          var result: LabelSelection = try await engine.request(["op": "selectText", "id": id,
            "revision": updated.revision, "visit": updated.visit,
            "position": ["motion": "retain", "extend": false, "offset": offset, "anchor": offset] as [String: Any]])
          guard !closed else { return }
          if state.revision != updated.revision {
            if let typingGroup, typed {
              if grouped == typingGroup.key { undo.removeLast() }
              if typingRecorded == false {
                grouped = nil
                self.typingGroup = nil
                droppedTyping = true
              } else {
                grouped = typingGroup.key
                undo.append((typingGroup.origin, result))
              }
            } else {
              undo.append((range, result))
            }
            redo.removeAll()
          }
          var latest = updated
          if typed, replacement == " ", updated.boardMode, updated.textTarget == id,
             result.offset == result.anchor, (0...result.text.utf16.count).contains(result.offset) {
            let offset = result.offset
            let text = result.text as NSString
            let newline = text.range(of: "\n", options: .backwards, range: NSRange(location: 0, length: offset))
            let first = newline.location == NSNotFound ? 0 : newline.location + 1
            let prefix = text.substring(with: NSRange(location: first, length: offset - first))
            if ["- ", "* ", "1. ", "[] ", "[ ] ", "[x] "].contains(prefix) {
              try await submit(["kind": "boardListShorthand", "id": id, "caret": offset])
              guard !closed, let converted = self.state, converted.labelTarget == id else { return }
              latest = converted
              if converted.revision != updated.revision {
                let plain = result
                result = try await engine.request(["op": "selectText", "id": id,
                  "revision": converted.revision, "visit": converted.visit,
                  "position": ["motion": "retain", "extend": false, "offset": first, "anchor": first] as [String: Any]])
                guard !closed else { return }
                undo.append((plain, result))
                self.typingGroup = nil
                grouped = nil
                redo.removeAll()
              }
            }
          }
          current = result
          if !labelEdits.isEmpty { continue }
          finishLabelMeasurement(result, latest)
          return
        }
        if let current, case .format(let toggle, let tab, let link, let value) = labelEdits.first {
          labelEdits.removeFirst()
          if let tab {
            // A pending list toggle can turn every line plain. Decide
            // against the resulting snapshot before consuming Tab.
            if !current.touchesList(state.listParagraphs) {
              if !labelEdits.isEmpty { continue }
              if requestingText, afterEdit == nil {
                afterEdit = { [weak self] in
                  guard let self, self.window?.firstResponder === self else { return }
                  self.keyDown(with: tab)
                }
              }
              showRevision(state)
              return
            }
          }
          var intent: [String: Any] = ["kind": "formatText", "id": id, "toggle": toggle,
                                       "start": current.start, "end": current.end]
          if let value { intent["input"] = value.input }
          // Only Remove can clear a layer destination. An early field
          // submission may arrive before its destination is known.
          if let link {
            guard link.applies(to: current) else { continue }
            switch link {
            case .field(let input): intent["input"] = input
            case .remove: intent["input"] = ""
            }
          }
          try await submit(intent)
          if state.revision != self.state?.revision {
            undo.append((current, current))
            redo.removeAll()
          }
          continue
        }
        var request: [String: Any] = ["op": "selectText", "id": id, "revision": state.revision, "visit": state.visit]
        if let current, case .point(let world, let word, let extend, _) = labelEdits.first {
          labelEdits.removeFirst()
          var point: [String: Any] = ["x": world.x, "y": world.y, "word": word]
          if extend && !word { point["anchor"] = current.anchor }
          request["point"] = point
        } else if let current {
          var motion = "retain", extend = false
          if case .move(let next, let shift) = labelEdits.first {
            labelEdits.removeFirst()
            motion = next
            extend = shift
          }
          if motion != "all" {
            request["position"] = ["motion": motion, "extend": extend, "offset": current.offset, "anchor": current.anchor] as [String: Any]
          }
        }
        var selection: LabelSelection = try await engine.request(request)
        guard !closed else { return }
        if let (prior, collapse) = caretAfterHistory {
          caretAfterHistory = nil
          var offset = prior.offset, anchor = prior.anchor
          if collapse || !prior.text.utf16.elementsEqual(selection.text.utf16) {
            let text = selection.text as NSString
            offset = min(offset, text.length)
            if offset < text.length { offset = text.rangeOfComposedCharacterSequence(at: offset).location }
            anchor = offset
          }
          request["position"] = ["motion": "retain", "extend": false, "offset": offset, "anchor": anchor] as [String: Any]
          selection = try await engine.request(request)
          guard !closed else { return }
        }
        if let prior = beforeHistory {
          beforeHistory = nil
          // History outside this queue may have changed the text. Never
          // turn an unknown caret into an implicit Select All for Paste.
          guard prior.text.utf16.elementsEqual(selection.text.utf16) else {
            showRevision(state)
            return
          }
          current = prior
          continue
        }
        current = selection
        if !labelEdits.isEmpty { continue }
        finishLabelMeasurement(selection, state)
        return
      }
    }
    requestingText = keepEditing
  }
  private func finishLabelMeasurement(_ selection: LabelSelection, _ state: Snapshot) {
    showRevision(state)
    if rangeLink != nil {
      rangeLink?.selection = selection
      if rangeLink?.typed == false || selection.textLink?.type == "NODE" {
        let editor = linkField.currentEditor()
        editor?.string = selection.textLink?.value ?? ""
        editor?.selectAll(nil)
        editor?.isEditable = selection.textLink?.type != "NODE"
      }
      needsLayout = true
      return
    }
    guard requestingText, window?.firstResponder === self else { return }
    selectedText = selection
    needsDisplay = true
  }
  private func textCopy() -> NSPasteboardItem? {
    guard !closed, window?.firstResponder === self, let selectedText else { return nil }
    return copyItem(selectedText)
  }
  private func copyItem(_ selection: LabelSelection) -> NSPasteboardItem? {
    guard let text = selection.selectedString else { return nil }
    let item = NSPasteboardItem()
    return item.setString(text, forType: .string) ? item : nil
  }
  private func copyKey(_ event: NSEvent) -> Bool {
    textShortcut(event, "c", code: 8)
  }
  private func textShortcut(_ event: NSEvent, _ letter: String, code: UInt16) -> Bool {
    if event.modifierFlags.contains(.command), let key = event.characters?.lowercased(),
       key.utf8.count == 1, let ascii = key.utf8.first, (97...122).contains(ascii) {
      return key == letter
    }
    return event.charactersIgnoringModifiers?.lowercased() == letter ||
      (event.keyCode == code && typesOther(event, comma: false))
  }
  private var canReplaceText: Bool {
    !closed && start == nil && window?.firstResponder === self && window?.attachedSheet == nil &&
      (requestingText || selectedText != nil) && state?.labelTarget != nil && engine != nil
  }
  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    switch item.action {
    case #selector(NSText.copy(_:)), #selector(NSText.cut(_:)):
      return canReplaceText ? requestingText || selectedText?.selectedString != nil
        : canvasTransferFocused && state?.selection.isEmpty == false
    case #selector(NSText.paste(_:)): return canReplaceText || canvasTransferFocused
    default: return true
    }
  }
  private static func writeText(_ item: NSPasteboardItem) -> Bool {
    NSPasteboard.general.clearContents()
    return NSPasteboard.general.writeObjects([item])
  }
  private var canvasTransferFocused: Bool {
    canTransferCanvas && window?.firstResponder === self
  }
  var canvasClipboard: () -> NSPasteboard = { .general }
  @objc func copy(_ sender: Any?) {
    if canReplaceText { transferLabel(cut: false, write: Self.writeText) }
    else if canvasTransferFocused, state?.selection.isEmpty == false { transferCanvas("copy", board: canvasClipboard()) }
  }
  @objc func cut(_ sender: Any?) {
    if canReplaceText { transferLabel(cut: true, write: Self.writeText) }
    else if canvasTransferFocused, state?.selection.isEmpty == false { transferCanvas("cut", board: canvasClipboard()) }
  }
  private func transferLabel(cut: Bool, write: @escaping (NSPasteboardItem) -> Bool) {
    finishMarkedInput()
    guard canReplaceText, let id = state?.labelTarget, let engine else { return }
    if requestingText || resumeWheelLabel != nil {
      requestLabelSelection(id, engine: engine, edit: .transfer(cut: cut, write: write))
    } else if !cut || selectedText?.allowsReplacement("") == true, let item = textCopy(), write(item), cut {
      requestLabelSelection(id, engine: engine, edit: .replace(""))
    }
  }
  @objc func paste(_ sender: Any?) {
    if canReplaceText { pasteLabel(NSPasteboard.general.string(forType: .string)) }
    else if canvasTransferFocused { transferCanvas("paste", board: canvasClipboard()) }
  }
  private func pasteLabel(_ read: @autoclosure @escaping () -> String?) {
    guard canReplaceText, let id = state?.labelTarget, let engine else { return }
    // Normally snapshot the clipboard at the key press. A pending Copy
    // or Cut must write its selection first.
    if labelEdits.contains(where: { if case .transfer = $0 { return true }; return false }) {
      labelEdits.append(.paste(read))
      return
    }
    guard let text = read(), !text.isEmpty, !text.utf8.contains(0) else { return }
    requestLabelSelection(id, engine: engine, edit: .replace(text))
  }
  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    let modifiers = event.modifierFlags.intersection([.command, .control, .option, .shift])
    if hasMarkedText(), modifiers.isDisjoint(with: [.command, .control]) { return false }
    if !modifiers.isEmpty, moveLabel(event) { return true }
    if modifiers == [.command, .shift], !canReplaceText, canvasTransferFocused,
       textShortcut(event, "v", code: 9) {
      if !event.isARepeat { transferCanvas("paste", board: canvasClipboard(), pasteInPlace: true) }
      return true
    }
    if modifiers == .command, canReplaceText || canvasTransferFocused {
      if textShortcut(event, "x", code: 7) {
        if !event.isARepeat { cut(nil) }
        return true
      }
      if textShortcut(event, "v", code: 9) {
        if !event.isARepeat { paste(nil) }
        return true
      }
    }
    // A character shortcut such as Dvorak C can share a physical key
    // with a formatting command. Keep the platform Copy action first.
    if window?.attachedSheet == nil, modifiers == .command,
       copyKey(event), window?.firstResponder === self,
       requestingText || selectedText?.selectedString != nil ||
       (canvasTransferFocused && state?.selection.isEmpty == false) {
      if !event.isARepeat { copy(nil) }
      return true
    }
    if event.keyCode == 40, modifiers == .command || modifiers == .control,
       canReplaceText, !panelsHidden, state?.tour == false {
      if state?.textTarget != nil, !event.isARepeat { beginRangeLink() }
      return true
    }
    if !closed, window?.attachedSheet == nil, window?.firstResponder === self,
       requestingText || selectedText != nil, let id = state?.textTarget, let engine,
       let toggle = labelFormat(event, modifiers) {
      if !event.isARepeat { requestLabelSelection(id, engine: engine, edit: .format(toggle, nil)) }
      return true
    }
    if !closed, window?.attachedSheet == nil, let command = fileCommand(event) {
      runShortcut?(command)
      return true
    }
    // Let keyDown interpret the character or composition starter before
    // a Shift shortcut on the same physical key can change the canvas.
    if (canReplaceText || openingKeys != nil), labelInputKey(event) { return false }
    if viewShortcut(event) { return true }
    let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
    guard window?.firstResponder === self, state?.tour == false,
          let key = event.charactersIgnoringModifiers?.lowercased(),
          (key == "z" && (flags == [.command] || flags == [.command, .shift])) ||
          (key == "y" && flags == [.command]) else { return super.performKeyEquivalent(with: event) }
    history(key == "y" || flags.contains(.shift) ? "redo" : "undo")
    return true
  }
  // Keep precise wheel input while a previous request is crossing the engine
  // boundary. Drain the most recently touched pane last to activate it.
  private struct WheelStep {
    let index: Int
    var delta = CGPoint.zero
    var anchor: CGPoint?
    var factor: CGFloat = 1
    var tool = false
    var centeredBox: CGRect?
    var mapZoom: [(point: CGPoint, factor: CGFloat)] = []
  }
  private var wheelSteps: [WheelStep] = []
  private var pendingPan: WheelStep?

  private func displayedPan(in index: Int) -> CGPoint {
    if let panDrag, panDrag.index == index { return panDrag.delta }
    if let pendingPan, pendingPan.index == index { return pendingPan.delta }
    return .zero
  }
  private var sendingWheel = false
  private var wheelCommitPending = false
  private var resumeWheelLabel: (() -> Bool)?

  override func scrollWheel(with event: NSEvent) {
    let point = convert(event.locationInWindow, from: nil)
    // wheel.ts normalizes lines to 40 points on Mac before applying
    // the canvas or minimap limits. Precise deltas are already points.
    let unit: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 40
    wheelInput(at: point, dx: unit * event.scrollingDeltaX, dy: unit * event.scrollingDeltaY,
               flags: event.modifierFlags)
  }

  private func mapPoint(at point: CGPoint) -> CGPoint? {
    guard showMinimap, let state else { return nil }
    layoutSubtreeIfNeeded()
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let i = surfaces.firstIndex(where: { $0.bounds.contains(point) }) else { return nil }
    let area = surfaces[i].bounds
    guard point.y >= area.maxY - 132, point.x >= area.maxX - 172 || point.x <= area.minX + 180,
          let map = overview(surfaces[i], i, state)?.map, map.bounds.contains(point) else { return nil }
    return CGPoint(x: (point.x - map.origin.x) / map.scale, y: (point.y - map.origin.y) / map.scale)
  }

  private func wheelInput(at point: CGPoint, dx: CGFloat, dy: CGFloat, flags: NSEvent.ModifierFlags) {
    guard dx.isFinite, dy.isFinite, dx != 0 || dy != 0 else { return }
    // AppKit reports content motion, opposite DOM wheel deltas.
    if let world = mapPoint(at: point) {
      if dy != 0 { queueNavigation(at: point, zoom: min(1.25, max(0.75, exp(dy / 50))), world: world) }
      return
    }
    if !flags.intersection([.control, .command]).isEmpty {
      let exponent = flags.contains(.control) ? log(2.0) / 50 : 0.005
      let factor = exp(min(log(10.0), max(-log(10.0), Double(dy) * exponent * zoomSpeed)))
      queueNavigation(at: point, zoom: factor)
    } else {
      queueNavigation(at: point, dx: dx, dy: dy, shift: flags.contains(.shift))
    }
  }

  override func magnify(with event: NSEvent) {
    magnifyInput(at: convert(event.locationInWindow, from: nil), delta: event.magnification)
  }

  private func magnifyInput(at point: CGPoint, delta: CGFloat) {
    // AppKit gives incremental magnification. Apply the same exponent
    // as the web gesture handler to each relative scale.
    guard delta.isFinite, delta > -1, delta != 0 else { return }
    let factor = pow(1 + delta, 2 * log(2.0) * zoomSpeed)
    guard factor.isFinite, factor > 0 else { return }
    queueNavigation(at: point, zoom: factor)
  }

  private func queueNavigation(at point: CGPoint, dx: CGFloat = 0, dy: CGFloat = 0,
                               shift: Bool = false, zoom: CGFloat? = nil, world: CGPoint? = nil) {
    guard !closed, state?.tour == false, start == nil, resizing == nil, roomPinPress == nil,
          !busy || wheelCommitPending || (sendingWheel && afterEdit == nil && resumeWheelLabel == nil),
          !inspectorFocused else { return }
    layoutSubtreeIfNeeded()
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let index = surfaces.firstIndex(where: { $0.bounds.contains(point) }),
          surfaces[index].scale >= minZoom else { return }
    followRoomPeer(nil)
    var step = WheelStep(index: index)
    if let slot = wheelSteps.lastIndex(where: { $0.index == index }),
       !wheelSteps[slot].tool, wheelSteps[slot].mapZoom.isEmpty == (world == nil) {
      step = wheelSteps.remove(at: slot)
    }
    if let world, let zoom {
      step.mapZoom.append((world, zoom))
    } else if let zoom {
      step.factor *= zoom
      step.anchor = point
    } else {
      let horizontal = shift && abs(dy) > abs(dx)
      let x = horizontal ? dy : dx, y = horizontal ? 0 : dy
      let factor = min(2, 120 / hypot(x, y))
      step.delta.x += x * factor
      step.delta.y += y * factor
    }
    wheelSteps.append(step)
    hoverLocation = world == nil ? convert(point, to: nil) : nil
    if !sendingWheel { flushWheel() }
  }

  private func flushWheel(then command: (() -> Void)? = nil) {
    guard !busy, start == nil, !wheelSteps.isEmpty, let engine, let state, !closed else {
      command?()
      return
    }
    // Commit before capturing the revision used by zoomPane. A pan
    // keeps its screen offset visible until the camera reply arrives.
    if hasMarkedText() {
      wheelCommitPending = true
      if let command { afterEdit = command }
      finishMarkedInput()
      if !busy { wheelCommitPending = false }
      return
    }
    layoutSubtreeIfNeeded()
    let step = wheelSteps.removeFirst()
    let index = step.index
    let pane = panes.isEmpty ? singlePane : panes[index]
    var zoom = min(256, max(minZoom, pane.scale * step.factor))
    // As on web, zoom takes precedence over pan in a mixed batch.
    func center(_ middle: CGFloat, _ offset: CGFloat, _ delta: CGFloat, _ anchor: CGFloat?) -> CGFloat {
      guard let anchor else { return (middle - offset - delta) / pane.scale }
      return (anchor - offset) / pane.scale + (middle - anchor) / zoom
    }
    var x = center(pane.bounds.midX, pane.origin.x, step.delta.x, step.anchor?.x)
    var y = center(pane.bounds.midY, pane.origin.y, step.delta.y, step.anchor?.y)
    // Resolve against the camera returned by the previous request, keeping
    // the world anchor seen by each event even if the map refits.
    for (point, factor) in step.mapZoom {
      let next = min(256, max(minZoom, zoom * factor))
      x = point.x + (x - point.x) * zoom / next
      y = point.y + (y - point.y) * zoom / next
      zoom = next
    }
    if let box = step.centeredBox {
      x = (box.midX - pane.origin.x) / pane.scale
      y = (box.midY - pane.origin.y) / pane.scale
    }
    let camera = ["x": x, "y": y, "zoom": zoom]
    clearHover(resetPointer: false)
    sendingWheel = true
    if let command { afterEdit = { [weak self] in self?.flushWheel(then: command) } }
    run(keepingLabel: index == (state.activePane ?? 0)) { [self] in
      defer {
        sendingWheel = false
        resumeWheelLabel = nil
        if pendingPan != nil {
          pendingPan = nil
          needsDisplay = true
        }
      }
      do {
        let result: Snapshot = try await engine.request(["op": "zoomPane", "revision": state.revision,
          "visit": state.visit, "index": index, "camera": camera])
        guard !closed else { return }
        anchors.removeValue(forKey: index)
        try show(result)
        if selectedText != nil { inputContext?.invalidateCharacterCoordinates() }
        // Give the first queued command priority over residual momentum.
        if command != nil { return }
        if let resume = resumeWheelLabel {
          let command = afterEdit
          afterEdit = { [weak self] in
            if resume() { self?.afterEdit = command }
            else { command?() }
          }
          wheelSteps.removeAll()
        } else if afterEdit == nil {
          afterEdit = { [weak self] in self?.flushWheel() }
        } else {
          wheelSteps.removeAll()
        }
      } catch {
        wheelSteps.removeAll()
        if !labelEdits.isEmpty {
          labelEdits.removeAll()
          destinationLabel = nil
          if selectedText == nil { typingGroup = nil }
          discardPreview()
        }
        throw error
      }
    }
  }

  override func otherMouseDown(with event: NSEvent) {
    guard event.buttonNumber == 2 else { return super.otherMouseDown(with: event) }
    beginPan(event, middle: true)
  }

  private func beginPan(_ event: NSEvent, middle: Bool) {
    guard !closed, state?.tour == false, !busy, start == nil, resizing == nil, roomPinPress == nil,
          !inspectorFocused else { return }
    layoutSubtreeIfNeeded()
    let point = convert(event.locationInWindow, from: nil)
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let index = surfaces.firstIndex(where: { $0.bounds.contains(point) }),
          surfaces[index].scale >= minZoom, window?.makeFirstResponder(self) == true else { return }
    followRoomPeer(nil)
    cancelPaintSample()
    clearHover()
    start = point
    panDrag = (index, .zero, middle)
  }

  override func otherMouseDragged(with event: NSEvent) {
    guard event.buttonNumber == 2 else { return super.otherMouseDragged(with: event) }
    if panDrag?.middle == true { updatePan(event) }
  }

  private func updatePan(_ event: NSEvent) {
    guard let start, panDrag != nil else { return }
    let point = convert(event.locationInWindow, from: nil)
    if let grab = mapGrab {
      panDrag?.delta = CGPoint(x: (start.x - point.x + grab.offset.x) * grab.ratio,
                               y: (start.y - point.y + grab.offset.y) * grab.ratio)
    } else {
      panDrag?.delta = CGPoint(x: point.x - start.x, y: point.y - start.y)
    }
    needsDisplay = true
  }

  override func otherMouseUp(with event: NSEvent) {
    guard event.buttonNumber == 2 else { return super.otherMouseUp(with: event) }
    if panDrag?.middle == true { finishPan() }
  }

  private func finishPan() {
    guard let drag = panDrag else { return }
    let fromMap = mapGrab != nil
    cancelOperation(nil)
    if drag.delta == .zero {
      if drag.index != (state?.activePane ?? 0) {
        paneCommand("focusPane", index: drag.index)
        if fromMap && busy { activatingMap = drag.index }
      }
      return
    }
    // Use the same camera commit as wheel navigation with raw screen motion.
    var step = WheelStep(index: drag.index)
    step.delta = drag.delta
    // Keep the preview visible during the asynchronous camera request.
    pendingPan = step
    wheelSteps.append(step)
    flushWheel()
  }

  private func minimapMenu(at point: CGPoint) -> NSMenu? {
    guard mapPoint(at: point) != nil else { return nil }
    let menu = NSMenu()
    let hide = menu.addItem(withTitle: minimapLabels[1], action: #selector(toggleMinimap(_:)), keyEquivalent: "")
    hide.target = self
    return menu
  }

  override func rightMouseDown(with event: NSEvent) {
    canvasPress(event, secondary: true)
  }

  override func mouseDown(with event: NSEvent) {
    canvasPress(event, secondary: event.modifierFlags.contains(.control))
  }

  private func checklistHit(_ point: CGPoint, target: Layer?, rows: [Layer]) -> (String, Int)? {
    if let row = target, let start = checks[row.id]?.paragraph(at: point, in: row, outside: false) {
      return (row.id, start)
    }
    for row in rows where row.id != target?.id {
      if let markers = checks[row.id], markers.hanging > 0,
         let start = markers.paragraph(at: point, in: row, outside: true) { return (row.id, start) }
    }
    return nil
  }

  private func tick(_ hit: (String, Int), pane: Int, page: String) {
    let target = (id: hit.0, start: hit.1, pane: pane, page: page)
    if let ticks { ticks.targets.append(target); return }
    guard let engine else { return }
    let batch = ChecklistPresses()
    batch.targets.append(target)
    ticks = batch
    afterInspector { [weak self] in
      guard let self, self.window?.makeFirstResponder(self) == true else { return }
      self.run { [self] in
        var index = 0
        while index < batch.targets.count, !self.closed, self.engine === engine, let current = self.state {
          let (id, start, pane, page) = batch.targets[index]
          index += 1
          guard (0..<(current.paneSelections?.count ?? 1)).contains(pane),
                (current.panePages?[pane].page ?? current.page) == page else { continue }
          if pane != (current.activePane ?? 0) {
            let result: Snapshot = try await engine.request(["op": "focusPane", "index": pane,
              "revision": current.revision, "visit": current.visit])
            guard !self.closed, self.engine === engine else { return }
            try self.show(result)
          }
          guard let active = self.state, (active.activePane ?? 0) == pane, active.page == page,
                active.rows.contains(where: { $0.id == id }) else { continue }
          try await self.submit(["kind": "formatText", "id": id, "toggle": "check", "start": start, "end": start])
        }
        self.ticks = nil
      }
    }
  }

  private func openLabel(_ id: String, in index: Int) {
    guard let state, !state.tour, state.labelTarget == id, index == (state.activePane ?? 0),
          window?.firstResponder === self, !hand, zoomKey == nil, let engine else { return }
    openingReturn = nil
    requestLabelSelection(id, engine: engine)
  }

  private func placeLabelCaret(_ event: NSEvent, preview: LabelPreview?) -> Bool {
    guard canReplaceText, !hand, zoomKey == nil, panDrag == nil, resizing == nil,
          !sendingWheel || resumeWheelLabel != nil || afterEdit == nil,
          let state, let id = destinationLabel ?? state.labelTarget,
          let row = state.rows.layer(id) ?? (state.textTarget == id ? state.selected : nil),
          let engine else { return false }
    let index = state.activePane ?? 0
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard surfaces.indices.contains(index) else { return false }
    let pane = surfaces[index], p = convert(event.locationInWindow, from: nil)
    guard pane.bounds.contains(p), pane.scale >= minZoom,
          overview(pane, index, state)?.map.bounds.contains(p) != true,
          busy || !editableGuides(in: index, state: state) || guideHit(p, in: pane, state: state) == nil,
          !rulersVisible || (p.x >= pane.bounds.minX + 20 && p.y >= pane.bounds.minY + 20) else { return false }
    let delta = displayedPan(in: index)
    let world = CGPoint(x: (p.x - pane.origin.x - delta.x) / pane.scale,
                        y: (p.y - pane.origin.y - delta.y) / pane.scale)
    var localBox = row.localBox
    if let preview, preview.id == id { localBox.size = preview.size }
    let axes = preview?.id == id ? preview?.selection.axes : nil
    if !localBox.contains(world.applying(row.transform(at: row.box.origin, using: axes).inverted())) {
      guard let target = state.layerHit(in: index, at: world, scale: pane.scale),
            target.id != id, target.editableText == true,
            event.modifierFlags.contains(.shift) || checklistHit(world, target: target, rows: state.rows) == nil else { return false }
      clearHover()
      destinationLabel = target.id
      requestLabelSelection(id, engine: engine, edit: .switchTo(target.id, world))
      if event.clickCount == 1 { labelDrag = (target.id, index, world) }
      return true
    }
    guard event.modifierFlags.contains(.shift) || checklistHit(world, target: row, rows: state.rows) == nil else { return false }
    clearHover()
    let edit: LabelEdit = event.clickCount >= 3 ? .move("all", false)
      : .point(world, word: event.clickCount == 2, extend: event.modifierFlags.contains(.shift))
    requestLabelSelection(id, engine: engine, edit: edit)
    if event.clickCount == 1 { labelDrag = (id, index, world) }
    return true
  }

  private var labelDrag: (id: String, index: Int, world: CGPoint)?
  private func extendLabelDrag(_ event: NSEvent) {
    guard let drag = labelDrag, canReplaceText, let state, let engine,
          (destinationLabel ?? state.labelTarget) == drag.id, (state.activePane ?? 0) == drag.index else {
      labelDrag = nil
      return
    }
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard surfaces.indices.contains(drag.index) else { labelDrag = nil; return }
    let pane = surfaces[drag.index], p = convert(event.locationInWindow, from: nil)
    let delta = displayedPan(in: drag.index)
    let world = CGPoint(x: (p.x - pane.origin.x - delta.x) / pane.scale,
                        y: (p.y - pane.origin.y - delta.y) / pane.scale)
    guard world != drag.world else { return }
    // Keep the initial press and intervening edits in order. A newer
    // drag replaces only the last unmeasured move of this gesture.
    if case .point(_, _, _, true) = labelEdits.last { labelEdits.removeLast() }
    requestLabelSelection(drag.id, engine: engine, edit: .point(world, word: false, extend: true, dragging: true))
    labelDrag = (drag.id, drag.index, world)
  }

  var presentRoomPinMenu: (NSMenu, NSEvent, NSView) -> Void = {
    NSMenu.popUpContextMenu($0, with: $1, for: $2)
  }

  var presentRoomThreadMenu: (NSMenu, NSButton) -> Void = { menu, button in
    let edge = button.isFlipped ? button.bounds.maxY + 4 : button.bounds.minY - 4
    menu.popUp(positioning: nil, at: NSPoint(x: 0, y: edge), in: button)
  }

  private struct PinMenuTarget {
    let pin: RoomPinSelection
    let visit, paneCount: Int
    var resolved: Bool
    var source: (view: String, button: NSButton)?
  }
  private weak var roomPinMenu: NSMenu?
  private var pinDeletion: (target: PinMenuTarget, alert: NSAlert)?
  var presentPinDeletion: (NSAlert, NSWindow, @escaping (NSApplication.ModalResponse) -> Void) -> Void = {
    $0.beginSheetModal(for: $1, completionHandler: $2)
  }

  private func insertResolution(_ target: PinMenuTarget, in menu: NSMenu) {
    let title = target.resolved ? roomLabels["reopen"] ?? "Reopen" : roomLabels["resolve"] ?? "Resolve"
    let item = menu.insertItem(withTitle: title, action: #selector(resolvePin(_:)), keyEquivalent: "", at: 0)
    item.target = self
    item.representedObject = target
  }

  private func menuThread(_ target: PinMenuTarget) -> RoomComment? {
    let pin = target.pin
    guard !closed, active == pin.tab, room?.id == pin.room, let state, !state.tour,
          (state.paneSelections?.count ?? 1) == target.paneCount,
          (state.panePages?[pin.pane].page ?? state.page) == pin.page,
          (state.paneVisits?[pin.pane] ?? state.visit) == target.visit else { return nil }
    // A canvas menu can target an inactive pane. Share belongs to the open editor only.
    if let source = target.source {
      guard state.view == source.view, (state.activePane ?? 0) == pin.pane,
            openRoomThread == pin.thread else { return nil }
    } else if hideRoomComments { return nil }
    return roomComments(on: pin.page).first { $0.id == pin.thread }
  }

  private func refreshRoomPinMenu() {
    if let pending = pinDeletion, menuThread(pending.target) == nil {
      pinDeletion = nil
      let sheet = pending.alert.window
      sheet.sheetParent?.endSheet(sheet, returnCode: .cancel)
    }
    guard let menu = roomPinMenu, let item = menu.items.first,
          let target = item.representedObject as? PinMenuTarget else { return }
    guard let thread = menuThread(target) else {
      menu.cancelTracking()
      menu.removeAllItems()
      return
    }
    guard thread.resolved != target.resolved else { return }
    // Never turn a held Resolve into Reopen on mouse-up.
    if menu.highlightedItem === item { menu.cancelTracking() }
    menu.removeItem(item)
    var updated = target
    updated.resolved = thread.resolved
    insertResolution(updated, in: menu)
  }

  @objc private func resolvePin(_ item: NSMenuItem) {
    guard let menu = roomPinMenu, item === menu.items.first, let target = item.representedObject as? PinMenuTarget,
          let engine else { return }
    let apply = { [weak self, weak engine] in
      guard let self, let engine, self.engine === engine,
            roomPinMenu === menu, item === menu.items.first,
            menuThread(target)?.resolved == target.resolved else { return }
      let pin = target.pin
      run(keepingLabel: true) {
        _ = try await engine.setRoomCommentResolved(!target.resolved, roomId: pin.room, pageId: pin.page,
                                                  visit: target.visit, threadId: pin.thread, pane: pin.pane)
      }
    }
    // The peer's reply can reach Share before the canvas snapshot arrives.
    if busy && afterEdit == nil { afterEdit = apply }
    else { afterInspector(apply) }
  }

  @objc private func copyPinText(_ item: NSMenuItem) {
    guard let menu = roomPinMenu, item.menu === menu,
          let target = item.representedObject as? PinMenuTarget,
          let thread = menuThread(target) else { return }
    let text = thread.text
    let body = NSPasteboardItem()
    guard body.setString(text, forType: .string) else { return }
    let clipboard = canvasClipboard()
    let claim = clipboard.clearContents()
    // Retry a refused item as plain text only while we still own the pasteboard.
    if !clipboard.writeObjects([body]), clipboard.changeCount == claim {
      clipboard.setString(text, forType: .string)
    }
  }

  @objc private func requestPinDeletion(_ item: NSMenuItem) {
    guard let menu = roomPinMenu, item.menu === menu, let target = item.representedObject as? PinMenuTarget,
          menuThread(target) != nil, pinDeletion == nil, let window, window.attachedSheet == nil else { return }
    roomPinMenu = nil
    let alert = NSAlert()
    alert.messageText = roomLabels["deleteComment"] ?? "Delete comment?"
    alert.informativeText = roomLabels["deleteDescription"] ?? "This removes the comment and all of its replies for everyone."
    let cancel = alert.addButton(withTitle: roomLabels["cancel"] ?? "Cancel")
    let delete = alert.addButton(withTitle: item.title)
    delete.hasDestructiveAction = true
    delete.keyEquivalent = ""
    // Setting defaultButtonCell would replace Escape with Return.
    cancel.keyEquivalent = "\u{1b}"
    alert.window.initialFirstResponder = cancel
    pinDeletion = (target, alert)
    presentPinDeletion(alert, window) { [weak self, weak alert, weak window] response in
      guard let self, let alert, pinDeletion?.alert === alert else { return }
      pinDeletion = nil
      if response != .alertSecondButtonReturn, let source = target.source, menuThread(target) != nil {
        window?.makeFirstResponder(source.button)
        return
      }
      window?.makeFirstResponder(self)
      guard response == .alertSecondButtonReturn, let engine else { return }
      let apply = { [weak self, weak engine] in
        guard let self, let engine, self.engine === engine, menuThread(target) != nil else { return }
        let pin = target.pin
        run(keepingLabel: true) { [self] in
          do {
            _ = try await engine.deleteRoomComment(roomId: pin.room, pageId: pin.page, visit: target.visit,
                                                   threadId: pin.thread, pane: pin.pane)
            showNotice(roomLabels["commentDeleted"] ?? "Comment deleted")
          } catch {
            throw Failure(roomLabels["deleteError"] ?? "Could not delete the comment. Try again.")
          }
        }
      }
      // A reply can refresh the canvas while the confirmation is open.
      if busy && afterEdit == nil { afterEdit = apply }
      else { afterInspector(apply) }
    }
  }

  @objc private func hidePins() {
    if !hideRoomComments { toggleRoomComments() }
  }

  func showThreadActions(from button: NSButton) {
    guard let state, let room, let thread = roomComments.first(where: { $0.id == openRoomThread }),
          window?.makeFirstResponder(button) == true else { return }
    let pin = RoomPinSelection(tab: active, room: room.id, page: state.page, thread: thread.id,
                               pane: state.activePane ?? 0)
    let target = PinMenuTarget(pin: pin, visit: state.visit, paneCount: state.paneSelections?.count ?? 1,
                               resolved: thread.resolved, source: (state.view, button))
    presentRoomThreadMenu(commentMenu(target), button)
  }

  private func commentMenu(_ target: PinMenuTarget) -> NSMenu {
    let menu = NSMenu()
    roomPinMenu = menu
    insertResolution(target, in: menu)
    let copy = menu.addItem(withTitle: roomLabels["copyText"] ?? "Copy text",
                            action: #selector(copyPinText(_:)), keyEquivalent: "")
    copy.target = self
    copy.representedObject = target
    menu.addItem(.separator())
    let delete = menu.addItem(withTitle: roomLabels["delete"] ?? "Delete",
                              action: #selector(requestPinDeletion(_:)), keyEquivalent: "")
    delete.target = self
    delete.representedObject = target
    return menu
  }

  private func pressRoomPin(at point: CGPoint, menuEvent: NSEvent?) -> Bool {
    guard let state, !state.tour, let room, room.hasDocument,
          start == nil, resizing == nil, panDrag == nil, drawTool == nil, !hand, zoomKey == nil else { return false }
    layoutSubtreeIfNeeded()
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let index = surfaces.firstIndex(where: { $0.bounds.contains(point) }) else { return false }
    let pane = surfaces[index]
    guard !rulersVisible || (point.x >= pane.bounds.minX + 20 && point.y >= pane.bounds.minY + 20),
          overview(pane, index, state)?.map.bounds.contains(point) != true else { return false }
    let page = state.panePages?[index].page ?? state.page
    let (pins, counts) = roomPins(in: pane, index: index, page: page, pan: displayedPan(in: index))
    guard let pin = pins.reversed().first(where: { $0.frame.contains(point) && $0.path.contains(point) }) else {
      guard menuEvent == nil else { return false }
      // Match paint order: every numeral sits above all circle backgrounds.
      let selected = pins.first(where: \.selected)
      let hits = counts.reversed().filter { CGPath(ellipseIn: $0.frame, transform: nil).contains(point) }
      guard let count = hits.first(where: { $0.numeral(avoiding: selected).frame.contains(point) }) ?? hits.first
      else { return false }
      paneCommand("zoomPane", index: index, cluster: count)
      return true
    }
    let selection = RoomPinSelection(tab: active, room: room.id, page: page, thread: pin.thread.id, pane: index)
    guard window?.makeFirstResponder(self) == true else { return true }
    clearHover()
    if let menuEvent {
      let target = PinMenuTarget(pin: selection, visit: state.paneVisits?[index] ?? state.visit,
                                 paneCount: surfaces.count, resolved: pin.thread.resolved)
      let menu = commentMenu(target)
      menu.addItem(.separator())
      menu.addItem(withTitle: roomLabels["hideComments"] ?? "Hide comments",
                   action: #selector(hidePins), keyEquivalent: "").target = self
      presentRoomPinMenu(menu, menuEvent, self)
      return true
    }
    roomPinPress = RoomPinPress(pin: selection, revision: state.revision,
      visit: state.paneVisits?[index] ?? state.visit, pane: pane, start: point,
      origin: CGPoint(x: pin.thread.x, y: pin.thread.y))
    return true
  }

  private func releaseRoomPin(_ press: RoomPinPress) {
    roomPinPress = nil
    let selection = press.pin, index = selection.pane, page = selection.page
    guard let engine else { return }
    afterInspector { [weak self, weak engine] in
      guard let self, let engine, self.engine === engine, active == selection.tab, self.room?.id == selection.room,
            let current = self.state, index < (current.paneSelections?.count ?? 1),
            (current.panePages?[index].page ?? current.page) == page,
            roomComments(on: page).contains(where: { $0.id == selection.thread }) else { return }
      if let at = press.preview {
        let panes = self.panes.isEmpty ? [singlePane] : self.panes
        guard at != press.origin, current.revision == press.revision,
              (current.paneVisits?[index] ?? current.visit) == press.visit,
              panes.indices.contains(index), panes[index] == press.pane else { return }
        run(keepingLabel: true) {
          let _: Bool = try await engine.request(["op": "roomMoveComment", "roomId": selection.room,
            "pageId": page, "threadId": selection.thread, "pane": index, "revision": press.revision,
            "visit": press.visit, "x": at.x, "y": at.y])
        }
        return
      }
      func openPin() {
        guard !closed, self.engine === engine, active == selection.tab, self.room?.id == selection.room,
              self.state?.page == page, (self.state?.activePane ?? 0) == index,
              roomComments.contains(where: { $0.id == selection.thread }) else { return }
        selectedRoomPin = selectedRoomPin == selection ? nil : selection
        roomPinOpened?(selectedRoomPin?.thread)
      }
      if (current.activePane ?? 0) == index {
        openPin()
      } else {
        run(onSuccess: openPin) { [self] in
          let result: Snapshot = try await engine.request(["op": "focusPane", "revision": current.revision,
                                                            "visit": current.visit, "index": index])
          guard !self.closed, self.engine === engine else { return }
          try self.show(result)
        }
      }
    }
  }

  private func canvasPress(_ event: NSEvent, secondary: Bool) {
    roomPinPress = nil
    let point = convert(event.locationInWindow, from: nil)
    guard inspectorScroll.isHidden || !inspectorScroll.frame.contains(point) else { return }
    if !secondary && samplePaint(at: point) { return }
    cancelPaintSample()
    labelDrag = nil
    if pressRoomPin(at: point, menuEvent: secondary ? event : nil) { return }
    let composed = markedPreview
    finishMarkedInput()
    if !secondary, placeLabelCaret(event, preview: composed) { return }
    let continuing = event.clickCount >= 3 ? openingKeys : nil
    clearSelectedText()
    guard panDrag == nil else { return }
    clearHover()
    guard !secondary || (start == nil && resizing == nil) else { return }
    guard let state, !state.tour else { return }
    let doubleClick = !secondary && event.clickCount == 2 && start == nil && !hand && zoomKey == nil &&
      event.modifierFlags.isDisjoint(with: [.command, .control, .shift, .option])
    if busy && !editingInspector && !measuringLabel && !sendingWheel && ticks == nil {
      if let press = labelPress, afterEdit == nil, doubleClick ||
          (continuing != nil && !secondary && start == nil && !hand && zoomKey == nil &&
            event.modifierFlags.isDisjoint(with: [.command, .control, .shift, .option])) {
        let surfaces = panes.isEmpty ? [singlePane] : panes
        guard surfaces.indices.contains(press.index) else { return }
        let pane = surfaces[press.index]
        let p = convert(event.locationInWindow, from: nil)
        let delta = displayedPan(in: press.index)
        let world = CGPoint(x: (p.x - pane.origin.x - delta.x) / pane.scale,
                            y: (p.y - pane.origin.y - delta.y) / pane.scale)
        guard pane.bounds.contains(p),
              let hit = state.layerHit(in: press.index, at: world, scale: pane.scale),
              hit.id == press.id, checklistHit(world, target: hit, rows: state.rows) == nil else { return }
        openingKeys = continuing ?? []
        return
      }
      // Queue only a selection. Replaying a full press after mouse-up
      // could arm a drag if the second click straddled a layer edge.
      if let frame = nestedPress, !secondary, event.clickCount >= 2, afterEdit == nil || queuedDrill != nil,
         event.modifierFlags.intersection([.shift, .command]).isEmpty {
        let surfaces = panes.isEmpty ? [singlePane] : panes
        guard surfaces.indices.contains(frame.index) else { return }
        let pane = surfaces[frame.index]
        let p = convert(event.locationInWindow, from: nil)
        let delta = displayedPan(in: frame.index)
        let world = CGPoint(x: (p.x - pane.origin.x - delta.x) / pane.scale,
                            y: (p.y - pane.origin.y - delta.y) / pane.scale)
        let previous = queuedDrill?.id ?? frame.id
        guard pane.bounds.contains(p),
              state.layerHit(in: frame.index, at: world, scale: pane.scale, pendingSelection: [previous])?.id == previous,
              let target = state.layerHit(in: frame.index, at: world, scale: pane.scale,
                                          drill: true, pendingSelection: [previous]) else { return }
        hoverLocation = event.locationInWindow
        if let queuedDrill {
          queuedDrill.id = target.id
          return
        }
        let queued = DrillTarget(target.id)
        queuedDrill = queued
        afterEdit = { [weak self] in
          guard let self, let current = self.state, (current.activePane ?? 0) == frame.index,
                current.selection.contains(frame.id) else { return }
          self.apply(["kind": "select", "ids": [queued.id]])
          if self.busy { self.nestedPress = (frame.index, queued.id) }
        }
        return
      }
      if let index = activatingMap, !secondary, event.clickCount == 2, afterEdit == nil,
         panes.indices.contains(index), let map = overview(panes[index], index, state)?.map,
         map.bounds.contains(convert(event.locationInWindow, from: nil)) {
        afterEdit = { [weak self] in self?.paneCommand("zoomPane", index: index) }
      }
      return
    }
    layoutSubtreeIfNeeded()
    let p = convert(event.locationInWindow, from: nil)
    if let divider = dividers.first(where: { $0.bar.contains(p) }) {
      guard !secondary, !sendingWheel, !measuringLabel else { return }
      resizing = divider
      window?.makeFirstResponder(self)
      return
    }
    let surfaces = panes.isEmpty ? [singlePane] : panes
    guard let index = surfaces.firstIndex(where: { $0.bounds.contains(p) }) else { return }
    let pane = surfaces[index]
    if let view = overview(pane, index, state), view.map.bounds.contains(p) {
      if secondary {
        if let menu = minimapMenu(at: p) { NSMenu.popUpContextMenu(menu, with: event, for: self) }
        return
      }
      if event.clickCount == 2 {
        // The first click outside the marker may still be centring the pane.
        paneCommand("zoomPane", index: index)
        return
      }
      guard !busy, pane.scale >= minZoom, start == nil,
            window?.makeFirstResponder(self) == true, !busy else { return }
      followRoomPeer(nil)
      let marker = view.map.project(view.viewport)
      let inside = p.x >= marker.minX && p.x <= marker.maxX && p.y >= marker.minY && p.y <= marker.maxY
      let offset = inside ? CGPoint.zero : CGPoint(x: marker.midX - p.x, y: marker.midY - p.y)
      mapGrab = (view, pane.scale / view.map.scale, offset)
      start = p
      panDrag = (index, .zero, false)
      updatePan(event)
      return
    }
    if zoomKey != nil && !secondary {
      guard !busy || (sendingWheel && afterEdit == nil && resumeWheelLabel == nil),
            start == nil, pane.scale >= minZoom else { return }
      followRoomPeer(nil)
      selectedGuide = nil
      start = p
      zoomOutCursor = event.modifierFlags.contains(.option)
      toolZoom = ToolZoom(index: index, out: zoomOutCursor)
      return
    }
    if hand && !secondary { beginPan(event, middle: false); return }
    if rulersVisible && (p.x < pane.bounds.minX + 20 || p.y < pane.bounds.minY + 20) {
      if let active = state.activePane, active != index {
        paneCommand("focusPane", index: index)
      } else if !secondary, !busy, editableGuides(in: index, state: state),
                (p.x < pane.bounds.minX + 20) != (p.y < pane.bounds.minY + 20),
                window?.makeFirstResponder(self) == true, !busy {
        start = p
        guideDrag = GuideDrag(index: index, pane: pane, axis: p.x < pane.bounds.minX + 20 ? "x" : "y")
      }
      return
    }
    if !secondary, !busy, drawTool != .pen, drawTool != .pencil, editableGuides(in: index, state: state),
       let source = guideHit(p, in: pane, state: state) {
      guard window?.makeFirstResponder(self) == true, !busy else { return }
      if !state.selection.isEmpty {
        let visibility = guideVisibility
        clearingGuideLayers = true
        run { [self] in
          defer { clearingGuideLayers = false }
          try await submit(["kind": "select", "ids": [String]()])
          if visibility == guideVisibility { selectedGuide = source }
        }
      }
      start = p
      selectedGuide = source
      guideDrag = GuideDrag(index: index, pane: pane, axis: source.axis,
                            source: event.modifierFlags.contains(.option) ? nil : source)
      return
    }
    if doubleClick, (drawTool == nil || drawTool == .pen), penDraft == nil,
       let path = state.openVectorPath,
       index == (state.activePane ?? 0),
       pathEditHit(path, at: pane.unproject(p), pane: pane, index: index, state: state),
       enterPathEdit(in: index) { return }
    if drawTool != nil && !secondary {
      guard index == (state.activePane ?? 0) else { cancelOperation(nil); return }
      guard !busy, start == nil, pane.scale >= minZoom,
            window?.makeFirstResponder(self) == true, let shape = drawTool, !busy else { return }
      selectedGuide = nil
      if shape == .spec {
        let point = pane.unproject(p)
        cancelOperation(nil)
        apply(["kind": "specCreate", "x": point.x, "y": point.y])
        return
      }
      if shape == .pen || shape == .pencil {
        var draft = penDraft ?? VectorDraft(tool: shape == .pen ? .pen : .pencil, tab: active, page: state.page,
                                            index: index, visit: state.visit, revision: state.revision, pane: pane)
        guard vectorCurrent(draft) else { cancelOperation(nil); return }
        let point = vectorPoint(p, in: draft)
        if shape == .pen, let path = state.openVectorPath, path.id == pathEdit {
          if let endpoint = draft.endpoint {
            guard let target = path.endpoints.first(where: { $0.index != endpoint })?.position,
                  endpointDistance(target, point, scale: pane.scale) <= 8 else { return }
            penClose = PenClose(target: target, press: point)
            draft.cursor = target
            start = p
          } else {
            guard let end = path.endpoints.min(by: {
              endpointDistance($0.position, point, scale: pane.scale) < endpointDistance($1.position, point, scale: pane.scale)
            }), endpointDistance(end.position, point, scale: pane.scale) <= 8 else { return }
            draft.path = path
            draft.endpoint = end.index
            draft.cursor = end.position
          }
          penDraft = draft
          needsDisplay = true
          return
        }
        if shape == .pen, draft.points.count >= 3, let first = draft.points.first,
           hypot(first.x - point.x, first.y - point.y) * draft.pane.scale <= 8 {
          finishPen(closed: true)
          return
        }
        draft.points.append(VectorPoint(x: point.x, y: point.y))
        draft.cursor = nil
        start = p
        if shape == .pen {
          penDraft = draft
          penAnchor = true
        } else {
          draft.straight = event.modifierFlags.contains(.shift)
          pencilDraft = draft
        }
        needsDisplay = true
        return
      }
      start = p
      let parent = shape == .rectangle ? DrawFrame.target(in: state.drawFrames ?? [], at: pane.unproject(p)) : nil
      let snapGrid = state.boardMode
        ? (shape == .shapeWithText || shape == .sticky ? state.toolProfile?.snapGrid : nil)
        : 1
      shapeDraft = ShapeDraft(shape: shape, tab: active, page: state.page, index: index,
                              visit: state.visit, revision: state.revision, pane: pane,
                              snapGrid: snapToPixels ? snapGrid : nil, parent: parent,
                              connectorStart: shape == .connector ? connectorEndpoint(p, pane: pane, index: index, state: state) : nil)
      return
    }
    selectedGuide = nil
    if !secondary, !busy, start == nil, pane.scale >= minZoom, index == (state.activePane ?? 0),
       event.modifierFlags.isDisjoint(with: [.command, .control, .option]),
       state.selection.count == 1, let layer = state.selected, layer.resizable == true,
       let handle = ResizeHandle.hit(p, in: pane.project(layer.box)) {
      guard window?.makeFirstResponder(self) == true, !busy else { return }
      start = p
      resizeDraft = ResizeDraft(tab: active, page: state.page, index: index, visit: state.visit,
                                revision: state.revision, pane: pane, layer: layer, handle: handle, box: layer.box)
      return
    }
    let delta = displayedPan(in: index)
    let world = CGPoint(x: (p.x - pane.origin.x - delta.x) / pane.scale,
                        y: (p.y - pane.origin.y - delta.y) / pane.scale)
    let pending = sendingWheel && event.clickCount >= 2 && !secondary &&
      event.modifierFlags.intersection([.shift, .command]).isEmpty &&
      nestedPress?.index == index ? nestedPress.map { [$0.id] } : nil
    let hit = state.layerHit(in: index, at: world, scale: pane.scale, secondary: secondary,
                             deep: !secondary && event.modifierFlags.contains(.command), pendingSelection: pending)
    if hit == nil, !secondary, !busy, index == (state.activePane ?? 0),
       event.modifierFlags.isDisjoint(with: [.command, .control, .shift, .option]),
       state.openVectorPath?.hits(world, scale: pane.scale) == true {
      window?.makeFirstResponder(self)
      return
    }
    if !secondary && !sendingWheel && inspectorFocused {
      guard window?.makeFirstResponder(self) == true else { return }
    }
    let panePage = state.panePages?[index]
    if !checks.isEmpty, !secondary, start == nil,
       event.modifierFlags.isDisjoint(with: [.shift, .option, .command, .control]),
       let marker = checklistHit(world, target: hit, rows: panePage?.rows ?? state.rows) {
      tick(marker, pane: index, page: panePage?.page ?? state.page)
      return
    }
    if ticks != nil { return }
    let finishingEdit = editingInspector || measuringLabel
    if secondary || sendingWheel || finishingEdit {
      // Select what was visible at press time, without starting a drag
      // after the button may already have been released.
      let selected = state.paneSelections?[index] ?? state.selection
      let ids: [String]
      // Advance only the matching press queued behind this wheel.
      // A different command already waiting for the camera keeps priority.
      if sendingWheel, !secondary, event.modifierFlags.intersection([.shift, .command]).isEmpty,
         let hit, hit.nested == true, event.clickCount == 1, afterEdit == nil {
        nestedPress = (index, hit.id)
      }
      if sendingWheel, !secondary, event.modifierFlags.intersection([.shift, .command]).isEmpty,
         let hit, hit.nested == true, event.clickCount >= 2,
         (nestedPress?.index == index && nestedPress?.id == hit.id) ||
           (afterEdit == nil && index == (state.activePane ?? 0) && selected.contains(hit.id)),
         let target = state.layerHit(in: index, at: world, scale: pane.scale,
                                     drill: true, pendingSelection: pending) {
        afterEdit = nil
        nestedPress = (index, target.id)
        ids = [target.id]
      } else if let hit, finishingEdit, !secondary, event.modifierFlags.contains(.shift) {
        let layers = state.panePages?[index].rows ?? state.rows
        let ancestors = layers.ancestors(of: hit.id)
        ids = selected.contains(hit.id) ? selected.filter { $0 != hit.id }
          : selected.filter { !ancestors.contains($0) } + [hit.id]
      } else {
        ids = hit.map { (secondary || $0.nested == true) && selected.contains($0.id) ? selected : [$0.id] } ?? []
      }
      // A later press may arrive after the pan settles, while the
      // first selection is still pending. Carry only its matching marker.
      let pendingPress = nestedPress
      afterInspector { [weak self] in
        guard let self else { return }
        if secondary, let hit, ids == [hit.id], let engine = self.engine, !self.busy,
           self.vectorizeProvider() != nil, !self.vectorizing.contains(state.incarnation) {
          let page = panePage?.page ?? state.page
          let showMenu: () -> Void = { [weak self] in
            self?.showVectorizeMenu(event, id: hit.id, pane: index, page: page, incarnation: state.incarnation)
          }
          if (state.activePane ?? 0) == index && state.selection == ids {
            showMenu()
          } else {
            self.run(onSuccess: { showMenu() }) {
              guard self.engine === engine, let current = self.state, current.incarnation == state.incarnation,
                    (0..<(current.paneSelections?.count ?? 1)).contains(index),
                    (current.panePages?[index].page ?? current.page) == page else { return }
              if current.activePane != nil {
                let result: Snapshot = try await engine.request(["op": "focusPane", "index": index, "ids": ids,
                  "revision": current.revision, "visit": current.visit])
                guard !self.closed else { return }
                try self.show(result)
              } else {
                try await self.submit(["kind": "select", "ids": ids])
              }
              self.window?.makeFirstResponder(self)
            }
          }
          return
        }
        if self.state?.activePane != nil {
          self.paneCommand("focusPane", index: index, ids: ids)
        } else {
          self.window?.makeFirstResponder(self)
          self.apply(["kind": "select", "ids": ids])
        }
        if self.busy { self.nestedPress = pendingPress }
      }
      return
    }
    let selected = state.paneSelections?[index] ?? state.selection
    let rows = state.panePages?[index].rows ?? state.rows
    if doubleClick, let hit, (hit.nested != true || hit.editableText == true), state.labelTarget == hit.id,
       index == (state.activePane ?? 0), window?.makeFirstResponder(self) == true {
      openLabel(hit.id, in: index)
      return
    }
    if event.clickCount >= 2, !event.modifierFlags.contains(.shift),
       let hit, hit.nested == true, selected.contains(hit.id), index == (state.activePane ?? 0),
       let target = state.layerHit(in: index, at: world, scale: pane.scale, drill: true) {
      apply(["kind": "select", "ids": [target.id]])
      if busy {
        hoverLocation = event.locationInWindow
        nestedPress = (index, target.id)
      }
      return
    }
    if hit == nil && !busy && !inspectorFocused {
      guard window?.makeFirstResponder(self) == true else { return }
      let scope = rows.reversed().lazy.compactMap { $0.marqueeScope(at: world, scale: pane.scale) }.first
      start = p
      marquee = Marquee(index: index, pane: pane, rows: scope?.contents ?? scope?.parts ?? rows,
                        nested: scope != nil, sectionOnClick: scope?.section == true &&
                          selected.isEmpty ? scope?.id : nil)
      needsDisplay = true
      return
    }
    // Shift adds a nested child in place of its parent, keeping other IDs.
    if let hit, event.modifierFlags.contains(.shift), !busy,
       rows.contains(where: \.opened),
       hit.nested == true || selected.contains(where: { rows.parentOf($0) != nil }) {
      let ancestors = rows.ancestors(of: hit.id)
      let ids = selected.contains(hit.id) ? selected.filter { $0 != hit.id }
        : selected.filter { !ancestors.contains($0) } + [hit.id]
      if state.activePane != nil {
        paneCommand("focusPane", index: index, ids: ids)
      } else {
        afterInspector { [weak self] in self?.apply(["kind": "select", "ids": ids]) }
      }
      return
    }
    // Shift can toggle alongside read-only frames without arming a move.
    if let hit, event.modifierFlags.contains(.shift),
       (hit.frame == true && hit.movableFrame != true) ||
       rows.contains(where: { $0.frame == true && $0.movableFrame != true && $0.locked != true && selected.contains($0.id) }) {
      // Inactive presses go through paneCommand so an open position
      // field commits before activation. For removal, wait for release.
      if state.activePane == nil || state.activePane == index {
        window?.makeFirstResponder(self)
        guard !busy else { return }
      }
      if selected.contains(hit.id) {
        start = p
        cardRemoval = (index, selected.filter { $0 != hit.id }, false)
      } else if let active = state.activePane, active != index {
        paneCommand("focusPane", index: index, ids: selected + [hit.id])
      } else {
        apply(["kind": "select", "ids": selected + [hit.id]])
      }
      return
    }
    let pressIDs = hit.map { $0.nested == true && selected.contains($0.id) ? selected : [$0.id] } ?? []
    let activating = index != (state.activePane ?? 0)
    if activating && (hit == nil || hit?.nested == true || (hit?.frame == true && hit?.movableFrame != true) ||
                      busy || inspectorFocused) {
      paneCommand("focusPane", index: index, ids: pressIDs)
      if busy, let hit, hit.nested == true {
        hoverLocation = event.locationInWindow
        nestedPress = (index, hit.id)
      }
      return
    }
    window?.makeFirstResponder(self)
    guard !busy else { return }
    if let hit, hit.nested != true || hit.positionOrigin != nil || (hit.moveOrigin != nil && selected == [hit.id]),
       hit.frame != true || hit.movableFrame == true {
      // Keep the pressed row while the engine acknowledges its selection.
      // Pointer events can finish the gesture before the reply arrives.
      let nested = hit.nested == true
      let siblings = nested ? (rows.parentOf(hit.id).map { $0.parts ?? $0.contents ?? [] } ?? []) : rows
      let candidates = nested ? siblings.filter {
        $0.hidden != true && ($0.positionOrigin != nil || $0.locked == true || $0.id == hit.id)
      } : rows.filter { ($0.frame != true || $0.movableFrame == true || $0.locked == true) && $0.nested != true }
      let eligible = Set(candidates.map(\.id))
      let extend = selected.allSatisfy { eligible.contains($0) }
      // A selection spanning parents has no shared coordinate space for a move.
      if nested && !extend && selected.contains(hit.id) {
        hoverLocation = event.locationInWindow
        return
      }
      let shift = extend && event.modifierFlags.contains(.shift)
      if extend && selected.contains(hit.id) {
        moveSelection = selected
        if shift { removeOnClick = selected.filter { $0 != hit.id } }
      } else {
        moveSelection = shift ? selected + [hit.id] : [hit.id]
      }
      if activating {
        paneCommand("focusPane", index: index, ids: moveSelection)
      } else if moveSelection != selected {
        apply(["kind": "select", "ids": moveSelection])
      }
      if busy, hit.textBox == true, hit.locked != true, event.clickCount == 1, moveSelection == [hit.id],
         event.modifierFlags.isDisjoint(with: [.shift, .command, .option, .control]) {
        labelPress = (index, hit.id)
      }
      moveScale = pane.scale
      let locked = Set(candidates.filter { $0.locked == true }.map(\.id))
      movable = moveSelection.filter { !locked.contains($0) }
      if !nested, state.boardMode, room != nil, moveSelection.count > 1 {
        boardGroupOrigins = Dictionary(uniqueKeysWithValues: candidates.filter { movable.contains($0.id) && $0.hidden != true }
          .map { ($0.id, CGPoint(x: $0.x, y: $0.y)) })
      }
      movePane = index
      moveGuides = state.panePages?[index].guides ?? state.guides ?? []
      let excluded = Set(moveSelection)
      moveTargets = siblings.compactMap { $0.hidden == true ? nil : ($0.worldBox, excluded.contains($0.id)) }
      let moving = Set(movable)
      moveBounds = candidates.reduce(CGRect.null) { moving.contains($1.id) ? $0.union($1.worldBox) : $0 }
      moveTarget = hit
      start = p
    } else {
      apply(["kind": "select", "ids": pressIDs])
      if busy, let hit, hit.nested == true {
        if hit.editableText == true, event.clickCount == 1,
           event.modifierFlags.isDisjoint(with: [.shift, .command, .option, .control]) {
          labelPress = (index, hit.id)
        } else {
          hoverLocation = event.locationInWindow
          nestedPress = (index, hit.id)
        }
      }
    }
  }
  override func mouseDragged(with event: NSEvent) {
    roomPointer = event.locationInWindow
    scheduleRoomPresence()
    if roomPinPress != nil {
      roomPinPress?.track(convert(event.locationInWindow, from: nil))
      return
    }
    if labelDrag != nil { extendLabelDrag(event); return }
    if hoverLocation != nil {
      clearHover()
      hoverLocation = event.locationInWindow
    }
    if let panDrag { if !panDrag.middle { updatePan(event) }; return }
    if let d = resizing {
      let point = convert(event.locationInWindow, from: nil)
      let distance = d.down ? point.y - d.area.minY : point.x - d.area.minX
      let span = d.down ? d.area.height : d.area.width
      ratios[d.id] = min(0.8, max(0.2, (distance - 3) / max(1, span - 6)))
      needsLayout = true
      return
    }
    guard let start else { return }
    let p = convert(event.locationInWindow, from: nil)
    if var draft = pencilDraft {
      guard vectorCurrent(draft) else { cancelOperation(nil); return }
      extendPencil(p, straight: event.modifierFlags.contains(.shift), in: &draft)
      pencilDraft = draft
      needsDisplay = true
      return
    }
    if let close = penClose, var draft = penDraft {
      guard vectorCurrent(draft) else { cancelOperation(nil); return }
      draft.tangent = close.tangent(at: vectorPoint(p, in: draft))
      penDraft = draft
      needsDisplay = true
      return
    }
    if penAnchor, var draft = penDraft {
      guard vectorCurrent(draft) else { cancelOperation(nil); return }
      let point = vectorPoint(p, in: draft)
      if let last = draft.points.indices.last {
        let anchor = draft.points[last]
        let dx = point.x - anchor.x, dy = point.y - anchor.y
        draft.points[last].tangent = (dx != 0 || dy != 0) ? CGVector(dx: dx, dy: dy) : nil
      }
      penDraft = draft
      needsDisplay = true
      return
    }
    if let resize = resizeDraft {
      resizeDraft?.point = p
      resizeDraft?.box = resize.bounds(from: start, to: p, shift: event.modifierFlags.contains(.shift))
      needsDisplay = true
      return
    }
    if let draw = shapeDraft {
      shapeDraft?.point = p
      shapeDraft?.geometry = draw.geometry(from: start, to: p, constrain: event.modifierFlags.contains(.shift))
      needsDisplay = true
      return
    }
    if var tool = toolZoom {
      tool.out = event.modifierFlags.contains(.option)
      zoomOutCursor = tool.out
      if tool.box != nil || hypot(p.x - start.x, p.y - start.y) >= 3 {
        tool.box = CGRect(x: min(p.x, start.x), y: min(p.y, start.y),
                          width: abs(p.x - start.x), height: abs(p.y - start.y))
      }
      toolZoom = tool
      needsDisplay = true
      return
    }
    if let drag = guideDrag {
      guard drag.lastPoint != nil || hypot(p.x - start.x, p.y - start.y) >= 3 else { return }
      guideDrag?.lastPoint = p
      let pane = drag.pane
      let world = CGPoint(x: (p.x - pane.origin.x) / pane.scale, y: (p.y - pane.origin.y) / pane.scale)
      let hit = state?.rows.reversed().lazy.compactMap { $0.hit(at: world, scale: pane.scale, guide: true) }.first
      let owner = hit?.nested == true || hit?.parts != nil ? state?.rows.first : nil
      guideDrag?.owner = owner
      if hit?.frame == true && hit?.parts == nil {
        // A read-only card blocks the drop, including page fallback.
        guideDrag?.position = nil
      } else {
        guideDrag?.position = drag.axis == "x" ? world.x - (owner?.x ?? 0) : world.y - (owner?.y ?? 0)
      }
      needsDisplay = true
      return
    }
    if var box = marquee {
      let rect = CGRect(x: min(p.x, start.x), y: min(p.y, start.y),
                        width: abs(p.x - start.x), height: abs(p.y - start.y))
      box.rect = rect
      box.ids = box.rows.compactMap { row in
        guard row.hidden != true, row.locked != true else { return nil }
        let bounds = box.pane.project(row.worldBox)
        if !box.nested && row.frame == true && row.emptyFrame != true {
          return rect.contains(bounds) ? row.id : nil
        }
        return bounds.minX < rect.maxX && bounds.maxX > rect.minX &&
               bounds.minY < rect.maxY && bounds.maxY > rect.minY ? row.id : nil
      }
      marquee = box
      needsDisplay = true
      return
    }
    let dx = p.x - start.x, dy = p.y - start.y
    if cardRemoval != nil {
      if dx * dx + dy * dy >= 9 { cardRemoval?.dragged = true }
      return
    }
    guard let row = moveTarget else { return }
    // Match drag-threshold.ts in screen points. Once crossed, keep
    // tracking the pointer even if it returns inside the threshold.
    guard preview != nil || dx * dx + dy * dy >= 9 else { return }
    if row.duplicable == true && moveSelection.count == 1 { duplicatePoint = p }
    updateMove(row, from: start, to: p, flags: event.modifierFlags)
  }

  private func updateDuplicate(_ flags: NSEvent.ModifierFlags) {
    guard let start, let row = moveTarget, let point = duplicatePoint,
          duplicating != flags.contains(.option) else { return }
    updateMove(row, from: start, to: point, flags: flags)
  }

  private func updateMove(_ row: Layer, from start: CGPoint, to point: CGPoint, flags: NSEvent.ModifierFlags) {
    duplicating = duplicatePoint != nil && flags.contains(.option)
    var dx = point.x - start.x, dy = point.y - start.y
    if flags.contains(.shift) {
      if abs(dx) >= abs(dy) { dy = 0 } else { dx = 0 }
    }
    dx /= moveScale
    dy /= moveScale
    snapLines.removeAll(keepingCapacity: true)
    if row.moveOrigin == nil, !flags.contains(.control), !moveBounds.isNull {
      let box = moveBounds.offsetBy(dx: dx, dy: dy)
      func correction(_ axis: String, _ anchors: [CGFloat]) -> CGFloat {
        var best: CanvasGuide?
        var delta = 5 / moveScale
        for guide in moveGuides where guide.axis == axis {
          for anchor in anchors {
            let diff = guide.position - anchor
            if abs(diff) < abs(delta) { delta = diff; best = guide }
          }
        }
        if let best {
          snapLines.append(SnapLine(axis: axis, position: best.position, from: -1e6, to: 1e6))
          return delta
        }
        // Match computeSnap's edge pairs and first correction on a tie.
        // Equal-distance lines at the same position share one visible span.
        let x = axis == "x"
        var matches = [CGFloat: SnapLine]()
        for (target, selected) in moveTargets where !selected || duplicating {
          let low = x ? target.minX : target.minY
          let high = x ? target.maxX : target.maxY
          let middle = x ? target.midX : target.midY
          for (anchor, at) in [(anchors[0], low), (anchors[0], high), (anchors[2], low),
                               (anchors[2], high), (anchors[1], middle)] {
            let diff = at - anchor
            guard abs(diff) < 5 / moveScale, abs(diff) <= abs(delta) else { continue }
            if abs(diff) < abs(delta) {
              matches.removeAll(keepingCapacity: true)
              delta = diff
            }
            let from = x ? min(box.minY, target.minY) : min(box.minX, target.minX)
            let to = x ? max(box.maxY, target.maxY) : max(box.maxX, target.maxX)
            matches[at] = SnapLine(axis: axis, position: at,
                                   from: min(matches[at]?.from ?? from, from),
                                   to: max(matches[at]?.to ?? to, to))
          }
        }
        if !matches.isEmpty {
          snapLines.append(contentsOf: matches.values)
          return delta
        }
        let step = state?.toolProfile?.snapGrid ?? 1
        return snapToPixels ? floor(anchors[0] / step + 0.5) * step - anchors[0] : 0
      }
      dx += correction("x", [box.minX, box.midX, box.maxX])
      dy += correction("y", [box.minY, box.midY, box.maxY])
      if flags.contains(.shift) {
        if abs(dx) >= abs(dy) { dy = 0 } else { dx = 0 }
      }
    }
    preview = row.box.offsetBy(dx: dx, dy: dy)
    if row.nested == true {
      let delta = CGPoint(x: dx, y: dy)
      if nestedMoveDelta != delta {
        nestedMoveDelta = delta
        nestedMoveRequest = UUID()
        paintNestedMove()
      }
    }
    needsDisplay = true
  }

  private func nestedMoveIntent(_ row: Layer, ids: [String], delta: CGPoint) -> [String: Any] {
    if let origin = row.moveOrigin {
      return ["kind": "move", "id": row.id, "x": origin.x + delta.x, "y": origin.y + delta.y]
    }
    return ["kind": "translateSelection", "ids": ids, "dx": delta.x, "dy": delta.y]
  }

  private func paintNestedMove() {
    guard !nestedMovePainting else { return }
    nestedMovePainting = true
    Task { @MainActor [weak self] in
      guard let self else { return }
      defer { self.nestedMovePainting = false }
      while !self.closed, let request = self.nestedMoveRequest, let delta = self.nestedMoveDelta {
        if self.busy { return }
        guard let state = self.state, let engine = self.engine, let row = self.moveTarget,
              state.selection == self.moveSelection else { return }
        let draft: NestedMoveDraft? = try? await engine.request(["op": "draftNestedMove",
          "revision": state.revision, "visit": state.visit,
          "intent": self.nestedMoveIntent(row, ids: self.movable, delta: delta)])
        guard self.nestedMoveRequest == request else { continue }
        guard !self.closed, self.engine === engine, self.state?.visit == state.visit,
              self.state?.revision == state.revision, self.state?.selection == state.selection,
              self.state?.activePane == state.activePane else { return }
        if let raster = draft?.images.first, let image = NSImage(data: raster.data) {
          self.nestedMoveRaster = (raster.id, (image, CGPoint(x: raster.dx, y: raster.dy)))
        } else if let id = draft?.clearedImages.first {
          self.nestedMoveRaster = (id, nil)
        } else {
          self.nestedMoveRaster = nil
        }
        self.needsDisplay = true
        return
      }
    }
  }
  override func mouseUp(with event: NSEvent) {
    if var press = roomPinPress {
      press.track(convert(event.locationInWindow, from: nil))
      releaseRoomPin(press)
      return
    }
    if labelDrag != nil {
      extendLabelDrag(event)
      labelDrag = nil
      return
    }
    if let close = penClose, var draft = penDraft, let path = draft.path, let endpoint = draft.endpoint {
      penClose = nil
      start = nil
      guard !busy, vectorCurrent(draft) else { cancelOperation(nil); return }
      let point = vectorPoint(convert(event.locationInWindow, from: nil), in: draft)
      guard endpointDistance(close.target, point, scale: draft.pane.scale) <= 8 else {
        draft.cursor = point
        draft.tangent = nil
        penDraft = draft
        needsDisplay = true
        return
      }
      var intent: [String: Any] = ["kind": "vector", "op": "closeOpenPath", "id": path.id, "endpoint": endpoint]
      if let tangent = close.tangent(at: point) { intent["tangent"] = ["dx": tangent.dx, "dy": tangent.dy] }
      cancelOperation(nil)
      apply(intent)
      return
    }
    if penAnchor {
      penAnchor = false
      start = nil
      return
    }
    if var draft = pencilDraft {
      let valid = !busy && vectorCurrent(draft)
      extendPencil(convert(event.locationInWindow, from: nil),
                   straight: event.modifierFlags.contains(.shift), in: &draft)
      pencilDraft = nil
      start = nil
      needsDisplay = true
      if valid && draft.points.count >= 2 {
        apply(["kind": "vector", "op": "pencilCommit", "points": draft.points.map(\.payload), "straight": draft.straight])
      }
      return
    }
    if let resize = resizeDraft, let start {
      let end = convert(event.locationInWindow, from: nil)
      let surfaces = panes.isEmpty ? [singlePane] : panes
      cancelOperation(nil)
      guard end != start, !closed, !busy, let state, active == resize.tab, state.page == resize.page,
            state.visit == resize.visit, state.revision == resize.revision,
            state.selection == [resize.layer.id], (state.activePane ?? 0) == resize.index,
            surfaces.indices.contains(resize.index), surfaces[resize.index] == resize.pane else { return }
      let box = resize.bounds(from: start, to: end, shift: event.modifierFlags.contains(.shift))
      guard box != resize.layer.box else { return }
      apply(["kind": "resize", "id": resize.layer.id, "x": box.minX, "y": box.minY,
             "width": box.width, "height": box.height])
      return
    }
    if let draw = shapeDraft, let start {
      let end = convert(event.locationInWindow, from: nil)
      let geometry = draw.geometry(from: start, to: end,
                                  constrain: event.modifierFlags.contains(.shift))
      let box = geometry.box
      let surfaces = panes.isEmpty ? [singlePane] : panes
      let keepConnector = draw.connectorStart != nil
      cancelOperation(nil)
      if keepConnector { drawTool = .connector }
      guard !busy, let state, active == draw.tab, state.page == draw.page, state.visit == draw.visit,
            state.revision == draw.revision, (state.activePane ?? 0) == draw.index,
            surfaces.indices.contains(draw.index), surfaces[draw.index] == draw.pane else { return }
      if let connectorStart = draw.connectorStart {
        guard box.width * draw.pane.scale >= 3 else { return }
        apply(["kind": "connectorCreate", "start": connectorStart, "clearSelection": true,
               "end": connectorEndpoint(end, pane: draw.pane, index: draw.index, state: state)])
        return
      }
      if draw.shape == .sticky {
        var origin = draw.pane.unproject(start)
        if let step = draw.snapGrid {
          origin = CGPoint(x: floor(origin.x / step + 0.5) * step, y: floor(origin.y / step + 0.5) * step)
        }
        var intent: [String: Any] = ["kind": "stickyCreate", "x": origin.x + 120, "y": origin.y + 120]
        if box.width >= 2 {
          intent["scale"] = box.width / 240
          intent["position"] = ["x": box.minX, "y": box.minY]
        }
        apply(intent, startTyping: true)
        return
      }
      if draw.shape == .shapeWithText {
        var intent: [String: Any] = ["kind": "shapeWithTextCreate", "x": box.minX, "y": box.minY]
        if box.width >= 2 || box.height >= 2 {
          intent["width"] = box.width
          intent["height"] = box.height
        }
        apply(intent, startTyping: true)
        return
      }
      if draw.shape == .text {
        apply(["kind": "create", "shape": "TEXT", "name": boardTools.first(where: { $0.0 == .text })?.1.title ?? "Text",
               "x": box.minX, "y": box.minY, "width": box.width == 0 ? 160 : box.width,
               "height": box.height == 0 ? 28 : box.height])
        return
      }
      guard draw.shape == .line ? box.width > 0 : box.width >= 1 && box.height >= 1 else { return }
      var intent: [String: Any] = ["kind": "create", "shape": draw.shape.rawValue, "name": draw.shape.name,
                                   "x": box.minX, "y": box.minY, "width": box.width, "height": box.height]
      if let rotation = geometry.rotation { intent["rotation"] = rotation }
      if let parent = draw.parent { intent["parentId"] = parent.id }
      apply(intent)
      return
    }
    if let tool = toolZoom, let start {
      let pane = panes.isEmpty ? singlePane : panes[tool.index]
      var step = WheelStep(index: tool.index)
      step.tool = true
      step.factor = tool.out ? 0.5 : 2
      if let box = tool.box {
        step.centeredBox = box
        if !tool.out { step.factor = min(pane.bounds.width / box.width, pane.bounds.height / box.height) }
      } else {
        step.anchor = start
      }
      wheelSteps.append(step)
      cancelOperation(nil)
      return
    }
    if let panDrag {
      if mapGrab != nil { updatePan(event) }
      if !panDrag.middle { finishPan() }
      return
    }
    if resizing != nil {
      mouseDragged(with: event)
      resizing = nil
      return
    }
    if let drag = guideDrag {
      let point = convert(event.locationInWindow, from: nil)
      cancelOperation(nil)
      // A fast drop can precede the reply clearing the layer selection.
      func drop(_ intent: [String: Any]) {
        if busy {
          let visibility = guideVisibility
          afterEdit = { [weak self] in
            guard let self else { return }
            self.run { try await self.submit(intent, visibility: visibility) }
          }
        } else {
          apply(intent)
        }
      }
      let area = drag.pane.bounds
      func onCanvas(_ p: CGPoint) -> Bool {
        area.contains(p) && (!rulersVisible || (p.x >= area.minX + 20 && p.y >= area.minY + 20))
      }
      func pastRuler(_ p: CGPoint) -> Bool {
        p.x < area.minX + 20 || p.y < area.minY + 20
      }
      if let source = drag.source, let last = drag.lastPoint, rulersVisible,
         pastRuler(last), pastRuler(point) {
        var intent: [String: Any] = ["kind": "removeGuide", "index": source.index]
        if let owner = source.owner { intent["from"] = owner }
        drop(intent)
        return
      }
      guard let position = drag.position, position.isFinite, let last = drag.lastPoint,
            onCanvas(last), onCanvas(point) else { return }
      if let source = drag.source {
        var intent: [String: Any] = ["kind": "moveGuide", "index": source.index, "position": position]
        if let owner = source.owner { intent["from"] = owner }
        if let target = drag.owner { intent["to"] = target.id }
        drop(intent)
      } else if let frame = drag.owner {
        drop(["kind": "addFrameGuide", "id": frame.id, "axis": drag.axis, "position": position])
      } else {
        drop(["kind": "addPageGuide", "axis": drag.axis, "position": position])
      }
      return
    }
    if let box = marquee {
      let dragged = box.rect.map { hypot($0.width, $0.height) >= 3 } ?? false
      let ids = !dragged ? box.sectionOnClick.map { [$0] } ?? box.ids : box.ids
      cancelOperation(nil)
      if box.index != (state?.activePane ?? 0) {
        paneCommand("focusPane", index: box.index, ids: ids)
      } else {
        apply(["kind": "select", "ids": ids])
      }
      return
    }
    if let removal = cardRemoval {
      cancelOperation(nil)
      if let active = state?.activePane, active != removal.index {
        paneCommand("focusPane", index: removal.index, ids: removal.dragged ? nil : removal.ids)
      } else if !removal.dragged {
        apply(["kind": "select", "ids": removal.ids])
      }
      return
    }
    // Like the web board, reconcile Option at release using the last drag point.
    updateDuplicate(event.modifierFlags)
    guard let box = preview, let row = moveTarget else {
      let ids = removeOnClick
      let nestedClick = moveTarget?.nested == true
      if start != nil { cancelOperation(nil) }
      // Command can change the hover depth without another mouse move.
      if nestedClick { hoverLocation = event.locationInWindow }
      if let ids {
        if busy {
          afterEdit = { [weak self] in self?.apply(["kind": "select", "ids": ids]) }
        } else {
          apply(["kind": "select", "ids": ids])
        }
      }
      return
    }
    let selected = moveSelection, ids = movable, duplicate = duplicating
    let origins = boardGroupOrigins, tab = active, roomID = room?.id
    cancelOperation(nil)
    guard row.box != box else { return }
    let commit = { [weak self] in
      guard let self, self.state?.selection == selected else { return }
      if !duplicate, row.nested != true, selected.count > 1, !ids.isEmpty,
         let before = self.state, before.boardMode, let roomID, self.room?.id == roomID, self.active == tab,
         self.automationRefreshes.contains(self.active), let engine = self.engine {
        let targets: [[String: Any]] = ids.compactMap { id in
          guard let origin = origins[id] else { return nil }
          return ["id": id, "x": origin.x + (box.minX - row.x), "y": origin.y + (box.minY - row.y)]
        }
        let targetIDs = ids.filter { origins[$0] != nil }
        guard !targets.isEmpty else { return }
        self.run { [self] in
          let next: Snapshot = try await engine.request(["op": "automationSnapshot"])
          guard !closed, active == tab, self.engine === engine, room?.id == roomID else { return }
          try show(next)
          guard next.boardMode, next.doc == before.doc, next.incarnation == before.incarnation,
                next.page == before.page, next.visit == before.visit,
                next.activePane == before.activePane, next.selection == selected else { return }
          let currentMovable = selected.filter { id in
            next.rows.contains { $0.id == id && $0.nested != true && $0.locked != true &&
              $0.hidden != true && ($0.frame != true || $0.movableFrame == true) }
          }
          guard currentMovable == targetIDs else { return }
          try await submit(["kind": "placeSelection", "targets": targets])
        }
      } else if row.nested == true || selected.count > 1 {
        self.apply(self.nestedMoveIntent(row, ids: ids, delta: CGPoint(x: box.minX - row.x, y: box.minY - row.y)))
      } else if !duplicate, let before = self.state, before.boardMode, self.room != nil,
                self.automationRefreshes.contains(self.active), let engine = self.engine {
        // A held drag defers the room refresh. Keep the landing absolute
        // and let the engine take the previous position from the live board.
        self.run { [self] in
          let next: Snapshot = try await engine.request(["op": "automationSnapshot"])
          guard !closed, self.engine === engine else { return }
          try show(next)
          guard next.page == before.page, next.visit == before.visit, next.activePane == before.activePane,
                next.selection == [row.id], let target = next.rows.first(where: { $0.id == row.id }),
                target.locked != true, target.hidden != true else { return }
          try await submit(["kind": "move", "id": row.id, "x": box.minX, "y": box.minY])
        }
      } else {
        self.apply(["kind": duplicate ? "duplicate" : "move", "id": row.id, "x": box.minX, "y": box.minY])
      }
    }
    if busy { afterEdit = commit }
    else { commit() }
  }
  override func cancelOperation(_ sender: Any?) {
    roomPinPress = nil
    if layerPress != nil { cancelLayerPress(); return }
    if imageCropDraft != nil, let responder = window?.firstResponder,
       responder === imageCropButton || responder === imageCropApply || responder === imageCropCancel {
      cancelImageCrop()
      return
    }
    cancelPaintSample()
    drawTool = nil
    shapeDraft = nil
    resizeDraft = nil
    penDraft = nil
    pathEdit = nil
    penClose = nil
    penAnchor = false
    pencilDraft = nil
    labelDrag = nil
    let endingZoom = toolZoom != nil
    if endingZoom {
      toolZoom = nil
      window?.invalidateCursorRects(for: self)
    }
    mapGrab = nil
    panDrag = nil
    resizing = nil
    cardRemoval = nil
    guideDrag = nil
    marquee = nil
    moveTarget = nil
    duplicatePoint = nil
    duplicating = false
    moveGuides = []
    moveTargets = []
    nestedMoveRequest = nil
    nestedMoveDelta = nil
    nestedMoveRaster = nil
    snapLines = []
    moveBounds = .null
    moveSelection = []
    movable = []
    boardGroupOrigins = [:]
    removeOnClick = nil
    preview = nil
    start = nil
    needsDisplay = true
    scheduleRoomPresence()
    // A previous camera reply may have arrived during the next press.
    // Resume committed steps on release or cancellation of that press.
    if endingZoom { flushWheel() }
  }
  func dispose() {
    iconPicker.close()
    photoPicker.close()
    clearDecorationPreview()
    resumeWheelLabel = nil
    clearSelectedText()
    removeCaretObservers()
    NotificationCenter.default.removeObserver(self, name: NSWindow.didResignKeyNotification, object: nil)
    cancelOperation(nil)
    finishFIGPreparation(.cancelled)
    closed = true
    launches.dispose()
    if let id = pendingAutomationConsent?.tabId { dismissAutomationConsent(for: id) }
    restoreAppearance()
    afterEdit = nil
    drops = []
    for tab in tabs.values { tab.engine.close() }
    tabs.removeAll()
    paths.removeAll()
    order.removeAll()
    pickers.removeAll()
    pending?.close()
    engine?.close()
    engine = nil
    checks.removeAll()
    ticks = nil
    pictures.removeAll()
    state = nil
    paneNames = nil
    fontsChanged = nil
    noticeStops = nil
    formatEditor = nil
    documentStatus = nil
    tourStatus = nil
  }
}
