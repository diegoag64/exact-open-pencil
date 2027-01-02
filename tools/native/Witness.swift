// Included only in the test app. The host supplies disposable URLs instead of panels.
import AppKit
import WebKit

private final class TestRecents {
  private var marker: URL {
    URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!).appendingPathComponent("welcome.done")
  }
  private func flag(_ key: String) -> URL {
    key == "pencil.welcome.v1" ? marker : marker.deletingLastPathComponent().appendingPathComponent(key)
  }
  func bool(forKey key: String) -> Bool { FileManager.default.fileExists(atPath: flag(key).path) }
  func object(forKey key: String) -> Any? {
    precondition(key == "open-pencil:diagnostics-enabled")
    guard let value = try? String(contentsOf: flag(key), encoding: .utf8) else { return nil }
    if let enabled = Bool(value) { return enabled }
    return value
  }
  func set(_ value: Bool, forKey key: String) {
    if key == "open-pencil:diagnostics-enabled" {
      if ProcessInfo.processInfo.environment["TRIAL"] != "welcome-diagnostics-refused" {
        try? Data(String(value).utf8).write(to: flag(key), options: .atomic)
      }
      return
    }
    if value { try? Data(key.utf8).write(to: flag(key)) }
    else { try? FileManager.default.removeItem(at: flag(key)) }
  }
  private var language: URL { marker.deletingLastPathComponent().appendingPathComponent("language.txt") }
  private var theme: URL { marker.deletingLastPathComponent().appendingPathComponent("theme.txt") }
  private var homeView: URL { marker.deletingLastPathComponent().appendingPathComponent("home-view.txt") }
  private var speed: URL { marker.deletingLastPathComponent().appendingPathComponent("zoom-speed.txt") }
  private var motion: URL { marker.deletingLastPathComponent().appendingPathComponent("motion.txt") }
  private var mirror: URL { marker.deletingLastPathComponent().appendingPathComponent("mirror.txt") }
  private var minimap: URL { marker.deletingLastPathComponent().appendingPathComponent("minimap.txt") }
  private var online: URL { marker.deletingLastPathComponent().appendingPathComponent("online.txt") }
  private var pixelSnap: URL { marker.deletingLastPathComponent().appendingPathComponent("pixel-snap.txt") }
  private var preference: URL { marker.deletingLastPathComponent().appendingPathComponent("limit.txt") }
  func string(forKey key: String) -> String? {
    if key == "pencil.showMinimap" { return try? String(contentsOf: minimap, encoding: .utf8) }
    if key == "pencil.snapToPixelGrid" { return try? String(contentsOf: pixelSnap, encoding: .utf8) }
    if key == "open-pencil:home-files-view" { return try? String(contentsOf: homeView, encoding: .utf8) }
    if key == "open-pencil:theme" { return try? String(contentsOf: theme, encoding: .utf8) }
    if key == "pencil.zoomSpeed" { return try? String(contentsOf: speed, encoding: .utf8) }
    if key == "pencil.onlineFonts" { return try? String(contentsOf: online, encoding: .utf8) }
    if key == "pencil.animations" { return try? String(contentsOf: motion, encoding: .utf8) }
    if key == "pencil.mirrorInterface" { return try? String(contentsOf: mirror, encoding: .utf8) }
    if key == "open-pencil-locale" { return (try? String(contentsOf: language, encoding: .utf8)) ?? ProcessInfo.processInfo.environment["WITNESS_LOCALE"] }
    return try? String(contentsOf: preference, encoding: .utf8)
  }
  func set(_ value: String, forKey key: String) { try? Data(value.utf8).write(to: key == "pencil.onlineFonts" ? online : key == "pencil.showMinimap" ? minimap : key == "pencil.snapToPixelGrid" ? pixelSnap : key == "open-pencil:home-files-view" ? homeView : key == "open-pencil:theme" ? theme : key == "pencil.zoomSpeed" ? speed : key == "pencil.animations" ? motion : key == "open-pencil-locale" ? language : key == "pencil.mirrorInterface" ? mirror : preference) }
  private var paths: [String] = []
  private var scopedPaths: URL? {
    guard ProcessInfo.processInfo.environment["TRIAL"]?.hasPrefix("scoped-files") == true else { return nil }
    return marker.deletingLastPathComponent().appendingPathComponent("recent-paths.json")
  }
  func stringArray(forKey key: String) -> [String]? {
    if ProcessInfo.processInfo.environment["TRIAL"] == "welcome-diagnostics-preparation-recent" {
      return [marker.deletingLastPathComponent().appendingPathComponent("PRIVATE_NAME.fig").path]
    }
    if let scopedPaths, let data = try? Data(contentsOf: scopedPaths) {
      return try? JSONDecoder().decode([String].self, from: data)
    }
    if ProcessInfo.processInfo.environment["TRIAL"]?.hasPrefix("welcome-rtl-home") == true {
      return ["Design-تصميم-42.fig", "Other.fig"].map { marker.deletingLastPathComponent().appendingPathComponent($0).path }
    }
    if ProcessInfo.processInfo.environment["TRIAL"] == "welcome-long-folders" {
      let prefix = String(repeating: "Project", count: 25)
      return ["A", "B"].map { marker.deletingLastPathComponent()
        .appendingPathComponent(prefix + $0).appendingPathComponent("Same.fig").path }
    }
    return paths
  }
  func set(_ value: [String], forKey key: String) {
    paths = value
    if let scopedPaths, let data = try? JSONEncoder().encode(value) {
      try? data.write(to: scopedPaths, options: .atomic)
    }
  }
}

// Online fonts come from a server on this Mac, or from nowhere.
func testOnline(_ url: URL) -> URL {
  let base = ProcessInfo.processInfo.environment["WITNESS_FONTS"] ?? "http://127.0.0.1:9"
  return URL(string: base + "/" + url.host! + url.path + (url.query.map { "?" + $0 } ?? ""))!
}

@MainActor private var requests: [String] = []
@MainActor private var reportDraft: ScopedFileRecords.Draft?
@MainActor private var openReportTab: String?
@MainActor private var windowsClosed = 0

@MainActor private final class DiagnosticsCompanion: AgentCompanion {
  typealias Reply = ProcessCompanion.Reply
  var opened: Reply?

  func receive(_ request: [String: Any], reply: @escaping Reply) {
    switch request["type"] as? String {
    case "credential":
      Task { try? await reply(["type": "credential", "credential": "PRIVATE_FIXTURE"]) }
    case "open":
      guard request["credential"] as? String == "PRIVATE_FIXTURE",
            request["prompt"] as? String == "PRIVATE_PROMPT" else { return }
      opened = reply
    default: break
    }
  }

  func close() { opened = nil }
}

// Neither local recording nor changing its preference should send a ping.
private final class DiagnosticsSink: URLProtocol, @unchecked Sendable {
  static let registered = URLProtocol.registerClass(DiagnosticsSink.self)
  override class func canInit(with request: URLRequest) -> Bool {
    request.url?.scheme == "http" || request.url?.scheme == "https"
  }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    print("unexpected diagnostics request")
    client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
  }
  override func stopLoading() {}
}

extension Board {
  // Force overflow with already classified fields in just the layout trials.
  func testDiagnosticFields(_ fields: String) -> String {
    guard trial.hasPrefix("welcome-diagnostics-wrap-") else { return fields }
    return Array(repeating: fields, count: 12).joined(separator: " · ")
  }

  func testFieldTraversal() {
    if trial.hasPrefix("welcome-diagnostics-") {
      precondition(DiagnosticsSink.registered)
      if trial == "welcome-diagnostics-open-report-relaunch" {
        Task {
          do { try await testRecoveredOpenReport() }
          catch { print("open report failed", error) }
        }
      }
      if trial == "welcome-diagnostics-refill" {
        NotificationCenter.default.addObserver(self, selector: #selector(refillDiagnostics),
                                               name: ScopedFileRecords.diagnosticsChanged, object: nil)
      }
      return
    }
    guard trial.hasPrefix("welcome-rtl-home-event-"), let count = Int(trial.suffix(1)), (1...4).contains(count) else { return }
    Task { @MainActor [weak self] in
      try? await Task.sleep(for: .milliseconds(900))
      guard let window = self?.window, window.firstResponder is NSTextView else { return }
      for _ in 0..<count {
        guard let tab = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: "\t", charactersIgnoringModifiers: "\t", isARepeat: false, keyCode: 48) else { return }
        window.sendEvent(tab)
        try? await Task.sleep(for: .milliseconds(150))
      }
      print("field traversal finished")
    }
  }

  func testReportOpened() {
    if trial.hasPrefix("welcome-diagnostics-open-report-") {
      Task {
        do {
          try await checkOpenReportState()
          record("report-opened")
          if ProcessInfo.processInfo.environment["OPEN_REPORT_CAPTURE"] == "1" {
            try await Task.sleep(for: .milliseconds(650))
            guard let content = window?.contentView,
                  let rep = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
              throw Failure("Missing open-report window")
            }
            content.cacheDisplay(in: content.bounds, to: rep)
            try rep.representation(using: .png, properties: [:])?.write(
              to: folder.appendingPathComponent("open-report-window.png"))
          }
        } catch { print("open report failed", error) }
      }
      return
    }
    guard trial == "welcome-diagnostics-report-snapshot" else { return }
    Task {
      try await ScopedFileRecords.shared.recordChatOutcome(.stopped, in: reportActivity)
    }
  }

  @objc private func refillDiagnostics(_ change: Notification) {
    NotificationCenter.default.removeObserver(self, name: ScopedFileRecords.diagnosticsChanged, object: nil)
    Task {
      let records = ScopedFileRecords.shared
      guard await records.diagnosticsSnapshot().stats?.count == 0 else { return }
      for _ in 0..<21 { try await records.recordDocumentFailure(.openFIG, in: reportActivity) }
    }
  }

  func reportEditorStatus() {
    if trial.hasPrefix("welcome-diagnostics-preparation-recovery-"), state?.dirty == true,
       paths[active] == nil, filename == "PRIVATE_RECOVERY.fig", order == [active], !busy {
      print("restored one dirty draft without a destination")
    }
    if trial.hasPrefix("welcome-diagnostics-wrap-") || trial == "welcome-diagnostics-fields" {
      for owner in NSApp.windows {
        guard let view = owner.firstResponder as? NSView,
              view.accessibilityIdentifier() == "diagnostics-fields",
              let scroll = view.subviews.compactMap({ $0 as? NSScrollView }).first,
              let doc = scroll.documentView, let text = doc.subviews.first else { continue }
        let clip = doc.visibleRect
        let frame = scroll.convert(scroll.bounds, to: nil)
        print("fields viewport", frame.minY, clip.minY, clip.height, text.frame.height,
              clip.width, text.frame.width, owner.contentView?.bounds.width ?? 0)
      }
    }
    print("editor-status", notice.stringValue)
    guard trial.hasPrefix("pane-labels") else { return }
    print("drawing", accessibilityLabel() ?? "")
    for handle in handles where !handle.isHidden {
      print("divider", handle.accessibilityLabel() ?? "")
    }
    for i in zoomMenus.indices where !zoomMenus[i].isHidden {
      print("zoom", zoomMenus[i].accessibilityLabel() ?? "", zoomMenus[i].item(at: 1)?.title ?? "")
      if !headers[i].isHidden {
        print("pane", headers[i].accessibilityLabel() ?? "", closes[i].accessibilityLabel() ?? "")
      }
    }
  }
  private var folder: URL {
    URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!)
  }
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"]! }

  private func observePanel(opening: Bool) {
    guard let window else { return }
    print("outgoing sheet", window.attachedSheet != nil)
    let id = active
    Task { @MainActor in
      for _ in 0..<130 {
        if let panel = window.attachedSheet as? NSSavePanel, panel.isVisible {
          print("panel kind correct", (panel is NSOpenPanel) == opening)
          panel.cancel(nil)
          for _ in 0..<60 where window.attachedSheet === panel {
            try? await Task.sleep(nanoseconds: 20_000_000)
          }
          print("cancel preserved edit", window.attachedSheet == nil && active == id &&
                state?.revision == 1 && state?.dirty == true)
          return
        }
        try? await Task.sleep(nanoseconds: 25_000_000)
      }
    }
  }

  // Suspend only the test copy, after serialization and before the file write.
  private func holdDialogSave() async throws {
    guard trial.hasPrefix("commands-saving-") else { return }
    guard let window else { throw Failure("Missing document window") }
    if trial.contains("-home-") {
      try await Task.sleep(nanoseconds: 1_500_000_000)
      guard shortcut("k", code: 40) else { throw Failure("Home Cmd+K unhandled") }
    }
    for _ in 0..<120 {
      if let sheet = window.attachedSheet, sheet.isKeyWindow,
         let owner = sheet.firstResponder, busy, state?.dirty == true {
        // Let Commands hand off to Settings before releasing the write.
        try await Task.sleep(nanoseconds: 700_000_000)
        if window.attachedSheet === sheet, sheet.isKeyWindow, sheet.firstResponder === owner {
          Task { @MainActor in
            for _ in 0..<100 {
              guard window.attachedSheet === sheet, sheet.isKeyWindow,
                    sheet.firstResponder === owner else { return }
              if !busy, active.isEmpty, state == nil {
                print("saved and closed behind focused sheet")
                return
              }
              try await Task.sleep(nanoseconds: 10_000_000)
            }
          }
          return
        }
      }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    throw Failure("Missing foreground sheet during save")
  }

  func testSaveURL(_ completion: @escaping (URL?) -> Void) {
    if trial.hasPrefix("placement-") || trial == "shift-resize" || trial == "alt-duplicate" {
      completion(folder.appendingPathComponent(trial + "-copy.fig"))
      return
    }
    if ["small-caps-save", "small-caps-edit", "small-caps-range"].contains(trial) {
      completion(folder.appendingPathComponent("saved.fig"))
      return
    }
    if trial == "shortcuts" {
      completion(folder.appendingPathComponent("shortcut-copy-\(requests.count).fig"))
      return
    }
    if trial.hasPrefix("commands-panel-"), let window {
      chooseSaveURL(window, completion: completion)
      return
    }
    if trial == "palette-save" {
      let marker = folder.appendingPathComponent("retry")
      let retry = FileManager.default.fileExists(atPath: marker.path)
      if !retry { FileManager.default.createFile(atPath: marker.path, contents: nil) }
      completion(folder.appendingPathComponent(retry ? "saved.fig" : "gold-preview.fig"))
      return
    }
    if trial == "close-real-panel", let window {
      chooseSaveURL(window) { url in
        print("panel cancelled", url == nil)
        completion(url)
      }
      Task { @MainActor in
        for _ in 0..<100 {
          if let panel = window.attachedSheet as? NSSavePanel, panel.isVisible {
            print("save panel attached")
            panel.cancel(nil)
            return
          }
          try? await Task.sleep(nanoseconds: 30_000_000)
        }
      }
      return
    }
    let name = trial == "close-failed" ? "exists.fig" : "closed.fig"
    completion(trial == "close-panel-cancel" ? nil : folder.appendingPathComponent(name))
  }

  func testFIGPreparation(_ next: Engine) async throws {
    guard trial.hasPrefix("welcome-diagnostics-preparation-") else { return }
    precondition((figPreparation != nil) == diagnosticsEnabled)
    let boundaries = [99, 100, 999, 1000, 4999, 5000, 29999, 30000]
    let buckets = boundaries.map { FIGPreparation.Bucket(.milliseconds($0)).rawValue }
    precondition(buckets == ["under-100ms", "100ms-1s", "100ms-1s", "1s-5s",
                             "1s-5s", "5s-30s", "5s-30s", "over-30s"])
    if trial.hasSuffix("-timed") { try await Task.sleep(for: .seconds(1)) }
    next.witnessNativeReply = { [weak self] request in
      guard let self, request["op"] as? String == "open" else { return }
      precondition((request["preparationProgress"] as? Bool == true) == diagnosticsEnabled)
      print("held FIG reply")
      if trial.hasSuffix("-cancel") { dispose() }
      if trial.hasSuffix("-toggle") {
        diagnosticsEnabled = false
        diagnosticsEnabled = true
      }
      if trial.hasSuffix("-disable") { diagnosticsEnabled = false }
      if trial.hasSuffix("-enable") { diagnosticsEnabled = true }
    }
  }

  private func testPagePreparations() async throws {
    try await settle()
    guard let engine, state?.pageName == "Find Source", window?.makeFirstResponder(self) == true else {
      throw Failure("Expected the first page")
    }
    try await page(false)
    if trial.hasSuffix("-resume") {
      precondition(!diagnosticsEnabled)
      engine.witnessNativeReply = { [weak self] request in
        guard request["op"] as? String == "nextPage" else { return }
        precondition(self?.figPreparation == nil)
        self?.diagnosticsEnabled = true
      }
      try await page(true)
      guard diagnosticsEnabled, state?.pageName == "Find Destination" else { throw Failure("Disabled switch") }
      engine.witnessNativeReply = { [weak self] request in
        if request["op"] as? String == "previousPage" { self?.dispose() }
      }
      try await page(false)
      guard closed else { throw Failure("Expected teardown during Page Up") }
    } else {
      engine.witnessNativeReply = { [weak self] request in
        guard request["op"] as? String == "nextPage" else { return }
        precondition(self?.figPreparation?.kind == .pageSwitch)
        try? await Task.sleep(for: .seconds(1))
      }
      try await page(true)
      engine.witnessNativeReply = nil
      guard state?.pageName == "Find Destination" else { throw Failure("Page Down") }
      let visit = state?.visit
      try await page(true)
      guard state?.pageName == "Find Destination", state?.visit == visit,
            notice.stringValue == "This page has unsupported layers." else { throw Failure("Unsupported page") }
      try await page(false)
      guard state?.pageName == "Find Source" else { throw Failure("Page Up") }
      engine.witnessNativeReply = { [weak self] request in
        guard request["op"] as? String == "nextPage" else { return }
        self?.diagnosticsEnabled = false
        self?.diagnosticsEnabled = true
      }
      try await page(true)
      guard state?.pageName == "Find Destination" else { throw Failure("Switch during toggle") }
      engine.witnessNativeReply = { [weak self] request in
        if request["op"] as? String == "previousPage" { self?.diagnosticsEnabled = false }
      }
      try await page(false)
      guard state?.pageName == "Find Source", state?.dirty == false, state?.revision == 0 else {
        throw Failure("Switch during disable")
      }
    }
    print("page preparations settled")
  }

  private func testFontPreparations() async throws {
    try await settle()
    guard let engine, let web = engine.agent.web, let window,
          let retry = noticeStops?().first(where: { $0.accessibilityIdentifier() == "font-status-retry" }) as? NSButton,
          !retry.isHiddenOrHasHiddenAncestor, window.makeFirstResponder(retry) else {
      throw Failure("Missing Retry fonts")
    }
    func pressRetry() async throws {
      retry.performClick(nil)
      try await settle()
      guard !retryingFonts, figPreparation == nil else { throw Failure("Unsettled retry") }
    }
    if trial.hasSuffix("-resume") {
      precondition(!diagnosticsEnabled)
      engine.witnessNativeReply = { [weak self] request in
        guard request["op"] as? String == "fonts" else { return }
        precondition(self?.figPreparation == nil)
        self?.diagnosticsEnabled = true
      }
      try await pressRetry()
      guard diagnosticsEnabled else { throw Failure("Disabled retry") }
      engine.witnessNativeReply = { [weak self] request in
        if request["op"] as? String == "fonts" { self?.dispose() }
      }
      try await pressRetry()
      guard closed else { throw Failure("Expected teardown during retry") }
    } else {
      // The same engine command also runs without a click on a preference change.
      paneCommand("fonts", index: 0)
      try await settle()
      // Queue the real button action behind a synthetic inspector commit.
      editingInspector = true
      run { try await Task.sleep(for: .seconds(5)) }
      try await pressRetry()
      guard window.firstResponder === retry, !fontIssues.isEmpty else { throw Failure("Retry focus") }

      // Reject one lookup, then return a decodable snapshot with a broken raster.
      _ = try await web.callAsyncJavaScript("""
        const exchange = window.exchange;
        let failed = false;
        window.exchange = async message => {
          if (message.op !== "fonts" || !message.retry) return exchange(message);
          if (!failed) {
            failed = true;
            throw Error("PRIVATE_FONT_ERROR");
          }
          window.exchange = exchange;
          const result = JSON.parse(await exchange(message));
          result.images.push({ id: "PRIVATE_LAYER", dx: 0, dy: 0, data: "AA==" });
          return JSON.stringify(result);
        };
        """, arguments: [:], in: nil, contentWorld: .page)
      try await pressRetry()
      guard notice.stringValue.contains("PRIVATE_FONT_ERROR") else { throw Failure("Expected rejected lookup") }
      try await pressRetry()
      guard notice.stringValue == "Invalid raster" else { throw Failure("Expected raster failure") }
      // Opting out while the action is queued must also discard its start time.
      editingInspector = true
      run { [self] in
        diagnosticsEnabled = false
        diagnosticsEnabled = true
      }
      try await pressRetry()
      engine.witnessNativeReply = { [weak self] request in
        guard request["op"] as? String == "fonts" else { return }
        self?.diagnosticsEnabled = false
        self?.diagnosticsEnabled = true
      }
      try await pressRetry()
      engine.witnessNativeReply = { [weak self] request in
        if request["op"] as? String == "fonts" { self?.diagnosticsEnabled = false }
      }
      try await pressRetry()
      guard !diagnosticsEnabled, state?.revision == 0, state?.dirty == false else { throw Failure("Retry state") }
    }
    print("font preparations settled")
  }

  private func testChatDiagnostics() async throws {
    let resume = trial.hasSuffix("-resume")
    guard diagnosticsEnabled == !resume else { throw Failure("Chat recording preference") }
    newDesign()
    try await settle()
    guard let agent = engine?.agent else { throw Failure("Missing chat host") }
    let provider = DiagnosticsCompanion()
    try await agent.attach(provider)
    func wait(_ label: String, until ready: () -> Bool) async throws {
      for _ in 0..<150 {
        if ready() { return }
        try await Task.sleep(for: .milliseconds(20))
      }
      throw Failure("Timed out waiting for " + label)
    }
    try await wait("chat") { self.chat?.status.stringValue == "Ready" }
    guard let panel = chat, window?.makeFirstResponder(panel.input) == true else { throw Failure("Missing chat") }
    panel.input.insertText("PRIVATE_PROMPT", replacementRange: .init(location: 0, length: 0))
    let failure = ["type": "error", "message": "PRIVATE_MESSAGE", "code": "PRIVATE_CODE",
                   "name": "PRIVATE_NAME", "stack": "PRIVATE_STACK"]
    let completion = ["type": "done", "finishReason": "PRIVATE_REASON"]
    func start(_ button: NSButton) async throws -> DiagnosticsCompanion.Reply {
      let late = provider.opened
      provider.opened = nil
      button.performClick(nil)
      try await wait("stream") {
        panel.status.stringValue == "Streaming" && panel.stop.isEnabled && provider.opened != nil
      }
      guard let reply = provider.opened else { throw Failure("Missing open") }
      // Deliver the previous turn's replies on the same port before the retry's text.
      try await late?(["type": "event", "event": ["type": "text", "text": "PRIVATE_LATE"]])
      try await late?(completion)
      try await late?(failure)
      try await reply(["type": "event", "event": ["type": "text", "text": "PRIVATE_RESPONSE"]])
      try await reply(["type": "event", "event": ["type": "diagnostic", "text": "PRIVATE_DETAIL"]])
      return reply
    }
    func check(_ status: String, count: Int) async throws {
      try await wait(status) { panel.status.stringValue == status && panel.again.isEnabled }
      let turn = agent.state?.conversation.last
      guard turn?.prompt == "PRIVATE_PROMPT", status == "Stopped" || turn?.text == "PRIVATE_RESPONSE",
            !panel.transcript.string.contains("PRIVATE_LATE"),
            state?.revision == 0, state?.dirty == false else { throw Failure("Unexpected chat or document") }
      try await agent.control("snapshot")
      let actual = await ScopedFileRecords.shared.diagnosticsSnapshot().stats?.count
      guard actual == count else { throw Failure("Expected \(count) after \(status), got \(actual ?? -1)") }
    }
    func move(_ reply: DiagnosticsCompanion.Reply, _ call: String, _ id: String, preview: Bool = false) async throws {
      let intent: [String: Any] = ["kind": "move", "id": id, "x": 180, "y": 80]
      let event: [String: Any] = ["type": preview ? "preview" : "commit", "callId": call,
                                  "intent": intent, "args": "PRIVATE_ARGS", "result": "PRIVATE_RESULT"]
      try await reply(["type": "event", "event": event])
    }
    func calls() -> [String] { agent.state?.conversation.last?.calls.map(\.state) ?? [] }
    if trial.hasSuffix("-tools") {
      insert()
      try await settle()
      guard let id = state?.rows.first?.id, state?.revision == 1, let web = agent.web else {
        throw Failure("Missing tool target")
      }
      let stream = try await start(panel.send)
      try await move(stream, "PRIVATE_MOVE", id, preview: true)
      try await wait("preview") { agent.state?.preview?.intent.id == id }
      for _ in 0..<2 { try await move(stream, "PRIVATE_MOVE", id) }
      try await wait("commit") { state?.revision == 2 && calls() == ["committed"] && !busy }
      try await move(stream, "PRIVATE_NO_CHANGE", id)
      for _ in 0..<2 { try await move(stream, "PRIVATE_CALL", "PRIVATE_MISSING") }
      try await move(stream, "PRIVATE_DISCARD", id, preview: true)
      try await wait("unchanged and refused") { calls() == ["committed", "unchanged", "refused", "preview"] }
      try await agent.control("snapshot")
      let count = await ScopedFileRecords.shared.diagnosticsSnapshot().stats?.count
      guard count == 7 else { throw Failure("Expected 7 after moves, got \(count ?? -1)") }
      panel.stop.performClick(nil)
      try await wait("discard") { calls().last == "discarded" && panel.undo.isEnabled }
      try await move(stream, "PRIVATE_LATE", id)
      panel.undo.performClick(nil)
      try await wait("undo") {
        state?.revision == 3 && state?.rows.first?.x == 16 && calls().first == "undone" && panel.restore.isEnabled
      }
      panel.restore.performClick(nil)
      try await wait("restore") {
        state?.revision == 4 && state?.rows.first?.x == 180 && calls().first == "committed" && panel.again.isEnabled
      }
      try await agent.control("snapshot")
      guard await ScopedFileRecords.shared.diagnosticsSnapshot().stats?.count == 8 else {
        throw Failure("Expected only Stop after moves")
      }
      // Regenerate reverses the restored edit before the next stream.
      let faults = try await start(panel.again)
      try await wait("regenerate") { state?.revision == 5 && state?.rows.first?.x == 16 }
      _ = try await web.callAsyncJavaScript("""
        const errors = [Object.assign(Error("PRIVATE_NODE"), {name: "PRIVATE_NAME"}), TypeError("Failed to fetch"),
          TypeError("PRIVATE_MESSAGE"), RangeError("PRIVATE_RANGE"), ReferenceError("PRIVATE_REF"), "PRIVATE_VALUE"];
        window.testMoveValidation = () => { throw errors.shift(); };
        """, in: nil, contentWorld: .page)
      for index in 0..<6 {
        for _ in 0..<2 { try await move(faults, "PRIVATE_EXCEPTION_\(index)", id) }
      }
      try await faults(completion)
      try await wait("exceptions") { panel.status.stringValue == "Completed" }
      guard calls() == Array(repeating: "refused", count: 6), state?.revision == 5 else {
        throw Failure("Unexpected exception outcomes")
      }
      print("tool diagnostics settled")
      return
    }
    let first = try await start(panel.send)
    try await first(failure)
    try await check("Failed", count: 1)
    // Disable during streaming on the first launch. On relaunch, start disabled.
    for status in ["Stopped", "Completed", "Failed"] {
      let reply = try await start(panel.again)
      if !resume { diagnosticsEnabled = false }
      try await move(reply, "PRIVATE_CALL", "PRIVATE_MISSING")
      try await wait("disabled refusal") { calls() == ["refused"] }
      if status == "Stopped" { panel.stop.performClick(nil) }
      else { try await reply(status == "Completed" ? completion : failure) }
      try await check(status, count: 1)
      if !resume {
        diagnosticsEnabled = true
        try await check(status, count: 1)
      }
    }
    if resume {
      diagnosticsEnabled = true
      try await check("Failed", count: 1)
      _ = try await start(panel.again)
      panel.stop.performClick(nil)
      try await check("Stopped", count: 2)
      let retry = try await start(panel.again)
      try await retry(completion)
      try await check("Completed", count: 3)
      let final = try await start(panel.again)
      try await final(failure)
      try await check("Failed", count: 4)
      let pending = try await start(panel.again)
      dispose()
      try await pending(completion)
      try await pending(failure)
    } else {
      diagnosticsEnabled = false
    }
    print("chat diagnostics settled")
  }

  private enum ReportOperation: String, CaseIterable { case `import`, export, save }

  private func waitForOpenReportDraft(after previous: Data? = nil) async throws -> ScopedFileRecords.Draft {
    for _ in 0..<100 {
      let drafts = try await ScopedFileRecords.shared.drafts()
      if drafts.count == 1, let draft = drafts.first, draft.bytes != previous { return draft }
      try await Task.sleep(for: .milliseconds(50))
    }
    throw Failure("Missing current recovery draft")
  }

  private func checkOpenReportState() async throws {
    guard openReportTab == active, order == [active], paths[active] == nil else {
      throw Failure("Changed open-report tab")
    }
    let drafts = try await ScopedFileRecords.shared.drafts()
    guard let reportDraft, drafts.count == 1, drafts[0].id == reportDraft.id,
          drafts[0].name == reportDraft.name, drafts[0].bytes == reportDraft.bytes else {
      throw Failure("Changed open-report draft")
    }
  }

  private func testRecoveredOpenReport() async throws {
    for _ in 0..<100 {
      if state?.dirty == true, !busy { break }
      try await Task.sleep(for: .milliseconds(50))
    }
    guard order == [active], paths[active] == nil, state?.dirty == true, state?.nodes == 4,
          let layer = state?.rows.first, layer.name == "PRIVATE_LAYER",
          layer.selectionRows.contains(where: { $0.name == "PRIVATE_CONTENT" }) else {
      throw Failure("Missing recovered SVG layer")
    }
    apply(["kind": "select", "ids": [layer.id]])
    try await settle()
    try await captureSVGExport(to: folder.appendingPathComponent("reopened.svg"))
    print("open report recovered")
  }

  private func testFailedOpenReport() async throws {
    newDesign()
    try await settle()
    try await dropDiagnosticFiles(["PRIVATE_LAYER.svg"])
    guard let layer = state?.selected, layer.name == "PRIVATE_LAYER" else {
      throw Failure("Missing open-report selection")
    }
    let artwork = try await waitForOpenReportDraft()
    insert()
    try await settle()
    let rectangle = try await waitForOpenReportDraft(after: artwork.bytes)
    history("undo")
    try await settle()
    apply(["kind": "select", "ids": [layer.id]])
    try await settle()
    reportDraft = try await waitForOpenReportDraft(after: rectangle.bytes)
    guard reportDraft?.id == artwork.id, rectangle.id == artwork.id else {
      throw Failure("Changed draft ID during edits")
    }
    openReportTab = active
    record("before-failure")
    open(folder.appendingPathComponent("PRIVATE_NAME.fig"))
    try await settle()
    guard notice.stringValue.contains("Invalid FIG chunks") else {
      throw Failure("Expected failed FIG open: " + notice.stringValue)
    }
    if trial.hasSuffix("-lost-draft"), let reportDraft {
      try await ScopedFileRecords.shared.remove(reportDraft.id)
    }
    if trial.hasSuffix("-lost-selection") {
      apply(["kind": "select", "ids": [String]()])
      try await settle()
    }
    try await checkOpenReportState()
    record("after-failure")
    if trial.hasSuffix("-stray-request") {
      _ = try? await URLSession.shared.data(from: URL(string: "http://127.0.0.1:9/step49")!)
    }
  }

  private func testOpenReportRecovery() async throws {
    try await checkOpenReportState()
    record("after-cancel")
    history("undo")
    try await settle()
    guard state?.nodes == 2, state?.rows.isEmpty == true, state?.selection.isEmpty == true,
          state?.undo == nil, state?.redo == "Drop files" else { throw Failure("Expected one SVG undo") }
    for _ in 0..<100 {
      if try await ScopedFileRecords.shared.drafts().isEmpty { break }
      try await Task.sleep(for: .milliseconds(50))
    }
    guard try await ScopedFileRecords.shared.drafts().isEmpty else { throw Failure("Undo left a stale draft") }
    history("redo")
    try await settle()
    let draft = try await waitForOpenReportDraft()
    guard draft.id == reportDraft?.id else { throw Failure("Changed redo draft ID") }
    record("after-redo")
    try await captureSVGExport(to: folder.appendingPathComponent("before.svg"))
    print("open report ready to recover")
  }

  private func testDocumentReport(_ operation: ReportOperation) async throws {
    if trial.hasSuffix("-reopen") {
      open(folder.appendingPathComponent("closed.fig"))
      try await settle()
      guard state?.nodes == 4, state?.rows.count == 1,
            let layer = state?.rows.first, layer.name == "PRIVATE_LAYER",
            layer.selectionRows.contains(where: { $0.name == "PRIVATE_CONTENT" }),
            state?.dirty == false else { throw Failure("Missing saved SVG layer") }
      apply(["kind": "select", "ids": [layer.id]])
      try await settle()
      try await captureSVGExport(to: folder.appendingPathComponent("reopened.svg"))
      print("document report reopened")
      return
    }
    newDesign()
    try await settle()
    try await dropDiagnosticFiles(["PRIVATE_LAYER.svg"])
    guard state?.selected?.name == "PRIVATE_LAYER", state?.dirty == true,
          state?.undo == "Drop files" else { throw Failure("Missing selected SVG: " + notice.stringValue) }
    if trial.hasSuffix("-recover") {
      try await captureSVGExport(to: folder.appendingPathComponent("before.svg"))
    }
    record("before-failure")
    switch operation {
    case .save:
      save(to: folder.appendingPathComponent("PRIVATE_EXISTING.fig"))
      try await settle()
      let drafts = try await ScopedFileRecords.shared.drafts()
      guard notice.stringValue.contains("conflict"), drafts.count == 1 else {
        throw Failure("Expected FIG conflict and one recovery draft: " + notice.stringValue)
      }
      reportDraft = drafts[0]
    case .import:
      try await dropDiagnosticFiles(["PRIVATE_PARTIAL.svg", "PRIVATE_BAD.SVG"])
      guard notice.stringValue.contains("MALFORMED_PAYLOAD") else {
        throw Failure("Expected malformed SVG: " + notice.stringValue)
      }
    case .export:
      try await captureSVGExport(to: folder.appendingPathComponent("PRIVATE_EXISTING.svg"))
      guard svgExportSuggestion == "PRIVATE_LAYER.svg", notice.stringValue == ScopedFileError.conflict.localizedDescription
        else { throw Failure("Expected SVG conflict: " + notice.stringValue) }
    }
    record("after-failure")
  }

  private func dropDiagnosticFiles(_ names: [String]) async throws {
    let drag = transferDrag(names)
    defer { drag.draggingPasteboard.releaseGlobally() }
    layoutSubtreeIfNeeded()
    let pane = singlePane.bounds
    drag.draggingLocation = convert(CGPoint(x: pane.midX, y: pane.midY), to: nil)
    guard draggingEntered(drag) == .copy, performDragOperation(drag) else {
      throw Failure("Rejected drop \(names) at \(pane)")
    }
    try await settle()
  }

  private func testDocumentFailures() async throws {
    let resume = trial.hasSuffix("-resume")
    guard diagnosticsEnabled == !resume else { throw Failure("Document recording preference") }
    newDesign()
    try await settle()
    guard let engine, let web = engine.agent.web else { throw Failure("Missing document engine") }
    func drop(_ names: [String], expecting message: String) async throws {
      try await dropDiagnosticFiles(names)
      guard notice.stringValue.contains(message), state?.revision == 0, state?.dirty == false else {
        throw Failure("Unexpected drop result: " + notice.stringValue)
      }
    }
    try await drop(["PRIVATE_FILE.SVG"], expecting: "MALFORMED_PAYLOAD")
    try await drop(["PRIVATE_FILE.SVG", "PRIVATE_DESIGN.pen"], expecting: "PRIVATE_DESIGN.pen")
    try await drop(["PRIVATE_FILE.SVG", "PRIVATE_MISSING.png"], expecting: "Unable to read transfer file")
    insert()
    try await settle()
    guard let before = state, before.dirty, before.revision == 1, svgExportButton.isEnabled,
          !svgExportButton.isHidden else { throw Failure("Missing export selection") }
    func export(_ destination: String?) async throws {
      svgExportDestination = destination.map { folder.appendingPathComponent($0) }
      defer { svgExportDestination = nil }
      svgExportSuggestion = nil
      guard svgExportButton.sendAction(svgExportButton.action, to: svgExportButton.target),
            svgExportSuggestion != nil, busy == (destination != nil) else { throw Failure("Export panel") }
      try await settle()
      guard state?.revision == before.revision, state?.selection == before.selection,
            state?.dirty == before.dirty, state?.undo == before.undo, state?.redo == before.redo else {
        throw Failure("Export changed document history")
      }
    }
    _ = try await web.callAsyncJavaScript("""
      const exchange = window.exchange;
      window.exchange = async message => {
        if (message.op !== "export") return exchange(message);
        window.exchange = exchange;
        throw Object.assign(Error("PRIVATE_MESSAGE"), {name:"PRIVATE_NAME", code:"PRIVATE_CODE", stack:"PRIVATE_STACK"});
      };
      """, arguments: [:], in: nil, contentWorld: .page)
    try await export("PRIVATE_ENGINE.svg")
    guard notice.stringValue.contains("PRIVATE_MESSAGE") else { throw Failure("Expected export rejection") }
    let records = ScopedFileRecords.shared
    guard await records.diagnosticsSnapshot().stats?.count == 4 else {
      throw Failure("Unexpected drop or engine failure count")
    }
    diagnosticsEnabled = resume
    try await export(nil)
    guard await records.diagnosticsSnapshot().stats?.count == 4 else { throw Failure("Recorded cancellation") }
    try await export("PRIVATE_EXISTING.svg")
    guard notice.stringValue == ScopedFileError.conflict.localizedDescription,
          await records.diagnosticsSnapshot().stats?.count == (resume ? 5 : 4) else {
      throw Failure("Expected conflict: " + notice.stringValue)
    }
    if resume {
      try await export("retry.svg")
      // A late undecodable export reply after teardown is not another failure.
      _ = try await web.callAsyncJavaScript("""
        const exchange = window.exchange;
        window.exchange = message => message.op === "export" ? "{}" : exchange(message);
        """, arguments: [:], in: nil, contentWorld: .page)
      engine.witnessNativeReply = { [weak self] request in
        if request["op"] as? String == "export" { self?.dispose() }
      }
      svgExportDestination = folder.appendingPathComponent("PRIVATE_LATE.svg")
      svgExportButton.performClick(nil)
      try await settle()
      guard closed else { throw Failure("Expected teardown during export") }
    }
    print("document diagnostics settled")
  }

  func testOpen() {
    if trial.hasPrefix("welcome-diagnostics-open-report-"), !trial.hasSuffix("-relaunch") {
      Task {
        do { try await testFailedOpenReport() }
        catch { print("open report failed", error) }
      }
      return
    }
    if let operation = ReportOperation.allCases.first(where: { trial.hasPrefix("welcome-diagnostics-" + $0.rawValue + "-report-") }) {
      Task {
        do { try await testDocumentReport(operation) }
        catch { print("document report failed", error) }
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-chat-") {
      Task {
        do { try await testChatDiagnostics() }
        catch { print("chat diagnostics failed", error) }
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-documents-") {
      Task {
        do { try await testDocumentFailures() }
        catch { print("document diagnostics failed", error) }
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-fonts-") {
      open(folder.appendingPathComponent("PRIVATE_NAME.fig"))
      Task {
        do { try await testFontPreparations() }
        catch { print("font preparation failed", error) }
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-pages-") {
      open(folder.appendingPathComponent("PRIVATE_NAME.fig"))
      Task {
        do { try await testPagePreparations() }
        catch { print("page preparation failed", error) }
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-report-") {
      Task {
        let records = ScopedFileRecords.shared
        for i in 0..<51 {
          try await records.recordRuntimeFailure(source: i.isMultiple(of: 2) ? "window" : "rejection",
                                                 name: "PRIVATE_NAME", code: "22", in: reportActivity)
        }
        try await records.recordChatOutcome(.failed, in: ReportActivity())
        print("report events ready")
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-runtime-") {
      run { [self] in
        try await loadDocument(nil, name: "Synthetic")
        guard let web = engine?.agent.web else { return }
        let burst = try String(contentsOf: folder.appendingPathComponent("burst.js"), encoding: .utf8)
        let result = try await web.callAsyncJavaScript(burst, arguments: [:], in: nil, contentWorld: .page)
        if let status = result as? String { print("runtime burst", status) }
      }
      return
    }
    if trial.hasPrefix("welcome-diagnostics-") {
      if trial == "welcome-diagnostics-preparation-recent" {
        if let recent = recentFiles.first { reopen(recent.token) }
        return
      }
      let name = trial == "welcome-diagnostics-jam" ? "PRIVATE_NAME.jam" : "PRIVATE_NAME.fig"
      let file = folder.appendingPathComponent(name)
      if trial == "welcome-diagnostics-preparation-launch" {
        openLaunch("1:" + file.absoluteString)
      } else {
        open(file)
      }
      return
    }
    if trial.hasPrefix("commands-panel-"), state != nil {
      observePanel(opening: true)
      choose()
      return
    }
    if trial == "shortcuts", !order.isEmpty { requests.append("open"); return }
    if trial == "palette-open" || trial == "palette-cancel", state != nil {
      print("picker requested")
      if trial == "palette-open" { open(folder.appendingPathComponent("other.fig")) }
      return
    }
    let name = trial.hasPrefix("rtl-close-") ? "Design-تصميم-42.fig" :
      (["restart", "firstUndo"].contains(trial) ? "copy.fig" : "gold-preview.fig")
    let source = ["small-caps-reopen", "small-caps-edit-reopen", "small-caps-range-reopen"].contains(trial)
      ? folder.deletingLastPathComponent().appendingPathComponent("saved.fig") : folder.appendingPathComponent(name)
    open(source)
    if trial == "close-real-panel" { return }
    Task { @MainActor in
      do {
        try await settle()
        if trial == "missing" {
          print("missing", notice.stringValue)
          return
        }
        // Engine completion can precede Exact resizing the Home footer to the editor.
        // The probe window is 1540 × 960 with a 58-point toolbar.
        for _ in 0..<100 {
          if superview?.bounds.height == 902 { break }
          try await Task.sleep(nanoseconds: 10_000_000)
        }
        guard superview?.bounds.height == 902 else { throw Failure("Editor did not replace Home") }
        layoutSubtreeIfNeeded()
        record("open")
        if trial == "placement-frame" {
          try await checkNestedFrameMove()
          return
        }
        if trial == "placement-gap" {
          try await checkCardGapMove()
          return
        }
        if trial == "placement-reversal" {
          try await checkParentReversal()
          return
        }
        if trial.hasPrefix("placement-") {
          try await checkNestedPlacement()
          return
        }
        if trial == "alt-duplicate" {
          guard let window else { throw Failure("Missing document window") }
          try await checkAltDuplicate(window)
          return
        }
        if trial == "shift-resize" {
          guard let window else { throw Failure("Missing document window") }
          try await checkShiftResize(window)
          return
        }
        if ["authoring-rectangle", "authoring-polygon", "authoring-star", "authoring-nested-rectangle"].contains(trial) {
          try await checkTrialAuthoringRectangle()
          return
        }
        if trial == "revision-panel" {
          let original = filename
          for code in ["fr", "de", "ja", "en"] {
            if code != "fr" { localize?([], code) }
            print("save-panel", code, savePanel.prompt, savePanel.suggestion(for: filename), savePanel.message)
            print("save-name", code, savePanel.suggestion(for: "Résumé.v2.FIG"))
          }
          guard filename == original, !busy, state?.dirty == false else { throw Failure("Changed source") }
          return
        }
        if trial == "revision-operation" {
          try await checkTrialRevisionOperation()
          return
        }
        if trial == "palette-design" || trial == "palette-tab" {
          try await checkTrialPaletteDesign()
          return
        }
        if trial == "palette-adjacent" || trial == "palette-single" {
          try await checkTrialPaletteAdjacent()
          return
        }
        if trial == "palette-history" {
          try await checkTrialPaletteHistory()
          return
        }
        if trial == "palette-floor" {
          try await checkTrialPaletteFloor()
          return
        }
        if trial == "palette" {
          try await checkTrialPalette()
          return
        }
        if trial == "menu" {
          try await checkTrialMenu()
          return
        }
        if trial == "workspace-scenario" { try await testWorkspace(); return }
        if trial == "wheel-split" {
          try await checkTrialWheelSplit()
          return
        }
        if trial == "temporary-zoom" {
          try await checkTrialTemporaryZoom()
          return
        }
        if trial == "label-reversals" {
          guard let window, let rows = state?.rows else { throw Failure("Missing label scene") }
          let target = try await selectCardLabel(rows, window: window)
          try await replayWheelReversals(window: window, target: target)
          return
        }
        if trial == "wheel-reversals" || trial == "caption-reversals" {
          try await checkTrialWheelReversals()
          return
        }
        if trial == "zoom-speed" {
          try await checkTrialZoomSpeed()
          return
        }
        if trial == "group-size" || trial == "hidden-size" {
          try await testGroupSize(hidden: trial == "hidden-size")
          return
        }
        if trial.hasPrefix("online-fonts") { try await testOnlineFonts() }
        if trial == "marked-label" {
          try await checkTrialMarkedLabel()
          return
        }
        if trial == "preview-label" {
          try await checkTrialPreviewLabel()
          return
        }
        if trial == "point-label" {
          try await checkTrialPointLabel()
          return
        }
        if trial == "double-label" {
          try await checkTrialDoubleLabel()
          return
        }
        if trial == "navigate-label" {
          try await checkTrialNavigateLabel()
          return
        }
        if trial == "type-label" {
          try await checkTrialTypeLabel()
          return
        }
        if trial == "delete-label" {
          try await checkTrialDeleteLabel()
          return
        }
        if trial == "clipboard-label" {
          try await checkTrialClipboardLabel()
          return
        }
        if trial == "caret-label" {
          try await checkTrialCaretLabel()
          return
        }
        if trial == "indent-label" {
          try await checkTrialIndentLabel()
          return
        }
        if trial == "list-label" {
          try await checkTrialListLabel()
          return
        }
        if trial == "range-link" || trial == "range-node" {
          try await checkTrialRangeLink()
          return
        }
        if trial == "format-label" {
          try await checkTrialFormatLabel()
          return
        }
        if trial == "select-label" {
          try await checkTrialSelectLabel()
          return
        }
        if trial == "decoration-focus" { try await verifyDecorationFocus(); return }
        if trial == "decoration-removal" { try await verifyDecorationRemoval(); return }
        if trial == "decoration-sampling" || trial == "decoration-sampled-channel" {
          try await verifyPendingDecorationSampling(blur: trial == "decoration-sampling")
          return
        }
        if trial == "decoration-loupe" { try await verifyCoalescedDecorationLoupe(); return }
        if trial == "auto-underline-inspector" { try await testAutoUnderlineLengths(); return }
        if trial == "range-length-position-focus" { try await testRangeLengthPositionFocus(); return }
        if trial == "case-inspector" || trial == "p3-swatch" {
          try await checkTrialCaseInspector()
          return
        }
        if trial == "path-label" || trial == "path-mirror" {
          try await checkTrialPathLabel()
          return
        }
        if trial == "grow-label" {
          try await checkTrialGrowLabel()
          return
        }
        if trial == "bound-size" {
          try await checkTrialBoundSize()
          return
        }
        if trial == "small-caps-menu" {
          try await checkTrialSmallCapsMenu()
          return
        }
        if trial == "link-inspector" {
          try await checkTrialLinkInspector()
          return
        }
        if trial == "check-tasks" || trial == "check-hanging-tasks" {
          try await checkTrialCheckTasks()
          return
        }
        if trial == "small-caps-edit" || trial == "small-caps-edit-reopen" {
          try await testSmallCapsEdit(reopen: trial == "small-caps-edit-reopen")
          return
        }
        if trial == "small-caps-range" || trial == "small-caps-range-reopen" {
          try await testSmallCapsRange(reopen: trial == "small-caps-range-reopen")
          return
        }
        if ["paint-roots", "paint-modes", "small-caps-save", "small-caps-reopen"].contains(trial)
            || trial.hasPrefix("online-fonts") {
          try await checkTrialPaintRoots()
          return
        }
        if trial.hasPrefix("font-notice") {
          try await testFontNotice()
          return
        }
        if trial == "paint-cycles" {
          try await testPaintCycles()
          return
        }
        if trial == "paint-boolean" {
          try testBooleanMatrix()
          return
        }
        if trial == "paint-ramps" {
          try testGradientImages()
          return
        }
        if trial == "paint-filters" {
          try testImageFilters()
          return
        }
        if trial == "paint-images" {
          try testPaintImages()
          return
        }
        if trial == "paint-dashes" {
          try testPaintDashes()
          return
        }
        if trial == "stroked-sticky" {
          try await checkTrialStrokedSticky()
          return
        }
        if trial == "paint-overlap" {
          try await testPaintOverlap()
          return
        }
        if trial == "grid-size" {
          try await testGridSize()
          return
        }
        if trial == "grid-wheel" {
          try await checkTrialGridWheel()
          return
        }
        if trial == "wheel-zoom" {
          try await checkTrialWheelZoom()
          return
        }
        if ["middle-pan", "space-pan", "split-pan"].contains(trial) {
          try await checkTrialMiddlePan()
          return
        }
        if trial == "ruler-ticks" {
          try await checkTrialRulerTicks()
          return
        }
        if trial == "minimap-hide" {
          try await checkTrialMinimapHide()
          return
        }
        if trial == "minimap-menu" {
          try await checkTrialMinimapMenu()
          return
        }
        if trial == "minimap-split" {
          try await checkTrialMinimapSplit()
          return
        }
        if trial == "minimap-line" || trial == "canvas-line" {
          try await checkTrialMinimapLine()
          return
        }
        if trial == "minimap" {
          try await checkTrialMinimap()
          return
        }
        if trial == "pixel-grid" {
          try await checkTrialPixelGrid()
          return
        }
        if trial == "wheel-pan" {
          try await checkTrialWheelPan()
          return
        }
        if trial == "secondary-frame" || trial == "secondary-clear" || trial == "secondary-locked" {
          try await checkTrialSecondaryFrame()
          return
        }
        if trial == "material-selection" {
          try await checkTrialMaterialSelection()
          return
        }
        if trial == "narrow-frame" {
          try await checkTrialNarrowFrame()
          return
        }
        if trial == "tall-frame" || trial == "section-cover" {
          try await checkTrialTallFrame()
          return
        }
        if trial == "nested-frame" || trial == "nested-turn" {
          try await checkTrialNestedFrame()
          return
        }
        if trial == "child-shift" {
          try await checkTrialChildShift()
          return
        }
        if trial == "page-guide" {
          try await checkTrialPageGuide()
          return
        }
        if trial == "frame-guide" {
          try await checkTrialFrameGuide()
          return
        }
        if trial == "guide-move" {
          try await checkTrialGuideMove()
          return
        }
        if trial == "guide-lines" {
          try await checkTrialGuideLines()
          return
        }
        switch trial {
        case "section-clicks", "section-painted", "stack-clip", "stack-open", "stack-locked",
             "empty-clear", "both-clear", "section-pair", "over-solid", "over-glass":
          try await testSectionSelection(frameCount: 2)
          return
        case "section-swatches", "section-order", "painted-parent", "painted-row", "text-stack",
             "mixed-row", "mixed-marquee", "turned-title", "diagonal-caption":
          try await testSectionSelection(frameCount: 1)
          return
        default:
          break
        }
        if trial == "low-zoom" {
          try await testMarqueeBorder()
          return
        }
        if trial == "frame-box" {
          try await checkTrialFrameBox()
          return
        }
        if trial == "selection-keys" {
          try await checkTrialSelectionKeys()
          return
        }
        if trial == "move-threshold" || trial == "switch-move" || trial == "switch-pending" || trial == "first-move" || trial == "guide-snap" || trial == "object-snap" || trial.hasPrefix("pixel-snap-") {
          try await checkTrialMoveThreshold()
          return
        }
        if trial == "mixed-card" {
          try await checkTrialMixedCard()
          return
        }
        if trial == "card-inspector" {
          try await checkTrialCardInspector()
          return
        }
        if trial == "reflected-box" {
          try await checkReflectedBox()
          return
        }
        if trial == "reflected-section" || trial == "reflected-reversals" {
          try await checkReflectedSection(replay: trial == "reflected-reversals")
          return
        }
        if trial == "nested-board" {
          try await checkNestedBoard()
          return
        }
        if trial == "click-cards" || trial == "round-card" {
          try await checkCardHover(rounded: trial == "round-card")
          return
        }
        if trial == "stacked-cards" {
          try await checkStackedCards()
          return
        }
        if trial == "hug-card" {
          try await checkTrialHugCard()
          return
        }
        if trial == "frame-cards-500" || trial == "frame-cards-2000" {
          try await checkTrialFrameCards500()
          return
        }
        if trial == "turnclip" || trial == "turnoverflow" {
          try await checkTrialTurnclip()
          return
        }
        if trial == "turned-rectangle" {
          try await checkTrialTurnedRectangle()
          return
        }
        if ["shift-move", "split-move", "box-select", "split-box"].contains(trial) {
          try await checkTrialShiftMove()
          return
        }
        if trial == "locked-rectangles" {
          try await checkTrialLockedRectangles()
          return
        }
        if ["rounded-hover", "smooth-hover", "sides-hover"].contains(trial) {
          try await checkTrialRoundedHover()
          return
        }
        if trial == "hidden-rectangles" || trial == "clear-rectangles" {
          try await checkTrialHiddenRectangles()
          return
        }
        if trial == "page-visits" { try await testPages(); return }
        if trial == "page-transfer" { try await verifyPageTransfer(); return }
        if trial == "split" || trial == "down" { try await testSplit(down: trial == "down"); return }
        if trial == "tour" {
          try await checkTrialTour()
          return
        }
        if trial == "home" {
          try await checkTrialHome()
          return
        }
        if trial == "canvas-transfer" {
          try await verifyCanvasTransfer()
          return
        }
        if trial == "image-crop" {
          try await verifyImageCrop()
          return
        }
        if trial == "drop" {
          try await verifyDrops()
          return
        }
        if trial == "tabs" {
          try await checkTrialTabs()
          return
        }
        if trial == "firstUndo" {
          try await checkTrialFirstUndo()
          return
        }
        if trial == "restart" {
          try await checkTrialRestart()
          return
        }
        guard let window else { return }
        if trial == "select-menu" {
          // The script presses Select all, then Select inverse.
          for _ in 0..<800 where state?.selection.count != 4 || busy { try await Task.sleep(nanoseconds: 10_000_000) }
          guard state?.selection.count == 4 else { throw Failure("Select all did nothing") }
          for _ in 0..<800 where state?.selection.isEmpty != true || busy { try await Task.sleep(nanoseconds: 10_000_000) }
          guard state?.selection.isEmpty == true, window.firstResponder === self else { throw Failure("Select inverse did nothing") }
          print("select menu passed")
          return
        }
        if trial == "select-layers" {
          try await checkTrialSelectLayers(window)
          return
        }
        if trial == "frame-menu" {
          try await checkTrialFrameMenu()
          return
        }
        if trial == "frame-cover" {
          try await checkTrialFrameCover(window)
          return
        }
        if trial == "frame-zoom" {
          try await checkTrialFrameZoom(window)
          return
        }
        if trial == "canvas-aids" {
          try await checkTrialCanvasAids(window)
          return
        }
        if trial == "shortcuts" { return try await verifyShortcuts(window) }
        if trial.hasPrefix("commands-settings") {
          try await checkTrialCommandsSettings(window)
          return
        }
        if trial == "commands-key" || trial == "commands-modal" || trial == "commands-return" {
          try await checkTrialCommandsKey(window)
          return
        }
        if trial.hasPrefix("inactive-") {
          try await checkTrialInactiveVariants()
          return
        }
        if trial == "inactive" {
          try await checkTrialInactive()
          return
        }
        if trial == "panel-position" {
          try await checkTrialPanelPosition(window)
          return
        }
        if trial == "panel-contrast" {
          zoomActive(to: 2)
          try await settle()
          toggleUI()
          try await settle()
          print("panel-contrast", panelsHidden && scale == 2 && notice.frame.width < bounds.width / 2)
          return
        }
        if trial == "panel-keys" {
          try await checkTrialPanelKeys(window)
          return
        }
        if trial == "view-keys" {
          try await checkTrialViewKeys(window)
          return
        }
        if trial == "history-keys" {
          try await checkTrialHistoryKeys(window)
          return
        }
        if trial == "keyboard" {
          try await checkTrialKeyboard()
          return
        }
        guard trial == "edit" else { return }
        try await checkTrialEdit(window, name: name)
      } catch { print("probe failure", error) }
    }
  }

  private func placementSample(_ image: NSBitmapImageRep, _ point: CGPoint) -> NSColor? {
    let px = Int(point.x * CGFloat(image.pixelsWide) / bounds.width)
    let py = Int(point.y * CGFloat(image.pixelsHigh) / bounds.height)
    guard (0..<image.pixelsWide).contains(px), (0..<image.pixelsHigh).contains(py) else { return nil }
    return image.colorAt(x: px, y: py)?.usingColorSpace(.sRGB)
  }

  private func placementCapture() throws -> NSBitmapImageRep {
    guard let image = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Placement capture") }
    cacheDisplay(in: bounds, to: image)
    return image
  }

  private func placementPoint(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
    project(CGRect(x: x, y: y, width: 0, height: 0)).origin
  }

  private func placementMouse(_ window: NSWindow, _ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat,
                              _ flags: NSEvent.ModifierFlags = []) -> NSEvent {
    NSEvent.mouseEvent(with: type, location: convert(placementPoint(x, y), to: nil), modifierFlags: flags,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
  }

  private func placementEscape(_ window: NSWindow) {
    window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
  }

  private func checkCardGapMove() async throws {
    guard let window, window.makeFirstResponder(self), let initial = state, let card = initial.rows.first
    else { throw Failure("Missing card scene") }
    let ids = initial.rows.flatMap(\.selectionRows).map(\.id)
    func check(_ revision: Int, selected: Bool, moved: Bool) throws {
      let edited = revision == 1 || revision == 3
      guard let state, state.revision == revision, state.selection == (selected ? [card.id] : []),
            state.dirty == edited, state.undo == (edited ? "Move" : nil),
            state.redo == (revision == 2 ? "Move" : nil)
      else { throw Failure("Card selection or history at \(revision): \(notice.stringValue)") }
      guard state.rows.map(\.name) == ["Auto card", "Plain card"],
            state.rows.flatMap(\.selectionRows).map(\.id) == ids else { throw Failure("Card order or IDs") }
      let auto = moved ? CGPoint(x: 160, y: 140) : CGPoint(x: 100, y: 100)
      for (frame, origin) in zip(state.rows, [auto, CGPoint(x: 400, y: 100)]) {
        guard frame.ownsGaps == (frame.id == card.id),
              frame.worldBox == CGRect(origin: origin, size: CGSize(width: 200, height: 240)),
              let children = frame.contents, children.map(\.name) == [frame.name + " title", frame.name + " button"]
        else { throw Failure("\(frame.name) bounds, layout or children at \(revision): \(frame.worldBox)") }
        for (child, y) in zip(children, [CGFloat(24), 88]) {
          guard child.parentId == frame.id, let panel = child.panel,
                panel.x + panel.dx == 24, panel.y + panel.dy == y,
                child.worldBox == CGRect(x: origin.x + 24, y: origin.y + y, width: 152, height: 40)
          else { throw Failure("\(child.name) parent or bounds at \(revision): \(child.worldBox)") }
        }
      }
    }
    @discardableResult
    func checkInk(_ stage: String, moved: Bool) throws -> NSBitmapImageRep {
      let image = try placementCapture()
      let x: CGFloat = moved ? 160 : 100, y: CGFloat = moved ? 140 : 100
      func sample(_ x: CGFloat, _ y: CGFloat) -> NSColor? {
        placementSample(image, placementPoint(x, y))
      }
      // Compare channels for blue across display profiles. Straddle the child edges in white padding.
      for top: CGFloat in [24, 88] {
        func inside(_ dx: CGFloat, _ dy: CGFloat) -> Bool {
          guard let color = sample(x + dx, y + top + dy) else { return false }
          return top == 88 ? color.blueComponent - color.redComponent > 0.5
            : (0.80...0.92).contains(color.redComponent)
        }
        guard inside(24.5, 20), inside(175.5, 20), inside(100, 0.5), inside(100, 39.5),
              !inside(23.5, 20), !inside(176.5, 20), !inside(100, -0.5), !inside(100, 40.5)
        else { throw Failure("\(stage) card child at \(top)") }
      }
      guard (sample(x + 100, y + 200)?.redComponent ?? 0) > 0.98,
            let cleared = moved ? sample(140, 208) : sample(320, 248), cleared.redComponent > 0.75
      else { throw Failure("\(stage) card ink") }
      return image
    }
    mouseDown(with: placementMouse(window, .leftMouseDown, 500, 300))
    let plainDrag = placementMouse(window, .leftMouseDragged, 560, 340)
    mouseDragged(with: plainDrag)
    release(plainDrag)
    try await settle()
    try check(0, selected: false, moved: false)
    try checkInk("Initial", moved: false)
    for cancel in [true, false] {
      mouseDown(with: placementMouse(window, .leftMouseDown, 200, 300))
      let drag = placementMouse(window, .leftMouseDragged, 260, 340)
      mouseDragged(with: drag)
      try await settle()
      try check(0, selected: true, moved: false)
      let held = try checkInk("Held", moved: true)
      if cancel {
        placementEscape(window)
      } else {
        guard let png = held.representation(using: .png, properties: [:]) else { throw Failure("Card capture") }
        try png.write(to: folder.appendingPathComponent(trial + ".png"))
      }
      release(drag)
      try await settle()
      try check(cancel ? 0 : 1, selected: true, moved: !cancel)
      try checkInk("Released", moved: !cancel)
      if cancel {
        let background = placementMouse(window, .leftMouseDown, 350, 300)
        mouseDown(with: background)
        release(background)
        try await settle()
        try check(0, selected: false, moved: false)
      }
    }
    history("undo")
    try await settle()
    try check(2, selected: true, moved: false)
    try checkInk("Undo", moved: false)
    history("redo")
    try await settle()
    try check(3, selected: true, moved: true)
    try checkInk("Redo", moved: true)
    saveCopy()
    try await settle()
    open(folder.appendingPathComponent(trial + "-copy.fig"))
    try await settle()
    try check(0, selected: false, moved: true)
    try checkInk("Reopened", moved: true)
    print("Passed " + trial)
  }

  private func checkNestedFrameMove() async throws {
    guard let window, window.makeFirstResponder(self), let initial = state,
          let cell = initial.rows.first?.parts?.first?.contents?.first
    else { throw Failure("Missing nested Cell") }
    let ids = initial.rows.flatMap(\.selectionRows).map(\.id)
    func check(_ revision: Int, moved: Bool, reopened: Bool = false) throws {
      guard let state, state.revision == revision, state.selection == (reopened ? [] : [cell.id]),
            state.dirty == (moved && !reopened), (state.undo != nil) == (moved && !reopened),
            (state.redo != nil) == (revision == 2)
      else { throw Failure("Cell selection or history at \(revision): \(state?.selection ?? []), \(notice.stringValue)") }
      let rows = state.rows.flatMap(\.selectionRows)
      guard rows.map(\.name) == ["Board", "Grid", "Cell", "Label"], rows.map(\.id) == ids,
            rows[1].parentId == rows[0].id, rows[2].parentId == rows[1].id, rows[3].parentId == rows[2].id
      else { throw Failure("Nested board hierarchy at \(revision)") }
      let x: CGFloat = moved ? 220 : 160, y: CGFloat = moved ? 190 : 160
      let boxes = [CGRect(x: 100, y: 100, width: 300, height: 300),
                   CGRect(x: 120, y: 120, width: 260, height: 260),
                   CGRect(x: x, y: y, width: 80, height: 80),
                   CGRect(x: x + 20, y: y + 20, width: 40, height: 40)]
      for (index, row) in rows.enumerated() {
        let parent = index == 0 ? CGPoint.zero : boxes[index - 1].origin
        let box = boxes[index]
        guard abs(row.worldBox.minX - box.minX) < 0.01, abs(row.worldBox.minY - box.minY) < 0.01,
              row.worldBox.size == box.size, let panel = row.panel,
              abs(panel.x + panel.dx - (box.minX - parent.x)) < 0.01,
              abs(panel.y + panel.dy - (box.minY - parent.y)) < 0.01
        else { throw Failure("\(row.name) bounds or local position at \(revision): \(row.worldBox), \(String(describing: row.panel))") }
      }
    }
    func matches(_ image: NSBitmapImageRep, moved: Bool) -> Bool {
      func red(_ x: CGFloat, _ y: CGFloat) -> CGFloat {
        placementSample(image, placementPoint(x, y))?.redComponent ?? 0.5
      }
      // Straddle each Label edge at pixel centers so a one-unit shift fails in either axis.
      let x: CGFloat = moved ? 220 : 160, y: CGFloat = moved ? 190 : 160
      return (moved ? red(168, 168) : red(253, 198)) > 0.8 &&
        red(x + 8, y + 8) < 0.3 &&
        [19.5, 60.5].allSatisfy { red(x + $0, y + 40) < 0.3 && red(x + 40, y + $0) < 0.3 } &&
        [20.5, 59.5].allSatisfy { red(x + $0, y + 40) > 0.98 && red(x + 40, y + $0) > 0.98 }
    }
    let select = placementMouse(window, .leftMouseDown, 168, 168, .command)
    mouseDown(with: select)
    release(select)
    try await settle()
    try check(0, moved: false)
    guard matches(try placementCapture(), moved: false) else { throw Failure("Initial Cell and Label ink") }
    for cancel in [true, false] {
      // Cancel a press on the frame fill, then commit through its child.
      let start: CGFloat = cancel ? 168 : 200
      mouseDown(with: placementMouse(window, .leftMouseDown, start, start))
      let drag = placementMouse(window, .leftMouseDragged, start + 60, start + 30)
      mouseDragged(with: drag)
      var held = try placementCapture()
      for _ in 0..<80 {
        if matches(held, moved: true) { break }
        try await Task.sleep(nanoseconds: 25_000_000)
        held = try placementCapture()
      }
      guard matches(held, moved: true) else { throw Failure("Held Cell or Label ink") }
      try check(0, moved: false)
      if cancel {
        placementEscape(window)
      } else {
        guard let png = held.representation(using: .png, properties: [:]) else { throw Failure("Held Cell capture") }
        try png.write(to: folder.appendingPathComponent(trial + ".png"))
      }
      release(drag)
      try await settle()
      try check(cancel ? 0 : 1, moved: !cancel)
      guard matches(try placementCapture(), moved: !cancel) else { throw Failure("Cell ink after release") }
    }
    history("undo")
    try await settle()
    try check(2, moved: false)
    history("redo")
    try await settle()
    try check(3, moved: true)
    saveCopy()
    try await settle()
    open(folder.appendingPathComponent(trial + "-copy.fig"))
    try await settle()
    try check(0, moved: true, reopened: true)
    guard matches(try placementCapture(), moved: true) else { throw Failure("Reopened Cell and Label ink") }
    print("Passed " + trial)
  }

  // In a background window deliver drag and release to the original press owner.
  private func layerMouse(_ type: NSEvent.EventType, _ id: String,
                          _ flags: NSEvent.ModifierFlags = [], over target: String? = nil) throws {
    guard let window, let source = layerButtons[id], let button = layerButtons[target ?? id]
    else { throw Failure("Missing Layers row \(id)") }
    let point = button.convert(CGPoint(x: button.bounds.midX, y: button.bounds.midY), to: nil)
    guard window.contentView?.hitTest(point) === button else { throw Failure("Unreachable Layers row \(id)") }
    let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: flags,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    switch type {
    case .leftMouseDown: source.mouseDown(with: event)
    case .leftMouseDragged: source.mouseDragged(with: event)
    case .leftMouseUp: source.mouseUp(with: event)
    default: throw Failure("Unexpected Layers event")
    }
  }

  private func checkParentReversal() async throws {
    guard let window, window.makeFirstResponder(self), let initial = state,
          let board = initial.rows.first, let grid = board.parts?.first,
          let cell = grid.contents?.first, let label = cell.contents?.first
    else { throw Failure("Missing nested board") }
    enum Stage { case original, promoted, reversed }
    func check(_ stage: Stage, _ revision: Int, reopened: Bool = false) throws {
      let edited = stage != .original && !reopened
      guard let state, state.revision == revision, state.dirty == edited,
            state.selection == (reopened ? [] : [cell.id]),
            state.undo == (edited ? "Reorder" : nil),
            state.redo == ((3...5).contains(revision) ? "Reorder" : nil)
      else { throw Failure("Reversal selection or history at \(revision): \(state?.revision ?? -1) \(state?.selection ?? []) \(notice.stringValue)") }
      let expected: [(Layer, Layer?, Int)]
      switch stage {
      case .original: expected = [(board, nil, 0), (grid, board, 1), (cell, grid, 2), (label, cell, 3)]
      case .promoted: expected = [(board, nil, 0), (cell, board, 1), (label, cell, 2), (grid, board, 1)]
      case .reversed: expected = [(board, nil, 0), (cell, board, 1), (grid, cell, 2), (label, cell, 2)]
      }
      let rows = state.rows.flatMap(\.selectionRows)
      let buttons = layerButtons.values.sorted { $0.frame.minY < $1.frame.minY }
      guard rows.map(\.id) == expected.map({ $0.0.id }), buttons.count == rows.count
      else { throw Failure("Reversal order at \(revision): \(rows.map(\.name))") }
      for (i, entry) in expected.enumerated() {
        let (original, parent, depth) = entry
        let row = rows[i], button = buttons[i]
        let origin = parent?.worldBox.origin ?? .zero
        guard button === layerButtons[row.id], button.title == original.name,
              button.frame.minX == 6 + 12 * CGFloat(depth),
              button.state == (state.selection.contains(row.id) ? .on : .off),
              row.parentId == (parent?.id ?? board.parentId),
              row.worldBox == original.worldBox, let panel = row.panel,
              abs(panel.x + panel.dx - (row.worldBox.minX - origin.x)) < 0.01,
              abs(panel.y + panel.dy - (row.worldBox.minY - origin.y)) < 0.01
        else { throw Failure("Reversal Layers row or bounds for \(row.name) at \(revision)") }
      }
      let image = try placementCapture()
      guard let corner = placementSample(image, placementPoint(168, 168)),
            stage == .original ? corner.redComponent < 0.3 : corner.redComponent > 0.8,
            let center = placementSample(image, placementPoint(200, 200)),
            stage == .promoted ? center.redComponent < 0.98 : center.redComponent > 0.98
      else { throw Failure("Cell, Grid or Label ink at \(revision)") }
      if revision == 6, let png = image.representation(using: .png, properties: [:]) {
        try png.write(to: folder.appendingPathComponent(trial + ".png"))
      }
    }
    func drag(_ source: Layer, _ target: Layer, cancel: Bool = false) async throws {
      try layerMouse(.leftMouseDown, source.id)
      try layerMouse(.leftMouseDragged, source.id, over: target.id)
      if cancel { placementEscape(window) }
      try layerMouse(.leftMouseUp, source.id, over: target.id)
      try await settle()
    }
    try layerMouse(.leftMouseDown, cell.id)
    try layerMouse(.leftMouseUp, cell.id)
    try await settle()
    try check(.original, 0)
    try await drag(cell, board, cancel: true)
    try check(.original, 0)
    try await drag(grid, cell)
    try check(.original, 0)
    try await drag(board, cell)
    try check(.original, 0)
    try await drag(cell, grid)
    try check(.original, 0)
    try await drag(cell, board)
    try check(.promoted, 1)
    try await drag(grid, label)
    try check(.promoted, 1)
    try await drag(grid, cell)
    try check(.reversed, 2)
    try await drag(cell, grid)
    try check(.reversed, 2)
    for (revision, stage) in [(3, Stage.promoted), (4, .original), (5, .promoted), (6, .reversed)] {
      history(revision < 5 ? "undo" : "redo")
      try await settle()
      try check(stage, revision)
    }
    saveCopy()
    try await settle()
    open(folder.appendingPathComponent(trial + "-copy.fig"))
    try await settle()
    try check(.reversed, 0, reopened: true)
    open(folder.appendingPathComponent("geometry.fig.second-board.fig"))
    try await settle()
    guard let empty = state?.rows.last, empty.name == "Empty" else { throw Failure("Missing second board") }
    try await drag(cell, empty)
    guard state?.revision == 0, state?.selection.isEmpty == true, layerButtons[cell.id] != nil
    else { throw Failure("Drop into an unprojected frame") }
    try layerMouse(.leftMouseDown, label.id)
    try layerMouse(.leftMouseUp, label.id)
    try await settle()
    guard window.makeFirstResponder(xField), xField.currentEditor() != nil else { throw Failure("Label X focus") }
    try await drag(cell, board)
    guard state?.revision == 1, state?.selection == [label.id], state?.rows.layer(cell.id)?.parentId == board.id
    else { throw Failure("Properties focus consumed the Layers drag") }
    history("undo")
    try await settle()
    for clipped in [false, true] {
      open(folder.appendingPathComponent("geometry.fig.art-\(clipped ? 1 : 0).fig"))
      try await settle()
      guard let rows = state?.rows.flatMap(\.selectionRows),
            rows.map(\.name) == ["Board", "Plain", "Art", "Group", "Line"]
      else { throw Failure("Missing artwork fixture") }
      let plain = rows[1], art = rows[2], line = rows[4]
      func checkArtwork(_ nested: Bool, revision: Int) throws {
        guard let state, state.revision == revision, state.dirty == nested,
              state.rows.flatMap(\.selectionRows).map(\.id) == rows.map(\.id),
              state.rows.layer(art.id)?.parentId == (nested ? plain.id : rows[0].id),
              state.rows.layer(line.id)?.worldBox == line.worldBox,
              Set(layerButtons.keys) == Set(rows.map(\.id))
        else { throw Failure("Artwork drop clipped=\(clipped) expected revision \(revision), got \(state?.revision ?? -1), rows \(state?.rows.flatMap(\.selectionRows).map(\.name) ?? [])") }
      }
      try await drag(plain, art)
      try checkArtwork(false, revision: 0)
      try await drag(art, plain)
      try checkArtwork(clipped, revision: clipped ? 1 : 0)
      try layerMouse(.leftMouseDown, line.id)
      try layerMouse(.leftMouseUp, line.id)
      try await settle()
      guard state?.selection == [line.id] else { throw Failure("Inaccessible artwork") }
      if clipped {
        history("undo")
        try await settle()
        try checkArtwork(false, revision: 2)
      }
      print("Passed artwork drops clipped=\(clipped)")
    }
    open(folder.appendingPathComponent("geometry.fig.partial-board.fig"))
    try await settle()
    guard let partialRoot = state?.rows.first, partialRoot.ownsGaps == true,
          let partialGrid = partialRoot.parts?.first(where: { $0.name == "Grid" }),
          let partialCell = partialGrid.contents?.first, partialCell.parentId == partialGrid.id,
          partialRoot.parts?.contains(where: { $0.name == "Line" }) == true
    else { throw Failure("Missing partial-projection board fixture") }
    try await drag(partialCell, partialRoot)
    guard state?.revision == 1, state?.rows.layer(partialCell.id)?.parentId == partialRoot.id,
          state?.rows.layer(partialCell.id)?.worldBox == partialCell.worldBox
    else { throw Failure("Partial board did not accept nested frame promotion") }
    print("Passed nested frame promotion to partially projected leading frame")
    print("Passed " + trial)
  }

  private func checkNestedPlacement() async throws {
    guard let window, let initial = state else { throw Failure("Placement fixture") }
    let turned = trial.contains("transformed")
    let parentName = turned ? "Turned Frame" : "Placement Frame"
    let names = ["Blue", "Green", "Snap Target"]
    let initialY: CGFloat = turned ? 190 : 150
    let panelY: CGFloat = turned ? 40 : 60
    let x: [CGFloat] = turned ? [410, 330] : [148, 302]
    let lockedTrial = trial.hasSuffix("-locked")
    func children(_ snapshot: Snapshot) throws -> (Layer, [Layer]) {
      guard let parent = snapshot.rows.flatMap(\.selectionRows).first(where: { $0.name == parentName }),
            let rows = parent.contents ?? parent.parts, rows.map(\.name) == names,
            rows.allSatisfy({ $0.parentId == parent.id })
      else { throw Failure("Placement parent and sibling order") }
      return (parent, rows)
    }
    let (parent, original) = try children(initial)
    let ids = original.map(\.id)
    let single = trial.hasSuffix("-single")
    let selected = Array(ids.prefix(single ? 1 : 2))
    func check(_ revision: Int, _ chosen: [String], _ dy: CGFloat, _ undo: Bool, _ redo: Bool,
               reopened: Bool = false) throws {
      guard let state, state.revision == revision, state.selection == chosen,
            (state.undo != nil) == undo, (state.redo != nil) == redo
      else { throw Failure("Placement state at revision \(revision): \(String(describing: state?.revision)) \(state?.selection ?? [])") }
      let (currentParent, rows) = try children(state)
      guard reopened || (currentParent.id == parent.id && rows.map(\.id) == ids)
      else { throw Failure("Placement layer IDs") }
      func near(_ a: CGFloat, _ b: CGFloat) -> Bool { abs(a - b) < 0.01 }
      for (index, row) in rows.enumerated() {
        let before = original[index], offset = selected.contains(ids[index]) ? dy : 0
        let expected = before.worldBox.offsetBy(dx: 0, dy: offset)
        guard let panel = row.panel, let prior = before.panel,
              near(row.worldBox.minX, expected.minX), near(row.worldBox.minY, expected.minY),
              near(row.worldBox.width, expected.width), near(row.worldBox.height, expected.height),
              near(panel.x, prior.x), near(panel.y, prior.y + offset),
              near(panel.x + panel.dx, prior.x + prior.dx + (turned ? offset : 0)),
              near(panel.y + panel.dy, prior.y + prior.dy + (turned ? 0 : offset))
        else { throw Failure("Placement bounds and coordinates for \(row.name): \(row.worldBox) != \(expected)") }
      }
    }
    func pointer(_ type: NSEvent.EventType, _ point: CGPoint, _ flags: NSEvent.ModifierFlags = []) {
      let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      if type == .leftMouseDown { mouseDown(with: event) }
      else if type == .leftMouseDragged { mouseDragged(with: event) }
      else { mouseUp(with: event) }
    }
    func click(_ point: CGPoint, _ flags: NSEvent.ModifierFlags = []) {
      pointer(.leftMouseDown, point, flags)
      pointer(.leftMouseUp, point, flags)
    }
    func canvas(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      singlePane.project(CGRect(x: x, y: y, width: 0, height: 0)).origin
    }
    func key(_ code: UInt16, _ text: String, _ flags: NSEvent.ModifierFlags = []) {
      for type: NSEvent.EventType in [.keyDown, .keyUp] {
        let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: flags,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!
        if type == .keyDown { window.firstResponder?.keyDown(with: event) }
        else { window.firstResponder?.keyUp(with: event) }
      }
    }
    func layer(_ index: Int, _ flags: NSEvent.ModifierFlags = []) async throws {
      try layerMouse(.leftMouseDown, ids[index], flags)
      try layerMouse(.leftMouseUp, ids[index], flags)
      try await settle()
    }
    func ink(_ image: NSBitmapImageRep, _ y: CGFloat) -> [Bool] {
      x.enumerated().map { i, x in
        // Sample below the old fill but above the single selection's size label.
        let sampleY = single && !turned && i == 0 && y > initialY + 67 ? initialY + 71 : y
        guard let color = placementSample(image, canvas(x, sampleY)) else { return false }
        return i == 0 ? color.blueComponent - color.redComponent > 0.3
          : color.greenComponent - color.redComponent > 0.3
      }
    }
    func field(_ field: NSTextField, _ value: String) async throws {
      guard field.isEnabled, window.makeFirstResponder(field),
            let editor = field.currentEditor() as? NSTextView
      else { throw Failure("Native nested Properties unavailable") }
      editor.selectAll(nil)
      editor.insertText(value, replacementRange: editor.selectedRange())
      key(36, "\r")
      window.makeFirstResponder(self)
      try await settle()
    }
    var revision = 1
    if trial.hasSuffix("-rounded") {
      try await layer(0)
      try await layer(1, .shift)
      guard Double(yField.stringValue) == 60, original[0].worldBox.minY > 150.001,
            window.makeFirstResponder(yField) else { throw Failure("Rounded position fixture") }
      key(36, "\r")
      window.makeFirstResponder(self)
      try await settle()
      try check(0, selected, 0, false, false)
      print("Passed " + trial)
      return
    } else if lockedTrial {
      try await layer(2)
      guard original[2].locked == true, !xField.isEnabled, !yField.isEnabled else {
        throw Failure("Locked-only Properties must be disabled")
      }
      window.makeFirstResponder(yField)
      key(18, "1")
      key(36, "\r")
      try await settle()
      try check(0, [ids[2]], 0, false, false)
      print("Passed " + trial)
      return
    } else if trial.hasSuffix("-layers") {
      try await layer(0)
      try check(0, [ids[0]], 0, false, false)
      try await layer(2, .shift)
      try check(0, ids, 0, false, false)
      try await layer(2, .command)
      try check(0, selected, 0, false, false)
      for _ in 0..<2 {
        key(turned ? 124 : 125, turned ? "\u{F703}" : "\u{F701}", [.shift, .function, .numericPad])
      }
      try await settle()
      revision = 2
    } else {
      window.makeFirstResponder(self)
      let press = canvas(x[0], initialY + 27)
      click(press, .command)
      try await settle()
      if state?.selection != [ids[0]] {
        click(press, .command)
        try await settle()
      }
      if !single {
        click(canvas(x[1], initialY + 27), [.command, .shift])
        try await settle()
      }
      try check(0, selected, 0, false, false)
      if trial.hasSuffix("-canvas") || single {
        let end = canvas(x[0], initialY + 45)
        let old = initialY + 7, new = initialY + (turned ? 65 : 77)
        func guide(_ bitmap: NSBitmapImageRep) -> Bool {
          let anchor = canvas(turned ? 293 : 205, initialY + 20)
          return (-2...2).contains { dy in (0...12).contains { dx in
            guard let color = placementSample(bitmap, CGPoint(x: anchor.x + CGFloat(dx), y: anchor.y + CGFloat(dy))) else {
              return false
            }
            // A one-point pink stroke can straddle two backing pixels.
            return color.redComponent - color.greenComponent > 0.35 &&
              color.blueComponent - color.greenComponent > 0.16
          } }
        }
        let baseline = try placementCapture()
        guard !guide(baseline), ink(baseline, old) == [true, true], ink(baseline, new) == [false, false]
        else { throw Failure("Placement fixture ink") }
        let heldOld = [false, single], heldNew = [true, !single]
        for cancel in [true, false] {
          pointer(.leftMouseDown, press)
          pointer(.leftMouseDragged, end)
          guard snapLines.contains(where: { $0.axis == "y" && abs($0.position - initialY - 20) < 0.01 })
          else { throw Failure("Nested drag did not paint the snapped guide") }
          var held = try placementCapture()
          for _ in 0..<80 {
            if ink(held, old) == heldOld && ink(held, new) == heldNew { break }
            try await Task.sleep(nanoseconds: 25_000_000)
            held = try placementCapture()
          }
          guard ink(held, old) == heldOld, ink(held, new) == heldNew
          else { throw Failure("Held nested ink old \(ink(held, old)), new \(ink(held, new))") }
          guard guide(held) else { throw Failure("Nested snap line not visible in the held raster") }
          try check(0, selected, 0, false, false)
          if cancel { key(53, "\u{1b}") }
          else if let png = held.representation(using: .png, properties: [:]) {
            try png.write(to: folder.appendingPathComponent(trial + ".png"))
          }
          pointer(.leftMouseUp, end)
          try await settle()
          guard snapLines.isEmpty else { throw Failure("Nested snap line survived release") }
          if cancel {
            try check(0, selected, 0, false, false)
            guard ink(try placementCapture(), old) == [true, true] else { throw Failure("Escape did not restore ink") }
          }
        }
      } else {
        guard xField.isEnabled, xField.stringValue.isEmpty, yField.isEnabled,
              Double(yField.stringValue) == Double(panelY) else { throw Failure("Native nested Properties common/mixed values unavailable") }
        try await field(xField, "invalid")
        try check(0, selected, 0, false, false)
        try await field(yField, String(Int(panelY + 20)))
      }
    }
    try check(revision, selected, 20, true, false)
    guard xField.isEnabled, single || xField.stringValue.isEmpty,
          Double(yField.stringValue) == Double(panelY + 20) else {
      throw Failure("Settled Properties coordinates")
    }
    history("undo")
    try await settle()
    try check(revision + 1, selected, 0, false, true)
    history("redo")
    try await settle()
    try check(revision + 2, selected, 20, true, false)
    saveCopy()
    try await settle()
    open(folder.appendingPathComponent(trial + "-copy.fig"))
    try await settle()
    try check(0, [], 20, false, false, reopened: true)
    print("Passed " + trial)
  }

  private func shift(_ held: Bool) throws {
    guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 56, keyDown: held)
      else { throw Failure("Could not construct Shift event") }
    event.type = .flagsChanged
    event.flags = held ? .maskShift : []
    guard let flags = NSEvent(cgEvent: event) else { throw Failure("Could not bridge Shift event") }
    flagsChanged(with: flags)
  }

  private func checkAltDuplicate(_ window: NSWindow) async throws {
    newDesign()
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Duplicate focus") }
    let source = CGRect(x: 160, y: 150, width: 90, height: 70)
    let sibling = CGRect(x: 380, y: 300, width: 60, height: 45)
    let target = source.offsetBy(dx: 160, dy: 0)
    let before = [source, sibling], after = before + [target]
    func finish(_ x: CGFloat, _ y: CGFloat, _ flags: NSEvent.ModifierFlags = []) async throws {
      mouseUp(with: placementMouse(window, .leftMouseUp, x, y, flags))
      try await settle()
    }
    for box in before {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: "r",
        charactersIgnoringModifiers: "r", isARepeat: false, keyCode: 15)!)
      mouseDown(with: placementMouse(window, .leftMouseDown, box.minX, box.minY))
      mouseDragged(with: placementMouse(window, .leftMouseDragged, box.maxX, box.maxY))
      try await finish(box.maxX, box.maxY)
    }
    guard let initial = state, initial.rows.map(\.box) == before else { throw Failure("Duplicate fixture") }
    let ids = initial.rows.map(\.id)
    func selectSource() async throws {
      mouseDown(with: placementMouse(window, .leftMouseDown, 205, 185))
      try await finish(205, 185)
    }
    func drag(_ x: CGFloat, _ y: CGFloat, _ flags: NSEvent.ModifierFlags = []) {
      mouseDown(with: placementMouse(window, .leftMouseDown, 205, 185, flags))
      mouseDragged(with: placementMouse(window, .leftMouseDragged, x, y, flags))
    }
    func option(_ held: Bool, shift: Bool = false) throws {
      guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 58, keyDown: held)
      else { throw Failure("Option event") }
      event.type = .flagsChanged
      event.flags = held ? .maskAlternate : []
      if shift { event.flags.insert(.maskShift) }
      guard let flags = NSEvent(cgEvent: event) else { throw Failure("Option bridge") }
      flagsChanged(with: flags)
    }
    func check(_ revision: Int, _ boxes: [CGRect], _ undo: String, redo: String? = nil) throws {
      guard let state, state.revision == revision, state.dirty, state.rows.map(\.box) == boxes,
            state.rows.prefix(2).map(\.id) == ids, state.undo == undo, state.redo == redo,
            state.selection == [boxes == after ? state.rows[2].id : ids[0]]
      else { throw Failure("Expected \(undo) at \(revision), got \(state?.undo ?? "-") \(String(describing: state?.rows.map(\.box)))") }
    }
    try await selectSource()
    try check(2, before, "Create rectangle")
    let image = try placementCapture()
    guard let ink = placementSample(image, placementPoint(205, 190)),
          let blank = placementSample(image, placementPoint(360, 190)), ink != blank
    else { throw Failure("Missing source ink") }
    func pixels(_ original: NSColor, _ copy: NSColor) throws {
      let image = try placementCapture()
      guard placementSample(image, placementPoint(205, 190)) == original,
            placementSample(image, placementPoint(360, 190)) == copy
      else { throw Failure("Duplicate preview at revision \(state?.revision ?? -1)") }
    }
    drag(365, 215)
    try await finish(365, 215)
    try check(3, [target.offsetBy(dx: 0, dy: 30), sibling], "Move")
    history("undo")
    try await settle()
    try await selectSource()
    try check(4, before, "Create rectangle", redo: "Move")
    drag(365, 185, .option)
    try pixels(ink, ink)
    try check(4, before, "Create rectangle", redo: "Move")
    placementEscape(window)
    try await finish(365, 185, .option)
    try pixels(ink, blank)
    mouseDown(with: placementMouse(window, .leftMouseDown, 205, 185, .option))
    try await finish(205, 185, .option)
    try check(4, before, "Create rectangle", redo: "Move")

    drag(365, 215, .shift)
    try pixels(blank, ink)
    try option(true, shift: true)
    try pixels(ink, ink)
    try option(false, shift: true)
    try pixels(blank, ink)
    try option(true, shift: true)
    try await finish(365, 215, [.shift, .option])
    try check(5, after, "Duplicate")
    guard let copy = state?.selected?.id, !ids.contains(copy) else { throw Failure("Duplicate identity") }
    history("undo")
    try await settle()
    try check(6, before, "Create rectangle", redo: "Duplicate")
    history("redo")
    try await settle()
    try check(7, after, "Duplicate")
    try pixels(ink, ink)
    guard state?.selection == [copy], let png = try placementCapture().representation(using: .png, properties: [:])
    else { throw Failure("Duplicate redo") }
    try png.write(to: folder.appendingPathComponent(trial + ".png"))
    saveCopy()
    try await settle()
    open(folder.appendingPathComponent(trial + "-copy.fig"))
    try await settle()
    guard let reopened = state, reopened.revision == 0, !reopened.dirty, reopened.undo == nil,
          reopened.redo == nil, reopened.rows.map(\.box) == after
    else { throw Failure("Duplicate FIG reopen") }
    try pixels(ink, ink)
    drag(297, 185)
    try option(true)
    try await finish(297, 185, .option)
    guard let state, state.revision == 1, state.undo == "Duplicate",
          state.rows.map(\.box) == after + [source.offsetBy(dx: 90, dy: 0)]
    else { throw Failure("Duplicate snap to source") }
    print("Passed " + trial)
  }

  private func checkShiftResize(_ window: NSWindow) async throws {
    newDesign()
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Resize focus") }
    let original = CGRect(x: 200, y: 150, width: 200, height: 100)
    let free = CGRect(x: 200, y: 150, width: 260, height: 140)
    let corner = CGRect(x: 200, y: 150, width: 280, height: 140)
    let edge = CGRect(x: 200, y: 125, width: 300, height: 150)
    func drag(_ x: CGFloat, _ y: CGFloat, to endX: CGFloat, _ endY: CGFloat,
              _ flags: NSEvent.ModifierFlags = []) {
      mouseDown(with: placementMouse(window, .leftMouseDown, x, y, flags))
      mouseDragged(with: placementMouse(window, .leftMouseDragged, endX, endY, flags))
    }
    func finish(_ x: CGFloat, _ y: CGFloat, _ flags: NSEvent.ModifierFlags = []) async throws {
      mouseUp(with: placementMouse(window, .leftMouseUp, x, y, flags))
      try await settle()
    }
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: "r",
      charactersIgnoringModifiers: "r", isARepeat: false, keyCode: 15)!)
    drag(200, 150, to: 400, 250)
    try await finish(400, 250)
    guard let id = state?.selected?.id else { throw Failure("Missing resize rectangle") }
    func check(_ revision: Int, _ box: CGRect, redo: Bool = false) throws {
      guard let state, state.revision == revision, state.rows.map(\.id) == [id], state.selection == [id],
            state.selected?.box == box, state.selected?.resizeAspect == nil, state.dirty,
            state.undo == (box == original ? "Create rectangle" : "Resize"),
            state.redo == (redo ? "Resize" : nil)
      else { throw Failure("Resize at \(revision): \(String(describing: state?.selected?.box)), \(notice.stringValue)") }
    }
    @discardableResult
    func handles(_ box: CGRect) throws -> NSBitmapImageRep {
      let image = try placementCapture()
      for x in [box.minX, box.midX, box.maxX] {
        for y in [box.minY, box.midY, box.maxY] where x != box.midX || y != box.midY {
          let center = placementPoint(x, y)
          let rim = CGPoint(x: center.x + 3.5, y: center.y + 3.5)
          guard let white = placementSample(image, center), white.redComponent > 0.97,
                let blue = placementSample(image, rim), blue.blueComponent - blue.redComponent > 0.45
          else { throw Failure("Missing handle at \(x), \(y)") }
        }
      }
      return image
    }
    try check(1, original)
    try handles(original)
    drag(400, 250, to: 460, 290)
    try await finish(460, 290)
    try check(2, free)
    history("undo")
    try await settle()
    try check(3, original, redo: true)
    drag(400, 250, to: 460, 290)
    try handles(free)
    try shift(true)
    try handles(corner)
    try shift(false)
    try handles(free)
    try shift(true)
    try check(3, original, redo: true)
    try await finish(460, 290, .shift)
    try shift(false)
    try check(4, corner)
    history("undo")
    try await settle()
    try check(5, original, redo: true)
    drag(400, 200, to: 500, 200, .shift)
    try handles(edge)
    try check(5, original, redo: true)
    placementEscape(window)
    try await finish(500, 200, .shift)
    try check(5, original, redo: true)
    try handles(original)
    drag(400, 200, to: 500, 200, .shift)
    try await finish(500, 200, .shift)
    try check(6, edge)
    history("undo")
    try await settle()
    try check(7, original, redo: true)
    history("redo")
    try await settle()
    try check(8, edge)
    guard let png = try handles(edge).representation(using: .png, properties: [:])
    else { throw Failure("Resize capture") }
    try png.write(to: folder.appendingPathComponent(trial + ".png"))
    saveCopy()
    try await settle()
    open(folder.appendingPathComponent(trial + "-copy.fig"))
    try await settle()
    guard let reopened = state, reopened.revision == 0, !reopened.dirty, reopened.undo == nil,
          reopened.redo == nil, reopened.rows.count == 1, let row = reopened.rows.first,
          row.box == edge, row.resizeAspect == nil else { throw Failure("Resize FIG reopen") }
    let press = placementMouse(window, .leftMouseDown, 350, 200)
    mouseDown(with: press)
    release(press)
    try await settle()
    guard state?.selection == [row.id], state?.revision == 0 else { throw Failure("Resize FIG selection") }
    try handles(edge)
    print("Passed " + trial)
  }

  private func checkTrialAuthoringRectangle() async throws {
    newDesign()
    try await settle()
    insert()
    try await settle()
    guard let before = state, let first = before.rows.first, let window,
          window.makeFirstResponder(self) else { throw Failure("Authoring fixture") }
    @MainActor func key(_ code: UInt16, _ text: String, _ modifiers: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: modifiers,
        timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: text,
        charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    @MainActor func pointer(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat,
                            _ modifiers: NSEvent.ModifierFlags = []) {
      let point = singlePane.project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: modifiers,
        timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1,
        clickCount: 1, pressure: 1)!
      if type == .leftMouseDown { mouseDown(with: event) }
      else if type == .leftMouseDragged { mouseDragged(with: event) }
      else { mouseUp(with: event) }
    }
    if trial == "authoring-nested-rectangle" {
      key(3, "f")
      pointer(.leftMouseDown, 300, 120)
      pointer(.leftMouseDragged, 420, 220)
      pointer(.leftMouseUp, 420, 220)
      try await settle()
      guard let framed = state, let frame = framed.selected, frame.frame == true,
            framed.rows.map(\.id) == [first.id, frame.id] else { throw Failure("Nested rectangle frame") }
      key(15, "r")
      pointer(.leftMouseDown, 330, 150)
      pointer(.leftMouseDragged, 450, 190)
      guard state?.revision == framed.revision else { throw Failure("Nested rectangle draft committed") }
      pointer(.leftMouseUp, 450, 190)
      try await settle()
      guard let drawn = state, let selected = drawn.selected,
            drawn.revision == framed.revision + 1, drawn.undo == "Create rectangle",
            drawn.rows.map(\.id) == [first.id, frame.id],
            drawn.rows.parentOf(selected.id)?.id == frame.id, selected.parentId == frame.id,
            selected.box == CGRect(x: 330, y: 150, width: 120, height: 40),
            let panel = selected.panel, panel.x + panel.dx == 30, panel.y + panel.dy == 30
      else { throw Failure("Nested rectangle creation") }
      history("undo")
      try await settle()
      guard state?.rows.layer(selected.id) == nil,
            state?.rows.last?.emptyFrame == true else { throw Failure("Nested rectangle creation undo") }
      history("redo")
      try await settle()
      guard state?.rows.parentOf(selected.id)?.id == frame.id else { throw Failure("Nested rectangle creation redo") }
      key(15, "r")
      pointer(.leftMouseDown, 450, 190)
      pointer(.leftMouseDragged, 330, 150)
      pointer(.leftMouseUp, 330, 150)
      try await settle()
      guard let control = state?.selected, control.parentId == drawn.page, control.box == selected.box,
            state?.rows.map(\.id) == [first.id, frame.id, control.id]
      else { throw Failure("Nested rectangle negative control") }
      print("Passed background nested rectangle authoring")
      return
    }
    if trial == "authoring-polygon" || trial == "authoring-star" {
      let star = trial == "authoring-star"
      let shape = star ? "Star" : "Polygon"
      let arm = star ? armStar : armPolygon
      arm()
      pointer(.leftMouseDown, 480, 320)
      pointer(.leftMouseDragged, 400, 270)
      try await settle()
      guard state?.revision == before.revision else { throw Failure("\(shape) draft committed") }
      pointer(.leftMouseUp, 400, 270, .shift)
      try await settle()
      let square = CGRect(x: 400, y: 240, width: 80, height: 80)
      guard let drawn = state?.selected, drawn.outline?.type == shape.uppercased(), drawn.name == shape,
            state?.rows.map(\.id) == [first.id, drawn.id],
            state?.revision == before.revision + 1, state?.undo == "Create \(shape.lowercased())",
            drawn.box == square else { throw Failure("\(shape) creation") }
      if star {
        guard drawn.outline?.pointCount == 5, drawn.outline?.starInnerRadius == (3 - sqrt(CGFloat(5))) / 2
          else { throw Failure("Star defaults") }
      }
      let outside = star ? (467.0, 280.0) : (407.0, 248.0)
      for (x, y, expected) in [(outside.0, outside.1, [String]()), (440.0, 277.0, [drawn.id])] {
        pointer(.leftMouseDown, x, y)
        pointer(.leftMouseUp, x, y)
        try await settle()
        guard state?.selection == expected else { throw Failure("\(shape) canvas hit") }
      }
      history("undo")
      try await settle()
      guard state?.rows.map(\.id) == [first.id] else { throw Failure("\(shape) creation undo") }
      history("redo")
      try await settle()
      guard state?.rows.last?.box == square else { throw Failure("\(shape) creation redo") }
      for cancel in [true, false] {
        arm()
        pointer(.leftMouseDown, 430, 330)
        pointer(.leftMouseDragged, cancel ? 470 : 430, 360)
        if cancel { key(53, "\u{1b}") }
        pointer(.leftMouseUp, cancel ? 470 : 430, 360)
        try await settle()
        guard state?.revision == before.revision + 3 else { throw Failure("Cancelled or empty \(shape.lowercased())") }
      }
      print("Passed background \(shape.lowercased()) authoring")
      return
    }
    key(15, "r")
    pointer(.leftMouseDown, 245, 166)
    pointer(.leftMouseDragged, 180, 120)
    guard state?.revision == before.revision else { throw Failure("Rectangle draft committed") }
    pointer(.leftMouseUp, 180, 120)
    try await settle()
    guard let created = state, let row = created.rows.last, row.id != first.id,
          created.rows.map(\.id) == [first.id, row.id], created.page == before.page,
          created.selection == [row.id], created.revision == before.revision + 1,
          created.undo == "Create rectangle" else { throw Failure("R drag did not create one rectangle") }
    @MainActor func check(_ x: CGFloat, _ revision: Int) throws {
      guard let state, let selected = state.selected, selected.id == row.id,
            state.rows.map(\.id) == created.rows.map(\.id), state.revision == revision,
            zip([selected.x, selected.y, selected.width, selected.height], [x, 120, 65, 46])
              .allSatisfy({ abs($0.0 - $0.1) <= 0.01 }) else { throw Failure("Rectangle bounds or history") }
    }
    try check(180, 2)
    history("undo")
    try await settle()
    guard state?.rows.map(\.id) == [first.id], state?.redo == "Create rectangle"
      else { throw Failure("Rectangle creation undo") }
    history("redo")
    try await settle()
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    try check(180, 4)
    pointer(.leftMouseDown, 210, 140)
    pointer(.leftMouseDragged, 234, 140)
    pointer(.leftMouseUp, 234, 140)
    try await settle()
    try check(204, 5)
    guard state?.undo == "Move" else { throw Failure("Canvas move history") }
    history("undo")
    try await settle()
    try check(180, 6)
    history("redo")
    try await settle()
    try check(204, 7)
    history("undo")
    try await settle()
    try check(180, 8)
    try type("204", into: xField)
    window.makeFirstResponder(self)
    try await settle()
    try check(204, 9)
    guard state?.undo == "Move" else { throw Failure("Properties move history") }
    history("undo")
    try await settle()
    try check(180, 10)
    history("redo")
    try await settle()
    try check(204, 11)
    key(15, "r")
    pointer(.leftMouseDown, 300, 200)
    pointer(.leftMouseDragged, 350, 220)
    key(53, "\u{1b}")
    pointer(.leftMouseUp, 350, 220)
    try await settle()
    try check(204, 11)

    @MainActor func checkNewRectangle(_ expected: [CGFloat], _ revision: Int) throws {
      guard let state, let selected = state.selected, selected.id != row.id,
            state.rows.map(\.id) == created.rows.map(\.id) + [selected.id],
            state.revision == revision, state.undo == "Create rectangle" else {
        throw Failure("Expected one new rectangle at revision \(revision)")
      }
      let actual = [selected.x, selected.y, selected.width, selected.height]
      guard actual == expected else { throw Failure("Rectangle bounds: expected \(expected), got \(actual)") }
    }
    key(15, "r")
    pointer(.leftMouseDown, 245, 166)
    pointer(.leftMouseDragged, 180, 212)
    let unconstrained = CGRect(x: 180, y: 166, width: 65, height: 46)
    let square = CGRect(x: 180, y: 166, width: 65, height: 65)
    guard shapeDraft?.box == unconstrained else { throw Failure("Unconstrained rectangle draft") }
    try shift(true)
    let constrained = shapeDraft?.box
    try shift(false)
    guard shapeDraft?.box == unconstrained else { throw Failure("Shift up did not restore the draft") }
    try shift(true)
    guard state?.revision == 11 else { throw Failure("Shift draft committed before release") }
    pointer(.leftMouseUp, 180, 212, .shift)
    try await settle()
    try checkNewRectangle([180, 166, 65, 65], 12)
    guard constrained == square else { throw Failure("Shift down did not constrain the draft") }
    history("undo")
    try await settle()
    guard state?.rows.map(\.id) == created.rows.map(\.id), state?.revision == 13
      else { throw Failure("Square creation undo") }
    key(15, "r")
    pointer(.leftMouseDown, 180.4, 120.4)
    pointer(.leftMouseDragged, 245.2, 166)
    pointer(.leftMouseUp, 245.2, 166)
    try await settle()
    try checkNewRectangle([180, 120, 65, 46], 14)
    print("Passed background Shift constraint, undo, and pixel snapping")
    print("Passed background rectangle authoring")

    guard let beforeEllipse = state else { throw Failure("Ellipse fixture") }
    key(31, "o")
    pointer(.leftMouseDown, 180.4, 260.4)
    pointer(.leftMouseDragged, 245.2, 306)
    guard state?.revision == 14, shapeDraft?.box == CGRect(x: 180, y: 260, width: 65, height: 46)
      else { throw Failure("O drag did not preview a snapped ellipse") }
    try shift(true)
    let circle = CGRect(x: 180, y: 260, width: 65, height: 65)
    guard shapeDraft?.box == circle else { throw Failure("Ellipse Shift negative control: unconstrained draft") }
    try shift(false)
    guard shapeDraft?.box.height == 46 else { throw Failure("Ellipse Shift release did not restore draft") }
    try shift(true)
    pointer(.leftMouseUp, 245.2, 306, .shift)
    try await settle()
    guard let ellipse = state?.selected, ellipse.name == "Ellipse", ellipse.outline?.type == "ELLIPSE",
          ellipse.box == circle, state?.revision == 15, state?.undo == "Create ellipse",
          state?.rows.map(\.id) == beforeEllipse.rows.map(\.id) + [ellipse.id]
      else { throw Failure("O drag did not create one circle") }
    history("undo")
    try await settle()
    guard state?.rows.map(\.id) == beforeEllipse.rows.map(\.id), state?.revision == 16,
          state?.redo == "Create ellipse" else { throw Failure("Ellipse creation undo") }
    history("redo")
    try await settle()
    guard state?.rows.last?.id == ellipse.id, state?.rows.last?.box == circle,
          state?.revision == 17 else { throw Failure("Ellipse creation redo") }
    for id in [first.id, ellipse.id] {
      apply(["kind": "select", "ids": [id]])
      try await settle()
      guard state?.selection == [id], state?.revision == 17, state?.undo == "Create ellipse"
        else { throw Failure("Ellipse reselection changed history") }
    }
    for cancel in [true, false] {
      key(31, "o")
      pointer(.leftMouseDown, 300, 260)
      pointer(.leftMouseDragged, cancel ? 350 : 300, 306)
      if cancel { key(53, "\u{1b}") }
      pointer(.leftMouseUp, cancel ? 350 : 300, 306)
      try await settle()
      guard state?.revision == 17, state?.rows.last?.id == ellipse.id
        else { throw Failure("Cancelled or empty ellipse changed the graph") }
    }
    print("Passed background ellipse authoring")

    guard let beforeLine = state else { throw Failure("Line fixture") }
    key(37, "l")
    pointer(.leftMouseDown, 290.4, 240.4)
    pointer(.leftMouseDragged, 210.4, 190.4)
    let freeAngle = atan2(CGFloat(-50), CGFloat(-80)) * 180 / .pi
    guard let free = shapeDraft?.geometry.rotation, abs(free - freeAngle) < 1e-10,
          shapeDraft?.box.origin == CGPoint(x: 290, y: 240), state?.revision == 17
      else { throw Failure("L drag did not preview a directed, pixel-snapped line") }
    try shift(true)
    guard shapeDraft?.geometry.rotation == -135 else { throw Failure("Line Shift negative control: unsnapped angle") }
    try shift(false)
    guard shapeDraft?.geometry.rotation == free else { throw Failure("Line Shift release did not restore draft") }
    pointer(.leftMouseUp, 210.4, 190.4, .shift)
    try await settle()
    let length = hypot(CGFloat(80), CGFloat(50))
    guard let line = state?.selected, line.name == "Line", line.outline?.type == "LINE",
          line.box.origin == CGPoint(x: 290, y: 240), abs(line.width - length) < 1e-10, line.height == 0,
          state?.revision == 18, state?.undo == "Create line", state?.rows.map(\.id) == beforeLine.rows.map(\.id) + [line.id],
          line.hit(at: CGPoint(x: 260, y: 210), scale: singlePane.scale)?.id == line.id,
          line.hit(at: CGPoint(x: 232, y: 228), scale: singlePane.scale) == nil
      else { throw Failure("L drag did not create one hittable diagonal line") }
    history("undo")
    try await settle()
    guard state?.revision == 19, state?.rows.map(\.id) == beforeLine.rows.map(\.id), state?.redo == "Create line"
      else { throw Failure("Line creation undo") }
    history("redo")
    try await settle()
    guard state?.revision == 20, state?.rows.last?.id == line.id, state?.rows.last?.axes == line.axes
      else { throw Failure("Line creation redo") }
    for cancel in [true, false] {
      key(37, "l")
      pointer(.leftMouseDown, 330, 260)
      pointer(.leftMouseDragged, cancel ? 380 : 330, 260)
      if cancel { key(53, "\u{1b}") }
      pointer(.leftMouseUp, cancel ? 380 : 330, 260)
      try await settle()
      guard state?.revision == 20, state?.rows.last?.id == line.id else { throw Failure("Cancelled or empty line") }
    }
    print("Passed background line authoring")

    guard let beforeFrame = state else { throw Failure("Frame authoring state") }
    let beforeFrameIDs = beforeFrame.rows.map(\.id)
    key(3, "f")
    pointer(.leftMouseDown, 356.2, 260.2)
    pointer(.leftMouseDragged, 300.2, 232.2)
    let freeFrame = CGRect(x: 300, y: 232, width: 56, height: 28)
    let squareFrame = CGRect(x: 300, y: 204, width: 56, height: 56)
    guard shapeDraft?.box == freeFrame, state?.revision == 20 else { throw Failure("Frame draft bounds") }
    try shift(true)
    guard shapeDraft?.box == squareFrame else { throw Failure("Frame Shift negative control: unconstrained bounds") }
    try shift(false)
    guard shapeDraft?.box == freeFrame else { throw Failure("Frame Shift release did not restore draft") }
    pointer(.leftMouseUp, 300.2, 232.2, .shift)
    try await settle()
    guard let afterFrame = state, let frame = afterFrame.selected,
          frame.name == "Frame", frame.frame == true, frame.movableFrame == true,
          frame.emptyFrame == true, frame.box == squareFrame
      else { throw Failure("F drag did not create one frame") }
    let afterFrameIDs = afterFrame.rows.map(\.id)
    guard afterFrame.revision == 21, afterFrame.undo == "Create frame",
          afterFrameIDs == beforeFrameIDs + [frame.id]
      else { throw Failure("Frame creation history or order") }
    history("undo")
    try await settle()
    guard state?.revision == 22, state?.rows.map(\.id) == beforeFrameIDs,
          state?.redo == "Create frame" else { throw Failure("Frame creation undo") }
    history("redo")
    try await settle()
    guard state?.revision == 23, state?.rows.last?.id == frame.id, state?.rows.last?.box == squareFrame
      else { throw Failure("Frame creation redo") }
    for id in [line.id, frame.id, line.id] {
      apply(["kind": "select", "ids": [id]])
      try await settle()
      guard state?.selection == [id], state?.revision == 23, state?.undo == "Create frame"
        else { throw Failure("Frame reselection changed history") }
    }
    pointer(.leftMouseDown, 328, 232)
    try await settle()
    pointer(.leftMouseDragged, 352, 232)
    pointer(.leftMouseUp, 352, 232)
    try await settle()
    guard state?.selected?.id == frame.id, state?.selected?.x == 324, state?.revision == 24, state?.undo == "Move"
      else { throw Failure("Move frame from canvas") }
    for cancel in [true, false] {
      key(3, "f")
      pointer(.leftMouseDown, 330, 280)
      pointer(.leftMouseDragged, cancel ? 370 : 330, 300)
      if cancel { key(53, "\u{1b}") }
      pointer(.leftMouseUp, cancel ? 370 : 330, 300)
      try await settle()
      guard state?.revision == 24, state?.rows.last?.id == frame.id else { throw Failure("Cancelled or empty frame") }
    }
    print("Passed background frame authoring")

    guard let beforeSection = state else { throw Failure("Section authoring state") }
    let beforeSectionIDs = beforeSection.rows.map(\.id)
    key(1, "s")
    pointer(.leftMouseDown, 360.2, 340.2)
    pointer(.leftMouseDragged, 296.2, 308.2)
    pointer(.leftMouseUp, 296.2, 308.2)
    try await settle()
    guard state?.revision == 24, state?.rows.map(\.id) == beforeSectionIDs else { throw Failure("Plain S armed Section") }
    key(1, "S", .shift)
    pointer(.leftMouseDown, 360.2, 340.2)
    pointer(.leftMouseDragged, 296.2, 308.2)
    let freeSection = CGRect(x: 296, y: 308, width: 64, height: 32)
    let squareSection = CGRect(x: 296, y: 276, width: 64, height: 64)
    guard shapeDraft?.box == freeSection, state?.revision == 24 else { throw Failure("Section draft bounds") }
    try shift(true)
    guard shapeDraft?.box == squareSection else { throw Failure("Section Shift negative control: unconstrained bounds") }
    try shift(false)
    guard shapeDraft?.box == freeSection else { throw Failure("Section Shift release did not restore draft") }
    pointer(.leftMouseUp, 296.2, 308.2, .shift)
    try await settle()
    guard let afterSection = state, let section = afterSection.selected,
          section.name == "Section", section.frame == true, section.movableFrame == true,
          section.emptyFrame == true, section.box == squareSection
      else { throw Failure("Shift+S drag did not create one section") }
    let afterSectionIDs = afterSection.rows.map(\.id)
    guard afterSection.revision == 25, afterSection.undo == "Create section",
          afterSectionIDs == beforeSectionIDs + [section.id]
      else { throw Failure("Section creation history or order") }
    history("undo")
    try await settle()
    guard state?.revision == 26, state?.rows.map(\.id) == beforeSectionIDs,
          state?.redo == "Create section" else { throw Failure("Section creation undo") }
    history("redo")
    try await settle()
    guard state?.revision == 27, state?.rows.last?.id == section.id, state?.rows.last?.box == squareSection
      else { throw Failure("Section creation redo") }
    for id in [frame.id, section.id, frame.id] {
      apply(["kind": "select", "ids": [id]])
      try await settle()
      guard state?.selection == [id], state?.revision == 27, state?.undo == "Create section"
        else { throw Failure("Section reselection changed history") }
    }
    pointer(.leftMouseDown, 328, 308)
    try await settle()
    pointer(.leftMouseDragged, 352, 308)
    pointer(.leftMouseUp, 352, 308)
    try await settle()
    guard state?.selected?.id == section.id, state?.selected?.x == 320, state?.revision == 28, state?.undo == "Move"
      else { throw Failure("Move section from canvas") }
    for cancel in [true, false] {
      key(1, "S", .shift)
      pointer(.leftMouseDown, 330, 340)
      pointer(.leftMouseDragged, cancel ? 370 : 330, 360)
      if cancel { key(53, "\u{1b}") }
      pointer(.leftMouseUp, cancel ? 370 : 330, 360)
      try await settle()
      guard state?.revision == 28, state?.rows.last?.id == section.id else { throw Failure("Cancelled or empty section") }
    }
    print("Passed background section authoring")
  }

  private func checkTrialRevisionOperation() async throws {
    run { [self] in
      print("working-fr", notice.stringValue)
      localize?([], "de")
      print("working-de", notice.stringValue)
      guard let state else { throw Failure("Missing document") }
      present(state)
    }
    try await settle()
    print("finished-de", notice.stringValue)
    save(to: folder.appendingPathComponent("invalid.txt"))
    print("suffix-de", notice.stringValue)
    localize?([], "fr")
    print("suffix-fr", notice.stringValue)
    insert()
    try await settle()
  }

  private func checkTrialPaletteDesign() async throws {
    let original = active
    insert()
    try await settle()
    for _ in 0..<900 where active == original {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    try await settle()
    guard active != original, order == [original, active], tabs[original]?.state.dirty == true,
          tabs[original]?.state.revision == 1 else { throw Failure("Missing unsaved tab") }
    if trial == "palette-tab" {
      guard pickers.contains(active), state == nil else { throw Failure("Missing picker") }
    } else {
      guard state?.revision == 0, state?.dirty == false, state?.undo == nil,
            filename == "Untitled.fig" else { throw Failure("Missing blank design") }
    }
    print("palette-file true")
  }

  private func checkTrialPaletteAdjacent() async throws {
    let original = active
    insert()
    try await settle()
    @MainActor func expectTab(_ id: String) async throws {
      for _ in 0..<600 where active != id {
        try await Task.sleep(nanoseconds: 10_000_000)
      }
      guard active == id else { throw Failure("Expected adjacent tab " + id) }
    }
    if trial == "palette-adjacent" {
      newDesign()
      try await settle()
      let second = active
      guard second != original else { throw Failure("Missing second tab") }
      try await expectTab(original)
      guard state?.dirty == true, state?.revision == 1 else { throw Failure("Lost edit") }
      try await expectTab(second)
    }
    try await expectTab("")
    guard state == nil, tabs[original]?.state.dirty == true else { throw Failure("Expected Home") }
    print("adjacent true")
  }

  private func checkTrialPaletteHistory() async throws {
    for revision in [2, 3, 4] {
      for _ in 0..<900 {
        if state?.revision == revision { break }
        try await Task.sleep(nanoseconds: 10_000_000)
      }
      try await settle()
      guard state?.revision == revision, revision == 4 || window?.firstResponder === self else {
        throw Failure("Unexpected palette history or focus at revision \(revision)")
      }
    }
    print("palette-history", state?.revision == 4 && state?.dirty == false &&
          state?.undo == nil && state?.redo != nil && state?.rows.count == 1)
  }

  private func checkTrialPaletteFloor() async throws {
    split(down: false)
    try await settle()
    paneCommand("focusPane", index: 0)
    try await settle()
    zoomActive(to: minZoom)
    try await settle()
    guard let window, window.firstResponder === self, state?.activePane == 0 else {
      throw Failure("Missing focused left pane")
    }
    let scales = panes.map { $0.scale }
    for _ in 0..<600 where window.firstResponder === self {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    guard window.firstResponder !== self else { throw Failure("No palette focus") }
    for _ in 0..<600 where window.firstResponder !== self {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    guard window.firstResponder === self, state?.activePane == 0, panes.map({ $0.scale }) == scales,
          shortcut("=", code: 24) else { throw Failure("Zoom floor focus") }
    try await settle()
    print("palette-floor", panes[0].scale == minZoom * 1.25 && panes[1].scale == scales[1])
  }

  private func checkTrialPalette() async throws {
    for _ in 0..<800 {
      if state?.paneSelections?.count == 2 && state?.paneCameras?.last??.zoom == 1 { break }
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    try await settle()
    print("palette-layout", panes.map { $0.scale }, dividers.map { $0.down })
    guard panes.count == 2, dividers.map({ $0.down }) == [true],
          panes[0].scale < 1, panes[1].scale == 1, state?.activePane == 1,
          state?.revision == 0, state?.dirty == false else { throw Failure("Command palette") }
    print("palette-roundtrip true")
  }

  private func checkTrialMenu() async throws {
    for _ in 0..<800 {
      if state?.paneSelections?.count == 4 && state?.paneCameras?.last??.zoom == 0.9375 { break }
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    try await settle()
    print("menu-layout", panes.count, dividers.map { $0.down }, state?.activePane ?? -1, state?.revision ?? -1)
    guard panes.count == 4, dividers.map({ $0.down }) == [false, true, false],
          state?.activePane == 3, state?.revision == 0, state?.dirty == false else {
      throw Failure("View menu split sequence")
    }
    print("menu-zoom", panes.map { $0.scale })
    guard panes[3].scale == 0.9375, let cameras = state?.paneCameras,
          cameras.prefix(3).allSatisfy({ $0 == nil }) else { throw Failure("View menu zoom") }
    print("menu-roundtrip true")
  }

  private func checkTrialWheelSplit() async throws {
    guard let row = state?.rows.first else { throw Failure("Missing split target") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    split(down: false)
    try await settle()
    guard panes.count == 2, panes.map({ $0.scale }) == [1, 1], state?.activePane == 1
      else { throw Failure("Expected two panes") }
    let left = CGPoint(x: panes[0].bounds.midX, y: panes[0].bounds.midY)
    let right = CGPoint(x: panes[1].bounds.midX, y: panes[1].bounds.midY)
    let before = panes.map { $0.origin }
    wheelInput(at: left, dx: 6, dy: -3, flags: [])
    wheelInput(at: right, dx: 0, dy: 50, flags: [.control])
    wheelInput(at: left, dx: 4, dy: 8, flags: [])
    try await settle()
    let projected = panes[1].origin
    guard panes[0].origin == CGPoint(x: before[0].x + 20, y: before[0].y + 10),
          panes[0].scale == 1, panes[1].scale == 2,
          hypot(projected.x - 2 * before[1].x + right.x,
                projected.y - 2 * before[1].y + right.y) < 0.01,
          state?.activePane == 0, state?.paneSelections == [[row.id], []],
          state?.revision == 0, state?.dirty == false else { throw Failure("Cross-pane wheel order") }
    print("wheel split passed")
  }

  private func checkTrialTemporaryZoom() async throws {
    let artwork = [Self.zoomInCursor, Self.zoomAwayCursor, Self.panCursor, Self.draggingCursor]
    for (cursor, name) in zip(artwork, ["zoom-in", "zoom-out", "hand", "hand-grab"]) {
      let path = Bundle.main.resourceURL!.appendingPathComponent("Engine.bundle/" + name + ".svg")
      let raw = try String(contentsOf: path, encoding: .utf8)
      let flat = NSImage(data: Data(raw.replacingOccurrences(of: "filter=\"url(#shadow)\"", with: "").utf8))!
      func coverage(_ image: NSImage) throws -> Double {
        guard let data = image.tiffRepresentation, let rep = NSBitmapImageRep(data: data) else {
          throw Failure("Cursor bitmap")
        }
        var alpha = 0.0
        for x in 0..<rep.pixelsWide {
          for y in 0..<rep.pixelsHigh { alpha += Double(rep.colorAt(x: x, y: y)!.alphaComponent) }
        }
        return alpha / Double(rep.pixelsWide * rep.pixelsHigh)
      }
      guard try coverage(cursor.image) > coverage(flat) + 0.005 else { throw Failure("Missing cursor shadow") }
      guard cursor !== NSCursor.crosshair, cursor !== NSCursor.openHand, cursor !== NSCursor.closedHand,
            cursor.hotSpot == CGPoint(x: 16, y: 16), cursor.image.size == CGSize(width: 32, height: 32),
            cursor.image.tiffRepresentation != nil else { throw Failure("Missing viewport cursor") }
    }
    guard let window, let row = state?.rows.first, window.makeFirstResponder(self) else {
      throw Failure("Missing zoom scene")
    }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    let initial = singlePane
    @MainActor func keyZoom(_ type: NSEvent.EventType, _ code: UInt16 = 6) {
      let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: code == 6 ? "z" : "", charactersIgnoringModifiers: code == 6 ? "z" : "",
        isARepeat: false, keyCode: code)!
      if type == .keyDown { keyDown(with: event) } else { keyUp(with: event) }
    }
    @MainActor func pointerZoom(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat, out: Bool = false) {
      let event = NSEvent.mouseEvent(with: type, location: convert(CGPoint(x: x, y: y), to: nil),
        modifierFlags: out ? [.option] : [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      if type == .leftMouseDown { mouseDown(with: event) }
      else if type == .leftMouseDragged { mouseDragged(with: event) }
      else { mouseUp(with: event) }
    }
    keyZoom(.keyDown)
    guard navigationCursor === Self.zoomInCursor else { throw Failure("Missing zoom cursor") }
    pointerZoom(.leftMouseDown, 120, 120)
    pointerZoom(.leftMouseDragged, 122, 122)
    pointerZoom(.leftMouseUp, 122, 122)
    try await settle()
    guard scale == 2, origin.x == initial.origin.x * 2 - 120, origin.y == initial.origin.y * 2 - 120
      else { throw Failure("Zoom tool click") }
    pointerZoom(.leftMouseDown, 120, 120, out: true)
    pointerZoom(.leftMouseUp, 120, 120, out: true)
    try await settle()
    guard singlePane == initial else { throw Failure("Zoom tool Option") }
    pointerZoom(.leftMouseDown, 400, 300)
    pointerZoom(.leftMouseDragged, 100, 100)
    keyZoom(.keyDown, 53)
    pointerZoom(.leftMouseUp, 100, 100)
    try await settle()
    guard singlePane == initial else { throw Failure("Zoom tool Escape") }
    pointerZoom(.leftMouseDown, 400, 300)
    keyZoom(.keyUp)
    pointerZoom(.leftMouseDragged, 100, 100)
    guard singlePane == initial, start != nil else { throw Failure("Early tool zoom") }
    pointerZoom(.leftMouseUp, 100, 100)
    try await settle()
    let expected = min(initial.bounds.width / 300, initial.bounds.height / 200)
    guard abs(scale - expected) < 0.0001,
          abs(origin.x + (250 - initial.origin.x) * scale - initial.bounds.midX) < 0.01,
          abs(origin.y + (200 - initial.origin.y) * scale - initial.bounds.midY) < 0.01,
          state?.selection == [row.id], state?.revision == 0, state?.dirty == false
      else { throw Failure("Zoom tool box") }
    paneCommand("zoomPane", index: 0)
    try await settle()
    keyZoom(.keyDown)
    pointerZoom(.leftMouseDown, 120, 120)
    pointerZoom(.leftMouseUp, 120, 120)
    guard sendingWheel else { throw Failure("Expected pending zoom") }
    pointerZoom(.leftMouseDown, 200, 180)
    pointerZoom(.leftMouseUp, 200, 180)
    try await settle()
    guard scale == 4, origin.x == 4 * initial.origin.x - 440, origin.y == 4 * initial.origin.y - 420
      else { throw Failure("Rapid tool anchors") }
    pointerZoom(.leftMouseDown, 100, 100)
    pointerZoom(.leftMouseDragged, 300, 200)
    flagsChanged(with: NSEvent.keyEvent(with: .flagsChanged, location: .zero, modifierFlags: [.option],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: 58)!)
    guard navigationCursor === Self.zoomAwayCursor else { throw Failure("Missing Option cursor") }
    keyZoom(.keyUp)
    pointerZoom(.leftMouseUp, 300, 200, out: true)
    guard navigationCursor == nil else { throw Failure("Retained zoom cursor") }
    try await settle()
    guard scale == 2, state?.selection == [row.id], state?.revision == 0 else {
      throw Failure("Stationary Option during tool drag")
    }
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.option],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "Ω", charactersIgnoringModifiers: "z", isARepeat: false, keyCode: 6)!)
    guard zoomKey == nil else { throw Failure("Option before Z") }
    print("temporary zoom passed")
  }

  private func checkTrialWheelReversals() async throws {
    guard let window, let row = state?.rows.first else { throw Failure("Missing reversal scene") }
    let target: String
    if trial == "caption-reversals" {
      guard let caption = row.parts?.first?.contents?.first, caption.name == "Caption",
            caption.axes != nil else { throw Failure("Missing reversal caption") }
      target = caption.id
      let point = project(CGRect(x: 140, y: 60, width: 0, height: 0)).origin
      rightMouseDown(with: NSEvent.mouseEvent(with: .rightMouseDown, location: convert(point, to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!)
    } else {
      target = row.id
      apply(["kind": "select", "ids": [target]])
    }
    try await settle()
    try await replayWheelReversals(window: window, target: target)
  }

  private func checkTrialZoomSpeed() async throws {
    let point = CGPoint(x: 143, y: 118)
    let world = CGPoint(x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale)
    guard zoomSpeed == 0.5 else { throw Failure("Missing saved zoom speed") }
    wheelInput(at: point, dx: 0, dy: 100, flags: [.command])
    try await settle()
    guard abs(scale - exp(0.25)) < 0.00001 else { throw Failure("Wheel speed") }
    setZoomSpeed("2")
    magnifyInput(at: point, delta: 0.25)
    try await settle()
    let actual = project(CGRect(origin: world, size: .zero)).origin
    guard abs(scale - exp(0.25) * pow(1.25, 4 * log(2.0))) < 0.00001,
          hypot(actual.x - point.x, actual.y - point.y) < 0.01,
          state?.revision == 0, state?.dirty == false else { throw Failure("Magnify speed") }
    print("zoom speed passed")
  }

  private func checkTrialMarkedLabel() async throws {
    guard let window, let id = state?.rows.first(where: { $0.name == "Runs" })?.id else { throw Failure("Runs") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Marked focus") }
    let automatic = NSRange(location: NSNotFound, length: 0)
    @MainActor func key(_ code: UInt16, _ flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code)!)
    }
    @MainActor func mark(_ text: String) {
      setMarkedText(text, selectedRange: NSRange(location: text.utf16.count, length: 0), replacementRange: automatic)
    }
    @MainActor func crop() throws -> Data {
      let area = project(CGRect(x: 10, y: 10, width: 250, height: 75))
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Marked crop") }
      cacheDisplay(in: area, to: rep)
      guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Marked pixels") }
      return data
    }
    key(36)
    try await settle()
    let original = try crop()
    for syllable in ["ㅎ", "하", "한"] {
      mark(syllable)
      try await settle()
      guard hasMarkedText(), markedRange() == NSRange(location: 0, length: 1),
            selectedRange() == NSRange(location: 1, length: 0), markedPreview?.selection.text == syllable,
            attributedSubstring(forProposedRange: NSRange(location: 0, length: 1), actualRange: nil)?.string == syllable,
            !firstRect(forCharacterRange: selectedRange(), actualRange: nil).isEmpty,
            selectedText?.text == "AB test", state?.revision == 0, state?.dirty == false,
            try crop() != original else { throw Failure("Marked step " + syllable) }
    }
    try crop().write(to: folder.appendingPathComponent("composing.png"))
    key(53)
    guard !hasMarkedText(), try crop() == original else { throw Failure("Composition cancel") }
    mark("ㅎ")
    mark("하")
    mark("한")
    insertText("한", replacementRange: automatic)
    try await settle()
    guard selectedText?.text == "한", state?.revision == 1, !hasMarkedText(), markedPreview == nil
      else { throw Failure("Stale preedit after commit") }
    mark("글")
    try await settle()
    unmarkText()
    try await settle()
    guard selectedText?.text == "한글", state?.revision == 2 else { throw Failure("Unmark commit") }
    key(53)
    history("undo")
    try await settle()
    key(36)
    try await settle()
    guard selectedText?.text == "AB test", state?.dirty == false else { throw Failure("Composition split Undo") }
    insertText("한", replacementRange: automatic)
    mark("ㄱ")
    insertText("글", replacementRange: NSRange(location: 1, length: 1))
    try await settle()
    guard selectedText?.text == "한글", !hasMarkedText() else { throw Failure("Early explicit commit") }
    mark("ㄱ")
    insertText("X", replacementRange: NSRange(location: 0, length: 1))
    try await settle()
    guard hasMarkedText(), selectedText?.text == "한글" else { throw Failure("Wrong range accepted") }
    key(53)
    guard shortcut("a", code: 0), shortcut("b", code: 11) else { throw Failure("Bold composition") }
    try await settle()
    key(51)
    try await settle()
    mark("A")
    try await settle()
    guard let draft = markedPreview?.image else { throw Failure("Empty preview") }
    unmarkText()
    try await settle()
    guard let committed = state?.images.first(where: { $0.id == id }), draft.data == committed.data,
          draft.dx == committed.dx, draft.dy == committed.dy else { throw Failure("Empty style preview") }
    mark("한")
    try await settle()
    let point = project(CGRect(x: 12, y: 30, width: 0, height: 0)).origin
    let click = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: click)
    release(click)
    try await settle()
    guard selectedText?.text == "A한", selectedText?.offset == 0 else { throw Failure("Click lost mark") }
    mark("글")
    insertText("글", replacementRange: automatic)
    doCommand(by: NSSelectorFromString("moveRight:"))
    try await settle()
    guard selectedText?.text == "글A한", selectedText?.offset == 2 else { throw Failure("Forwarded arrow") }
    mark("하")
    insertText("하", replacementRange: automatic)
    doCommand(by: NSSelectorFromString("insertNewline:"))
    try await settle()
    guard selectedText?.text == "글A하\n한" else { throw Failure("Forwarded Return") }
    mark("나")
    try await settle()
    beginPan(click, middle: true)
    guard panDrag != nil else { throw Failure("No pan during composition") }
    guard window.makeFirstResponder(xField) else { throw Failure("Focus transfer") }
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Focus return") }
    key(36)
    try await settle()
    guard selectedText?.text == "글A하\n나한", !hasMarkedText() else { throw Failure("Blur lost mark") }
    mark("다")
    try await settle()
    let gap = project(CGRect(x: 240, y: 95, width: 0, height: 0)).origin
    let outside = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(gap, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: outside)
    release(outside)
    try await settle()
    guard let rectangle = state?.rows.first, state?.selection == [rectangle.id], start == nil else { throw Failure("Lost outside press") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    key(36)
    try await settle()
    guard selectedText?.text == "다" else { throw Failure("Outside press lost mark") }
    mark("라")
    try await settle()
    let oldX = origin.x
    wheelInput(at: point, dx: 8, dy: 0, flags: [])
    try await settle()
    guard abs(origin.x - oldX - 16) < 0.01, !sendingWheel, wheelSteps.isEmpty else {
      throw Failure("Lost wheel after commit")
    }
    guard selectedText?.text == "라", !hasMarkedText() else { throw Failure("Wheel closed the composed label") }
    key(53)
    key(36)
    try await settle()
    guard selectedText?.text == "라" else { throw Failure("Wheel lost mark") }
    var followUpFailures = [String]()
    mark("마")
    try await settle()
    let beforeClick = origin.y
    let edge = project(CGRect(x: 240, y: rectangle.box.maxY - 1, width: 0, height: 0)).origin
    let edgePress = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(edge, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    wheelInput(at: point, dx: 0, dy: -8, flags: [])
    guard busy, measuringLabel else { throw Failure("Wheel click was not delayed") }
    mouseDown(with: edgePress)
    release(edgePress)
    try await settle()
    if state?.selection != [rectangle.id] || abs(origin.y - beforeClick + 16) >= 0.01 ||
       edge.y <= project(rectangle.box).maxY || start != nil {
      followUpFailures.append("Wheel commit dropped press-time rectangle selection")
    }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    key(36)
    try await settle()
    guard selectedText?.text == "마" else { throw Failure("Wheel click lost composition") }
    mark("바")
    try await settle()
    let beforeDeltas = origin.x
    wheelInput(at: point, dx: 8, dy: 0, flags: [])
    guard busy, measuringLabel else { throw Failure("Wheel deltas were not delayed") }
    wheelInput(at: point, dx: 5, dy: 0, flags: [])
    wheelInput(at: point, dx: -2, dy: 0, flags: [])
    try await settle()
    if abs(origin.x - beforeDeltas - 22) >= 0.01 || sendingWheel || !wheelSteps.isEmpty {
      followUpFailures.append("Wheel commit dropped additional deltas: \(origin.x - beforeDeltas)")
    }
    guard selectedText?.text == "바", !hasMarkedText() else { throw Failure("Accumulated wheel lost composition") }
    if followUpFailures.isEmpty { print("native marked wheel click and accumulated deltas passed") }
    mark("한")
    insertText("한", replacementRange: automatic)
    doCommand(by: NSSelectorFromString("moveLeftAndModifySelection:"))
    try await settle()
    if selectedText?.selectedString != "한" { followUpFailures.append("Forwarded Shift+Left lost selection") }
    pasteLabel(" two three")
    try await settle()
    key(115)
    try await settle()
    mark("글")
    insertText("글", replacementRange: automatic)
    doCommand(by: NSSelectorFromString("moveWordRight:"))
    try await settle()
    let wordOffset = selectedText?.offset
    doCommand(by: NSSelectorFromString("moveToBeginningOfLineAndModifySelection:"))
    try await settle()
    let lineRange = selectedRange()
    key(115)
    key(124)
    key(124, .option)
    try await settle()
    if wordOffset == 1 || wordOffset != selectedText?.offset {
      followUpFailures.append("Forwarded word movement lost: \(wordOffset ?? -1)")
    }
    key(123, [.command, .shift])
    try await settle()
    if lineRange.length == 0 || lineRange != selectedRange() { followUpFailures.append("Forwarded line selection lost") }
    guard followUpFailures.isEmpty else { throw Failure(followUpFailures.joined(separator: "; ")) }
    print("native forwarded marked selection, word and line movement passed")
    print("native label composition passed")
  }

  private func checkTrialPreviewLabel() async throws {
    guard let engine, let id = state?.rows.first(where: { $0.name == "Runs" })?.id else { throw Failure("Runs") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard let original = state else { throw Failure("Missing preview document") }
    let request: [String: Any] = ["op": "selectText", "id": id, "revision": original.revision, "visit": original.visit,
      "position": ["motion": "retain", "offset": 1, "anchor": 2, "extend": false] as [String: Any]]
    let base: LabelSelection = try await engine.request(request)
    let first = try await engine.preview("ㅎ", in: base, selected: NSRange(location: 0, length: 1), state: original, textSession: labelSession)
    let last = try await engine.preview("한😀", in: base, selected: NSRange(location: 3, length: 0), state: original, textSession: labelSession)
    let unchanged: LabelSelection = try await engine.request(request)
    guard first.selection.selectedString == "ㅎ", !first.selection.rects.isEmpty,
          last.selection.text == "A한😀 test", last.selection.offset == 4, last.selection.caret != nil,
          unchanged.text == "AB test", unchanged.selectedString == "B",
          let pixels = last.image, first.image?.data != pixels.data else { throw Failure("Transient preview") }
    try await submit(["kind": "replaceText", "id": id, "start": 1, "end": 2, "text": "한😀"])
    guard state?.revision == 1, let committed = state?.images.first(where: { $0.id == id }),
          pixels.data == committed.data, pixels.dx == committed.dx, pixels.dy == committed.dy
      else { throw Failure("Preview pixels differ from commit") }
    try pixels.data.write(to: folder.appendingPathComponent("preedit.png"))
    history("undo")
    try await settle()
    guard state?.dirty == false, state?.revision == 2 else { throw Failure("Preview added history") }
    print("native label preview passed")
  }

  private func checkTrialPointLabel() async throws {
    guard let window, let id = state?.rows.first(where: { $0.name == "Runs" })?.id else { throw Failure("Runs") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Point focus") }
    @MainActor func click(_ x: CGFloat, _ count: Int = 1, _ flags: NSEvent.ModifierFlags = []) {
      let p = project(CGRect(x: x, y: 30, width: 0, height: 0)).origin
      let event = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(p, to: nil),
        modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
      mouseDown(with: event)
      release(event)
    }
    click(40, 2)
    try await settle()
    click(220)
    click(12, 1, .shift)
    try await settle()
    guard selectedText?.anchor == 7, selectedText?.offset == 0 else { throw Failure("Point anchor") }
    click(85)
    click(85, 2)
    try await settle()
    guard selectedText?.selectedString == "test" else { throw Failure("Point word") }
    click(85, 3)
    try await settle()
    guard selectedText?.selectedString == "AB test", state?.revision == 0 else { throw Failure("Triple click") }
    @MainActor func drag(_ type: NSEvent.EventType, _ x: CGFloat) {
      let p = project(CGRect(x: x, y: 30, width: 0, height: 0)).origin
      let event = NSEvent.mouseEvent(with: type, location: convert(p, to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      if type == .leftMouseDown { mouseDown(with: event) }
      else if type == .leftMouseDragged { mouseDragged(with: event) }
      else { mouseUp(with: event) }
    }
    drag(.leftMouseDown, 220)
    drag(.leftMouseDragged, 100)
    drag(.leftMouseDragged, 65)
    drag(.leftMouseUp, 1)
    try await settle()
    guard selectedText?.anchor == 7, selectedText?.offset == 0, labelDrag == nil, start == nil
      else { throw Failure("Backward drag released before reply") }
    drag(.leftMouseDown, 12)
    try await settle()
    drag(.leftMouseDragged, 70)
    try await settle()
    drag(.leftMouseUp, 220)
    try await settle()
    guard selectedText?.anchor == 0, selectedText?.offset == 7, state?.revision == 0, labelDrag == nil
      else { throw Failure("Forward drag release") }
    click(12)
    insertText("X")
    try await settle()
    guard selectedText?.text == "XAB test", selectedText?.offset == 1, state?.revision == 1
      else { throw Failure("Point then type") }
    insertText("Y")
    let other = project(CGRect(x: 220, y: 125, width: 0, height: 0)).origin
    let press = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(other, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: press)
    release(press)
    insertText("!")
    try await settle()
    guard selectedText?.text == "1️⃣ Step!", state?.revision == 3 else { throw Failure("Type through label switch") }
    click(12)
    try await settle()
    guard selectedText?.text == "XYAB test", selectedText?.offset == 0 else { throw Failure("Source changed on switch") }
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "", isARepeat: false, keyCode: 53)!)
    history("undo")
    try await settle()
    guard state?.revision == 4, state?.dirty == true else { throw Failure("Destination Undo") }
    history("undo")
    try await settle()
    guard state?.revision == 5, state?.dirty == false else { throw Failure("Source Undo") }
    print("native label point passed")
  }

  private func checkTrialDoubleLabel() async throws {
    guard let window else { throw Failure("Label window") }
    @MainActor func click(_ y: CGFloat, _ count: Int, _ flags: NSEvent.ModifierFlags = []) {
      let p = project(CGRect(x: 40, y: y, width: 0, height: 0)).origin
      let event = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(p, to: nil),
        modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
      mouseDown(with: event)
      release(event)
    }
    click(30, 1)
    guard busy else { throw Failure("First press did not select") }
    click(30, 2)
    click(30, 3)
    try await settle()
    guard selectedText?.selectedString == "AB test", start == nil else { throw Failure("Fast double click") }
    click(120, 1)
    click(120, 2)
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "", isARepeat: false, keyCode: 53)!)
    try await settle()
    guard selectedText == nil else { throw Failure("Late double click") }
    click(120, 1)
    try await settle()
    click(120, 2, .option)
    try await settle()
    guard selectedText == nil else { throw Failure("Modified double click") }
    click(120, 2)
    try await settle()
    guard selectedText?.selectedString == "1️⃣ Step", state?.revision == 0, start == nil
      else { throw Failure("Settled double click") }
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "", isARepeat: false, keyCode: 53)!)
    click(30, 1)
    click(30, 2)
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "z", charactersIgnoringModifiers: "z", isARepeat: false, keyCode: 6)!)
    try await settle()
    guard selectedText?.text == "z", zoomKey == nil, state?.revision == 1
      else { throw Failure("Typing during double click") }
    guard let id = state?.textTarget else { throw Failure("Guide target") }
    apply(["kind": "addPageGuide", "axis": "x", "position": 40])
    try await settle()
    apply(["kind": "select", "ids": [id]])
    try await settle()
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
    try await settle()
    guard selectedText != nil else { throw Failure("Guide label not editing") }
    let cross = project(CGRect(x: 40, y: 30, width: 0, height: 0)).origin
    let down = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(cross, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: down)
    guard guideDrag != nil, selectedText == nil else { throw Failure("Guide press placed caret") }
    release(down)
    try await settle()
    print("native label double click passed")
  }

  private func checkTrialNavigateLabel() async throws {
    guard let window, let id = state?.rows.first(where: { $0.name == "Runs" })?.id else {
      throw Failure("Missing navigation label")
    }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Navigation focus") }
    @MainActor func key(_ code: UInt16, _ text: String = "", flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    key(36, "\r")
    try await settle()
    key(123)
    try await settle()
    guard selectedText?.offset == 0, selectedText?.anchor == 0, selectedText?.caret != nil else {
      throw Failure("Missing initial caret")
    }
    let point = project(CGRect(x: 30, y: 30, width: 0, height: 0)).origin
    let oldX = origin.x
    wheelInput(at: point, dx: 8, dy: 0, flags: [])
    try await settle()
    guard abs(origin.x - oldX - 16) < 0.01, state?.revision == 0, state?.dirty == false else {
      throw Failure("Pan did not move the camera without editing")
    }
    print("label pan moved the camera")
    guard selectedText?.offset == 0, selectedText?.anchor == 0, window.firstResponder === self else {
      throw Failure("Pan closed the label or moved the caret")
    }
    key(6, "z")
    try await settle()
    guard selectedText?.text == "zAB test", zoomKey == nil else { throw Failure("Typing after pan") }
    key(124, flags: [.shift])
    try await settle()
    guard selectedText?.anchor == 1, selectedText?.offset == 2, selectedText?.selectedString == "A" else {
      throw Failure("Missing range before zoom")
    }
    let beforeZoom = scale
    magnifyInput(at: point, delta: 0.25)
    try await settle()
    guard scale > beforeZoom, state?.revision == 1,
          selectedText?.anchor == 1, selectedText?.offset == 2, selectedText?.selectedString == "A" else {
      throw Failure("Zoom changed the text range or did not move the camera")
    }
    wheelInput(at: point, dx: 8, dy: 0, flags: [])
    guard sendingWheel else { throw Failure("Missing pending camera reply") }
    key(7, "x")
    try await settle()
    guard selectedText?.text == "zxB test", selectedText?.offset == 2, state?.revision == 2 else {
      throw Failure("Typing after zoom")
    }
    let area = project(CGRect(x: 4, y: 4, width: 235, height: 75)).intersection(singlePane.bounds)
    guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Navigation crop") }
    cacheDisplay(in: area, to: rep)
    guard let png = rep.representation(using: .png, properties: [:]) else { throw Failure("Navigation pixels") }
    try png.write(to: folder.appendingPathComponent("navigate-label.png"))

    let afterZoom = origin.x
    wheelInput(at: point, dx: 8, dy: 0, flags: [])
    history("undo")
    try await settle()
    guard abs(origin.x - afterZoom - 16) < 0.01, state?.revision == 3,
          selectedText?.text == "zAB test", selectedText?.anchor == 1, selectedText?.offset == 2 else {
      throw Failure("Pan lost the queued Undo or its text range")
    }
    key(11, "b")
    try await settle()
    guard selectedText?.text == "zbB test", state?.revision == 4 else { throw Failure("Typing after Undo") }
    split(down: false)
    try await settle()
    guard panes.count == 2, let pane = state?.activePane else { throw Failure("Missing split") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    key(36, "\r")
    try await settle()
    guard selectedText?.text == "zbB test" else { throw Failure("Split label did not open") }
    let other = 1 - pane
    wheelInput(at: CGPoint(x: panes[other].bounds.midX, y: panes[other].bounds.midY), dx: 8, dy: 0, flags: [])
    try await settle()
    guard state?.activePane == other, selectedText == nil, state?.revision == 4 else {
      throw Failure("An inactive pane inherited the open label")
    }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    key(36, "\r")
    try await settle()
    let activePane = panes[other]
    wheelInput(at: CGPoint(x: activePane.bounds.midX, y: activePane.bounds.midY), dx: 8, dy: 0, flags: [])
    guard sendingWheel else { throw Failure("Missing pending camera reply before Save Copy") }
    key(8, "c")
    afterInspector { [weak self] in self?.saveCopy() }
    try await settle()
    guard state?.revision == 5, state?.dirty == false,
          FileManager.default.fileExists(atPath: folder.appendingPathComponent("closed.fig").path) else {
      throw Failure("Pan dropped Save Copy queued after typing")
    }
    guard window.makeFirstResponder(self) else { throw Failure("Focus after Save Copy") }
    key(36, "\r")
    try await settle()
    key(119)
    try await settle()
    guard let savedText = selectedText?.text else { throw Failure("Missing label before Escape") }
    let paneAfterSave = panes[other].bounds
    wheelInput(at: CGPoint(x: paneAfterSave.midX, y: paneAfterSave.midY), dx: 8, dy: 0, flags: [])
    guard sendingWheel else { throw Failure("Missing pending camera reply before Escape") }
    key(2, "d")
    key(53, "\u{1b}")
    guard selectedText == nil else { throw Failure("Escape did not close the label") }
    try await settle()
    guard selectedText == nil, state?.revision == 6, state?.dirty == true else {
      throw Failure("Escape lost queued typing or reopened the label")
    }
    key(36, "\r")
    try await settle()
    guard selectedText?.text == savedText + "d" else { throw Failure("Queued typing did not survive reopening") }
    print("native label navigation passed; changing panes closed the editor")
  }

  private func checkTrialTypeLabel() async throws {
    guard let window, let id = state?.rows.first(where: { $0.name == "Runs" })?.id else { throw Failure("Runs") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Typing focus") }
    @MainActor func press(_ code: UInt16, _ text: String, flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    press(36, "\r")
    press(6, "z")
    press(49, " ")
    press(45, "n")
    try await settle()
    guard selectedText?.text == "z n", !hand, zoomKey == nil else { throw Failure("Canvas intercepted typing") }
    insertText(NSAttributedString(string: "한😀"))
    try await settle()
    guard selectedText?.text == "z n한😀", selectedText?.offset == 6 else { throw Failure("Committed string") }
    press(53, "\u{1b}")
    history("undo")
    try await settle()
    press(36, "\r")
    try await settle()
    guard selectedText?.text == "AB test", state?.dirty == false else { throw Failure("Typing group Undo") }
    press(123, "")
    press(124, "")
    press(11, "b")
    press(0, "a")
    history("undo")
    press(7, "x")
    try await settle()
    guard selectedText?.text == "AxB test", selectedText?.offset == 2 else { throw Failure("Queued typing Undo") }
    let grids = hiddenGrids, level = scale
    for code: UInt16 in [39, 24] {
      let dead = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .shift,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code)!
      guard !performKeyEquivalent(with: dead) else { throw Failure("Dead key became a shortcut") }
      keyDown(with: dead)
    }
    try await settle()
    guard hiddenGrids == grids, scale == level, selectedText?.text == "AxB test"
      else { throw Failure("Canvas intercepted dead key") }
    guard shortcut("a", code: 0) else { throw Failure("Select all for history") }
    try await settle()
    press(0, "a")
    press(11, "b")
    press(8, "c")
    try await settle()
    guard selectedText?.text == "abc", !measuringLabel else { throw Failure("Idle history setup") }
    guard shortcut() else { throw Failure("Idle Cmd+Z was not handled") }
    press(6, "z")
    try await settle()
    guard selectedText?.text == "AxBz test", selectedText?.offset == 4, zoomKey == nil else {
      throw Failure("Idle Cmd+Z dropped the caret; next z did not type")
    }
    guard shortcut() else { throw Failure("Undo before idle Redo was not handled") }
    try await settle()
    guard shortcut(flags: [.command, .shift]) else { throw Failure("Idle Cmd+Shift+Z was not handled") }
    press(12, "q")
    try await settle()
    guard let redone = selectedText, redone.start == 5, redone.end == 5, redone.text == "AxBzq test" else {
      throw Failure("Idle Redo lost the caret or the next keystroke")
    }
    press(53, "\u{1b}")
    guard let engine else { throw Failure("Layer removal engine") }
    let updated: Snapshot = try await engine.request(["op": "testDeleteLayer", "id": id])
    try show(updated)
    guard state?.rows.layer(id) == nil, state?.undo != nil else { throw Failure("Layer removal setup") }
    history("undo")
    try await settle()
    guard state?.labelTarget == id, state?.redo != nil else { throw Failure("Undo did not restore the layer") }
    press(36, "\r")
    try await settle()
    guard selectedText != nil else { throw Failure("Restored layer is not editing") }
    guard shortcut(flags: [.command, .shift]) else { throw Failure("Redo layer removal was not handled") }
    try await settle()
    guard state?.rows.layer(id) == nil, state?.labelTarget == nil,
          selectedText == nil, !requestingText else { throw Failure("Removed label kept a caret") }
    print("native idle label Undo/Redo and layer removal passed")
    history("undo")
    try await settle()
    press(36, "\r")
    try await settle()
    guard let before = selectedText?.text else { throw Failure("No label for coalesced history") }
    press(123, "")
    try await settle()
    pasteLabel("AB")
    press(123, "", flags: .shift)
    press(123, "", flags: .shift)
    press(0, "A")
    press(11, "B")
    history("undo")
    press(7, "x")
    try await settle()
    guard selectedText?.text == "x" + before, selectedText?.offset == 1 else {
      throw Failure("Coalesced no-op lost queued key: \(selectedText?.text ?? "no caret"), revision \(state?.revision ?? -1)")
    }
    print("native coalesced no-op undo and queued typing passed")
    guard let keycap = state?.rows.first(where: { $0.name == "Keycap" }) else { throw Failure("History switch target") }
    let point = project(CGRect(x: keycap.x + 1, y: keycap.y + 20, width: 0, height: 0)).origin
    let down = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    history("undo")
    mouseDown(with: down)
    release(down)
    guard destinationLabel == keycap.id, measuringLabel else { throw Failure("History switch was not queued") }
    press(124, "")
    try await settle()
    guard state?.labelTarget == keycap.id, selectedText?.offset == 3, selectedText?.anchor == 3 else {
      throw Failure("History restored the previous label's caret after a switch: \(selectedText?.offset ?? -1)")
    }
    print("native idle history preserves a queued label switch and caret movement")
    print("native label typing passed")
  }

  private func checkTrialDeleteLabel() async throws {
    guard let window, let id = state?.rows.first(where: { $0.name == "Keycap" })?.id else { throw Failure("No keycap") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Delete focus") }
    @MainActor func key(_ code: UInt16, _ flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code)!)
    }
    @MainActor func check(_ text: String, _ offset: Int, _ revision: Int) async throws {
      try await settle()
      guard selectedText?.text == text, selectedText?.offset == offset, selectedText?.anchor == offset,
            state?.revision == revision else { throw Failure("Delete revision \(revision) got \(selectedText?.text ?? "-")") }
    }
    key(36)
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: true, keyCode: 36)!)
    key(123)
    key(51)
    try await check("1️⃣ Step", 0, 0)
    key(117)
    try await check(" Step", 0, 1)
    history("undo")
    try await settle()
    key(53)
    key(36)
    key(123)
    key(124)
    key(51)
    try await check(" Step", 0, 3)
    key(119)
    key(51, .option)
    try await check(" ", 1, 4)
    key(36)
    try await check(" \n", 2, 5)
    key(51)
    try await check(" ", 1, 6)
    key(123, .shift)
    key(117)
    try await check("", 0, 7)
    key(36, .option)
    key(36, .control)
    key(36, .command)
    try await check("\n\n\n", 3, 10)
    pasteLabel("Press #️⃣")
    key(51, .option)
    try await check("\n\n\nPress ", 9, 12)
    print("native label deletion passed")
  }

  private func checkTrialClipboardLabel() async throws {
    guard let window, let id = state?.rows.first(where: { $0.name == "Runs" })?.id else { throw Failure("No label") }
    guard window.makeFirstResponder(self) else { throw Failure("Paste focus") }
    let cutItem = NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    let pasteItem = NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    guard state?.selection.isEmpty == true, !validateMenuItem(cutItem), validateMenuItem(pasteItem)
      else { throw Failure("Cut or Paste on unselected canvas") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.firstResponder === self, state?.selection == [id], textCopy() == nil,
          validateMenuItem(cutItem), validateMenuItem(pasteItem) else { throw Failure("Layer Cut or Paste") }
    @MainActor func key(_ code: UInt16, _ flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code)!)
    }
    key(36)
    key(123)
    key(124, .shift)
    key(124, .shift)
    try await settle()
    guard validateMenuItem(cutItem), validateMenuItem(pasteItem) else { throw Failure("Missing Cut or Paste") }
    transferLabel(cut: true) { _ in false }
    pasteLabel(nil)
    pasteLabel("")
    pasteLabel("bad\0text")
    guard !busy, state?.revision == 0 else { throw Failure("Failed clipboard changed text") }
    var copied: String?
    transferLabel(cut: true) { item in copied = item.string(forType: .string); return copied != nil }
    try await settle()
    guard copied == "AB", selectedText?.text == " test", !validateMenuItem(cutItem), state?.revision == 1
      else { throw Failure("Partial cut") }
    let pasted = "A\u{301} 😀\nNext"
    pasteLabel(pasted)
    try await settle()
    guard selectedText?.text == pasted + " test", selectedText?.offset == pasted.utf16.count,
          selectedText?.anchor == pasted.utf16.count, state?.revision == 2 else { throw Failure("Paste caret") }
    history("undo")
    try await settle()
    history("undo")
    try await settle()
    key(53)
    key(36)
    try await settle()
    guard selectedText?.text == "AB test", state?.revision == 4, state?.dirty == false else { throw Failure("Paste Undo") }
    @MainActor func clipboardKey(_ character: String, _ unmodified: String, _ code: UInt16) -> Bool {
      let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: character, charactersIgnoringModifiers: unmodified, isARepeat: true, keyCode: code)!
      return performKeyEquivalent(with: event)
    }
    guard clipboardKey("c", "c", 8), clipboardKey("x", "x", 7), clipboardKey("v", "v", 9),
          clipboardKey("x", "q", 7), clipboardKey("v", "j", 9),
          !clipboardKey("q", "x", 7), !clipboardKey("j", "v", 9)
      else { throw Failure("Clipboard key equivalents") }
    key(123)
    key(124)
    key(124)
    pasteLabel("X")
    history("undo")
    pasteLabel("X")
    try await settle()
    guard selectedText?.text == "ABX test", selectedText?.offset == 3, state?.revision == 7
      else { throw Failure("Queued Paste lost caret") }
    var captured = [String]()
    key(123, .shift)
    transferLabel(cut: false) { item in captured.append(item.string(forType: .string) ?? ""); return true }
    transferLabel(cut: true) { _ in false }
    transferLabel(cut: true) { item in captured.append(item.string(forType: .string) ?? ""); return true }
    try await settle()
    guard captured == ["X", "X"], selectedText?.text == "AB test", state?.revision == 8
      else { throw Failure("Pending Copy or Cut lost its range") }
    guard shortcut("a", code: 0), shortcut("b", code: 11) else { throw Failure("Style whole label") }
    try await settle()
    transferLabel(cut: true) { item in copied = item.string(forType: .string); return copied != nil }
    try await settle()
    guard copied == "AB test", selectedText?.text == "" else { throw Failure("Cut all") }
    pasteLabel(copied)
    try await settle()
    guard let engine else { throw Failure("Clipboard engine") }
    let flags: [Int] = try await engine.request(["op": "testLabelStyles", "id": id])
    guard flags == Array(repeating: 4, count: 7) else { throw Failure("Lost emptied style") }
    copied = "stale"
    key(123, .shift)
    transferLabel(cut: true) { item in copied = item.string(forType: .string); return copied != nil }
    pasteLabel(copied)
    try await settle()
    guard copied == "t", selectedText?.text == "AB test", selectedText?.offset == 7
      else { throw Failure("Paste read before pending Cut") }
    print("native label clipboard passed")
  }

  private func checkTrialCaretLabel() async throws {
    guard let window, let engine, let rows = state?.rows, let runs = rows.first(where: { $0.name == "Runs" }),
          let keycap = rows.first(where: { $0.name == "Keycap" }) else { throw Failure("Missing range labels") }
    @MainActor func key(_ code: UInt16, _ flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: code == 36 ? "\r" : "", charactersIgnoringModifiers: "",
        isARepeat: false, keyCode: code)!)
    }
    @MainActor func range(_ anchor: Int, _ offset: Int, _ copy: String?) async throws {
      try await settle()
      guard let s = selectedText, s.anchor == anchor, s.offset == offset, (s.caret != nil) == (anchor == offset),
            s.rects.isEmpty == (anchor == offset), textCopy()?.string(forType: .string) == copy else {
        throw Failure("Expected \(anchor) to \(offset), got \(selectedText?.anchor ?? -1) to \(selectedText?.offset ?? -1)")
      }
    }
    apply(["kind": "select", "ids": [runs.id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Caret focus") }
    key(36)
    key(123)
    try await range(0, 0, nil)
    // Supply the focus and motion inputs without bringing the window
    // forward or changing the user's accessibility settings.
    updateCaretBlink(active: true, reduceMotion: false)
    for _ in 0..<100 {
      if caretHidden { break }
      try await Task.sleep(for: .milliseconds(15))
    }
    guard caretHidden, state?.revision == 0 else { throw Failure("Caret did not blink") }
    updateCaretBlink(active: true, reduceMotion: true)
    guard !caretHidden, caretBlink == nil else { throw Failure("Reduced motion caret") }
    updateCaretBlink(active: false, reduceMotion: false)
    guard !caretHidden, caretBlink == nil else { throw Failure("Inactive caret") }
    updateCaretBlink(active: true, reduceMotion: false)
    key(124, .shift)
    key(124, .shift)
    guard shortcut("u", code: 32) else { throw Failure("Underline range") }
    try await range(0, 2, "AB")
    guard !caretHidden, caretBlink == nil else { throw Failure("Range kept blinking") }
    print("native caret blink passed")
    let styles: [Int] = try await engine.request(["op": "testLabelStyles", "id": runs.id])
    guard styles == [5,1,0,2,2,2,2], state?.revision == 1 else { throw Failure("Wrong partial style") }
    guard shortcut("b", code: 11) else { throw Failure("Bold range") }
    history("undo")
    guard shortcut("i", code: 34) else { throw Failure("Italic range") }
    try await range(0, 2, "AB")
    let ordered: [Int] = try await engine.request(["op": "testLabelStyles", "id": runs.id])
    guard ordered == [7,3,0,2,2,2,2], state?.revision == 4 else { throw Failure("History lost range") }
    key(119)
    key(123, [.shift, .option])
    try await range(7, 3, "test")
    guard shortcut("a", code: 0) else { throw Failure("Select text") }
    try await range(0, 7, "AB test")
    key(53)
    history("undo")
    try await settle()
    history("undo")
    try await settle()
    apply(["kind": "select", "ids": [keycap.id]])
    try await settle()
    key(36)
    key(115)
    key(124, .shift)
    try await range(0, 3, "1️⃣")
    guard state?.revision == 6, state?.dirty == false else { throw Failure("Navigation wrote a change") }
    print("native label caret passed")
  }

  private func checkTrialIndentLabel() async throws {
    guard let window, let engine, let id = state?.rows.first(where: { $0.name == "Tasks" })?.id
      else { throw Failure("No Tasks label") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Indent focus") }
    @MainActor func key(_ code: UInt16, _ text: String, shift: Bool = false) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? .shift : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    @MainActor func check(_ revision: Int, _ expected: [Int]) async throws {
      try await settle()
      let levels: [Int] = try await engine.request(["op": "testIndentation", "id": id])
      guard state?.revision == revision, levels == expected, selectedText != nil else {
        throw Failure("Expected indent revision \(revision), got \(state?.revision ?? -1) \(levels)")
      }
    }
    key(36, "\r")
    key(48, "\t")
    try await check(1, [2,2])
    key(48, "\u{19}", shift: true)
    try await check(2, [1,1])
    guard shortcut("*", code: 28, flags: [.command, .shift]) else { throw Failure("Make list") }
    key(48, "\t")
    try await check(4, [2,2,2])
    guard shortcut("*", code: 28, flags: [.command, .shift]) else { throw Failure("Clear list") }
    key(48, "\t")
    try await settle()
    guard let sibling = state?.rows.first?.id, state?.selection == [sibling], sibling != id,
          state?.revision == 5, selectedText == nil else {
      throw Failure("Expected plain Tab to select the sibling")
    }
    history("undo")
    try await settle()
    apply(["kind": "select", "ids": [id]])
    try await settle()
    key(36, "\r")
    key(124, "")
    try await settle()
    let automatic = NSRange(location: NSNotFound, length: 0)
    setMarkedText("한", selectedRange: NSRange(location: 1, length: 0), replacementRange: automatic)
    try await settle()
    insertText("한", replacementRange: automatic)
    doCommand(by: NSSelectorFromString("insertTab:"))
    try await settle()
    let indented: [Int] = try await engine.request(["op": "testIndentation", "id": id])
    setMarkedText("글", selectedRange: NSRange(location: 1, length: 0), replacementRange: automatic)
    try await settle()
    insertText("글", replacementRange: automatic)
    doCommand(by: NSSelectorFromString("insertBacktab:"))
    try await settle()
    let outdented: [Int] = try await engine.request(["op": "testIndentation", "id": id])
    guard indented == [2,2,3], outdented == [2,2,2] else {
      throw Failure("Forwarded Tab/Backtab lost indentation: \(indented), \(outdented)")
    }
    print("native forwarded marked Tab and Backtab passed")
    print("native label indentation passed")
  }

  private func checkTrialListLabel() async throws {
    guard let window, let engine, let id = state?.rows.first(where: { $0.name == "Tasks" })?.id
      else { throw Failure("No Tasks label") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("List focus") }
    @MainActor func check(_ revision: Int, _ expected: [String]) async throws {
      try await settle()
      let lists: [String] = try await engine.request(["op": "testLabelLists", "id": id])
      guard state?.revision == revision, lists == expected else {
        throw Failure("Expected list revision \(revision), got \(state?.revision ?? -1) \(lists)")
      }
    }
    let mixed = ["CHECKLIST", "CHECKLIST+", "NONE"]
    try await check(0, mixed)
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
    guard shortcut("&", code: 26, flags: [.command, .shift]) else { throw Failure("Numbers") }
    try await check(1, Array(repeating: "ORDERED", count: 3))
    guard shortcut("*", code: 28, flags: [.command, .shift]),
          shortcut("*", code: 28, flags: [.control, .shift]) else { throw Failure("Bullets") }
    try await check(3, Array(repeating: "NONE", count: 3))
    guard selectedText?.text == "Pay\nShip\nNotes" else { throw Failure("Lost list text") }
    history("undo")
    try await check(4, Array(repeating: "UNORDERED", count: 3))
    history("undo")
    try await check(5, Array(repeating: "ORDERED", count: 3))
    history("undo")
    try await check(6, mixed)
    print("native label lists passed")
  }

  private func checkTrialRangeLink() async throws {
    let name = trial == "range-link" ? "Runs" : "Linked"
    guard let window, let engine, let id = state?.rows.first(where: { $0.name == name })?.id
      else { throw Failure("No link label") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Link focus") }
    @MainActor func key(_ code: UInt16, _ flags: NSEvent.ModifierFlags = []) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code)!)
    }
    @MainActor func openLink() throws -> NSTextView {
      guard shortcut("k", code: 40), let editor = linkField.currentEditor() as? NSTextView
        else { throw Failure("No focused range link") }
      return editor
    }
    @MainActor func check(_ revision: Int, _ value: String) async throws {
      try await settle()
      let links: [String] = try await engine.request(["op": "testLabelLinks", "id": id])
      guard state?.revision == revision, links == ["","","",value,value,value,value] else {
        throw Failure("Range link revision \(state?.revision ?? -1), links \(links)")
      }
    }
    key(36)
    if trial == "range-node" {
      key(123)
      key(124)
      key(124, .shift)
      key(124, .shift)
      let fast = try openLink()
      fast.insertText("blocked.invalid", replacementRange: fast.selectedRange())
      fast.doCommand(by: #selector(NSResponder.insertNewline(_:)))
      try await settle()
      guard state?.revision == 0, selectedText?.selectedString == "B ",
            selectedText?.textLink?.type == "NODE" else { throw Failure("Layer link revision \(state?.revision ?? -1), selection \(selectedText?.selectedString ?? "-"), type \(selectedText?.textLink?.type ?? "-")") }
      key(124)
      key(123, .shift)
      key(123, .shift)
      let cleared = try openLink()
      cleared.insertText("x", replacementRange: cleared.selectedRange())
      cleared.deleteBackward(nil)
      guard cleared.string.isEmpty, rangeLink?.typed == true, rangeLink?.selection == nil
        else { throw Failure("Expected pending empty field") }
      cleared.doCommand(by: #selector(NSResponder.insertNewline(_:)))
      try await settle()
      guard state?.revision == 0, selectedText?.textLink?.type == "NODE",
            selectedText?.textLink?.value == "Destination" else { throw Failure("Cleared layer link") }
      let field = try openLink()
      guard field.string == "Destination", !field.isEditable, !unlink.isHidden
        else { throw Failure("Layer link field") }
      unlink.performClick(nil)
      try await settle()
      guard state?.revision == 1, selectedText?.textLink == nil else { throw Failure("Remove layer link") }
      history("undo")
      try await settle()
      let links: [String] = try await engine.request(["op": "testLabelLinks", "id": id])
      guard let target = state?.rows.first?.id, links == ["",target,target,"","","",""]
        else { throw Failure("Restore layer link") }
      print("native range link passed")
      return
    }
    key(124)
    for _ in 0..<4 { key(123, .shift) }
    let early = try openLink()
    early.insertText("example.invalid", replacementRange: early.selectedRange())
    early.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    let url = "https://example.invalid"
    try await check(1, url)
    guard selectedText?.selectedString == "test", selectedText?.offset == 3,
          linkField.isHidden, selectedText?.textLink?.value == url else { throw Failure("Lost backward range \(selectedText?.offset ?? -1), focus \(window.firstResponder === self), hidden \(linkField.isHidden), URL \(selectedText?.textLink?.value ?? "-")") }
    let editor = try openLink()
    guard editor.string == url, !unlink.isHidden else { throw Failure("Wrong link target") }
    editor.selectAll(nil)
    editor.insertText("not a link", replacementRange: editor.selectedRange())
    editor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    guard linkField.textColor == .systemRed, linkField.currentEditor() != nil else { throw Failure("Invalid URL") }
    editor.doCommand(by: #selector(NSResponder.insertTab(_:)))
    guard rangeLink != nil, editor.string == "not a link", linkField.textColor == .systemRed
      else { throw Failure("Tab lost invalid range draft") }
    editor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try await check(1, url)
    guard selectedText?.selectedString == "test" else { throw Failure("Escape lost range") }
    let unchanged = try openLink()
    unchanged.doCommand(by: #selector(NSResponder.insertBacktab(_:)))
    try await check(1, url)
    guard selectedText?.selectedString == "test", window.firstResponder === self, rangeLink == nil
      else { throw Failure("Shift Tab switched link scope") }
    _ = try openLink()
    unlink.performClick(nil)
    try await check(2, "")
    history("undo")
    try await check(3, url)
    key(53)
    key(36)
    key(124)
    for _ in 0..<4 { key(123, .shift) }
    let late = try openLink()
    late.insertText("other.invalid", replacementRange: late.selectedRange())
    try await settle()
    guard late.string == "other.invalid" else { throw Failure("Late target replaced URL") }
    window.makeFirstResponder(self)
    try await check(4, "https://other.invalid")
    guard selectedText == nil else { throw Failure("Blur reopened range") }
    key(36)
    key(124)
    try await settle()
    let whole = try openLink()
    whole.insertText("all.invalid", replacementRange: whole.selectedRange())
    whole.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await settle()
    let links: [String] = try await engine.request(["op": "testLabelLinks", "id": id])
    guard state?.revision == 5, links == Array(repeating: "https://all.invalid", count: 7)
      else { throw Failure("Collapsed link revision \(state?.revision ?? -1) links \(links)") }
    history("undo")
    try await check(6, "https://other.invalid")
    key(53)
    key(36)
    key(124)
    for _ in 0..<4 { key(123, .shift) }
    try await settle()
    let untouched = try openLink()
    guard untouched.string == "https://other.invalid", window.makeFirstResponder(self),
          !busy, !measuringLabel, rangeLink == nil, selectedText == nil else {
      throw Failure("Unchanged link blocked canvas press")
    }
    print("native range link passed")
  }

  private func checkTrialFormatLabel() async throws {
    guard let window, let engine, let id = state?.rows.first(where: { $0.name == "Runs" })?.id
      else { throw Failure("No Runs label") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Format focus") }
    @MainActor func check(_ revision: Int, _ expected: [Int]) async throws {
      try await settle()
      let styles: [Int] = try await engine.request(["op": "testLabelStyles", "id": id])
      guard state?.revision == revision, styles == expected else {
        throw Failure("Expected format revision \(revision), got \(state?.revision ?? -1) \(styles)")
      }
    }
    try await check(0, [4,0,0,2,2,2,2])
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
    guard shortcut("b", code: 11), shortcut("i", code: 34), shortcut("u", code: 32)
      else { throw Failure("Formatting keys not handled") }
    try await check(3, Array(repeating: 7, count: 7))
    guard selectedText?.text == "AB test", selectedText?.rects.isEmpty == false
      else { throw Failure("Lost selection after formatting") }
    for (i, flags) in [6, 4].enumerated() {
      history("undo")
      try await check(4 + i, flags == 6 ? Array(repeating: 6, count: 7) : [4,4,4,6,6,6,6])
    }
    history("undo")
    try await check(6, [4,0,0,2,2,2,2])
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
    guard shortcut("u", code: 32, flags: .control) else { throw Failure("Control underline") }
    history("undo")
    try await check(8, [4,0,0,2,2,2,2])
    // Cmd+Z must retain its place even when newer formats arrive.
    guard shortcut("b", code: 11) else { throw Failure("Queue bold") }
    history("undo")
    guard shortcut("i", code: 34) else { throw Failure("Queue italic") }
    try await check(11, [6,2,2,2,2,2,2])
    guard shortcut("u", code: 32) else { throw Failure("Queue underline") }
    history("undo")
    history("undo")
    try await check(14, [4,0,0,2,2,2,2])
    // Use a repeat event so the actual Copy action cannot write.
    let dvorak = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "c", charactersIgnoringModifiers: "c", isARepeat: true, keyCode: 34)!
    guard copyKey(dvorak), labelFormat(dvorak, .command) == nil, performKeyEquivalent(with: dvorak) else { throw Failure("Dvorak Copy") }
    let pan = NSEvent.mouseEvent(with: .otherMouseDown, location: convert(CGPoint(x: 130, y: 130), to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    beginPan(pan, middle: true)
    guard start != nil, shortcut("b", code: 11), !measuringLabel, labelEdits.isEmpty else {
      throw Failure("Stuck formatting during pan")
    }
    finishPan()
    var resumed = false
    afterInspector { resumed = true }
    guard resumed, shortcut("u", code: 32) else { throw Failure("Stuck after pan") }
    try await check(15, [5,1,1,3,3,3,3])
    history("undo")
    try await check(16, [4,0,0,2,2,2,2])
    clearSelectedText()
    openLabel(id, in: state?.activePane ?? 0)
    try await settle()
    guard selectedText?.selectedString == "AB test" else { throw Failure("Missing Dvorak–QWERTY ⌘ selection") }
    let italic = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "i", charactersIgnoringModifiers: "c", isARepeat: false, keyCode: 34)!
    guard !copyKey(italic) else { throw Failure("Dvorak–QWERTY ⌘ Cmd+I routed to Copy instead of Italic") }
    guard performKeyEquivalent(with: italic) else { throw Failure("Dvorak–QWERTY ⌘ Italic not handled") }
    try await check(17, [6,2,2,2,2,2,2])
    print("native Dvorak and Dvorak–QWERTY ⌘ Copy/Italic passed")
    print("native label formatting passed")
  }

  private func checkTrialSelectLabel() async throws {
    guard let window, let row = state?.rows.first(where: { $0.name == "Turn 0" }) else { throw Failure("Turned layer") }
    let menuCopy = NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    guard window.makeFirstResponder(self), state?.selection.isEmpty == true,
          responds(to: menuCopy.action!), !validateMenuItem(menuCopy) else { throw Failure("Copy without selection") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    guard window.makeFirstResponder(self), state?.textTarget == row.id else { throw Failure("Turned selection") }
    @MainActor func key(_ code: UInt16, _ text: String) {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    @MainActor func pixels() throws -> Data {
      let area = project(CGRect(x: 64, y: 91, width: 54, height: 140))
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Missing selection crop") }
      cacheDisplay(in: area, to: rep)
      guard let png = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing selection pixels") }
      return png
    }
    @MainActor func matchesCopy(_ text: String, _ code: UInt16) -> Bool {
      copyKey(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    guard matchesCopy("c", 8), matchesCopy("с", 8), !matchesCopy("x", 8), !matchesCopy("с", 7)
      else { throw Failure("Copy key layout") }
    guard state?.selection == [row.id], validateMenuItem(menuCopy), textCopy() == nil
      else { throw Failure("Layer Copy before text selection") }
    let original = try pixels()
    key(36, "\r")
    key(53, "\u{1b}")
    try await settle()
    guard try pixels() == original, textCopy() == nil else { throw Failure("Late highlight") }
    key(36, "\r")
    try await settle()
    let selected = try pixels()
    guard selected != original, validateMenuItem(menuCopy), textCopy()?.string(forType: .string) == "Turn 0" else {
      throw Failure("Missing native selection or copy")
    }
    try selected.write(to: folder.appendingPathComponent("selected.png"))
    key(53, "\u{1b}")
    guard try pixels() == original, textCopy() == nil, validateMenuItem(menuCopy), state?.selection == [row.id] else { throw Failure("Escape lost layer") }
    key(76, "\r")
    try await settle()
    guard try pixels() == selected, window.makeFirstResponder(xField) else { throw Failure("Keypad selection") }
    guard try pixels() == original, selectedText == nil, state?.revision == 0, state?.dirty == false else {
      throw Failure("Blur did not restore the original")
    }
    print("native label selection passed")
  }

  private func checkTrialCaseInspector() async throws {
    guard let rows = state?.rows, rows.count == 3, caseMenu.isHidden else { throw Failure("Case layers") }
    let id = rows[1].id
    @MainActor func check(_ revision: Int, _ value: String, _ index: Int) async throws {
      try await settle()
      layoutSubtreeIfNeeded()
      guard state?.revision == revision, state?.textTarget == id, state?.textCase == value,
            !caseMenu.isHidden, caseMenu.isEnabled, caseMenu.indexOfSelectedItem == index,
            caseMenu.item(at: 4)?.isEnabled == false, caseMenu.item(at: 5)?.isEnabled == false,
            !caseMenu.frame.intersects(linkField.frame), !caseMenu.frame.intersects(notice.frame)
            else { throw Failure("Case menu at revision \(revision)") }
    }
    apply(["kind": "select", "ids": [id]])
    try await check(0, "ORIGINAL", 0)
    if trial == "p3-swatch" {
      applyTypography("decoration", .choice("UNDERLINE"), id: id)
      try await check(1, "ORIGINAL", 0)
      let paint = DecorationColor(r: 128.0 / 255, g: 64.0 / 255, b: 64.0 / 255, a: 0.5)
      applyTypography("decorationColor", .color(paint), id: id)
      try await check(2, "ORIGINAL", 0)
      guard state?.colorSpace == "display-p3", colorHex.stringValue == "804040",
            !colorSwatch.isHidden, let swatch = colorSwatch.layer?.backgroundColor,
            swatch.colorSpace?.name == CGColorSpace.displayP3, swatch.alpha == 0.5,
            let rgba = swatch.components, rgba.map({ Int(($0 * 255).rounded()) }) == [128, 64, 64, 128]
        else { throw Failure("P3 decoration swatch") }
      print("native P3 decoration swatch passed")
      return
    }
    guard caseMenu.itemTitles == ["Original", "Uppercase", "Lowercase", "Title case", "Small caps", "Forced small caps"]
      else { throw Failure("Case labels") }
    caseMenu.selectItem(at: 1)
    guard caseMenu.sendAction(caseMenu.action, to: caseMenu.target) else { throw Failure("Case action") }
    try await check(1, "UPPER", 1)
    history("undo")
    try await check(2, "ORIGINAL", 0)
    history("redo")
    try await check(3, "UPPER", 1)
    apply(["kind": "select", "ids": [String]()])
    try await settle()
    layoutSubtreeIfNeeded()
    guard caseMenu.isHidden else { throw Failure("Case without a label") }
    print("case inspector passed")
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard let window, window.makeFirstResponder(self), let engine else { throw Failure("Case focus") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    @MainActor func checkRange(_ revision: Int, _ index: Int, _ layer: String) async throws {
      try await settle()
      layoutSubtreeIfNeeded()
      guard state?.revision == revision, state?.textCase == layer, !caseMenu.isHidden,
            linkField.isHidden, caseMenu.isEnabled, !caseMenu.acceptsFirstResponder,
            window.firstResponder === self, caseMenu.indexOfSelectedItem == index,
            selectedText?.selectedString == "test", selectedText?.offset == 3,
            selectedText?.caseStyle?.textCase == cases[index]
        else { throw Failure("Range case at revision \(revision)") }
    }
    try await checkRange(3, 1, "UPPER")
    let inspectorOrigin = inspectorScroll.contentView.bounds.origin
    notice.scrollToVisible(notice.bounds)
    guard notice.superview === inspectorContent, !notice.isSelectable, !notice.stringValue.isEmpty,
          notice.accessibilityValue() == notice.stringValue else { throw Failure("Inspector notice") }
    for inset: CGFloat in [8, notice.bounds.height - 10] {
      let y = notice.isFlipped ? inset : notice.bounds.height - inset
      let point = notice.convert(CGPoint(x: 8, y: y), to: nil)
      let boardPoint = convert(point, from: nil)
      guard inspectorScroll.frame.contains(boardPoint),
            let target = hitTest(convert(boardPoint, to: superview))
        else { throw Failure("Inspector notice hit") }
      let click = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [],
        timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      target.mouseDown(with: click)
      try await checkRange(3, 1, "UPPER")
    }
    inspectorScroll.contentView.scroll(to: inspectorOrigin)
    inspectorScroll.reflectScrolledClipView(inspectorScroll.contentView)
    caseMenu.selectItem(at: 2)
    _ = caseMenu.sendAction(caseMenu.action, to: caseMenu.target)
    try await checkRange(4, 2, "UPPER")
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    try await settle()
    guard selectedText?.caret != nil, caseMenu.indexOfSelectedItem == 1 else { throw Failure("Caret case") }
    caseMenu.selectItem(at: 3)
    _ = caseMenu.sendAction(caseMenu.action, to: caseMenu.target)
    try await settle()
    guard state?.revision == 5, state?.textCase == "TITLE", selectedText?.caret != nil,
          caseMenu.indexOfSelectedItem == 3 else { throw Failure("Caret case change") }
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(5, 2, "TITLE")
    print("range case passed")
    let line = decorationButtons[0], strike = decorationButtons[1]
    guard underlineMenu.isHidden, skipInk.isHidden, line.toolTip == "Underline", strike.toolTip == "Strikethrough",
          !line.isHidden, !strike.isHidden, line.image != nil, strike.image != nil,
          line.symbolConfiguration == nil, strike.symbolConfiguration == nil,
          !line.acceptsFirstResponder, !strike.frame.intersects(notice.frame)
      else { throw Failure("Decoration controls") }
    @MainActor func appearanceOfButton(_ button: NSButton) throws -> Data {
      guard let bitmap = button.bitmapImageRepForCachingDisplay(in: button.bounds)
        else { throw Failure("Button bitmap") }
      button.cacheDisplay(in: button.bounds, to: bitmap)
      guard let png = bitmap.representation(using: .png, properties: [:])
        else { throw Failure("Button capture") }
      return png
    }
    let plainStrike = try appearanceOfButton(strike), plainLine = try appearanceOfButton(line)
    strike.performClick(nil)
    try await checkRange(6, 2, "TITLE")
    guard try appearanceOfButton(strike) != plainStrike, strike.state == .on, line.state == .off, state?.textDecoration == "NONE",
          strike.symbolConfiguration != nil, line.symbolConfiguration == nil,
          selectedText?.caseStyle?.textDecoration == "STRIKETHROUGH" else { throw Failure("Range strike") }
    line.performClick(nil)
    try await checkRange(7, 2, "TITLE")
    guard try appearanceOfButton(line) != plainLine, line.state == .on, strike.state == .off else { throw Failure("Range underline") }
    guard line.symbolConfiguration != nil, strike.symbolConfiguration == nil else { throw Failure("Range decoration symbol") }
    guard !underlineMenu.isHidden, !skipInk.isHidden, !skipInk.acceptsFirstResponder,
          !underlineMenu.acceptsFirstResponder, !skipInk.frame.intersects(notice.frame),
          underlineMenu.itemTitles == ["Solid", "Dotted", "Wavy"], skipInk.title == "Skip ink",
          underlineLabel.frame.width == 172, underlineMenu.frame.width == 172,
          underlineLabel.frame.maxY <= underlineMenu.frame.minY,
          underlineMenu.indexOfSelectedItem == 0, skipInk.state == .on else { throw Failure("Underline options") }
    let underlineLabels = [underlineLabel.stringValue] + underlineMenu.itemTitles + [skipInk.title]
    configureUnderline(Array(underlineLabels.dropLast()) + ["Обходить выносные элементы"])
    layoutSubtreeIfNeeded()
    guard skipInk.frame.height > 22, skipInk.frame.maxY < colorLabel.frame.minY,
          skipInk.toolTip == skipInk.title, skipInk.accessibilityLabel() == skipInk.title
      else { throw Failure("Wrapped Skip ink") }
    configureUnderline(underlineLabels)
    layoutSubtreeIfNeeded()
    underlineMenu.selectItem(at: 2)
    _ = underlineMenu.sendAction(underlineMenu.action, to: underlineMenu.target)
    try await checkRange(8, 2, "TITLE")
    skipInk.performClick(nil)
    try await checkRange(9, 2, "TITLE")
    guard selectedText?.caseStyle?.textDecorationStyle == "WAVY", underlineMenu.indexOfSelectedItem == 2,
          underlineMenu.toolTip == underlineMenu.titleOfSelectedItem,
          selectedText?.caseStyle?.textDecorationSkipInk == false, skipInk.state == .off,
          state?.textDecorationStyle == "SOLID", state?.textDecorationSkipInk == true
      else { throw Failure("Range underline settings") }
    clearSelectedText()
    layoutSubtreeIfNeeded()
    guard line.state == .off, skipInk.isHidden, underlineMenu.isHidden else { throw Failure("Layer decoration") }
    strike.performClick(nil)
    try await settle()
    guard state?.revision == 10, state?.textDecoration == "STRIKETHROUGH", strike.state == .on
      else { throw Failure("Layer strike") }
    history("undo")
    try await settle()
    guard state?.revision == 11, state?.textDecoration == "NONE", strike.state == .off
      else { throw Failure("Undo layer decoration") }
    guard strike.symbolConfiguration == nil else { throw Failure("Undo decoration symbol") }
    print("native decorations passed")
    line.performClick(nil)
    try await check(12, "TITLE", 3)
    guard !underlineMenu.isHidden, !skipInk.isHidden, skipInk.state == .on else { throw Failure("Layer settings") }
    underlineMenu.selectItem(at: 1)
    _ = underlineMenu.sendAction(underlineMenu.action, to: underlineMenu.target)
    skipInk.performClick(nil)
    try await check(14, "TITLE", 3)
    guard state?.textDecorationStyle == "DOTTED", state?.textDecorationSkipInk == false,
          underlineMenu.indexOfSelectedItem == 1, skipInk.state == .off else { throw Failure("Layer dotted") }
    history("undo")
    try await check(15, "TITLE", 3)
    guard state?.textDecorationStyle == "DOTTED", state?.textDecorationSkipInk == true,
          skipInk.state == .on else { throw Failure("Undo skip ink") }
    print("native underline options passed")
    @MainActor func chooseLength(_ index: Int, _ mode: Int) {
      let menu = lengthModes[index]
      menu.selectItem(at: mode)
      _ = menu.sendAction(menu.action, to: menu.target)
    }
    guard lengthModes.allSatisfy({ !$0.isHidden && $0.itemTitles == ["Auto", "Fixed"] &&
            $0.indexOfSelectedItem == 0 && !$0.frame.intersects(skipInk.frame) })
      else { throw Failure("Length modes") }
    chooseLength(0, 1)
    chooseLength(1, 1)
    try await check(17, "TITLE", 3)
    guard state?.textDecorationThickness == 2.19, state?.textUnderlineOffset == 6.53,
          lengthModes.allSatisfy({ $0.indexOfSelectedItem == 1 })
      else { throw Failure("Fixed lengths") }
    guard window.makeFirstResponder(self) else { throw Failure("Length focus") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(17, 2, "TITLE")
    chooseLength(0, 0)
    try await checkRange(18, 2, "TITLE")
    guard lengthModes[0].indexOfSelectedItem == 0, lengthModes[1].indexOfSelectedItem == 1,
          !lengthModes[0].acceptsFirstResponder, selectedText?.caseStyle?.textDecorationThickness == nil,
          selectedText?.caseStyle?.textUnderlineOffset == 6.53, state?.textDecorationThickness == 2.19
      else { throw Failure("Range Auto over fixed") }
    clearSelectedText()
    try await check(18, "TITLE", 3)
    guard lengthModes[0].indexOfSelectedItem == 1 else { throw Failure("Restored layer mode") }
    chooseLength(1, 0)
    try await check(19, "TITLE", 3)
    guard state?.textUnderlineOffset == nil, lengthModes[1].indexOfSelectedItem == 0
      else { throw Failure("Automatic offset") }
    history("undo")
    try await check(20, "TITLE", 3)
    guard state?.textUnderlineOffset == 6.53, lengthModes[1].indexOfSelectedItem == 1
      else { throw Failure("Undo offset") }
    print("native underline lengths passed")
    @MainActor func typeLength(_ i: Int, _ text: String, cancel: Bool = false, step: Bool = false) throws {
      let field = lengthFields[i]
      field.selectText(nil)
      guard !field.isHidden, field.isEnabled, !field.frame.intersects(lengthModes[i].frame),
            let editor = field.currentEditor() as? NSTextView else { throw Failure("Length editor") }
      editor.insertText(text, replacementRange: editor.selectedRange())
      if step { editor.doCommand(by: #selector(NSResponder.moveUp(_:))) }
      editor.doCommand(by: cancel ? #selector(NSResponder.cancelOperation(_:)) : #selector(NSResponder.insertNewline(_:)))
    }
    try typeLength(0, "3 + 4")
    try await check(21, "TITLE", 3)
    guard state?.textDecorationThickness == 7 else { throw Failure("Length expression") }
    try typeLength(0, "/2", step: true)
    try await check(22, "TITLE", 3)
    guard state?.textDecorationThickness == 4 else { throw Failure("Relative step") }
    try typeLength(1, "1/0")
    try typeLength(0, "9", cancel: true)
    try await check(22, "TITLE", 3)
    try typeLength(1, "-3.5")
    try await check(23, "TITLE", 3)
    guard state?.textUnderlineOffset == -3.5 else { throw Failure("Signed offset") }
    history("undo")
    try await check(24, "TITLE", 3)
    guard state?.textUnderlineOffset == 6.53 else { throw Failure("Undo typed offset") }
    try typeLength(0, "10")
    try typeLength(0, "/2")
    try await check(26, "TITLE", 3)
    guard state?.textDecorationThickness == 5 else { throw Failure("Queued relative length") }
    lengthFields[0].selectText(nil)
    guard let number = lengthFields[0].currentEditor() as? NSTextView else { throw Failure("Arrow focus") }
    @MainActor func arrow(_ flags: NSEvent.ModifierFlags, _ up: Bool, _ expected: Double, in field: NSTextView? = nil) throws {
      let editor = field ?? number
      let key = up ? "\u{f700}" : "\u{f701}"
      guard let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags.union([.numericPad, .function]),
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
        characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: up ? 126 : 125)
        else { throw Failure("Arrow event") }
      editor.keyDown(with: event)
      guard Double(editor.string) == expected else { throw Failure("Arrow expected \(expected), got \(editor.string)") }
    }
    try arrow(.shift, true, 10)
    try arrow(.option, false, 9.95)
    try arrow([.shift, .option], true, 10.45)
    number.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await check(27, "TITLE", 3)
    guard state?.textDecorationThickness == 10.45 else { throw Failure("Modified arrow commit") }
    lengthFields[0].selectText(nil)
    guard let stale = lengthFields[0].currentEditor() as? NSTextView else { throw Failure("Mode focus") }
    stale.insertText("9", replacementRange: stale.selectedRange())
    chooseLength(0, 0)
    try await check(28, "TITLE", 3)
    guard state?.textDecorationThickness == nil, lengthFields[0].currentEditor() == nil,
          lengthModes[0].indexOfSelectedItem == 0 else { throw Failure("Auto after draft") }
    let responder = window.firstResponder.map { String(describing: Swift.type(of: $0)) } ?? "nil"
    print("native layer length mode after abort: firstResponder=\(responder)")
    guard window.firstResponder === self else { throw Failure("Length mode did not return focus to the board") }
    guard let undo = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
      characters: "z", charactersIgnoringModifiers: "z", isARepeat: false, keyCode: 6),
      window.performKeyEquivalent(with: undo) else { throw Failure("Length mode Cmd+Z") }
    try await check(29, "TITLE", 3)
    guard state?.textDecorationThickness == 10.45 else { throw Failure("Undo explicit Auto") }
    print("native layer length mode Cmd+Z restored 10.45")
    print("native typed lengths passed")
    guard window.makeFirstResponder(self) else { throw Failure("Range length focus") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(29, 2, "TITLE")
    try typeLength(0, "9", cancel: true)
    try await checkRange(29, 2, "TITLE")
    try typeLength(0, "*2")
    try await checkRange(30, 2, "TITLE")
    guard selectedText?.caseStyle?.textDecorationThickness == 20.9, state?.textDecorationThickness == 10.45
      else { throw Failure("Range thickness") }
    try typeLength(1, "-2")
    try await checkRange(31, 2, "TITLE")
    guard selectedText?.caseStyle?.textUnderlineOffset == -2, state?.textUnderlineOffset == 6.53
      else { throw Failure("Range offset") }
    clearSelectedText()
    history("undo")
    try await check(32, "TITLE", 3)
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(32, 2, "TITLE")
    guard selectedText?.caseStyle?.textUnderlineOffset == 6.53,
          selectedText?.caseStyle?.textDecorationThickness == 20.9 else { throw Failure("Range Undo") }
    let thickness = lengthFields[0]
    thickness.selectText(nil)
    guard thickness.currentEditor()?.string == "20.9", styleRange != nil else { throw Failure("Range thickness blur setup") }
    guard window.makeFirstResponder(self) else { throw Failure("Range thickness blur focus") }
    await withCheckedContinuation { continuation in
      DispatchQueue.main.async { continuation.resume() }
    }
    print("native range thickness after blur: editor=\(thickness.currentEditor() != nil) range=\(lengthModes[0].keepsSelection) mode=\(lengthModes[0].titleOfSelectedItem ?? "?") number=\(thickness.stringValue) layer=10.45")
    guard state?.revision == 32, state?.textDecorationThickness == 10.45, selectedText == nil,
          styleRange == nil, thickness.currentEditor() == nil, !lengthModes[0].keepsSelection,
          lengthModes[0].indexOfSelectedItem == 1, thickness.stringValue == "10.45" else {
      throw Failure("Range thickness did not restore the layer number after blur")
    }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(32, 2, "TITLE")
    lengthFields[0].selectText(nil)
    guard let draft = lengthFields[0].currentEditor() as? NSTextView else { throw Failure("Range draft") }
    draft.insertText("8", replacementRange: draft.selectedRange())
    chooseLength(0, 0)
    try await checkRange(33, 2, "TITLE")
    guard selectedText?.caseStyle?.textDecorationThickness == nil, state?.textDecorationThickness == 10.45
      else { throw Failure("Range draft superseded by Auto") }
    print("native typed range lengths passed")
    @MainActor func previewThickness(_ range: Bool) async throws {
      let original = pictures[id]?.0.tiffRepresentation
      lengthFields[0].selectText(nil)
      guard let editor = lengthFields[0].currentEditor() as? NSTextView, original != nil
        else { throw Failure("Preview focus") }
      editor.insertText("12", replacementRange: editor.selectedRange())
      editor.selectAll(nil)
      editor.insertText("18", replacementRange: editor.selectedRange())
      for _ in 0..<150 where drawingDecoration || nextDecorationPreview != nil {
        try await Task.sleep(for: .milliseconds(10))
      }
      guard decorationPicture?.id == id, let preview = picture(id)?.0.tiffRepresentation, preview != original,
            pictures[id]?.0.tiffRepresentation == original, state?.revision == 33,
            (styleRange != nil) == range else { throw Failure("Length draft pixels range=\(range)") }
      editor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
      guard decorationPicture == nil, picture(id)?.0.tiffRepresentation == original,
            state?.revision == 33 else { throw Failure("Cancel thickness draft") }
    }
    try await previewThickness(true)
    try await checkRange(33, 2, "TITLE")
    clearSelectedText()
    try await previewThickness(false)
    try typeLength(0, "15")
    try await check(34, "TITLE", 3)
    guard state?.textDecorationThickness == 15, decorationPicture == nil else { throw Failure("Preview commit") }
    history("undo")
    try await check(35, "TITLE", 3)
    guard state?.textDecorationThickness == 10.45 else { throw Failure("Undo preview commit") }
    print("native length previews passed")
    @MainActor func dragEscape(_ type: NSEvent.EventType, repeating: Bool = false) -> NSEvent {
      NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
        characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: repeating, keyCode: 53)!
    }
    @MainActor func dragField(_ field: StyleField, _ dx: CGFloat, cancel: Bool = false,
                              afterEscape: (() throws -> Void)? = nil) throws {
      let origin = field.convert(CGPoint(x: field.bounds.midX, y: field.bounds.midY), to: nil)
      @MainActor func pointer(_ type: NSEvent.EventType, _ delta: CGFloat) -> NSEvent {
        NSEvent.mouseEvent(with: type, location: CGPoint(x: origin.x + delta, y: origin.y), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      }
      @MainActor func route(_ type: NSEvent.EventType, _ delta: CGFloat) throws {
        let event = pointer(type, delta)
        // A hidden probe window need not deliver clicks. Reproduce
        // AppKit's focus decision before dispatch to the field.
        let mask = NSEvent.EventTypeMask(rawValue: 1 << type.rawValue)
        NSApp.postEvent(event, atStart: true)
        guard let routed = NSApp.nextEvent(matching: mask, until: Date(timeIntervalSinceNow: 0.1),
                                            inMode: .default, dequeue: true),
              NSApp.currentEvent?.type == type else { throw Failure("Drag event routing") }
        switch type {
        case .leftMouseDown:
          guard !field.acceptsFirstResponder else { throw Failure("Field stole press before drag") }
          field.mouseDown(with: routed)
        case .leftMouseDragged: field.mouseDragged(with: routed)
        default: field.mouseUp(with: routed)
        }
      }
      try route(.leftMouseDown, 0)
      guard let editor = field.currentEditor() as? NSTextView else { throw Failure("Drag focus") }
      try route(.leftMouseDragged, 2)
      guard changedLength == nil, changedColor == nil else { throw Failure("Drag threshold") }
      try route(.leftMouseDragged, dx + 2)
      guard changedLength === field || changedColor === field else { throw Failure("Drag start") }
      if let afterEscape {
        editor.keyDown(with: dragEscape(.keyDown))
        try afterEscape()
      } else if cancel { editor.doCommand(by: #selector(NSResponder.cancelOperation(_:))) }
      try route(.leftMouseUp, dx + 2)
    }
    try dragField(lengthFields[0], 12, cancel: true)
    try await check(35, "TITLE", 3)
    try dragField(lengthFields[0], 12)
    try await check(36, "TITLE", 3)
    guard state?.textDecorationThickness == 16.45 else { throw Failure("Layer drag") }
    history("undo")
    try await check(37, "TITLE", 3)
    guard state?.textDecorationThickness == 10.45 else { throw Failure("Undo drag") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(37, 2, "TITLE")
    try dragField(lengthFields[1], -20)
    try await checkRange(38, 2, "TITLE")
    guard selectedText?.caseStyle?.textUnderlineOffset == -3.47, state?.textUnderlineOffset == 6.53
      else { throw Failure("Range offset drag") }
    for release in [true, false] {
      try dragField(lengthFields[1], -20, afterEscape: { [self] in
        guard window.firstResponder === self, selectedText?.selectedString == "test", changedLength == nil,
              decorationPicture == nil else { throw Failure("Range drag cancellation") }
        print("native range drag Escape: responder=Board range=\(selectedText?.selectedString ?? "nil")")
        keyDown(with: dragEscape(.keyDown, repeating: true))
        print("native range drag Escape repeat: range=\(selectedText?.selectedString ?? "nil")")
        guard selectedText?.selectedString == "test" else { throw Failure("Held Escape cleared the restored range") }
        if release { keyUp(with: dragEscape(.keyUp)) }
        keyDown(with: dragEscape(.keyDown))
        guard selectedText == nil else { throw Failure("Fresh Escape did not clear the range") }
        print("native fresh Escape after range drag: keyUp=\(release) range=nil")
      })
      openLabel(id, in: state?.activePane ?? 0)
      requestLabelSelection(id, engine: engine, edit: .move("right", false))
      for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
      try await checkRange(38, 2, "TITLE")
      guard selectedText?.caseStyle?.textUnderlineOffset == -3.47 else { throw Failure("Cancelled range drag changed offset") }
    }
    print("native length drags passed")
    guard !colorToggle.isHidden, !colorToggle.acceptsFirstResponder, colorToggle.title == "+",
          colorSwatch.isHidden, !colorToggle.frame.intersects(notice.frame),
          !colorLabel.frame.intersects(skipInk.frame) else { throw Failure("Range color controls") }
    colorToggle.performClick(nil)
    try await checkRange(39, 2, "TITLE")
    guard selectedText?.caseStyle?.decorationColor?.a == 1, state?.decorationColor == nil,
          colorHex.stringValue == "000000", !colorSwatch.isHidden else { throw Failure("Range color") }
    clearSelectedText()
    try await check(39, "TITLE", 3)
    colorToggle.performClick(nil)
    try await check(40, "TITLE", 3)
    guard state?.decorationColor?.a == 1, colorToggle.title == "−" else { throw Failure("Layer color") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(40, 2, "TITLE")
    colorToggle.performClick(nil)
    try await checkRange(41, 2, "TITLE")
    guard selectedText?.caseStyle?.decorationColor == nil, state?.decorationColor != nil,
          colorToggle.title == "+", colorSwatch.isHidden else { throw Failure("Range inheritance") }
    clearSelectedText()
    try await check(41, "TITLE", 3)
    for _ in 0..<2 { _ = colorToggle.sendAction(colorToggle.action, to: colorToggle.target) }
    try await check(43, "TITLE", 3)
    guard state?.decorationColor != nil else { throw Failure("Queued color") }
    history("undo")
    try await check(44, "TITLE", 3)
    guard state?.decorationColor == nil else { throw Failure("Undo color") }
    print("native decoration colors passed")
    @MainActor func enterHex(_ text: String, cancel: Bool = false) throws {
      colorHex.selectText(nil)
      guard !colorHex.isHidden, colorHex.isEnabled, !colorHex.frame.intersects(colorToggle.frame),
            let editor = colorHex.currentEditor() as? NSTextView else { throw Failure("Color editor") }
      editor.insertText(text, replacementRange: editor.selectedRange())
      editor.doCommand(by: cancel ? #selector(NSResponder.cancelOperation(_:)) : #selector(NSResponder.insertNewline(_:)))
    }
    colorToggle.performClick(nil)
    try await check(45, "TITLE", 3)
    try enterHex("ff0000")
    try await check(46, "TITLE", 3)
    guard colorHex.stringValue == "FF0000", state?.decorationColor?.r == 1,
          colorSwatch.layer?.backgroundColor?.colorSpace?.name == CGColorSpace.sRGB else { throw Failure("Layer red") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    let press = NSEvent.mouseEvent(with: .leftMouseDown,
      location: colorHex.convert(CGPoint(x: 8, y: 8), to: nil), modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    guard measuringLabel, !colorHex.isEnabled else { throw Failure("Hex enabled during range measurement") }
    colorHex.mouseDown(with: press)
    guard colorHex.currentEditor() == nil, window.firstResponder === self else { throw Failure("Hex took pending range") }
    let requesting = requestingText
    let inspectorPoint = convert(CGPoint(x: inspectorScroll.frame.midX, y: inspectorScroll.frame.midY), to: nil)
    for count in 1...2 {
      let click = NSEvent.mouseEvent(with: .leftMouseDown, location: inspectorPoint, modifierFlags: [],
        timestamp: press.timestamp, windowNumber: window.windowNumber, context: nil,
        eventNumber: count, clickCount: count, pressure: 1)!
      for control in [alignButtons[0], boxMenus[0]] as [NSControl] {
        guard !control.isEnabled else { throw Failure("Inspector enabled during measurement") }
        control.mouseDown(with: click)
      }
      mouseDown(with: click)
      guard requestingText == requesting, window.firstResponder === self
        else { throw Failure("Inspector press took pending range") }
    }
    try await checkRange(46, 2, "TITLE")
    print("native pending hex press ignored")
    try enterHex("0f0", cancel: true)
    try await checkRange(46, 2, "TITLE")
    guard colorHex.stringValue == "FF0000" else { throw Failure("Cancel color") }
    try enterHex("00f")
    try await checkRange(47, 2, "TITLE")
    guard colorHex.stringValue == "0000FF", selectedText?.caseStyle?.decorationColor?.b == 1,
          state?.decorationColor?.b == 0 else { throw Failure("Range blue") }
    clearSelectedText()
    history("undo")
    try await check(48, "TITLE", 3)
    guard colorHex.stringValue == "FF0000" else { throw Failure("Undo blue") }
    print("native decoration hex passed")
    @MainActor func enterChannel(_ i: Int, _ text: String, cancel: Bool = false) throws {
      let field = channels[i]
      guard !field.isHidden, field.isEnabled, !field.frame.intersects(notice.frame)
        else { throw Failure("Channel layout") }
      field.selectText(nil)
      guard let editor = field.currentEditor() as? NSTextView else { throw Failure("Channel focus") }
      editor.insertText(text, replacementRange: editor.selectedRange())
      editor.doCommand(by: cancel ? #selector(NSResponder.cancelOperation(_:)) : #selector(NSResponder.insertNewline(_:)))
    }
    colorSwatch.performClick(nil)
    layoutSubtreeIfNeeded()
    guard channels.map({ $0.stringValue }) == ["255", "0", "0", "100"],
          channels[2].toolTip == "Blue" else { throw Failure("Channel values") }
    let savedSize = inspectorScroll.frame.size
    for height: CGFloat in [480, 582, 600, 740, 768] {
      inspectorScroll.setFrameSize(NSSize(width: savedSize.width, height: height - inspectorScroll.frame.minY))
      for channel in channels {
        channel.scrollToVisible(channel.bounds)
        guard inspectorContent.visibleRect.contains(channel.frame) else { throw Failure("Channel scroll reach") }
      }
      fontFamilyMenu.scrollToVisible(fontFamilyMenu.bounds)
      guard inspectorContent.visibleRect.contains(fontFamilyMenu.frame) else { throw Failure("Family scroll reach") }
      guard window.makeFirstResponder(channels[2]), let blueEditor = channels[2].currentEditor()
        else { throw Failure("Channel focus") }
      blueEditor.doCommand(by: #selector(NSResponder.insertTab(_:)))
      guard let alphaEditor = channels[3].currentEditor(), inspectorContent.visibleRect.contains(channels[3].frame)
        else { throw Failure("Channel Tab reveal") }
      alphaEditor.doCommand(by: #selector(NSResponder.insertBacktab(_:)))
      guard channels[2].currentEditor() != nil, inspectorContent.visibleRect.contains(channels[2].frame),
            window.makeFirstResponder(self) else { throw Failure("Channel Backtab reveal") }
    }
    inspectorScroll.setFrameSize(savedSize)
    print("native inspector scroll passed")
    try enterChannel(3, "25*2")
    try await check(49, "TITLE", 3)
    guard state?.decorationColor?.a == 0.5, colorHex.stringValue == "FF0000" else { throw Failure("Layer opacity") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(49, 2, "TITLE")
    if channels[0].isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
    try enterChannel(1, "67", cancel: true)
    try await checkRange(49, 2, "TITLE")
    guard channels[1].stringValue == "0" else { throw Failure("Channel cancel") }
    try enterChannel(2, "300")
    try await checkRange(50, 2, "TITLE")
    guard colorHex.stringValue == "FF00FF", selectedText?.caseStyle?.decorationColor?.a == 0.5,
          state?.decorationColor?.b == 0 else { throw Failure("Range magenta") }
    clearSelectedText()
    history("undo")
    try await check(51, "TITLE", 3)
    guard colorHex.stringValue == "FF0000", channels[3].stringValue == "50" else { throw Failure("Undo magenta") }
    channels[3].selectText(nil)
    guard let alpha = channels[3].currentEditor() as? NSTextView else { throw Failure("Alpha editor") }
    alpha.insertText("25%", replacementRange: alpha.selectedRange())
    try arrow(.shift, true, 35, in: alpha)
    try arrow(.option, false, 34.9, in: alpha)
    try arrow([], true, 35.9, in: alpha)
    guard let manager = alpha.layoutManager, let container = alpha.textContainer,
          channels[3].cell?.isScrollable == true else { throw Failure("Channel scroll") }
    manager.ensureLayout(for: container)
    var lines = 0
    manager.enumerateLineFragments(forGlyphRange: NSRange(location: 0, length: manager.numberOfGlyphs)) {
      _, _, _, _, _ in lines += 1
    }
    guard lines == 1 else { throw Failure("Wrapped alpha step") }
    print("native single line alpha passed")
    alpha.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await check(52, "TITLE", 3)
    guard abs((state?.decorationColor?.a ?? 0) - 0.359) < 0.00001 else { throw Failure("Alpha steps") }
    print("native decoration channels passed")
    @MainActor func previewPaintField(_ field: NSTextField, _ range: Bool) async throws {
      let original = pictures[id]?.0.tiffRepresentation
      field.selectText(nil)
      guard let editor = field.currentEditor() as? NSTextView, original != nil
        else { throw Failure("Preview focus") }
      editor.insertText("33", replacementRange: editor.selectedRange())
      editor.selectAll(nil)
      editor.insertText(range ? "255" : "00FF00", replacementRange: editor.selectedRange())
      for _ in 0..<150 where drawingDecoration || nextDecorationPreview != nil {
        try await Task.sleep(for: .milliseconds(10))
      }
      guard decorationPicture?.id == id, let preview = picture(id)?.0.tiffRepresentation, preview != original,
            pictures[id]?.0.tiffRepresentation == original, state?.revision == 52,
            (styleRange != nil) == range else { throw Failure("Paint draft pixels range=\(range)") }
      if field === colorHex {
        for invalid in ["", "0", "00", "00FF0"] {
          editor.selectAll(nil)
          if invalid.isEmpty { editor.deleteBackward(nil) }
          else { editor.insertText(invalid, replacementRange: editor.selectedRange()) }
          for _ in 0..<150 where drawingDecoration || nextDecorationPreview != nil {
            try await Task.sleep(for: .milliseconds(10))
          }
          guard editor.string == invalid, !drawingDecoration, nextDecorationPreview == nil,
                decorationPicture?.id == id, picture(id)?.0.tiffRepresentation == preview,
                pictures[id]?.0.tiffRepresentation == original, state?.revision == 52
            else { throw Failure("Invalid hex replaced valid preview: \(invalid)") }
        }
        print("native partial hex preview passed")
      }
      editor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
      guard decorationPicture == nil, picture(id)?.0.tiffRepresentation == original,
            state?.revision == 52 else { throw Failure("Cancel paint draft") }
    }
    try await previewPaintField(colorHex, false)
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(52, 2, "TITLE")
    if channels[1].isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
    try await previewPaintField(channels[1], true)
    try await checkRange(52, 2, "TITLE")
    print("native decoration draft pixels passed")
    clearSelectedText()
    try await check(52, "TITLE", 3)
    try enterChannel(3, "0")
    try await check(53, "TITLE", 3)
    colorSwatch.performClick(nil)
    layoutSubtreeIfNeeded()
    guard channels[3].isHidden, !colorSwatch.isHidden, colorSwatch.isEnabled,
          let layer = colorSwatch.layer, layer.backgroundColor?.alpha == 0, layer.borderWidth > 0,
          let border = layer.borderColor, border.alpha > 0 else { throw Failure("Transparent swatch") }
    colorSwatch.performClick(nil)
    layoutSubtreeIfNeeded()
    try enterChannel(3, "50")
    try await check(54, "TITLE", 3)
    guard state?.decorationColor?.a == 0.5 else { throw Failure("Restore opacity") }
    print("native transparent swatch passed")
    try dragField(channels[3], 70, cancel: true)
    try await check(54, "TITLE", 3)
    guard state?.decorationColor?.a == 0.5 else { throw Failure("Canceled alpha drag") }
    try dragField(channels[3], 70)
    try await check(55, "TITLE", 3)
    guard state?.decorationColor?.a == 1 else { throw Failure("Clamped alpha drag") }
    history("undo")
    try await check(56, "TITLE", 3)
    guard state?.decorationColor?.a == 0.5 else { throw Failure("Undo alpha drag") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(56, 2, "TITLE")
    if channels[1].isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
    try dragField(channels[1], 16)
    try await checkRange(57, 2, "TITLE")
    guard colorHex.stringValue == "FF1000", state?.decorationColor?.g == 0,
          selectedText?.caseStyle?.decorationColor?.a == 0.5 else { throw Failure("Range green drag") }
    print("native decoration channel drags passed")
    clearSelectedText()
    history("undo")
    try await check(58, "TITLE", 3)
    @MainActor func chooseFormat(_ index: Int, _ expected: [String], _ label: String) throws {
      if channelMenu.isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
      channelMenu.selectItem(at: index)
      guard channelMenu.isEnabled, !channelMenu.isHidden,
            channelMenu.sendAction(channelMenu.action, to: channelMenu.target),
            channels.map({ $0.stringValue }) == expected, channels[2].toolTip == label,
            !channelMenu.frame.intersects(channelLabels[0].frame) else { throw Failure("Format \(index)") }
    }
    try chooseFormat(1, ["0", "100", "50", "50"], "Lightness")
    try enterChannel(0, "180")
    try await check(59, "TITLE", 3)
    guard colorHex.stringValue == "00FFFF" else { throw Failure("HSL cyan") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(59, 2, "TITLE")
    try chooseFormat(2, ["180", "100", "100", "50"], "Brightness")
    try enterChannel(2, "50", cancel: true)
    try await checkRange(59, 2, "TITLE")
    try enterChannel(2, "50")
    try await checkRange(60, 2, "TITLE")
    try chooseFormat(0, ["0", "128", "128", "50"], "Blue")
    guard colorHex.stringValue == "008080" else { throw Failure("HSB hex " + colorHex.stringValue) }
    guard let layerPaint = state?.decorationColor, abs(layerPaint.g - 1) < 0.000001,
          abs(layerPaint.b - 1) < 0.000001 else { throw Failure("HSB changed layer \(String(describing: state?.decorationColor))") }
    guard selectedText?.caseStyle?.decorationColor?.a == 0.5 else { throw Failure("HSB opacity") }
    print("native decoration formats passed")
    guard !sampleButton.isHidden, sampleButton.isEnabled, sampleButton.image != nil,
          sampleButton.toolTip == "Pick a color from the canvas" else { throw Failure("Sample control") }
    sampleButton.performClick(nil)
    guard sampleToken != nil else { throw Failure("Sample activation") }
    cancelOperation(nil)
    try await checkRange(60, 2, "TITLE")
    guard sampleToken == nil else { throw Failure("Cancel sample") }
    @MainActor func sampleWhite() async throws {
      sampleButton.performClick(nil)
      let pane = panes.isEmpty ? singlePane : panes[state?.activePane ?? 0]
      let point = CGPoint(x: pane.origin.x + 80 * pane.scale, y: pane.origin.y + 90 * pane.scale)
      guard let event = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
        modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil,
        eventNumber: 0, clickCount: 1, pressure: 1) else { throw Failure("Sample event") }
      mouseDown(with: event)
      for _ in 0..<200 where samplingPoint { try await Task.sleep(nanoseconds: 10_000_000) }
      guard sampleToken == nil else { throw Failure("Sample timeout") }
    }
    try await sampleWhite()
    try await checkRange(61, 2, "TITLE")
    guard colorHex.stringValue == "FFFFFF", selectedText?.caseStyle?.decorationColor?.a == 0.5,
          state?.decorationColor?.r == 0 else { throw Failure("Sample range") }
    clearSelectedText()
    try await check(61, "TITLE", 3)
    if sampleButton.isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
    try await sampleWhite()
    try await check(62, "TITLE", 3)
    guard colorHex.stringValue == "FFFFFF", state?.decorationColor?.a == 0.5 else { throw Failure("Sample layer") }
    history("undo")
    try await check(63, "TITLE", 3)
    guard colorHex.stringValue == "00FFFF" else { throw Failure("Undo sample") }
    print("native decoration sample passed")
    let panOrigin = singlePane.origin
    @MainActor func middle(_ type: NSEvent.EventType, _ dx: CGFloat) -> NSEvent {
      let point = CGPoint(x: singlePane.bounds.midX + dx, y: singlePane.bounds.midY)
      let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      let mouse = event.cgEvent!
      mouse.setIntegerValueField(.mouseEventButtonNumber, value: 2)
      return NSEvent(cgEvent: mouse)!
    }
    for dx: CGFloat in [0, 32] {
      if sampleButton.isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
      sampleButton.performClick(nil)
      guard sampleToken != nil else { throw Failure("Missing armed sample") }
      otherMouseDown(with: middle(.otherMouseDown, 0))
      guard panDrag != nil else { throw Failure("Middle press") }
      if dx != 0 { otherMouseDragged(with: middle(.otherMouseDragged, dx)) }
      otherMouseUp(with: middle(.otherMouseUp, dx))
      try await check(63, "TITLE", 3)
      guard sampleToken == nil, start == nil, panDrag == nil, wheelSteps.isEmpty,
            abs(singlePane.origin.x - panOrigin.x - dx) < 0.01 else { throw Failure("Stuck pan while sampling") }
    }
    print("native sampling pan passed")
    try chooseFormat(1, ["180", "100", "50", "50"], "Lightness")
    channels[0].selectText(nil)
    guard let hue = channels[0].currentEditor() as? NSTextView else { throw Failure("Hue focus") }
    hue.insertText("120", replacementRange: hue.selectedRange())
    try chooseFormat(0, ["0", "255", "0", "50"], "Blue")
    try await check(64, "TITLE", 3)
    guard colorHex.stringValue == "00FF00", channels[0].currentEditor() == nil,
          changedColor == nil else { throw Failure("Unfinished hue interpreted as red") }
    try chooseFormat(2, ["120", "100", "100", "50"], "Brightness")
    channels[0].selectText(nil)
    try chooseFormat(0, ["0", "255", "0", "50"], "Blue")
    try await check(64, "TITLE", 3)
    guard channels[0].currentEditor() == nil else { throw Failure("Stale hue editor") }
    print("native pending format switch passed")
    sampleButton.performClick(nil)
    let center = CGPoint(x: singlePane.origin.x + 80 * singlePane.scale, y: singlePane.origin.y + 90 * singlePane.scale)
    moveLoupe(to: center)
    clearLoupe()
    moveLoupe(to: center)
    for _ in 0..<200 where loupeDrawing { try await Task.sleep(nanoseconds: 10_000_000) }
    guard let grid = loupePixels, grid.count == 324, grid[160...163].allSatisfy({ $0 == 255 }),
          loupePoint == center else { throw Failure("Sample grid") }
    guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Missing loupe capture") }
    cacheDisplay(in: bounds, to: rep)
    cancelOperation(nil)
    guard loupePixels == nil, loupePoint == nil, sampleToken == nil else { throw Failure("Loupe cancel") }
    try await check(64, "TITLE", 3)
    print("native decoration loupe passed")
    guard alignButtons.allSatisfy({ !$0.isHidden && $0.image != nil && $0.toolTip != nil &&
            !$0.frame.intersects(caseLabel.frame) && !$0.frame.intersects(linkField.frame) }),
          alignButtons[0].state == .on, alignButtons[4].state == .on else { throw Failure("Alignment row") }
    alignButtons[2].performClick(nil)
    try await check(65, "TITLE", 3)
    guard state?.textAlignHorizontal == "RIGHT", alignButtons[2].state == .on else { throw Failure("Align right") }
    guard window.makeFirstResponder(self) else { throw Failure("Alignment focus") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(65, 2, "TITLE")
    alignButtons[6].performClick(nil)
    try await checkRange(66, 2, "TITLE")
    guard state?.textAlignVertical == "BOTTOM", alignButtons[6].state == .on,
          !alignButtons[6].acceptsFirstResponder else { throw Failure("Align bottom") }
    clearSelectedText()
    history("undo")
    try await check(67, "TITLE", 3)
    guard alignButtons[2].state == .on, alignButtons[4].state == .on else { throw Failure("Undo alignment") }
    print("native box alignment passed")
    guard boxMenus[0].titleOfSelectedItem == "Auto", boxMenus[1].titleOfSelectedItem == "Standard",
          boxMenus[0].toolTip == "Direction: Auto", boxMenus[1].toolTip == "Vertical trim: Standard",
          boxLabels.map({ $0.stringValue }) == ["Direction", "Vertical trim"],
          zip(boxLabels, boxMenus).allSatisfy({ $0.frame.maxY <= $1.frame.minY && $1.frame.width == 172 }),
          !boxMenus[0].frame.intersects(boxMenus[1].frame), !boxMenus[0].frame.intersects(alignButtons[0].frame)
      else { throw Failure("Box options") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(67, 2, "TITLE")
    for (i, menu) in boxMenus.enumerated() {
      guard menu.isEnabled, !menu.isHidden, !menu.acceptsFirstResponder else { throw Failure("Box focus") }
      menu.selectItem(at: 2 - i)
      _ = menu.sendAction(menu.action, to: menu.target)
      try await checkRange(68 + i, 2, "TITLE")
    }
    guard state?.textDirection == "RTL", state?.leadingTrim == "CAP_HEIGHT" else { throw Failure("Box changes") }
    clearSelectedText()
    history("undo")
    try await check(70, "TITLE", 3)
    guard boxMenus[0].titleOfSelectedItem == "RTL", boxMenus[1].titleOfSelectedItem == "Standard"
      else { throw Failure("Undo trim") }
    print("native box options passed")
    history("undo")
    try await check(71, "TITLE", 3)
    guard faceButtons.allSatisfy({ !$0.isHidden && $0.image != nil && $0.toolTip != nil }),
          !faceButtons[1].frame.intersects(line.frame) else { throw Failure("Face row") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(71, 2, "TITLE")
    let wasBold = faceButtons[0].state
    faceButtons[0].performClick(nil)
    try await checkRange(72, 2, "TITLE")
    guard faceButtons[0].state != wasBold, !faceButtons[0].acceptsFirstResponder else { throw Failure("Range weight") }
    clearSelectedText()
    try await check(72, "TITLE", 3)
    let wasItalic = faceButtons[1].state
    faceButtons[1].performClick(nil)
    try await check(73, "TITLE", 3)
    guard faceButtons[1].state != wasItalic else { throw Failure("Layer slant") }
    history("undo")
    try await check(74, "TITLE", 3)
    guard faceButtons[1].state == wasItalic else { throw Failure("Undo slant") }
    print("native face buttons passed")
    let limit = lengthFields[lineLimit]
    guard !truncationMenu.isHidden, limit.isHidden, truncationMenu.titleOfSelectedItem == "Disabled"
      else { throw Failure("Truncation controls") }
    truncationMenu.selectItem(at: 1)
    _ = truncationMenu.sendAction(truncationMenu.action, to: truncationMenu.target)
    try await check(75, "TITLE", 3)
    guard !limit.isHidden, limit.stringValue == "1", !limit.frame.intersects(truncationMenu.frame),
          !truncationMenu.frame.intersects(caseMenu.frame), !limit.frame.intersects(strike.frame)
      else { throw Failure("Limit layout") }
    @MainActor func typeLimit(_ text: String, cancel: Bool) throws {
      limit.selectText(nil)
      guard let editor = limit.currentEditor() as? NSTextView else { throw Failure("Limit focus") }
      editor.insertText(text, replacementRange: editor.selectedRange())
      editor.doCommand(by: cancel ? #selector(NSResponder.cancelOperation(_:)) : #selector(NSResponder.insertNewline(_:)))
    }
    limit.selectText(nil)
    guard let limitEditor = limit.currentEditor() as? NSTextView,
          stepLength(lineLimit, limitEditor, #selector(NSResponder.moveUp(_:))), limitEditor.string == "2",
          caseLabel.toolTip == caseLabel.stringValue, caseLabel.lineBreakMode == .byTruncatingTail
      else { throw Failure("Line draft or case label") }
    limitEditor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try await check(75, "TITLE", 3)
    try typeLimit("50%", cancel: false)
    try await check(75, "TITLE", 3)
    try typeLimit("3", cancel: true)
    try await check(75, "TITLE", 3)
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(75, 2, "TITLE")
    try typeLimit("1.6", cancel: false)
    try await checkRange(76, 2, "TITLE")
    guard state?.maxLines == 2, limit.stringValue == "2" else { throw Failure("Maximum lines") }
    clearSelectedText()
    history("undo")
    try await check(77, "TITLE", 3)
    guard state?.maxLines == nil, limit.stringValue == "1" else { throw Failure("Undo limit") }
    print("native line limit passed")
    guard listButtons.allSatisfy({ !$0.isHidden && $0.image != nil && $0.toolTip != nil &&
          !$0.frame.intersects(strike.frame) && !$0.frame.intersects(underlineMenu.frame) &&
          !$0.frame.intersects(notice.frame) }), listButtons[0].state == .on
      else { throw Failure("List row") }
    listButtons[2].performClick(nil)
    try await check(78, "TITLE", 3)
    guard state?.listType == "ORDERED", listButtons[2].state == .on else { throw Failure("Numbering") }
    listButtons[4].performClick(nil)
    try await check(79, "TITLE", 3)
    guard state?.hangingList == true else { throw Failure("Hanging list") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(79, 2, "TITLE")
    listButtons[3].performClick(nil)
    try await checkRange(80, 2, "TITLE")
    guard selectedText?.caseStyle?.listType == "CHECKLIST", listButtons[3].state == .on,
          !listButtons[3].acceptsFirstResponder else { throw Failure("Range checklist") }
    clearSelectedText()
    history("undo")
    try await check(81, "TITLE", 3)
    guard state?.listType == "ORDERED", listButtons[4].state == .on else { throw Failure("Undo checklist") }
    print("native list buttons passed")
    guard spacingIcons.allSatisfy({ $0.image != nil && $0.toolTip != nil && !$0.isHidden }),
          lengthFields[3].isEnabled, !lengthFields[4].frame.intersects(listButtons[2].frame),
          !lengthFields[5].frame.intersects(underlineMenu.frame) else { throw Failure("Paragraph row") }
    @MainActor func typeSpacing(_ i: Int, _ text: String, step: Bool = false) throws {
      lengthFields[i].selectText(nil)
      guard let editor = lengthFields[i].currentEditor() as? NSTextView else { throw Failure("Spacing focus") }
      editor.insertText(text, replacementRange: editor.selectedRange())
      if step { editor.doCommand(by: #selector(NSResponder.moveUp(_:))) }
      editor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    }
    try typeSpacing(3, "4+2")
    try await check(82, "TITLE", 3)
    guard state?.listSpacing == 6 else { throw Failure("List spacing") }
    try typeSpacing(4, "2", step: true)
    try await check(83, "TITLE", 3)
    guard state?.paragraphSpacing == 3 else { throw Failure("Paragraph spacing") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(83, 2, "TITLE")
    try typeSpacing(5, "8.5")
    try await checkRange(84, 2, "TITLE")
    guard selectedText?.caseStyle?.paragraphIndent == 8.5 else { throw Failure("Range indent") }
    clearSelectedText()
    history("undo")
    try await check(85, "TITLE", 3)
    guard state?.paragraphIndent == 0 else { throw Failure("Undo indent") }
    print("native paragraph spacing passed")
    guard !featureMenu.isHidden, featureMenu.isEnabled, featureMenu.numberOfItems == 12,
          featureMenu.item(at: 0)?.image != nil, !featureMenu.frame.intersects(strike.frame),
          !featureMenu.frame.intersects(listButtons[4].frame),
          let kern = featureMenu.item(at: 3), kern.state == .on,
          let liga = featureMenu.item(at: 1), liga.state == .on else { throw Failure("Feature menu") }
    featureMenu.menu?.performActionForItem(at: 3)
    try await check(86, "TITLE", 3)
    guard state?.commonFeatures?["KERN"] == false, kern.state == .off else { throw Failure("Kerning") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(86, 2, "TITLE")
    featureMenu.menu?.performActionForItem(at: 1)
    try await checkRange(87, 2, "TITLE")
    guard selectedText?.caseStyle?.commonFeatures["LIGA"] == false, liga.state == .off,
          state?.commonFeatures?["LIGA"] == true else { throw Failure("Range ligatures") }
    clearSelectedText()
    history("undo")
    try await check(88, "TITLE", 3)
    guard liga.state == .on, kern.state == .off else { throw Failure("Undo ligatures") }
    print("native common features passed")
    guard let styles = featureMenu.item(at: 4)?.submenu, let positions = featureMenu.item(at: 5)?.submenu,
          let tabular = styles.items.firstIndex(where: { $0.title == "Tabular lining" }),
          let raised = positions.items.firstIndex(where: { $0.title == "Superscript" })
      else { throw Failure("Figure choices") }
    styles.performActionForItem(at: tabular)
    try await check(89, "TITLE", 3)
    guard state?.numberStyle == "TNUM_LNUM", styles.item(at: tabular)?.state == .on
      else { throw Failure("Tabular lining") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(89, 2, "TITLE")
    positions.performActionForItem(at: raised)
    try await checkRange(90, 2, "TITLE")
    guard selectedText?.caseStyle?.numberPosition == "SUPS", positions.item(at: raised)?.state == .on,
          state?.numberPosition == "NORMAL" else { throw Failure("Superscript range") }
    clearSelectedText()
    history("undo")
    try await check(91, "TITLE", 3)
    guard positions.item(at: raised)?.state == .off, styles.item(at: tabular)?.state == .on
      else { throw Failure("Undo superscript") }
    print("native number styles passed")
    guard let sets = featureMenu.item(at: 9)?.submenu, let variants = featureMenu.item(at: 10)?.submenu,
          let digits = sets.items.firstIndex(where: { $0.title == "Open digits" }),
          variants.numberOfItems > 0 else { throw Failure("Named choices") }
    variants.performActionForItem(at: 0)
    try await check(92, "TITLE", 3)
    guard state?.characterVariants?.first?.enabled == true else { throw Failure("Variant") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(92, 2, "TITLE")
    sets.performActionForItem(at: digits)
    try await checkRange(93, 2, "TITLE")
    guard selectedText?.caseStyle?.stylisticSets.first?.enabled == true,
          state?.stylisticSets?.first?.enabled == false else { throw Failure("Range set") }
    clearSelectedText()
    history("undo")
    try await check(94, "TITLE", 3)
    guard variants.item(at: 0)?.state == .on, sets.item(at: digits)?.state == .off
      else { throw Failure("Undo set") }
    print("native named features passed")
    guard let numbers = featureMenu.item(at: 7)?.submenu, let forms = featureMenu.item(at: 6)?.submenu,
          let zero = numbers.items.firstIndex(where: { $0.title == "Slashed zero" }),
          let sensitive = forms.items.firstIndex(where: { $0.title == "Case-sensitive forms" })
      else { throw Failure("Font details") }
    forms.performActionForItem(at: sensitive)
    try await check(95, "TITLE", 3)
    guard state?.letterCase?.first(where: { $0.tag == "CASE" })?.enabled == true
      else { throw Failure("Case-sensitive forms") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(95, 2, "TITLE")
    numbers.performActionForItem(at: zero)
    try await checkRange(96, 2, "TITLE")
    guard selectedText?.caseStyle?.numbers.first(where: { $0.tag == "ZERO" })?.enabled == true,
          state?.numbers?.first(where: { $0.tag == "ZERO" })?.enabled == false else { throw Failure("Range zero") }
    clearSelectedText()
    history("undo")
    try await check(97, "TITLE", 3)
    guard forms.item(at: sensitive)?.state == .on, numbers.item(at: zero)?.state == .off
      else { throw Failure("Undo zero") }
    print("native additional features passed")
    let sizeControl = lengthFields[sizeField]
    guard !sizeControl.isHidden, sizeIcon.image != nil, sizeControl.toolTip == "Font size",
          !sizeControl.frame.intersects(linkField.frame), !sizeIcon.frame.intersects(linkLabel.frame)
      else { throw Failure("Font size field") }
    try typeSpacing(sizeField, "2.5%")
    try await check(98, "TITLE", 3)
    guard state?.fontSize == 25 else { throw Failure("Layer size") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(98, 2, "TITLE")
    try typeSpacing(sizeField, "18.5", step: true)
    try await checkRange(99, 2, "TITLE")
    guard selectedText?.caseStyle?.fontSize == 19.5, state?.fontSize == 25 else { throw Failure("Range size") }
    clearSelectedText()
    history("undo")
    try await check(100, "TITLE", 3)
    guard sizeControl.stringValue == "25" else { throw Failure("Undo size") }
    print("native font size passed")
    guard lengthNumber(sizeField, "1e39") == 1000, lengthNumber(sizeField, "-1e39") == 1
      else { throw Failure("Size bounds") }
    sizeControl.selectText(nil)
    guard let sizeEditor = sizeControl.currentEditor() as? NSTextView else { throw Failure("Size editor") }
    sizeEditor.insertText("24", replacementRange: sizeEditor.selectedRange())
    sizeEditor.insertText("*", replacementRange: NSRange(location: 2, length: 0))
    sizeEditor.doCommand(by: #selector(NSResponder.moveUp(_:)))
    guard Double(sizeEditor.string) == 25 else { throw Failure("Incomplete size draft") }
    sizeEditor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try await check(100, "TITLE", 3)
    guard workingSize == nil else { throw Failure("Stale size preview") }
    print("native size bounds passed")
    let tracking = textLengths.upperBound
    guard lengthFields[heightField].toolTip == "Line height",
          lengthFields[tracking].toolTip == "Letter spacing",
          !lengthFields[tracking].frame.intersects(lengthFields[heightField].frame),
          lengthNumber(heightField, "-4px") == 0 else { throw Failure("Length fields") }
    try typeSpacing(heightField, "130%")
    try await check(101, "TITLE", 3)
    guard lengthFields[heightField].stringValue == "130%" else { throw Failure("Layer height unit") }
    lengthFields[heightField].selectText(nil)
    window.makeFirstResponder(self)
    guard lengthFields[heightField].stringValue == "130%", state?.revision == 101
      else { throw Failure("Untouched height lost its unit") }
    print("native height display restored")
    lengthFields[heightField].selectText(nil)
    guard let heightEditor = lengthFields[heightField].currentEditor() as? NSTextView,
          heightEditor.string == "130" else { throw Failure("Bare height editor") }
    heightEditor.insertText("*1.1", replacementRange: NSRange(location: 3, length: 0))
    heightEditor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await check(102, "TITLE", 3)
    guard state?.lineHeight?.value == 143, state?.lineHeight?.unit == "PERCENT"
      else { throw Failure("Relative height") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(102, 2, "TITLE")
    try typeSpacing(tracking, "-2PX", step: true)
    try await checkRange(103, 2, "TITLE")
    guard selectedText?.caseStyle?.letterSpacing?.value == -1,
          selectedText?.caseStyle?.letterSpacing?.unit == "PIXELS",
          state?.letterSpacing?.value != -1 else { throw Failure("Range tracking") }
    clearSelectedText()
    history("undo")
    try await check(104, "TITLE", 3)
    guard state?.lineHeight?.value == 143 else { throw Failure("Undo tracking") }
    print("native text lengths passed")
    guard heightMenu.indexOfSelectedItem == 1, heightMenu.isEnabled, !heightMenu.isHidden,
          !heightMenu.frame.intersects(lengthFields[tracking].frame) else { throw Failure("Height menu") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(104, 2, "TITLE")
    @MainActor func draftHeight() throws {
      lengthFields[heightField].selectText(nil)
      guard let field = lengthFields[heightField].currentEditor() as? NSTextView else { throw Failure("Height focus") }
      field.insertText("200%", replacementRange: field.selectedRange())
      guard heightMenu.isEnabled else { throw Failure("Height menu disabled") }
    }
    try draftHeight()
    heightMenu.selectItem(at: 0)
    _ = heightMenu.sendAction(heightMenu.action, to: heightMenu.target)
    try await checkRange(105, 2, "TITLE")
    guard heightMenu.indexOfSelectedItem == 0, lengthFields[heightField].stringValue == "Auto",
          state?.lineHeight?.value == 143 else { throw Failure("Range Auto") }
    heightMenu.selectItem(at: 1)
    _ = heightMenu.sendAction(heightMenu.action, to: heightMenu.target)
    try await checkRange(106, 2, "TITLE")
    guard selectedText?.caseStyle?.lineHeight?.value == 30,
          lengthFields[heightField].stringValue == "30px" else { throw Failure("Range Fixed") }
    clearSelectedText()
    try draftHeight()
    heightMenu.selectItem(at: 0)
    _ = heightMenu.sendAction(heightMenu.action, to: heightMenu.target)
    try await check(107, "TITLE", 3)
    window.makeFirstResponder(self)
    try await check(107, "TITLE", 3)
    guard state?.lineHeight == nil, lengthFields[heightField].currentEditor() == nil
      else { throw Failure("Layer Auto after draft") }
    print("native height draft discarded")
    history("undo")
    try await check(108, "TITLE", 3)
    guard state?.lineHeight?.value == 143 else { throw Failure("Layer Auto Undo") }
    print("native height mode passed")
    guard let weightIndex = shownAxes.firstIndex(where: { $0.tag == "wght" }),
          let opticalIndex = shownAxes.firstIndex(where: { $0.tag == "opsz" }),
          !axisMenu.isHidden, axisMenu.itemTitle(at: weightIndex) == "Weight"
      else { throw Failure("Variable axes") }
    axisMenu.selectItem(at: weightIndex)
    _ = axisMenu.sendAction(axisMenu.action, to: axisMenu.target)
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(108, 2, "TITLE")
    try typeSpacing(axisField, "849", step: true)
    try await checkRange(109, 2, "TITLE")
    guard currentAxis?.value == 850 else { throw Failure("Range axis weight") }
    clearSelectedText()
    try await check(109, "TITLE", 3)
    guard currentAxis?.value != 850 else { throw Failure("Layer weight") }
    let axisControl = lengthFields[axisField]
    axisControl.selectText(nil)
    axisMenu.selectItem(at: opticalIndex)
    _ = axisMenu.sendAction(axisMenu.action, to: axisMenu.target)
    layoutSubtreeIfNeeded()
    guard axisControl.currentEditor() == nil, !opticalToggle.isHidden, lengthFields[axisField].stringValue == "Auto",
          !lengthFields[axisField].frame.intersects(opticalToggle.frame)
      else { throw Failure("Auto optical size") }
    try typeSpacing(axisField, "10")
    try await check(110, "TITLE", 3)
    guard currentAxis?.value == 14, !followsSize else { throw Failure("Clamp optical size") }
    opticalToggle.performClick(nil)
    try await check(111, "TITLE", 3)
    guard currentAxis?.value == 25, followsSize else { throw Failure("Follow size") }
    history("undo")
    try await check(112, "TITLE", 3)
    guard currentAxis?.value == 14, !followsSize else { throw Failure("Undo optical size") }
    print("native font axes passed")
    guard let originalFace = state?.faceName, !fontFaceMenu.isHidden,
          fontFaceMenu.itemTitles.contains("Medium"), !fontFaceMenu.itemTitles.contains("Italic"),
          !fontFaceMenu.frame.intersects(sizeControl.frame) else { throw Failure("Named faces") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(112, 2, "TITLE")
    guard fontFaceMenu.itemTitles.contains("Medium Italic"), !fontFaceMenu.itemTitles.contains("Medium")
      else { throw Failure("Range slant") }
    fontFaceMenu.selectItem(withTitle: "Medium Italic")
    _ = fontFaceMenu.sendAction(fontFaceMenu.action, to: fontFaceMenu.target)
    try await checkRange(113, 2, "TITLE")
    guard selectedText?.caseStyle?.faceName == "Medium Italic", state?.faceName == originalFace,
          currentAxis?.value == 14 else { throw Failure("Range face") }
    clearSelectedText()
    try await check(113, "TITLE", 3)
    fontFaceMenu.selectItem(withTitle: "Light")
    _ = fontFaceMenu.sendAction(fontFaceMenu.action, to: fontFaceMenu.target)
    try await check(114, "TITLE", 3)
    guard state?.faceName == "Light" else { throw Failure("Layer face") }
    history("undo")
    try await check(115, "TITLE", 3)
    guard state?.faceName == originalFace else { throw Failure("Face Undo") }
    print("native named font face passed")
    let family = "Noto Naskh Arabic"
    guard state?.fontFamily == "Inter", !fontFamilyMenu.isHidden,
          fontFamilyMenu.itemTitles.contains(family), !fontFamilyMenu.frame.intersects(fontFaceMenu.frame)
      else { throw Failure("Font families") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(115, 2, "TITLE")
    fontFamilyMenu.selectItem(withTitle: family)
    _ = fontFamilyMenu.sendAction(fontFamilyMenu.action, to: fontFamilyMenu.target)
    try await checkRange(116, 2, "TITLE")
    guard selectedText?.caseStyle?.fontFamily == family, state?.fontFamily == "Inter"
      else { throw Failure("Range family") }
    clearSelectedText()
    fontFamilyMenu.selectItem(withTitle: family)
    _ = fontFamilyMenu.sendAction(fontFamilyMenu.action, to: fontFamilyMenu.target)
    try await check(117, "TITLE", 3)
    guard state?.fontFamily == family else { throw Failure("Layer family") }
    history("undo")
    try await check(118, "TITLE", 3)
    guard state?.fontFamily == "Inter" else { throw Failure("Family Undo") }
    print("native font family passed")
    history("undo")
    try await check(119, "TITLE", 3)
    axisMenu.selectItem(at: weightIndex)
    _ = axisMenu.sendAction(axisMenu.action, to: axisMenu.target)
    axisControl.selectText(nil)
    guard let axisEditor = axisControl.currentEditor() as? NSTextView else { throw Failure("Weight draft") }
    axisEditor.insertText("800", replacementRange: axisEditor.selectedRange())
    axisMenu.selectItem(at: opticalIndex)
    _ = axisMenu.sendAction(axisMenu.action, to: axisMenu.target)
    try await check(120, "TITLE", 3)
    guard currentAxis?.tag == "opsz", shownAxes.first(where: { $0.tag == "wght" })?.value == 800,
          !followsSize else { throw Failure("Commit prior axis") }
    _ = opticalToggle.sendAction(opticalToggle.action, to: opticalToggle.target)
    _ = opticalToggle.sendAction(opticalToggle.action, to: opticalToggle.target)
    try await check(122, "TITLE", 3)
    guard !followsSize else { throw Failure("Pending optical size") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await checkRange(122, 2, "TITLE")
    axisControl.selectText(nil)
    guard let rangeEditor = axisControl.currentEditor() as? NSTextView, axisMenu.isEnabled, opticalToggle.isEnabled
      else { throw Failure("Range axis popup") }
    rangeEditor.insertText("19", replacementRange: rangeEditor.selectedRange())
    axisMenu.selectItem(at: weightIndex)
    _ = axisMenu.sendAction(axisMenu.action, to: axisMenu.target)
    try await checkRange(123, 2, "TITLE")
    guard currentAxis?.tag == "wght", shownAxes.first(where: { $0.tag == "opsz" })?.value == 19
      else { throw Failure("Commit prior range axis") }
    print("native axis switch committed")
    clearSelectedText()
    try typeLength(0, "2")
    try await check(124, "TITLE", 3)
    openLabel(id, in: state?.activePane ?? 0)
    @MainActor func selectTestSuffix(_ count: Int) async throws {
      requestLabelSelection(id, engine: engine, edit: .move("all", false))
      requestLabelSelection(id, engine: engine, edit: .move("right", false))
      for _ in 0..<count { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
      try await settle()
      guard selectedText?.selectedString == String("test".suffix(count)) else { throw Failure("Underline range") }
    }
    @MainActor func testThicknesses() async throws -> [Double?] {
      var result = [Double?]()
      for count in (1...4).reversed() {
        try await selectTestSuffix(count)
        result.append(selectedText?.caseStyle?.textDecorationThickness)
      }
      return result
    }
    try await selectTestSuffix(2)
    try typeLength(0, "8")
    try await settle()
    guard try await testThicknesses() == [2, 2, 8, 8] else { throw Failure("Mixed underline setup") }
    try await selectTestSuffix(4)
    try typeLength(0, "2")
    try await checkRange(126, 2, "TITLE")
    guard try await testThicknesses() == [2, 2, 2, 2] else { throw Failure("Mixed underline normalization") }
    clearSelectedText()
    history("undo")
    try await check(127, "TITLE", 3)
    openLabel(id, in: state?.activePane ?? 0)
    guard try await testThicknesses() == [2, 2, 8, 8] else { throw Failure("Mixed underline Undo") }
    clearSelectedText()
    print("native mixed underline normalization and Undo passed")
    guard state?.lineHeight?.value == 143, state?.lineHeight?.unit == "PERCENT"
      else { throw Failure("Relative height setup") }
    lengthFields[heightField].selectText(nil)
    guard let relativeEditor = lengthFields[heightField].currentEditor() as? NSTextView
      else { throw Failure("Relative height editor") }
    relativeEditor.insertText("30px", replacementRange: relativeEditor.selectedRange())
    relativeEditor.doCommand(by: #selector(NSResponder.moveUp(_:)))
    guard relativeEditor.string == "31.0px" else { throw Failure("Relative height step") }
    relativeEditor.insertText("*2", replacementRange: relativeEditor.selectedRange())
    relativeEditor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await check(128, "TITLE", 3)
    guard state?.lineHeight?.value == 286, state?.lineHeight?.unit == "PIXELS"
      else { throw Failure("Relative height after unit step") }
    history("undo")
    try await check(129, "TITLE", 3)
    guard state?.lineHeight?.value == 143, state?.lineHeight?.unit == "PERCENT"
      else { throw Failure("Relative height unit Undo") }
    print("native relative height after unit step and Undo passed")
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("all", false))
    requestLabelSelection(id, engine: engine, edit: .move("left", false))
    requestLabelSelection(id, engine: engine, edit: .move("right", true))
    try await settle()
    guard let selection = selectedText, selection.start == 0, selection.end == 1
      else { throw Failure("Caret underline setup") }
    try typeLength(0, "8")
    try await settle()
    requestLabelSelection(id, engine: engine, edit: .move("left", false))
    try await settle()
    guard let caret = selectedText, caret.start == 0, caret.end == 0,
          caret.caseStyle?.textDecorationThickness == 8 else { throw Failure("Caret underline display") }
    try typeLength(0, "8")
    try await settle()
    guard state?.revision == 130, try await testThicknesses() == [2, 2, 8, 8]
      else { throw Failure("Caret retyping changed the underline default") }
    clearSelectedText()
    print("native caret underline retyping preserved the layer default")
  }

  private func checkTrialPathLabel() async throws {
    guard let row = state?.rows.first, row.editableText != true else { throw Failure("Path label") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    guard let path = state?.selected?.letterPath, path.points.count >= 65,
          state?.textTarget == nil, let rep = bitmapImageRepForCachingDisplay(in: bounds)
      else { throw Failure("Path selection") }
    cacheDisplay(in: bounds, to: rep)
    let ratio = CGFloat(rep.pixelsWide) / bounds.width
    @MainActor func blue(_ x: CGFloat, _ y: CGFloat) -> Bool {
      let at = project(CGRect(x: trial == "path-mirror" ? 100 - x : x, y: y, width: 0, height: 0)).origin
      for i in -1...1 {
        for j in -1...1 {
          if let color = rep.colorAt(x: Int(at.x * ratio) + i, y: Int(at.y * ratio) + j)?.usingColorSpace(.sRGB),
             color.blueComponent - color.redComponent > 0.23 { return true }
        }
      }
      return false
    }
    guard blue(30, 20), blue(60, 60), blue(50, 40), blue(0, 17), !blue(0, 20), !blue(40, 60), !blue(35, 35)
      else { throw Failure("Path selection pixels") }
    if trial == "path-label" {
      guard let window, window.makeFirstResponder(self) else { throw Failure("Path focus") }
      openLabel(row.id, in: state?.activePane ?? 0)
      try await settle()
      guard selectedText?.pathQuads?.count == 2, !panelsHidden else { throw Failure("Path range") }
      for modifier in [NSEvent.ModifierFlags.command, .control] {
        let shortcut = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: modifier,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: "k", charactersIgnoringModifiers: "k", isARepeat: false, keyCode: 40)!
        guard performKeyEquivalent(with: shortcut), window.firstResponder === self,
              rangeLink == nil, selectedText?.selectedString == "II" else { throw Failure("Path link focus") }
      }
      var wrote = false
      transferLabel(cut: true) { _ in wrote = true; return true }
      try await settle()
      guard !wrote, state?.revision == 0 else { throw Failure("Whole path cut") }
      setMarkedText("ABC", selectedRange: NSRange(location: 3, length: 0),
                    replacementRange: NSRange(location: NSNotFound, length: 0))
      try await settle()
      guard markedPreview?.selection.pathCaret != nil, state?.revision == 0,
            !firstRect(forCharacterRange: selectedRange(), actualRange: nil).isEmpty else { throw Failure("Path preedit") }
      unmarkText()
      try await settle()
      guard selectedText?.text == "ABC", selectedText?.pathCaret != nil, state?.revision == 1
        else { throw Failure("Path commit") }
      guard let engine else { throw Failure("Path engine") }
      for prefix in ["e\u{301}", "👍🏽", "🇺🇸", "👩‍👩‍👧"] {
        requestLabelSelection(row.id, engine: engine, edit: .move("all", false))
        try await settle()
        insertText(prefix + "B")
        try await settle()
        requestLabelSelection(row.id, engine: engine, edit: .move("left", true))
        try await settle()
        guard selectedText?.selectedString == "B", selectedText?.start == prefix.utf16.count,
              selectedText?.pathQuads?.count == 1 else { throw Failure("Path cluster selection " + prefix) }
      }
      print("native path cluster selection passed")
    } else if state?.labelTarget != nil { throw Failure("Mirrored path editable") }
    print("native path selection passed")
  }

  private func checkTrialGrowLabel() async throws {
    guard let window, let row = state?.rows.first else { throw Failure("Growing label") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Grow focus") }
    openLabel(row.id, in: state?.activePane ?? 0)
    try await settle()
    setMarkedText("One\nTwo\nThree", selectedRange: NSRange(location: 13, length: 0),
                  replacementRange: NSRange(location: NSNotFound, length: 0))
    try await settle()
    guard markedPreview?.size.height == 96, state?.revision == 0 else { throw Failure("Grow preview") }
    let local = CGPoint(x: 10, y: 80)
    let world: CGPoint
    if row.axes?.first == -1 { world = CGPoint(x: row.x + 150, y: row.y + 80) }
    else if row.axes == nil { world = CGPoint(x: row.x + 10, y: row.y + 80) }
    else if row.axes?.first == 1 { world = CGPoint(x: row.x + 26, y: row.y + 48 + 32 * cos(CGFloat.pi / 6)) }
    else { world = CGPoint(x: row.x + 80 - 70 * cos(CGFloat.pi / 6) - 16, y: row.y + 48 - 35 + 32 * cos(CGFloat.pi / 6)) }
    guard let axes = markedPreview?.selection.axes,
          abs(local.applying(row.transform(at: row.box.origin, using: axes)).x - world.x) < 0.01
      else { throw Failure("Grow axes") }
    let point = project(CGRect(origin: world, size: .zero)).origin
    let event = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: event)
    release(event)
    try await settle()
    guard let caret = selectedText?.offset, caret == 9, state?.revision == 1,
          state?.selected?.height == 96 else { throw Failure("Grow click") }
    print("native third line caret", caret)
    guard !resizeMenu.isHidden, resizeMenu.titleOfSelectedItem == "Auto height" else { throw Failure("Resize menu") }
    resizeMenu.selectItem(at: 0)
    _ = resizeMenu.sendAction(resizeMenu.action, to: resizeMenu.target)
    try await settle()
    guard state?.revision == 2, state?.selected?.width ?? 160 < 160, selectedText?.offset == caret,
          resizeMenu.titleOfSelectedItem == "Auto width" else { throw Failure("Auto width choice") }
    clearSelectedText()
    resizeMenu.selectItem(at: 2)
    _ = resizeMenu.sendAction(resizeMenu.action, to: resizeMenu.target)
    try await settle()
    guard state?.revision == 3, resizeMenu.titleOfSelectedItem == "Fixed size" else { throw Failure("Fixed choice") }
    history("undo")
    try await settle()
    guard state?.revision == 4, resizeMenu.titleOfSelectedItem == "Auto width" else { throw Failure("Resize Undo") }
    print("native text resizing passed")
    let height = lengthFields[heightField]
    height.selectText(nil)
    guard let editor = height.currentEditor() as? NSTextView else { throw Failure("Height focus") }
    editor.insertText("48", replacementRange: editor.selectedRange())
    for _ in 0..<250 where drawingDecoration || nextDecorationPreview != nil {
      try await Task.sleep(for: .milliseconds(10))
    }
    guard let box = previewBox(row.id), box.height == 144, state?.selected?.height == 96,
          state?.revision == 4, row.axes == nil || (box.axes != nil && box.sizeAnchor != nil &&
            (row.axes?.first == -1 ? box.axes?[4] == box.width : box.axes != state?.selected?.axes))
      else { throw Failure("Height preview") }
    editor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    guard previewBox(row.id) == nil, state?.revision == 4 else { throw Failure("Cancel height") }
    print("native line height preview passed")
  }

  private func checkTrialBoundSize() async throws {
    guard let id = state?.rows.first?.id else { throw Failure("Bound size fixture") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    let field = lengthFields[sizeField]
    guard state?.sizeBinding == "bound", field.isEnabled, Double(field.stringValue) == 32
      else { throw Failure("Bound size readout") }
    field.selectText(nil)
    guard let editor = field.currentEditor() as? NSTextView else { throw Failure("Bound size focus") }
    editor.insertText("32", replacementRange: editor.selectedRange())
    editor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await settle()
    guard state?.sizeBinding == "unbound", state?.revision == 1 else { throw Failure("Bound size detach") }
    history("undo")
    try await settle()
    guard state?.sizeBinding == "bound", state?.dirty == false else { throw Failure("Bound size Undo") }
    guard let engine = self.engine, state?.textTarget == id else { throw Failure("Bound target") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    requestLabelSelection(id, engine: engine, edit: .move("left", true))
    try await settle()
    requestLabelSelection(id, engine: engine, edit: .format("fontSize", nil, value: .fixed(20)))
    try await settle()
    requestLabelSelection(id, engine: engine, edit: .move("left", true))
    try await settle()
    guard selectedText?.caseStyle?.sizeBinding == "mixed", field.stringValue.isEmpty,
          scrubBase(sizeField) == 32, lengthNumber(sizeField, "*2") == nil,
          lengthNumber(sizeField, "", direction: 1) == 33 else { throw Failure("Mixed size baseline") }
    print("native bound size passed")
  }

  private func checkTrialSmallCapsMenu() async throws {
    guard let rows = state?.rows, rows.count == 5 else { throw Failure("Small caps layers") }
    apply(["kind": "select", "ids": [rows[4].id]])
    try await settle()
    guard !caseMenu.isHidden, caseMenu.isEnabled, caseMenu.indexOfSelectedItem == 4,
          caseMenu.item(at: 4)?.isEnabled == true, caseMenu.item(at: 5)?.isEnabled == true
      else { throw Failure("Supported small caps") }
    guard state?.fontFamily == "Small Caps Test", fontFaceMenu.itemTitles == ["Regular"]
      else { throw Failure("Installed faces: \(fontFaceMenu.itemTitles)") }
    print("installed font names passed")
    caseMenu.selectItem(at: 5)
    _ = caseMenu.sendAction(caseMenu.action, to: caseMenu.target)
    try await settle()
    guard state?.revision == 1, state?.textCase == "SMALL_CAPS_FORCED",
          caseMenu.indexOfSelectedItem == 5, caseMenu.toolTip == "Forced small caps"
      else { throw Failure("Forced small caps action") }
    print("small caps menu passed")
  }

  private func checkTrialLinkInspector() async throws {
    guard let window, let rows = state?.rows, rows.count == 3 else { throw Failure("Link layers") }
    let id = rows[1].id
    @MainActor func check(_ revision: Int, _ value: String) async throws {
      try await settle()
      layoutSubtreeIfNeeded()
      guard state?.revision == revision, state?.textTarget == id, !linkField.isHidden,
            (state?.textLink?.value ?? "") == value, linkField.stringValue == value,
            unlink.isHidden == value.isEmpty else {
        throw Failure("Link revision \(revision) got \(state?.revision ?? -1) \(linkField.stringValue)")
      }
    }
    apply(["kind": "select", "ids": [id]])
    try await check(0, "")
    try type("not a link", into: linkField)
    window.makeFirstResponder(self)
    try await settle()
    guard state?.revision == 0, linkField.textColor == .systemRed else { throw Failure("Invalid link") }
    try type("example.invalid", into: linkField)
    guard let editor = linkField.currentEditor() as? NSTextView else { throw Failure("Link editor") }
    editor.insertNewline(nil)
    try await check(1, "https://example.invalid")
    guard window.makeFirstResponder(linkField) else { throw Failure("Focus before Remove") }
    unlink.performClick(nil)
    try await check(2, "")
    window.makeFirstResponder(self)
    try await check(2, "")
    history("undo")
    try await check(3, "https://example.invalid")
    try type("test@example.invalid", into: linkField)
    afterInspector { [weak self] in self?.apply(["kind": "select", "ids": [rows[2].id]]) }
    try await settle()
    guard state?.textTarget == rows[2].id, linkField.stringValue.isEmpty else { throw Failure("Link switch") }
    apply(["kind": "select", "ids": [id]])
    try await check(4, "mailto:test@example.invalid")
    // Change fields synchronously so the worker cannot reply in between.
    try type("19", into: yField)
    try type("one.invalid", into: linkField)
    window.makeFirstResponder(self)
    try await check(6, "https://one.invalid")
    guard state?.selected?.y == 19 else { throw Failure("Dropped Y before link") }
    try type("two.invalid", into: linkField)
    try type("21", into: xField)
    window.makeFirstResponder(self)
    try await check(8, "https://two.invalid")
    guard state?.selected?.x == 21, state?.selected?.y == 19 else { throw Failure("Dropped X after link") }
    history("undo")
    try await check(9, "https://two.invalid")
    guard state?.selected?.x == 10 else { throw Failure("Expected X undo first") }
    history("undo")
    try await check(10, "https://one.invalid")
    try type("unsent.invalid", into: linkField)
    unlink.performClick(nil)
    try await check(11, "")
    window.makeFirstResponder(self)
    try await check(11, "")
    history("undo")
    try await check(12, "https://one.invalid")

    let invalid = "not a destination"
    @MainActor func blurInvalidLink() throws {
      try type(invalid, into: linkField)
      guard window.makeFirstResponder(self) else { throw Failure("Invalid Link blur") }
    }
    try type("23", into: yField)
    try blurInvalidLink()
    guard busy, state?.revision == 12, linkField.textColor == .systemRed else {
      throw Failure("Expected invalid Link draft before position reply")
    }
    try await settle()
    guard state?.revision == 13, state?.selected?.y == 23,
          state?.textLink?.value == "https://one.invalid", linkField.currentEditor() == nil else {
      throw Failure("Expected position reply without a link mutation")
    }
    guard linkField.stringValue == invalid, linkField.textColor == .systemRed else {
      throw Failure("Position reply discarded invalid Link draft")
    }
    guard window.makeFirstResponder(linkField), let draftEditor = linkField.currentEditor() as? NSTextView,
          draftEditor.string == invalid else { throw Failure("Expected draft for Escape") }
    draftEditor.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try await check(13, "https://one.invalid")
    guard linkField.textColor == .labelColor else { throw Failure("Escape left invalid Link color") }

    try blurInvalidLink()
    try type("corrected.invalid", into: linkField)
    window.makeFirstResponder(self)
    try await check(14, "https://corrected.invalid")
    guard linkField.textColor == .labelColor else { throw Failure("Correction left invalid Link color") }

    try blurInvalidLink()
    afterInspector { [weak self] in self?.apply(["kind": "select", "ids": [rows[2].id]]) }
    try await settle()
    guard state?.textTarget == rows[2].id, linkField.stringValue.isEmpty,
          linkField.textColor == .labelColor else { throw Failure("New layer inherited invalid Link draft") }
    apply(["kind": "select", "ids": [id]])
    try await check(14, "https://corrected.invalid")
    try blurInvalidLink()
    unlink.performClick(nil)
    try await check(15, "")
    guard linkField.textColor == .labelColor else { throw Failure("Remove left invalid Link color") }
    print("link inspector passed")
  }

  private func checkTrialCheckTasks() async throws {
    guard let window, let engine, let rows = state?.rows, rows.count == 2 else { throw Failure("Checklist layers") }
    let id = rows[1].id
    @MainActor func click(_ x: CGFloat, _ y: CGFloat, count: Int = 1) {
      let point = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      let event = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
      mouseDown(with: event)
      release(event)
    }
    @MainActor func check(_ revision: Int, _ expected: [Bool], _ selection: [String]) async throws {
      try await settle()
      let boxes: [Bool] = try await engine.request(["op": "testChecklist", "id": id])
      guard state?.revision == revision, Array(boxes.prefix(2)) == expected, state?.selection == selection else {
        throw Failure("Checklist revision \(revision) got \(state?.revision ?? -1) \(boxes) \(state?.selection ?? [])")
      }
    }
    let x: CGFloat = trial == "check-tasks" ? 44 : 56
    click(x, 30)
    try await check(1, [true, true], [])
    click(20, 155)
    let paper = [rows[0].id]
    try await check(1, [true, true], paper)
    click(x, 70)
    try await check(2, [true, false], paper)
    history("undo")
    try await check(3, [true, true], paper)
    click(x, 30)
    click(x, 30, count: 2)
    try await check(5, [true, true], paper)
    history("undo")
    try await check(6, [false, true], paper)
    click(x + 72, 30)
    try await check(6, [false, true], [id])
    guard window.makeFirstResponder(xField), let editor = xField.currentEditor() else { throw Failure("Checklist X") }
    editor.selectAll(nil)
    editor.insertText(String(Int(rows[1].x) + 2))
    click(x, 30)
    click(x, 30, count: 2)
    try await check(9, [false, true], [id])
    guard state?.selected?.x == rows[1].x + 2 else { throw Failure("Checklist move") }
    print("checklist clicks passed")
  }

  private func checkTrialPaintRoots() async throws {
    let modes = trial != "paint-roots"
    try capturePaint(width: modes ? 850 : 150, height: modes ? 340 : 100, in: folder)
    print("paint roots passed")
    if trial == "small-caps-save" {
      apply(["kind": "create", "name": "Small caps save check", "x": 20, "y": 400, "width": 80, "height": 60])
      try await settle()
      guard state?.revision == 1, state?.dirty == true else { throw Failure("Small caps edit") }
    } else if trial == "small-caps-reopen" {
      guard state?.revision == 0, state?.dirty == false else { throw Failure("Small caps reopen") }
      print("small caps copy reopened")
    }
  }

  private func checkTrialStrokedSticky() async throws {
    guard let window, let rows = state?.rows, rows.count == 2, scale == 1
      else { throw Failure("Missing stroked sticky scene") }
    for (x, target) in [(CGFloat(32), rows[1]), (22, rows[0])] {
      let start = project(CGRect(x: x, y: 100, width: 0, height: 0)).origin
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseDragged, .leftMouseUp] {
        let point = type == .leftMouseDown ? start : CGPoint(x: start.x + 30, y: start.y + 20)
        let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) }
        else if type == .leftMouseDragged { mouseDragged(with: event) }
        else { mouseUp(with: event) }
      }
      try await settle()
      guard state?.selection == [target.id], let moved = state?.rows.first(where: { $0.id == target.id }),
            moved.x == target.x + 30, moved.y == target.y + 20
        else { throw Failure("Stroked sticky drag at \(x)") }
      history("undo")
      try await settle()
      guard state?.rows.map(\.box) == rows.map(\.box) else { throw Failure("Stroked sticky undo") }
    }
    print("stroked sticky passed")
  }

  private func checkTrialGridWheel() async throws {
    let point = CGPoint(x: 400, y: 300)
    guard state?.rows.count == 200, bounds.contains(point), mapPoint(at: point) == nil,
          scale > 0, scale <= 1 else { throw Failure("Missing grid or anchor") }
    guard let engine, let first = state?.rows.first, let original = pictures[first.id]?.0
      else { throw Failure("Missing grid raster") }
    let count = pictures.count
    for empty in [true, false] {
      let changed: Bool = try await engine.request(["op": "testGridFill", "id": first.id, "empty": empty])
      try await submit(["kind": "select", "ids": empty ? [first.id] : [String]()])
      guard changed, pictures.count == count - (empty ? 1 : 0),
            (pictures[first.id] == nil) == empty, pictures[first.id]?.0 !== original
        else { throw Failure("Stale grid raster") }
      print("grid empty", empty, pictures.count)
    }
    // A clipped subpane with an off-screen layer. Only overflow
    // and the live pan can bring the raster back into view.
    let sample = Pane(bounds: CGRect(x: 100, y: 40, width: 200, height: 100),
                      origin: CGPoint(x: 100, y: 40), scale: 2)
    let edge = CGRect(x: -50, y: 0, width: 50, height: 50)
    guard sample.visibleRaster(edge, delta: .zero) == nil,
          sample.visibleRaster(edge.insetBy(dx: -2, dy: -2), delta: .zero) != nil,
          sample.visibleRaster(edge, delta: CGPoint(x: 1, y: 0)) == sample.project(edge),
          sample.visibleRaster(edge, delta: CGPoint(x: 1, y: 100)) == nil
      else { throw Failure("Raster edge during pan") }
    var expected = origin
    var level = scale
    @MainActor func checkpoint(_ factor: CGFloat) async throws {
      expected.x = point.x + (expected.x - point.x) * factor
      expected.y = point.y + (expected.y - point.y) * factor
      level *= factor
      try await settle()
      let visible = state?.rows.filter { row in
        singlePane.visibleRaster(row.box, delta: .zero) != nil
      }.count ?? 0
      guard visible > 0, visible < count else { throw Failure("Grid raster culling") }
      print("grid visible", visible)
      print("grid camera", scale, origin.x, origin.y)
      guard abs(scale - level) < 0.00001,
            hypot(origin.x - expected.x, origin.y - expected.y) < 0.01,
            state?.selection == [], state?.revision == 0, state?.dirty == false,
            state?.undo == nil else { throw Failure("Grid camera checkpoint") }
    }
    // AppKit content motion has the opposite sign from DOM wheel deltas.
    wheelInput(at: point, dx: 0, dy: 100, flags: [.control])
    try await checkpoint(4)
    wheelInput(at: point, dx: -100, dy: -50, flags: [])
    let unit: CGFloat = 120 / hypot(CGFloat(100), CGFloat(50))
    expected.x -= 100 * unit
    expected.y -= 50 * unit
    try await checkpoint(1)
    for _ in 0..<50 { wheelInput(at: point, dx: 0, dy: 5, flags: [.control]) }
    try await checkpoint(32)
    print("grid wheel passed")
  }

  private func checkTrialWheelZoom() async throws {
    struct Trace: Decodable {
      struct Step: Decodable { let deltaY: CGFloat }
      let wheel: [Step]
    }
    let trace = try JSONDecoder().decode(Trace.self, from: Data(contentsOf: folder.appendingPathComponent("pinch.json")))
    let point = CGPoint(x: 143, y: 118)
    let world = CGPoint(x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale)
    @MainActor func check(_ expected: CGFloat) async throws {
      try await settle()
      let actual = project(CGRect(origin: world, size: .zero)).origin
      guard abs(scale - expected) < 0.00001, hypot(actual.x - point.x, actual.y - point.y) < 0.01,
            state?.revision == 0, state?.dirty == false else { throw Failure("Unexpected wheel anchor or scale") }
    }
    // The fifty-step burst in zoom-pan.spec.ts, then its inverse.
    for _ in 0..<50 { wheelInput(at: point, dx: 0, dy: 5, flags: [.control]) }
    try await check(32)
    for _ in 0..<50 { wheelInput(at: point, dx: 0, dy: -5, flags: [.control]) }
    try await check(1)
    for step in trace.wheel {
      wheelInput(at: point, dx: 0, dy: -step.deltaY, flags: [.control])
    }
    let pinch: CGFloat = pow(2, 5.2 / 50)
    try await check(pinch)
    wheelInput(at: point, dx: 0, dy: 100, flags: [.command])
    try await check(pinch * exp(0.5))
    wheelInput(at: point, dx: 0, dy: 10, flags: [.command])
    wheelInput(at: CGPoint(x: 220, y: 170), dx: 0, dy: 50, flags: [.control])
    wheelInput(at: point, dx: 5, dy: 0, flags: [.control])
    try await check(pinch * exp(0.55) * 2)
    for _ in 0..<4 { wheelInput(at: point, dx: 0, dy: 1000, flags: [.command]) }
    try await check(256)
    for _ in 0..<5 { wheelInput(at: point, dx: 0, dy: -1000, flags: [.command]) }
    try await check(0.02)
    magnifyInput(at: point, delta: .nan)
    magnifyInput(at: point, delta: -1)
    magnifyInput(at: point, delta: 0)
    guard !busy else { throw Failure("Invalid magnification") }
    magnifyInput(at: point, delta: 0.25)
    magnifyInput(at: point, delta: 0.2)
    magnifyInput(at: point, delta: -0.1)
    try await check(0.02 * pow(1.35, 2 * log(2.0)))
    magnifyInput(at: point, delta: -0.5)
    try await check(0.02)
    print("wheel zoom passed")
  }

  private func checkTrialMiddlePan() async throws {
    guard let window, let row = state?.rows.first else { throw Failure("Missing middle target") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    let initial = origin
    @MainActor func event(_ type: NSEvent.EventType, _ dx: CGFloat, _ dy: CGFloat) -> NSEvent {
      let point = CGPoint(x: 130 + dx, y: 130 + dy)
      let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      // AppKit's synthetic otherMouse factory defaults to button zero.
      if type == .otherMouseDown || type == .otherMouseDragged || type == .otherMouseUp {
        let mouse = event.cgEvent!
        mouse.setIntegerValueField(.mouseEventButtonNumber, value: 2)
        return NSEvent(cgEvent: mouse)!
      }
      return event
    }
    if trial == "split-pan" {
      split(down: false)
      try await settle()
      guard panes.count == 2, state?.activePane == 1 else { throw Failure("Missing pan split") }
      let before = panes
      @MainActor func crop(_ index: Int) throws -> Data {
        let pane = panes[index]
        let rect = CGRect(x: pane.bounds.midX - 128, y: pane.bounds.midY - 96, width: 256, height: 192)
        guard let rep = bitmapImageRepForCachingDisplay(in: rect) else { throw Failure("Missing pan crop") }
        cacheDisplay(in: rect, to: rep)
        guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing pan pixels") }
        return data
      }
      let left = try crop(0), right = try crop(1)
      for cancel in [true, false] {
        otherMouseDown(with: event(.otherMouseDown, 0, 0))
        otherMouseDragged(with: event(.otherMouseDragged, 56, 24))
        let moved = try crop(0)
        guard moved != left, try crop(1) == right, panes == before, state?.activePane == 1
          else { throw Failure("Split pan preview") }
        if cancel { cancelOperation(nil) }
        otherMouseUp(with: event(.otherMouseUp, 56, 24))
        // No yield yet. Force a draw before the engine can reply.
        guard try crop(0) == (cancel ? left : moved), try crop(1) == right
          else { throw Failure("Split pan flash") }
        if !cancel {
          let middle = before[0].bounds
          let x = middle.midX + 92 - 130, y = middle.midY + 24 - 130
          mouseDown(with: event(.leftMouseDown, x, y))
          mouseUp(with: event(.leftMouseUp, x, y))
        }
        try await settle()
        guard state?.activePane == (cancel ? 1 : 0), panes[1] == before[1],
              try crop(0) == (cancel ? left : moved), try crop(1) == right,
              state?.paneSelections == [[row.id], []], state?.revision == 0, state?.dirty == false
          else { throw Failure("Split pan settle") }
      }
      print("split pan passed")
      return
    }
    for mode in ["escape", "blur", "release"] {
      if trial == "space-pan" {
        guard window.makeFirstResponder(self) else { throw Failure("Missing hand focus") }
        @MainActor func space(_ type: NSEvent.EventType) -> NSEvent {
          NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil, characters: " ", charactersIgnoringModifiers: " ",
            isARepeat: false, keyCode: 49)!
        }
        keyDown(with: space(.keyDown))
        mouseDown(with: event(.leftMouseDown, 0, 0))
        mouseDragged(with: event(.leftMouseDragged, 32, -8))
        if mode != "blur" { keyUp(with: space(.keyUp)) }
      } else {
        otherMouseDown(with: event(.otherMouseDown, 0, 0))
        otherMouseDragged(with: event(.otherMouseDragged, 32, -8))
      }
      guard start != nil, origin == initial, !busy else { throw Failure("Missing local pan") }
      if mode == "escape" {
        keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
          isARepeat: false, keyCode: 53)!)
      } else if mode == "blur" {
        NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
      }
      if trial == "space-pan" { mouseUp(with: event(.leftMouseUp, 48, -12)) }
      else { otherMouseUp(with: event(.otherMouseUp, 48, -12)) }
      try await settle()
      if trial == "space-pan" {
        guard !hand else { throw Failure("Stuck hand " + mode) }
        mouseDown(with: event(.leftMouseDown, -44, -44))
        guard panDrag == nil else { throw Failure("Unexpected hand drag") }
        mouseUp(with: event(.leftMouseUp, -44, -44))
        try await settle()
      }
      let expected = mode == "release" ? CGPoint(x: initial.x + 32, y: initial.y - 8) : initial
      guard start == nil, origin == expected, state?.selection == [row.id],
            state?.revision == 0, state?.dirty == false else { throw Failure("Middle pan " + mode) }
    }
    if trial == "space-pan" {
      guard window.makeFirstResponder(self) else { throw Failure("Missing split focus") }
      split(down: false)
      try await settle()
      guard let bar = dividers.first?.bar else { throw Failure("Expected divider") }
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: " ", charactersIgnoringModifiers: " ",
        isARepeat: false, keyCode: 49)!)
      let x = bar.midX - 130, y = bar.midY - 130
      mouseDown(with: event(.leftMouseDown, x, y))
      guard hand, resizing != nil, panDrag == nil else { throw Failure("Hand blocked divider") }
      mouseUp(with: event(.leftMouseUp, x, y))
      NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
      guard !hand else { throw Failure("Hand survived focus loss") }
    }
    print(trial == "space-pan" ? "space pan passed" : "middle pan passed")
  }

  private func checkTrialRulerTicks() async throws {
    guard let window, window.makeFirstResponder(self), scale == 1 else { throw Failure("Ruler focus") }
    @MainActor func strips() throws -> [Data] {
      try [CGRect(x: 30, y: 0, width: 320, height: 20),
           CGRect(x: 0, y: 30, width: 20, height: 320)].map { area in
        guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Missing ruler") }
        cacheDisplay(in: area, to: rep)
        guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing ticks") }
        return data
      }
    }
    guard let leftmost = state?.rows.first else { throw Failure("Missing fit target") }
    apply(["kind": "move", "id": leftmost.id, "x": -100, "y": 0])
    try await settle()
    guard let changed = state?.rows.first, changed.x == -100, project(changed.box).minX >= 20
      else { throw Failure("Layer under ruler") }
    history("undo")
    try await settle()
    let before = try strips()
    let point = CGPoint(x: 180, y: 180)
    wheelInput(at: point, dx: 4, dy: 0, flags: [])
    try await settle()
    let after = try strips()
    guard before[0] != after[0], before[1] == after[1] else { throw Failure("Horizontal ruler pan") }
    wheelInput(at: point, dx: 0, dy: 3, flags: [])
    try await settle()
    let both = try strips()
    guard both[0] == after[0], both[1] != after[1] else { throw Failure("Vertical ruler pan") }
    guard shortcut("R", code: 15, flags: [.shift]), try strips() != both,
          shortcut("R", code: 15, flags: [.shift]), try strips() == both, state?.revision == 2
      else { throw Failure("Ruler toggle") }
    guard let row = state?.rows.first else { throw Failure("Missing ruler layer") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    let marked = try strips()
    guard marked[0] != both[0], marked[1] != both[1] else { throw Failure("Missing selection bands") }
    let box = project(row.box)
    @MainActor func pointer(_ type: NSEvent.EventType, _ dx: CGFloat) -> NSEvent {
      let point = convert(CGPoint(x: box.midX + dx, y: box.midY), to: nil)
      return NSEvent.mouseEvent(with: type, location: point, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    }
    mouseDown(with: pointer(.leftMouseDown, 0))
    mouseDragged(with: pointer(.leftMouseDragged, 48))
    let moved = try strips()
    guard moved[0] != marked[0], moved[1] == marked[1] else { throw Failure("Ruler preview") }
    cancelOperation(nil)
    mouseUp(with: pointer(.leftMouseUp, 48))
    guard try strips() == marked, state?.revision == 2 else { throw Failure("Ruler cancel") }
    print("ruler ticks passed")
  }

  private func checkTrialMinimapHide() async throws {
    guard let window else { throw Failure("Missing minimap window") }
    var left = false
    for _ in 0..<600 where showMinimap {
      if window.firstResponder !== self { left = true }
      try await Task.sleep(for: .milliseconds(10))
    }
    try await Task.sleep(for: .milliseconds(150))
    guard left, !showMinimap, window.firstResponder === self else {
      throw Failure("Minimap View focus")
    }
    print("minimap focus passed")
  }

  private func checkTrialMinimapMenu() async throws {
    guard let state, let menu = zoomMenus.first?.menu, let item = menu.item(withTitle: "Minimap"),
          overview(singlePane, 0, state) == nil else { throw Failure("Minimap persisted hide") }
    menu.performActionForItem(at: menu.index(of: item))
    guard overview(singlePane, 0, state) != nil, item.title == "Hide minimap", !busy,
          state.revision == 0 else { throw Failure("Minimap menu restore") }
    let hit = CGPoint(x: singlePane.bounds.maxX - 72, y: singlePane.bounds.maxY - 72)
    guard let context = minimapMenu(at: hit), context.items.map(\.title) == ["Hide minimap"],
          minimapMenu(at: .zero) == nil else { throw Failure("Minimap context") }
    context.performActionForItem(at: 0)
    guard minimapMenu(at: hit) == nil, item.title == "Minimap" else {
      throw Failure("Minimap context hide")
    }
    menu.performActionForItem(at: menu.index(of: item))
    print("minimap menu passed")
  }

  private func checkTrialMinimapSplit() async throws {
    guard let window else { throw Failure("Missing split window") }
    split(down: false)
    try await settle()
    let fit = panes[0]
    paneCommand("zoomPane", index: 0, zoom: 2)
    try await settle()
    paneCommand("focusPane", index: 1)
    try await settle()
    guard let snapshot = state, snapshot.activePane == 1, panes[0].scale == 2,
          let view = overview(panes[0], 0, snapshot) else { throw Failure("Missing split map") }
    let marker = view.map.project(view.viewport)
    let at = convert(CGPoint(x: marker.midX, y: marker.midY), to: nil)
    let right = panes[1]
    for count in 1...2 {
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: at, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
      guard busy else { throw Failure("Missing split activation") }
    }
    try await settle()
    guard state?.activePane == 0, panes[0] == fit, panes[1] == right, state?.revision == 0,
          state?.dirty == false else { throw Failure("Minimap activation fit") }
    print("minimap split passed")
  }

  private func checkTrialMinimapLine() async throws {
    guard let window else { throw Failure("Missing line window") }
    var anchor = CGPoint.zero
    @MainActor func line(_ point: CGPoint, _ x: Int64, _ y: Int64, _ flags: NSEvent.ModifierFlags) throws {
      let seed = NSEvent.mouseEvent(with: .mouseMoved, location: convert(point, to: nil), modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 0, pressure: 0)!
      let wheel = seed.cgEvent!
      wheel.type = .scrollWheel
      wheel.setIntegerValueField(.scrollWheelEventIsContinuous, value: 0)
      wheel.setIntegerValueField(.scrollWheelEventDeltaAxis1, value: y)
      wheel.setDoubleValueField(.scrollWheelEventFixedPtDeltaAxis1, value: Double(y))
      wheel.setIntegerValueField(.scrollWheelEventDeltaAxis2, value: x)
      wheel.setDoubleValueField(.scrollWheelEventFixedPtDeltaAxis2, value: Double(x))
      guard let event = NSEvent(cgEvent: wheel), !event.hasPreciseScrollingDeltas else {
        throw Failure("Missing line event")
      }
      let location = convert(event.locationInWindow, from: nil)
      print("line input", location, event.scrollingDeltaX, event.scrollingDeltaY, event.modifierFlags.rawValue)
      guard event.scrollingDeltaY == CGFloat(y), event.scrollingDeltaX == CGFloat(x),
            event.modifierFlags.contains(flags) else { throw Failure("Line fields") }
      if trial == "canvas-line" {
        guard singlePane.bounds.contains(location), mapPoint(at: location) == nil else { throw Failure("Line target") }
        anchor = location
      } else if mapPoint(at: location) == nil { throw Failure("Line map") }
      scrollWheel(with: event)
    }
    if trial == "canvas-line" {
      let point = CGPoint(x: 143, y: 118)
      let before = origin
      try line(point, 0, 1, [])
      try line(point, -2, 0, [])
      wheelInput(at: point, dx: 0, dy: 40, flags: [.shift])
      try await settle()
      guard abs(origin.x - before.x + 40) < 0.01, abs(origin.y - before.y - 80) < 0.01
        else { throw Failure("Canvas line pan") }
      let world = CGPoint(x: (anchor.x - origin.x) / scale, y: (anchor.y - origin.y) / scale)
      let expected = scale * exp(-0.2) * pow(2.0, 0.8)
      try line(point, 0, -1, [.command])
      try line(point, 0, 1, [.control])
      try await settle()
      let actual = project(CGRect(origin: world, size: .zero)).origin
      guard abs(scale - expected) < 0.00001, hypot(actual.x - anchor.x, actual.y - anchor.y) < 0.01,
            state?.revision == 0, state?.dirty == false else { throw Failure("Canvas line zoom") }
      print("canvas line passed")
      return
    }
    let point = CGPoint(x: singlePane.bounds.maxX - 72, y: singlePane.bounds.maxY - 72)
    guard mapPoint(at: point) != nil else { throw Failure("Missing line minimap") }
    let level = scale
    try line(point, 0, 1, [])
    try await settle()
    guard abs(scale - level * 1.25) < 0.00001, state?.revision == 0, state?.dirty == false
      else { throw Failure("Minimap wheel line scale") }
    print("minimap line passed")
  }

  private func checkTrialMinimap() async throws {
    guard let window, let row = state?.rows.first, scale == 1 else { throw Failure("Minimap scene") }
    let pane = singlePane
    let middle = CGPoint(x: pane.bounds.maxX - 72, y: pane.bounds.maxY - 72)
    let step = pane.bounds.width / 104
    @MainActor func fire(_ type: NSEvent.EventType, _ dx: CGFloat, count: Int = 1) {
      let at = CGPoint(x: middle.x + dx, y: middle.y)
      let event = NSEvent.mouseEvent(with: type, location: convert(at, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
      if type == .leftMouseDown { mouseDown(with: event) }
      else if type == .leftMouseDragged { mouseDragged(with: event) }
      else { mouseUp(with: event) }
    }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    fire(.leftMouseDown, 5)
    fire(.leftMouseDragged, 15)
    guard abs(displayedPan(in: 0).x + step * 10) < 0.001 else { throw Failure("Minimap grab offset") }
    cancelOperation(nil)
    fire(.leftMouseUp, 15)
    try await settle()
    guard singlePane == pane else { throw Failure("Minimap cancel") }
    @MainActor func spaceMap(_ type: NSEvent.EventType) {
      let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: " ", charactersIgnoringModifiers: " ", isARepeat: false, keyCode: 49)!
      if type == .keyDown { keyDown(with: event) } else { keyUp(with: event) }
    }
    spaceMap(.keyDown)
    guard hand else { throw Failure("Missing hand mode") }
    fire(.leftMouseDown, 5)
    fire(.leftMouseDragged, 15)
    guard abs(displayedPan(in: 0).x + step * 10) < 0.001 else { throw Failure("Minimap hand drag") }
    cancelOperation(nil)
    spaceMap(.keyUp)
    fire(.leftMouseUp, 15)
    fire(.leftMouseDown, 5)
    fire(.leftMouseUp, 13)
    try await settle()
    guard abs(origin.x - pane.origin.x + step * 8) < 0.001, origin.y == pane.origin.y,
          state?.revision == 0, state?.selection == [row.id], state?.dirty == false
      else { throw Failure("Minimap pan") }
    guard let snapshot = state, let before = overview(singlePane, 0, snapshot) else { throw Failure("Missing map") }
    wheelInput(at: CGPoint(x: middle.x - 200, y: middle.y - 150), dx: 600, dy: 0, flags: [])
    try await settle()
    guard let shifted = state, let during = overview(singlePane, 0, shifted),
          during.map.scale < before.map.scale else { throw Failure("Immediate minimap refit") }
    try await Task.sleep(for: .milliseconds(500))
    guard let after = overview(singlePane, 0, shifted), after.map.scale > during.map.scale
      else { throw Failure("Missing minimap refit") }
    let initial = singlePane
    var expected = initial.origin
    var level = initial.scale
    for (dx, dy, multiplier) in [(CGFloat(15), CGFloat(40), CGFloat(1.25)), (-12, -40, 0.75), (6, 5, CGFloat(exp(0.1 as Double)))] {
      let at = CGPoint(x: middle.x + dx, y: middle.y - 8)
      let anchor = CGPoint(x: (at.x - after.map.origin.x) / after.map.scale,
                           y: (at.y - after.map.origin.y) / after.map.scale)
      let next = level * multiplier
      expected.x += anchor.x * (level - next)
      expected.y += anchor.y * (level - next)
      level = next
      wheelInput(at: at, dx: 0, dy: dy, flags: [])
    }
    try await settle()
    guard abs(scale - level) < 0.0001, abs(origin.x - expected.x) < 0.001,
          abs(origin.y - expected.y) < 0.001, state?.selection == [row.id],
          state?.revision == 0, state?.dirty == false else { throw Failure("Minimap wheel anchor") }
    let magnified = singlePane
    wheelInput(at: middle, dx: 15, dy: 0, flags: [.shift])
    try await settle()
    guard singlePane == magnified else { throw Failure("Horizontal minimap wheel") }
    fire(.leftMouseDown, 58)
    fire(.leftMouseUp, 58)
    guard sendingWheel else { throw Failure("Expected minimap centring") }
    fire(.leftMouseDown, 58, count: 2)
    fire(.leftMouseUp, 58, count: 2)
    try await settle()
    guard singlePane == pane, state?.revision == 0, state?.selection == [row.id],
          state?.dirty == false else { throw Failure("Minimap double click fit") }
    // A background window may not draw until the final snapshot.
    // Sample the fitted viewport now so the settle timer can run.
    guard let fitted = state, overview(singlePane, 0, fitted) != nil else { throw Failure("Missing fit map") }
    try await Task.sleep(for: .milliseconds(500))
    print("minimap passed")
  }

  private func checkTrialPixelGrid() async throws {
    guard let window else { throw Failure("Missing grid window") }
    let ratio = window.backingScaleFactor
    @MainActor func sample() throws -> [Int] {
      let area = CGRect(x: 64, y: 64, width: 32, height: 32)
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Grid capture") }
      cacheDisplay(in: area, to: rep)
      var pixels = [Int]()
      for y in 0..<16 {
        for x in 0..<16 {
          guard let color = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { throw Failure("Grid color") }
          pixels.append(Int((color.redComponent * 255).rounded()))
        }
      }
      return pixels
    }
    zoomActive(to: 7 / ratio)
    try await settle()
    let blank = try sample()
    guard Set(blank).count == 1 else { throw Failure("Grid below threshold") }
    zoomActive(to: 8 / ratio)
    try await settle()
    let grid = try sample()
    let ink = grid.filter { $0 != blank[0] }
    guard ink.count == 60, Set(ink).count == 1 else { throw Failure("Grid coverage") }
    guard window.makeFirstResponder(self), shortcut("\"", code: 39, flags: [.shift]),
          try sample() == blank, shortcut("\"", code: 39, flags: [.shift]),
          try sample() == grid, state?.revision == 0 else { throw Failure("Grid toggle") }
    if let rep = bitmapImageRepForCachingDisplay(in: bounds) {
      cacheDisplay(in: bounds, to: rep)
      try rep.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent("grid.png"))
    }
    let cursor = CGPoint(x: 120, y: 130)
    wheelInput(at: cursor, dx: 1, dy: 0, flags: [])
    try await settle()
    let shifted = try sample()
    for y in 0..<16 {
      for x in 0..<16 {
        // A unit wheel delta pans two points.
        let original = y * 16 + (x + 16 - 2 * Int(ratio)) % 16
        guard shifted[y * 16 + x] == grid[original] else { throw Failure("Grid pan phase") }
      }
    }
    wheelInput(at: cursor, dx: -1, dy: 0, flags: [])
    try await settle()
    guard try sample() == grid else { throw Failure("Grid reversal") }
    print("pixel grid passed", ratio, blank[0], ink[0])
  }

  private func checkTrialWheelPan() async throws {
    struct Trace: Decodable {
      struct Step: Decodable { let deltaX, deltaY: CGFloat }
      let wheel: [Step]
    }
    let trace = try JSONDecoder().decode(Trace.self, from: Data(contentsOf: folder.appendingPathComponent("momentum.json")))
    guard let row = state?.rows.first, scale == 1 else { throw Failure("Missing pan target") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    let initial = origin
    let cursor = CGPoint(x: 100, y: 130)
    for step in trace.wheel {
      wheelInput(at: cursor, dx: -step.deltaX, dy: -step.deltaY, flags: [])
    }
    try await settle()
    guard origin == CGPoint(x: initial.x - 123, y: initial.y - 197),
          state?.selection == [row.id] else { throw Failure("Pan reversal") }
    wheelInput(at: cursor, dx: 1, dy: 15, flags: [.shift])
    wheelInput(at: cursor, dx: 0, dy: 500, flags: [])
    try await settle()
    guard origin == CGPoint(x: initial.x - 93, y: initial.y - 77),
          state?.revision == 0, state?.dirty == false else { throw Failure("Pan cap or Shift") }
    insert()
    try await settle()
    guard state?.revision == 1, window?.makeFirstResponder(self) == true else { throw Failure("Pan edit") }
    wheelInput(at: cursor, dx: 2, dy: 1, flags: [])
    guard busy, shortcut() else { throw Failure("Expected Command-Z during pan") }
    try await settle()
    guard state?.revision == 2, state?.redo != nil else { throw Failure("Dropped Undo during pan") }
    wheelInput(at: cursor, dx: 2, dy: 1, flags: [])
    afterInspector { [weak self] in self?.history("redo") }
    try await settle()
    guard state?.revision == 3, state?.redo == nil else { throw Failure("Dropped Redo during pan") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    guard let window, state?.selection == [row.id] else { throw Failure("Expected click target") }
    let status = notice.stringValue
    wheelInput(at: cursor, dx: 2, dy: 1, flags: [])
    guard notice.stringValue == status else { throw Failure("Pan replaced status") }
    let point = convert(CGPoint(x: 350, y: 300), to: nil)
    mouseDown(with: NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!)
    try await settle()
    guard state?.selection == [], state?.revision == 3 else { throw Failure("Dropped click during pan") }
    print("wheel pan passed")
  }

  private func checkTrialSecondaryFrame() async throws {
    guard let window, let frame = state?.rows.first, let parts = frame.parts, parts.count == 4
      else { throw Failure("Expected context frame") }
    @MainActor func press(_ part: Layer, _ ids: [String], at edge: CGPoint? = nil) async throws {
      let box = project(part.box)
      let point = convert(edge ?? CGPoint(x: box.midX, y: box.midY), to: nil)
      rightMouseDown(with: NSEvent.mouseEvent(with: .rightMouseDown, location: point, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!)
      try await settle()
      guard state?.selection == ids, state?.revision == 0, state?.dirty == false, start == nil
        else { throw Failure("Context selection at " + part.name) }
    }
    try await press(parts[2], trial == "secondary-locked" ? [frame.id] : [parts[2].id])
    try await press(parts[3], trial == "secondary-frame" ? [frame.id] : [])
    if trial == "secondary-frame" {
      let bounds = project(frame.box)
      try await press(frame, [frame.id], at: CGPoint(x: bounds.maxX, y: bounds.midY))
      try await press(frame, [], at: CGPoint(x: bounds.maxX + 1, y: bounds.midY))
      try await press(frame, [frame.id], at: CGPoint(x: bounds.midX, y: bounds.maxY))
      let ids = parts.map(\.id)
      apply(["kind": "select", "ids": ids])
      try await settle()
      try await press(parts[0], ids)
    }
    if trial == "secondary-locked" {
      try await press(parts[0], [frame.id])
      guard let sibling = state?.rows.last, sibling.id != frame.id else { throw Failure("Missing sibling") }
      let box = project(sibling.box)
      @MainActor func fire(_ type: NSEvent.EventType, _ dx: CGFloat) {
        let point = convert(CGPoint(x: box.midX + dx, y: box.midY), to: nil)
        let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: [.shift],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        switch type {
        case .leftMouseDown: mouseDown(with: event)
        case .leftMouseDragged: mouseDragged(with: event)
        default: mouseUp(with: event)
        }
      }
      fire(.leftMouseDown, 0)
      fire(.leftMouseDragged, 12)
      fire(.leftMouseUp, 12)
      try await settle()
      guard state?.selection == [frame.id, sibling.id], state?.rows.first?.x == frame.x,
            state?.rows.last?.x == sibling.x + 12, state?.revision == 1
        else { throw Failure("Locked frame group") }
      history("undo")
      try await settle()
      guard state?.rows.last?.x == sibling.x, state?.rows.first?.x == frame.x
        else { throw Failure("Locked frame undo") }
    }
    print(trial + " passed")
  }

  private func checkTrialMaterialSelection() async throws {
    guard let window, let section = state?.rows.first, section.id == "55870:2704"
      else { throw Failure("Missing Material section") }
    let points: [(CGFloat, CGFloat, String, String)] = [
      (1014, 2788, "54727:23604", "Introduction"), (1937, 5538, "58956:9357", "Overview copy"),
    ]
    for (x, y, id, name) in points {
      let point = project(CGRect(x: section.x + x, y: section.y + y, width: 0, height: 0)).origin
      let event = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      mouseDown(with: event)
      release(event)
      try await settle()
      guard state?.selection == [id], state?.selected?.name == name, !xField.isEnabled,
            state?.revision == 0, state?.dirty == false, state?.undo == nil
        else { throw Failure("Material selection " + name) }
    }
    try await replayWheelReversals(window: window, target: "58956:9357")
    print("material selection passed")
  }

  private func checkTrialNarrowFrame() async throws {
    guard let initial = state, let row = initial.rows.first, row.box.width == 160,
          let (image, _) = pictures[row.id],
          let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
          cg.width == 8192, cg.height == 80 else { throw Failure("Missing edge raster") }
    apply(["kind": "select", "ids": [row.id]])
    try await settle()
    paneCommand("nextPage", index: 0)
    try await settle()
    guard notice.stringValue == "This page has unsupported layers.",
          state?.page == initial.page, state?.selection == [row.id],
          state?.revision == 0, state?.dirty == false, pictures[row.id]?.0 === image
      else { throw Failure("Lost page at raster limit") }
    print("narrow frame passed", cg.width, cg.height)
  }

  private func checkTrialTallFrame() async throws {
    guard let rows = state?.rows, let row = rows.last, row.frame == true, row.box.height == (trial == "tall-frame" ? 5230 : 5576),
          pictures[row.id] != nil else { throw Failure("Tall frame not rendered") }
    if trial == "section-cover" {
      guard let window else { throw Failure("No section window") }
      let box = project(row.box)
      let point = convert(CGPoint(x: box.midX, y: box.midY), to: nil)
      let event = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      mouseDown(with: event)
      release(event)
    } else {
      apply(["kind": "select", "ids": [row.id]])
    }
    try await settle()
    guard state?.selection == [row.id], !xField.isEnabled, state?.revision == 0, state?.dirty == false
      else { throw Failure("Tall frame selection") }
    print(trial == "tall-frame" ? "tall frame passed" : "section cover passed")
  }

  private func checkTrialNestedFrame() async throws {
    guard let window, let rows = state?.rows, let children = rows.first?.parts,
          children.count == 3, children[0].frame == true else { throw Failure("Missing inner frame") }
    @MainActor func press(_ x: CGFloat, _ y: CGFloat, _ expected: [String], flags: NSEvent.ModifierFlags = [], twice: Bool = false, pause: Bool = false, handoff: Bool = false, between: Bool = false) async throws {
      var delivered = false
      let box = project(rows[0].box)
      let p = convert(CGPoint(x: box.minX + x, y: box.minY + y), to: nil)
      for count in 1...(twice ? 2 : 1) {
        let event = NSEvent.mouseEvent(with: .leftMouseDown, location: p, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
        if handoff && count == 2 {
          guard sendingWheel, let first = afterEdit else { throw Failure("Missing deferred press") }
          afterEdit = { [weak self] in
            first()
            guard let self, self.busy, !self.sendingWheel else { return }
            delivered = true
            self.mouseDown(with: event)
            self.release(event)
          }
          continue
        }
        mouseDown(with: event)
        release(event)
        if count == 1 && pause { try await settle() }
        if count == 1 && between {
          try await settle()
          queueNavigation(at: CGPoint(x: singlePane.bounds.midX, y: singlePane.bounds.midY), dy: -2)
          guard sendingWheel else { throw Failure("Missing intervening pan") }
        }
      }
      try await settle()
      if handoff && !delivered { throw Failure("Missing selection handoff") }
      guard state?.selection == expected, state?.revision == 0, state?.dirty == false
        else { throw Failure("Nested hit \(x),\(y) twice=\(twice) expected \(expected) got \(state?.selection ?? [])") }
    }
    if trial == "nested-turn" {
      try await press(235, 125, [children[2].id])
      try await press(231, 142, [children[2].id])
      try await press(253, 128, [children[2].id])
      try await press(249, 121, [children[2].id])
      try await press(250, 136, [children[1].id])
      try await press(254, 119, [children[1].id])
      try await press(223, 119, [children[1].id])
      try await press(247, 119, [children[2].id])
      try await press(250, 141, [children[1].id])
      try await press(224, 114, [children[1].id])
      guard let layers = children[0].contents, layers.count == 2 else { throw Failure("Turn layers") }
      try await press(190, 50, [layers[1].id], flags: [.command])
      guard Double(xField.stringValue) == 140, Double(yField.stringValue) == 10
        else { throw Failure("Turn local position") }
      for reverse in [false, true] {
        window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: reverse ? [.shift] : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: "\t", charactersIgnoringModifiers: "\t", isARepeat: false, keyCode: 48)!)
        try await settle()
        guard state?.selection == [layers[reverse ? 1 : 0].id] else { throw Failure("Turn sibling") }
      }
      try await press(210, 50, [])
      print("nested turn passed")
      return
    }
    try await press(110, 90, [children[0].id])
    guard title.stringValue == "Inset", !xField.isEnabled, Double(xField.stringValue) == 40
      else { throw Failure("Nested inspector") }
    let box = project(rows[0].box)
    let point = convert(CGPoint(x: box.minX + 110, y: box.minY + 90), to: nil)
    for deep in [false, true, false] {
      let move = NSEvent.mouseEvent(with: .mouseMoved, location: point, modifierFlags: deep ? [.command] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 0, pressure: 0)!
      mouseMoved(with: move)
      guard let leaf = children[0].contents?.first, hover?.id == (deep ? leaf.id : nil)
        else { throw Failure("Nested hover") }
    }
    try await press(190, 130, [children[1].id])
    try await press(235, 125, [children[1].id])
    try await press(270, 95, [children[2].id])
    try await press(55, 45, [children[0].id])
    @MainActor func enter(_ shift: Bool) async throws {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
      try await settle()
    }
    try await enter(false)
    guard title.stringValue == "Leaf", Double(xField.stringValue) == 30, xField.isEnabled
      else { throw Failure("Enter nested frame") }
    try await enter(true)
    guard state?.selection == [children[0].id] else { throw Failure("Nested parent") }
    try await enter(true)
    try await enter(false)
    try await enter(false)
    guard title.stringValue == "Leaf, Top, Clear", let mixed = state?.selection
      else { throw Failure("Mixed descendants") }
    try await press(110, 90, mixed)
    try await press(190, 130, mixed)
    try await enter(true)
    guard state?.selection == [rows[0].id] else { throw Failure("Outermost mixed parent") }
    try await enter(false)
    try await enter(false)
    try await press(110, 90, [mixed[0]], twice: true)
    try await enter(true)
    try await press(190, 130, [children[0].id, children[1].id], flags: [.shift])
    try await press(110, 90, [mixed[0]], twice: true, pause: true)
    try await enter(true)
    try await enter(true)
    guard state?.selection == [rows[0].id], state?.revision == 0, state?.dirty == false
      else { throw Failure("Outermost selection") }
    guard let leaf = children[0].contents?.first else { throw Failure("Missing leaf") }
    try await press(110, 90, [leaf.id], flags: [.command])
    try await press(110, 90, [leaf.id])
    try await enter(true)
    try await press(110, 90, [leaf.id], flags: [.shift, .command])
    try await press(190, 130, [children[1].id])
    try await press(110, 90, [leaf.id], twice: true)
    try await press(55, 45, [children[0].id], twice: true)
    try await press(110, 90, [children[0].id])
    try await press(110, 90, [leaf.id], flags: [.command])
    let pair = [leaf.id, children[1].id]
    try await press(190, 130, pair, flags: [.shift])
    let at = CGPoint(x: singlePane.bounds.midX, y: singlePane.bounds.midY)
    queueNavigation(at: at, dy: 2)
    guard sendingWheel else { throw Failure("Expected pending nested pan") }
    try await press(110, 90, pair)
    queueNavigation(at: at, dy: -2)
    guard sendingWheel else { throw Failure("Expected pending nested reversal") }
    try await press(110, 90, [leaf.id], twice: true)
    guard start == nil && state?.undo == nil else { throw Failure("Retained nested drag") }
    try await press(190, 130, pair, flags: [.shift])
    queueNavigation(at: at, dy: 2)
    var misses: [String] = []
    do { try await press(110, 90, [leaf.id], twice: true, handoff: true) }
    catch { misses.append("Handoff: " + error.localizedDescription) }
    if state?.selection == [leaf.id] { try await press(190, 130, pair, flags: [.shift]) }
    guard state?.selection == pair else { throw Failure("Missing nested pair") }
    do { try await press(110, 90, [leaf.id], twice: true, between: true) }
    catch { misses.append("Intervening pan: " + error.localizedDescription) }
    if !misses.isEmpty { throw Failure(misses.joined(separator: ", ")) }
    guard start == nil && state?.undo == nil else { throw Failure("Retained handoff drag") }
    print("nested frame passed")
  }

  private func checkTrialChildShift() async throws {
    guard let window, let rows = state?.rows, rows.count == 2, let children = rows[0].parts,
          children.count == 4 else { throw Failure("Expected child selection scene") }
    let first = children[0].id, second = children[1].id, sibling = rows[1].id
    @MainActor func press(_ x: CGFloat, _ y: CGFloat, _ expected: [String], shift: Bool = true, revision: Int = 0) async throws {
      let box = project(rows[0].box)
      let p = convert(CGPoint(x: box.minX + x, y: box.minY + y), to: nil)
      let event = NSEvent.mouseEvent(with: .leftMouseDown, location: p, modifierFlags: shift ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      mouseDown(with: event)
      release(event)
      try await settle()
      guard state?.selection == expected, state?.revision == revision, state?.dirty == (revision > 0)
        else { throw Failure(revision == 0 ? "Child Shift selection" : "Child after X edit") }
    }
    try await press(125, 55, [second], shift: false)
    try await press(55, 55, [second, first])
    try await press(125, 55, [first])
    try await press(125, 130, [first, sibling])
    try await press(55, 55, [sibling])
    try await press(55, 55, [sibling, first])
    apply(["kind": "select", "ids": [rows[0].id]])
    try await settle()
    try await press(55, 55, [first])
    try await press(125, 130, [sibling], shift: false)
    try type("156", into: xField)
    guard window.makeFirstResponder(self), busy else { throw Failure("Expected pending X edit") }
    try await press(55, 55, [sibling, first], revision: 1)
    guard state?.rows.last?.x == 156 else { throw Failure("Lost X edit") }
    print("child shift passed")
  }

  private func checkTrialPageGuide() async throws {
    guard let window, scale == 1 else { throw Failure("Guide window") }
    @MainActor func fire(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat) {
      let e = NSEvent.mouseEvent(with: type, location: convert(CGPoint(x: x, y: y), to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      switch type {
      case .leftMouseDown: mouseDown(with: e)
      case .leftMouseDragged: mouseDragged(with: e)
      default: mouseUp(with: e)
      }
    }
    for (x, y) in [(18, 90), (80, 15), (80, -1)] {
      fire(.leftMouseDown, 10, 90)
      fire(.leftMouseDragged, CGFloat(x), CGFloat(y))
      fire(.leftMouseUp, 80, 90)
      try await settle()
      guard state?.revision == 0, state?.guides?.isEmpty == true
        else { throw Failure("Guide preview outside canvas") }
    }
    for mode in ["cancel", "return", "outside", "commit"] {
      fire(.leftMouseDown, 10, 90)
      fire(.leftMouseDragged, 70, 90)
      guard start != nil, !busy else { throw Failure("Guide press") }
      if mode == "cancel" { cancelOperation(nil) }
      fire(.leftMouseUp, mode == "return" ? 10 : mode == "outside" ? bounds.width : 71, 90)
      try await settle()
      guard start == nil, state?.revision == (mode == "commit" ? 1 : 0) else { throw Failure("Guide release") }
    }
    guard state?.guides?.first?.axis == "x", state?.guides?.first?.position == 70 - origin.x
      else { throw Failure("Guide X") }
    zoomActive(to: 2)
    try await settle()
    fire(.leftMouseDown, 90, 10)
    fire(.leftMouseDragged, 90, 122)
    fire(.leftMouseUp, 90, 122)
    try await settle()
    guard state?.guides?.count == 2, state?.guides?.last?.axis == "y",
          state?.guides?.last?.position == (122 - origin.y) / 2 else { throw Failure("Guide Y") }
    history("undo")
    try await settle()
    guard state?.guides?.count == 1, state?.revision == 3 else { throw Failure("Page guide undo") }
    print("page guide passed")
  }

  private func checkTrialFrameGuide() async throws {
    guard let window, let frame = state?.rows.first, frame.parts != nil, scale == 1
      else { throw Failure("Missing guide owner") }
    let box = project(frame.box)
    @MainActor func drop(_ x: CGFloat, _ y: CGFloat) async throws {
      let point = CGPoint(x: box.minX + x, y: box.minY + y)
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseDragged, .leftMouseUp] {
        let at = type == .leftMouseDown ? CGPoint(x: 10, y: point.y) : point
        let e = NSEvent.mouseEvent(with: type, location: convert(at, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: e) }
        else if type == .leftMouseDragged { mouseDragged(with: e) }
        else { mouseUp(with: e) }
      }
      try await settle()
    }
    try await drop(55, 55)
    guard state?.rows.first?.guides?.first?.position == 55, state?.guides?.isEmpty == true
      else { throw Failure("Child guide ownership") }
    try await drop(125, 130)
    guard state?.guides?.first?.position == frame.x + 125 else { throw Failure("Sibling guide") }
    if frame.hasPaint == true {
      try await drop(153, 130)
      guard state?.rows.first?.guides?.last?.position == 153 else { throw Failure("Guide hit padding") }
    } else {
      try await drop(400, 50)
      guard state?.revision == 2 else { throw Failure("Read-only guide drop") }
      try await drop(153, 130)
      guard state?.guides?.last?.position == frame.x + 153 else { throw Failure("Clear frame guide") }
    }
    print("frame guide passed")
  }

  private func checkTrialGuideMove() async throws {
    guard let window, let frame = state?.rows.first, frame.parts != nil, scale == 1
      else { throw Failure("Missing guide scene") }
    let box = project(frame.box)
    @MainActor func drag(_ x: CGFloat, _ y: CGFloat, _ end: CGFloat, copy: Bool = false, cancel: Bool = false) async throws {
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseDragged, .leftMouseUp] {
        let at = CGPoint(x: box.minX + (type == .leftMouseDown ? x : end), y: box.minY + y)
        let e = NSEvent.mouseEvent(with: type, location: convert(at, to: nil), modifierFlags: copy ? [.option] : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: e) }
        else if type == .leftMouseDragged { mouseDragged(with: e) }
        else {
          if cancel { cancelOperation(nil) }
          mouseUp(with: e)
        }
      }
      try await settle()
    }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    guard state?.selection == [frame.id] else { throw Failure("Missing guide preselection") }
    apply(["kind": "addPageGuide", "axis": "x", "position": frame.x - 30])
    try await settle()
    guard state?.selection == [] else { throw Failure("Guide creation retained layers") }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    try await drag(-25, 15, 80, cancel: true)
    guard state?.selection == [] else { throw Failure("Guide press retained layers") }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    guard state?.revision == 1 else { throw Failure("Cancelled transfer") }
    try await drag(-25, 15, 80)
    guard state?.guides?.isEmpty == true, state?.rows.first?.guides?.first?.position == 80
      else { throw Failure("Page to frame") }
    try await drag(80, 206, 180)
    guard state?.revision == 2 else { throw Failure("Guide segment overreach") }
    try await drag(80, 15, 95)
    try await drag(95, 15, 140, copy: true)
    guard state?.rows.first?.guides?.map({ $0.position }) == [95, 140] else { throw Failure("Guide copy") }
    try await drag(140, 15, 340)
    guard state?.guides?.first?.position == frame.x + 340, state?.rows.first?.guides?.count == 1
      else { throw Failure("Frame to page") }
    try await drag(340, 15, 10 - box.minX)
    guard state?.guides?.isEmpty == true, state?.revision == 6 else { throw Failure("Guide remove") }
    history("undo")
    try await settle()
    guard state?.guides?.first?.position == frame.x + 340 else { throw Failure("Guide removal undo") }
    try await drag(340, 15, -40 - box.minX, copy: true)
    guard state?.revision == 7 else { throw Failure("Overshoot copy") }
    try await drag(340, 15, -40 - box.minX)
    guard state?.guides?.isEmpty == true else { throw Failure("Ruler overshoot") }
    history("undo")
    try await settle()
    guard state?.guides?.first?.position == frame.x + 340 else { throw Failure("Overshoot undo") }
    guard window.makeFirstResponder(self) else { throw Failure("Guide keyboard focus") }
    @MainActor func press(_ code: UInt16, repeatKey: Bool = false, shift: Bool = false) async throws {
      let text = code == 51 ? "\u{7f}" : "\u{f728}"
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: repeatKey, keyCode: code)!)
      try await settle()
    }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    try await drag(340, 15, 340)
    guard state?.selection == [] else { throw Failure("Guide click retained layers") }
    try await press(51, repeatKey: true)
    guard state?.guides?.count == 1 else { throw Failure("Guide key repeat") }
    try await press(51)
    guard state?.guides?.isEmpty == true, state?.rows.first?.guides?.count == 1
      else { throw Failure("Page guide Backspace") }
    try await drag(95, 15, 140, copy: true)
    try await press(117)
    guard state?.rows.first?.guides?.map({ $0.position }) == [95]
      else { throw Failure("Frame copy Delete") }
    try await drag(95, 15, 95)
    guard shortcut("G", code: 5, flags: [.shift]), shortcut("G", code: 5, flags: [.shift])
      else { throw Failure("Guide visibility keys") }
    try await press(51)
    guard state?.rows.first?.guides?.count == 1 else { throw Failure("Stale guide key") }
    for key: UInt16 in [53, 117] {
      apply(["kind": "select", "ids": [frame.id]])
      try await settle()
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let at = CGPoint(x: box.minX + 95, y: box.minY + 15)
        let e = NSEvent.mouseEvent(with: type, location: convert(at, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: e) } else { mouseUp(with: e) }
      }
      guard busy else { throw Failure("Missing pending layer clear") }
      try await press(key)
      if key == 53 {
        try await press(51)
        guard state?.rows.first?.guides?.count == 1 else { throw Failure("Lost immediate Escape") }
      } else {
        // Empty frame guide lists are omitted by session.mjs.
        guard state?.revision == 13, state?.rows.first?.id == frame.id,
              state?.rows.first?.guides == nil else { throw Failure("Lost immediate Delete") }
      }
    }
    for code: UInt16 in [51, 117] {
      history("undo")
      try await settle()
      guard state?.rows.first?.guides?.map({ $0.position }) == [95] else { throw Failure("Guide key undo") }
      try await drag(95, 15, 95)
      try await press(code, repeatKey: true, shift: true)
      guard state?.rows.first?.guides?.count == 1 else { throw Failure("Modified guide repeat") }
      try await press(code, shift: true)
      guard state?.rows.first?.id == frame.id, state?.rows.first?.guides == nil,
            state?.revision == (code == 51 ? 15 : 17) else { throw Failure("Modified guide deletion") }
    }
    print("guide move passed")
  }

  private func checkTrialGuideLines() async throws {
    guard let window, let frame = state?.rows.first, frame.parts != nil, scale == 1
      else { throw Failure("Expected guide frame") }
    let box = project(frame.box)
    @MainActor func patches() throws -> [Data] {
      try [(80, 10), (80, 215), (-15, 75), (12, 75)].map { x, y in
        let area = CGRect(x: box.minX + CGFloat(x) - 3, y: box.minY + CGFloat(y) - 3, width: 6, height: 6)
        guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Guide crop") }
        cacheDisplay(in: area, to: rep)
        guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Guide patch") }
        return data
      }
    }
    guard window.makeFirstResponder(self) else { throw Failure("Guide focus") }
    @MainActor func escapeGuide() {
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
    }
    let blank = try patches()
    apply(["kind": "addPageGuide", "axis": "y", "position": frame.y + 75])
    try await settle()
    @MainActor func labels() throws -> [Data] {
      try [CGRect(x: box.minX + 60, y: 0, width: 40, height: 19),
           CGRect(x: 0, y: box.minY + 35, width: 19, height: 40)].map { area in
        guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Guide scale") }
        cacheDisplay(in: area, to: rep)
        guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Guide label") }
        return data
      }
    }
    let pageLabels = try labels()
    let selectedPage = try patches()
    escapeGuide()
    let plain = try labels()
    guard pageLabels[0] == plain[0], pageLabels[1] != plain[1] else { throw Failure("Page guide position") }
    let page = try patches()
    guard selectedPage[2] != page[2] else { throw Failure("Page guide selection") }
    guard page[0...1] == blank[0...1], page[2] != blank[2], page[3] != blank[3]
      else { throw Failure("Page guide line") }
    apply(["kind": "addFrameGuide", "id": frame.id, "axis": "x", "position": 80])
    try await settle()
    let frameLabels = try labels()
    guard frameLabels[0] != plain[0], frameLabels[1] == plain[1] else { throw Failure("Frame guide position") }
    let selectedFrame = try patches()
    escapeGuide()
    let both = try patches()
    guard selectedFrame[0] != both[0] else { throw Failure("Frame guide selection") }
    guard both[0] != page[0], both[1...] == page[1...], state?.revision == 2
      else { throw Failure("Frame guide segment") }
    guard window.makeFirstResponder(self), shortcut("G", code: 5, flags: [.shift]),
          try patches() == blank, shortcut("G", code: 5, flags: [.shift]),
          try patches() == both, state?.revision == 2 else { throw Failure("Guide visibility") }
    history("undo")
    try await settle()
    guard try patches() == page else { throw Failure("Frame guide undo") }
    history("redo")
    try await settle()
    guard try patches() == both else { throw Failure("Frame guide redo") }
    @MainActor func hoverAt(_ x: CGFloat, _ y: CGFloat) {
      let at = convert(CGPoint(x: box.minX + x, y: box.minY + y), to: nil)
      mouseMoved(with: NSEvent.mouseEvent(with: .mouseMoved, location: at, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 0, pressure: 0)!)
    }
    hoverAt(85, 10)
    guard try labels() == frameLabels else { throw Failure("Frame hover position") }
    let over = try patches()
    guard over[0] != both[0], over[1...] == both[1...] else { throw Failure("Frame guide hover") }
    hoverAt(80, 206)
    guard try patches() == both else { throw Failure("Frame guide hover extent") }
    hoverAt(80, 75)
    guard try labels() == pageLabels else { throw Failure("Page hover position") }
    let crossing = try patches()
    guard crossing[0] == both[0], crossing[2] != both[2], crossing[3] != both[3]
      else { throw Failure("Page guide tie") }
    hoverAt(40, 75)
    guard hover == nil else { throw Failure("Guide and child hover") }
    hoverAt(40, 69)
    guard hover != nil, try patches() == both else { throw Failure("Lost child hover") }
    print("guide lines passed")
  }

  private func checkTrialFrameBox() async throws {
    guard let window, let rows = state?.rows, rows.count == 2, let children = rows[0].parts,
          children.count == 4 else { throw Failure("Expected scoped marquee scene") }
    @MainActor func drag(_ x: CGFloat, _ y: CGFloat, _ tx: CGFloat, _ ty: CGFloat) async throws {
      @MainActor func event(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat) -> NSEvent {
        let p = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
        return NSEvent.mouseEvent(with: type, location: convert(p, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      }
      mouseDown(with: event(.leftMouseDown, x, y))
      mouseDragged(with: event(.leftMouseDragged, tx, ty))
      mouseUp(with: event(.leftMouseUp, tx, ty))
      try await settle()
    }
    try await drag(60, 40, 340, 180)
    guard state?.selection == [children[0].id, children[1].id] else { throw Failure("Child scope") }
    try await drag(350, 40, 60, 180)
    guard state?.selection == [children[0].id, children[1].id] else { throw Failure("Right frame edge") }
    try await drag(60, 230, 340, 40)
    guard state?.selection == [children[0].id, children[1].id] else { throw Failure("Bottom frame edge") }
    try await drag(370, 250, 100, 50)
    guard state?.selection == [rows[1].id] else { throw Failure("Partial frame") }
    try await drag(370, 250, 40, 20)
    guard state?.selection == rows.map({ $0.id }), state?.revision == 0, state?.dirty == false
      else { throw Failure("Enclosed frame") }
    print("frame box passed")
  }

  private func checkTrialSelectionKeys() async throws {
    guard let window, let frame = state?.rows.first, let parts = frame.parts,
          parts.count == 4, window.makeFirstResponder(self) else { throw Failure("Expected frame children") }
    @MainActor func press(_ code: UInt16, shift: Bool = false, repeating: Bool = false) async throws {
      let text = code == 48 ? (shift ? "\u{19}" : "\t") : code == 53 ? "\u{1b}" : "\r"
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text,
        isARepeat: repeating, keyCode: code)!)
      try await settle()
    }
    @MainActor func rapidTabs() async throws {
      for _ in 0..<2 {
        window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: "\t", charactersIgnoringModifiers: "\t", isARepeat: false, keyCode: 48)!)
      }
      guard busy, window.firstResponder === self else { throw Failure("Sibling Tab lost focus") }
      try await settle()
    }
    apply(["kind": "select", "ids": [parts[0].id]])
    try await settle()
    try await rapidTabs()
    guard state?.selection == [parts[3].id], window.firstResponder === self
      else { throw Failure("Single pane pending Tab") }
    try await press(48, repeating: true)
    guard state?.selection == [parts[2].id] else { throw Failure("Held sibling Tab") }
    try await press(48, shift: true, repeating: true)
    try await press(36, shift: true, repeating: true)
    guard state?.selection == [parts[3].id] else { throw Failure("Held reverse Tab or Return") }
    apply(["kind": "select", "ids": [parts[0].id]])
    try await settle()
    for (shift, index) in [(false, 3), (false, 2), (true, 3), (true, 0)] {
      try await press(48, shift: shift)
      guard state?.selection == [parts[index].id], window.firstResponder === self,
            state?.revision == 0, state?.dirty == false else { throw Failure("Sibling Tab") }
    }
    guard let sibling = state?.rows.last, sibling.id != frame.id else { throw Failure("Missing sibling") }
    apply(["kind": "select", "ids": [parts[0].id, sibling.id]])
    try await settle()
    try await press(48)
    guard state?.selection == [frame.id] else { throw Failure("Sibling ancestor") }
    try await press(48, shift: true)
    guard state?.selection == [sibling.id] else { throw Failure("Sibling reverse") }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    try await press(36)
    guard state?.selection == parts.map(\.id), xField.isEnabled, yField.isEnabled
      else { throw Failure("Return did not select children") }
    guard title.stringValue == "First, Second, Locked, Hidden",
          xField.stringValue.isEmpty, yField.doubleValue == 30 else { throw Failure("Single-layer inspector") }
    try await press(36, shift: true)
    guard title.stringValue == frame.name, !xField.stringValue.isEmpty,
          state?.selection == [frame.id] else { throw Failure("Expected one parent") }
    try await press(53)
    guard state?.selection == [], state?.revision == 0, state?.dirty == false
      else { throw Failure("Expected cleared selection") }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    for (key, shift, ids) in [(36, false, parts.map(\.id)), (36, true, [frame.id]), (53, false, [])] {
      wheelInput(at: CGPoint(x: 100, y: 130), dx: 1, dy: 2, flags: [])
      guard busy else { throw Failure("Missing wheel request") }
      try await press(UInt16(key), shift: shift)
      guard state?.selection == ids, state?.revision == 0, state?.dirty == false
        else { throw Failure("Selection key lost during wheel") }
    }
    for hidden in [true, false] {
      wheelInput(at: CGPoint(x: 100, y: 130), dx: 1, dy: 2, flags: [])
      guard busy else { throw Failure("Missing wheel before panel shortcut") }
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.command],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\\", charactersIgnoringModifiers: "\\",
        isARepeat: false, keyCode: 42)!)
      try await settle()
      guard panelsHidden == hidden, state?.revision == 0, state?.dirty == false
        else { throw Failure("Panel shortcut lost during wheel") }
    }
    split(down: false)
    try await settle()
    guard panes.count == 2, state?.activePane == 1 else { throw Failure("Missing key split") }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    try await rapidTabs()
    guard state?.paneSelections == [[], [sibling.id]] else { throw Failure("Pending sibling step") }
    try await press(48, shift: true)
    guard state?.selection == [frame.id] else { throw Failure("Stale sibling guard") }
    try await press(53)
    try await press(48)
    guard window.firstResponder === handles.first, window.makeFirstResponder(self)
      else { throw Failure("Missing divider traversal") }
    apply(["kind": "select", "ids": [frame.id]])
    try await settle()
    let left = CGPoint(x: panes[0].bounds.midX, y: panes[0].bounds.midY)
    let before = panes[0].origin
    for (key, ids) in [(36, parts.map(\.id)), (53, [])] {
      wheelInput(at: left, dx: 5, dy: 0, flags: [])
      guard busy, state?.activePane == 1 else { throw Failure("Missing left pan") }
      try await press(UInt16(key))
      guard state?.activePane == 1, state?.paneSelections == [[], ids],
            state?.revision == 0, state?.dirty == false
        else { throw Failure("Wheel stole keyboard selection") }
    }
    guard panes[0].origin == CGPoint(x: before.x + 20, y: before.y)
      else { throw Failure("Lost left pan") }
    print("selection keys passed")
  }

  private func checkTrialMoveThreshold() async throws {
    guard let window, let row = state?.rows.first, scale == 1 else { throw Failure("Expected rectangle") }
    @MainActor func fire(_ type: NSEvent.EventType, _ dx: CGFloat, _ dy: CGFloat, shift: Bool = false, bypass: Bool = false) {
      let box = project(row.box)
      let point = convert(CGPoint(x: box.midX + dx, y: box.midY + dy), to: nil)
      let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: shift ? [.shift] : bypass ? [.control] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      switch type {
      case .leftMouseDown: mouseDown(with: event)
      case .leftMouseDragged: mouseDragged(with: event)
      default: mouseUp(with: event)
      }
    }
    if trial.hasPrefix("pixel-snap-") {
      guard window.makeFirstResponder(self) else { throw Failure("Pixel snap focus") }
      apply(["kind": "select", "ids": [row.id]])
      try await settle()
      let first = trial == "pixel-snap-disable"
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 12.25, -5.5)
      let rounded = CGPoint(x: 12, y: -5)
      let exact = CGPoint(x: 12.25, y: -5.5)
      guard preview?.origin == (first ? rounded : exact) else { throw Failure("Pixel snap preference") }
      cancelOperation(nil)
      guard shortcut("'", code: 39, flags: first ? [.command, .shift] : [.control, .shift])
        else { throw Failure("Pixel snap shortcut") }
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 12.25, -5.5)
      fire(.leftMouseUp, 12.25, -5.5)
      try await settle()
      guard state?.selected?.box.origin == (first ? exact : rounded) else { throw Failure("Pixel snap commit") }
      guard let menu = zoomMenus.first?.menu,
            let item = menu.item(withTitle: "Snap to pixel grid"),
            item.state == (first ? .off : .on) else { throw Failure("Pixel snap menu") }
      let zoom = scale
      menu.performActionForItem(at: menu.index(of: item))
      guard item.state == (first ? .on : .off), !busy, scale == zoom,
            zoomMenus.allSatisfy({ $0.menu?.item(withTitle: item.title)?.state == item.state })
        else { throw Failure("Pixel snap checkmarks") }
      menu.performActionForItem(at: menu.index(of: item))
      guard item.state == (first ? .off : .on), state?.revision == 1
        else { throw Failure("Pixel snap restore") }
      print("pixel snap passed")
      return
    }
    if trial == "object-snap" {
      guard state?.rows.last?.x == 160 else { throw Failure("Object target") }
      apply(["kind": "select", "ids": [row.id]])
      try await settle()
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 55, 5)
      guard preview?.origin == CGPoint(x: 55, y: 5) else { throw Failure("Object threshold") }
      fire(.leftMouseDragged, 57, 3)
      guard preview?.origin == CGPoint(x: 60, y: 0) else { throw Failure("Object edges") }
      fire(.leftMouseDragged, 57, 3, bypass: true)
      guard preview?.origin == CGPoint(x: 57, y: 3) else { throw Failure("Object bypass") }
      fire(.leftMouseDragged, 109, 98)
      guard preview?.origin == CGPoint(x: 109, y: 100) else { throw Failure("Object anchors") }
      fire(.leftMouseDragged, 57, 3)
      fire(.leftMouseUp, 57, 3)
      try await settle()
      guard state?.selected?.box.origin == CGPoint(x: 60, y: 0) else { throw Failure("Object commit") }
      history("undo")
      try await settle()
      apply(["kind": "addPageGuide", "axis": "x", "position": 155])
      try await settle()
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 59, 3)
      guard preview?.origin == CGPoint(x: 55, y: 0) else { throw Failure("Page guide precedence") }
      cancelOperation(nil)
      fire(.leftMouseUp, 59, 3)
      try await settle()
      guard state?.rows.first?.x == 0 else { throw Failure("Object cancellation") }
      print("object snap passed")
      return
    }
    if trial == "guide-snap" {
      let target = row.box.maxX + 20
      apply(["kind": "addPageGuide", "axis": "x", "position": target])
      try await settle()
      apply(["kind": "select", "ids": [row.id]])
      try await settle()
      @MainActor func strip() throws -> Data {
        let at = project(row.box).maxX + 20
        let area = CGRect(x: at - 3, y: project(row.box).maxY + 25, width: 6, height: 10)
        guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Guide snap image") }
        cacheDisplay(in: area, to: rep)
        return rep.representation(using: .png, properties: [:])!
      }
      let idle = try strip()
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 15, 0)
      guard preview?.minX == row.x + 15, try strip() == idle else { throw Failure("Guide snap threshold") }
      fire(.leftMouseDragged, 17, 0)
      guard preview?.maxX == target else { throw Failure("Guide snap edge") }
      guard let feedback = NSBitmapImageRep(data: try strip()),
            let pink = feedback.colorAt(x: feedback.pixelsWide / 2, y: feedback.pixelsHigh / 2)?.usingColorSpace(.sRGB),
            pink.redComponent > 0.8, pink.blueComponent - pink.greenComponent > 0.15
        else { throw Failure("Covered guide snap feedback") }
      fire(.leftMouseDragged, 17.25, 0, bypass: true)
      guard preview?.minX == row.x + 17.25 else { throw Failure("Fractional Control bypass") }
      fire(.leftMouseDragged, 17, 0, bypass: true)
      guard preview?.minX == row.x + 17, try strip() == idle else { throw Failure("Guide snap bypass") }
      fire(.leftMouseDragged, 17 + row.box.width, 0)
      guard preview?.minX == target else { throw Failure("Guide snap start") }
      fire(.leftMouseDragged, 17 + row.box.width / 2, 0)
      guard preview?.midX == target else { throw Failure("Guide snap center") }
      fire(.leftMouseUp, 17 + row.box.width / 2, 0)
      try await settle()
      guard state?.selected?.box.midX == target, try strip() == idle else { throw Failure("Guide snap commit") }
      history("undo")
      try await settle()
      guard state?.rows.first?.x == row.x else { throw Failure("Guide snap undo") }
      print("guide snap passed")
      return
    }
    if trial == "switch-pending" {
      let id = active
      apply(["kind": "select", "ids": [String]()])
      try await settle()
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 18, 0)
      guard busy, preview != nil else { throw Failure("Missing pending move") }
      requestActivation(id, focusTab: false)
      requestActivation("unknown", focusTab: false)
      guard preview != nil, afterEdit == nil else { throw Failure("Invalid pending switch") }
      requestActivation("", focusTab: false)
      fire(.leftMouseUp, 18, 0)
      try await settle()
      guard active.isEmpty, preview == nil, start == nil else { throw Failure("Pending move not cancelled") }
      activate(id)
      try await settle()
      guard state?.selection == [row.id], state?.revision == 0, state?.selected?.x == row.x,
            state?.dirty == false, state?.undo == nil else { throw Failure("Pending move committed") }
      print("switch pending passed")
      return
    }
    if trial == "switch-move" {
      let id = active
      apply(["kind": "select", "ids": [row.id]])
      try await settle()
      let initial = singlePane
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 18, 0)
      guard preview?.minX == row.x + 18 else { throw Failure("Missing switch preview") }
      activate(id)
      guard preview != nil else { throw Failure("Same tab cancelled move") }
      activate("")
      guard active.isEmpty, start == nil, preview == nil else { throw Failure("Tab switch during move") }
      activate(id)
      try await settle()
      fire(.leftMouseUp, 18, 0)
      try await settle()
      guard active == id, singlePane == initial, state?.selection == [row.id],
            state?.revision == 0, state?.selected?.x == row.x, state?.dirty == false,
            state?.undo == nil else { throw Failure("Move leaked after switching") }
      fire(.leftMouseDown, 0, 0)
      fire(.leftMouseDragged, 8, 0)
      fire(.leftMouseUp, 8, 0)
      try await settle()
      guard state?.revision == 1, state?.selected?.x == row.x + 8 else { throw Failure("Move after switch") }
      print("switch move passed")
      return
    }
    if trial == "first-move" {
      for mode in ["cancel", "fast", "slow"] {
        if mode != "cancel" {
          apply(["kind": "select", "ids": [String]()])
          try await settle()
        }
        guard state?.selection == [] else { throw Failure("Expected empty selection") }
        let offset: CGFloat = mode == "slow" ? 18 : 0
        fire(.leftMouseDown, offset, 0)
        if mode == "slow" { try await settle() }
        fire(.leftMouseDragged, offset + 18, 0)
        guard preview?.minX == row.x + offset + 18 else { throw Failure("Missing first preview") }
        if mode == "cancel" { cancelOperation(nil) }
        fire(.leftMouseUp, offset + 21, 0)
        try await settle()
        let count = mode == "cancel" ? 0 : (mode == "fast" ? 1 : 2)
        guard state?.selection == [row.id], state?.revision == count,
              state?.selected?.x == row.x + CGFloat(count * 18), start == nil, preview == nil
          else { throw Failure("First drag " + mode) }
      }
      history("undo")
      try await settle()
      guard state?.rows.first?.x == row.x + 18 else { throw Failure("First drag undo") }
      print("first move passed")
      return
    }
    fire(.leftMouseDown, 0, 0)
    fire(.leftMouseUp, 0, 0)
    try await settle()
    guard state?.selected?.id == row.id else { throw Failure("Initial selection") }
    fire(.leftMouseDown, 0, 0)
    fire(.leftMouseDragged, 2, 2)
    fire(.leftMouseUp, 2, 2)
    try await settle()
    guard state?.revision == 0 else { throw Failure("Moved below threshold") }
    fire(.leftMouseDown, 0, 0)
    fire(.leftMouseUp, 10, 0)
    try await settle()
    guard state?.revision == 0 else { throw Failure("Moved without a drag") }
    fire(.leftMouseDown, 0, 0)
    fire(.leftMouseDragged, 3, 0)
    fire(.leftMouseDragged, 1, 0)
    fire(.leftMouseUp, 1, 0)
    try await settle()
    guard state?.revision == 1, state?.selected?.x == row.x + 1 else { throw Failure("Lost threshold") }
    fire(.leftMouseDown, 1, 0)
    fire(.leftMouseDragged, 9, 8, shift: true)
    fire(.leftMouseUp, 9, 8)
    try await settle()
    guard state?.revision == 2, state?.selected?.x == row.x + 9, state?.selected?.y == row.y
      else { throw Failure("Shift tie") }
    fire(.leftMouseDown, 9, 0)
    fire(.leftMouseDragged, 5, -7, shift: true)
    fire(.leftMouseUp, 5, -7, shift: true)
    try await settle()
    guard state?.revision == 3, state?.selected?.x == row.x + 9, state?.selected?.y == row.y - 7
      else { throw Failure("Shift vertical") }
    fire(.leftMouseDown, 9, -7)
    fire(.leftMouseDragged, 19, -7)
    NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
    fire(.leftMouseUp, 19, -7)
    try await settle()
    guard state?.revision == 3, state?.selected?.x == row.x + 9
      else { throw Failure("Committed move after focus loss") }
    fire(.leftMouseDown, 9, -7)
    fire(.leftMouseDragged, 13, -7)
    fire(.leftMouseUp, 13, -7)
    try await settle()
    guard state?.revision == 4, state?.selected?.x == row.x + 13
      else { throw Failure("Lost next move after focus loss") }
    let previous = state?.revision
    fire(.leftMouseDown, 9, -7)
    fire(.leftMouseDragged, 19, -2)
    fire(.leftMouseUp, 19, -2, shift: true)
    try await settle()
    guard state?.revision == (previous ?? 0) + 1, state?.selected?.y == row.y - 2
      else { throw Failure("Shift pressed at rest") }
    print("move threshold passed")
  }

  private func checkTrialMixedCard() async throws {
    guard let window, let rows = state?.rows, rows.count == 3, rows[2].frame == true
      else { throw Failure("Expected mixed frame scene") }
    let rect = rows[1], card = rows[2]
    @MainActor func check(_ row: Layer, _ ids: [String], drag: Bool = false, shift: Bool = true) async throws {
      let box = project(row.box)
      func event(_ type: NSEvent.EventType, _ dx: CGFloat) -> NSEvent {
        let point = convert(CGPoint(x: box.midX + dx, y: box.midY), to: nil)
        return NSEvent.mouseEvent(with: type, location: point, modifierFlags: shift ? [.shift] : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      }
      mouseDown(with: event(.leftMouseDown, 0))
      if drag { mouseDragged(with: event(.leftMouseDragged, 12)) }
      mouseUp(with: event(.leftMouseUp, drag ? 12 : 0))
      try await settle()
      guard state?.selection == ids, state?.revision == 0, start == nil, preview == nil
        else { throw Failure("Mixed card selection") }
    }
    let area = project(card.box)
    for (x, y, ids) in [(area.maxX, area.midY, [card.id]), (area.maxX + 1, area.midY, []),
                        (area.midX, area.maxY, [card.id])] {
      let down = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(CGPoint(x: x, y: y), to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      mouseDown(with: down)
      release(down)
      try await settle()
      guard state?.selection == ids else { throw Failure("Card edge") }
    }
    try await check(rect, [rect.id], shift: false)
    try await check(card, [rect.id, card.id])
    try await check(rect, [rect.id, card.id], drag: true)
    try await check(rect, [card.id])
    try await check(rect, [card.id, rect.id], drag: true)
    try await check(card, [rect.id])
    for shift in [false, true] {
      let old = state?.revision ?? 0
      try type(shift ? "149" : "144", into: yField)
      if shift {
        guard window.makeFirstResponder(self), busy else { throw Failure("Expected pending Y") }
      }
      let down = NSEvent.mouseEvent(with: .leftMouseDown,
        location: convert(CGPoint(x: area.midX, y: area.midY), to: nil), modifierFlags: shift ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      mouseDown(with: down)
      release(down)
      try await settle()
      guard state?.revision == old + 1, state?.rows[1].y == (shift ? 149 : 144),
            state?.selection == (shift ? [rect.id, card.id] : [card.id]), start == nil
        else { throw Failure("Card after Y edit") }
      apply(["kind": "select", "ids": [rect.id]])
      try await settle()
    }
    print("mixed card passed")
  }

  private func checkTrialCardInspector() async throws {
    guard let window, let rows = state?.rows, rows.count == 3, rows[2].frame == true
      else { throw Failure("Expected mixed frame scene") }
    split(down: false)
    try await settle()
    apply(["kind": "select", "ids": [rows[1].id]])
    try await settle()
    for (x, ids) in [(160, [rows[2].id]), (170, [])] {
      try type(String(x), into: xField)
      let box = panes[0].project(rows[2].box)
      let point = convert(CGPoint(x: box.midX, y: box.midY), to: nil)
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: [.shift],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
      try await settle()
      guard state?.activePane == 0, state?.paneSelections == [ids, [rows[1].id]],
            state?.rows[1].x == CGFloat(x) else { throw Failure("Shift lost inspector or activation") }
      paneCommand("focusPane", index: 1)
      try await settle()
    }
    guard state?.revision == 2 else { throw Failure("Expected two edits") }
    print("card inspector passed")
  }

  private func checkTrialHugCard() async throws {
    guard let window, let frame = state?.rows.first, frame.width == 224, frame.height == 124,
          let child = frame.contents?.first, child.name == "Wide" else { throw Failure("Hug box") }
    for (x, id) in [(175, child.id), (220, frame.id)] {
      let point = project(CGRect(x: CGFloat(x), y: 80, width: 0, height: 0)).origin
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
      try await settle()
      guard state?.selection == [id], state?.dirty == false, state?.revision == 0
        else { throw Failure("Hug selection") }
    }
    print("hug card passed")
  }

  private func checkTrialFrameCards500() async throws {
    guard let window, let rows = state?.rows, rows.count == (trial == "frame-cards-500" ? 50 : 200)
      else { throw Failure("Expected all frame cards") }
    try profileCardHits(rows)
    _ = try await selectCardLabel(rows, window: window)
    for row in [rows[1], rows[rows.count - 1]] {
      let box = project(row.box)
      let point = convert(CGPoint(x: box.maxX - singlePane.scale, y: box.midY), to: nil)
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
      try await settle()
      guard state?.selection == [row.id], state?.revision == 0,
            xField.isEnabled, yField.isEnabled else { throw Failure("Expected movable card") }
    }
    var second = project(rows[1].box)
    @MainActor func shift(_ type: NSEvent.EventType, _ offset: CGFloat = 0) {
      let point = convert(CGPoint(x: second.maxX - second.width / 240 + offset, y: second.midY), to: nil)
      let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: [.shift],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      if type == .leftMouseDown { mouseDown(with: event) }
      else if type == .leftMouseDragged { mouseDragged(with: event) }
      else { mouseUp(with: event) }
    }
    shift(.leftMouseDown)
    shift(.leftMouseUp)
    try await settle()
    let pair = [rows[rows.count - 1].id, rows[1].id]
    guard state?.selection == pair else { throw Failure("Expected two cards") }
    shift(.leftMouseDown)
    shift(.leftMouseDragged, 3)
    shift(.leftMouseDragged)
    shift(.leftMouseUp)
    try await settle()
    guard state?.selection == pair else { throw Failure("Removed card after drag") }
    shift(.leftMouseDown)
    cancelOperation(nil)
    shift(.leftMouseUp)
    try await settle()
    guard state?.selection == pair else { throw Failure("Cancelled card removal") }
    shift(.leftMouseDown)
    shift(.leftMouseUp)
    try await settle()
    guard state?.selection == [pair[0]], state?.revision == 0, state?.dirty == false
      else { throw Failure("Expected Shift removal") }
    split(down: false)
    try await settle()
    guard panes.count == 2, state?.activePane == 1 else { throw Failure("Expected split cards") }
    second = panes[0].project(rows[1].box)
    shift(.leftMouseDown)
    shift(.leftMouseUp)
    try await settle()
    guard state?.activePane == 0, state?.paneSelections == [pair, []]
      else { throw Failure("Inactive card addition") }
    paneCommand("focusPane", index: 1)
    try await settle()
    guard state?.activePane == 1 else { throw Failure("Expected right pane") }
    shift(.leftMouseDown)
    shift(.leftMouseDragged, 3)
    shift(.leftMouseDragged)
    shift(.leftMouseUp)
    try await settle()
    guard state?.activePane == 0, state?.paneSelections == [pair, []]
      else { throw Failure("Inactive card drag removed a member") }
    paneCommand("focusPane", index: 1)
    try await settle()
    guard state?.activePane == 1 else { throw Failure("Expected right pane before removal") }
    shift(.leftMouseDown)
    shift(.leftMouseUp)
    try await settle()
    guard state?.activePane == 0, state?.paneSelections == [[pair[0]], []],
          state?.revision == 0, state?.dirty == false else { throw Failure("Inactive card removal") }
    print(trial + " passed")
  }

  private func checkTrialTurnclip() async throws {
    guard let window, let frame = state?.rows.first else { throw Failure("Missing frame") }
    @MainActor func press(_ x: CGFloat) async throws {
      let target = CGRect(x: frame.x + x, y: frame.y + 40, width: 0, height: 0)
      let point = convert(project(target).origin, to: nil)
      let click = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      mouseDown(with: click)
      release(click)
      try await settle()
    }
    try await press(195)
    guard let child = state?.selected, child.name == "Inner", child.id != frame.id,
          !xField.isEnabled, !yField.isEnabled, xField.doubleValue == 190, yField.doubleValue == 20
      else { throw Failure("Expected read-only rotated child") }
    try await press(170)
    guard state?.selection == [] else { throw Failure("Frame intercepted empty space") }
    try await press(200)
    guard state?.selection == [child.id] else { throw Failure("Child on frame edge") }
    try await press(170)
    try await press(215)
    guard state?.selection == (trial == "turnclip" ? [] : [child.id]), state?.revision == 0
      else { throw Failure("Child clip boundary") }
    print(trial + " passed")
  }

  private func checkTrialTurnedRectangle() async throws {
    guard let window, let row = state?.rows.first, abs(row.worldBox.width - 40) < 0.001,
          abs(row.worldBox.height - 160) < 0.001 else { throw Failure("Wrong rotated bounds") }
    let box = project(row.worldBox)
    let point = convert(CGPoint(x: box.midX, y: box.minY + 20), to: nil)
    let click = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: click)
    release(click)
    try await settle()
    guard state?.selection == [row.id], state?.revision == 0 else { throw Failure("Rotated hit") }
    guard xField.doubleValue == 60, yField.doubleValue == -60 else { throw Failure("Turned position") }
    try type("76.126", into: xField)
    window.makeFirstResponder(self)
    try await settle()
    guard let moved = state?.selected, abs(moved.x - 16.126) < 0.000001,
          xField.doubleValue == 76.13, yField.doubleValue == -60 else { throw Failure("Panel move") }
    try type("76.13", into: xField)
    window.makeFirstResponder(self)
    try await settle()
    guard state?.revision == 1, state?.selected?.x == moved.x else { throw Failure("Rounded stored value") }
    print("turned rectangle passed")
  }

  private func checkTrialShiftMove() async throws {
    guard let window, let rows = state?.rows, rows.count == 3 else { throw Failure("Missing stack") }
    let first = rows[0], second = rows[1]
    let ids = [first.id, second.id]
    var box = project(first.box)
    @MainActor func fire(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat = 0, shift: Bool = false) {
      let point = convert(CGPoint(x: box.minX + x, y: box.midY + y), to: nil)
      let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: shift ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      switch type {
      case .leftMouseDown: mouseDown(with: event)
      case .leftMouseDragged: mouseDragged(with: event)
      default: mouseUp(with: event)
      }
    }
    if trial == "split-box" {
      apply(["kind": "select", "ids": [first.id]])
      try await settle()
      split(down: false)
      try await settle()
      guard panes.count == 2, let divider = handles.first, !divider.isHidden else {
        throw Failure("Expected marquee divider")
      }
      box = panes[0].project(first.box)
      for cancel in [true, false] {
        fire(.leftMouseDown, 260, 80)
        fire(.leftMouseDragged, 20, 30)
        guard start != nil, state?.activePane == 1, state?.paneSelections == [[first.id], []]
          else { throw Failure("Early marquee activation") }
        if cancel {
          guard window.makeFirstResponder(divider) else { throw Failure("Divider focus") }
        }
        fire(.leftMouseUp, 20, 30)
        try await settle()
        let expected = cancel ? [first.id] : ids
        guard start == nil, state?.activePane == (cancel ? 1 : 0), state?.paneSelections == [expected, []]
          else { throw Failure("Split marquee focus") }
      }
      fire(.leftMouseDown, 20)
      fire(.leftMouseDragged, 32)
      guard preview != nil, window.makeFirstResponder(divider) else { throw Failure("Move before focus") }
      fire(.leftMouseUp, 32)
      try await settle()
      guard state?.revision == 0, state?.dirty == false, start == nil, preview == nil,
            state?.rows.map({ $0.x }) == [0, 40, 80] else { throw Failure("Committed after divider focus") }
      print("split box passed")
      return
    }
    if trial == "box-select" {
      apply(["kind": "select", "ids": [first.id]])
      try await settle()
      @MainActor func pixels() throws -> Data {
        let rect = CGRect(x: box.minX + 240, y: box.maxY + 8, width: 10, height: 10)
        guard let rep = bitmapImageRepForCachingDisplay(in: rect) else { throw Failure("Missing marquee crop") }
        cacheDisplay(in: rect, to: rep)
        guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing marquee pixels") }
        return data
      }
      let initial = try pixels()
      for mode in ["cancel", "both", "second"] {
        fire(.leftMouseDown, 260, 80)
        fire(.leftMouseDragged, mode == "second" ? 160 : 20, 30)
        guard !busy, start != nil else { throw Failure("Missing local marquee") }
        guard try pixels() != initial else { throw Failure("Invisible marquee") }
        if mode == "both", let rep = bitmapImageRepForCachingDisplay(in: bounds) {
          cacheDisplay(in: bounds, to: rep)
          try rep.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent("marquee.png"))
        }
        if mode == "cancel" { cancelOperation(nil) }
        fire(.leftMouseUp, 0, 0)
        try await settle()
        guard try pixels() == initial else { throw Failure("Stale marquee") }
        let expected = mode == "cancel" ? [first.id] : (mode == "both" ? ids : [second.id])
        guard state?.selection == expected, state?.revision == 0, state?.dirty == false
          else { throw Failure("Marquee " + mode) }
      }
      fire(.leftMouseDown, 260, 80)
      fire(.leftMouseUp, 260, 80)
      try await settle()
      guard state?.selection == [] else { throw Failure("Empty press") }
      print("box select passed")
      return
    }
    if trial == "split-move" {
      apply(["kind": "select", "ids": ids])
      try await settle()
      split(down: false)
      try await settle()
      zoomActive(to: 2)
      try await settle()
      guard panes.map({ $0.scale }) == [1, 2], state?.activePane == 1 else { throw Failure("Split move setup") }
      box = panes[0].project(first.box)
      fire(.leftMouseDown, 20)
      fire(.leftMouseDragged, 38, 7)
      guard preview?.minX == 18 else { throw Failure("Wrong inactive scale") }
      fire(.leftMouseUp, 38, 7)
      try await settle()
      guard state?.activePane == 0, state?.paneSelections == [ids, []],
            state?.rows.map({ $0.x }) == [18, 58, 80],
            state?.rows.map({ $0.y }) == [7, 7, 0], state?.revision == 1
        else { throw Failure("Inactive group move") }
      box = panes[1].project(state!.rows[0].box)
      fire(.leftMouseDown, 40)
      fire(.leftMouseDragged, 60, -8)
      fire(.leftMouseUp, 60, -8)
      try await settle()
      guard state?.activePane == 1, state?.paneSelections == [ids, [first.id]],
            state?.rows.map({ $0.x }) == [28, 58, 80],
            state?.rows.map({ $0.y }) == [3, 7, 0], state?.revision == 2
        else { throw Failure("Inactive single move") }
      box = panes[0].project(state!.rows[0].box)
      fire(.leftMouseDown, 15, shift: true)
      fire(.leftMouseUp, 15)
      try await settle()
      guard state?.activePane == 0, state?.paneSelections == [[second.id], [first.id]], state?.revision == 2
        else { throw Failure("Inactive Shift click") }
      print("split move passed")
      return
    }
    fire(.leftMouseDown, 20)
    fire(.leftMouseUp, 20)
    try await settle()
    fire(.leftMouseDown, 90, shift: true)
    fire(.leftMouseUp, 90)
    try await settle()
    guard state?.selection == ids, xField.isEnabled, xField.stringValue.isEmpty else { throw Failure("Missing Shift add") }
    fire(.leftMouseDown, 20, shift: true)
    fire(.leftMouseDragged, 22, 1)
    fire(.leftMouseUp, 22, 1)
    try await settle()
    guard state?.selection == [second.id], state?.revision == 0 else { throw Failure("Shift remove") }
    fire(.leftMouseDown, 20, shift: true)
    fire(.leftMouseDragged, 29, 6, shift: true)
    fire(.leftMouseUp, 30, 6)
    try await settle()
    guard state?.selection == Array(ids.reversed()), state?.rows.map({ $0.x }) == [9, 49, 80],
          state?.rows.map({ $0.y }) == [0, 0, 0], state?.revision == 1 else { throw Failure("Shift first move") }
    fire(.leftMouseDown, 24, shift: true)
    fire(.leftMouseDragged, 24, 12)
    fire(.leftMouseUp, 24, 12)
    try await settle()
    guard state?.selection == Array(ids.reversed()), state?.rows.map({ $0.y }) == [12, 12, 0],
          state?.revision == 2 else { throw Failure("Shift member move") }
    history("undo")
    try await settle()
    guard state?.rows.map({ $0.x }) == [9, 49, 80], state?.rows.map({ $0.y }) == [0, 0, 0]
      else { throw Failure("Group undo") }
    let group = [rows[2].id, first.id, second.id]
    apply(["kind": "select", "ids": group])
    try await settle()
    let revision = state?.revision
    fire(.leftMouseDown, 24)
    fire(.leftMouseDragged, 33, 7)
    cancelOperation(nil)
    fire(.leftMouseUp, 33, 7)
    try await settle()
    guard state?.revision == revision, state?.selection == group,
          state?.rows.map({ $0.x }) == [9, 49, 80] else { throw Failure("Group cancellation") }
    fire(.leftMouseDown, 24)
    fire(.leftMouseDragged, 33, 7)
    fire(.leftMouseUp, 33, 7)
    try await settle()
    guard state?.selection == group, state?.rows.map({ $0.x }) == [18, 58, 80],
          state?.rows.map({ $0.y }) == [7, 7, 0] else { throw Failure("Locked group member") }
    print("shift move passed")
  }

  private func checkTrialLockedRectangles() async throws {
    guard let window, let rows = state?.rows, rows.count == 3 else { throw Failure("Missing stack") }
    let top = project(rows[2].box)
    @MainActor func press(_ x: CGFloat, right: Bool = false, control: Bool = false) async throws {
      let point = convert(CGPoint(x: x, y: top.midY), to: nil)
      let click = NSEvent.mouseEvent(with: right ? .rightMouseDown : .leftMouseDown, location: point, modifierFlags: control ? [.control] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      if right { rightMouseDown(with: click) }
      else {
        mouseDown(with: click)
        release(click)
      }
      try await settle()
    }
    try await press(top.minX + top.width / 4)
    guard state?.selection == [rows[1].id] else { throw Failure("Locked front intercepted the press") }
    try await press(top.maxX - top.width / 8)
    guard state?.selection == [], state?.revision == 0 else { throw Failure("Locked-only region") }
    try await press(top.midX, right: true)
    guard state?.selection == [rows[2].id], !xField.isEnabled, !yField.isEnabled, start == nil
      else { throw Failure("Secondary locked hit") }
    try await press(top.maxX + 64, right: true)
    guard state?.selection == [] else { throw Failure("Secondary miss") }
    try await press(top.midX, control: true)
    guard state?.selection == [rows[2].id], state?.revision == 0, state?.dirty == false
      else { throw Failure("Control click") }
    print("locked rectangles passed")
  }

  private func checkTrialRoundedHover() async throws {
    guard let window, let row = state?.rows.first else { throw Failure("Missing rounded rectangle") }
    var box = project(row.box)
    @MainActor func move(_ x: CGFloat, _ y: CGFloat) {
      let point = convert(CGPoint(x: box.minX + x, y: box.minY + y), to: nil)
      mouseMoved(with: NSEvent.mouseEvent(with: .mouseMoved, location: point, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 0, pressure: 0)!)
    }
    @MainActor func crop(_ x: CGFloat, _ y: CGFloat = -2, _ side: CGFloat = 8) throws -> Data {
      let area = CGRect(x: box.minX + x, y: box.minY + y, width: side, height: side)
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Missing round crop") }
      cacheDisplay(in: area, to: rep)
      guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing crop data") }
      return data
    }
    if trial == "sides-hover" {
      // The top sample lands at y=17. The ruler must block the
      // layer until the scale is hidden.
      move(50, -15)
      guard hover == nil, window.makeFirstResponder(self), shortcut("R", code: 15, flags: [.shift])
        else { throw Failure("Ruler hover isolation") }
      guard row.outline?.independentStrokeWeights == true else { throw Failure("Missing side weights") }
      let samples: [(CGFloat, CGFloat, Bool)] = [
        (50, 50, false), (50, -15, true), (50, -16, false),
        (100, 50, false), (50, 107, true), (50, 108, false),
        (-11, 50, true), (-12, 50, false), (50, 4, false),
        (94, 6, true), (99, 14, false), (100, 20, true), (100, 21, false)
      ]
      for (x, y, expected) in samples {
        move(x, y)
        guard (hover?.id == row.id) == expected else { throw Failure("Side hit mismatch at \(x), \(y)") }
      }
      // A flip swaps the half-open winding edge in display space.
      for horizontal in [true, false] {
        let json = """
        {"id":"flip","name":"Box","x":0,"y":0,"width":100,"height":100,
         "outline":{"cornerRadius":0,"topLeftRadius":0,"topRightRadius":0,
         "bottomLeftRadius":0,"bottomRightRadius":0,"independentCorners":false,
         "flipX":\(horizontal),"flipY":\(!horizontal),"fills":[],
         "strokes":[{"weight":1,"align":"OUTSIDE"}],"independentStrokeWeights":true,
         "borderTopWeight":\(horizontal ? 12 : 0),"borderLeftWeight":\(horizontal ? 0 : 12)}}
        """
        let layer = try JSONDecoder().decode(Layer.self, from: Data(json.utf8))
        for position: CGFloat in [0, 100] {
          let p = horizontal ? CGPoint(x: position, y: 4) : CGPoint(x: 4, y: position)
          guard (layer.hit(at: p, scale: 1) != nil) == (position == 0)
            else { throw Failure("Flipped winding") }
        }
      }
      print("sides hover passed")
      return
    }
    if trial == "smooth-hover" {
      guard let path = row.hoverPath, !path.contains(CGPoint(x: 72, y: 4)),
            path.contains(CGPoint(x: 72, y: 8)) else { throw Failure("Expected smooth curve") }
      let edge = try crop(196)
      let arc = try crop(71, 2, 2), curve = try crop(71, 5, 2)
      move(200, 200)
      guard hover?.id == row.id, try crop(196) != edge, state?.revision == 0
        else { throw Failure("Missing smooth outline") }
      guard try crop(71, 2, 2) == arc, try crop(71, 5, 2) != curve
        else { throw Failure("Smooth pixels followed circular arc") }
      print("smooth hover passed")
      return
    }
    let corner = try crop(0), edge = try crop(46)
    move(2, 2)
    guard hover == nil else { throw Failure("Rounded corner hit") }
    move(50, 50)
    guard hover?.id == row.id, try crop(0) == corner, try crop(46) != edge,
          state?.revision == 0 else { throw Failure("Square hover on rounded layer") }
    for level: CGFloat in [1, 2] {
      if level != 1 {
        wheelInput(at: origin, dx: 0, dy: 50, flags: [.control])
        try await settle()
        box = project(row.box)
      }
      move(-3, box.height / 2)
      guard hover?.id == row.id else { throw Failure("Missing edge padding") }
      move(-4, box.height / 2)
      guard hover == nil else { throw Failure("Excess edge padding") }
      let cornerPoint = (40 - 40 / sqrt(2.0)) * level
      move(cornerPoint - 2, cornerPoint - 2)
      guard hover?.id == row.id else { throw Failure("Missing curve padding") }
      move(cornerPoint - 3, cornerPoint - 3)
      guard hover == nil, state?.revision == 0 else { throw Failure("Excess curve padding") }
    }
    guard let stroke = state?.rows.last, stroke.id != row.id else { throw Failure("Expected stroke") }
    for level: CGFloat in [2, 1] {
      if level != scale {
        wheelInput(at: origin, dx: 0, dy: -50, flags: [.control])
        try await settle()
      }
      box = project(stroke.box)
      move(box.width / 2, box.height / 2)
      guard hover == nil else { throw Failure("Hollow stroke center hit") }
      move(-12 * level - 3, box.height / 2)
      guard hover?.id == stroke.id else { throw Failure("Outside stroke miss") }
      move(-12 * level - 4, box.height / 2)
      guard hover == nil else { throw Failure("Excess outside stroke") }
      move(4, box.height / 2)
      guard hover == nil else { throw Failure("Outside stroke reached interior") }
    }
    // Probe Layer directly so the test does not depend on camera limits.
    for (radius, zoom) in [(CGFloat(40), CGFloat(0.02)), (0, 24), (0, 256)] {
      let json = """
      {"id":"extreme","name":"Box","x":0,"y":0,"width":100,"height":100,
       "outline":{"cornerRadius":\(radius),"topLeftRadius":0,"topRightRadius":0,
       "bottomLeftRadius":0,"bottomRightRadius":0,"independentCorners":false,
       "flipX":false,"flipY":false,"fills":[{}],"strokes":[]}}
      """
      let sample = try JSONDecoder().decode(Layer.self, from: Data(json.utf8))
      let corner = radius * (1 - 1 / sqrt(2))
      for delta in [CGFloat(0.05), 1, 2, 3] {
        let v = corner - delta / zoom
        let hit = sample.hit(at: CGPoint(x: v, y: v), scale: zoom)
        guard (hit != nil) == (delta < 3) else { throw Failure("Extreme corner padding") }
      }
    }
    print("rounded hover passed")
  }

  private func checkTrialHiddenRectangles() async throws {
    guard let window, let back = state?.rows.first, state?.rows.count == (trial == "hidden-rectangles" ? 3 : 2),
          state?.images.count == 1, scale == 1 else { throw Failure("Unexpected layer bounds or paint") }
    let box = project(back.box)
    let point = convert(CGPoint(x: box.midX + 25, y: box.midY), to: nil)
    let click = NSEvent.mouseEvent(with: .leftMouseDown, location: point, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    @MainActor func pixels() throws -> Data {
      let area = box.insetBy(dx: -3, dy: -3)
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Missing hover capture") }
      cacheDisplay(in: area, to: rep)
      guard let png = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing hover pixels") }
      return png
    }
    let move = NSEvent.mouseEvent(with: .mouseMoved, location: point, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 0, pressure: 0)!
    let before = try pixels()
    mouseMoved(with: move)
    let highlighted = try pixels()
    guard hover?.id == back.id, highlighted != before, state?.selection == []
      else { throw Failure("Missing hover outline") }
    try highlighted.write(to: folder.appendingPathComponent("hover.png"))
    mouseExited(with: move)
    guard try pixels() == before else { throw Failure("Stale hover outline") }
    mouseMoved(with: move)
    mouseDown(with: click)
    release(click)
    try await settle()
    guard state?.selected?.id == back.id, state?.revision == 0 else { throw Failure("Hidden layer hit") }
    mouseMoved(with: move)
    guard hover == nil else { throw Failure("Selected hover") }
    split(down: false)
    try await settle()
    guard panes.count == 2, state?.activePane == 1 else { throw Failure("Missing split hover") }
    @MainActor func over(_ index: Int) {
      let box = panes[index].project(back.box)
      let point = convert(CGPoint(x: box.midX, y: box.midY), to: nil)
      mouseMoved(with: NSEvent.mouseEvent(with: .mouseMoved, location: point, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 0, pressure: 0)!)
    }
    over(0)
    guard hover == nil else { throw Failure("Hovered inactive selection") }
    over(1)
    guard hover?.index == 1, hover?.id == back.id else { throw Failure("Expected right hover") }
    paneCommand("focusPane", index: 0)
    try await settle()
    guard hover == nil else { throw Failure("Hover survived activation") }
    over(1)
    guard hover?.index == 1, hover?.id == back.id, state?.activePane == 0,
          state?.paneSelections == [[back.id], []], state?.revision == 0, state?.dirty == false
      else { throw Failure("Inactive hover changed selection or focus") }
    NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
    guard hover == nil else { throw Failure("Hover survived focus loss") }
    print(trial, "passed")
  }

  private func checkTrialTour() async throws {
    let original = active
    insert()
    try await settle()
    activate("")
    tour()
    try await settle()
    guard state?.tour == true, state?.pageName == "1 · Hello", state?.nodes == 603,
          zoomMenus.allSatisfy({ $0.isHidden }),
          !pictures.isEmpty else { throw Failure("Tour launch " + notice.stringValue) }
    insert()
    chapter(forward: true)
    try await settle()
    guard state?.pageName == "2 · Slots", state?.revision == 0 else { throw Failure("Tour next") }
    chapter(forward: false)
    try await settle()
    guard state?.pageName == "1 · Hello" else { throw Failure("Tour back") }
    closeTab()
    print("tour-isolated", active == original && state?.dirty == true &&
          state?.undo != nil && recentFiles.count == 1)
  }

  private func checkTrialHome() async throws {
    let original = active
    let recent = recentFiles[0].token
    newTab()
    let pickerID = active
    guard order.count == 2, engine == nil, state == nil else { throw Failure("Picker owns a document") }
    reopen(recent)
    guard active == original else { throw Failure("Picker duplicated existing file") }
    activate(pickerID)
    newTab()
    let second = active
    activate(pickerID)
    newDesign()
    try await settle()
    guard order == [original, pickerID, second], active == pickerID,
          !pickers.contains(pickerID) else { throw Failure("Picker position changed") }
    activate(second)
    closeTab()
    guard active == pickerID, pickers.isEmpty else { throw Failure("Picker close") }
    guard state?.rows.isEmpty == true, state?.dirty == false else { throw Failure("Blank design") }
    insert()
    try await settle()
    guard let row = state?.selected else { throw Failure("Missing rectangle") }
    apply(["kind": "move", "id": row.id, "x": 3000, "y": 63])
    try await settle()
    save(to: folder.appendingPathComponent("new.fig"))
    try await settle()
    guard state?.dirty == false, recentFiles.count == 2 else { throw Failure("New save " + notice.stringValue) }
    let copy = recentFiles[0].token
    closeTab()
    activate("")
    reopen(copy)
    try await settle()
    guard let first = state?.rows.first, first.x == 3000,
          bounds.contains(project(first.box)),
          project(first.box).maxX <= bounds.width - 200 else { throw Failure("Recent did not reopen") }
    reopen(recent)
    guard active == original, recentFiles[0].token == recent else { throw Failure("Recent duplicated") }
    forget(copy)
    reopen(copy)
    print("home-roundtrip", active == original && recentFiles.count == 1 &&
          FileManager.default.fileExists(atPath: folder.appendingPathComponent("new.fig").path))
  }

  private func checkTrialTabs() async throws {
    let original = active
    insert()
    try await settle()
    open(folder.appendingPathComponent("other/gold-preview.fig"))
    try await settle()
    let duplicate = active
    guard duplicate != original, state?.dirty == false, state?.undo == nil else {
      throw Failure("Duplicate name reused a session")
    }
    activate("")
    guard state == nil, engine == nil else { throw Failure("Home still owns a document") }
    open(folder.appendingPathComponent("gold-preview.fig"))
    try await settle()
    guard state?.dirty == true, state?.rows.count == 2 else { throw Failure("Missing edit") }
    activate(duplicate)
    closeTab()
    activate(duplicate)
    guard active == original, tabs.isEmpty else { throw Failure("Stale tab") }
    history("undo")
    try await settle()
    let labels = recentRows().map { $0.split(separator: "|").last }
    guard labels.count == 2, labels[0] != labels[1], labels.contains("other") else {
      throw Failure("Ambiguous recent names")
    }
    func rememberFixture(_ index: Int) async throws {
      let url = folder.appendingPathComponent("test-\(index).fig")
      try Data().write(to: url)
      await remember(url)
    }
    for index in 1...11 { try await rememberFixture(index) }
    guard recentFiles.count == 10, recentFiles.last?.path.hasSuffix("/test-2.fig") == true else {
      throw Failure("Incorrect recent limit")
    }
    setRecentLimit("25")
    for index in 12...13 { try await rememberFixture(index) }
    setRecentLimit("10")
    guard recentRows().count == 10 else { throw Failure("Limit not applied") }
    setRecentLimit("25")
    guard recentRows().count == 12 else { throw Failure("Hidden rows lost") }
    setRecentLimit("1")
    setRecentLimit("1001")
    guard recentRows().count == 1 else { throw Failure("Invalid limit accepted") }
    forget(recentFiles[0].token)
    try await settle()
    setRecentLimit("10")
    guard recentRows().isEmpty else { throw Failure("Hidden rows returned after removal") }
    print("tabs-isolated", state?.dirty == false && state?.rows.count == 1 && state?.redo != nil)
  }

  private func checkTrialFirstUndo() async throws {
    apply(["kind": "select", "ids": ["4242:1"]])
    try await settle()
    try type("333", into: xField)
    // Leave the field focused until the host presses the toolbar button.
    for _ in 0..<700 where state?.revision != 2 {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    try await settle()
    print("first-undo", state?.selected?.x == 48 && state?.dirty == false && state?.redo != nil)
  }

  private func checkTrialRestart() async throws {
    apply(["kind": "select", "ids": ["4242:1"]])
    try await settle()
    try type("56", into: xField)
    window?.makeFirstResponder(self)
    try await settle()
    print("numeric", state?.selected?.x ?? -1, state?.dirty == true)
    history("undo")
    try await settle()
    print("checkpoint", state?.selected?.x ?? -1, state?.dirty == false)
  }

  private func checkTrialSelectLayers(_ window: NSWindow) async throws {
    window.makeFirstResponder(self)
    func expect(_ names: [String], _ label: String) throws {
      let picked = state?.rows.filter { state?.selection.contains($0.id) == true }.map(\.name).sorted() ?? []
      guard picked == names, state?.selection.count == names.count, state?.revision == 0, state?.dirty == false else {
        throw Failure("\(label): \(picked)")
      }
    }
    let all = ["Card", "Hidden", "Locked", "Plain"]
    guard shortcut("a", code: 0) else { throw Failure("Cmd+A ignored") }
    try await settle()
    try expect(all, "Cmd+A")
    guard shortcut("A", code: 0, flags: [.command, .shift]) else { throw Failure("Cmd+Shift+A ignored") }
    try await settle()
    try expect([], "Inverse of everything")
    guard let plain = state?.rows.first(where: { $0.name == "Plain" }) else { throw Failure("No Plain layer") }
    apply(["kind": "select", "ids": [plain.id]])
    try await settle()
    // Q sits at this position on a French keyboard. Russian types its own letter.
    _ = shortcut("q", code: 0)
    try await settle()
    try expect(["Plain"], "French Q")
    guard shortcut("ф", code: 0, flags: [.command, .shift]) else { throw Failure("Russian key ignored") }
    try await settle()
    try expect(["Card", "Hidden", "Locked"], "Russian inverse")
    apply(["kind": "select", "ids": [plain.id]])
    try await settle()
    // A text field keeps its own Select All.
    window.makeFirstResponder(xField)
    guard let editor = xField.currentEditor() else { throw Failure("No field editor") }
    editor.selectedRange = NSRange(location: 0, length: 0)
    if !shortcut("a", code: 0) { NSApp.sendAction(#selector(NSResponder.selectAll(_:)), to: editor, from: nil) }
    try await settle()
    try expect(["Plain"], "Field")
    guard editor.selectedRange.length > 0 else { throw Failure("Field text not selected") }
    window.makeFirstResponder(self)
    // Hiding the panels pins the drawing in place. Selecting must not move it.
    toggleUI()
    try await settle()
    layoutSubtreeIfNeeded()
    let origin = singlePane.origin, scale = singlePane.scale
    guard !anchors.isEmpty else { throw Failure("Panels did not pin the view") }
    for op in ["selectAll", "selectInverse"] {
      selectLayers(op)
      try await settle()
      layoutSubtreeIfNeeded()
      guard singlePane.origin == origin, singlePane.scale == scale else { throw Failure("\(op) moved the view") }
    }
    toggleUI()
    apply(["kind": "select", "ids": [plain.id]])
    try await settle()
    split(down: false)
    try await settle()
    selectAll(nil)
    try await settle()
    try expect(all, "Right view")
    guard state?.paneSelections?.first == [plain.id] else { throw Failure("Left view changed") }
    print("select layers passed")
  }

  private func checkTrialFrameMenu() async throws {
    // The script presses Next frame, then Zoom to selection.
    for _ in 0..<800 where state?.selected?.name != "Left" || busy { try await Task.sleep(nanoseconds: 10_000_000) }
    guard state?.selected?.name == "Left" else { throw Failure("Next frame did nothing") }
    layoutSubtreeIfNeeded()
    let fitted = singlePane.scale
    zoomActive(to: 1)
    try await settle()
    guard singlePane.scale == 1, fitted != 1 else { throw Failure("Frame was not zoomed") }
    for _ in 0..<800 where singlePane.scale != fitted { try await Task.sleep(nanoseconds: 10_000_000) }
    guard singlePane.scale == fitted else { throw Failure("Zoom to selection did nothing") }
    print("frame menu passed")
  }

  private func checkTrialFrameCover(_ window: NSWindow) async throws {
    window.makeFirstResponder(self)
    // Sections after a leading frame stay closed, but their frames still show.
    let boxes = [("Cover", CGRect(x: 0, y: 0, width: 200, height: 200)), ("One", CGRect(x: 320, y: 40, width: 200, height: 200)),
                 ("Two", CGRect(x: 560, y: 40, width: 200, height: 200)), ("Deep", CGRect(x: 970, y: 90, width: 120, height: 90))]
    for (name, box) in boxes + [boxes[0]] {
      guard shortcut("n", code: 45, flags: []) else { throw Failure("N ignored") }
      try await settle()
      guard let row = state?.selected, row.name == name, row.box == box, title.stringValue == name,
            state?.visibleLayers(in: 0).flatMap(\.selectionRows).contains(where: { $0.id == row.id }) == true else {
        throw Failure("\(name) not shown: \(state?.selected?.name ?? "nothing") \(title.stringValue)")
      }
    }
    frameCommand("previousFrame")
    try await settle()
    guard let deep = state?.selected, state?.rows.parentOf(deep.id)?.name == "Outer" else { throw Failure("Section not found") }
    print("frame cover passed")
  }

  private func checkTrialFrameZoom(_ window: NSWindow) async throws {
    window.makeFirstResponder(self)
    layoutSubtreeIfNeeded()
    func expect(_ name: String, _ box: CGRect) throws {
      guard state?.selected?.name == name else { throw Failure("Selected \(state?.selected?.name ?? "nothing"), not \(name)") }
      layoutSubtreeIfNeeded()
      let pane = panes.isEmpty ? singlePane : panes[state?.activePane ?? 0]
      // SELECTION_INSETS keeps 60/40 across and 60/50 down.
      let area = CGRect(x: pane.bounds.minX + 60, y: pane.bounds.minY + 60,
                        width: pane.bounds.width - 100, height: pane.bounds.height - 110)
      let scale = min(area.width / box.width, area.height / box.height)
      let center = CGPoint(x: pane.origin.x + box.midX * pane.scale, y: pane.origin.y + box.midY * pane.scale)
      guard abs(pane.scale - scale) < 0.01, abs(center.x - area.midX) < 1, abs(center.y - area.midY) < 1 else {
        throw Failure("\(name) drawn at \(pane.scale), \(center), not \(scale) in \(area)")
      }
    }
    let boxes = [("Left", CGRect(x: 0, y: 100, width: 100, height: 300)), ("Upper", CGRect(x: 320, y: 90, width: 100, height: 50)),
                 ("Lower", CGRect(x: 320, y: 300, width: 100, height: 100)), ("Right", CGRect(x: 900, y: 0, width: 200, height: 100)),
                 ("Part", CGRect(x: 1220, y: 40, width: 80, height: 80)), ("Beside", CGRect(x: 1400, y: 40, width: 80, height: 80))]
    let idle = singlePane.scale
    guard shortcut("@", code: 19, flags: .shift) else { throw Failure("Shift+2 ignored") }
    try await settle()
    guard singlePane.scale == idle, state?.selection.isEmpty == true else { throw Failure("Zoomed to nothing") }
    for (name, box) in boxes + [boxes[0]] {
      guard shortcut("n", code: 45, flags: []) else { throw Failure("N ignored") }
      try await settle()
      try expect(name, box)
    }
    for (name, box) in boxes.reversed() {
      guard shortcut("N", code: 45, flags: .shift) else { throw Failure("Shift+N ignored") }
      try await settle()
      try expect(name, box)
    }
    zoomActive(to: 1)
    try await settle()
    guard shortcut("2", code: 19) else { throw Failure("Cmd+2 ignored") }
    try await settle()
    try expect("Left", boxes[0].1)
    split(down: false)
    try await settle()
    let other = panes[0].scale
    frameCommand("nextFrame")
    try await settle()
    // A new view has no selection, so it starts at the first frame.
    try expect("Left", boxes[0].1)
    frameCommand("nextFrame")
    try await settle()
    try expect("Upper", boxes[1].1)
    guard panes[0].scale == other, state?.revision == 0, state?.dirty == false else { throw Failure("Split view moved") }
    print("frame zoom passed")
  }

  private func checkTrialCanvasAids(_ window: NSWindow) async throws {
    let id = active
    for _ in 0..<800 where !hiddenRulers.contains(id) || !hiddenGuides.contains(id) || !hiddenGrids.contains(id) {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    guard hiddenRulers.contains(id), hiddenGuides.contains(id), hiddenGrids.contains(id),
          window.firstResponder === self else { throw Failure("View menu left the canvas aids on") }
    // The key and the menu are the same switch.
    guard shortcut("R", code: 15, flags: .shift), !hiddenRulers.contains(id) else { throw Failure("Shift+R ignored") }
    print("canvas aids passed")
  }

  private func checkTrialCommandsSettings(_ window: NSWindow) async throws {
    insert()
    try await settle()
    try await Task.sleep(nanoseconds: 3_800_000_000)
    guard let sheet = window.attachedSheet, sheet.isKeyWindow, let owner = sheet.firstResponder else {
      throw Failure("Missing foreground settings")
    }
    _ = shortcut("k", code: 40, target: sheet)
    try await Task.sleep(nanoseconds: 200_000_000)
    guard window.attachedSheet === sheet, sheet.firstResponder === owner,
          sheet.attachedSheet == nil, state?.revision == 1, state?.dirty == true else {
      throw Failure("Settings lost priority")
    }
    print("settings priority true")
  }

  private func checkTrialCommandsKey(_ window: NSWindow) async throws {
    insert()
    try await settle()
    guard window.makeFirstResponder(self), window.firstResponder === self,
          window.isKeyWindow else { throw Failure("Need a foreground canvas") }
    for flags: NSEvent.ModifierFlags in [[.command, .shift], [.command, .option], [.command, .control]] {
      _ = shortcut("k", code: 40, flags: flags)
    }
    try await Task.sleep(nanoseconds: 200_000_000)
    guard window.firstResponder === self, window.attachedSheet == nil else {
      throw Failure("Modified Cmd+K opened Commands")
    }
    if trial == "commands-modal" {
      closeTab()
    } else {
      guard shortcut("k", code: 40) else { throw Failure("Canvas Cmd+K unhandled") }
    }
    // A foreground dialog has its own window and first responder.
    for _ in 0..<200 where window.attachedSheet?.isKeyWindow != true {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    guard let sheet = window.attachedSheet, sheet.isKeyWindow, let owner = sheet.firstResponder else {
      throw Failure("Missing foreground dialog")
    }
    _ = shortcut("k", code: 40, target: sheet)
    try await Task.sleep(nanoseconds: 200_000_000)
    guard window.attachedSheet === sheet, sheet.firstResponder === owner,
          sheet.attachedSheet == nil, state?.revision == 1 else { throw Failure("Dialog lost priority") }
    print("commands-key true")
  }

  private func checkTrialInactiveVariants() async throws {
    insert()
    try await settle()
    let dirty = active
    newDesign()
    try await settle()
    let owner = active
    var asked = ""
    unsaved = { asked = $0 }
    closeInactive(dirty)
    guard asked == "gold-preview.fig", active == owner else { throw Failure("Wrong prompt") }
    let action = String(trial.dropFirst("inactive-".count))
    resolveClose(action == "failed" ? "save" : action)
    try await settle()
    let kept = action == "failed" || action == "cancel"
    print("inactive-dirty", active == owner && state?.revision == 0 && order.contains(dirty) == kept &&
      (!kept || tabs[dirty]?.state.dirty == true))
  }

  private func checkTrialInactive() async throws {
    let document = active
    newTab()
    let picker = active
    newTab()
    let current = active
    closeInactive(document)
    guard active == current, tabs[document] == nil, paths[document] == nil,
          order == [picker, current] else { throw Failure("Inactive document close") }
    closeInactive(current)
    closeInactive(picker)
    guard active == current, pickers == [current], order == [current] else { throw Failure("Picker close") }
    newDesign()
    try await settle()
    insert()
    try await settle()
    let dirty = active
    activate("")
    print("inactive", active.isEmpty && tabs[dirty]?.state.dirty == true && order == [dirty])
  }

  private func checkTrialPanelPosition(_ window: NSWindow) async throws {
    func positions() -> [CGRect] {
      (panes.isEmpty ? [singlePane] : panes).map { $0.project(CGRect(x: 120, y: 140, width: 80, height: 60)) }
    }
    let fitted = positions()
    toggleUI()
    guard positions() == fitted else { throw Failure("Fit moved when hidden") }
    let id = active
    activate("")
    activate(id)
    try await settle()
    guard positions() == fitted else { throw Failure("Reactivated fit moved") }
    zoomActive(to: nil)
    try await settle()
    guard positions() != fitted else { throw Failure("Fit ignored wider canvas") }
    zoomActive(to: 1.75)
    try await settle()
    let zoomed = positions()
    toggleUI()
    guard positions() == zoomed else { throw Failure("Zoom moved when restored") }
    split(down: false)
    try await settle()
    zoomActive(to: nil)
    try await settle()
    let splitPositions = positions()
    toggleUI()
    needsLayout = true
    layoutSubtreeIfNeeded()
    guard panes.count == 2, positions() == splitPositions else { throw Failure("Split drawing moved") }
    zoomActive(to: 1)
    try await settle()
    guard positions()[0] == splitPositions[0], positions()[1] != splitPositions[1] else {
      throw Failure("Zoom changed the wrong pane")
    }
    let changed = positions()
    toggleUI()
    guard positions() == changed, state?.revision == 0 else { throw Failure("Restore changed zoom") }
    newDesign()
    try await settle()
    insert()
    try await settle()
    try type("1420", into: xField)
    window.makeFirstResponder(self)
    try await settle()
    guard state?.selected?.x == 1420 else { throw Failure("Distant layer") }
    toggleUI()
    insert()
    try await settle()
    guard let layer = state?.selected, layer.x == 16, singlePane.bounds.contains(project(layer.box))
      else { throw Failure("Inserted layer outside automatic fit") }
    print("panel-position true")
  }

  private func checkTrialPanelKeys(_ window: NSWindow) async throws {
    insert()
    try await settle()
    try type("16", into: xField)
    _ = shortcut("\\", code: 42)
    guard xField.currentEditor() != nil, !panelsHidden else { throw Failure("Field toggle") }
    window.makeFirstResponder(self)
    try await settle()
    let id = active
    let width = singlePane.bounds.width
    guard shortcut("\\", code: 42), xField.isHidden, !restorePanels.isHidden,
          singlePane.bounds.width == width + 200 else { throw Failure("Hide inspector") }
    guard shortcut("|", code: 42, flags: [.command, .shift]) else { throw Failure("Split hidden") }
    try await settle()
    guard panes.count == 2, headers[0].isHidden, zoomMenus[1].isHidden,
          panes[0].bounds.minY == 0 else { throw Failure("Hidden headers") }
    activate("")
    newDesign()
    try await settle()
    guard !panelsHidden, restorePanels.isHidden, !xField.isHidden else { throw Failure("Tab isolation") }
    activate(id)
    try await settle()
    guard panelsHidden, panes.count == 2 else { throw Failure("Return to hidden tab") }
    restorePanels.performClick(nil)
    try await settle()
    guard !panelsHidden, !xField.isHidden, !headers[0].isHidden, !zoomMenus[1].isHidden,
          panes[0].bounds.minY == 38, window.firstResponder === self else { throw Failure("Restore panels") }
    print("panel-keys", state?.revision == 1)
  }

  private func checkTrialViewKeys(_ window: NSWindow) async throws {
    insert()
    try await settle()
    try type("16", into: xField)
    _ = shortcut("0", code: 29)
    _ = shortcut("|", code: 42, flags: [.command, .shift])
    try await settle()
    guard xField.currentEditor() != nil, state?.paneCameras == nil, panes.isEmpty else {
      throw Failure("Field routed a view command")
    }
    window.makeFirstResponder(self)
    try await settle()
    guard shortcut("0", code: 29) else { throw Failure("Zoom 100 shortcut") }
    try await settle()
    guard shortcut("|", code: 42, flags: [.command, .shift]) else { throw Failure("Split shortcut") }
    try await settle()
    guard panes.map({ $0.scale }) == [1, 1], state?.activePane == 1 else { throw Failure("Shortcut split") }
    _ = shortcut("=", code: 24)
    try await settle()
    paneCommand("focusPane", index: 0)
    try await settle()
    _ = shortcut("-", code: 27)
    try await settle()
    guard panes.map({ $0.scale }) == [0.75, 1.25], shortcut("1", code: 18) else { throw Failure("Pane targeting") }
    try await settle()
    guard state?.paneCameras?[0] == nil, panes[1].scale == 1.25 else { throw Failure("Fit targeting") }
    _ = shortcut(")", code: 29, flags: .shift)
    try await settle()
    print("view-keys", panes.map({ $0.scale }) == [1, 1.25] && state?.revision == 1)
  }

  private func checkTrialHistoryKeys(_ window: NSWindow) async throws {
    let original = active
    insert()
    try await settle()
    try type("31", into: xField)
    _ = shortcut()
    _ = shortcut("y", code: 16)
    try await settle()
    guard state?.revision == 1, xField.currentEditor() != nil else { throw Failure("Field history") }
    try type("16", into: xField)
    window.makeFirstResponder(self)
    try await settle()
    _ = shortcut(flags: [.command, .option])
    try await settle()
    guard state?.revision == 1, shortcut() else { throw Failure("Canvas undo") }
    try await settle()
    guard state?.rows.count == 1, state?.redo != nil else { throw Failure("Undo result") }
    newTab()
    activate(original)
    _ = shortcut("y", code: 16, flags: [.command, .shift])
    try await settle()
    guard state?.revision == 2, shortcut("y", code: 16) else { throw Failure("Canvas redo") }
    try await settle()
    print("history-keys", state?.revision == 3 && state?.rows.count == 2 && state?.dirty == true)
  }

  private func checkTrialKeyboard() async throws {
    for _ in 0..<600 where !closed && state?.revision == 0 {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    try await settle()
    print("immediate-undo", shortcut())
    try await settle()
    print("removed", state?.rows.count == 1 && state?.dirty == false)
    history("redo")
    try await settle()
    apply(["kind": "select", "ids": ["4242:1"]])
    try await settle()
    try type("31", into: xField)
    xField.currentEditor()?.insertTab(nil)
    guard yField.currentEditor() != nil else { throw Failure("Tab lost focus") }
    try type("27", into: yField)
    try await settle()
    print("pending-y", yField.currentEditor()?.string == "27")
    try type("37", into: xField)
    // Exact presses Save Copy while X is still in the field editor.
  }

  private func checkTrialEdit(_ window: NSWindow, name: String) async throws {
    let second = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 780, height: 520),
                          styleMask: [.titled], backing: .buffered, defer: false)
    second.isReleasedWhenClosed = false
    let other = Board(frame: second.contentView!.bounds)
    second.contentView = other
    other.open(folder.appendingPathComponent(name))
    try await other.settle()
    other.record("second")
    for _ in 0..<600 where !closed && state?.revision == 0 {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    try await settle()
    record("insert")
    let focused = window.makeFirstResponder(xField) && xField.currentEditor() != nil
    print("inspector", focused)
    window.makeFirstResponder(self)
    drag(cancel: true)
    // A failed cancellation would start an asynchronous move on release.
    try await settle()
    record("cancel")
    drag(cancel: false)
    try await settle()
    record("move")
    print("command-z", shortcut())
    try await settle()
    record("undo")
    other.record("isolated")
    other.dispose()
    second.close()
    print("second-disposed", other.closed && other.state == nil)
  }

  private func checkReflectedBox() async throws {
    guard let window, let section = state?.rows.first, section.axes != nil,
          let ink = section.parts?.first?.contents?.first, ink.name == "Ink"
      else { throw Failure("Missing reflected box") }
    func event(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat) -> NSEvent {
      let point = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      return NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    }
    // Section right edge 690.54, Ink left edge 440.01 in page coordinates.
    let cases: [(CGFloat, CGFloat, CGFloat, CGFloat, [String])] = [
      (80, 42, 684, 587, []), (80, 42, 698, 587, [section.id]),
      (429, 225, 436, 240, []), (429, 225, 444, 240, [ink.id])
    ]
    for (x, y, right, bottom, ids) in cases {
      mouseDown(with: event(.leftMouseDown, x, y))
      mouseDragged(with: event(.leftMouseDragged, right, bottom))
      mouseUp(with: event(.leftMouseUp, right, bottom))
      try await settle()
      guard state?.selection == ids, state?.revision == 0, state?.dirty == false, state?.undo == nil
        else { throw Failure("Reflected marquee at \(right)") }
    }
    print("reflected box passed")
  }

  private func checkReflectedSection(replay: Bool) async throws {
    guard let window, let frame = state?.rows.first?.parts?.first,
          let ink = frame.contents?.first, ink.name == "Ink", ink.axes != nil
      else { throw Failure("Missing transformed target") }
    let data = try Data(contentsOf: folder.appendingPathComponent("targets.json"))
    guard let points = try JSONSerialization.jsonObject(with: data) as? [[Any]], points.count == 5
      else { throw Failure("Missing transform samples") }
    for (index, sample) in points.enumerated() {
      guard sample.count == 3, let x = sample[0] as? Double, let y = sample[1] as? Double,
            let id = sample[2] as? String, id == (index == 4 ? state?.rows.first?.parts?.last?.id : index == 3 ? "" : ink.id)
        else { throw Failure("Invalid target") }
      let point = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
      try await settle()
      guard state?.selection == (id.isEmpty ? [] : [id]), state?.dirty == false,
            state?.revision == 0, state?.undo == nil else { throw Failure("Reflected hit") }
      if replay {
        try await replayWheelReversals(window: window, target: ink.id)
        return
      }
      if !id.isEmpty {
        apply(["kind": "select", "ids": []])
        try await settle()
      }
    }
    print("reflected section passed")
  }

  private func checkNestedBoard() async throws {
    guard let window, window.makeFirstResponder(self),
          let grid = state?.rows.first?.parts?.first, grid.name == "Grid",
          let cell = grid.contents?.first, cell.name == "Cell",
          let label = cell.contents?.first, label.name == "Label"
      else { throw Failure("Missing nested board") }
    var point = project(CGRect(x: 200, y: 200, width: 0, height: 0)).origin
    func press(_ count: Int, _ flags: NSEvent.ModifierFlags = []) {
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: flags,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
    }
    func check(_ row: Layer?) async throws {
      try await settle()
      guard state?.selection == (row.map { [$0.id] } ?? []), state?.dirty == false,
            state?.revision == 0, state?.undo == nil else { throw Failure("Board depth \(row?.name ?? "clear")") }
    }
    mouseMoved(with: NSEvent.mouseEvent(with: .mouseMoved, location: convert(point, to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 0, clickCount: 0, pressure: 0)!)
    guard hover?.id == grid.id else { throw Failure("Grid hover") }
    func modifiers(_ held: Bool, plain: String?, deep: Bool = true) throws {
      flagsChanged(with: NSEvent.keyEvent(with: .flagsChanged, location: .zero,
        modifierFlags: held ? [.command] : [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, characters: "", charactersIgnoringModifiers: "",
        isARepeat: false, keyCode: 55)!)
      guard hover?.id == (held && deep ? label.id : plain) else { throw Failure("Command hover held=\(held) scale=\(singlePane.scale) actual=\(String(describing: hover?.id)) selection=\(String(describing: state?.selection))") }
    }
    for held in [true, false] { try modifiers(held, plain: grid.id) }
    press(1)
    try await check(grid)
    for held in [true, false] { try modifiers(held, plain: nil) }
    queueNavigation(at: point, zoom: 2)
    try await check(grid)
    guard abs(singlePane.scale - 2) < 0.001 else { throw Failure("Nested zoom") }
    for held in [true, false] { try modifiers(held, plain: nil) }
    queueNavigation(at: point, zoom: 0.5)
    try await check(grid)
    for distance: CGFloat in [1, 90] {
      // Dragging an already selected frame moves it. Start the long drift
      // on an unselected frame, as in the web pointer check.
      if distance == 90 {
        apply(["kind": "select", "ids": []])
        try await check(nil)
      }
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseDragged, .leftMouseUp] {
        let location = type == .leftMouseDown ? point : CGPoint(x: point.x + distance, y: point.y)
        let event = NSEvent.mouseEvent(with: type, location: convert(location, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) }
        else if type == .leftMouseDragged { mouseDragged(with: event) }
        else { mouseUp(with: event) }
      }
      try await check(grid)
      try modifiers(true, plain: nil, deep: distance == 1)
      try modifiers(false, plain: nil)
    }
    for (count, row) in [(1, grid), (1, grid), (1, grid), (2, cell), (1, cell), (2, label)] {
      press(count)
      try await check(row)
    }
    for row in [cell, grid] {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.shift],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
      try await check(row)
    }
    press(2)
    try await check(cell)
    window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
    try await check(nil)
    press(1)
    press(2)
    try modifiers(true, plain: nil, deep: false)
    try await check(cell)
    for held in [false, true, false] { try modifiers(held, plain: nil) }
    window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
    try await check(nil)
    for count in 1...3 { press(count) }
    try await check(label)
    window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
    try await check(nil)
    for count in 1...3 {
      press(count)
      try await check([grid, cell, label][count - 1])
    }
    window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
    try await check(nil)
    press(1, .command)
    try await check(label)
    for beforePan in [0, 2] {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53)!)
      try await check(nil)
      if beforePan == 2 {
        press(1)
        try await check(grid)
        press(2)
        try await check(cell)
      }
      queueNavigation(at: CGPoint(x: singlePane.bounds.midX, y: singlePane.bounds.midY), dy: -2)
      guard sendingWheel else { throw Failure("Missing queued pan") }
      for count in (beforePan + 1)...3 { press(count) }
      try await check(label)
    }
    point = project(CGRect(x: 110, y: 270, width: 0, height: 0)).origin
    press(1)
    try await check(nil)
    press(1, .command)
    try await check(state?.rows.first)
    print("nested board passed")
  }

  private func checkCardHover(rounded: Bool) async throws {
    guard let window, let frame = state?.rows.first, frame.name == "Auto card",
          let button = frame.contents?.last, button.name == "Auto card button"
      else { throw Failure("Missing click cards") }
    func location(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      convert(project(CGRect(x: x, y: y, width: 0, height: 0)).origin, to: nil)
    }
    func event(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat, _ flags: NSEvent.ModifierFlags = []) -> NSEvent {
      NSEvent.mouseEvent(with: type, location: location(x, y), modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    }
    func edge(_ x: CGFloat = 98, _ y: CGFloat = 300) throws -> Data {
      let area = project(CGRect(x: x, y: y, width: 5, height: 5))
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Missing card edge") }
      cacheDisplay(in: area, to: rep)
      guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Card pixels") }
      return data
    }
    if rounded {
      let corner = try edge(98, 98), arc = try edge(105, 105)
      mouseMoved(with: event(.mouseMoved, 101, 101))
      guard hover?.id == frame.id, try edge(98, 98) == corner, try edge(105, 105) != arc
        else { throw Failure("Rounded hover") }
      mouseDown(with: event(.leftMouseDown, 101, 101))
      mouseUp(with: event(.leftMouseUp, 101, 101))
      try await settle()
      guard state?.selection == [frame.id], state?.revision == 0, state?.dirty == false
        else { throw Failure("Rounded frame hit") }
      print("round card passed")
      return
    }
    let clean = try edge()
    mouseMoved(with: event(.mouseMoved, 200, 300))
    guard hover?.id == frame.id, try edge() != clean else { throw Failure("Card gap hover") }
    mouseMoved(with: event(.mouseMoved, 350, 300))
    guard hover == nil, try edge() == clean else { throw Failure("Card hover exit") }
    for (y, id) in [(300, frame.id), (208, button.id)] {
      mouseDown(with: event(.leftMouseDown, 200, CGFloat(y)))
      mouseUp(with: event(.leftMouseUp, 200, CGFloat(y)))
      try await settle()
      guard state?.selection == [id], state?.revision == 0, state?.dirty == false
        else { throw Failure("Card gap selection") }
    }
    guard let plain = state?.rows.last, plain.name == "Plain card",
          let control = plain.contents?.last, control.name == "Plain card button",
          window.makeFirstResponder(self) else { throw Failure("Missing plain card") }
    mouseDown(with: event(.leftMouseDown, 500, 208))
    mouseUp(with: event(.leftMouseUp, 500, 208))
    try await settle()
    guard state?.selection == [control.id] else { throw Failure("Plain button") }
    window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.shift],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
    try await settle()
    guard state?.selection == [plain.id] else { throw Failure("Plain parent") }
    mouseDown(with: event(.leftMouseDown, 500, 300))
    mouseUp(with: event(.leftMouseUp, 500, 300))
    try await settle()
    mouseMoved(with: event(.mouseMoved, 500, 300))
    guard hover == nil, state?.selection == [] else { throw Failure("Plain background") }
    mouseDown(with: event(.leftMouseDown, 500, 300))
    mouseDragged(with: event(.leftMouseDragged, 560, 340))
    mouseUp(with: event(.leftMouseUp, 560, 340))
    try await settle()
    guard state?.selection == [], state?.rows.last?.box == plain.box,
          state?.revision == 0, state?.dirty == false, state?.undo == nil
      else { throw Failure("Plain gap drag") }
    mouseDown(with: event(.leftMouseDown, 500, 300, .command))
    mouseUp(with: event(.leftMouseUp, 500, 300, .command))
    try await settle()
    guard state?.selection == [plain.id], state?.revision == 0, state?.dirty == false
      else { throw Failure("Command plain gap") }
    print("click cards passed")
  }

  private func checkStackedCards() async throws {
    guard let window, let rows = state?.rows, rows.count == 2,
          let open = rows[0].contents, let clipped = rows[1].contents,
          open.map(\.name) == ["Open First", "Open Second"],
          clipped.map(\.name) == ["Clipped First", "Clipped Second"],
          window.makeFirstResponder(self) else { throw Failure("Stacked cards") }
    let cases: [(CGFloat, CGFloat, [String])] = [
      (100, 60, [open[0].id]), (195, 60, [open[1].id]), (100, 120, [rows[0].id]),
      (400, 60, [clipped[0].id]), (495, 60, []), (400, 120, [rows[1].id])
    ]
    for (x, y, ids) in cases {
      let point = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
      }
      try await settle()
      guard state?.selection == ids else { throw Failure("Stacked hit at \(x),\(y)") }
    }
    for parent in [false, true] {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: parent ? [.shift] : [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36)!)
      try await settle()
      guard state?.selection == (parent ? [rows[1].id] : clipped.map(\.id)),
            state?.revision == 0, state?.dirty == false, state?.undo == nil
        else { throw Failure("Stacked navigation parent=\(parent)") }
    }
    print("stacked cards passed")
  }

  private func selectCardLabel(_ rows: [Layer], window: NSWindow) async throws -> String {
    guard rows.count > 1 else { throw Failure("Missing second card") }
    guard let label = rows[1].contents?.last, label.name == "Label 1-9"
      else { throw Failure("Missing card label") }
    let firstCard = project(rows[1].box)
    let target = convert(CGPoint(x: firstCard.midX, y: firstCard.minY + 217 * singlePane.scale), to: nil)
    mouseDown(with: NSEvent.mouseEvent(with: .leftMouseDown, location: target, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!)
    try await settle()
    guard state?.selection == [label.id], state?.revision == 0, !xField.isEnabled, !yField.isEnabled
      else { throw Failure("Expected read-only label") }
    return label.id
  }

  private func replayWheelReversals(window: NSWindow, target: String) async throws {
    struct Recording: Decodable {
      struct Event: Decodable {
        let deltaX, deltaY, clientX, clientY: CGFloat
        let timeMs: Double
        let ctrlKey: Bool
      }
      let wheel: [Event]
    }
    guard state?.selection == [target] else { throw Failure("Initial reversal selection") }
    var total = 0, pauses = 0
    for name in ["momentum", "pinch", "repeated-pinch"] {
      paneCommand("zoomPane", index: 0)
      try await settle()
      let url = folder.appendingPathComponent(name + ".json")
      let events = try JSONDecoder().decode(Recording.self, from: Data(contentsOf: url)).wheel
      var expected = origin, level = scale
      var i = 0
      while i < events.count {
        let start = i, clock = ProcessInfo.processInfo.systemUptime
        repeat {
          let event = events[i]
          let delay = (event.timeMs - events[start].timeMs) / 1000 - (ProcessInfo.processInfo.systemUptime - clock)
          if delay > 0 { try await Task.sleep(for: .seconds(delay)) }
          let point = convert(CGPoint(x: event.clientX, y: window.contentLayoutRect.height - event.clientY), from: nil)
          guard singlePane.bounds.contains(point) else { throw Failure("Reversal off canvas") }
          if event.ctrlKey {
            let factor = pow(2, -event.deltaY / 50)
            level *= factor
            expected.x = point.x + (expected.x - point.x) * factor
            expected.y = point.y + (expected.y - point.y) * factor
          } else {
            expected.x -= 2 * event.deltaX
            expected.y -= 2 * event.deltaY
          }
          wheelInput(at: point, dx: -event.deltaX, dy: -event.deltaY, flags: event.ctrlKey ? [.control] : [])
          i += 1
          total += 1
        } while i < events.count && events[i].deltaY * events[start].deltaY > 0
        try await settle()
        guard abs(scale - level) < 0.00001, hypot(origin.x - expected.x, origin.y - expected.y) < 0.01,
              state?.selection == [target], state?.revision == 0, state?.dirty == false,
              state?.undo == nil, state?.redo == nil else { throw Failure("Wheel reversal checkpoint") }
        pauses += 1
      }
    }
    print("wheel reversals passed", total, pauses)
  }

  private func testGroupSize(hidden: Bool) async throws {
    guard let rows = state?.rows, rows.count == (hidden ? 3 : 200), scale == 1 else { throw Failure("Missing size members") }
    let member = rows[hidden ? 2 : 1]
    let group: CGRect
    if hidden {
      guard member.hidden == true, member.axes != nil else { throw Failure("Expected hidden rotation") }
      // A 100 point square at (200, 0) turned 45 degrees about its center.
      let radius = 50 * sqrt(CGFloat(2))
      group = CGRect(x: 0, y: 50 - radius, width: 250 + radius, height: 2 * radius)
      guard sizeText(group.size) == "320.71 × 141.42" else { throw Failure("Hidden group bounds") }
    } else {
      group = rows[0].box.union(member.box)
      guard sizeText(group.size) == "110 × 50" else { throw Failure("Grid group bounds") }
    }
    let box = project(group)
    let patch = CGRect(x: box.midX - 5, y: box.maxY + 10, width: 10, height: 10)
    @MainActor func sample() throws -> Data {
      guard let rep = bitmapImageRepForCachingDisplay(in: patch) else { throw Failure("Missing group patch") }
      cacheDisplay(in: patch, to: rep)
      guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing group PNG") }
      return data
    }
    let blank = try sample()
    let ids = [rows[0].id, member.id]
    apply(["kind": "select", "ids": ids])
    try await settle()
    guard state?.selection == ids, try sample() != blank else { throw Failure("Missing group dimensions") }
    apply(["kind": "select", "ids": [String]()])
    try await settle()
    guard try sample() == blank, state?.revision == 0, state?.undo == nil else { throw Failure("Stale group size") }
    print(hidden ? "hidden size passed" : "group size passed")
  }

  private func testOnlineFonts() async throws {
    func issues() -> [String] { fontIssues.map(\.family) }
    if trial == "online-fonts-fallback" {
      guard !OnlineFonts.allowed, issues() == ["Roboto Mono"] else { throw Failure("Prepared fonts \(issues())") }
      print("prepared font passed")
      return
    }
    if trial.hasSuffix("offline") || trial.hasSuffix("cleared") {
      let expected = trial.hasSuffix("offline") ? [] : ["Roboto Mono"]
      guard !OnlineFonts.allowed, issues() == expected else { throw Failure("Cached fonts \(issues())") }
      print("offline check passed")
      return
    }
    if trial.hasSuffix("kept") {
      guard OnlineFonts.allowed, issues().isEmpty else { throw Failure("Online fonts were not kept") }
      return
    }
    if trial.contains("large") {
      setOnlineFonts("on")
      try await settle()
      print("online fonts large", issues())
      return
    }
    guard !OnlineFonts.allowed, issues() == ["Roboto Mono"] else { throw Failure("Online fonts before \(issues())") }
    setOnlineFonts("on")
    if trial.hasSuffix("stop") {
      // The first answer takes a second. Turning them off ends the wait.
      try await Task.sleep(nanoseconds: 400_000_000)
      guard busy else { throw Failure("No download to stop") }
      setOnlineFonts("off")
      let began = Date()
      try await settle()
      print("online fonts stopped", Date().timeIntervalSince(began) < 0.4, issues(), state?.dirty ?? true)
      return
    }
    try await settle()
    superview?.layoutSubtreeIfNeeded()
    guard issues().isEmpty, frame.minY == 0, state?.revision == 0, state?.dirty == false else { throw Failure("Online fonts \(issues())") }
    print("online fonts passed")
  }

  private func tabFromLastDivider(_ tab: () -> Void) async throws {
    guard let window, let workspace = superview as? WorkspaceView else { throw Failure("Missing workspace") }
    tab()
    guard let spec = window.firstResponder as? NSButton, spec.isDescendant(of: workspace),
          spec.accessibilityIdentifier() == "tool-SPEC", spec.isEnabled, !spec.isHiddenOrHasHiddenAncestor
      else { throw Failure("Cannot tab to Spec") }
    tab()
    // Exact handles the toolbar focus event asynchronously.
    let deadline = ProcessInfo.processInfo.systemUptime + 1
    while window.firstResponder === spec && ProcessInfo.processInfo.systemUptime < deadline {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    guard let commands = window.firstResponder as? NSView, !commands.isDescendant(of: workspace),
          commands.accessibilityIdentifier() == "commands", commands.accessibilityLabel() == "Commands"
      else { throw Failure("Cannot tab to Commands") }
  }

  private func testFontNotice() async throws {
    guard let workspace = superview as? WorkspaceView, let notice = workspace.subviews.first(where: { $0 !== self }),
          let window else { throw Failure("No font notice") }
    func views(_ view: NSView) -> [NSView] { [view] + view.subviews.flatMap(views) }
    func texts() -> [String] { views(notice).filter { !($0.superview is NSButton) }.compactMap { ($0 as? NSTextField)?.stringValue } }
    func button(_ id: String) -> NSButton {
      views(notice).compactMap { $0 as? NSButton }.first { $0.accessibilityIdentifier() == id }!
    }
    func press(_ id: String) async throws {
      window.makeFirstResponder(button(id))
      button(id).performClick(nil)
      try await settle()
      workspace.layoutSubtreeIfNeeded()
    }
    func capture(_ name: String) throws {
      workspace.layoutSubtreeIfNeeded()
      guard let rep = workspace.bitmapImageRepForCachingDisplay(in: workspace.bounds) else { throw Failure("Notice capture") }
      workspace.cacheDisplay(in: workspace.bounds, to: rep)
      try rep.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent(name))
    }
    workspace.layoutSubtreeIfNeeded()
    guard !notice.isHidden, frame.minY == notice.frame.height, frame.maxY == workspace.bounds.height,
          notice.frame.height >= 30, notice.frame.width == workspace.bounds.width else { throw Failure("Notice layout") }
    if trial.hasSuffix("install") {
      // A font installed while the document is open is found by a retry.
      print("font notice before", texts())
      let font = folder.appendingPathComponent("new.ttf")
      try await press("font-status-retry")
      guard !notice.isHidden, window.firstResponder === button("font-status-retry") else { throw Failure("Retry without the font") }
      guard CTFontManagerRegisterFontsForURL(font as CFURL, .process, nil) else { throw Failure("Font registration") }
      try await press("font-status-retry")
      print("font notice after", notice.isHidden, frame.minY, window.firstResponder === self, state?.revision ?? -1)
      return
    }
    // Tab goes from the canvas through the buttons, and Return presses one.
    func key(_ code: UInt16, _ text: String, _ flags: NSEvent.ModifierFlags = []) {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
    }
    let closed = notice.frame.height
    window.makeFirstResponder(self)
    func tabThroughNotice() throws {
      for id in ["font-status-select", "font-status-retry", "font-status-toggle"] {
        key(48, "\t")
        guard window.firstResponder === button(id) else { throw Failure("Tab did not reach " + id) }
      }
    }
    try tabThroughNotice()
    key(48, "\t", [.shift])
    guard window.firstResponder === button("font-status-retry") else { throw Failure("Shift Tab in the notice") }
    key(48, "\t")
    for (code, text) in [(36, "\r"), (49, " "), (36, "\r")] {
      let open = button("font-status-toggle").isAccessibilityExpanded()
      key(UInt16(code), text)
      guard button("font-status-toggle").isAccessibilityExpanded() != open else { throw Failure("Notice key \(code)") }
    }
    try await settle()
    workspace.layoutSubtreeIfNeeded()
    guard let strip = workspace.hitTest(workspace.convert(CGPoint(x: 300, y: 10), to: workspace.superview)),
          strip.isDescendant(of: notice), workspace.registeredDraggedTypes.contains(.fileURL) else { throw Failure("Drop on the notice") }
    print("font notice", String(data: try JSONEncoder().encode(texts()), encoding: .utf8)!)
    guard frame.minY == notice.frame.height, frame.minY > closed, texts().count > 1,
          button("font-status-toggle").isAccessibilityExpanded() else { throw Failure("Notice list") }
    try capture("notice.png")
    if trial.hasSuffix("list") { return }
    try await press("font-status-select")
    let names = state?.selection.compactMap { state?.rows.layer($0)?.name }.sorted() ?? []
    guard names == ["Gone", "Hand", "Mono", "Mono too"], window.firstResponder === self else { throw Failure("Notice selection \(names)") }
    changePage(next: true)
    try await settle()
    workspace.layoutSubtreeIfNeeded()
    guard notice.isHidden, frame.minY == 0 else { throw Failure("Notice on a complete page") }
    changePage(next: false)
    try await settle()
    workspace.layoutSubtreeIfNeeded()
    guard !notice.isHidden, texts().count > 1, state?.dirty == false else { throw Failure("Notice after return") }
    split(down: false)
    try await settle()
    workspace.layoutSubtreeIfNeeded()
    window.makeFirstResponder(self)
    try tabThroughNotice()
    key(48, "\t")
    guard window.firstResponder === handles[0] else { throw Failure("Tab did not reach the divider") }
    try await tabFromLastDivider { key(48, "\t") }
    window.makeFirstResponder(self)
    toggleUI()
    workspace.layoutSubtreeIfNeeded()
    guard !notice.isHidden, frame.minY > 0 else { throw Failure("Notice without panels") }
    print("font notice passed")
  }

  private func capturePaint(width: CGFloat = 850, height: CGFloat = 340, in target: URL) throws {
    let patch = project(CGRect(x: 0, y: 0, width: width, height: height))
    guard scale == 1, bounds.contains(patch), let rep = bitmapImageRepForCachingDisplay(in: bounds)
      else { throw Failure("Blend capture") }
    cacheDisplay(in: bounds, to: rep)
    let ratio = CGFloat(rep.pixelsWide) / bounds.width
    let crop = patch.applying(CGAffineTransform(scaleX: ratio, y: ratio))
    guard let pixels = rep.cgImage?.cropping(to: crop),
          let png = NSBitmapImageRep(cgImage: pixels).representation(using: .png, properties: [:])
      else { throw Failure("Blend pixels") }
    try png.write(to: target.appendingPathComponent("roots.png"))
    // Also exercise a y-up device context, as in layer-backed drawing.
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let dest = CGContext(data: nil, width: rep.pixelsWide, height: rep.pixelsHigh,
                               bitsPerComponent: 8, bytesPerRow: 0, space: space,
                               bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { throw Failure("Blend context") }
    dest.translateBy(x: 0, y: CGFloat(rep.pixelsHigh))
    dest.scaleBy(x: ratio, y: -ratio)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: dest, flipped: true)
    draw(bounds)
    NSGraphicsContext.restoreGraphicsState()
    guard let direct = dest.makeImage()?.cropping(to: crop),
          let data = NSBitmapImageRep(cgImage: direct).representation(using: .png, properties: [:])
      else { throw Failure("Direct blend pixels") }
    try data.write(to: target.appendingPathComponent("direct.png"))
  }

  private func testSmallCapsEdit(reopen: Bool) async throws {
    guard let window, let engine, let rows = state?.rows, rows.count == 5
      else { throw Failure("Small caps edit fixture") }
    let id = rows[1].id
    @MainActor func check(_ stage: String, revision: Int, dirty: Bool, text: String) async throws {
      let label: [String] = try await engine.request(["op": "testLabelCase", "id": id])
      guard state?.revision == revision, state?.dirty == dirty, label == [text, "SMALL_CAPS"]
        else { throw Failure("Small caps \(stage): revision \(state?.revision ?? -1), dirty \(state?.dirty == true), label \(label)") }
      let target = reopen ? folder : folder.appendingPathComponent(stage)
      if !reopen { try FileManager.default.createDirectory(at: target, withIntermediateDirectories: false) }
      try capturePaint(in: target)
      print("small caps", stage, revision, dirty, label)
    }
    if reopen {
      try await check("reopen", revision: 0, dirty: false, text: "abcabc")
      print("small caps copy reopened")
      return
    }

    try await check("open", revision: 0, dirty: false, text: "abc")
    let point = project(CGRect(x: rows[1].x + 20, y: rows[1].y + 50, width: 0, height: 0)).origin
    for count in 1...2 {
      let press = NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
      mouseDown(with: press)
      release(press)
    }
    try await settle()
    guard state?.labelTarget == id, selectedText?.selectedString == "abc" else { throw Failure("Small caps double click") }
    let replacement = "abcabc"
    setMarkedText(replacement, selectedRange: NSRange(location: replacement.utf16.count, length: 0),
                  replacementRange: NSRange(location: NSNotFound, length: 0))
    try await settle()
    guard markedPreview?.selection.text == replacement else { throw Failure("Small caps marked draft") }
    try await check("draft", revision: 0, dirty: false, text: "abc")

    unmarkText()
    try await settle()
    try await check("commit", revision: 1, dirty: true, text: replacement)
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "", isARepeat: false, keyCode: 53)!)
    guard selectedText == nil, !hasMarkedText() else { throw Failure("Small caps edit did not close") }
    guard state?.revision == 1 else { throw Failure("Escape changed the small caps edit") }
    history("undo")
    try await settle()
    try await check("undo", revision: 2, dirty: false, text: "abc")
    history("redo")
    try await settle()
    try await check("redo", revision: 3, dirty: true, text: replacement)
    print("small caps draft, commit, undo and redo captured")
  }

  private func testSmallCapsRange(reopen: Bool) async throws {
    guard let window, let engine, let rows = state?.rows, rows.count == 5
      else { throw Failure("Small caps range fixture") }
    let id = rows[0].id
    @MainActor func check(_ stage: String, revision: Int, dirty: Bool) async throws {
      try await settle()
      let label: [String] = try await engine.request(["op": "testLabelCase", "id": id])
      guard state?.revision == revision, state?.dirty == dirty, label == ["abc", "ORIGINAL"],
            selectedText == nil
        else { throw Failure("Small caps range \(stage): revision \(state?.revision ?? -1), label \(label)") }
      let target = reopen ? folder : folder.appendingPathComponent(stage)
      if !reopen { try FileManager.default.createDirectory(at: target, withIntermediateDirectories: false) }
      try capturePaint(in: target)
      print("small caps range", stage, revision, dirty, label)
    }
    if reopen {
      try await check("reopen", revision: 0, dirty: false)
      print("small caps copy reopened")
      return
    }

    try await check("open", revision: 0, dirty: false)
    apply(["kind": "select", "ids": [id]])
    try await settle()
    guard window.makeFirstResponder(self) else { throw Failure("Small caps range focus") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("start", false))
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    requestLabelSelection(id, engine: engine, edit: .move("right", true))
    try await settle()
    guard selectedText?.start == 1, selectedText?.end == 2, selectedText?.selectedString == "b",
          !caseMenu.isHidden, caseMenu.isEnabled, caseMenu.item(at: 4)?.isEnabled == true,
          caseMenu.indexOfSelectedItem == 0
      else { throw Failure("Small caps range selection and menu") }
    caseMenu.selectItem(at: 4)
    _ = caseMenu.sendAction(caseMenu.action, to: caseMenu.target)
    try await settle()
    guard selectedText?.selectedString == "b", selectedText?.caseStyle?.textCase == "SMALL_CAPS",
          window.firstResponder === self, caseMenu.indexOfSelectedItem == 4
      else { throw Failure("Small caps range action") }
    keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "", isARepeat: false, keyCode: 53)!)
    try await check("commit", revision: 1, dirty: true)
    history("undo")
    try await check("undo", revision: 2, dirty: false)
    history("redo")
    try await check("redo", revision: 3, dirty: true)
    print("small caps range commit, undo and redo captured")
  }

  private func testPaintCycles() async throws {
    let images = NSHashTable<NSImage>.weakObjects()
    let engines = NSHashTable<Engine>.weakObjects()
    for cycle in 1...20 {
      if cycle > 1 {
        open(folder.appendingPathComponent("gold-preview.fig"))
        try await settle()
      }
      guard state?.dirty == false, state?.rows.count == 64, pictures.count == 64,
            engine != nil, order.count == 1 else { throw Failure("Missing paint resources") }
      displayIfNeeded()
      engines.add(engine)
      for (image, _) in pictures.values { images.add(image) }
      guard images.allObjects.count == 64, engines.allObjects.count == 1 else {
        throw Failure("Paint resources not tracked")
      }
      closeTab()
      guard state == nil, engine == nil, pictures.isEmpty, tabs.isEmpty, order.isEmpty else {
        throw Failure("Document still open")
      }
      for _ in 0..<100 {
        try await Task.sleep(nanoseconds: 10_000_000)
        if images.allObjects.isEmpty && engines.allObjects.isEmpty { break }
      }
      print("paint retired", cycle, images.allObjects.count, engines.allObjects.count)
      guard images.allObjects.isEmpty, engines.allObjects.isEmpty else {
        throw Failure("Paint resources still alive")
      }
    }
    print("paint cycles passed")
  }

  private func testBooleanMatrix() throws {
    guard let rows = state?.rows, rows.count == 1,
          let (image, offset) = pictures[rows[0].id], offset == .zero,
          let actual = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
          let expected = NSBitmapImageRep(data: try Data(contentsOf: folder.appendingPathComponent("reference.png")))?.cgImage,
          let space = CGColorSpace(name: CGColorSpace.sRGB)
      else { throw Failure("Missing Boolean matrix") }
    func pixels(_ input: CGImage) throws -> Data {
      guard input.width == 720, input.height == 1200,
            let context = CGContext(data: nil, width: 720, height: 1200,
              bitsPerComponent: 8, bytesPerRow: 2880, space: space,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
            let storage = context.data else { throw Failure("Boolean matrix dimensions") }
      context.draw(input, in: CGRect(x: 0, y: 0, width: 720, height: 1200))
      return withExtendedLifetime(context) { Data(bytes: storage, count: 2880 * 1200) }
    }
    let target = try pixels(actual)
    guard try target == pixels(expected) else { throw Failure("Boolean matrix pixels") }
    print("paint boolean passed", target.count)
  }

  private func testGradientImages() throws {
    struct Reference: Decodable {
      struct Step: Decodable { let raster: [[Int]] }
      let probes: [[Int]]
      let steps: [Step]
    }
    let data = try Data(contentsOf: folder.appendingPathComponent("gradient.json"))
    let reference = try JSONDecoder().decode(Reference.self, from: data)
    guard let rows = state?.rows, rows.count == 5, reference.probes.count == 11,
          reference.steps.count == 8, let space = CGColorSpace(name: CGColorSpace.sRGB)
      else { throw Failure("Missing gradients") }
    for index in 0..<5 {
      guard let row = rows.first(where: { $0.x == CGFloat(index * 200) }),
            let (image, offset) = pictures[row.id], offset == .zero,
            let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
            cg.width == 200, cg.height == 120,
            let context = CGContext(data: nil, width: 200, height: 120,
              bitsPerComponent: 8, bytesPerRow: 800, space: space,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
            let storage = context.data else { throw Failure("Missing gradient raster") }
      context.draw(cg, in: CGRect(x: 0, y: 0, width: 200, height: 120))
      let expected = reference.steps[index + 1].raster
      guard expected.count == reference.probes.count else { throw Failure("Gradient count") }
      try withExtendedLifetime(context) {
        let bytes = storage.assumingMemoryBound(to: UInt8.self)
        for (point, rgba) in zip(reference.probes, expected) {
          guard point.count == 2, (0..<200).contains(point[0]), (0..<120).contains(point[1])
            else { throw Failure("Gradient point") }
          let start = point[1] * 800 + point[0] * 4
          let actual = (0..<4).map { Int(bytes[start + $0]) }
          guard actual == rgba else { throw Failure("Gradient \(index) \(point) \(actual) vs \(rgba)") }
        }
      }
      print("gradient raster", index, expected.count)
    }
    print("paint ramps passed")
  }

  private func testImageFilters() throws {
    struct Sample: Decodable {
      let y: Int
      let expected: [[Int]]
    }
    let data = try Data(contentsOf: folder.appendingPathComponent("filters.json"))
    let samples = try JSONDecoder().decode([Sample].self, from: data)
    guard samples.count == 19, let rows = state?.rows, rows.count == samples.count,
          let space = CGColorSpace(name: CGColorSpace.sRGB) else { throw Failure("Missing filters") }
    for (index, sample) in samples.enumerated() {
      let width = index < 15 ? 16 : 12
      guard sample.y == index * 4, sample.expected.count == width,
            let row = rows.first(where: { $0.y == CGFloat(sample.y) }),
            let (image, offset) = pictures[row.id], offset == .zero,
            let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
            cg.width == width, cg.height == 1,
            let context = CGContext(data: nil, width: width, height: 1,
              bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
            let storage = context.data else { throw Failure("Missing filter row \(index)") }
      context.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: 1))
      try withExtendedLifetime(context) {
        let bytes = storage.assumingMemoryBound(to: UInt8.self)
        for (x, rgb) in sample.expected.enumerated() {
          guard rgb.count == 3, bytes[x * 4 + 3] == 255 else { throw Failure("Filter alpha") }
          for c in 0..<3 where abs(Int(bytes[x * 4 + c]) - rgb[c]) > 1 {
            throw Failure("Filter row \(index), pixel \(x), channel \(c)")
          }
        }
      }
      print("filter row", index, width)
    }
    print("paint filters passed")
  }

  private func testPaintImages() throws {
    guard let rows = state?.rows, rows.count == 3, let space = CGColorSpace(name: CGColorSpace.sRGB)
      else { throw Failure("Missing embedded image rows") }
    let left = [250, 245, 230, 255], right = [40, 90, 200, 255]
    for (x, width) in [(40, 32), (100, 128), (260, 32)] {
      guard let row = rows.first(where: { $0.x == CGFloat(x) }),
            let (image, offset) = pictures[row.id], offset == .zero,
            let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
            cg.width == width, cg.height == width,
            let context = CGContext(data: nil, width: width, height: width,
              bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
            let data = context.data else { throw Failure("Missing image raster") }
      context.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: width))
      try withExtendedLifetime(context) {
        let line = data.assumingMemoryBound(to: UInt8.self).advanced(by: 16 * width * 4)
        for i in 0..<(width * 4) {
          let value = Int(line[i])
          if x == 260 {
            guard abs(2 * value - left[i % 4] - right[i % 4]) <= 1 else { throw Failure("Stripe average") }
          } else {
            guard value == (i < width * 2 ? left : right)[i % 4] else { throw Failure("Image boundary") }
          }
        }
      }
      print("image row", x, width)
    }
    print("paint images passed")
  }

  private func testPaintDashes() throws {
    struct Sample: Decodable {
      let name: String
      let x, y: Int
      let alpha: [Int]
    }
    let data = try Data(contentsOf: folder.appendingPathComponent("rows.json"))
    let samples = try JSONDecoder().decode([Sample].self, from: data)
    guard samples.count == 6, let rows = state?.rows, rows.count == samples.count
      else { throw Failure("Missing dash rows") }
    for sample in samples {
      guard let row = rows.first(where: { $0.name == sample.name }),
            let (image, offset) = pictures[row.id], let bytes = image.tiffRepresentation,
            let rep = NSBitmapImageRep(data: bytes),
            CGFloat(rep.pixelsWide) == image.size.width, CGFloat(rep.pixelsHigh) == image.size.height
        else { throw Failure("Missing 1x dash raster " + sample.name) }
      let x = sample.x - Int(row.x + offset.x), y = sample.y - Int(row.y + offset.y)
      var worst = 0, sum = 0
      for (i, alpha) in sample.alpha.enumerated() {
        let px = x + 2 * i
        guard (0..<rep.pixelsWide).contains(px), (0..<rep.pixelsHigh).contains(y),
              let color = rep.colorAt(x: px, y: y)
          else { throw Failure("Dash sample outside image") }
        let delta = abs(Int((color.alphaComponent * 255).rounded()) - alpha)
        worst = max(worst, delta)
        sum += delta * delta
      }
      let rms = sqrt(Double(sum) / Double(sample.alpha.count))
      print("dash row", sample.name, worst, rms)
      guard worst <= 10, rms <= 3 else { throw Failure("Dash alpha " + sample.name) }
    }
    print("paint dashes passed")
  }

  private func testPaintOverlap() async throws {
    guard let back = state?.rows.first, state?.rows.count == 2,
          scale == 1, state?.selection.isEmpty == true else { throw Failure("Paint fixture") }
    let patch = project(CGRect(x: 40, y: 40, width: 120, height: 80))
    @MainActor func capture(_ stage: String) throws {
      guard let rep = bitmapImageRepForCachingDisplay(in: patch) else { throw Failure("Paint capture") }
      cacheDisplay(in: patch, to: rep)
      let dpr = rep.pixelsWide / 120
      guard [1, 2].contains(dpr), rep.pixelsWide == 120 * dpr, rep.pixelsHigh == 80 * dpr,
            let bytes = rep.representation(using: .png, properties: [:]) else { throw Failure("Paint scale") }
      try bytes.write(to: folder.appendingPathComponent(stage + ".png"))
      let points = [(60, 60), (100, 75), (120, 75), (140, 75), (121, 75), (118, 75), (90, 108)]
      // Color-match the capture as an image. colorAt on the cached
      // representation can interpret Display P3 components as device RGB.
      guard let image = rep.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB),
            let context = CGContext(data: nil, width: image.width, height: image.height,
              bitsPerComponent: 8, bytesPerRow: image.width * 4, space: space,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
            let base = context.data else { throw Failure("Paint color conversion") }
      context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
      let pixels = try withExtendedLifetime(context) {
        let channels = base.assumingMemoryBound(to: UInt8.self)
        func pixel(_ x: Int, _ y: Int) -> [Int] {
          let offset = (y * image.width + x) * 4
          return (0..<4).map { Int(channels[offset + $0]) }
        }
        if stage == "selected" && dpr == 2 {
          // The edge at x=160 spans only columns 159 and 160.
          let blue = pixel(120, 70)
          guard pixel(158, 70) == blue, pixel(161, 70) == blue,
                pixel(159, 70) == pixel(160, 70) else { throw Failure("Selection stroke width") }
        }
        return points.map { x, y in pixel((x - 40) * dpr, (y - 40) * dpr) }
      }
      let result: [String: Any] = ["scale": dpr, "pixels": pixels, "selection": state?.selection ?? []]
      try JSONSerialization.data(withJSONObject: result).write(to: folder.appendingPathComponent(stage + ".json"))
    }
    guard let window else { throw Failure("Paint window") }
    func event(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat) -> NSEvent {
      let point = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      return NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    }
    try capture("scene")
    mouseMoved(with: event(.mouseMoved, 60, 60))
    guard hover?.id == back.id else { throw Failure("Paint hover") }
    try capture("hover")
    mouseMoved(with: event(.mouseMoved, 180, 140))
    try capture("unhovered")
    // Include both empty drag paths outside the smaller artwork patch.
    let area = project(CGRect(x: 110, y: 60, width: 80, height: 90))
    @MainActor func dragPixels() throws -> Data {
      guard let rep = bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Empty drag capture") }
      cacheDisplay(in: area, to: rep)
      guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Empty drag PNG") }
      return data
    }
    let blank = try dragPixels()
    mouseDown(with: event(.leftMouseDown, 180, 140))
    for (x, y) in [(180, 70), (118, 140)] {
      mouseDragged(with: event(.leftMouseDragged, CGFloat(x), CGFloat(y)))
      guard marquee?.rect?.isEmpty == true, try dragPixels() == blank else { throw Failure("Empty drag line") }
    }
    mouseDragged(with: event(.leftMouseDragged, 118, 70))
    guard marquee != nil else { throw Failure("Paint marquee") }
    try capture("marquee")
    cancelOperation(nil)
    mouseUp(with: event(.leftMouseUp, 118, 70))
    try await settle()
    try capture("cancelled")
    apply(["kind": "select", "ids": [back.id]])
    try await settle()
    try capture("selected")
    apply(["kind": "select", "ids": [String]()])
    try await settle()
    try capture("restored")
    guard state?.revision == 0, state?.dirty == false, state?.undo == nil else { throw Failure("Paint changed document") }
    print("paint overlap passed")
    try await testPaintHistory()
  }

  private func testPaintHistory() async throws {
    let original = Set(pictures.keys)
    insert()
    try await settle()
    guard let id = state?.selection.first, state?.revision == 1, !original.contains(id),
          Set(pictures.keys) == original.union([id]), let (image, _) = pictures[id],
          let pixels = image.tiffRepresentation else { throw Failure("Insert image") }
    for (i, action) in ["undo", "redo", "undo", "redo"].enumerated() {
      history(action)
      try await settle()
      let expected = action == "undo" ? original : original.union([id])
      guard state?.revision == i + 2, Set(pictures.keys) == expected,
            action == "undo" || pictures[id]?.0.tiffRepresentation == pixels
        else { throw Failure("History image " + action) }
      print("paint history", action, pictures.count)
    }
    print("paint history passed")
  }

  private func testGridSize() async throws {
    guard let row = state?.rows.first, row.width == 50, row.height == 50,
          sizeText(row.box.size) == "50 × 50",
          sizeText(CGSize(width: 33.333, height: 0.126)) == "33.33 × 0.13"
      else { throw Failure("Grid size format") }
    let anchor = project(row.box)
    let point = CGPoint(x: anchor.midX, y: anchor.maxY)
    let patch = CGRect(x: point.x - 30, y: point.y, width: 60, height: 30)
    @MainActor func sample() throws -> NSBitmapImageRep {
      guard let rep = bitmapImageRepForCachingDisplay(in: patch) else { throw Failure("Missing grid size image") }
      cacheDisplay(in: patch, to: rep)
      return rep
    }
    for level: CGFloat in [1, 2, 0.2, 0.1] {
      wheelInput(at: point, dx: 0, dy: 50 * log2(level / scale), flags: [.control])
      try await settle()
      let blank = try sample()
      apply(["kind": "select", "ids": [row.id]])
      try await settle()
      let marked = try sample()
      let ratio = marked.pixelsHigh / 30
      var lines = 0
      for y in (3 * ratio)..<marked.pixelsHigh {
        var changed = 0
        for x in 0..<marked.pixelsWide where marked.colorAt(x: x, y: y) != blank.colorAt(x: x, y: y) {
          changed += 1
        }
        if changed > 15 * ratio { lines += 1 }
      }
      print("grid size", scale, ratio, lines)
      guard ratio > 0, abs(scale - level) < 0.00001, lines == (level < 0.2 ? 0 : 18 * ratio),
            state?.selection == [row.id], state?.revision == 0, state?.undo == nil
        else { throw Failure("Grid size label") }
      apply(["kind": "select", "ids": [String]()])
      try await settle()
    }
    print("grid size passed")
  }

  private func testMarqueeBorder() async throws {
    guard let window, let row = state?.rows.first, row.name == "Large" else { throw Failure("Missing Large") }
    zoomActive(to: 0.05)
    try await settle()
    let layer = project(row.box)
    // Center a one-point stroke on a pixel at 1x and between pixels at 2x.
    let offset: CGFloat = window.backingScaleFactor == 1 ? 0.5 : 0
    let from = CGPoint(x: floor(layer.minX) - 40 + offset, y: floor(layer.minY) - 40 + offset)
    let to = CGPoint(x: ceil(layer.maxX) + 40, y: ceil(layer.maxY) + 40)
    guard abs(scale - 0.05) < 0.00001, singlePane.bounds.contains(from), singlePane.bounds.contains(to)
      else { throw Failure("Low zoom camera") }
    @MainActor func event(_ type: NSEvent.EventType, _ point: CGPoint) -> NSEvent {
      NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    }
    mouseDown(with: event(.leftMouseDown, from))
    mouseDragged(with: event(.leftMouseDragged, to))
    let area = CGRect(x: floor(from.x) - 10, y: floor(from.y) + 20, width: 20, height: 10)
    guard marquee?.ids == [row.id], let rep = bitmapImageRepForCachingDisplay(in: area)
      else { throw Failure("Missing low zoom marquee") }
    cacheDisplay(in: area, to: rep)
    var pixels = 0
    for x in 0..<rep.pixelsWide {
      guard let c = rep.colorAt(x: x, y: rep.pixelsHigh / 2)?.usingColorSpace(.sRGB)
        else { throw Failure("Missing marquee pixel") }
      if (c.blueComponent - c.redComponent) * c.alphaComponent > 0.31 { pixels += 1 }
    }
    let ratio = CGFloat(rep.pixelsWide) / area.width
    print("marquee border", pixels, ratio)
    guard CGFloat(pixels) == ratio else { throw Failure("Low zoom border width") }
    mouseUp(with: event(.leftMouseUp, to))
    try await settle()
    guard marquee == nil, state?.selection == [row.id], state?.revision == 0, state?.dirty == false,
          state?.undo == nil else { throw Failure("Low zoom release") }
    print("low zoom passed")
  }

  private func testSectionSelection(frameCount: Int) async throws {
    guard let window, let section = state?.rows.first, let children = section.parts,
          children.count == frameCount else { throw Failure("Missing section frames") }
    @MainActor func event(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat, _ flags: NSEvent.ModifierFlags = [], count: Int = 1) -> NSEvent {
      let p = project(CGRect(x: x, y: y, width: 0, height: 0)).origin
      return NSEvent.mouseEvent(with: type, location: convert(p, to: nil), modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: count, pressure: 1)!
    }
    @MainActor func check(_ ids: [String]) async throws {
      try await settle()
      guard state?.selection == ids, state?.revision == 0, state?.dirty == false, state?.undo == nil
        else { throw Failure("Section selection " + ids.joined(separator: ",")) }
    }
    @MainActor func padding() {
      mouseDown(with: event(.leftMouseDown, 700, 400))
      mouseUp(with: event(.leftMouseUp, 700, 400))
    }
    @MainActor func click(_ x: CGFloat, _ y: CGFloat) {
      mouseDown(with: event(.leftMouseDown, x, y))
      mouseUp(with: event(.leftMouseUp, x, y))
    }
    if trial == "diagonal-caption" {
      let paper = children[0]
      guard let caption = paper.contents?.first else { throw Failure("Missing caption") }
      guard let anchor = caption.sizeAnchor, anchor.count == 3,
            abs(anchor[2] + 45) < 0.001, sizeText(caption.box.size) == "200 × 40"
        else { throw Failure("Missing caption size anchor") }
      // Sample 15 points below the right edge in the label's rotated axes.
      let shift = 100 / sqrt(CGFloat(2))
      let edge = project(CGRect(x: 200 + shift, y: 120 + shift, width: 0, height: 0)).origin
      let offset = 15 / sqrt(CGFloat(2))
      let patch = CGRect(x: floor(edge.x + offset) - 4, y: floor(edge.y + offset) - 4, width: 8, height: 8)
      // Twenty points along the text axis puts this patch above an upright pill
      // and outside the outline, still inside the rotated label.
      let along = 20 / sqrt(CGFloat(2))
      let end = patch.offsetBy(dx: floor(along), dy: -floor(along))
      @MainActor func pixels(_ patch: CGRect) throws -> Data {
        guard let rep = bitmapImageRepForCachingDisplay(in: patch) else { throw Failure("Missing size sample") }
        cacheDisplay(in: patch, to: rep)
        guard let data = rep.representation(using: .png, properties: [:]) else { throw Failure("Missing size PNG") }
        return data
      }
      let blank = try pixels(patch), emptyEnd = try pixels(end)
      rightMouseDown(with: event(.rightMouseDown, 140, 60))
      try await check([caption.id])
      guard try pixels(patch) != blank else { throw Failure("Missing diagonal size") }
      guard try pixels(end) != emptyEnd else { throw Failure("Missing rotated end") }
      rightMouseDown(with: event(.rightMouseDown, 140, 180))
      try await check([paper.id])
      click(550, 350)
      try await check([])
      guard try pixels(patch) == blank, try pixels(end) == emptyEnd else { throw Failure("Stale diagonal size") }
      let drags: [(CGFloat, CGFloat, [String])] = [(140, 60, [caption.id]), (110, 130, [])]
      for (x, y, ids) in drags {
        mouseDown(with: event(.leftMouseDown, 20, 20))
        mouseDragged(with: event(.leftMouseDragged, x, y))
        mouseUp(with: event(.leftMouseUp, x, y))
        try await check(ids)
      }
      print(trial + " passed")
      return
    }
    if trial == "turned-title" {
      let board = children[0]
      guard let title = board.contents?.first?.contents?.first, title.axes != nil
        else { throw Failure("Missing rotated title") }
      let points: [(CGFloat, CGFloat, String)] = [(150, 110, title.id), (168, 110, title.id),
        (169, 110, board.id), (100, 60, board.id), (150, 40, board.id)]
      for (x, y, target) in points {
        mouseDown(with: event(.leftMouseDown, x, y, [.command]))
        mouseUp(with: event(.leftMouseUp, x, y, [.command]))
        try await check([target])
      }
      zoomActive(to: 2)
      try await check([board.id])
      guard scale == 2 else { throw Failure("Rotated text zoom") }
      for (x, target) in [(CGFloat(166), title.id), (167, board.id)] {
        mouseDown(with: event(.leftMouseDown, x, 110, [.command]))
        mouseUp(with: event(.leftMouseUp, x, 110, [.command]))
        try await check([target])
      }
      print(trial + " passed")
      return
    }
    if trial == "mixed-marquee" {
      guard let items = children[0].contents, items.count == 3,
            items[1].hidden == true, items[2].locked == true
        else { throw Failure("Missing mixed marquee frames") }
      for x: CGFloat in [20, 360] {
        mouseDown(with: event(.leftMouseDown, x, 20))
        mouseDragged(with: event(.leftMouseDragged, 490, 240))
        mouseUp(with: event(.leftMouseUp, 490, 240))
        try await check(x == 20 ? [items[0].id] : [])
      }
      print(trial + " passed")
      return
    }
    if trial == "mixed-row" {
      guard let rows = state?.rows, rows.count == 2,
            let dark = rows[1].parts?.first, let last = dark.contents?.last,
            let first = children[0].contents?.first, let chip = first.contents?.first?.contents?.first
        else { throw Failure("Missing mixed rows") }
      let cases: [(CGFloat, CGFloat, Layer, Layer)] = [(240, 70, first, children[0]), (100, 470, last, dark)]
      for (x, y, row, parent) in cases {
        click(x, y)
        try await check([row.id])
        click(240, 280)
        try await check([])
        rightMouseDown(with: event(.rightMouseDown, x, y))
        try await check([row.id])
        mouseDown(with: event(.leftMouseDown, x, y, [.command]))
        mouseUp(with: event(.leftMouseUp, x, y, [.command]))
        try await check([parent.id])
      }
      mouseDown(with: event(.leftMouseDown, 100, 70, [.command]))
      mouseUp(with: event(.leftMouseUp, 100, 70, [.command]))
      try await check([chip.id])
      guard let cards = first.contents, cards.count == 3, let pair = cards[1].contents,
            pair.count == 2, pair.allSatisfy({ $0.hidden == true }), window.makeFirstResponder(self)
        else { throw Failure("Missing hidden children") }
      @MainActor func step(_ code: UInt16, _ ids: [String], shift: Bool = false) async throws {
        let value = code == 48 ? "\t" : "\r"
        window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? [.shift] : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: value, charactersIgnoringModifiers: value, isARepeat: false, keyCode: code)!)
        try await check(ids)
      }
      try await step(36, [cards[0].id], shift: true)
      try await step(48, [cards[2].id])
      try await step(48, [cards[1].id])
      try await step(36, pair.map(\.id))
      try await step(48, pair.reversed().map(\.id))
      try await step(36, [cards[1].id], shift: true)
      try await step(48, [cards[0].id])
      print(trial + " passed")
      return
    }
    if trial == "text-stack" {
      guard let stack = children[0].contents?.first, let title = stack.contents?.first
        else { throw Failure("Missing text stack") }
      click(100, 110)
      try await check([stack.id])
      click(100, 110)
      try await check([stack.id])
      mouseDown(with: event(.leftMouseDown, 100, 60, [.command]))
      mouseUp(with: event(.leftMouseUp, 100, 60, [.command]))
      try await check([title.id])
      click(100, 110)
      try await check([stack.id])
      rightMouseDown(with: event(.rightMouseDown, 100, 60))
      try await check([title.id])
      rightMouseDown(with: event(.rightMouseDown, 100, 110))
      try await check([stack.id])
      print(trial + " passed")
      return
    }
    if trial.hasPrefix("painted-") {
      guard let first = children[0].contents?.first, let cards = first.contents, cards.count == 3
        else { throw Failure("Missing cards") }
      if trial == "painted-parent" {
        click(170, 70)
        try await check([first.id])
        click(240, 280)
        try await check([])
        rightMouseDown(with: event(.rightMouseDown, 170, 70))
        try await check([first.id])
        mouseDown(with: event(.leftMouseDown, 170, 70, [.command]))
        mouseUp(with: event(.leftMouseUp, 170, 70, [.command]))
        try await check([children[0].id])
      } else {
        click(100, 70)
        try await check([first.id])
        mouseDown(with: event(.leftMouseDown, 100, 70, count: 2))
        mouseUp(with: event(.leftMouseUp, 100, 70, count: 2))
        try await check([cards[0].id])
        click(240, 104)
        try await check([cards[1].id])
        mouseDown(with: event(.leftMouseDown, 240, 104, [.command]))
        mouseUp(with: event(.leftMouseUp, 240, 104, [.command]))
        try await check([first.id])
      }
      print(trial + " passed")
      return
    }
    if trial == "section-order" {
      guard let items = children.first?.contents, items.map({ $0.name }) == ["First", "Second", "Third"],
            window.makeFirstResponder(self) else { throw Failure("Strip order") }
      click(135, 100)
      try await check([items[0].id])
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\t", charactersIgnoringModifiers: "\t", isARepeat: false, keyCode: 48)!)
      try await check([items[2].id])
      rightMouseDown(with: event(.rightMouseDown, 220, 100))
      try await check([items[1].id])
      click(135, 220)
      try await check([items[0].id])
      print(trial + " passed")
      return
    }
    if trial == "section-swatches" {
      @MainActor func press(_ x: CGFloat, _ y: CGFloat, _ name: String, count: Int = 1) async throws {
        mouseDown(with: event(.leftMouseDown, x, y, count: count))
        mouseUp(with: event(.leftMouseUp, x, y, count: count))
        try await settle()
        guard let layer = state?.selected, layer.name == name else { throw Failure("Expected " + name) }
        try await check([layer.id])
      }
      let gaps: [(CGFloat, CGFloat, String)] = [(170, 70, "Light Row 1"), (240, 130, "Rows"), (240, 104, "Light Row 1")]
      for (x, y, target) in gaps {
        try await press(x, y, target)
        click(240, 280)
        try await check([])
        rightMouseDown(with: event(.rightMouseDown, x, y))
        try await settle()
        guard state?.selected?.name == target else { throw Failure("Secondary gap hit") }
        click(240, 280)
        try await check([])
        mouseDown(with: event(.leftMouseDown, x, y, [.command]))
        mouseUp(with: event(.leftMouseUp, x, y, [.command]))
        try await check([children[0].id])
        click(240, 280)
        try await check([])
      }
      for name in ["Card 2", "Light Row 1 Card 2"] {
        click(240, 70)
        try await press(240, 70, name, count: 2)
      }
      click(20, 250)
      try await check([])
      click(20, 250)
      try await check([section.id])
      click(240, 280)
      try await check([])
      try await press(240, 70, "Light Row 1")
      try await press(240, 70, "Card 2", count: 2)
      try await press(240, 70, "Light Row 1 Card 2", count: 2)
      try await press(380, 170, "Light Row 2")
      try await press(100, 470, "Dark Row 2")
      try await press(100, 470, "Card 1", count: 2)
      try await press(100, 470, "Dark Row 2 Card 1", count: 2)
      click(240, 280)
      try await check([])
      print(trial + " passed")
      return
    }
    if trial.hasPrefix("over-") {
      guard let dark = state?.rows.last, let frame = dark.parts?.first, let chip = frame.contents?.first,
            let back = children.first?.contents?.first else { throw Failure("Missing overlap") }
      click(100, 110)
      try await check([trial == "over-glass" ? back.id : dark.id])
      click(150, 130)
      try await check([])
      rightMouseDown(with: event(.rightMouseDown, 150, 130))
      try await check([frame.id])
      click(150, 130)
      try await check([])
      mouseDown(with: event(.leftMouseDown, 150, 130))
      mouseDragged(with: event(.leftMouseDragged, 530, 230))
      mouseUp(with: event(.leftMouseUp, 530, 230))
      try await check([chip.id])
      print(trial + " passed")
      return
    }
    if trial == "section-pair" {
      guard let dark = state?.rows.last, let frames = dark.parts, frames.count == 2,
            let lightChip = children[0].contents?.first, let a = frames[0].contents?.first,
            let b = frames[1].contents?.first, window.makeFirstResponder(self)
        else { throw Failure("Missing paired sections") }
      @MainActor func step(_ code: UInt16, shift: Bool = false) {
        let text = code == 48 ? "\t" : "\r"
        window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? [.shift] : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: text, charactersIgnoringModifiers: text,
          isARepeat: false, keyCode: code)!)
      }
      click(120, 100)
      try await check([lightChip.id])
      click(120, 400)
      try await check([a.id])
      click(460, 400)
      try await check([b.id])
      rightMouseDown(with: event(.rightMouseDown, 460, 400))
      try await check([b.id])
      step(36, shift: true)
      try await check([frames[1].id])
      step(48)
      try await check([frames[0].id])
      step(36)
      try await check([a.id])
      step(36, shift: true)
      try await check([frames[0].id])
      step(36, shift: true)
      try await check([dark.id])
      mouseDown(with: event(.leftMouseDown, 460, 400, [.shift]))
      mouseUp(with: event(.leftMouseUp, 460, 400, [.shift]))
      try await check([b.id])
      click(120, 280)
      try await check([])
      mouseDown(with: event(.leftMouseDown, 20, 330))
      mouseDragged(with: event(.leftMouseDragged, 480, 460))
      mouseUp(with: event(.leftMouseUp, 480, 460))
      try await check(frames.map { $0.id })
      print(trial + " passed")
      return
    }
    if trial.hasSuffix("-clear") {
      let clear = trial == "both-clear"
      guard let leaf = children[1].contents?.first else { throw Failure("Missing painted child") }
      click(150, 155)
      try await check(clear ? [] : [children[0].id])
      if !clear {
        for rapid in [false, true] {
          if rapid {
            click(330, 110)
            try await check([leaf.id])
            click(150, 155)
          }
          mouseDown(with: event(.leftMouseDown, 150, 155, count: 2))
          mouseUp(with: event(.leftMouseUp, 150, 155, count: 2))
          try await check([children[0].id])
        }
      }
      rightMouseDown(with: event(.rightMouseDown, 150, 155))
      try await check(clear ? [] : [children[0].id])
      click(330, 110)
      try await check([leaf.id])
      mouseDown(with: event(.leftMouseDown, 150, 155, [.command]))
      mouseUp(with: event(.leftMouseUp, 150, 155, [.command]))
      try await check(clear ? [] : [section.id])
      mouseDown(with: event(.leftMouseDown, 450, 180))
      mouseDragged(with: event(.leftMouseDragged, 140, 85))
      mouseUp(with: event(.leftMouseUp, 140, 85))
      try await check([leaf.id])
      print(trial + " passed")
      return
    }
    if trial.hasPrefix("stack-") {
      guard let back = children[0].contents?.first, let front = children[1].contents?.first,
            back.name == "Back", front.name == "Front" else { throw Failure("Missing stack") }
      for right in [false, true] {
        let top = trial == "stack-locked" ? (right ? children[1].id : back.id) : front.id
        let points: [(CGFloat, String)] = [(190, back.id), (260, top), (300, top),
          (335, trial == "stack-clip" ? back.id : top)]
        for (x, expected) in points {
          if right { rightMouseDown(with: event(.rightMouseDown, x, 180)) }
          else { click(x, 180) }
          try await check([expected])
        }
      }
      print(trial + " passed")
      return
    }
    guard children.map({ $0.name }) == ["Empty", "Full"] else { throw Failure("Section order") }
    if trial == "section-painted" {
      let box = project(section.box)
      let patch = CGRect(x: floor(box.midX), y: floor(box.maxY) - 4, width: 4, height: 8)
      @MainActor func samples() throws -> [NSColor] {
        guard let rep = bitmapImageRepForCachingDisplay(in: patch) else { throw Failure("Section capture") }
        cacheDisplay(in: patch, to: rep)
        return try (0..<rep.pixelsHigh).map { y in
          guard let color = rep.colorAt(x: rep.pixelsWide / 2, y: y) else { throw Failure("Section color") }
          return color
        }
      }
      let before = try samples()
      mouseMoved(with: event(.mouseMoved, 400, 320, [.command]))
      let during = try samples()
      let changed = zip(before, during).filter { $0 != $1 }.count
      print("section hover rows", changed, window.backingScaleFactor)
      guard hover?.id == section.id, CGFloat(changed) == 2 * window.backingScaleFactor
        else { throw Failure("Section hover width") }
      mouseMoved(with: event(.mouseMoved, 400, 510))
      guard hover == nil, try samples() == before else { throw Failure("Section hover exit") }
    }
    mouseDown(with: event(.leftMouseDown, 450, 180, [.command]))
    mouseUp(with: event(.leftMouseUp, 450, 180, [.command]))
    try await check([children[1].id])
    click(450, 180)
    try await check([])
    click(330, 110)
    if trial == "section-painted" {
      guard let leaf = children[1].contents?.first else { throw Failure("Missing painted rectangle") }
      try await check([leaf.id])
      click(450, 180)
      try await check([])
      rightMouseDown(with: event(.rightMouseDown, 330, 110))
      try await check([leaf.id])
      print("section painted passed")
      return
    }
    try await check([])
    guard let unpainted = children[1].contents?.first else { throw Failure("Missing unpainted rectangle") }
    mouseDown(with: event(.leftMouseDown, 330, 110))
    mouseDragged(with: event(.leftMouseDragged, 331, 111))
    mouseUp(with: event(.leftMouseUp, 331, 111))
    try await check([unpainted.id])
    click(450, 180)
    try await check([])
    padding()
    try await check([section.id])
    rightMouseDown(with: event(.rightMouseDown, 450, 180))
    try await check([children[1].id])
    rightMouseDown(with: event(.rightMouseDown, 150, 155))
    try await check([children[0].id])
    rightMouseDown(with: event(.rightMouseDown, 700, 400))
    try await check([section.id])
    padding()
    try await check([])
    mouseDown(with: event(.leftMouseDown, 30, 50))
    mouseDragged(with: event(.leftMouseDragged, 500, 250))
    cancelOperation(nil)
    mouseUp(with: event(.leftMouseUp, 500, 250))
    try await check([])
    for distance: CGFloat in [2, 3] {
      mouseDown(with: event(.leftMouseDown, 30, 50))
      mouseDragged(with: event(.leftMouseDragged, 500, 250))
      mouseDragged(with: event(.leftMouseDragged, 30 + distance, 50))
      mouseUp(with: event(.leftMouseUp, 30 + distance, 50))
      try await check(distance < 3 ? [section.id] : [])
      if distance < 3 { padding(); try await check([]) }
    }
    // CanvasPointer.drag starts at (80,100) with a 50pt pan.
    mouseDown(with: event(.leftMouseDown, 30, 50))
    mouseDragged(with: event(.leftMouseDragged, 500, 250))
    mouseUp(with: event(.leftMouseUp, 500, 250))
    try await check(children.map { $0.id })
    mouseDown(with: event(.leftMouseDown, 150, 155))
    mouseUp(with: event(.leftMouseUp, 150, 155))
    try await check(children.map { $0.id })
    padding()
    try await check([])
    mouseDown(with: event(.leftMouseDown, 80, 100))
    mouseDragged(with: event(.leftMouseDragged, 500, 250))
    mouseUp(with: event(.leftMouseUp, 500, 250))
    try await check([children[0].id])
    print("section clicks passed")
  }

  private func testWorkspace() async throws {
    guard let window, let root = window.contentView else { throw Failure("Workspace window") }
    func view(_ id: String, in parent: NSView) -> NSView? {
      guard !parent.isHidden else { return nil }
      if parent.accessibilityIdentifier() == id { return parent }
      for child in parent.subviews {
        if let match = view(id, in: child) { return match }
      }
      return nil
    }
    func waitFor(_ label: String, _ ready: () -> Bool) async throws {
      let deadline = ProcessInfo.processInfo.systemUptime + 3
      while !ready() {
        guard ProcessInfo.processInfo.systemUptime < deadline else { throw Failure("Workspace \(label)") }
        try await Task.sleep(nanoseconds: 10_000_000)
      }
    }
    func focused(_ id: String) -> Bool {
      guard let target = view(id, in: root) else { return false }
      return window.firstResponder === target
    }
    func press(_ id: String, focus: Bool = false) throws {
      guard let button = view(id, in: root), (!focus || window.makeFirstResponder(button)),
            button.accessibilityPerformPress() else { throw Failure("Workspace press \(id)") }
    }
    func key(_ character: String, _ code: UInt16) {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: character, charactersIgnoringModifiers: character,
        isARepeat: false, keyCode: code)!)
    }
    func enabled(_ id: String, _ expected: Bool, at stage: String) throws {
      guard let button = view(id, in: root), button.isAccessibilityEnabled() == expected else {
        throw Failure("Workspace \(stage): \(id) expected enabled=\(expected), got \(String(describing: view(id, in: root)?.isAccessibilityEnabled()))")
      }
    }
    func menus(_ stage: String, undo: Bool, redo: Bool, leaveOpen: Bool = false) async throws {
      try await waitFor("\(stage): toolbar history") {
        view("undo", in: root)?.isAccessibilityEnabled() == undo &&
        view("redo", in: root)?.isAccessibilityEnabled() == redo
      }
      for id in ["file-menu", "edit-menu", "view-menu"] { try enabled(id, true, at: stage) }
      try press("file-menu")
      try await waitFor("\(stage): File focus") { focused("file-new-design") }
      for id in ["file-save-copy", "file-close-tab", "file-previous-tab", "file-next-tab"] {
        try enabled(id, true, at: stage)
      }
      key("\u{F703}", 124)
      let editFocus = undo ? "edit-undo" : redo ? "edit-redo" : "edit-select-all"
      try await waitFor("\(stage): Edit focus on \(editFocus)") { focused(editFocus) }
      try enabled("edit-undo", undo, at: stage)
      try enabled("edit-redo", redo, at: stage)
      if !leaveOpen {
        key("\u{1B}", 53)
        try await waitFor("\(stage): Edit dismissed") {
          focused("edit-menu") && view("edit-redo", in: root) == nil
        }
      }
      print("workspace menus \(stage): File enabled, Undo \(undo), Redo \(redo), focus file-new-design → \(editFocus)")
    }
    func accessible(_ id: String, role: NSAccessibility.Role, contains text: String, selected: Bool? = nil) throws {
      guard let element = view(id, in: root), element.accessibilityRole() == role,
            let label = element.accessibilityLabel(), label.contains(text),
            selected.map({ element.isAccessibilitySelected() == $0 }) ?? true else {
        throw Failure("Workspace accessibility \(id): expected \(role.rawValue), label containing \(text), selected \(String(describing: selected))")
      }
    }
    let first = active
    guard state?.undo == nil, state?.dirty == false, window.firstResponder === self else {
      throw Failure("First document")
    }
    try await menus("first open", undo: false, redo: false)
    open(folder.appendingPathComponent("Plan.fig"))
    try await settle()
    let second = active
    guard second != first, order == [first, second], state?.undo == nil else {
      throw Failure("Second document")
    }
    guard window.firstResponder === self else { throw Failure("Open focus") }
    try await menus("second open", undo: false, redo: false)
    try accessible("tab-\(first)", role: .button, contains: "gold-preview.fig", selected: false)
    try accessible("tab-\(second)", role: .button, contains: "Plan.fig", selected: true)
    try accessible("dismiss-\(first)", role: .button, contains: "Schließen · gold-preview.fig")
    split(down: false)
    try await settle()
    guard panes.count == 2, window.firstResponder === self else { throw Failure("Split focus") }
    try await menus("split", undo: false, redo: false)
    try press("insert", focus: true)
    try await waitFor("insertion revision") { state?.revision == 1 && !busy }
    guard panes.count == 2, state?.activePane == 1 else { throw Failure("Split insertion") }
    guard window.firstResponder === self else { throw Failure("Insertion did not focus canvas") }
    try await menus("insertion", undo: true, redo: false)
    try type("79", into: xField)
    guard let editor = xField.currentEditor() as? NSTextView, window.firstResponder === editor else {
      throw Failure("Inspector focus")
    }
    editor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await waitFor("inspector commit") { state?.revision == 2 && !busy }
    guard state?.selected?.x == 79, xField.currentEditor() === window.firstResponder else {
      throw Failure("Inspector commit value or focus")
    }
    try await menus("inspector commit", undo: true, redo: false)
    try press("undo", focus: true)
    try await waitFor("Undo revision") { state?.revision == 3 && !busy }
    guard state?.selected?.x == 16, state?.dirty == true, state?.redo != nil,
          state?.undo != nil, focused("undo") else { throw Failure("Inspector undo or focus") }
    try await menus("Undo", undo: true, redo: true)
    try press("file-menu")
    try await waitFor("File close menu") { focused("file-new-design") }
    try press("file-close-tab")
    try await waitFor("close prompt focus") { focused("close-cancel") }
    try press("close-cancel")
    try await waitFor("Cancel focus returned to File") {
      focused("file-menu") && view("close-cancel", in: root) == nil
    }
    guard active == second, order == [first, second], panes.count == 2, state?.revision == 3,
          state?.dirty == true else { throw Failure("Cancel retained dirty split tab") }
    try await menus("Cancel", undo: true, redo: true)
    try press("close", focus: true)
    try await waitFor("discard prompt focus") { focused("close-cancel") }
    try press("close-discard")
    try await waitFor("discard switched documents") { active != second }
    try await settle()
    guard order == [first], active == first, state?.revision == 0,
          state?.dirty == false, state?.undo == nil, state?.redo == nil,
          state?.layout == nil, window.firstResponder === self else {
      throw Failure("Restore clean tab")
    }
    try await menus("Discard", undo: false, redo: false, leaveOpen: true)
    print("workspace scenario passed")
  }

  private func page(_ down: Bool) async throws {
    guard let window, window.firstResponder === self else { throw Failure("Canvas lost focus") }
    let character = down ? "\u{F72D}" : "\u{F72C}"
    let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.function],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: character, charactersIgnoringModifiers: character,
      isARepeat: false, keyCode: down ? 121 : 116)!
    let atStart = !down && state?.hasPreviousPage == false
    window.sendEvent(event)
    if atStart && busy { throw Failure("Page boundary started a request") }
    try await settle()
  }

  private func verifyPageTransfer() async throws {
    let board = NSPasteboard(name: .init("page-transfer-" + UUID().uuidString))
    canvasClipboard = { board }
    defer { board.releaseGlobally(); canvasClipboard = { .general } }
    guard window?.makeFirstResponder(self) == true else { throw Failure("Source focus") }
    selectAll(nil)
    try await settle()
    guard state?.selection.count == 2, shortcut("c", code: 8) else { throw Failure("Copy two layers") }
    try await settle()
    guard board.data(forType: .html) != nil else { throw Failure("Missing Kiwi clipboard") }
    var views = [String: [String: CGFloat]]()
    for name in ["Near", "Far", "Center", "Offset", "Inset"] {
      try await page(true)
      let inFrame = name != "Near" && name != "Far"
      guard let frame = state?.rows.first, state?.selection.isEmpty == true else {
        throw Failure("Destination on " + name)
      }
      if inFrame {
        selectAll(nil)
        try await settle()
      }
      let pane = singlePane
      let center = pane.unproject(CGPoint(x: pane.bounds.midX, y: pane.bounds.midY))
      views[name] = ["width": pane.bounds.width, "height": pane.bounds.height,
                     "zoom": pane.scale, "panX": pane.origin.x, "panY": pane.origin.y]
      guard let before = state, before.pageName == name, before.rows.count == 1,
            before.selection == (inFrame ? [frame.id] : []), shortcut("v", code: 9) else {
        throw Failure("Paste on " + name)
      }
      try await settle()
      let original = before.rows.flatMap(\.selectionRows)
      guard let pasted = state, pasted.page == before.page, pasted.revision == before.revision + 1,
            pasted.undo == "Paste", pasted.rows.count == (inFrame ? 1 : 3) else {
        throw Failure("Pasted layers on " + name + " " + notice.stringValue)
      }
      let rows = pasted.rows.flatMap(\.selectionRows)
      let added = rows.suffix(2)
      guard rows.dropLast(2).map(\.id) == original.map(\.id), added.map(\.name) == ["Blue", "Orange"],
            pasted.selection == added.map(\.id), !inFrame || added.allSatisfy({ $0.parentId == frame.id })
      else { throw Failure("Paste parent or order on " + name) }
      let positions = added.map { $0.box.origin }
      let blue: CGPoint
      switch name {
      case "Near": blue = CGPoint(x: 12, y: 30)
      case "Far": blue = CGPoint(x: center.x - 100, y: center.y - 50)
      case "Center": blue = CGPoint(x: frame.x + 100, y: frame.y + 100)
      default: blue = CGPoint(x: frame.x + 40, y: frame.y + 100)
      }
      let expected = [blue, CGPoint(x: blue.x + 140, y: blue.y + 20)]
      guard positions == expected else { throw Failure("Paste on \(name) at \(positions)") }
      guard shortcut() else { throw Failure("Paste Undo shortcut") }
      try await settle()
      guard state?.page == before.page, state?.rows.flatMap(\.selectionRows).map(\.id) == original.map(\.id),
            state?.selection == before.selection, state?.dirty == before.dirty, state?.redo == "Paste",
            state?.revision == before.revision + 2, shortcut(flags: [.command, .shift]) else {
        throw Failure("Paste Undo on " + name)
      }
      try await settle()
      guard let restored = state?.rows.flatMap(\.selectionRows),
            state?.page == pasted.page, state?.selection == pasted.selection, state?.undo == "Paste",
            restored.map(\.id) == rows.map(\.id), restored.map(\.box) == rows.map(\.box),
            restored.map(\.parentId) == rows.map(\.parentId),
            state?.revision == before.revision + 3 else { throw Failure("Paste Redo on " + name) }
      print("Paste Undo Redo", name, positions)
      if name == "Far" {
        guard let ordinary = state, shortcut("V", code: 9, flags: [.command, .shift]) else {
          throw Failure("Paste in Place shortcut")
        }
        try await settle()
        guard let inserted = state?.selection, inserted.count == 2,
              Set(inserted).isDisjoint(with: rows.map(\.id)) else { throw Failure("Paste in Place IDs") }
        func checkInPlace(_ revision: Int) throws {
          guard let current = state, current.page == ordinary.page, current.revision == revision,
                current.undo == "Paste", current.selection == inserted,
                current.rows.map(\.id) == ordinary.rows.map(\.id) + inserted,
                current.rows.suffix(2).map(\.name) == ["Blue", "Orange"],
                current.rows.suffix(2).map({ $0.box.origin }) == [CGPoint(x: 12, y: 30), CGPoint(x: 152, y: 50)]
          else { throw Failure("Offscreen Paste in Place: \(notice.stringValue)") }
        }
        try checkInPlace(ordinary.revision + 1)
        guard shortcut() else { throw Failure("Paste in Place Undo") }
        try await settle()
        guard state?.rows.map(\.id) == ordinary.rows.map(\.id), state?.selection == ordinary.selection,
              state?.redo == "Paste", state?.revision == ordinary.revision + 2,
              shortcut(flags: [.command, .shift]) else { throw Failure("Paste in Place Redo") }
        try await settle()
        try checkInPlace(ordinary.revision + 3)
        print("Passed offscreen Paste in Place, Undo and stable Redo IDs")
      }
      if name == "Offset" {
        let change = board.changeCount
        guard shortcut("c", code: 8) else { throw Failure("Copy from Board") }
        try await settle()
        guard board.changeCount != change, board.data(forType: .html) != nil else {
          throw Failure("Copy from Board did not replace the clipboard")
        }
      }
    }
    try await verifyRepeatedPaste()
    try await verifyClearedSelectionPaste(board)
    try JSONEncoder().encode(views).write(to: folder.appendingPathComponent("views.json"))
    save(to: folder.appendingPathComponent("saved.fig"))
    try await settle()
    guard state?.dirty == false else { throw Failure("Save cross-page Paste") }
    print("Passed cross-page Paste")
  }

  private func verifyRepeatedPaste() async throws {
    try await page(true)
    guard let before = state, before.pageName == "Repeat", before.rows.count == 2,
          let tile = before.rows.first?.selectionRows.first(where: { $0.name == "Tile" }),
          let right = before.rows.last else { throw Failure("Repeat fixture") }
    let original = before.rows.flatMap(\.selectionRows).map(\.id)
    for id in [tile.id, right.id] {
      try layerMouse(.leftMouseDown, id)
      try layerMouse(.leftMouseUp, id)
      try await settle()
      guard state?.selection == [id] else { throw Failure("Select \(id) on Repeat") }
      if id == tile.id {
        guard shortcut("c", code: 8) else { throw Failure("Copy Tile") }
        try await settle()
      }
    }
    var copies = [String]()
    for (step, count) in [1, 2, 1, 0, 1, 2].enumerated() {
      if step < 2 {
        guard shortcut("v", code: 9) else { throw Failure("Repeat Paste") }
      } else {
        guard shortcut(flags: step < 4 ? .command : [.command, .shift]) else {
          throw Failure("Repeat history")
        }
      }
      try await settle()
      guard let current = state, current.revision == before.revision + step + 1,
            current.undo == (count == 0 ? before.undo : "Paste"),
            step != 2 && step != 3 || current.redo == "Paste",
            current.page == before.page else { throw Failure("Repeat step \(step): \(notice.stringValue)") }
      let rows = current.rows.flatMap(\.selectionRows)
      if step < 2, let id = current.selection.first { copies.append(id) }
      let expected = copies.prefix(count)
      guard Set(expected).count == count, rows.map(\.id) == original + expected,
            current.selection == [expected.last ?? right.id],
            rows.suffix(count).allSatisfy({ $0.name == "Tile" && $0.parentId == right.id &&
              $0.box.origin == CGPoint(x: right.x + 40, y: right.y + 100) })
      else { throw Failure("Repeat placement or selection at step \(step)") }
    }
    print("Passed repeated Paste into Right, two Undos and two Redos")
  }

  private func verifyClearedSelectionPaste(_ board: NSPasteboard) async throws {
    func select(_ id: String) async throws {
      try layerMouse(.leftMouseDown, id)
      try layerMouse(.leftMouseUp, id)
      try await settle()
      guard state?.selection == [id] else { throw Failure("Select \(id) for cleared-selection Paste") }
    }
    for name in ["Source Present", "Source Deleted"] {
      let deleted = name == "Source Deleted"
      try await page(true)
      guard let window, let initial = state, initial.pageName == name, initial.rows.count == 2,
            let backdrop = initial.rows.first, let frame = initial.rows.last,
            let stamp = frame.selectionRows.first(where: { $0.name == "Stamp" })
      else { throw Failure("Cleared-selection fixture on " + name) }
      try await select(stamp.id)
      let count = board.changeCount
      guard shortcut("c", code: 8) else { throw Failure("Copy Stamp") }
      try await settle()
      guard board.changeCount != count, let html = board.data(forType: .html),
            board.string(forType: .string) == "Stamp", window.makeFirstResponder(self)
      else { throw Failure("Read Stamp copy") }
      keyDown(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
        isARepeat: false, keyCode: 53)!)
      try await settle()
      guard state?.selection == [] else { throw Failure("Clear selection on " + name) }
      if deleted {
        try await select(frame.id)
        guard shortcut("x", code: 7) else { throw Failure("Cut Source Frame") }
        try await settle()
        guard state?.revision == initial.revision + 1, state?.undo == "Cut",
              state?.rows.map(\.id) == [backdrop.id] else { throw Failure("Remove Source Frame") }
        board.clearContents()
        guard board.setData(html, forType: .html), board.setString("Stamp", forType: .string)
        else { throw Failure("Restore Stamp copy") }
      }
      guard let before = state, before.selection.isEmpty, shortcut("v", code: 9)
      else { throw Failure("Paste with empty selection on " + name) }
      try await settle()
      guard let id = state?.selection.first, id != stamp.id else { throw Failure("Paste a new Stamp on " + name) }
      let original = before.rows.flatMap(\.selectionRows).map(\.id)
      func checkPaste(_ revision: Int) throws {
        guard let state, state.page == initial.page, state.revision == revision, state.undo == "Paste",
              state.selection == [id], state.rows.map(\.id) == (deleted ? [backdrop.id, id] : [backdrop.id, frame.id])
        else { throw Failure("Paste parent or selection on " + name) }
        let rows = state.rows.flatMap(\.selectionRows)
        guard rows.map(\.id) == original + [id], let copy = rows.last, copy.name == "Stamp",
              copy.parentId == (deleted ? initial.page : frame.id),
              copy.box.origin == CGPoint(x: 165, y: 145)
        else { throw Failure("Stamp order or placement on " + name) }
      }
      try checkPaste(before.revision + 1)
      guard shortcut() else { throw Failure("Undo Stamp Paste") }
      try await settle()
      guard state?.revision == before.revision + 2, state?.selection == [], state?.undo == before.undo,
            state?.redo == "Paste", state?.rows.flatMap(\.selectionRows).map(\.id) == original
      else { throw Failure("Undo Stamp Paste on " + name) }
      guard shortcut(flags: [.command, .shift]) else { throw Failure("Redo Stamp Paste") }
      try await settle()
      try checkPaste(before.revision + 3)
      print("Passed cleared-selection Paste on \(name)")
    }
  }

  private func testPages() async throws {
    guard let window, let first = state?.page else { throw Failure("No document") }
    window.makeFirstResponder(self)
    try await page(false)
    guard state?.page == first else { throw Failure("First page boundary") }
    let originals = Set(pictures.keys)
    guard originals.count == 2 else { throw Failure("Missing first page images") }
    try await page(true)
    guard let other = state?.rows.first?.id, state?.pageName == "Details",
          !originals.contains(other), Set(pictures.keys) == [other]
      else { throw Failure("Departed page retained") }
    try await page(false)
    guard state?.page == first, Set(pictures.keys) == originals
      else { throw Failure("First page images did not return") }
    print("page images", originals.count, 1, pictures.count)
    split(down: false)
    try await settle()
    try await page(true)
    guard let detail = state?.rows.first, detail.name == "Detail", state?.page != first,
          state?.revision == 0, state?.dirty == false, state?.visibleLayers(in: 0).count == 2,
          headers[1].title.contains("Details") else { throw Failure("Page projection") }
    guard Set(pictures.keys) == originals.union([other])
      else { throw Failure("Split lost visible page images") }
    print("split page images", pictures.count)
    // Sample inside the red frame away from its children, then the green detail.
    guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Missing capture") }
    cacheDisplay(in: bounds, to: rep)
    let ratio = CGFloat(rep.pixelsWide) / bounds.width
    func pixel(_ index: Int, _ point: CGPoint) throws -> NSColor {
      let box = panes[index].project(CGRect(origin: point, size: .zero))
      guard let color = rep.colorAt(x: Int(box.midX * ratio), y: Int(box.midY * ratio))?.usingColorSpace(.sRGB)
      else { throw Failure("No page pixel") }
      return color
    }
    let left = try pixel(0, CGPoint(x: 80, y: 150))
    let right = try pixel(1, CGPoint(x: detail.box.midX, y: detail.box.midY))
    guard left.redComponent - max(left.greenComponent, left.blueComponent) > 0.3,
          right.greenComponent - max(right.redComponent, right.blueComponent) > 0.3 else { throw Failure("Wrong page raster") }
    func background(_ index: Int) throws -> NSColor {
      let box = panes[index].bounds
      guard let color = rep.colorAt(x: Int((box.minX + 22) * ratio), y: Int((box.minY + 22) * ratio))?.usingColorSpace(.sRGB)
      else { throw Failure("No page background") }
      return color
    }
    let yellow = try background(0), cyan = try background(1)
    // AppKit's display cache converts through the host profile. Check channel separation
    // as for the artwork above, and check the source paint before display conversion.
    guard let pages = state?.panePages, pages.count == 2,
          pages[0].pageColor.r == 1, pages[0].pageColor.g == 1, pages[0].pageColor.b == 0,
          pages[1].pageColor.r == 0, pages[1].pageColor.g == 1, pages[1].pageColor.b == 1,
          pages[1].pageColor.background(state?.colorSpace).alphaComponent == 1,
          min(yellow.redComponent, yellow.greenComponent) - yellow.blueComponent > 0.3,
          min(cyan.greenComponent, cyan.blueComponent) - cyan.redComponent > 0.3
    else { throw Failure("Wrong split page backgrounds: \(yellow), \(cyan)") }
    // A ruler press activates the pane without selecting artwork.
    let leftPane = panes[0].bounds
    let ruler = NSEvent.mouseEvent(with: .leftMouseDown,
      location: convert(CGPoint(x: leftPane.midX, y: leftPane.minY + 10), to: nil), modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    let selections = state?.paneSelections
    mouseDown(with: ruler)
    release(ruler)
    try await settle()
    guard state?.activePane == 0, state?.paneSelections == selections else { throw Failure("Ruler activation") }
    for secondary in [true, false] {
      let targetPane = secondary ? 1 : 0
      let area = panes[targetPane].bounds
      let event = NSEvent.mouseEvent(with: secondary ? .rightMouseDown : .leftMouseDown,
        location: convert(CGPoint(x: area.minX + 10, y: area.midY), to: nil),
        modifierFlags: secondary ? [] : [.control], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      if secondary { rightMouseDown(with: event) } else { mouseDown(with: event); release(event) }
      try await settle()
      guard state?.activePane == targetPane, state?.paneSelections == selections
        else { throw Failure("Secondary ruler activation") }
    }
    // A click on the inactive pane must select its own rectangle.
    let target = panes[1].project(detail.box)
    let position = convert(CGPoint(x: target.midX, y: target.midY), to: nil)
    let click = NSEvent.mouseEvent(with: .leftMouseDown, location: position, modifierFlags: [],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    mouseDown(with: click)
    release(click)
    try await settle()
    guard state?.activePane == 1, state?.selected?.id == detail.id else { throw Failure("Inactive hit") }
    zoomActive(to: 2)
    try await settle()
    try await page(false)
    guard state?.page == first, panes[0].scale == panes[1].scale else { throw Failure("Restore fit") }
    try await page(true)
    guard panes[1].scale == 2, panes[0].scale <= 1 else { throw Failure("Restore zoom") }
    try await page(true)
    guard notice.stringValue == "This page has unsupported layers.",
          state?.pageName == "Details", state?.revision == 0 else { throw Failure("Unsupported page") }
    insert()
    try await settle()
    // Issue navigation in the same event turn as each history command.
    guard shortcut() else { throw Failure("Page undo shortcut") }
    try await page(false)
    guard state?.page == first, state?.revision == 2, state?.dirty == false else {
      throw Failure("Page Up lost during Undo")
    }
    guard shortcut(flags: [.command, .shift]) else { throw Failure("Page redo shortcut") }
    try await page(true)
    guard state?.pageName == "Details", state?.revision == 3, state?.rows.count == 2 else {
      throw Failure("Page Down lost during Redo")
    }
    let file = folder.appendingPathComponent("pages-copy.fig")
    save(to: file)
    try await settle()
    guard state?.dirty == false else { throw Failure("Save second page") }
    open(file)
    try await settle()
    window.makeFirstResponder(self)
    try await page(true)
    guard state?.pageName == "Details", state?.rows.count == 2 else { throw Failure("Reopen pages") }
    try await page(false)
    split(down: false)
    try await settle()
    try await page(true)
    guard state?.pageName == "Details" else { throw Failure("Second split") }
    // Cover the top strip of Detail, above the saved rectangle.
    // Undo here, then redo while the other page still has focus.
    apply(["kind": "create", "name": "Top strip", "x": 20, "y": 2, "width": 40, "height": 16])
    try await settle()
    guard let strip = state?.selection.first, pictures[strip] != nil else { throw Failure("Missing strip") }
    history("undo")
    try await settle()
    guard pictures[strip] == nil else { throw Failure("Retained strip") }
    paneCommand("focusPane", index: 0)
    try await settle()
    history("redo")
    try await settle()
    guard state?.activePane == 0, state?.revision == 3, pictures[strip] != nil,
          state?.visibleLayers(in: 1).contains(where: { $0.id == strip }) == true
      else { throw Failure("Inactive page image") }
    cacheDisplay(in: bounds, to: rep)
    let restored = try pixel(1, CGPoint(x: 40, y: 10))
    guard restored.blueComponent - restored.greenComponent > 0.1,
          restored.greenComponent - restored.redComponent > 0.1
      else { throw Failure("Inactive page pixel: \(restored)") }
    print("inactive page redo", restored)
    print("page-visits passed")
  }

  private func testSplit(down: Bool) async throws {
    guard let window else { throw Failure("Missing split window") }
    func fire(_ type: NSEvent.EventType, _ point: CGPoint, target: NSView? = nil) {
      let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      let receiver = target ?? self
      switch type {
      case .leftMouseDown: receiver.mouseDown(with: event)
      case .leftMouseDragged: receiver.mouseDragged(with: event)
      default: receiver.mouseUp(with: event)
      }
    }
    func clickPane(_ index: Int, _ box: CGRect) {
      let rect = panes[index].project(box)
      let p = CGPoint(x: rect.midX, y: rect.midY)
      fire(.leftMouseDown, p)
      fire(.leftMouseUp, p)
    }
    func checkHeaders(_ active: Int?) throws {
      for (index, button) in headers.enumerated() {
        let selected = button.isAccessibilitySelected()
        let value = (button.accessibilityValue() as? NSNumber)?.boolValue
        guard button.isHidden == (index >= panes.count), selected == (active == index),
              value == (active == index) else {
          throw Failure("Pane header \(index) active=\(String(describing: active)) selected=\(selected) value=\(String(describing: value))")
        }
      }
      print("accessible-pane", active.map(String.init) ?? "none")
    }
    let original = active
    insert()
    try await settle()
    guard let layer = state?.selected else { throw Failure("Missing split layer") }
    split(down: down)
    try await settle()
    guard panes.count == 2, state?.activePane == 1, state?.paneSelections == [[layer.id], []],
          state?.revision == 1 else { throw Failure("Split inherited selection") }
    try checkHeaders(1)
    let side = down ? "bottom" : "right"
    guard headers[1].accessibilityLabel() == "Activate " + side + " view",
          closes[1].accessibilityLabel() == "Close " + side + " view",
          down ? panes[1].bounds.minY > panes[0].bounds.maxY : panes[1].bounds.minX > panes[0].bounds.maxX
    else { throw Failure("Incorrect pane direction") }
    var divider: CGRect { dividers[0].bar }
    let first = CGPoint(x: divider.midX, y: divider.midY)
    let last = CGPoint(x: first.x + (down ? 0 : 90), y: first.y + (down ? 90 : 0))
    guard let content = window.contentView, let parent = content.superview,
          content.hitTest(parent.convert(convert(first, to: nil), from: nil)) === handles[0] else { throw Failure("Divider hit another view") }
    fire(.leftMouseDown, first, target: handles[0])
    fire(.leftMouseDragged, last, target: handles[0])
    fire(.leftMouseUp, last, target: handles[0])
    try await settle()
    guard (down ? divider.midY - first.y : divider.midX - first.x) > 85 else { throw Failure("Divider did not move") }
    let resized = divider
    clickPane(1, layer.box)
    try await settle()
    guard state?.selected?.id == layer.id else { throw Failure("Right hit failed") }
    try type("144", into: xField)
    clickPane(0, state!.rows[0].box)
    try await settle()
    guard state?.activePane == 0, state?.selected?.id == state?.rows.first?.id,
          state?.revision == 2, state?.rows.last?.x == 144 else { throw Failure("Lost pending move or canvas hit") }
    try checkHeaders(0)
    activate("")
    try await settle()
    activate(original)
    try await settle()
    guard panes.count == 2, divider == resized else { throw Failure("Lost split on return") }
    try checkHeaders(0)
    headers[1].performClick(nil)
    try await settle()
    guard state?.activePane == 1, xField.doubleValue == 144 else { throw Failure("Lost right selection") }
    try checkHeaders(1)
    guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("No split capture") }
    cacheDisplay(in: bounds, to: rep)
    try rep.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent(trial + ".png"))
    for pane in panes {
      let rect = pane.project(state!.rows.last!.box)
      let scale = CGFloat(rep.pixelsWide) / bounds.width
      guard let fill = rep.colorAt(x: Int(rect.midX * scale), y: Int(rect.midY * scale))?.usingColorSpace(.sRGB),
            fill.blueComponent - fill.redComponent > 0.3 else { throw Failure("Missing split rectangle") }
    }
    headers[0].performClick(nil)
    try await settle()
    history("undo")
    try await settle()
    closes[0].performClick(nil)
    try await settle()
    guard panes.isEmpty, state?.activePane == nil, state?.selected?.id == layer.id,
          state?.selected?.x == 16, state?.redo != nil else { throw Failure("Lost surviving right view") }
    try checkHeaders(nil)
    split(down: false)
    try await settle()
    guard state?.layout?.down == false, state?.activePane == 1, state?.selection.isEmpty == true else { throw Failure("Cannot split again") }
    try checkHeaders(1)
    if down {
      // Split the right side, then the left. The original selection stays in the first leaf.
      split(down: true)
      try await settle()
      headers[0].performClick(nil)
      try await settle()
      split(down: true)
      try await settle()
      guard panes.count == 4, dividers.count == 3, state?.activePane == 1,
            state?.paneSelections == [[layer.id], [], [], []],
            headers[3].accessibilityLabel() == "Activate right bottom view" else { throw Failure("Nested split") }
      try checkHeaders(1)
      let root = handles[0], right = handles[2]
      func arrow(_ code: UInt16, _ text: String) {
        window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.numericPad, .function],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!)
      }
      let initial = dividers.map { $0.bar }
      guard root.accessibilityRole() == .splitter, root.accessibilityOrientation() == .vertical,
            root.accessibilityLabel() == "Resize views", right.accessibilityLabel() == "Resize right views",
            right.accessibilityOrientation() == .horizontal, window.makeFirstResponder(root) else {
        throw Failure("Missing split controls")
      }
      func tab(_ reverse: Bool = false) {
        window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: reverse ? [.shift] : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: "\t", charactersIgnoringModifiers: "\t", isARepeat: false, keyCode: 48)!)
      }
      window.makeFirstResponder(self)
      tab()
      guard window.firstResponder === root else { throw Failure("Cannot tab to divider") }
      tab(true)
      guard window.firstResponder === self else { throw Failure("Cannot return to canvas") }
      tab()
      arrow(124, "\u{f703}")
      guard dividers[0].bar.midX > initial[0].midX, root.accessibilityValue() as? Int == 55,
            root.accessibilityPerformDecrement() else {
        throw Failure("Divider horizontal key")
      }
      tab()
      tab()
      guard window.firstResponder === right else { throw Failure("Cannot tab to nested divider") }
      arrow(125, "\u{f701}")
      guard dividers[2].bar.midY > initial[2].midY, dividers[1].bar == initial[1],
            right.accessibilityValue() as? Int == 55 else { throw Failure("Divider vertical key") }
      if let rep = bitmapImageRepForCachingDisplay(in: bounds) {
        cacheDisplay(in: bounds, to: rep)
        try rep.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent("divider-focus.png"))
      }
      for _ in 0..<10 { _ = right.accessibilityPerformIncrement() }
      guard right.accessibilityValue() as? Int == 80, !right.accessibilityPerformIncrement() else {
        throw Failure("Upper divider limit")
      }
      for _ in 0..<15 { _ = right.accessibilityPerformDecrement() }
      guard right.accessibilityValue() as? Int == 20, !right.accessibilityPerformDecrement() else {
        throw Failure("Lower divider limit")
      }
      for _ in 0..<6 { _ = right.accessibilityPerformIncrement() }
      guard dividers.map({ $0.bar }) == initial, state?.activePane == 1 else { throw Failure("Divider restore") }
      try await tabFromLastDivider { tab() }
      print("divider-controls true")
      let bar = dividers[2].bar
      let point = CGPoint(x: bar.midX, y: bar.midY)
      fire(.leftMouseDown, point)
      fire(.leftMouseDragged, CGPoint(x: point.x, y: point.y + 60))
      fire(.leftMouseUp, CGPoint(x: point.x, y: point.y + 60))
      try await settle()
      guard dividers[2].bar.midY > point.y + 55, dividers[1].bar.midY == point.y else { throw Failure("Nested resize") }
      let frames = panes.map { $0.bounds }
      activate("")
      try await settle()
      activate(original)
      try await settle()
      guard panes.map({ $0.bounds }) == frames else { throw Failure("Lost nested layout") }
      clickPane(3, layer.box)
      try await settle()
      try checkHeaders(3)
      guard state?.selected?.id == layer.id else { throw Failure("Fourth pane hit") }
      guard let image = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("No nested capture") }
      cacheDisplay(in: bounds, to: image)
      try image.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent("nested.png"))
      guard window.makeFirstResponder(right) else { throw Failure("Divider focus") }
      closes[1].performClick(nil)
      try await settle()
      guard window.firstResponder === self, right.isHidden, !right.accessibilityPerformIncrement() else {
        throw Failure("Stale divider after close")
      }
      try checkHeaders(2)
      guard panes.count == 3, dividers[1].bar.midY > point.y + 55, state?.selected?.id == layer.id else {
        throw Failure("Inactive close changed active view")
      }
      closes[2].performClick(nil)
      try await settle()
      try checkHeaders(0)
      guard panes.count == 2, state?.selected?.id == layer.id else { throw Failure("Active close lost first view") }
      print("nested-roundtrip true")
    }
    closes[1].performClick(nil)
    try await settle()
    try checkHeaders(nil)
    print("split-roundtrip", panes.isEmpty && state?.selected?.id == layer.id && state?.revision == 3)
    if down { try await testPaneZoom() }
  }

  private func testPaneZoom() async throws {
    func choose(_ index: Int, _ percent: Int) async throws {
      let control = zoomMenus[index]
      guard !control.isHidden, let menu = control.menu,
            let item = menu.items.dropFirst().first(where: { $0.tag == percent }) else {
        throw Failure("Missing zoom item")
      }
      menu.performActionForItem(at: menu.index(of: item))
      try await settle()
    }
    let original = active
    let redo = state?.redo
    guard let layer = state?.selected, zoomMenus[0].accessibilityLabel() == "Canvas zoom" else {
      throw Failure("Missing single camera")
    }
    try await choose(0, 100)
    split(down: false)
    try await settle()
    guard panes.map({ $0.scale }) == [1, 1], zoomMenus[1].title == "100%",
          zoomMenus[1].accessibilityLabel() == "Zoom right view" else { throw Failure("Split camera copy") }
    let initial = panes[1]
    let frame = initial.project(state!.rows[0].box)
    let center = CGPoint(x: initial.bounds.midX, y: initial.bounds.midY)
    guard shortcut("=", code: 24) else { throw Failure("Zoom key missed") }
    try await settle()
    let enlarged = panes[1].project(state!.rows[0].box)
    print("zoom-center", frame, enlarged, center, zoomMenus[1].title)
    guard panes.map({ $0.scale }) == [1, 1.25], zoomMenus[1].title == "125%",
          abs(enlarged.midX - center.x - (frame.midX - center.x) * 1.25) < 0.01,
          abs(enlarged.midY - center.y - (frame.midY - center.y) * 1.25) < 0.01,
          enlarged.width == frame.width * 1.25 else { throw Failure("Zoom center or scale") }
    guard shortcut("-", code: 27) else { throw Failure("Zoom out missed") }
    try await settle()
    guard zoomMenus[1].title == "94%" else { throw Failure("Zoom out scale") }
    try await choose(0, 50)
    try await choose(1, 200)
    activate("")
    try await settle()
    guard zoomMenus.allSatisfy({ $0.isHidden }) else { throw Failure("Home zoom") }
    activate(original)
    try await settle()
    guard panes.map({ $0.scale }) == [0.5, 2], state?.activePane == 1,
          state?.paneSelections == [[layer.id], []], state?.revision == 3, state?.redo == redo,
          let image = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Parked cameras") }
    cacheDisplay(in: bounds, to: image)
    try image.representation(using: .png, properties: [:])?.write(to: folder.appendingPathComponent("zoom.png"))
    split(down: true)
    try await settle()
    guard panes.map({ $0.scale }) == [0.5, 2, 2] else { throw Failure("Nested cameras") }
    try await choose(2, 100)
    closes[1].performClick(nil)
    try await settle()
    guard panes.map({ $0.scale }) == [0.5, 1], state?.activePane == 1 else { throw Failure("Camera promotion") }
    closes[1].performClick(nil)
    try await settle()
    guard scale == 0.5, zoomMenus[0].title == "50%", state?.selected?.id == layer.id else {
      throw Failure("Surviving camera")
    }
    try await choose(0, 0)
    guard scale == 1, state?.paneCameras == nil, state?.redo == redo else { throw Failure("Fit reset") }
    try await choose(0, 50)
    drag(cancel: false)
    try await settle()
    guard state?.selected?.x == 48, state?.selected?.y == 12, scale == 0.5 else { throw Failure("Zoomed drag") }
    try type("80000", into: xField)
    try await choose(0, 0)
    guard state?.selected?.x == 80000, scale < minZoom,
          singlePane.bounds.contains(project(state!.rows[0].box)),
          singlePane.bounds.contains(project(state!.selected!.box)) else { throw Failure("Distant fit or pending edit") }
    let fitted = scale
    guard shortcut("-", code: 27) else { throw Failure("Fit shortcut") }
    try await settle()
    guard scale == fitted, state?.paneCameras == nil else { throw Failure("Zoom out enlarged fit") }
    history("undo")
    try await settle()
    guard scale == 1, state?.selected?.x == 48 else { throw Failure("Undo with fit") }
    print("zoom-roundtrip true")
  }

  private func type(_ value: String, into field: NSTextField) throws {
    guard window?.makeFirstResponder(field) == true, let editor = field.currentEditor() else {
      throw Failure("No field editor")
    }
    editor.selectAll(nil)
    editor.insertText(value)
  }

  private func shortcut(_ character: String = "z", code: UInt16 = 6, flags: NSEvent.ModifierFlags = .command,
                        target: NSWindow? = nil) -> Bool {
    guard let window = target ?? self.window else { return false }
    let key = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: character, charactersIgnoringModifiers: character, isARepeat: false, keyCode: code)!
    return window.performKeyEquivalent(with: key)
  }

  @discardableResult
  private func dispatchShortcut(_ window: NSWindow, _ key: String, _ code: UInt16,
                                _ flags: NSEvent.ModifierFlags = .command) -> Bool {
    let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: code)!
    // A hidden test window never becomes key by itself. AppKit asks the key
    // window, then the menu bar, then types the key.
    window.becomeKey()
    let handled = window.performKeyEquivalent(with: event)
    if !handled, NSApp.mainMenu?.performKeyEquivalent(with: event) != true {
      window.sendEvent(event)
    }
    return handled
  }

  private func verifyShortcuts(_ window: NSWindow) async throws {
    @discardableResult
    func press(_ key: String, _ code: UInt16, _ flags: NSEvent.ModifierFlags = .command) async throws -> Bool {
      let handled = dispatchShortcut(window, key, code, flags)
      try await Task.sleep(nanoseconds: 350_000_000)
      try await settle()
      return handled
    }
    func expect(_ value: Bool, _ label: String) throws {
      guard value else {
        throw Failure("Shortcut \(label): \(order.count) tabs, front \(order.firstIndex(of: active) ?? -1), " +
          "revision \(state?.revision ?? -1), \(requests), \(String(describing: window.firstResponder.map { Swift.type(of: $0) }))")
      }
      print("shortcut", label)
    }
    // Hidden windows are never visible, so watch for the close itself.
    let watcher = NotificationCenter.default.addObserver(
      forName: NSWindow.willCloseNotification, object: window, queue: nil) { _ in
      MainActor.assumeIsolated { windowsClosed += 1 }
    }
    defer { NotificationCenter.default.removeObserver(watcher) }
    let document = active
    insert()
    try await settle()
    try type("91", into: xField)
    try await press("s", 1)
    try expect(requests == ["save"] && state?.revision == 2 && state?.selected?.x == 91, "save commits X")
    try type("92", into: xField)
    try await press("S", 1, [.command, .shift])
    try expect(requests == ["save", "save"] && state?.revision == 3 && state?.selected?.x == 92, "Save As commits X")
    try type("93", into: xField)
    try await press("Ś", 1, [.command, .shift])
    try expect(requests.count == 2 && state?.revision == 3, "Save As ignores an accented Latin letter")
    try await press("Ы", 1, [.command, .shift])
    try expect(requests.count == 3 && state?.revision == 4 && state?.selected?.x == 93, "Save As accepts Russian S")
    open(folder.appendingPathComponent("shortcut-copy-2.fig"))
    try await settle()
    try expect(active != document && state?.rows.contains { $0.name == "Port witness" && $0.x == 92 } == true,
               "Save As copy reopens with X")
    try await press("w", 13)
    try expect(order == [document], "close the saved copy")
    // Control+N moves the caret in Mac text fields.
    try type("93", into: xField)
    try await press("\u{e}", 45, .control)
    try expect(order.count == 1, "leaves Control+N alone")
    try await press("o", 31)
    try expect(requests == ["save", "save", "save", "open"], "open")
    try await press("t", 17)
    let picker = active
    try expect(order.count == 2 && picker != document && state == nil, "new tab")
    try await press("s", 1)
    try expect(requests.count == 4, "nothing to save")
    // The new tab focuses its search field, whose editor sees Tab first.
    try expect(window.firstResponder is NSTextView, "search focus")
    try await press("\t", 48, .control)
    try expect(active.isEmpty, "next wraps to Home")
    try await press("\t", 48, .control)
    try expect(active == document && window.firstResponder === self, "next from Home")
    try await press("\t", 48, .control)
    try expect(active == picker, "next from the canvas")
    try await press("\u{19}", 48, [.control, .shift])
    try expect(active == document, "previous")
    try await press("\u{19}", 48, [.control, .shift])
    try expect(active.isEmpty, "previous reaches Home")
    // A hidden window cannot close, so the app itself must take the key.
    var kept = try await press("w", 13)
    try expect(kept && windowsClosed == 0 && order.count == 2, "close on Home keeps the window")
    try expect(!window.performKeyEquivalent(with: NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, characters: "\u{161}",
      charactersIgnoringModifiers: "\u{161}", isARepeat: false, keyCode: 13)!), "leaves accented letters alone")
    kept = try await press("\u{446}", 13)
    try expect(kept && windowsClosed == 0 && order.count == 2, "Russian close on Home keeps the window")
    try await press("\u{442}", 45)
    try expect(order.count == 3 && state?.revision == 0, "new design")
    try await press("w", 13)
    try expect(windowsClosed == 0 && order.count == 2 && active == picker, "close design")
    try await press("w", 13)
    try expect(order == [document] && active == document, "close picker")
    try await press(",", 43)
    // Hidden runs draw dialogs inside the window. The report shows Settings open.
    try await press("t", 17)
    try await press("w", 13)
    try expect(windowsClosed == 0 && order == [document], "settings keep the keys")
    try await press("S", 1, [.command, .shift])
    try await press("Ы", 1, [.command, .shift])
    try expect(requests.count == 4, "settings block Save As")
    let file = NSApp.mainMenu?.items.compactMap(\.submenu).first { $0.title == "File" }?.items ?? []
    print("file menu", file.map { $0.title + ":" + $0.keyEquivalent })
    try expect(["New design", "New tab", "Open…", "Save Copy", "Close tab", "Select previous tab", "Select next tab"]
      .allSatisfy { title in file.contains { $0.title == title } }, "File menu")
    try expect(file.contains {
      $0.title == "Save as…" &&
        (($0.keyEquivalent == "S" && $0.keyEquivalentModifierMask == .command) ||
         ($0.keyEquivalent.lowercased() == "s" && $0.keyEquivalentModifierMask == [.command, .shift]))
    }, "File menu has Save As with its key")
    print("shortcuts true")
  }

  func testSave() {
    if trial == "welcome-diagnostics-open-report-recover" {
      Task {
        do { try await testOpenReportRecovery() }
        catch { print("open report failed", error) }
      }
      return
    }
    let saving = trial == "welcome-diagnostics-save-report-recover"
    let recovering = saving || trial == "welcome-diagnostics-import-report-recover"
    if recovering || trial == "welcome-diagnostics-export-report-retry" {
      Task {
        do {
          record("after-cancel")
          if saving {
            let drafts = try await ScopedFileRecords.shared.drafts()
            guard let reportDraft, drafts.count == 1, drafts[0].id == reportDraft.id,
                  drafts[0].bytes == reportDraft.bytes else { throw Failure("Changed recovery draft") }
          }
          if recovering {
            history("undo")
            try await settle()
            guard state?.nodes == 2, state?.rows.isEmpty == true, state?.selection.isEmpty == true,
                  state?.undo == nil, state?.redo == "Drop files" else { throw Failure("Expected one SVG undo") }
            history("redo")
            try await settle()
            record("after-redo")
          } else {
            try await captureSVGExport(to: folder.appendingPathComponent("retry.svg"))
            record("after-retry")
          }
          saveCopy()
          try await settle()
          guard state?.dirty == false else { throw Failure("Failed to save after report") }
          if saving {
            guard try await ScopedFileRecords.shared.drafts().isEmpty else { throw Failure("Stale recovery draft") }
          }
          print("document report saved")
        } catch { print("document report failed", error) }
      }
      return
    }
    if trial == "shortcuts" {
      requests.append("save")
      saveCopy()
      return
    }
    if trial.hasPrefix("commands-panel-") {
      observePanel(opening: false)
      saveCopy()
      return
    }
    Task { @MainActor in
      do {
        if ["small-caps-save", "small-caps-edit", "small-caps-range"].contains(trial) {
          let revision = trial == "small-caps-save" ? 1 : 3
          guard state?.revision == revision, state?.dirty == true else { throw Failure("Small caps edit before Save Copy") }
          saveCopy()
          try await settle()
          guard state?.revision == revision, state?.dirty == false else { throw Failure("Small caps Save Copy") }
          print("small caps copy saved")
          return
        }
        if trial == "palette-save" {
          let id = active
          let retry = FileManager.default.fileExists(atPath: folder.appendingPathComponent("retry").path)
          saveCopy()
          try await settle()
          guard active == id, state?.revision == 1, state?.dirty == !retry else {
            throw Failure("Unexpected save state")
          }
          if retry {
            open(folder.appendingPathComponent("saved.fig"))
            try await settle()
            guard active != id, state?.revision == 0, state?.dirty == false,
                  state?.rows.last?.id == "4242:1" else { throw Failure("Missing saved edit") }
            print("reopened copy")
          } else {
            print("kept dirty")
          }
          return
        }
        if trial == "keyboard" {
          save(to: folder.appendingPathComponent("draft.txt"))
          try await settle()
          print("suffix", state?.dirty == true, notice.stringValue)
          save(to: folder.appendingPathComponent("typed.fig"))
          try await settle()
          print("typed-saved", state?.dirty == false)
          open(folder.appendingPathComponent("typed.fig"))
          try await settle()
          print("typed-reopened", state?.revision == 0, state?.rows.last?.box.origin ?? .zero)
          return
        }
        record("redo")
        save(to: folder.appendingPathComponent("exists.fig"))
        try await settle()
        record("refused")
        print("refusal", notice.stringValue)
        save(to: folder.appendingPathComponent("copy.fig"))
        try await settle()
        record("saved")
      } catch { print("probe failure", error) }
    }
  }

  // Measure the same reverse scan as mouseMoved, without event delivery,
  // repaint or guides. Use the right padding for a card hit.
  private func profileCardHits(_ rows: [Layer]) throws {
    guard let snapshot = state, let last = rows.last else { throw Failure("Missing profile") }
    let pane = singlePane
    func hit(_ point: CGPoint) -> String? {
      let world = CGPoint(x: (point.x - pane.origin.x) / pane.scale, y: (point.y - pane.origin.y) / pane.scale)
      return snapshot.layerHit(in: 0, at: world, scale: pane.scale)?.id
    }
    let path = (0...40).map { i in
      let fraction = CGFloat(i) / 40
      return CGPoint(x: 10 + (pane.bounds.width - 20) * fraction, y: 10 + (pane.bounds.height - 20) * fraction)
    }
    let ids = path.map(hit)
    let miss = CGPoint(x: pane.origin.x - 100 * pane.scale, y: pane.origin.y - 100 * pane.scale)
    let card = pane.project(last.box)
    let padding = CGPoint(x: card.maxX - pane.scale, y: card.midY)
    func clock() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }
    var runs = [[String: Double]]()
    for run in 0...5 {
      let start = clock()
      for _ in 0..<10 {
        for (point, id) in zip(path, ids) where hit(point) != id { throw Failure("Unstable frame path") }
      }
      let pathMs = (clock() - start) / 10
      let before = clock()
      for _ in 0..<50 where hit(miss) != nil { throw Failure("Frame miss") }
      let missMs = (clock() - before) / 50
      let lastStart = clock()
      for _ in 0..<50 where hit(padding) != last.id { throw Failure("Frame padding") }
      let hitMs = (clock() - lastStart) / 50
      if run > 0 { runs.append(["pathMs": pathMs, "missMs": missMs, "hitMs": hitMs]) }
    }
    try JSONEncoder().encode(runs).write(to: folder.appendingPathComponent("pointer.json"))
  }

  private func verifyDecorationFocus() async throws {
    guard let window, let rows = state?.rows, rows.count > 1 else { throw Failure("Decoration focus layer") }
    let id = rows[1].id
    apply(["kind": "select", "ids": [id]])
    try await settle()
    arabic = true
    setMirror("on")
    func tab(backwards: Bool = false) {
      let text = backwards ? "\u{19}" : "\t"
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero,
        modifierFlags: backwards ? [.shift] : [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, characters: text,
        charactersIgnoringModifiers: text, isARepeat: false, keyCode: 48)!)
    }
    func verifyFocus(from start: NSView, custom: Bool) throws {
      guard colorLabel.alignment == .right, colorValue.alignment == .right,
            !colorToggle.isHidden, colorHex.isHidden != custom,
            window.makeFirstResponder(start) else { throw Failure("Mirrored decoration focus layout") }
      tab()
      guard window.firstResponder === colorToggle else { throw Failure("Tab to decoration toggle") }
      if custom {
        tab()
        guard colorHex.currentEditor() != nil else { throw Failure("Tab to decoration hex") }
        tab(backwards: true)
        guard window.firstResponder === colorToggle else { throw Failure("Backtab to decoration toggle") }
      }
      tab(backwards: true)
      let responder: NSView = (start as? NSTextField)?.currentEditor() as NSView? ?? start
      guard window.firstResponder === responder else { throw Failure("Backtab from decoration toggle") }
      window.makeFirstResponder(self)
    }
    applyTypography("decoration", .choice("UNDERLINE"), id: id)
    try await settle()
    guard !skipInk.isHidden else { throw Failure("Missing Skip ink") }
    try verifyFocus(from: skipInk, custom: false)
    colorToggle.performClick(nil)
    try await settle()
    try verifyFocus(from: skipInk, custom: true)
    applyTypography("decoration", .choice("STRIKETHROUGH"), id: id)
    try await settle()
    guard skipInk.isHidden, decorationButtons[1].state == .on,
          let start = skipInk.previousValidKeyView else { throw Failure("Strike-only focus layout") }
    try verifyFocus(from: start, custom: true)
    colorToggle.performClick(nil)
    try await settle()
    try verifyFocus(from: start, custom: false)
    print("native mirrored decoration focus passed")
  }

  private func verifyDecorationRemoval() async throws {
    guard let window, let engine, let id = state?.rows.first?.id
      else { throw Failure("Imported decoration layer") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    let expected = DecorationColor(r: 0.125, g: 0.375, b: 0.625, a: 0.375)
    let override = DecorationColor(r: 0.625, g: 0.125, b: 0.375, a: 0.5)
    func rangePaints() async throws -> [DecorationColor?] {
      try await engine.request(["op": "testDecorationRuns", "id": id])
    }
    let original = try await rangePaints()
    guard state?.decorationColor == expected, original == [nil, override],
          state?.revision == 0, state?.undo == nil else { throw Failure("Imported fractional decoration") }
    colorHex.selectText(nil)
    guard let editor = colorHex.currentEditor() as? NSTextView else { throw Failure("Imported hex focus") }
    editor.insertText("00FF00", replacementRange: editor.selectedRange())
    guard changedColor === colorHex else { throw Failure("Missing hex draft before removal") }
    colorToggle.performClick(nil)
    try await settle()
    guard state?.decorationColor == nil, state?.revision == 1, changedColor == nil
      else { throw Failure("Remove while hex is still editing") }
    history("undo")
    try await settle()
    let restored = try await rangePaints()
    guard state?.decorationColor == expected, restored == original, state?.revision == 2,
          state?.undo == nil, colorHex.stringValue == "20609F" else { throw Failure("Restore imported decoration") }
    colorHex.selectText(nil)
    guard colorHex.currentEditor() != nil, window.makeFirstResponder(self)
      else { throw Failure("Leave untouched imported hex") }
    try await settle()
    let untouched = try await rangePaints()
    guard state?.decorationColor == expected, untouched == original, state?.revision == 2,
          state?.undo == nil, state?.redo != nil else { throw Failure("Untouched hex changed imported paint") }
    print("native imported decoration removal passed")
  }

  private func waitForDecoration(_ label: String, until ready: () -> Bool) async throws {
    for _ in 0..<150 {
      if ready() { return }
      try await Task.sleep(for: .milliseconds(10))
    }
    throw Failure(label)
  }

  private func prepareDecorationSampling() async throws -> (String, CGPoint) {
    guard let rows = state?.rows, rows.count > 1 else { throw Failure("Sample fixture") }
    let id = rows[1].id
    apply(["kind": "select", "ids": [id]])
    try await settle()
    applyTypography("decoration", .choice("UNDERLINE"), id: id)
    try await settle()
    applyTypography("decorationColor", .color(DecorationColor(r: 0, g: 0, b: 0, a: 0.375)), id: id)
    try await settle()
    if sampleButton.isHidden { colorSwatch.performClick(nil); layoutSubtreeIfNeeded() }
    guard !sampleButton.isHidden, sampleButton.isEnabled else { throw Failure("Missing eyedropper") }
    let pane = singlePane
    return (id, CGPoint(x: pane.origin.x + 80 * pane.scale, y: pane.origin.y + 90 * pane.scale))
  }

  private func verifyPendingDecorationSampling(blur: Bool) async throws {
    let (id, point) = try await prepareDecorationSampling()
    guard let engine, let window else { throw Failure("Sample fixture window") }
    var hold = false
    var received = false
    engine.witnessNativeReply = { request in
      guard hold, request["op"] as? String == "apply",
            let intent = request["intent"] as? [String: Any],
            intent["toggle"] as? String == "decorationColor" else { return }
      received = true
      while hold { try? await Task.sleep(for: .milliseconds(5)) }
    }
    defer { hold = false; engine.witnessNativeReply = nil }
    func draft(_ field: StyleField, _ text: String) throws -> NSTextView {
      field.selectText(nil)
      guard let editor = field.currentEditor() as? NSTextView else { throw Failure("Sample draft focus") }
      editor.insertText(text, replacementRange: editor.selectedRange())
      guard changedColor === field else { throw Failure("Missing sample draft") }
      return editor
    }
    func clickSample() {
      mouseDown(with: NSEvent.mouseEvent(with: .leftMouseDown, location: convert(point, to: nil),
        modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil,
        eventNumber: 0, clickCount: 1, pressure: 1)!)
    }
    func verifyBlur(_ field: StyleField, _ text: String, expected: DecorationColor,
                    early: Bool = false, cancel: Bool = false) async throws {
      let before = state?.revision
      received = false
      hold = true
      _ = try draft(field, text)
      sampleButton.performClick(nil)
      guard let token = sampleToken, busy else { throw Failure("Eyedropper did not arm on blur") }
      try await waitForDecoration("Missing delayed blur reply") { received }
      guard sampleToken == token, state?.revision == before else { throw Failure("Eyedropper changed before blur reply") }
      if early { clickSample() }
      if cancel { cancelOperation(nil) }
      hold = false
      if cancel || !early {
        try await settle()
        guard state?.decorationColor == expected, state?.revision == before.map({ $0 + 1 })
          else { throw Failure("Blur lost draft") }
        if cancel {
          guard sampleToken == nil, sampleButton.state == .off else { throw Failure("Cancelled sample restarted") }
          return
        }
        guard sampleToken == token, sampleButton.state == .on else { throw Failure("Blur reply disarmed eyedropper") }
        clickSample()
      }
      try await waitForDecoration("Sampling after blur did not finish") { sampleToken == nil && !busy }
      guard state?.decorationColor == DecorationColor(r: 1, g: 1, b: 1, a: expected.a),
            state?.revision == before.map({ $0 + 2 }) else { throw Failure("Sample after blur lost opacity") }
    }
    let black = DecorationColor(r: 0, g: 0, b: 0, a: 0.375)
    if blur {
      try await verifyBlur(colorHex, "FF0000", expected: DecorationColor(r: 1, g: 0, b: 0, a: 0.375))
      applyTypography("decorationColor", .color(black), id: id)
      try await settle()
      try await verifyBlur(channels[3], "25", expected: DecorationColor(r: 0, g: 0, b: 0, a: 0.25), early: true)
      try await verifyBlur(channels[3], "50", expected: DecorationColor(r: 1, g: 1, b: 1, a: 0.5),
                           early: true, cancel: true)
      print("native pending decoration sampling passed")
      return
    }
    let before = state?.revision
    received = false
    hold = true
    sampleButton.performClick(nil)
    clickSample()
    try await waitForDecoration("Missing delayed sampled paint reply") { received }
    guard state?.decorationColor == black, state?.revision == before else { throw Failure("Sample reply was not held") }
    let editor = try draft(channels[0], "128")
    editor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    hold = false
    try await settle()
    guard let paint = state?.decorationColor, abs(paint.r - 128.0 / 255) < 0.000001,
          paint.g == 1, paint.b == 1, paint.a == black.a,
          state?.revision == before.map({ $0 + 2 }) else { throw Failure("Channel edit did not use queued sample") }
    print("native queued sampled decoration passed")
  }

  private func verifyCoalescedDecorationLoupe() async throws {
    let (_, center) = try await prepareDecorationSampling()
    guard let engine, let window else { throw Failure("Loupe fixture window") }
    var requests = [CGFloat]()
    var released = 0
    engine.witnessNativeReply = { request in
      guard request["op"] as? String == "sampleLoupe", let x = request["x"] as? CGFloat else { return }
      requests.append(x)
      let ordinal = requests.count
      while ordinal > released { try? await Task.sleep(for: .milliseconds(5)) }
    }
    defer { released = .max; engine.witnessNativeReply = nil }
    func move(_ dx: CGFloat) {
      let point = CGPoint(x: center.x + dx, y: center.y)
      mouseMoved(with: NSEvent.mouseEvent(with: .mouseMoved, location: convert(point, to: nil),
        modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil,
        eventNumber: 0, clickCount: 0, pressure: 0)!)
    }
    sampleButton.performClick(nil)
    move(0)
    try await waitForDecoration("Missing first grid") { requests.count == 1 }
    move(1)
    move(2)
    released = 1
    try await waitForDecoration("Missing coalesced grid") { requests.count == 2 }
    guard loupeDrawing, loupePixels?.count == 324, loupePoint?.x == center.x + 2,
          abs(requests[1] - requests[0] - 2 / singlePane.scale) < 0.000001
      else { throw Failure("Held latest request did not display completed grid") }
    move(3)
    let exit = NSEvent.enterExitEvent(with: .mouseExited, location: .zero, modifierFlags: [],
      timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 0,
      trackingNumber: 0, userData: nil)!
    mouseExited(with: exit)
    guard loupePoint == nil, loupePixels == nil else { throw Failure("Loupe exit did not clear") }
    move(2)
    released = 2
    try await waitForDecoration("Missing fresh grid after reentry") { requests.count == 3 }
    guard loupePixels == nil, loupeDrawing, requests[2] == requests[1]
      else { throw Failure("Exited grid reappeared on reentry") }
    released = 3
    try await waitForDecoration("Missing displayed reentry grid") { !loupeDrawing && loupePixels?.count == 324 }
    cancelOperation(nil)
    guard loupePixels == nil, loupePoint == nil, sampleToken == nil else { throw Failure("Loupe cancellation") }
    print("native coalesced decoration loupe passed")
  }

  private func testAutoUnderlineLengths() async throws {
    guard let window, let id = state?.rows.dropFirst().first?.id else { throw Failure("Auto underline fixture") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    decorationButtons[0].performClick(nil)
    try await settle()
    guard let engine, let revision = state?.revision, state?.textDecoration == "UNDERLINE",
          state?.textDecorationThickness == nil, state?.textUnderlineOffset == nil
      else { throw Failure("Auto underline setup") }

    func focus(_ i: Int, _ expected: String, _ label: String, keyboard: Bool = false) throws -> (NSTextView, Bool) {
      let field = lengthFields[i]
      guard field.stringValue.isEmpty, field.placeholderString == "Auto", lengthModes[i].indexOfSelectedItem == 0
        else { throw Failure("Auto display: \(label)") }
      if keyboard {
        guard window.makeFirstResponder(field) else { throw Failure("Keyboard focus: \(label)") }
      } else { field.selectText(nil) }
      guard let editor = field.currentEditor() as? NSTextView else { throw Failure("Auto editor: \(label)") }
      let selection = editor.selectedRange()
      print("Auto \(label): placeholder=Auto editor=\(editor.string.debugDescription) selected=\(selection.location):\(selection.length) expected=\(expected)")
      return (editor, editor.string == expected && selection == NSRange(location: 0, length: expected.utf16.count))
    }
    func checkAuto(_ i: Int, _ label: String) throws {
      let field = lengthFields[i]
      guard state?.revision == revision, state?.textDecorationThickness == nil, state?.textUnderlineOffset == nil,
            field.currentEditor() == nil, field.stringValue.isEmpty, lengthModes[i].indexOfSelectedItem == 0
        else { throw Failure("Auto not restored: \(label), display=\(field.stringValue.debugDescription)") }
      print("Auto \(label): restored without a revision")
    }
    let (_, thicknessShown) = try focus(0, "2.19", "layer thickness", keyboard: true)
    guard window.makeFirstResponder(self) else { throw Failure("Auto thickness blur") }
    try checkAuto(0, "layer thickness blur")
    let (offset, offsetShown) = try focus(1, "6.53", "layer offset")
    offset.insertText("99", replacementRange: offset.selectedRange())
    offset.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
    try checkAuto(1, "layer offset Escape")
    guard thicknessShown && offsetShown else { throw Failure("Auto underline measurement was not shown and selected") }

    let (invalid, _) = try focus(1, "6.53", "layer invalid offset")
    invalid.insertText("1/0", replacementRange: invalid.selectedRange())
    guard window.makeFirstResponder(self) else { throw Failure("Auto invalid offset blur") }
    try checkAuto(1, "invalid layer offset blur")

    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await settle()
    guard selectedText?.selectedString == "test" else { throw Failure("Auto underline range") }
    let (rangeOffset, rangeShown) = try focus(1, "6.53", "range offset")
    guard rangeShown else { throw Failure("Range Auto underline measurement was not shown and selected") }
    rangeOffset.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try checkAuto(1, "range offset Enter without input")
    guard selectedText?.selectedString == "test", selectedText?.caseStyle?.textUnderlineOffset == nil
      else { throw Failure("Auto underline range lost on Enter") }
    let (relative, _) = try focus(1, "6.53", "range relative offset")
    relative.insertText("*2", replacementRange: relative.selectedRange())
    relative.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await settle()
    guard state?.revision == revision + 1, selectedText?.selectedString == "test",
          selectedText?.caseStyle?.textUnderlineOffset == 13.06, state?.textUnderlineOffset == nil,
          lengthModes[1].indexOfSelectedItem == 1 else { throw Failure("Relative Auto underline range offset") }
    print("Auto range offset: relative entry fixed the range at 13.06 and left the layer Auto")
    clearSelectedText()

    let (step, _) = try focus(0, "2.19", "layer step thickness")
    step.doCommand(by: #selector(NSResponder.moveUp(_:)))
    guard Double(step.string) == 2.69 else { throw Failure("Auto thickness step: \(step.string)") }
    step.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await settle()
    guard state?.revision == revision + 2, state?.textDecorationThickness == 2.69,
          lengthModes[0].indexOfSelectedItem == 1 else { throw Failure("Auto thickness step commit") }
    print("Auto layer thickness: one step fixed it at 2.69")

    let (entry, _) = try focus(1, "6.53", "layer explicit offset")
    entry.insertText("6.53", replacementRange: entry.selectedRange())
    entry.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await settle()
    guard state?.revision == revision + 3, state?.textUnderlineOffset == 6.53,
          lengthModes[1].indexOfSelectedItem == 1 else { throw Failure("Explicit Auto underline offset") }
    print("Auto layer offset: explicitly entering 6.53 changed it to Fixed")
    print("native automatic underline editing passed")
  }

  private func testRangeLengthPositionFocus() async throws {
    guard let window, let id = state?.rows.dropFirst().first?.id else { throw Failure("Range length fixture") }
    apply(["kind": "select", "ids": [id]])
    try await settle()
    applyTypography("decoration", .choice("UNDERLINE"), id: id)
    try await settle()
    guard let engine, let revision = state?.revision, state?.textDecoration == "UNDERLINE",
          state?.textDecorationThickness == nil else { throw Failure("Range length position setup") }
    for (i, field) in [xField, yField].enumerated() {
      guard window.makeFirstResponder(self) else { throw Failure("Board focus before opening range") }
      guard !busy else { throw Failure("Unchanged position started an edit before opening range") }
      openLabel(id, in: state?.activePane ?? 0)
      requestLabelSelection(id, engine: engine, edit: .move("right", false))
      for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
      try await settle()
      guard selectedText?.selectedString == "test", !field.isHidden, field.isEnabled
        else { throw Failure("Range selection before position focus") }
      if i == 1, selectedText?.caseStyle?.textDecorationThickness != 12 {
        throw Failure("Range thickness lost after X focus")
      }
      lengthFields[0].selectText(nil)
      guard let editor = lengthFields[0].currentEditor() as? NSTextView else { throw Failure("Range thickness editor") }
      editor.insertText(String(12 + i), replacementRange: editor.selectedRange())
      let accepted = window.makeFirstResponder(field)
      let responder = window.firstResponder.map { String(describing: Swift.type(of: $0)) } ?? "nil"
      let focused = field.currentEditor().map { window.firstResponder === $0 } == true
      let axis = i == 0 ? "X" : "Y"
      print("native range length to \(axis): busy=\(busy) enabled=\(field.isEnabled) accepted=\(accepted) firstResponder=\(responder) focused=\(focused)")
      guard busy, field.isEnabled, accepted, focused else { throw Failure("First \(axis) focus lost during range length commit") }
      if i == 1 {
        guard let position = field.currentEditor() as? NSTextView, let y = Double(position.string), let row = state?.selected
          else { throw Failure("Y editor during range length commit") }
        position.selectAll(nil)
        position.insertText(String(y + 1), replacementRange: position.selectedRange())
        guard window.makeFirstResponder(self) else { throw Failure("Submit Y during range length commit") }
        try await settle()
        guard state?.revision == revision + 3, state?.selected?.box.origin.y == row.box.origin.y + 1,
              state?.textDecorationThickness == nil else { throw Failure("Y edit during range length commit") }
        print("native range length to Y: range commit and immediate Y entry both saved")
        continue
      }
      try await settle()
      guard state?.revision == revision + i + 1, state?.textDecorationThickness == nil,
            field.isEnabled, field.currentEditor().map({ window.firstResponder === $0 }) == true
        else { throw Failure("Range length commit during \(axis) focus") }
      print("native range length to \(axis): revision=\(revision + i + 1) layer=Auto enabled=\(field.isEnabled)")
    }
    guard window.makeFirstResponder(self) else { throw Failure("Board focus after position edit") }
    openLabel(id, in: state?.activePane ?? 0)
    requestLabelSelection(id, engine: engine, edit: .move("right", false))
    for _ in 0..<4 { requestLabelSelection(id, engine: engine, edit: .move("left", true)) }
    try await settle()
    guard selectedText?.selectedString == "test", selectedText?.caseStyle?.textDecorationThickness == 13
      else { throw Failure("Range thickness saved after position focus") }
    print("native range length position focus passed: range=13 layer=Auto")
  }

  private func settle() async throws {
    while busy { try await Task.sleep(nanoseconds: 10_000_000) }
    layoutSubtreeIfNeeded()
  }
  private func record(_ label: String) {
    guard let state, let last = state.rows.last else { print("error", notice.stringValue); return }
    let row: [String: Any] = [
      "stage": label, "page": state.page, "nodes": String(state.nodes),
      "revision": String(state.revision), "dirty": String(state.dirty),
      "children": state.rows.map(\.id).joined(separator: ","), "x": last.x, "y": last.y,
      "selection": state.selection.joined(separator: ","),
      "undo": state.undo ?? "", "redo": state.redo ?? "",
    ]
    if let data = try? JSONSerialization.data(withJSONObject: row, options: .sortedKeys) {
      print("stage", String(decoding: data, as: UTF8.self))
    }
    if let metrics = state.metrics {
      print("metrics", metrics["width"] ?? 0, metrics["height"] ?? 0)
    }
    if label == "open", let raster = state.images.first {
      try? raster.data.write(to: folder.appendingPathComponent(trial + "-frame.png"))
    }
    if state.selected != nil {
      print("inspector-match", label, xField.doubleValue == last.x && yField.doubleValue == last.y)
    }
    if state.selected != nil || label == "open" {
      let rect = bounds
      if let rep = bitmapImageRepForCachingDisplay(in: rect) {
        cacheDisplay(in: rect, to: rep)
        if label == "saved" || label == "open" {
          let data = rep.representation(using: .png, properties: [:])
          try? data?.write(to: folder.appendingPathComponent(trial + "-" + label + ".png"))
        }
        print("frame", project(state.rows[0].box), bounds, rep.pixelsWide, rep.pixelsHigh)
        if trial == "restart" || state.selected != nil {
          // Compare the reopened fill to its surroundings after AppKit compositing.
          let box = project(last.box)
          let ratio = CGFloat(rep.pixelsWide) / bounds.width
          guard let fill = rep.colorAt(x: Int(box.midX * ratio), y: Int(box.midY * ratio))?.usingColorSpace(.sRGB),
                fill.blueComponent - fill.redComponent > 0.3 else { return }
          func blue(_ x: CGFloat, _ y: CGFloat) -> Bool {
            guard let color = rep.colorAt(x: Int(x * ratio), y: Int(y * ratio))?.usingColorSpace(.sRGB)
              else { return false }
            return abs(color.redComponent - fill.redComponent) < 0.02 &&
              abs(color.greenComponent - fill.greenComponent) < 0.02 &&
              abs(color.blueComponent - fill.blueComponent) < 0.02
          }
          let xs = (-2..<82).filter { blue(box.minX + CGFloat($0) + 0.5, box.midY) }
          let ys = (-2..<62).filter { blue(box.midX, box.minY + CGFloat($0) + 0.5) }
          // At 2× the half-point sample is the second pixel in a pair.
          // It clears the leading stroke but lands on the trailing one.
          let trailing = state.selected == nil ? 0 : 1
          let leading = ratio == 2 ? 0 : trailing
          print("composited", label, xs == Array(leading..<(80-trailing)), ys == Array(leading..<(60-trailing)))
        }
      }
    }
  }


  private func verifyImageCrop() async throws {
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure("Image crop " + label + ": " + notice.stringValue) }
    }
    func cropControl<T: NSView>(_ id: String, in view: NSView) -> T? {
      if view.accessibilityIdentifier() == id { return view as? T }
      return view.subviews.lazy.compactMap { cropControl(id, in: $0) as T? }.first
    }
    let photo = NSImage(size: CGSize(width: 120, height: 80), flipped: false) { rect in
      NSColor.red.setFill()
      rect.fill()
      NSColor.green.setFill()
      CGRect(x: 60, y: 0, width: 60, height: 80).fill()
      return true
    }
    guard let tiff = photo.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
          let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("Image crop fixture") }
    try png.write(to: folder.appendingPathComponent("crop-photo.png"))
    newDesign()
    try await settle()
    let drag = transferDrag(["crop-photo.png"])
    defer { drag.draggingPasteboard.releaseGlobally() }
    drag.draggingLocation = convert(project(CGRect(x: 40, y: 50, width: 0, height: 0)).origin, to: nil)
    try expect(draggingEntered(drag) == .copy && performDragOperation(drag), "fixture drop")
    try await settle()
    guard let layer = state?.selected, let revision = state?.revision else { throw Failure("Image crop fixture not selected") }
    guard let crop: NSButton = cropControl("crop-image", in: self), !crop.isHiddenOrHasHiddenAncestor, crop.isEnabled else {
      throw Failure("Image crop control missing for selected image")
    }
    guard let left: NSTextField = cropControl("image-crop-x", in: self),
          let width: NSTextField = cropControl("image-crop-width", in: self),
          let applyCrop: NSButton = cropControl("apply-image-crop", in: self),
          let cancel: NSButton = cropControl("cancel-image-crop", in: self) else { throw Failure("Image crop form missing") }
    func set(_ field: NSTextField, _ value: String) {
      if let editor = field.currentEditor() as? NSTextView { editor.string = value }
      else { field.stringValue = value }
      controlTextDidChange(Notification(name: NSControl.textDidChangeNotification, object: field))
    }
    func pixels(cropped: Bool, saving: Bool = false) throws {
      try expect(state?.rows.first(where: { $0.id == layer.id })?.box == layer.box, "layer geometry unchanged")
      let box = project(layer.box)
      guard let rep = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Image crop PNG capture") }
      cacheDisplay(in: bounds, to: rep)
      let scale = CGFloat(rep.pixelsWide) / bounds.width
      func sample(_ fraction: CGFloat) -> NSColor? {
        rep.colorAt(x: Int((box.minX + box.width * fraction) * scale), y: Int(box.midY * scale))?.usingColorSpace(.sRGB)
      }
      guard let a = sample(0.25), let b = sample(0.75) else { throw Failure("Image crop no canvas pixels") }
      try expect((cropped ? a.greenComponent - a.redComponent : a.redComponent - a.greenComponent) > 0.3 &&
                 b.greenComponent - b.redComponent > 0.3, cropped ? "expected green-only canvas" : "expected red and green canvas")
      if saving, let png = rep.representation(using: .png, properties: [:]) {
        try png.write(to: folder.appendingPathComponent("image-crop-inspector.png"))
      }
    }
    try pixels(cropped: false)
    crop.performClick(nil)
    try expect(left.stringValue == "0" && width.stringValue == "100" && !applyCrop.isEnabled, "default window")
    set(left, "50")
    try expect(!applyCrop.isEnabled, "overflowing window unavailable")
    set(width, "")
    try expect(!applyCrop.isEnabled, "empty width unavailable")
    set(width, "50")
    try expect(applyCrop.isEnabled, "valid draft can apply")
    cancel.performClick(nil)
    try expect(applyCrop.isHidden && state?.revision == revision, "Cancel must not commit")
    crop.performClick(nil)
    set(left, "50")
    set(width, "50")
    guard let editor = left.currentEditor() as? NSTextView else { throw Failure("Image crop field did not take focus") }
    try expect(self.control(left, textView: editor, doCommandBy: #selector(NSResponder.cancelOperation(_:))) &&
               applyCrop.isHidden && state?.revision == revision, "Escape must not commit")
    crop.performClick(nil)
    set(left, "50")
    set(width, "50")
    apply(["kind": "select", "ids": [String]()])
    try await settle()
    try expect(crop.isHidden && applyCrop.isHidden && state?.revision == revision, "selection change discards draft")
    apply(["kind": "select", "ids": [layer.id]])
    try await settle()
    crop.performClick(nil)
    try expect(left.stringValue == "0" && width.stringValue == "100" && !applyCrop.isEnabled, "stale draft did not return")
    set(left, "50")
    set(width, "50")
    applyCrop.performClick(nil)
    try await settle()
    try expect(state?.revision == revision + 1 && applyCrop.isHidden, "Apply must commit exactly once")
    try pixels(cropped: true)
    history("undo")
    try await settle()
    try expect(state?.revision == revision + 2, "single Undo revision")
    try pixels(cropped: false)
    history("redo")
    try await settle()
    try expect(state?.revision == revision + 3, "single Redo revision")
    crop.performClick(nil)
    try await settle()
    try expect(left.stringValue == "50" && width.stringValue == "50", "reopened inspector matches restored crop")
    try pixels(cropped: true, saving: true)
    print("Passed background image crop: pixels and dimensions; invalid, empty, cancelled and stale draft; Undo/Redo")
  }

  private func verifyTransferField(_ board: NSPasteboard) async throws {
    guard let window, let before = state, let image = before.selected,
          image.positionable == true, xField.isEnabled, !xField.isHiddenOrHasHiddenAncestor,
          window.makeFirstResponder(xField), let editor = xField.currentEditor() as? NSTextView,
          window.firstResponder === editor else { throw Failure("PNG Paste redo did not focus X") }
    // Exercise the canvas action and AppKit's field editor on the same private pasteboard.
    board.clearContents()
    guard board.setString("91", forType: .string) else { throw Failure("Field pasteboard") }
    paste(nil)
    guard !busy, window.firstResponder === editor, state?.revision == before.revision,
          state?.selection == before.selection, state?.undo == "Paste" else {
      throw Failure("Canvas Paste intercepted field input")
    }
    editor.selectAll(nil)
    guard editor.string != "91", editor.readSelection(from: board, type: .string), editor.string == "91" else {
      throw Failure("X field editor did not accept paste")
    }
    guard let capture = try placementCapture().representation(using: .png, properties: [:]) else {
      throw Failure("X field capture")
    }
    try capture.write(to: folder.appendingPathComponent("transfer-field.png"))
    guard xField.abortEditing() else { throw Failure("Could not discard X draft") }
    try await settle()
    guard window.makeFirstResponder(self), state?.revision == before.revision else {
      throw Failure("Field draft changed the document")
    }
    print("Passed native X field paste after PNG Redo at revision", before.revision)
  }

  private func closeDuringPasteDecode(width: Int, height: Int) async throws {
    struct DecodeResult: Decodable {
      let size: [Int]
      let nodes, images: Int
      let outcome: String
    }
    let survivors = order
    newDesign()
    try await settle()
    let closing = active
    let parked = tabs
    guard let engine, let clean = state, order == survivors + [closing], !clean.dirty,
          let window, window.makeFirstResponder(self) else { throw Failure("Missing clean Paste tab") }
    let armed: Bool = try await engine.request(["op": "testHoldPasteDecode"])
    guard armed, shortcut("v", code: 9), busy else { throw Failure("PNG Paste did not start") }
    let started: Bool = try await engine.request(["op": "testAwaitDecode"])
    guard started, canvasTransfer != nil, active == closing else { throw Failure("PNG Paste left decode") }
    dispatchShortcut(window, "w", 13)
    // Contract may dispatch Close on the next turn. Releasing before the
    // workspace asks for cancellation would race the ordinary Paste commit.
    let deadline = ContinuousClock.now + .seconds(3)
    while afterTransfer == nil && .now < deadline { try await Task.sleep(for: .milliseconds(10)) }
    guard afterTransfer != nil, busy, active == closing else { throw Failure("Close bypassed pending Paste") }
    let result: DecodeResult = try await engine.request(["op": "testReleaseDecode"])
    guard result.size == [width, height], result.outcome == "CANCELLED",
          result.nodes == clean.nodes, result.images == 0 else {
      throw Failure("Late PNG Paste \(result.outcome) \(result.size), \(result.nodes) nodes, \(result.images) images")
    }
    try await settle()
    guard order == survivors, active == survivors.last, tabs[closing] == nil, pendingClose == nil else {
      throw Failure("Close did not remove only the decoding tab")
    }
    for (id, document) in parked {
      let before = document.state
      guard let after = id == active ? state : tabs[id]?.state,
            document.engine === (id == active ? self.engine : tabs[id]?.engine),
            before.doc == after.doc, before.incarnation == after.incarnation,
            before.revision == after.revision, before.dirty == after.dirty, before.nodes == after.nodes,
            before.rows.map(\.id) == after.rows.map(\.id), before.selection == after.selection,
            before.undo == after.undo, before.redo == after.redo else {
        throw Failure("Close during decode changed another document")
      }
    }
    print("Passed Close during PNG decode", result.size, result.outcome, result.nodes, "nodes",
          result.images, "images", parked.count, "surviving documents")
  }

  private func verifyCanvasTransfer() async throws {
    struct Tree: Decodable, Equatable {
      let name: String
      let x, y: Int
      let children: [Tree]
      let png: [UInt8]?
    }
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure("Canvas transfer " + label + ": " + notice.stringValue) }
    }
    let board = NSPasteboard(name: .init("pencil-workspace-test-" + UUID().uuidString))
    func put(_ data: Data, _ type: NSPasteboard.PasteboardType) throws {
      board.clearContents()
      try expect(board.setData(data, forType: type), "cannot seed " + type.rawValue)
    }
    canvasClipboard = { board }
    defer { board.releaseGlobally(); canvasClipboard = { .general } }
    guard let window else { throw Failure("Canvas transfer window") }
    let pngURL = folder.appendingPathComponent("photo.png")
    let photo = NSImage(size: NSSize(width: 100, height: 75), flipped: false) { rect in
      NSColor.systemBlue.setFill()
      rect.fill()
      NSColor.systemYellow.setFill()
      NSBezierPath(ovalIn: NSRect(x: 24, y: 12, width: 52, height: 52)).fill()
      return true
    }
    guard let tiff = photo.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
          let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("PNG fixture") }
    try png.write(to: pngURL)
    newDesign()
    try await settle()
    let source = active
    try expect(window.makeFirstResponder(self), "source focus")
    split(down: false)
    try await settle()
    try expect(state?.activePane == 1 && panes.count == 2, "split before drop")
    let drag = transferDrag(["photo.png", "photo.png"])
    defer { drag.draggingPasteboard.releaseGlobally() }
    let pane = panes[0]
    let dropPoint = CGPoint(x: 44, y: 52)
    drag.draggingLocation = convert(pane.project(CGRect(origin: dropPoint, size: .zero)).origin, to: nil)
    try expect(draggingEntered(drag) == .copy && performDragOperation(drag), "media drop")
    try await settle()
    guard let engine, let photoLayer = state?.rows.first else { throw Failure("Drop did not insert: " + notice.stringValue) }
    try expect(state?.activePane == 0 && photoLayer.box.origin == dropPoint, "drop position and pane")
    paneCommand("closePane", index: 1)
    try await settle()
    try expect(state?.rows.count == 1 && state?.undo == "Drop files", "deduplicated drop and one history entry")
    let root: String = try await engine.request(["op": "testTransferFixture", "photo": photoLayer.id])
    apply(["kind": "select", "ids": [root]])
    try await settle()
    try expect(shortcut("c", code: 8), "copy key")
    try await settle()
    guard let html = board.data(forType: .html) else { throw Failure("Missing HTML: " + notice.stringValue) }
    try html.write(to: folder.appendingPathComponent("transfer.html"))
    let names = "Clipboard Frame\nClipboard Nested\nClipboard Photo"
    try expect(board.string(forType: .string) == names, "plain-text reader")
    let marker = folder.appendingPathComponent("deny-transfer")
    try Data().write(to: marker)
    let beforeDenied = state?.revision
    try expect(shortcut("x", code: 7), "denied Cut key")
    try await settle()
    try FileManager.default.removeItem(at: marker)
    try expect(state?.revision == beforeDenied && state?.selection == [root] &&
               notice.stringValue.contains("Clipboard write was denied"), "denied Cut did not delete")
    try expect(shortcut("x", code: 7), "Cut key")
    try await settle()
    try expect(state?.rows.map(\.id) == [photoLayer.id] && state?.undo == "Cut", "confirmed Cut")
    history("undo")
    try await settle()
    try expect(state?.rows.contains(where: { $0.id == root }) == true, "one-step Cut undo")

    newDesign()
    try await settle()
    let target = active
    try expect(target != source && window.makeFirstResponder(self), "target focus")
    let empty = state?.revision
    board.clearContents()
    paste(nil)
    try await settle()
    try expect(state?.revision == empty && state?.rows.isEmpty == true, "empty paste")
    try put(Data("<!--(figmeta)e30=(/figmeta)--><!--(figma)!!!!(/figma)-->".utf8), .html)
    paste(nil)
    try await settle()
    try expect(state?.revision == empty && state?.rows.isEmpty == true &&
               notice.stringValue.contains("MALFORMED_PAYLOAD"), "malformed paste atomicity")
    try await verifySVGPlacement()
    canvasClipboard = { board }
    try put(png, .png)
    guard let pixels = board.data(forType: .png), let decoded = NSBitmapImageRep(data: pixels) else {
      throw Failure("External PNG decoder")
    }
    try expect(decoded.pixelsWide == bitmap.pixelsWide && decoded.pixelsHigh == bitmap.pixelsHigh, "PNG reader")
    paste(nil)
    try await settle()
    try expect(state?.rows.count == 1 && state?.undo == "Paste", "PNG paste")
    let imageID = state?.rows.first?.id
    history("undo")
    try await settle()
    try expect(state?.rows.isEmpty == true, "one-step PNG Paste undo")
    history("redo")
    try await settle()
    try expect(state?.rows.count == 1 && state?.selected?.id == imageID, "PNG Paste redo selection")
    // This rectangle supports position edits. The populated Clipboard Frame below does not.
    try await verifyTransferField(board)
    history("undo")
    try await settle()
    try expect(state?.rows.isEmpty == true, "field paste left PNG Paste at the history boundary")
    try put(Data(names.utf8), .string)
    paste(nil)
    try await settle()
    try expect(state?.rows.count == 1 && state?.undo == "Paste", "plain-text-only paste")
    history("undo")
    try await settle()

    let designs = transferDrag(["opened.fig", "opened.pen"])
    defer { designs.draggingPasteboard.releaseGlobally() }
    try expect(performDragOperation(designs), "deferred File Open drop")
    try await settle()
    try expect(filename == "opened.fig" && notice.stringValue.contains("opened.pen"), "FIG opened and PEN refused by File Open")
    activate(target)
    try await settle()
    try Data("unsupported".utf8).write(to: folder.appendingPathComponent("notes.txt"))
    let mixed = transferDrag(["opened.fig", "photo.png", "notes.txt"])
    defer { mixed.draggingPasteboard.releaseGlobally() }
    mixed.draggingLocation = convert(CGPoint(x: singlePane.bounds.midX, y: singlePane.bounds.midY), to: nil)
    try expect(performDragOperation(mixed), "mixed drop")
    try await settle()
    try expect(filename == "opened.fig" && notice.stringValue.contains("notes.txt"), "mixed drop opens FIG and reports unsupported file")
    activate(target)
    try expect(state?.rows.count == 1 && state?.rows.first?.name == "photo.png" && state?.undo == "Drop files",
               "mixed drop inserts its image into the drop document")
    history("undo")
    try await settle()
    try expect(window.makeFirstResponder(self), "restore target focus")
    try put(html, .html)
    try expect(shortcut("v", code: 9), "paste key")
    try await settle()
    guard let pasted = state?.rows.first, let destinationEngine = self.engine else {
      throw Failure("Rich paste did not insert: " + notice.stringValue)
    }
    let tree: Tree = try await destinationEngine.request(["op": "testTransferTree", "id": pasted.id])
    try expect(tree.name == "Clipboard Frame" && tree.x == 12 && tree.y == 30 &&
               tree.children.count == 1 && tree.children[0].x == 5 && tree.children[0].y == 8 &&
               tree.children[0].children.count == 1, "nested parent and coordinates")
    let leaf = tree.children[0].children[0]
    try expect(leaf.x == 2 && leaf.y == 3 && leaf.png == Array(png), "nested image bytes")
    history("undo")
    try await settle()
    try expect(state?.rows.isEmpty == true, "one-step Paste undo")
    history("redo")
    try await settle()
    try expect(state?.rows.map(\.id) == [pasted.id] && state?.selection == [pasted.id] &&
               state?.undo == "Paste", "nested Paste redo selection")
    newDesign()
    try await settle()
    let closing = active
    paste(nil)
    closeTab()
    try await settle()
    try expect(!order.contains(closing) && tabs[closing] == nil, "close cancelled the outstanding Paste")
    activate(target)
    try expect(state?.rows.count == 1, "closed tab did not mutate destination")
    try put(png, .png)
    try await closeDuringPasteDecode(width: bitmap.pixelsWide, height: bitmap.pixelsHigh)

    // Check the live histories too. Parked snapshots alone can hide a late edit.
    activate(source)
    try expect(state?.redo == "Cut", "lost source Redo")
    history("redo")
    try await settle()
    try expect(state?.rows.map(\.id) == [photoLayer.id] && state?.undo == "Cut", "source Redo after close")
    history("undo")
    try await settle()
    try expect(state?.rows.contains(where: { $0.id == root }) == true && state?.redo == "Cut", "source Undo after close")
    activate(target)
    history("undo")
    try await settle()
    try expect(state?.rows.isEmpty == true && state?.redo == "Paste", "destination Undo after close")
    history("redo")
    try await settle()
    let restored: Tree = try await destinationEngine.request(["op": "testTransferTree", "id": pasted.id])
    try expect(restored == tree && state?.rows.map(\.id) == [pasted.id] &&
               state?.selection == [pasted.id] && state?.undo == "Paste", "destination Redo after close")
    print("native canvas transfer passed: nested PNG and coordinates; cut confirmation; undo/redo; field bypass; FIG/PEN; close")
  }

  private func verifyDrops() async throws {
    func expect(_ value: Bool, _ label: String) throws {
      guard value else { throw Failure("Drop " + label + ": " + notice.stringValue) }
      print("drop", label)
    }
    let original = active
    let plain = TransferDrag()
    plain.draggingPasteboard.clearContents()
    plain.draggingPasteboard.setString("text", forType: .string)
    try expect(registeredDraggedTypes.contains(.fileURL) && draggingEntered(plain) == [] && !performDragOperation(plain),
               "ignores text")
    // A typed X belongs to the outgoing design, even though the drop opens another.
    insert()
    try await settle()
    window?.makeFirstResponder(xField)
    guard let editor = xField.currentEditor() else { throw Failure("Missing X editor") }
    editor.selectAll(nil)
    editor.insertText("91")
    let batch = transferDrag(["one.fig", "notes.txt", "broken.fig", "two.fig"])
    try expect(draggingEntered(batch) == .copy && performDragOperation(batch), "accepts files")
    try expect(busy && active == original, "commits X first")
    // Drop again once the first file is open and the batch is still working.
    for _ in 0..<800 where order.count < 2 { try await Task.sleep(nanoseconds: 1_000_000) }
    try expect(busy && order.count == 2 && performDragOperation(transferDrag(["gold-preview.fig"])), "queues")
    for _ in 0..<800 where order.count < 3 { try await Task.sleep(nanoseconds: 10_000_000) }
    try await settle()
    try expect(order.count == 3 && order.first == original && active == original, "opens in order")
    try expect(["notes.txt", "broken.fig"].allSatisfy(notice.stringValue.contains), "keeps earlier failures")
    try expect(state?.selected?.x == 91 && state?.dirty == true, "kept X")
    let names = order.dropFirst().compactMap { tabs[$0]?.filename }
    try expect(names == ["one.fig", "two.fig"] && order.dropFirst().allSatisfy { tabs[$0]?.state.dirty == false },
               "keeps other tabs clean")
    try expect(performDragOperation(transferDrag(["gold-preview.fig"])), "repeats")
    try await settle()
    try expect(order.count == 3 && notice.stringValue.contains("Revision"), "repeats an open file")
    try expect(performDragOperation(transferDrag(["notes.txt", "broken.fig"])), "refuses")
    try await settle()
    let text = notice.stringValue
    try expect(order.count == 3 && active == original && text.contains("notes.txt") && text.contains("broken.fig") &&
               text.contains("Unsupported file.") && text.contains("Could not open FIG."), "names failures")
    // A drop during a failing save must still say that the save failed.
    save(to: folder.appendingPathComponent("one.fig"))
    try await settle()
    let refused = notice.stringValue
    save(to: folder.appendingPathComponent("one.fig"))
    try expect(busy && performDragOperation(transferDrag(["gold-preview.fig"])), "waits for a save")
    try await settle()
    try expect(!refused.contains("Revision") && notice.stringValue == refused, "keeps the save failure")
    print("drops true")
  }

  private func release(_ press: NSEvent) {
    mouseUp(with: NSEvent.mouseEvent(with: .leftMouseUp, location: press.locationInWindow,
      modifierFlags: press.modifierFlags, timestamp: ProcessInfo.processInfo.systemUptime,
      windowNumber: press.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 0)!)
  }

  private func drag(cancel: Bool) {
    guard let row = state?.selected, let window else { return }
    func event(_ type: NSEvent.EventType, _ dx: CGFloat, _ dy: CGFloat) -> NSEvent {
      let box = project(row.box.offsetBy(dx: dx, dy: dy))
      return NSEvent.mouseEvent(with: type, location: convert(CGPoint(x: box.midX, y: box.midY), to: nil),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
    }
    mouseDown(with: event(.leftMouseDown, 0, 0))
    mouseDragged(with: event(.leftMouseDragged, 32, -8))
    if cancel {
      window.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
        isARepeat: false, keyCode: 53)!)
    }
    mouseUp(with: event(.leftMouseUp, 32, -8))
  }
}

func denyWitnessTransfer() -> Bool {
  guard let folder = ProcessInfo.processInfo.environment["WITNESS"] else { return false }
  return FileManager.default.fileExists(atPath: URL(fileURLWithPath: folder).appendingPathComponent("deny-transfer").path)
}
