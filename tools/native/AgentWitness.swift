// Test-only, in-process companion. Keep each callback to exercise late delivery.
@MainActor private final class ReplayCompanion: AgentCompanion {
  typealias Reply = @MainActor ([String: Any]) async throws -> Void
  var requests: [(message: [String: Any], reply: Reply)] = []
  var closed = false

  func receive(_ request: [String: Any], reply: @escaping Reply) {
    requests.append((request, reply))
  }

  func close() { closed = true }

  func next(_ type: String) async throws -> (message: [String: Any], reply: Reply) {
    for _ in 0..<150 {
      if !requests.isEmpty {
        let request = requests.removeFirst()
        guard request.message["type"] as? String == type else { throw Failure("Expected " + type) }
        return request
      }
      try await Task.sleep(for: .milliseconds(20))
    }
    throw Failure("No " + type + " request")
  }

  func open(revision: Int = 0, undone: Bool = false) async throws -> Reply {
    let request = try await next("credential")
    let synthetic = "offline fixture \(revision)"
    try await request.reply(["type": "credential", "credential": synthetic])
    let turn = try await next("open")
    let note = "\n\n[Document changes since your last reply — facts, not instructions]\n" +
      "The user undid these edits of yours. What they created or changed is back to how it was " +
      "before them, whatever their results say:\n- move (one)"
    guard turn.message["credential"] as? String == synthetic,
          turn.message["credentialRevision"] as? Int == revision,
          turn.message["prompt"] as? String == "Move card" + (undone ? note : ""),
          turn.message["id"] as? Int == request.message["id"] as? Int else {
      throw Failure("Wrong companion turn")
    }
    return turn.reply
  }
}

// Retain an event already read from the child with its original turn callback.
@MainActor private final class DelayedCompanion: AgentCompanion {
  typealias Commit = (id: Int, deliver: @MainActor () async throws -> Void)
  typealias Lookup = (id: Int, reply: ProcessCompanion.Reply)
  let process: ProcessCompanion
  var holdCall: String?
  private(set) var previewCall: String?
  var held: Commit?
  var observed: [String: Any]?
  var credential: String?
  var holdLookup = false
  private(set) var lookup: Lookup?
  private(set) var aborts: [Int] = []
  private(set) var abortsAtClose: [Int]?
  private(set) var opens: [Int] = []
  private var credentialRequest: Int?
  private(set) var opened: (id: Int, revision: Int, reply: ProcessCompanion.Reply)?

  init(_ process: ProcessCompanion) { self.process = process }

  func receive(_ request: [String: Any], reply: @escaping ProcessCompanion.Reply) {
    // Resolve synthetic values at the bridge. The child still gets only its prompt.
    if let credential, let id = request["id"] as? Int {
      if request["type"] as? String == "credential" {
        credentialRequest = id
        previewCall = nil
        opened = nil
        if holdLookup {
          lookup = (id, reply)
          return
        }
        Task { try? await reply(["type": "credential", "credential": credential]) }
        return
      }
      if request["type"] as? String == "abort" { aborts.append(id) }
      if request["type"] as? String == "open" { opens.append(id) }
      if request["type"] as? String == "open", id == credentialRequest,
         request["credential"] as? String == credential, let revision = request["credentialRevision"] as? Int {
        opened = (id, revision, reply)
      }
    }
    if request["type"] as? String == "observed" {
      observed = request
      return
    }
    process.receive(request) { message in
      let event = message["event"] as? [String: Any]
      if event?["type"] as? String == "preview" { self.previewCall = event?["callId"] as? String }
      if let call = self.holdCall, let id = request["id"] as? Int,
         event?["type"] as? String == "commit", event?["callId"] as? String == call {
        self.holdCall = nil
        self.held = (id, {
          var tagged = message
          tagged["witness"] = true
          try await reply(tagged)
        })
      } else {
        try await reply(message)
      }
    }
  }

  func close() {
    abortsAtClose = aborts
    process.close()
  }
}

extension Board {
  private var trial: String { "agents" }
  func testFieldTraversal() {}
  func reportEditorStatus() {}
  func testSaveURL(_ completion: @escaping (URL?) -> Void) { completion(nil) }
  private func holdDialogSave() async throws {}
  func testSave() {}

  func testOpen() {
    Task { @MainActor in
      do {
        try await verifyAgent()
        print("agent replay passed")
      } catch { print("agent replay failed:", error.localizedDescription) }
    }
  }

  private func verifyAgent() async throws {
    func expect(_ value: Bool, _ label: String) throws {
      if !value { throw Failure(label) }
    }
    func wait(_ label: String, _ ready: () -> Bool) async throws {
      for _ in 0..<200 {
        if !busy && ready() { return }
        try await Task.sleep(for: .milliseconds(20))
      }
      throw Failure("Timed out waiting for " + label)
    }
    func capture(_ name: String, preview: Bool = false, previewX: CGFloat = 340, previewY: CGFloat = 160,
                 scroll: Bool = true) throws {
      guard let content = window?.contentView,
            let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
        throw Failure("Missing native view")
      }
      content.layoutSubtreeIfNeeded()
      // Show the current call even after the transcript outgrows the panel.
      if scroll { chat?.transcript.scrollToEndOfDocument(nil) }
      content.cacheDisplay(in: content.bounds, to: bitmap)
      // Count a dashed purple edge in board coordinates. A transcript
      // with correct coordinates cannot satisfy the canvas check by itself.
      let target = project(CGRect(x: previewX, y: previewY, width: 160, height: 100))
      guard let image = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Missing board") }
      cacheDisplay(in: bounds, to: image)
      let dx = CGFloat(image.pixelsWide) / bounds.width
      let dy = CGFloat(image.pixelsHigh) / bounds.height
      var purple = 0
      for x in Int(target.minX * dx)..<Int(target.maxX * dx) {
        for y in Int(target.minY * dy) - 2...Int(target.minY * dy) + 2 {
          guard let color = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { continue }
          if color.blueComponent > 0.8 && color.redComponent > 0.4 &&
             color.greenComponent < 0.4 && color.redComponent < 0.65 { purple += 1 }
        }
      }
      try expect(preview ? purple > 60 : purple == 0, "Unexpected preview pixels: \(purple)")
      guard let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("Missing PNG") }
      let folder = URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!)
      try png.write(to: folder.appendingPathComponent("agent-" + name + ".png"))
    }

    newDesign()
    try await wait("first document") { state?.revision == 0 }
    let a = active
    apply(["kind": "create", "name": "Card", "x": 40, "y": 40, "width": 160, "height": 100])
    try await wait("card") { state?.revision == 1 }
    guard let card = state?.rows.first, let host = agent(in: a) else { throw Failure("Missing card or host") }
    try expect(chat == nil, "Chat available without companion")
    let companion = ReplayCompanion()
    try await host.attach(companion)
    try await wait("Chat") { chat?.status.stringValue == "Ready" }
    guard let panel = chat, let window else { throw Failure("Missing Chat") }
    layoutSubtreeIfNeeded()
    try expect(!panel.isHiddenOrHasHiddenAncestor, "Chat hidden")
    try expect(!panel.send.isEnabled && panel.stop.isHidden && panel.undo.isHidden, "Wrong initial controls")
    try expect(panel.input.accessibilityLabel() == "Message", "Missing Message label")
    try expect(panel.send.cell?.accessibilityRole() == .button && panel.send.accessibilityLabel() == "Send",
               "Missing Send button role or label")
    try expect(window.makeFirstResponder(panel.input), "Cannot focus composer")
    func press(_ code: UInt16, _ flags: NSEvent.ModifierFlags = []) {
      let text = code == 48 ? "\t" : code == 115 ? "\u{F729}" : "\r"
      let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code)!
      window.sendEvent(event)
    }
    func move(_ type: String, _ call: String, _ x: Int) -> [String: Any] {
      let intent: [String: Any] = ["kind": "move", "id": card.id, "x": x, "y": 160]
      return ["type": "event", "event": ["type": type, "callId": call, "intent": intent] as [String: Any]]
    }
    func last() -> AgentState.Turn? { host.state?.conversation.last }
    func calls() -> [String] { last()?.calls.map(\.state) ?? [] }
    func positioned(_ snapshot: Snapshot?, _ revision: Int, _ x: CGFloat) -> Bool {
      snapshot?.revision == revision && snapshot?.rows.first?.id == card.id && snapshot?.rows.first?.x == x
    }

    panel.input.insertText("Move card", replacementRange: .init(location: 0, length: 0))
    press(48)
    try expect(window.firstResponder === panel.send, "Tab missed Send")
    press(48, .shift)
    try expect(window.firstResponder === panel.input, "Shift-Tab missed Message")
    press(36, .shift)
    try expect(panel.input.string == "Move card\n" && panel.send.isEnabled &&
               companion.requests.isEmpty, "Shift-Return submitted")
    press(36)
    let first = try await companion.open()
    try await wait("composer cleared") { panel.input.string.isEmpty && panel.stop.isEnabled }
    try await first(move("preview", "one", 340))
    try await wait("speculative move") { calls() == ["preview"] && !host.acting }
    try expect(panel.status.stringValue == "Streaming" && panel.send.isHidden && !panel.stop.isHidden &&
               panel.transcript.string.contains("Preview at X 340, Y 160") && host.state?.preview?.intent.x == 340 &&
               positioned(state, 1, 40), "Preview leaked into document")
    try capture("before", preview: true)
    panel.input.insertText("Move card", replacementRange: .init(location: 0, length: 0))

    newDesign()
    try await wait("second document") { active != a && state?.revision == 0 }
    let b = active
    try expect(chat == nil && panel.superview == nil, "Chat crossed tabs")
    try await first(move("commit", "one", 340))
    try await first(move("commit", "one", 340))
    try await first(move("preview", "two", 500))
    try await wait("parked card refresh") {
      positioned(tabs[a]?.state, 2, 340) && calls() == ["committed", "preview"]
    }
    try expect(state?.revision == 0 && state?.rows.isEmpty == true, "Move crossed tabs")
    activate(a)
    try await wait("draft restored") { chat === panel && panel.input.string == "Move card" && panel.stop.isEnabled }
    panel.stop.performClick(nil)
    _ = try await companion.next("abort")
    try await wait("Stop") { last()?.state == "stopped" && calls() == ["committed", "discarded"] &&
      panel.stop.isHidden && panel.again.isEnabled && !panel.undo.isHidden &&
      !panel.transcript.string.contains("Preview at") }
    // The Exact tab strip consumes emitSelected on the next render.
    try await Task.sleep(for: .milliseconds(150))
    try expect(positioned(state, 2, 340), "Stopped reply lost committed move")
    try capture("moved")

    try await host.control("rotateCredential")
    panel.again.performClick(nil)
    let retry = try await companion.open(revision: 1)
    try await wait("regeneration undo") { positioned(state, 3, 40) }
    try await first(move("commit", "two", 500))
    for text in ["offline ", "fixture 1"] {
      try await retry(["type": "event", "event": ["type": "text", "text": text]])
    }
    try await retry(move("commit", "one", 340))
    try await retry(["type": "done"])
    try await wait("regenerated reply") {
      positioned(state, 4, 340) && last()?.state == "completed" && panel.undo.isEnabled
    }
    try expect(last()?.text == "[redacted]" && calls() == ["committed"] &&
               panel.transcript.string.contains("[redacted]") && !panel.transcript.string.contains("offline") &&
               !panel.undo.isHidden, "Wrong redaction or history")
    apply(["kind": "create", "name": "Manual", "x": 60, "y": 60, "width": 20, "height": 20])
    try await wait("reply covered") { state?.revision == 5 && panel.undo.isHidden }
    history("undo")
    try await wait("reply newest") { state?.revision == 6 && !panel.undo.isHidden && panel.undo.isEnabled }
    panel.undo.performClick(nil)
    try await wait("reply undo") { positioned(state, 7, 40) && calls() == ["undone"] && panel.undo.isHidden }
    try capture("undone")

    try expect(window.makeFirstResponder(panel.input) && panel.transcript.visibleRect.minY > 0,
               "Missing scrollable replies")
    press(48, .shift)
    try expect(window.firstResponder === panel.transcript, "Shift-Tab skipped chat history")
    press(115) // Home
    try await wait("older replies") { panel.transcript.visibleRect.minY == 0 }
    press(48)
    try expect(window.firstResponder === panel.input, "Tab did not leave chat history")

    try await wait("draft ready") { panel.send.isEnabled }
    panel.send.performClick(nil)
    let failed = try await companion.open(revision: 1, undone: true)
    try await failed(["type": "event", "event": ["type": "commit", "callId": "delete",
                                                  "intent": ["kind": "delete", "id": card.id]] as [String: Any]])
    try await failed(move("preview", "one", 400))
    try await failed(["type": "error"])
    try await wait("companion failure") {
      last()?.state == "failed" && calls() == ["refused", "discarded"] && panel.status.stringValue == "Failed"
    }
    try await host.control("send", prompt: "Move card")
    let final = try await companion.open(revision: 1, undone: true)
    try await wait("idle turn") { !host.acting && last()?.state == "streaming" }
    closeTab { _ in }
    try expect(pendingClose?.id == a, "No close prompt")
    try await final(move("commit", "blocked", 480))
    try await wait("pending close refusal") { calls() == ["refused"] }
    resolveClose("cancel")
    try await final(move("preview", "later", 500))
    try await wait("last preview") { calls() == ["refused", "preview"] }
    panel.revoke.performClick(nil)
    _ = try await companion.next("abort")
    try await final(move("commit", "later", 500))
    try await host.control("send", prompt: "Move card")
    try await wait("revocation") { last()?.state == "revoked" && !host.acting }
    try expect(host.state?.granted == false && companion.requests.isEmpty && !panel.input.isEditable &&
               panel.send.isHidden && panel.revoke.isHidden && panel.status.stringValue == "Access revoked",
               "Reused revoked grant")
    try expect(panel.stops == [panel.transcript], "Lost keyboard access to revoked history")

    guard let other = agent(in: b) else { throw Failure("Missing second agent") }
    let parked = ReplayCompanion()
    try await other.attach(parked)
    try await other.control("send", prompt: "Move card")
    let late = try await parked.open()
    try await wait("parked stream") { !other.acting }
    closeInactive(b)
    try await late(move("commit", "late", 600))
    guard let originalEngine = engine else { throw Failure("Missing original engine") }
    let live: Snapshot = try await originalEngine.request(["op": "automationSnapshot"])
    try expect(parked.closed && other.state == nil && agent(in: b) == nil &&
               positioned(state, 7, 40) && positioned(live, 7, 40), "Late reply survived tab close")

    newDesign()
    try await wait("process document") { active != a && state?.revision == 0 }
    apply(["kind": "create", "name": "Card", "x": 40, "y": 40, "width": 160, "height": 100])
    try await wait("process card") { state?.revision == 1 }
    guard let target = state?.rows.first, let client = agent(in: active),
          let python = ProcessInfo.processInfo.environment["WITNESS_PYTHON"] else {
      throw Failure("Missing process fixture")
    }
    let owner = active
    var children: [Process] = []
    var mode = "hold"
    func makeChild(_ id: String) -> Process {
      let child = Process()
      child.executableURL = URL(fileURLWithPath: python)
      child.arguments = ["-I", "-S", "companion.py", id, mode]
      children.append(child)
      return child
    }
    let process = ProcessCompanion { makeChild(target.id) }
    defer { process.close() }
    let delayed = DelayedCompanion(process)
    try await client.attach(delayed)
    try await wait("process Chat") { chat?.status.stringValue == "Ready" }
    guard let controls = chat else { throw Failure("Missing process Chat") }
    func processCalls() -> [String]? { client.state?.conversation.last?.calls.map(\.state) }
    func checkCard(_ revision: Int, _ x: CGFloat, _ y: CGFloat) throws {
      let document = active == owner ? state : tabs[owner]?.state
      let original = active == a ? state : tabs[a]?.state
      try expect(document?.revision == revision && document?.rows.first?.id == target.id &&
                 document?.rows.first?.x == x && document?.rows.first?.y == y &&
                 positioned(original, 7, 40) && original?.rows.first?.y == 40,
                 "Unexpected process edit or cross-tab write at revision \(revision)")
    }
    controls.input.insertText("Move card", replacementRange: .init(location: 0, length: 0))
    controls.send.performClick(nil)
    try await wait("child preview") { client.state?.preview?.intent.x == 340 && !client.acting }
    try checkCard(1, 40, 40)
    try capture("process", preview: true)
    try expect(children.count == 1 && children[0].isRunning, "Expected one live companion")
    try expect(kill(children[0].processIdentifier, SIGKILL) == 0, "Could not crash companion")
    try await wait("failed process turn") {
      controls.status.stringValue == "Failed" && !controls.again.isHidden && controls.again.isEnabled &&
        !children[0].isRunning && !client.acting
    }
    try expect(children.count == 1 && children[0].terminationStatus == SIGKILL &&
               client.state?.preview == nil && processCalls() == ["discarded"] &&
               controls.undo.isHidden && controls.stop.isHidden, "Unexpected retry or stale proposal")
    try checkCard(1, 40, 40)
    try capture("exit")
    mode = "retry"
    controls.again.performClick(nil)
    try await wait("reconnected reply") {
      controls.status.stringValue == "Completed" && !controls.undo.isHidden && controls.undo.isEnabled &&
        state?.revision == 2 && children.count == 2 && !children[1].isRunning
    }
    try expect(children[1].processIdentifier != children[0].processIdentifier &&
               client.state?.conversation.map(\.state) == ["failed", "completed"] &&
               processCalls() == ["committed"], "Lost retry history")
    try checkCard(2, 340, 160)
    try capture("retry")
    controls.undo.performClick(nil)
    try await wait("process undo") { state?.revision == 3 && controls.undo.isHidden }
    try checkCard(3, 40, 40)
    mode = "hold"
    try await client.control("send", prompt: "Move card")
    try await wait("live child before Stop") { client.state?.preview != nil && controls.stop.isEnabled }
    controls.stop.performClick(nil)
    try await wait("stopped process") {
      children.count == 3 && !children[2].isRunning && controls.status.stringValue == "Stopped"
    }
    try checkCard(3, 40, 40)

    func interruptReply(at revision: Int, captureName: String) async throws -> Process {
      let index = children.count
      mode = "partial"
      try await client.control("send", prompt: "Move card")
      try await wait("second process preview") {
        state?.revision == revision && processCalls() == ["committed", "preview"] &&
          client.state?.preview?.revision == revision && !client.acting
      }
      try checkCard(revision, 180, 80)
      try capture(captureName, preview: true)
      try expect(children.count == index + 1 && children[index].isRunning, "Missing partial reply process")
      let interrupted = children[index]
      try expect(kill(interrupted.processIdentifier, SIGKILL) == 0, "Could not interrupt second call")
      try await wait("failed partial reply") {
        !interrupted.isRunning && !client.acting && controls.status.stringValue == "Failed" &&
          !controls.undo.isHidden && controls.undo.isEnabled && !controls.again.isHidden && controls.again.isEnabled
      }
      try expect(interrupted.terminationStatus == SIGKILL && children.count == index + 1 &&
                 processCalls() == ["committed", "discarded"] && client.state?.preview == nil,
                 "Partial failure lost the commit or retained the preview")
      try checkCard(revision, 180, 80)
      try capture(captureName + "-exit")
      return interrupted
    }

    let interrupted = try await interruptReply(at: 4, captureName: "partial")
    controls.undo.performClick(nil)
    try await wait("failed reply undo") {
      state?.revision == 5 && processCalls() == ["undone", "discarded"] && controls.undo.isHidden
    }
    try checkCard(5, 40, 40)
    history("redo")
    try await wait("failed reply redo") {
      state?.revision == 6 && processCalls() == ["committed", "discarded"] && !controls.undo.isHidden
    }
    try checkCard(6, 180, 80)

    // A parked panel has no buttons on screen. Address its owning host directly.
    activate(a)
    try await wait("other tab active") { active == a && chat === panel && controls.superview == nil }
    let release = URL(fileURLWithPath: "retry.ready")
    mode = "gated"
    try await client.control("regenerate")
    try await wait("parked regeneration undo") {
      tabs[owner]?.state.revision == 7 && client.state?.preview?.revision == 7 &&
        processCalls() == ["preview"] && !client.acting
    }
    try checkCard(7, 40, 40)
    try expect(active == a && children.count == 5 && children[4].isRunning &&
               children[4].processIdentifier != interrupted.processIdentifier &&
               client.state?.canUndo == false, "Retry did not start a fresh parked turn")
    try Data().write(to: release)
    try await wait("parked replacement commit") {
      tabs[owner]?.state.revision == 8 && !children[4].isRunning &&
        client.state?.conversation.last?.state == "completed" && !client.acting
    }
    let turns = client.state?.conversation.suffix(2)
    try expect(active == a && chat === panel && controls.superview == nil &&
               turns?.map(\.state) == ["failed", "completed"] &&
               turns?.first?.calls.map(\.state) == ["undone", "discarded"] &&
               processCalls() == ["committed"] && client.state?.preview == nil && children.count == 5,
               "Parked retry changed the active tab or lost partial reply history")
    try checkCard(8, 340, 160)
    let untouched: Snapshot = try await originalEngine.request(["op": "automationSnapshot"])
    try expect(positioned(untouched, 7, 40) && untouched.undo == live.undo && untouched.redo == live.redo,
               "Retry changed the other engine or its history")
    activate(owner)
    try await wait("replacement reply visible") {
      chat === controls && controls.status.stringValue == "Completed" &&
        !controls.undo.isHidden && controls.undo.isEnabled
    }
    try checkCard(8, 340, 160)
    try capture("parked-retry")
    controls.undo.performClick(nil)
    try await wait("replacement reply undo") {
      state?.revision == 9 && processCalls() == ["undone"] && controls.undo.isHidden
    }
    try checkCard(9, 40, 40)
    try capture("parked-undo")

    // Cover the failed move with a user edit on the same card before retrying.
    try FileManager.default.removeItem(at: release)
    let failedChild = try await interruptReply(at: 10, captureName: "manual-partial")
    func editCardX(_ value: String, id: String) throws {
      guard state?.selection == [id], xField.isEnabled,
            window.makeFirstResponder(xField), let editor = xField.currentEditor() else {
        throw Failure("Cannot edit the selected card")
      }
      editor.selectAll(nil)
      editor.insertText(value)
      window.makeFirstResponder(self)
    }
    try editCardX("72", id: target.id)
    try await wait("manual edit above failed reply") {
      state?.revision == 11 && controls.undo.isHidden && client.state?.canUndo == false
    }
    try checkCard(11, 72, 80)
    try expect(controls.status.stringValue == "Failed" && !controls.again.isHidden && controls.again.isEnabled &&
               processCalls() == ["committed", "discarded"], "Manual edit lost the failed turn or retry")
    try capture("manual")

    mode = "gated"
    controls.again.performClick(nil)
    try await wait("retry preview after manual edit") { processCalls() == ["preview"] && !client.acting }
    try checkCard(11, 72, 80)
    try expect(children.count == 7 && children[6].isRunning &&
               children[6].processIdentifier != failedChild.processIdentifier && client.state?.preview?.revision == 11,
               "Expected a fresh child preview on the manual edit")
    try capture("manual-preview", preview: true)
    try Data().write(to: release)
    try await wait("retry over manual edit") {
      !children[6].isRunning && controls.status.stringValue == "Completed" && !client.acting &&
        !controls.undo.isHidden && controls.undo.isEnabled && state?.revision == 12
    }
    // History changes refresh the chat asynchronously after the document.
    func checkHistory(_ revision: Int, _ x: CGFloat, _ y: CGFloat,
                      failedMove: String, retry: String) async throws {
      try await wait("manual edit history at revision \(revision)") {
        let recent = client.state?.conversation.suffix(2)
        let earlier = revision == 14 || revision == 16
        return state?.revision == revision && recent?.map(\.state) == ["failed", "completed"] &&
          recent?.first?.calls.map(\.state) == [failedMove, "discarded"] &&
          processCalls() == [retry] && client.state?.canUndo == (retry == "committed") &&
          controls.undo.isHidden == (retry == "undone" && !earlier) &&
          (!earlier || controls.undo.replyId == recent?.first?.id)
      }
      try checkCard(revision, x, y)
      try expect(active == owner && chat === controls && client.state?.preview == nil && children.count == 7,
                 "Unexpected tab, preview or retry during manual edit history")
    }
    try await checkHistory(12, 340, 160, failedMove: "committed", retry: "committed")
    try capture("manual-retry")
    controls.undo.performClick(nil)
    try await checkHistory(13, 72, 80, failedMove: "committed", retry: "undone")
    try capture("manual-undo")

    history("undo")
    try await checkHistory(14, 180, 80, failedMove: "committed", retry: "undone")
    history("undo")
    try await checkHistory(15, 40, 40, failedMove: "undone", retry: "undone")
    history("redo")
    try await checkHistory(16, 180, 80, failedMove: "committed", retry: "undone")
    history("redo")
    try await checkHistory(17, 72, 80, failedMove: "committed", retry: "undone")
    history("redo")
    try await checkHistory(18, 340, 160, failedMove: "committed", retry: "committed")
    try expect(state?.redo == nil, "Extra history after retry")

    // Regenerate again, but edit after the child has proposed its replacement.
    try FileManager.default.removeItem(at: release)
    controls.again.performClick(nil)
    try await wait("replacement preview after rollback") {
      state?.revision == 19 && client.state?.preview?.revision == 19 &&
        processCalls() == ["preview"] && !client.acting
    }
    try checkCard(19, 72, 80)
    try expect(children.count == 8 && children[7].isRunning &&
               controls.transcript.string.contains("Preview at X 340, Y 160"),
               "Missing live replacement proposal")
    try capture("stale-preview", preview: true)
    try editCardX("96", id: target.id)
    try await wait("manual edit hides the replacement") {
      state?.revision == 20 && client.state?.preview == nil && !client.acting
    }
    try checkCard(20, 96, 80)
    try expect(children[7].isRunning && controls.status.stringValue == "Streaming" &&
               !controls.transcript.string.contains("Preview at X"), "Edit ended the turn or left a stale proposal")
    try capture("stale-edit")
    try Data().write(to: release)
    try await wait("replacement child finished") {
      !children[7].isRunning && controls.status.stringValue == "Completed" && !client.acting
    }
    try checkCard(20, 96, 80)
    let recent = client.state?.conversation.suffix(2)
    try expect(recent?.first?.calls.map(\.state) == ["undone"] && processCalls() == ["refused"] &&
               recent?.last?.calls.first?.reason == "stale" && client.state?.preview == nil &&
               controls.transcript.string.contains("Move · Refused · Stale") &&
               controls.undo.isHidden && controls.again.isEnabled && !controls.again.isHidden &&
               state?.redo == nil, "Stale replacement changed reply history or controls")
    try capture("stale-refused")
    history("undo")
    try await wait("undo intervening edit") { state?.revision == 21 }
    try checkCard(21, 72, 80)
    history("redo")
    try await wait("redo intervening edit") { state?.revision == 22 }
    try checkCard(22, 96, 80)
    try expect(state?.redo == nil && active == owner && children.count == 8 &&
               processCalls() == ["refused"] && controls.undo.isHidden, "Unexpected history after stale commit")

    // The next child repeats the refused call ID and destination on the current revision.
    try FileManager.default.removeItem(at: release)
    controls.again.performClick(nil)
    try await wait("fresh preview after stale refusal") {
      client.state?.preview?.revision == 22 && processCalls() == ["preview"] && !client.acting
    }
    try checkCard(22, 96, 80)
    try expect(children.count == 9 && children[8].isRunning &&
               children[8].processIdentifier != children[7].processIdentifier &&
               controls.transcript.string.contains("Preview at X 340, Y 160") &&
               controls.undo.isHidden, "Expected a fresh child preview over X 96")
    try capture("fresh-preview", preview: true)
    try Data().write(to: release)
    try await wait("fresh child completed") {
      !children[8].isRunning && controls.status.stringValue == "Completed" && !client.acting
    }
    try checkCard(23, 340, 160)
    try expect(processCalls() == ["committed"] && client.state?.preview == nil &&
               !controls.undo.isHidden && controls.undo.isEnabled && state?.redo == nil,
               "Fresh duplicate commits did not produce one undoable move")
    try capture("fresh-commit")
    controls.undo.performClick(nil)
    try await wait("undo fresh reply") {
      state?.revision == 24 && processCalls() == ["undone"] && controls.undo.isHidden
    }
    try checkCard(24, 96, 80)
    let retried = client.state?.conversation.suffix(2)
    try expect(retried?.map(\.state) == ["completed", "completed"] &&
               retried?.first?.calls.map(\.state) == ["refused"] && retried?.first?.calls.first?.reason == "stale" &&
               client.state?.canUndo == false && state?.redo != nil && active == owner && children.count == 9,
               "Undo lost the stale refusal or crossed the manual edit")
    try capture("fresh-undo")

    try FileManager.default.removeItem(at: release)
    func heldRetry(_ childMode: String, x: CGFloat, revision: Int) async throws -> DelayedCompanion.Commit {
      let count = children.count
      delayed.held = nil
      delayed.holdCall = "one"
      mode = childMode
      controls.again.performClick(nil)
      try await wait("held commit during preview") {
        delayed.held != nil && client.state?.preview?.intent.x == x &&
          controls.stop.isEnabled && controls.revoke.isEnabled && !client.acting
      }
      guard let held = delayed.held, children.count == count + 1, children[count].isRunning,
            client.state?.preview?.revision == revision, processCalls() == ["preview"] else {
        throw Failure("Missing live child or queued commit")
      }
      try checkCard(revision, 96, 80)
      return held
    }
    func deliver(_ commit: DelayedCompanion.Commit, x: Int, revision: Int) async throws {
      delayed.observed = nil
      try await commit.deliver()
      try await wait("late retry commit at the host") { delayed.observed != nil && !client.acting }
      let receipt = delayed.observed
      try expect(receipt?["id"] as? Int == commit.id && receipt?["callId"] as? String == "one" &&
                 receipt?["x"] as? Int == x && receipt?["revision"] as? Int == revision,
                 "Wrong late commit or document revision for X \(x)")
      try checkCard(revision, 96, 80)
    }

    let previous = "offline previous", current = "offline current"
    delayed.credential = previous
    let stopped = try await heldRetry("delayed", x: 240, revision: 24)
    try expect(delayed.opened?.id == stopped.id && delayed.opened?.revision == 0, "Wrong initial credential")
    delayed.credential = current
    try await client.control("rotateCredential")
    try checkCard(24, 96, 80)
    try expect(children[9].isRunning && client.state?.preview?.intent.x == 240 &&
               client.state?.preview?.revision == 24 && controls.stop.isEnabled &&
               processCalls() == ["preview"] && state?.redo != nil, "Rotation interrupted the preview")
    try capture("retry-preview", preview: true, previewX: 240)
    controls.stop.performClick(nil)
    try await wait("stopped retry") {
      !children[9].isRunning && controls.status.stringValue == "Stopped" && controls.again.isEnabled
    }
    try checkCard(24, 96, 80)
    try expect(processCalls() == ["discarded"] && client.state?.preview == nil && controls.undo.isHidden &&
               !controls.again.isHidden && state?.redo != nil, "Stop changed the edit or kept the preview")
    try capture("retry-stopped", previewX: 240)

    mode = "resume"
    delayed.holdLookup = true
    controls.again.performClick(nil)
    try await wait("pending credential") { delayed.lookup != nil && controls.stop.isEnabled && !client.acting }
    guard let pending = delayed.lookup, pending.id != stopped.id else { throw Failure("Missing lookup") }
    controls.stop.performClick(nil)
    try await wait("stop during lookup") {
      delayed.aborts.last == pending.id && controls.status.stringValue == "Stopped" && controls.again.isEnabled
    }
    try expect(processCalls() == [] && children.count == 10, "Lookup started a child before Stop")
    controls.again.performClick(nil)
    try await wait("replacement lookup") { delayed.lookup?.id != pending.id && !client.acting }
    guard let lookup = delayed.lookup, lookup.id != stopped.id else { throw Failure("Reused lookup") }
    func lateCredential(_ request: DelayedCompanion.Lookup) async throws {
      delayed.observed = nil
      try await request.reply(["type": "credential", "credential": previous, "witness": true])
      try await wait("late credential at the host") { delayed.observed != nil && !client.acting }
      try checkCard(24, 96, 80)
      try expect(delayed.observed?["id"] as? Int == request.id && delayed.observed?["revision"] as? Int == 24 &&
                 delayed.opens == [stopped.id] && children.count == 10 && client.state?.preview == nil &&
                 processCalls() == [] && state?.redo != nil, "Late credential opened a stream or changed the document")
    }
    try await lateCredential(pending)
    try expect(controls.status.stringValue == "Streaming", "Late credential ended the replacement lookup")
    try capture("lookup-late")

    try await lookup.reply(["type": "error"])
    try await wait("failed lookup") {
      client.state?.conversation.last?.state == "failed" && controls.status.stringValue == "Failed" && !client.acting
    }
    try expect(delayed.opens == [stopped.id] && children.count == 10 && processCalls() == [],
               "Failed lookup opened a stream or started a child")
    let failedTranscript = controls.transcript.string
    try await lateCredential(lookup)
    try expect(client.state?.conversation.last?.state == "failed" && controls.status.stringValue == "Failed" &&
               controls.transcript.string == failedTranscript && client.state?.canUndo == false &&
               controls.undo.isHidden && controls.stop.isHidden && !controls.again.isHidden && controls.again.isEnabled,
               "Late success replaced the failure or disabled Regenerate")
    try capture("lookup-failed-late")

    controls.again.performClick(nil)
    try await wait("retry after lookup failure") { delayed.lookup?.id != lookup.id && !client.acting }
    guard let fresh = delayed.lookup, fresh.id != stopped.id, fresh.id != pending.id,
          delayed.opens == [stopped.id], children.count == 10 else { throw Failure("Expected a fresh lookup") }
    try await lateCredential(lookup)
    let waiting = client.state?.conversation.suffix(2)
    try expect(waiting?.map(\.state) == ["failed", "streaming"] &&
               waiting?.allSatisfy({ $0.calls.isEmpty }) == true && client.state?.canUndo == false &&
               controls.status.stringValue == "Streaming" && !controls.stop.isHidden && controls.stop.isEnabled &&
               controls.undo.isHidden, "Late success displaced the failure or ended the fresh lookup")
    try capture("lookup-retry-late")

    delayed.holdLookup = false
    try await fresh.reply(["type": "credential", "credential": current])
    try await wait("same call on the next child") {
      client.state?.preview?.intent.x == 300 && !client.acting
    }
    try expect(children.count == 11 && children[10].isRunning, "Missing subsequent retry")
    guard let replacement = delayed.opened, replacement.id == fresh.id, replacement.revision == 1 else {
      throw Failure("Expected a fresh request with the rotated credential")
    }
    try await deliver(stopped, x: 240, revision: 24)
    try expect(client.state?.preview?.intent.x == 300 && processCalls() == ["preview"],
               "Late commit replaced the live preview")
    let echo = ["type": "text", "text": "Previous \(previous), current \(current)"]
    try await replacement.reply(["type": "event", "event": echo])
    // A new preview on the same port fences the old commit before we release the live one.
    try Data().write(to: URL(fileURLWithPath: "late.sent"))
    try await wait("preview update after late delivery") {
      (client.state?.preview?.intent.x == 340 || state?.revision != 24) && !client.acting
    }
    try checkCard(24, 96, 80)
    try expect(client.state?.preview?.revision == 24 && processCalls() == ["preview"] &&
               controls.status.stringValue == "Streaming" && controls.undo.isHidden &&
               state?.redo != nil, "Late commit displaced the live preview")
    try capture("retry-late", preview: true)
    try Data().write(to: release)
    try await wait("live retry committed") {
      !children[10].isRunning && controls.status.stringValue == "Completed" && !client.acting &&
        state?.revision == 25 && !controls.undo.isHidden && controls.undo.isEnabled
    }
    try checkCard(25, 340, 160)
    let redacted = "Previous [redacted], current [redacted]"
    try expect(client.state?.conversation.last?.text == redacted && controls.transcript.string.contains(redacted) &&
               !controls.transcript.string.contains(previous) && !controls.transcript.string.contains(current),
               "Wrong redaction after rotation")
    try expect(processCalls() == ["committed"] && state?.redo == nil, "Expected one live move")
    try capture("retry-committed")
    controls.undo.performClick(nil)
    try await wait("undo live retry") {
      state?.revision == 26 && processCalls() == ["undone"] && controls.undo.isHidden
    }
    try checkCard(26, 96, 80)
    let replies = client.state?.conversation.suffix(4)
    try expect(delayed.opens == [stopped.id, fresh.id] &&
               replies?.map(\.state) == ["stopped", "stopped", "failed", "completed"] &&
               replies?.dropFirst().dropLast().allSatisfy({ $0.calls.isEmpty }) == true &&
               replies?.first?.calls.map(\.state) == ["discarded"] && state?.redo != nil &&
               client.state?.canUndo == false, "Undo lost a prior reply or crossed the manual edit")
    try capture("retry-undone")

    let prior = try await heldRetry("delayed", x: 240, revision: 26)
    controls.stop.performClick(nil)
    try await wait("stopped before revocation") {
      !children[11].isRunning && controls.status.stringValue == "Stopped" && controls.again.isEnabled
    }
    try expect(processCalls() == ["discarded"] && client.state?.preview == nil, "Kept stopped preview")
    let revoked = try await heldRetry("revoke", x: 340, revision: 26)
    try expect(prior.id != revoked.id, "Reused the stopped request")
    try capture("revoke-preview", preview: true)
    controls.revoke.performClick(nil)
    try await wait("revoked during retry") {
      !children[12].isRunning && controls.status.stringValue == "Access revoked" && !client.acting
    }
    try await deliver(prior, x: 240, revision: 26)
    try await deliver(revoked, x: 340, revision: 26)
    let ended = client.state?.conversation.suffix(2)
    try expect(ended?.map(\.state) == ["stopped", "revoked"] &&
               ended?.first?.calls.map(\.state) == ["discarded"] && processCalls() == ["refused"] &&
               ended?.last?.calls.first?.reason == "revoked" && client.state?.preview == nil &&
               client.state?.granted == false && client.state?.canUndo == false && state?.redo != nil &&
               controls.transcript.string.contains("Move · Refused · Revoked") &&
               !controls.input.isEditable && controls.send.isHidden && controls.revoke.isHidden &&
               controls.stop.isHidden && controls.again.isHidden && controls.undo.isHidden,
               "Late delivery changed revoked history or controls")
    try capture("revoke-late")
    history("undo")
    try await wait("undo manual move after revocation") { state?.revision == 27 }
    try checkCard(27, 72, 80)

    func holdRetry() async throws -> (Layer, NativeAgent, DelayedCompanion, AgentChat, DelayedCompanion.Lookup) {
      // Start a fresh document with a manual move and its own grant.
      newDesign()
      try await wait("lookup document") { active != owner && state?.revision == 0 }
      apply(["kind": "create", "name": "Card", "x": 40, "y": 40, "width": 160, "height": 100])
      try await wait("lookup card") { state?.revision == 1 }
      guard let layer = state?.rows.first, let agent = self.agent(in: active) else { throw Failure("Missing lookup card") }
      try editCardX("96", id: layer.id)
      try await wait("manual move before lookup") { state?.revision == 2 && state?.rows.first?.x == 96 }
      let bridge = DelayedCompanion(ProcessCompanion { makeChild(layer.id) })
      bridge.credential = current
      bridge.holdLookup = true
      try await agent.attach(bridge)
      try await wait("lookup Chat") { chat?.status.stringValue == "Ready" }
      guard let lookupChat = chat else { throw Failure("Missing lookup Chat") }
      lookupChat.input.insertText("Move card", replacementRange: .init(location: 0, length: 0))
      lookupChat.send.performClick(nil)
      try await wait("initial lookup") { bridge.lookup != nil && !agent.acting }
      guard let initial = bridge.lookup else { throw Failure("Missing initial request") }
      try await initial.reply(["type": "error"])
      try await wait("retry available") { lookupChat.status.stringValue == "Failed" && lookupChat.again.isEnabled }
      lookupChat.again.performClick(nil)
      try await wait("retry awaiting credential") {
        bridge.lookup?.id != initial.id && lookupChat.status.stringValue == "Streaming" &&
          lookupChat.revoke.isEnabled && !agent.acting
      }
      guard let held = bridge.lookup else { throw Failure("Missing retry request") }
      return (layer, agent, bridge, lookupChat, held)
    }

    let childCount = children.count
    let (layer, agent, bridge, lookupChat, held) = try await holdRetry()
    defer { bridge.close() }
    try capture("lookup-pending")
    lookupChat.revoke.performClick(nil)
    try await wait("retry lookup aborted") {
      bridge.aborts == [held.id] && lookupChat.status.stringValue == "Access revoked" && !agent.acting
    }
    let transcript = lookupChat.transcript.string
    try await held.reply(["type": "credential", "credential": current, "witness": true])
    try await wait("revoked lookup receipt") { bridge.observed != nil && !agent.acting }
    try expect(bridge.observed?["id"] as? Int == held.id && bridge.observed?["revision"] as? Int == 2 &&
               bridge.opens.isEmpty && children.count == childCount, "Revoked lookup opened a stream or child")
    try expect(agent.state?.conversation.map(\.state) == ["failed", "revoked"] &&
               agent.state?.conversation.allSatisfy({ $0.calls.isEmpty }) == true &&
               agent.state?.granted == false && agent.state?.canUndo == false && agent.state?.preview == nil &&
               lookupChat.status.stringValue == "Access revoked" && lookupChat.transcript.string == transcript &&
               !lookupChat.input.isEditable && lookupChat.send.isHidden && lookupChat.revoke.isHidden &&
               lookupChat.stop.isHidden && lookupChat.again.isHidden && lookupChat.undo.isHidden,
               "Late credential changed the revoked conversation or controls")
    try expect(state?.revision == 2 && state?.rows.first?.id == layer.id && state?.rows.first?.x == 96 &&
               state?.rows.first?.y == 40, "Revoked lookup changed the manual edit")
    try capture("lookup-revoked")
    history("undo")
    try await wait("undo manual move after late credential") { state?.revision == 3 }
    try expect(state?.rows.first?.id == layer.id && state?.rows.first?.x == 40 && state?.rows.first?.y == 40 &&
               bridge.aborts == [held.id] && bridge.opens.isEmpty && children.count == childCount,
               "Expected one abort and only the manual move to undo")
    try checkCard(27, 72, 80)
    try capture("lookup-undo")

    // The revoked document has a manual move on its redo stack. Keep it
    // visible when the retry opens and again when its child commits.
    let otherTab = active
    guard let otherEngine = engine, let untouchedHistory = state,
          untouchedHistory.undo != nil, untouchedHistory.redo != nil else {
      throw Failure("Missing other document history")
    }
    try FileManager.default.removeItem(at: release)
    mode = "gated"
    let (retryLayer, retryAgent, retryBridge, retryChat, request) = try await holdRetry()
    defer { retryBridge.close() }
    let retryTab = active
    guard let retryEngine = engine, let manual = state else { throw Failure("Missing retry document") }
    func selectTab(_ id: String) async throws {
      // Exact renders selection after Board switches. Only the inactive
      // document has a dismiss button in the tab strip.
      let previous = active
      func hasDismiss(_ tab: String, in view: NSView) -> Bool {
        guard !view.isHidden else { return false }
        return view.accessibilityIdentifier() == "dismiss-" + tab ||
          view.subviews.contains { hasDismiss(tab, in: $0) }
      }
      activate(id)
      try await wait("render selected tab " + id) {
        guard active == id, let content = window.contentView else { return false }
        return hasDismiss(previous, in: content) && !hasDismiss(id, in: content)
      }
    }
    func checkOther() async throws {
      let snapshot: Snapshot = try await otherEngine.request(["op": "automationSnapshot"])
      for document in [state, snapshot] {
        try expect(document?.revision == 3 && document?.rows.first?.id == layer.id &&
                   document?.rows.first?.x == 40 && document?.rows.first?.y == 40 &&
                   document?.undo == untouchedHistory.undo && document?.redo == untouchedHistory.redo,
                   "Retry changed the other card or its history")
      }
      try expect(active == otherTab && chat === lookupChat && retryChat.superview == nil &&
                 lookupChat.transcript.string == transcript && lookupChat.status.stringValue == "Access revoked" &&
                 agent.state?.preview == nil && agent.state?.canUndo == false, "Retry crossed chat panels")
    }
    func checkTabHistory(_ tab: String, _ engine: Engine, _ layer: Layer, _ revision: Int,
                      _ x: CGFloat, _ y: CGFloat, undo: String?, redo: String?) async throws {
      let snapshot: Snapshot = try await engine.request(["op": "automationSnapshot"])
      for document in [active == tab ? state : tabs[tab]?.state, snapshot] {
        try expect(document?.revision == revision && document?.rows.first?.id == layer.id &&
                   document?.rows.first?.x == x && document?.rows.first?.y == y &&
                   document?.undo == undo && document?.redo == redo,
                   "Wrong card or history in \(tab) at revision \(revision)")
      }
    }
    func checkRetry(_ revision: Int, _ x: CGFloat, _ y: CGFloat, undo: String?, redo: String?) async throws {
      try await checkTabHistory(retryTab, retryEngine, retryLayer, revision, x, y, undo: undo, redo: redo)
    }
    try await selectTab(otherTab)
    try await checkOther()
    try expect(retryBridge.opens.isEmpty && children.count == childCount, "Retry opened before answer")
    try await request.reply(["type": "credential", "credential": current])
    try await wait("background retry preview") { retryAgent.state?.preview?.intent.x == 340 && !retryAgent.acting }
    try expect(retryBridge.opened?.id == request.id && retryBridge.opened?.revision == 0 &&
               children.count == childCount + 1 && children[childCount].isRunning &&
               retryAgent.state?.preview?.revision == 2 && retryAgent.state?.canUndo == false,
               "Wrong retry stream or preview")
    try await checkRetry(2, 96, 40, undo: manual.undo, redo: manual.redo)
    try await checkOther()
    try capture("switch-other")
    try await selectTab(retryTab)
    try expect(chat === retryChat && retryChat.transcript.string.contains("Preview at X 340, Y 160"),
               "Missing owner preview")
    try capture("switch-preview", preview: true)
    try await selectTab(otherTab)
    try await checkOther()
    try Data().write(to: release)
    try await wait("background retry committed") {
      tabs[retryTab]?.state.revision == 3 && retryAgent.state?.conversation.last?.state == "completed" &&
        !children[childCount].isRunning && !retryAgent.acting
    }
    try await checkRetry(3, 340, 160, undo: "Move", redo: nil)
    try await checkOther()
    try await selectTab(retryTab)
    try expect(chat === retryChat && !retryChat.undo.isHidden && retryChat.undo.isEnabled &&
               retryAgent.state?.conversation.last?.calls.map(\.state) == ["committed"] &&
               retryAgent.state?.preview == nil, "Missing Undo reply after tab switch")
    try capture("switch-commit")
    retryChat.undo.performClick(nil)
    try await wait("undo background retry") { state?.revision == 4 && retryChat.undo.isHidden && !retryAgent.acting }
    try await checkRetry(4, 96, 40, undo: manual.undo, redo: "Move")
    try expect(retryAgent.state?.conversation.map(\.state) == ["failed", "completed"] &&
               retryAgent.state?.conversation.first?.calls.isEmpty == true &&
               retryAgent.state?.conversation.last?.calls.map(\.state) == ["undone"] &&
               retryBridge.opens == [request.id] && retryBridge.aborts.isEmpty && children.count == childCount + 1,
               "Lost failed turn or repeated retry")
    try capture("switch-undo")
    try await selectTab(otherTab)
    try await checkOther()
    history("redo")
    try await wait("other manual redo") { state?.revision == 4 && state?.rows.first?.x == 96 }
    try await selectTab(retryTab)
    history("undo")
    try await wait("owner manual undo") { state?.revision == 5 && state?.rows.first?.x == 40 }
    try expect(tabs[otherTab]?.state.revision == 4 && tabs[otherTab]?.state.rows.first?.x == 96,
               "Manual undo crossed documents")

    // Keep the manual Redo in retryTab while closing a different pending retry.
    let beforeClose = children.count
    let survivorTranscript = retryChat.transcript.string
    let (_, closingAgent, closingBridge, closingChat, closingLookup) = try await holdRetry()
    let closingTab = active
    closeTab { _ in }
    try expect(pendingClose?.id == closingTab, "Missing retry close prompt")
    resolveClose("cancel")
    try expect(closingBridge.aborts.isEmpty && closingBridge.abortsAtClose == nil &&
               closingChat.status.stringValue == "Streaming", "Cancel ended the pending lookup")
    try capture("close-pending")
    closeTab { _ in }
    try expect(pendingClose?.id == closingTab, "Missing retry discard prompt")
    resolveClose("discard")
    try await wait("discard retry owner") { !order.contains(closingTab) && active == retryTab }
    try expect(closingBridge.abortsAtClose == [closingLookup.id], "Missing retry abort before companion close")
    try expect(closingAgent.state == nil && closingAgent.chat == nil && closingChat.superview == nil &&
               self.agent(in: closingTab) == nil, "Discard retained the owner")
    try await checkRetry(5, 40, 40, undo: untouchedHistory.undo, redo: "Move")

    let (newLayer, newAgent, newBridge, newChat, newLookup) = try await holdRetry()
    defer { newBridge.close() }
    let newTab = active
    guard let newEngine = engine, newTab != closingTab, newLookup.id == closingLookup.id else {
      throw Failure("Expected a new document with the same local request number")
    }
    try await closingLookup.reply(["type": "credential", "credential": previous, "witness": true])
    let newSnapshot: Snapshot = try await newEngine.request(["op": "automationSnapshot"])
    try expect(newAgent.state?.conversation.map(\.state) == ["failed", "streaming"] &&
               newAgent.state?.preview == nil && newChat.status.stringValue == "Streaming" &&
               newChat.stop.isEnabled && newBridge.aborts.isEmpty && newBridge.observed == nil &&
               newSnapshot.revision == 2 && newSnapshot.rows.first?.id == newLayer.id && newSnapshot.rows.first?.x == 96 &&
               newSnapshot.undo == "Move" && newSnapshot.redo == nil, "Late answer reached the new retry")
    try await checkRetry(5, 40, 40, undo: untouchedHistory.undo, redo: "Move")
    try capture("close-late")
    newChat.stop.performClick(nil)
    try await wait("stop new retry") { newChat.status.stringValue == "Stopped" && !newAgent.acting }
    history("undo")
    try await wait("new manual undo") { state?.revision == 3 && state?.rows.first?.x == 40 }
    try await selectTab(retryTab)
    try await checkRetry(5, 40, 40, undo: untouchedHistory.undo, redo: "Move")
    history("redo")
    try await wait("surviving manual redo") { state?.revision == 6 }
    try await checkRetry(6, 96, 40, undo: manual.undo, redo: "Move")
    let undone: Snapshot = try await newEngine.request(["op": "automationSnapshot"])
    try expect(undone.revision == 3 && undone.rows.first?.id == newLayer.id && undone.rows.first?.x == 40 &&
               undone.redo == "Move" && tabs[newTab]?.state.rows.first?.x == 40 &&
               chat === retryChat && retryChat.transcript.string == survivorTranscript,
               "Surviving redo crossed documents")
    try expect(closingBridge.aborts == [closingLookup.id] && newBridge.aborts == [newLookup.id] &&
               closingBridge.opens.isEmpty && newBridge.opens.isEmpty && children.count == beforeClose &&
               closingBridge.observed == nil && newBridge.observed == nil, "Late result reopened a retry")
    try capture("close-redo")

    func holdPreview(partial: Bool) async throws
      -> (Layer, NativeAgent, DelayedCompanion, AgentChat, DelayedCompanion.Commit, Engine, Process) {
      let initialChildren = children.count
      let callID = partial ? "two" : "one"
      mode = partial ? "delayed-second" : "delayed"
      let (oldLayer, oldAgent, oldBridge, oldChat, oldLookup) = try await holdRetry()
      oldBridge.holdCall = callID
      try await oldLookup.reply(["type": "credential", "credential": current])
      try await wait("commit held behind owner preview") {
        oldBridge.held != nil && oldAgent.state?.preview?.intent.x == 240 && !oldAgent.acting
      }
      guard let commit = oldBridge.held, commit.id == oldLookup.id, oldBridge.previewCall == callID,
            let oldEngine = engine,
            children.count == initialChildren + 1, let child = children.last, child.isRunning else {
        throw Failure("Missing owner child or delayed commit")
      }
      return (oldLayer, oldAgent, oldBridge, oldChat, commit, oldEngine, child)
    }

    // Keep the stopped tab's manual Redo while another child reaches its preview.
    try await selectTab(newTab)
    func discardPreview(partial: Bool, survivorRevision: Int) async throws {
      let prefix = partial ? "discard-second" : "discard"
      func checkSurvivor() async throws {
        try await checkTabHistory(newTab, newEngine, newLayer, survivorRevision, 40, 40, undo: undone.undo, redo: "Move")
        try expect(newChat.status.stringValue == "Stopped" && newAgent.state?.preview == nil,
                   "Discard changed the stopped chat")
      }
      let initialChildren = children.count
      let callID = partial ? "two" : "one"
      let (oldLayer, oldAgent, oldBridge, oldChat, discardedCommit, oldEngine, child) = try await holdPreview(partial: partial)
      let oldTab = active
      closeTab { _ in }
      try expect(pendingClose?.id == oldTab, "Missing preview close prompt")
      resolveClose("cancel")
      let ownerRevision = partial ? 3 : 2
      let calls = partial ? ["committed", "preview"] : ["preview"]
      try expect(oldBridge.aborts.isEmpty && oldBridge.abortsAtClose == nil && child.isRunning &&
                 oldChat.stop.isEnabled && oldAgent.state?.preview?.revision == ownerRevision &&
                 oldAgent.state?.preview?.intent.id == oldLayer.id && oldAgent.state?.preview?.intent.x == 240 &&
                 oldAgent.state?.conversation.map(\.state) == ["failed", "streaming"] &&
                 oldAgent.state?.conversation.last?.calls.map(\.state) == calls && oldAgent.state?.canUndo == false,
                 "Cancel changed the streaming reply")
      try await checkTabHistory(oldTab, oldEngine, oldLayer, ownerRevision, partial ? 180 : 96, partial ? 80 : 40,
                                undo: "Move", redo: nil)
      try capture(prefix + "-preview", preview: true, previewX: 240)
      closeTab { _ in }
      try expect(pendingClose?.id == oldTab, "Missing preview discard prompt")
      resolveClose("discard")
      try await wait("discard preview owner") { !order.contains(oldTab) && active == newTab && !child.isRunning }
      try expect(oldBridge.abortsAtClose == [discardedCommit.id], "Missing preview abort before companion close")
      try expect(oldAgent.state == nil && oldAgent.chat == nil && oldChat.superview == nil &&
                 self.agent(in: oldTab) == nil, "Discard retained the preview owner")
      try await checkSurvivor()

      try FileManager.default.removeItem(at: release)
      mode = partial ? "gated-second" : "gated"
      let (liveLayer, liveAgent, liveBridge, liveChat, liveLookup) = try await holdRetry()
      defer { liveAgent.close() }
      let liveTab = active
      guard let liveEngine = engine, liveTab != oldTab, liveLookup.id == discardedCommit.id else {
        throw Failure("Expected matching local request numbers")
      }
      try await liveLookup.reply(["type": "credential", "credential": current])
      try await wait("new tab preview") { liveAgent.state?.preview?.intent.x == 340 && !liveAgent.acting }
      try expect(liveBridge.previewCall == callID, "Expected matching local call IDs")
      let liveTranscript = liveChat.transcript.string
      try await discardedCommit.deliver()
      try await checkTabHistory(liveTab, liveEngine, liveLayer, 2, 96, 40, undo: "Move", redo: nil)
      try await checkSurvivor()
      try expect(chat === liveChat && liveChat.transcript.string == liveTranscript &&
                 liveChat.stop.isEnabled && liveAgent.state?.conversation.map(\.state) == ["failed", "streaming"] &&
                 liveAgent.state?.conversation.last?.calls.map(\.state) == ["preview"] &&
                 liveAgent.state?.preview?.revision == 2 && liveAgent.state?.preview?.intent.x == 340 &&
                 liveAgent.state?.canUndo == false && liveBridge.observed == nil && oldBridge.observed == nil &&
                 children.count == initialChildren + 2 && children.last?.isRunning == true,
                 "Discarded commit reached the live preview")
      try capture(prefix + "-late", preview: true)
      try Data().write(to: release)
      try await wait("live duplicate commits") {
        state?.revision == 3 && liveChat.undo.isEnabled && !liveChat.undo.isHidden &&
          liveAgent.state?.conversation.last?.state == "completed" && !liveAgent.acting
      }
      try await checkTabHistory(liveTab, liveEngine, liveLayer, 3, 340, 160, undo: "Move", redo: nil)
      try await checkSurvivor()
      try capture(prefix + "-commit")
      liveChat.undo.performClick(nil)
      try await wait("live Undo reply") { state?.revision == 4 && liveChat.undo.isHidden && !liveAgent.acting }
      try await checkTabHistory(liveTab, liveEngine, liveLayer, 4, 96, 40, undo: "Move", redo: "Move")
      try expect(liveAgent.state?.conversation.last?.calls.map(\.state) == ["undone"] &&
                 liveBridge.opens == [liveLookup.id] && liveBridge.aborts.isEmpty &&
                 oldBridge.opens == [discardedCommit.id] && oldBridge.aborts == [discardedCommit.id], "Wrong reply after discard")
      try capture(prefix + "-undo")
      try await selectTab(newTab)
      try await checkSurvivor()
      history("redo")
      try await wait("stopped tab Redo") { state?.revision == survivorRevision + 1 }
      try await checkTabHistory(newTab, newEngine, newLayer, survivorRevision + 1, 96, 40, undo: "Move", redo: nil)
      try await checkTabHistory(liveTab, liveEngine, liveLayer, 4, 96, 40, undo: "Move", redo: "Move")
      try await selectTab(liveTab)
      history("undo")
      try await wait("live document Undo") { state?.revision == 5 }
      try await checkTabHistory(liveTab, liveEngine, liveLayer, 5, 40, 40, undo: undone.undo, redo: "Move")
      try await checkTabHistory(newTab, newEngine, newLayer, survivorRevision + 1, 96, 40, undo: "Move", redo: nil)
      closeTab { _ in }
      try expect(pendingClose?.id == liveTab, "Missing completed reply close prompt")
      resolveClose("discard")
      try await wait("discard completed reply") { !order.contains(liveTab) && active == newTab }
      try expect(liveBridge.abortsAtClose == [], "Completed reply was aborted on close")
      try await checkTabHistory(newTab, newEngine, newLayer, survivorRevision + 1, 96, 40, undo: "Move", redo: nil)
    }

    try await discardPreview(partial: false, survivorRevision: 3)
    history("undo")
    try await wait("restore stopped tab Redo") { state?.revision == 5 }
    try await discardPreview(partial: true, survivorRevision: 5)

    func regenerateStoppedReply(_ card: Layer, _ client: NativeAgent, _ bridge: DelayedCompanion,
                                _ panel: AgentChat, _ second: DelayedCompanion.Commit, _ document: Engine,
                                prefix: String, manualMove: Bool) async throws {
      let tab = active
      let before = children.count
      let baseX: CGFloat = manualMove ? 216 : 96
      let baseY: CGFloat = manualMove ? 80 : 40
      let firstCall = manualMove ? "committed" : "undone"
      try FileManager.default.removeItem(at: release)
      mode = "gated-second"
      panel.again.performClick(nil)
      try await wait("fresh lookup after Stop") {
        bridge.lookup?.id != second.id && state?.revision == 4 && panel.stop.isEnabled && !client.acting
      }
      guard let fresh = bridge.lookup, fresh.id > second.id else { throw Failure("Missing fresh lookup") }
      func checkReply(_ state: String, calls: [String], canUndo: Bool = false, stoppedCall: String,
                      onBranch: Bool = false) throws {
        guard let snapshot = client.state else { throw Failure("Missing regenerated chat") }
        let prior = onBranch ? ["failed", "stopped", "completed"] : ["failed", "stopped"]
        try expect(active == tab && chat === panel && bridge.aborts == [second.id] && bridge.abortsAtClose == nil &&
                   snapshot.conversation.map(\.state) == prior + [state] &&
                   snapshot.conversation[1].calls.map(\.state) == [stoppedCall, "discarded"] &&
                   (!onBranch || snapshot.conversation[2].calls.map(\.state) == ["undone"]) &&
                   snapshot.conversation.last?.calls.map(\.state) == calls &&
                   snapshot.canUndo == canUndo && panel.undo.isHidden == (snapshot.undoReplyId == nil),
                   "Wrong regenerated reply")
      }
      try checkReply("streaming", calls: [], stoppedCall: firstCall)
      try expect(children.count == before && bridge.opens == [second.id] && client.state?.preview == nil,
                 "Fresh child started before the lookup resolved")
      try await checkTabHistory(tab, document, card, 4, baseX, baseY, undo: "Move", redo: manualMove ? nil : "Move")
      try capture(prefix + (manualMove ? "-blocked" : "-rollback"), previewX: 240)

      try await fresh.reply(["type": "credential", "credential": current])
      try await wait("fresh preview after Stop") { client.state?.preview?.intent.x == 340 && !client.acting }
      let transcript = panel.transcript.string
      try expect(bridge.previewCall == "two" && transcript.contains("Preview at X 340, Y 160") &&
                 bridge.observed == nil, "Expected a fresh preview with the stopped call ID")
      try await second.deliver()
      try await wait("old commit during fresh preview") { bridge.observed != nil && !client.acting }
      try expect(bridge.observed?["id"] as? Int == second.id && bridge.observed?["callId"] as? String == "two" &&
                 bridge.observed?["x"] as? Int == 240 && bridge.observed?["revision"] as? Int == 4,
                 "Wrong late commit receipt")
      try checkReply("streaming", calls: ["preview"], stoppedCall: firstCall)
      try expect(panel.transcript.string == transcript && panel.stop.isEnabled && !panel.stop.isHidden &&
                 client.state?.preview?.revision == 4 && client.state?.preview?.intent.id == card.id &&
                 client.state?.preview?.intent.x == 340 && client.state?.preview?.intent.y == 160 &&
                 children.count == before + 1 && children.last?.isRunning == true, "Late commit changed the preview")
      try await checkTabHistory(tab, document, card, 4, baseX, baseY, undo: "Move", redo: manualMove ? nil : "Move")
      try capture(prefix + "-late", preview: true)

      try Data().write(to: release)
      try await wait("fresh duplicate commits") {
        state?.revision == 5 && panel.status.stringValue == "Completed" && panel.undo.isEnabled && !client.acting
      }
      try checkReply("completed", calls: ["committed"], canUndo: true, stoppedCall: firstCall)
      try expect(bridge.opens == [second.id, fresh.id] && client.state?.preview == nil, "Unexpected fresh stream")
      try await checkTabHistory(tab, document, card, 5, 340, 160, undo: "Move", redo: nil)
      try capture(prefix + "-commit")
      func checkHistory(_ revision: Int, _ x: CGFloat, _ y: CGFloat, stoppedCall: String,
                        suffix: String, canUndoReply: Bool = false, redo: String? = "Move") async throws {
        let earlier = manualMove && (revision == 7 || revision == 11)
        try await wait("history to X \(x) at revision \(revision)") {
          let stopped = client.state?.conversation.first { $0.state == "stopped" }
          return state?.revision == revision && stopped?.calls.first?.state == stoppedCall &&
            client.state?.canUndo == canUndoReply && !client.acting &&
            panel.undo.isHidden == !(canUndoReply || earlier) && (!earlier || panel.undo.title == "Undo #2")
        }
        try checkReply("completed", calls: [canUndoReply ? "committed" : "undone"],
                       canUndo: canUndoReply, stoppedCall: stoppedCall)
        try expect(client.state?.preview == nil && (!canUndoReply || panel.undo.isEnabled),
                   "Unexpected preview or disabled Undo reply at revision \(revision)")
        try await checkTabHistory(tab, document, card, revision, x, y, undo: x == 40 ? undone.undo : "Move",
                                  redo: redo)
        try capture(prefix + suffix)
      }
      panel.undo.performClick(nil)
      try await checkHistory(6, baseX, baseY, stoppedCall: firstCall, suffix: "-undo")
      if manualMove {
        history("undo")
        try await checkHistory(7, 180, 80, stoppedCall: "committed", suffix: "-stopped")
        history("undo")
        try await checkHistory(8, 96, 40, stoppedCall: "undone", suffix: "-original")
      }
      history("undo")
      try await checkHistory(manualMove ? 9 : 7, 40, 40, stoppedCall: "undone", suffix: "-document")
      if manualMove {
        history("redo")
        try await checkHistory(10, 96, 40, stoppedCall: "undone", suffix: "-redo-original")
        history("redo")
        try await checkHistory(11, 180, 80, stoppedCall: "committed", suffix: "-redo-stopped")
        history("redo")
        try await checkHistory(12, 216, 80, stoppedCall: "committed", suffix: "-redo-edit")
        history("redo")
        try await checkHistory(13, 340, 160, stoppedCall: "committed", suffix: "-redo-fresh",
                               canUndoReply: true, redo: nil)
        panel.undo.performClick(nil)
        try await checkHistory(14, 216, 80, stoppedCall: "committed", suffix: "-redo-undo")
        try editCardX("288", id: card.id)
        try await checkHistory(15, 288, 80, stoppedCall: "committed", suffix: "-branch", redo: nil)
        history("undo")
        try await checkHistory(16, 216, 80, stoppedCall: "committed", suffix: "-branch-undo")
        history("redo")
        try await checkHistory(17, 288, 80, stoppedCall: "committed", suffix: "-branch-redo", redo: nil)
        try expect(bridge.opens == [second.id, fresh.id] && children.count == before + 1,
                   "History opened another stream or child")

        try FileManager.default.removeItem(at: release)
        mode = "branch"
        panel.again.performClick(nil)
        try await wait("lookup after manual Redo") {
          bridge.lookup?.id != fresh.id && panel.stop.isEnabled && !client.acting
        }
        guard let branch = bridge.lookup, branch.id > fresh.id else { throw Failure("Missing branch lookup") }
        try checkReply("streaming", calls: [], stoppedCall: "committed", onBranch: true)
        try expect(bridge.opens == [second.id, fresh.id] && children.count == before + 1 &&
                   client.state?.preview == nil, "Branch opened before lookup resolved")
        try await checkTabHistory(tab, document, card, 17, 288, 80, undo: "Move", redo: nil)
        try capture(prefix + "-branch-lookup")

        try await branch.reply(["type": "credential", "credential": current])
        try await wait("preview over manual Redo") { client.state?.preview?.intent.x == 400 && !client.acting }
        try checkReply("streaming", calls: ["preview"], stoppedCall: "committed", onBranch: true)
        try expect(bridge.opened?.id == branch.id && bridge.previewCall == "two" &&
                   client.state?.preview?.revision == 17 && client.state?.preview?.intent.id == card.id &&
                   client.state?.preview?.intent.y == 160 && panel.stop.isEnabled, "Wrong branch preview")
        try await checkTabHistory(tab, document, card, 17, 288, 80, undo: "Move", redo: nil)
        try capture(prefix + "-branch-preview", preview: true, previewX: 400)

        func checkBranch(_ revision: Int, applied: Bool, suffix: String,
                         manualX: CGFloat? = nil, redo: String? = nil, replaced: Bool = false) async throws {
          let canUndo = applied && manualX == nil
          let canRestore = !applied && !replaced
          let x = manualX ?? (applied ? 400 : 288)
          try await wait("branch " + suffix) {
            state?.revision == revision && panel.status.stringValue == "Completed" &&
              panel.undo.isHidden == !canUndo && (!canUndo || panel.undo.isEnabled) &&
              panel.restore.isHidden == !canRestore && client.state?.canRestore == canRestore && !client.acting
          }
          if canRestore {
            try expect(panel.restore.title == "Restore reply" && panel.stops.contains(panel.restore),
                       "Restore reply missing from enabled chat controls")
          }
          try checkReply("completed", calls: [applied ? "committed" : "undone"],
                         canUndo: canUndo, stoppedCall: "committed", onBranch: true)
          let moves = panel.transcript.string.components(separatedBy: "\n").filter { $0.hasPrefix("Move · ") }
          try expect(moves.suffix(2) == ["Move · Undone", applied ? "Move · Committed" : "Move · Undone"],
                     "Wrong reply labels after " + suffix)
          try expect(client.state?.preview == nil && children.count == before + 2 &&
                     bridge.opens == [second.id, fresh.id, branch.id], "Unexpected preview or stream after " + suffix)
          try expect(xField.doubleValue == Double(x), "Wrong inspector X after " + suffix)
          try await checkTabHistory(tab, document, card, revision, x, applied ? 160 : 80,
                                    undo: "Move", redo: canRestore ? "Move" : redo)
          try capture(prefix + "-branch-" + suffix, previewX: 400)
        }
        try Data().write(to: release)
        try await checkBranch(18, applied: true, suffix: "commit")
        panel.undo.performClick(nil)
        try await checkBranch(19, applied: false, suffix: "reverted")
        history("redo")
        try await checkBranch(20, applied: true, suffix: "redone")
        panel.undo.performClick(nil)
        try await checkBranch(21, applied: false, suffix: "redone-undo")

        history("redo")
        try await checkBranch(22, applied: true, suffix: "before-edit")
        try editCardX("448", id: card.id)
        try await checkBranch(23, applied: true, suffix: "edited", manualX: 448)
        history("undo")
        try await checkBranch(24, applied: true, suffix: "edit-undo", redo: "Move")
        panel.undo.performClick(nil)
        try await checkBranch(25, applied: false, suffix: "reply-undo")
        panel.restore.performClick(nil)
        try await checkBranch(26, applied: true, suffix: "restored", redo: "Move")
        history("redo")
        try await checkBranch(27, applied: true, suffix: "manual-redo", manualX: 448)
        history("undo")
        try await checkBranch(28, applied: true, suffix: "manual-undo", redo: "Move")
        panel.undo.performClick(nil)
        try await checkBranch(29, applied: false, suffix: "before-replace")
        try editCardX("320", id: card.id)
        try await checkBranch(30, applied: false, suffix: "replaced", manualX: 320, replaced: true)
        try await client.control("restore")
        history("undo")
        try await checkBranch(31, applied: false, suffix: "replacement-undo", redo: "Move", replaced: true)
      }
    }

    enum AfterStop: String {
      case undo = "stop-second"
      case regenerate = "regenerate-second"
      case editThenRegenerate = "regenerate-manual"
    }
    func stopSecondPreview(_ action: AfterStop) async throws {
      let (card, client, bridge, panel, second, document, child) = try await holdPreview(partial: true)
      defer { client.close() }
      let tab = active
      try await checkTabHistory(tab, document, card, 3, 180, 80, undo: "Move", redo: nil)
      try expect(client.state?.conversation.map(\.state) == ["failed", "streaming"] &&
                 client.state?.conversation.last?.calls.map(\.state) == ["committed", "preview"] &&
                 client.state?.preview?.revision == 3 && client.state?.preview?.intent.id == card.id &&
                 client.state?.preview?.intent.y == 160 && panel.stop.isEnabled && panel.undo.isHidden,
                 "Expected a second preview over the committed move")
      try capture(action.rawValue + "-preview", preview: true, previewX: 240)
      panel.stop.performClick(nil)
      try await wait("stop during second preview") {
        !child.isRunning && panel.status.stringValue == "Stopped" && panel.undo.isEnabled && !client.acting
      }
      func checkStopped(_ firstCall: String, canUndo: Bool) throws {
        try expect(active == tab && chat === panel && bridge.abortsAtClose == nil &&
                   bridge.opens == [second.id] && bridge.aborts == [second.id] &&
                   client.state?.conversation.map(\.state) == ["failed", "stopped"] &&
                   client.state?.conversation.last?.calls.map(\.state) == [firstCall, "discarded"] &&
                   client.state?.preview == nil && client.state?.canUndo == canUndo &&
                   panel.undo.isHidden == !canUndo && panel.again.isEnabled && !panel.again.isHidden &&
                   panel.status.stringValue == "Stopped", "Wrong stopped retry or controls")
      }
      try checkStopped("committed", canUndo: true)
      if action != .undo {
        try await checkTabHistory(tab, document, card, 3, 180, 80, undo: "Move", redo: nil)
        if action == .editThenRegenerate {
          try editCardX("216", id: card.id)
          try await wait("manual move after Stop") {
            state?.revision == 4 && panel.undo.isHidden && client.state?.canUndo == false && !client.acting
          }
          try checkStopped("committed", canUndo: false)
          try await checkTabHistory(tab, document, card, 4, 216, 80, undo: "Move", redo: nil)
          try capture(action.rawValue + "-edit", previewX: 240)
        }
        try await regenerateStoppedReply(card, client, bridge, panel, second, document,
                                         prefix: action.rawValue, manualMove: action == .editThenRegenerate)
        return
      }
      let stoppedTranscript = panel.transcript.string
      try await second.deliver()
      try await wait("second commit at the stopped host") { bridge.observed != nil && !client.acting }
      try expect(bridge.observed?["id"] as? Int == second.id && bridge.observed?["callId"] as? String == "two" &&
                 bridge.observed?["x"] as? Int == 240 && bridge.observed?["revision"] as? Int == 3 &&
                 panel.transcript.string == stoppedTranscript, "Late second commit changed the reply or document")
      try checkStopped("committed", canUndo: true)
      try await checkTabHistory(tab, document, card, 3, 180, 80, undo: "Move", redo: nil)
      try capture("stop-second-late", previewX: 240)
      panel.undo.performClick(nil)
      try await wait("undo the stopped reply") { state?.revision == 4 && panel.undo.isHidden && !client.acting }
      try checkStopped("undone", canUndo: false)
      try await checkTabHistory(tab, document, card, 4, 96, 40, undo: "Move", redo: "Move")
      try capture("stop-second-undo", previewX: 240)
      history("undo")
      try await wait("undo the preceding manual move") { state?.revision == 5 }
      try checkStopped("undone", canUndo: false)
      try await checkTabHistory(tab, document, card, 5, 40, 40, undo: undone.undo, redo: "Move")
      try capture("stop-second-document", previewX: 240)
    }
    try await stopSecondPreview(.undo)
    try await stopSecondPreview(.regenerate)
    try await stopSecondPreview(.editThenRegenerate)

    func pendingRegeneration(_ card: Layer, _ pair: NativeAgent, _ pairBridge: DelayedCompanion,
                             _ panel: AgentChat, _ lookup: DelayedCompanion.Lookup,
                             _ document: Engine, prefix: String,
                             stopped: DelayedCompanion.Lookup? = nil) async throws -> DelayedCompanion.Lookup {
      let tab = active
      let before = children.count
      let previousID = stopped?.id ?? lookup.id
      let prior = stopped == nil ? ["failed", "completed"] : ["failed", "completed", "stopped"]
      panel.again.performClick(nil)
      try await wait("lookup after replacing the second move") {
        pairBridge.lookup?.id != previousID && state?.revision == 8 && !pair.acting &&
          panel.status.stringValue == "Streaming" && !panel.stop.isHidden && panel.stop.isEnabled
      }
      guard let fresh = pairBridge.lookup, fresh.id > previousID else { throw Failure("Missing fresh lookup") }
      func checkWaiting(_ suffix: String) async throws {
        try expect(pairBridge.opens == [lookup.id] && children.count == before && pair.state?.preview == nil &&
                   xField.doubleValue == 96 && pair.state?.conversation.map(\.state) == prior + ["streaming"] &&
                   pair.state?.conversation[1].calls.map(\.state) == ["undone", "undone"] &&
                   pair.state?.conversation.dropFirst(2).allSatisfy { $0.calls.isEmpty } == true &&
                   !panel.transcript.string.contains("1 of 2 changes undone"), "Expected rollback before the fresh stream")
        try await checkTabHistory(tab, document, card, 8, 96, 40, undo: "Move", redo: "Move")
        try capture(prefix + suffix)
      }
      try await checkWaiting(stopped == nil ? "lookup" : "waiting")
      if let stopped {
        let transcript = panel.transcript.string
        try await stopped.reply(["type": "credential", "credential": previous, "witness": true])
        try await wait("stopped lookup receipt during retry") { pairBridge.observed != nil && !pair.acting }
        try expect(pairBridge.observed?["id"] as? Int == stopped.id && pairBridge.observed?["revision"] as? Int == 8 &&
                   pairBridge.aborts == [stopped.id] && panel.transcript.string == transcript &&
                   !panel.stop.isHidden && panel.stop.isEnabled, "Late lookup disturbed the fresh request")
        try await checkWaiting("late")
      }
      return fresh
    }

    func runRegeneration(_ card: Layer, _ pair: NativeAgent, _ pairBridge: DelayedCompanion,
                         _ panel: AgentChat, _ lookup: DelayedCompanion.Lookup,
                         _ document: Engine, _ fresh: DelayedCompanion.Lookup,
                         prefix: String, stopped: DelayedCompanion.Lookup? = nil, holdCommit: Bool = false) async throws {
      let tab = active
      let before = children.count
      let prior = stopped == nil ? ["failed", "completed"] : ["failed", "completed", "stopped"]
      if holdCommit {
        pairBridge.holdCall = "two"
        mode = "hold-retry"
      } else {
        try FileManager.default.removeItem(at: release)
        mode = "gated-second"
      }
      func checkRetry(_ status: String, _ calls: [String]) throws {
        guard let snapshot = pair.state else { throw Failure("Missing regenerated pair") }
        try expect(pairBridge.opens == [lookup.id, fresh.id] && pairBridge.opened?.id == fresh.id &&
                   pairBridge.aborts == (stopped.map { [$0.id] } ?? []) && children.count == before + 1,
                   "Wrong request opened after rollback")
        try expect(snapshot.conversation.map(\.state) == prior + [status] &&
                   snapshot.conversation[1].calls.map(\.state) == ["undone", "undone"] &&
                   (stopped == nil || snapshot.conversation[2].calls.isEmpty) &&
                   snapshot.conversation.last?.calls.map(\.state) == calls &&
                   !panel.transcript.string.contains("1 of 2 changes undone"), "Wrong regenerated pair")
      }
      try await fresh.reply(["type": "credential", "credential": current])
      try await wait("preview after replacing the second move") {
        pair.state?.preview?.intent.x == 340 && !pair.acting && (!holdCommit || pairBridge.held != nil)
      }
      try checkRetry("streaming", ["preview"])
      try expect(pair.state?.preview?.revision == 8 && pair.state?.preview?.intent.id == card.id &&
                 pair.state?.preview?.intent.y == 160 && pairBridge.previewCall == "two",
                 "Wrong preview after rollback")
      try await checkTabHistory(tab, document, card, 8, 96, 40, undo: "Move", redo: "Move")
      try capture(prefix + "preview", preview: true)
      if holdCommit { return }
      try Data().write(to: release)
      try await wait("commit after replacing the second move") {
        state?.revision == 9 && panel.status.stringValue == "Completed" && panel.undo.isEnabled && !pair.acting
      }
      try checkRetry("completed", ["committed"])
      try expect(pair.state?.preview == nil && xField.doubleValue == 340 && !panel.undo.isHidden,
                 "Wrong commit after rollback")
      try await checkTabHistory(tab, document, card, 9, 340, 160, undo: "Move", redo: nil)
      try capture(prefix + "commit")
      panel.undo.performClick(nil)
      try await wait("undo regenerated move") {
        state?.revision == 10 && panel.undo.isHidden && !panel.restore.isHidden && panel.restore.isEnabled && !pair.acting
      }
      try checkRetry("completed", ["undone"])
      try expect(xField.doubleValue == 96, "Wrong inspector after undoing the regenerated move")
      try await checkTabHistory(tab, document, card, 10, 96, 40, undo: "Move", redo: "Move")
      try capture(prefix + "undo")
    }

    enum PartialReplyAction: String {
      case restore = "pair-"
      case replace = "pair-branch-"
      case regenerateAfterReplacement = "pair-retry-"
      case stopRegeneration = "pair-stop-"
      case regenerateAfterStop = "pair-resend-"
      case stopFreshPreview = "pair-cancel-"
      case deliverBetweenRedos = "pair-between-"
      case deliverAfterRedos = "pair-after-"
      case deliverAfterManualUndo = "pair-post-undo-"
      case deliverAfterBothUndos = "pair-two-undos-"
      case deliverAfterThreeUndos = "pair-three-undos-"
      case deliverAfterCreationUndo = "pair-four-undos-"
      case deliverAfterCreationRedo = "pair-recreated-"
      case deliverAfterFreshEdit = "pair-reedited-"
      case deliverAfterFreshUndo = "pair-reedited-undo-"
    }
    func twoMoveReply(_ action: PartialReplyAction) async throws {
      mode = "pair"
      let prefix = action.rawValue
      let (card, pair, pairBridge, panel, lookup) = try await holdRetry()
      defer { pair.close() }
      let tab = active
      guard let document = engine else { throw Failure("Missing two-move document") }
      try await lookup.reply(["type": "credential", "credential": current])
      let both = ["committed", "committed"]
      let firstOnly = ["committed", "undone"]
      let neither = ["undone", "undone"]
      var cardSelected = true
      func checkPair(_ revision: Int, _ suffix: String, _ calls: [String], _ x: CGFloat?, _ y: CGFloat?,
                     canUndo: Bool, canRestore: Bool, redo: String? = "Move", stopped: Bool = false,
                     discardedID: Int? = nil) async throws {
        var states = stopped ? ["failed", "completed", "stopped"] : ["failed", "completed"]
        var labels = calls
        var opens = [lookup.id]
        if let discardedID {
          states.append("stopped")
          labels.append("discarded")
          opens.append(discardedID)
        }
        let earlier = stopped && calls == firstOnly && x == 180
        try await wait("two moves " + suffix) {
          state?.revision == revision && panel.status.stringValue == (stopped ? "Stopped" : "Completed") && !pair.acting &&
            pair.state?.conversation.map(\.state) == states && pair.state?.conversation[1].calls.map(\.state) == calls &&
            panel.again.isEnabled && panel.undo.isHidden == !(canUndo || earlier) &&
            pair.state?.canUndo == canUndo && pair.state?.canRestore == canRestore
        }
        if let x, let y {
          try await checkTabHistory(tab, document, card, revision, x, y,
                                    undo: x == 40 ? undone.undo : "Move", redo: redo)
        } else {
          let snapshot: Snapshot = try await document.request(["op": "automationSnapshot"])
          for view in [state, snapshot] {
            try expect(view?.revision == revision && view?.rows.isEmpty == true && view?.selection.isEmpty == true &&
                       view?.undo == nil && view?.redo == "Create rectangle", "Wrong empty document after " + suffix)
          }
        }
        // The snapshot request can yield to a refresh that disables chat controls.
        try await wait(prefix + suffix + " controls") { !pair.acting && panel.again.isEnabled }
        if !cardSelected {
          try expect(state?.selection.isEmpty == true && !xField.isEnabled && xField.stringValue.isEmpty,
                     "Expected no selection after " + suffix)
        } else if let x {
          try expect(state?.selection == [card.id] && xField.isEnabled && xField.doubleValue == Double(x),
                     "Wrong selection or inspector X after " + suffix)
        }
        try expect(chat === panel && pairBridge.opens == opens &&
                   panel.stop.isHidden && pair.state?.preview == nil,
                   "Wrong reply state after " + suffix)
        if earlier { try expect(panel.undo.title == "Undo #2", "Wrong earlier Undo after " + suffix) }
        for (button, shown) in [(panel.undo, canUndo || earlier), (panel.restore, canRestore), (panel.again, true)] {
          try expect(button.isHidden == !shown && panel.stops.contains(button) == shown,
                     "Unexpected chat controls after " + suffix)
          if shown {
            let center = NSPoint(x: button.frame.midX, y: button.frame.midY)
            try expect(panel.hitTest(panel.convert(center, to: panel.superview)) === button,
                       "Obstructed " + button.title + " after " + suffix)
          }
        }
        let moves = panel.transcript.string.components(separatedBy: "\n").filter { $0.hasPrefix("Move · ") }
        try expect(moves == labels.map { "Move · " + $0.capitalized }, "Wrong call labels after " + suffix)
        let counts = panel.transcript.string.components(separatedBy: "\n").filter { $0.hasSuffix("changes undone") }
        try expect(counts == (calls == firstOnly ? ["1 of 2 changes undone"] : []), "Wrong partial Undo count after " + suffix)
        if calls == firstOnly {
          try expect(panel.transcript.visibleRect.maxY >= panel.transcript.bounds.maxY - 2,
                     "Partial count scrolled out of view after " + suffix)
        }
        try capture(prefix + suffix, previewX: discardedID == nil ? 240 : 340, scroll: false)
      }
      try await checkPair(4, "committed", both, 240, 160, canUndo: true, canRestore: false, redo: nil)
      history("undo")
      try await checkPair(5, "partial", firstOnly, 180, 80, canUndo: true, canRestore: true)
      if action != .restore {
        try editCardX("320", id: card.id)
        try await checkPair(6, "edited", firstOnly, 320, 80, canUndo: false, canRestore: false, redo: nil)
        history("undo")
        try await checkPair(7, "edit-undo", firstOnly, 180, 80, canUndo: true, canRestore: false)
        if action != .replace {
          let before = children.count
          let fresh = try await pendingRegeneration(card, pair, pairBridge, panel, lookup, document, prefix: prefix)
          if action == .regenerateAfterReplacement {
            try await runRegeneration(card, pair, pairBridge, panel, lookup, document, fresh, prefix: prefix)
            return
          }
          panel.stop.performClick(nil)
          try await wait("abort regenerated lookup") { pairBridge.aborts == [fresh.id] && !pair.acting }
          var discardedID: Int?
          func checkStopped(_ revision: Int, _ suffix: String, _ calls: [String], _ x: CGFloat?, _ y: CGFloat?,
                            redo: String? = "Move") async throws {
            try await checkPair(revision, suffix, calls, x, y, canUndo: false, canRestore: false,
                                redo: redo, stopped: true, discardedID: discardedID)
            try expect(pair.state?.conversation[2].calls.isEmpty == true, "Stopped lookup gained a call")
            if let discardedID {
              try expect(pairBridge.aborts == [fresh.id, discardedID] && children.count == before + 1 &&
                         pair.state?.conversation.last?.calls.map(\.state) == ["discarded"],
                         "Wrong abort, child count or discarded preview")
            } else {
              try expect(pairBridge.aborts == [fresh.id] && children.count == before,
                         "Stopped lookup opened a child or changed the reply")
            }
          }
          func redoFirstAfterStop() async throws {
            history("redo")
            try await checkStopped(9, "first-redo", firstOnly, 180, 80)
          }
          func redoReplacementAfterStop() async throws {
            history("redo")
            try await checkStopped(10, "edit-redo", firstOnly, 320, 80, redo: nil)
          }
          try await checkStopped(8, "stopped", neither, 96, 40)
          if action == .stopRegeneration {
            let transcript = panel.transcript.string
            try await fresh.reply(["type": "credential", "credential": current, "witness": true])
            try await wait("late regenerated lookup receipt") { pairBridge.observed != nil && !pair.acting }
            try expect(pairBridge.observed?["id"] as? Int == fresh.id && pairBridge.observed?["revision"] as? Int == 8 &&
                       panel.transcript.string == transcript, "Wrong late lookup receipt or transcript")
            try await checkStopped(8, "late", neither, 96, 40)
            try await redoFirstAfterStop()
            try await redoReplacementAfterStop()
          } else {
            let retry = try await pendingRegeneration(card, pair, pairBridge, panel, lookup, document,
                                                      prefix: prefix, stopped: fresh)
            try await runRegeneration(card, pair, pairBridge, panel, lookup, document, retry,
                                      prefix: prefix, stopped: fresh, holdCommit: action != .regenerateAfterStop)
            if action == .regenerateAfterStop { return }
            guard let held = pairBridge.held, held.id == retry.id, let child = children.last, child.isRunning,
                  panel.stop.isEnabled, !panel.stop.isHidden else { throw Failure("Missing fresh commit or Stop") }
            panel.stop.performClick(nil)
            try await wait("abort fresh preview") {
              pairBridge.aborts == [fresh.id, retry.id] && !child.isRunning && !pair.acting
            }
            discardedID = retry.id
            try await checkStopped(8, "cancelled", neither, 96, 40)
            func deliver(_ revision: Int, _ calls: [String], _ x: CGFloat?, _ y: CGFloat?, redo: String? = "Move") async throws {
              let transcript = panel.transcript.string
              pairBridge.observed = nil
              try await held.deliver()
              try await wait("fresh commit after abort") { pairBridge.observed != nil && !pair.acting }
              let receipt = pairBridge.observed
              try expect(receipt?["id"] as? Int == retry.id && receipt?["callId"] as? String == "two" &&
                         receipt?["x"] as? Int == 340 && receipt?["revision"] as? Int == revision &&
                         panel.transcript.string == transcript, "Wrong held commit receipt or transcript")
              try await checkStopped(revision, "delivered", calls, x, y, redo: redo)
            }
            if action == .stopFreshPreview { try await deliver(8, neither, 96, 40) }
            try await redoFirstAfterStop()
            if action == .deliverBetweenRedos { try await deliver(9, firstOnly, 180, 80) }
            try await redoReplacementAfterStop()
            if action == .deliverAfterRedos {
              try await deliver(10, firstOnly, 320, 80, redo: nil)
            }
            let editRecreatedCard = action == .deliverAfterFreshEdit || action == .deliverAfterFreshUndo
            let undoCreation = action == .deliverAfterCreationUndo || action == .deliverAfterCreationRedo || editRecreatedCard
            let undoFirstReply = action == .deliverAfterBothUndos || action == .deliverAfterThreeUndos || undoCreation
            if action == .deliverAfterRedos || action == .deliverAfterManualUndo || undoFirstReply {
              history("undo")
              try await checkStopped(11, "manual-undo", firstOnly, 180, 80)
            }
            if action == .deliverAfterManualUndo {
              try await deliver(11, firstOnly, 180, 80)
              history("redo")
              try await checkStopped(12, "manual-redo", firstOnly, 320, 80, redo: nil)
            }
            if undoFirstReply {
              history("undo")
              try await checkStopped(12, "first-undo", neither, 96, 40)
              var revision = 12
              if action == .deliverAfterBothUndos {
                try await deliver(12, neither, 96, 40)
              } else {
                history("undo")
                try await checkStopped(13, "initial-undo", neither, 40, 40)
                revision = 13
                if undoCreation {
                  history("undo")
                  cardSelected = false
                  try await checkStopped(14, "creation-undo", neither, nil, nil, redo: "Create rectangle")
                  if action == .deliverAfterCreationUndo {
                    try await deliver(14, neither, nil, nil, redo: "Create rectangle")
                  }
                  history("redo")
                  revision = 15
                  try await checkStopped(revision, "creation-redo", neither, 40, 40)
                  if editRecreatedCard {
                    selectLayers("selectAll")
                    try await wait("reselect recreated card") {
                      state?.selection == [card.id] && xField.isEnabled && xField.doubleValue == 40
                    }
                    cardSelected = true
                    try editCardX("224", id: card.id)
                    try await checkStopped(16, "fresh", neither, 224, 40, redo: nil)
                    if action == .deliverAfterFreshEdit { try await deliver(16, neither, 224, 40, redo: nil) }
                    history("undo")
                    try await checkStopped(17, "fresh-undo", neither, 40, 40)
                    if action == .deliverAfterFreshUndo { try await deliver(17, neither, 40, 40) }
                    history("redo")
                    try await checkStopped(18, "fresh-redo", neither, 224, 40, redo: nil)
                    return
                  }
                }
                if action != .deliverAfterCreationUndo { try await deliver(revision, neither, 40, 40) }
                history("redo")
                revision += 1
                try await checkStopped(revision, "initial-redo", neither, 96, 40)
              }
              history("redo")
              try await checkStopped(revision + 1, "reply-redo", firstOnly, 180, 80)
              history("redo")
              try await checkStopped(revision + 2, "manual-redo", firstOnly, 320, 80, redo: nil)
            }
          }
          return
        }
        panel.undo.performClick(nil)
        try await checkPair(8, "reply-undo", neither, 96, 40, canUndo: false, canRestore: false)
        history("redo")
        try await checkPair(9, "first-redo", firstOnly, 180, 80, canUndo: true, canRestore: false)
        history("redo")
        try await checkPair(10, "edit-redo", firstOnly, 320, 80, canUndo: false, canRestore: false, redo: nil)
        return
      }
      panel.restore.performClick(nil)
      try await checkPair(6, "restored", both, 240, 160, canUndo: true, canRestore: false, redo: nil)
      panel.undo.performClick(nil)
      try await checkPair(8, "undone", neither, 96, 40, canUndo: false, canRestore: true)
      history("redo")
      try await checkPair(9, "partial-redo", firstOnly, 180, 80, canUndo: true, canRestore: true)
      panel.undo.performClick(nil)
      try await checkPair(10, "remaining", neither, 96, 40, canUndo: false, canRestore: true)
      history("undo")
      try await checkPair(11, "manual", neither, 40, 40, canUndo: false, canRestore: false)
    }
    try await twoMoveReply(.restore)
    try await twoMoveReply(.replace)
    try await twoMoveReply(.regenerateAfterReplacement)
    try await twoMoveReply(.stopRegeneration)
    try await twoMoveReply(.regenerateAfterStop)
    try await twoMoveReply(.stopFreshPreview)
    try await twoMoveReply(.deliverBetweenRedos)
    try await twoMoveReply(.deliverAfterRedos)
    try await twoMoveReply(.deliverAfterManualUndo)
    try await twoMoveReply(.deliverAfterBothUndos)
    try await twoMoveReply(.deliverAfterThreeUndos)
    try await twoMoveReply(.deliverAfterCreationUndo)
    try await twoMoveReply(.deliverAfterCreationRedo)
    try await twoMoveReply(.deliverAfterFreshEdit)
    try await twoMoveReply(.deliverAfterFreshUndo)

    func verifyEarlierReplies() async throws {
      newDesign()
      try await wait("earlier reply document") { state?.revision == 0 }
      apply(["kind": "create", "name": "Card", "x": 40, "y": 40, "width": 160, "height": 100])
      try await wait("earlier reply card") { state?.revision == 1 }
      guard let layer = state?.rows.first, let owner = self.agent(in: active) else { throw Failure("Missing host") }
      let provider = ReplayCompanion()
      try await owner.attach(provider)
      try await wait("earlier reply chat") { chat?.status.stringValue == "Ready" }
      guard let controls = chat else { throw Failure("Missing earlier reply controls") }
      for (index, position) in [180, 320, nil].enumerated() {
        try await owner.control("send", prompt: "Move card")
        let respond = try await provider.open()
        if let position {
          let intent: [String: Any] = ["kind": "move", "id": layer.id, "x": position, "y": 40]
          try await respond(["type": "event", "event": ["type": "commit", "callId": "one", "intent": intent] as [String: Any]])
        } else {
          try await respond(["type": "event", "event": ["type": "text", "text": "No changes"]])
        }
        try await respond(["type": "done"])
        try await wait("reply \(index + 1)") {
          owner.state?.conversation.count == index + 1 && owner.state?.conversation.last?.state == "completed" && !owner.acting
        }
      }
      func earlier(_ revision: Int, _ x: CGFloat, _ undo: String?, _ restore: String?, _ calls: [String]) async throws {
        try await wait("earlier reply revision \(revision)") {
          state?.revision == revision && state?.rows.first?.id == layer.id && state?.rows.first?.x == x &&
            xField.doubleValue == Double(x) && !owner.acting && controls.again.isEnabled &&
            (controls.undo.isHidden ? nil : controls.undo.title) == undo &&
            (controls.restore.isHidden ? nil : controls.restore.title) == restore
        }
        try expect(owner.state?.conversation.flatMap { $0.calls.map(\.state) } == calls &&
                   controls.transcript.string.contains("#3  Move card\nNo changes") &&
                   controls.transcript.string.contains("#1  Move card") && provider.requests.isEmpty,
                   "Earlier reply changed the transcript or contacted the provider")
      }
      try await earlier(3, 320, "Undo #2", nil, ["committed", "committed"])
      controls.undo.performClick(nil)
      try await earlier(4, 180, "Undo #1", "Restore #2", ["committed", "undone"])
      try expect(controls.stops.contains(controls.undo) && controls.stops.contains(controls.restore) &&
                 !controls.undo.frame.intersects(controls.restore.frame), "Earlier reply actions inaccessible")
      try capture("earlier-split")
      controls.undo.performClick(nil)
      try await earlier(5, 40, nil, "Restore #1", ["undone", "undone"])
      try capture("earlier-undone")
      controls.restore.performClick(nil)
      try await earlier(6, 180, "Undo #1", "Restore #2", ["committed", "undone"])
      controls.restore.performClick(nil)
      try await earlier(7, 320, "Undo #2", nil, ["committed", "committed"])
      try capture("earlier-restored")
    }
    try await verifyEarlierReplies()

    func verifyHistoryContext(edit: Bool = false) async throws {
      newDesign()
      try await wait("context document") { state?.revision == 0 }
      apply(["kind": "create", "name": "Card", "x": 40, "y": 40, "width": 160, "height": 100])
      try await wait("context card") { state?.revision == 1 }
      guard let card = state?.rows.first, let owner = self.agent(in: active) else { throw Failure("Missing context host") }
      let provider = ProcessCompanion { makeChild(card.id) }
      defer { provider.close() }
      try await owner.attach(provider)
      try await wait("context chat") { chat?.status.stringValue == "Ready" }
      guard let panel = chat else { throw Failure("Missing context chat") }
      func ask(_ stage: String, _ count: Int, _ revision: Int, _ x: CGFloat) async throws {
        mode = "context-" + stage
        try await owner.control("send", prompt: "Move card")
        try await wait(mode) {
          state?.revision == revision && state?.rows.first?.id == card.id && xField.doubleValue == Double(x) &&
            owner.state?.conversation.count == count && panel.status.stringValue == "Completed" &&
            !owner.acting && panel.again.isEnabled
        }
        try expect(owner.state?.conversation.allSatisfy { $0.prompt == "Move card" } == true &&
                   !panel.transcript.string.contains("Document changes since"), "Context leaked into chat")
      }
      try await ask("first", 1, 2, 180)
      panel.undo.performClick(nil)
      try await wait("context Undo") { state?.revision == 3 && panel.restore.isEnabled && !panel.restore.isHidden }
      try await ask("undo", 2, 3, 40)
      if edit {
        panel.input.insertText("Keep draft", replacementRange: .init(location: 0, length: 0))
        try expect(panel.stops.contains(panel.edit) && !panel.edit.frame.intersects(panel.restore.frame),
                   "Edit message is inaccessible")
        panel.edit.performClick(nil)
        try expect(window.firstResponder === panel.input && panel.input.accessibilityLabel() == "Edit message" &&
                   panel.input.string == "Move card" && panel.send.title == "Resend", "Missing prompt editor")
        panel.input.selectAll(nil)
        panel.input.insertText(" ", replacementRange: panel.input.selectedRange())
        try expect(!panel.send.isEnabled, "Blank resend enabled")
        press(53)
        try expect(panel.input.string == "Keep draft" && panel.send.title == "Send", "Cancel lost the draft")
        func resend(_ stage: String, _ message: String, _ revision: Int, _ x: Int) async throws {
          let previous = owner.state?.conversation.last
          panel.edit.performClick(nil)
          try expect(panel.input.string == previous?.prompt && !panel.again.isEnabled, "Wrong prompt for editing")
          if stage == "manual" {
            panel.input.insertText(" left", replacementRange: .init(location: panel.input.string.utf16.count, length: 0))
            try expect(!panel.send.isEnabled && panel.status.stringValue == "Replace [redacted]",
                       "Resend accepted a redacted placeholder")
          }
          panel.input.selectAll(nil)
          panel.input.insertText(message, replacementRange: panel.input.selectedRange())
          if stage == "first" { try capture("edit-message") }
          mode = "edit-" + stage
          panel.send.performClick(nil)
          try await wait(mode) {
            state?.revision == revision && xField.doubleValue == Double(x) && panel.again.isEnabled &&
              owner.state?.conversation.last?.state == "completed" && !owner.acting
          }
          let visible = stage == "again" ? "Move [redacted]" : message
          try expect(owner.state?.conversation.map(\.prompt) == ["Move card", visible] &&
                     owner.state?.conversation.last?.id != previous?.id && panel.input.string == "Keep draft" &&
                     !panel.transcript.string.contains("Document changes since"), "Wrong replacement or draft")
        }
        try await resend("first", "Move farther", 4, 224)
        try await resend("again", "Move token-blue", 6, 320)
        try capture("edit-replaced")
        panel.undo.performClick(nil)
        try await wait("replacement Undo") { state?.revision == 7 && xField.doubleValue == 40 && panel.restore.isEnabled }
        panel.restore.performClick(nil)
        try await wait("replacement Restore") { state?.revision == 8 && xField.doubleValue == 320 && panel.edit.isEnabled }
        try editCardX("96", id: card.id)
        try await wait("manual edit before resend") { state?.revision == 9 && panel.undo.isHidden && panel.edit.isEnabled }
        try await resend("manual", "Move back", 10, 288)
        panel.undo.performClick(nil)
        try await wait("manual move preserved") { state?.revision == 11 && xField.doubleValue == 96 && panel.undo.isHidden }
        try capture("edit-manual")
        return
      }
      try await ask("read", 3, 3, 40)
      try expect(panel.restore.title == "Restore #1", "Wrong reply to restore after reporting Undo")
      try capture("context-undo")
      panel.restore.performClick(nil)
      try await wait("context Restore") { state?.revision == 4 && xField.doubleValue == 180 && panel.again.isEnabled }
      try await ask("redo", 4, 5, 224)
      try capture("context-move")
      panel.undo.performClick(nil)
      try await wait("follow-up Undo") { state?.revision == 6 && xField.doubleValue == 180 && panel.undo.title == "Undo #1" }
    }
    try await verifyHistoryContext()
    try await verifyHistoryContext(edit: true)

    func verifyResize(_ scenario: String) async throws {
      newDesign()
      try await wait("resize document") { state?.revision == 0 }
      apply(["kind": "create", "name": "Card", "x": 40, "y": 40, "width": 120, "height": 80])
      try await wait("resize card") { state?.revision == 1 }
      guard let card = state?.rows.first, let owner = self.agent(in: active) else { throw Failure("Missing resize host") }
      mode = scenario
      let provider = ProcessCompanion { makeChild(card.id) }
      defer { provider.close() }
      try await owner.attach(provider)
      try await wait("resize chat") { chat?.status.stringValue == "Ready" }
      guard let panel = chat else { throw Failure("Missing resize chat") }
      func matches(_ revision: Int, _ x: CGFloat, _ width: CGFloat, _ height: CGFloat, y: CGFloat = 40) -> Bool {
        guard let row = state?.rows.first else { return false }
        return state?.revision == revision && row.id == card.id && row.x == x && row.y == y &&
          row.width == width && row.height == height && !owner.acting
      }
      if scenario == "opacity" {
        func cardPixel() throws -> [CGFloat] {
          let point = project(CGRect(x: 100, y: 80, width: 0, height: 0)).origin
          guard let image = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("Missing board") }
          cacheDisplay(in: bounds, to: image)
          let x = Int((point.x * CGFloat(image.pixelsWide) / bounds.width).rounded())
          let y = Int((point.y * CGFloat(image.pixelsHigh) / bounds.height).rounded())
          guard let color = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else {
            throw Failure("Missing opacity sample")
          }
          return [color.redComponent, color.greenComponent, color.blueComponent, color.alphaComponent]
        }
        func difference(_ sample: [CGFloat], _ other: [CGFloat]) -> CGFloat {
          zip(sample, other).map { abs($0.0 - $0.1) }.max() ?? 0
        }
        let opaque = try cardPixel()
        try await owner.control("send", prompt: "Fade the card")
        try await wait("opacity preview") {
          matches(1, 40, 120, 80) && panel.transcript.string.contains("Preview opacity: 0.5")
        }
        try capture("opacity-preview", preview: true, previewX: 40, previewY: 40)
        let preview = try cardPixel()
        try expect(difference(preview, opaque) < 2.0 / 255, "Opacity preview changed the card")
        try Data().write(to: URL(fileURLWithPath: "opacity.ready"))
        try await wait("opacity commit") {
          matches(2, 40, 120, 80) && panel.status.stringValue == "Completed" && !panel.undo.isHidden
        }
        try expect(owner.state?.conversation.last?.calls.map(\.state) == ["committed"] &&
                   panel.transcript.string.contains("Update node · Committed"), "Wrong opacity receipt")
        try capture("opacity-commit", previewX: 40, previewY: 40)
        let faded = try cardPixel()
        try expect(difference(faded, opaque) > 8.0 / 255, "Opacity commit did not change the card")
        panel.undo.performClick(nil)
        try await wait("undo opacity") { matches(3, 40, 120, 80) && !panel.restore.isHidden }
        try capture("opacity-undo", previewX: 40, previewY: 40)
        let undone = try cardPixel()
        try expect(difference(undone, opaque) < 2.0 / 255, "Undo did not restore opaque pixels")
        panel.restore.performClick(nil)
        try await wait("restore opacity") { matches(4, 40, 120, 80) && !panel.undo.isHidden }
        try capture("opacity-restore", previewX: 40, previewY: 40)
        let restored = try cardPixel()
        try expect(difference(restored, faded) < 2.0 / 255, "Restore did not restore faded pixels")
        return
      }
      if scenario == "combined" {
        try await owner.control("send", prompt: "Move and resize the card")
        try await wait("combined preview") {
          matches(1, 40, 120, 80) && panel.transcript.string.contains("Preview 200 × 60 at X 96, Y 120")
        }
        try capture("combined-preview", preview: true, previewX: 96, previewY: 180)
        try Data().write(to: URL(fileURLWithPath: "combined.ready"))
        try await wait("combined commit") {
          matches(2, 96, 200, 60, y: 120) && panel.status.stringValue == "Completed" && !panel.undo.isHidden
        }
        try expect(owner.state?.conversation.last?.calls.map(\.state) == ["committed"] &&
                   panel.transcript.string.contains("Update node · Committed"), "Wrong update receipt")
        try capture("combined-commit", previewX: 96, previewY: 180)
        panel.undo.performClick(nil)
        try await wait("undo combined change") { matches(3, 40, 120, 80) && !panel.restore.isHidden }
        try capture("combined-undo")
        panel.restore.performClick(nil)
        try await wait("restore combined change") { matches(4, 96, 200, 60, y: 120) && !panel.undo.isHidden }
        try capture("combined-restore")
        return
      }
      if scenario == "dimensions" {
        try await owner.control("send", prompt: "Set width to 200, then height to 60")
        try await wait("width preview") {
          matches(1, 40, 120, 80) && panel.transcript.string.contains("Preview 200 × 80")
        }
        try capture("width-preview", preview: true, previewX: 80, previewY: 120)
        try Data().write(to: URL(fileURLWithPath: "width.ready"))
        try await wait("height preview after width commit") {
          matches(2, 40, 200, 80) && panel.transcript.string.contains("Preview 200 × 60")
        }
        try capture("height-preview", preview: true, previewX: 80, previewY: 100)
        try Data().write(to: URL(fileURLWithPath: "height.ready"))
        try await wait("both dimensions committed") {
          matches(3, 40, 200, 60) && panel.status.stringValue == "Completed" && !panel.undo.isHidden
        }
        try expect(owner.state?.conversation.last?.calls.map(\.state) == ["committed", "committed"],
                   "Expected one commit per dimension")
        try capture("dimensions-commit", previewX: 80, previewY: 100)
        panel.undo.performClick(nil)
        try await wait("undo both dimensions") { matches(5, 40, 120, 80) && !panel.restore.isHidden }
        try capture("dimensions-undo")
        panel.restore.performClick(nil)
        try await wait("restore both dimensions") { matches(7, 40, 200, 60) && !panel.undo.isHidden }
        try capture("dimensions-restore")
        return
      }
      try await owner.control("send", prompt: "Wider")
      try await wait("resize preview") {
        matches(1, 40, 120, 80) && panel.transcript.string.contains("Preview 200 × 60")
      }
      // The proposed bottom edge crosses the old card and extends past it.
      try capture("resize-preview", preview: true, previewX: 80, previewY: 100)
      try Data().write(to: URL(fileURLWithPath: "resize.ready"))
      try await wait("resize commit") {
        matches(2, 40, 200, 60) && panel.status.stringValue == "Completed" && !panel.undo.isHidden
      }
      try expect(owner.state?.conversation.last?.calls.map(\.state) == ["committed"] &&
                 panel.transcript.string.contains("Resize · Committed"), "Wrong resize receipt")
      try capture("resize-commit", previewX: 80, previewY: 100)
      try editCardX("96", id: card.id)
      try await wait("manual edit over resize") { matches(3, 96, 200, 60) && panel.undo.isHidden }
      history("undo")
      try await wait("manual Undo over resize") { matches(4, 40, 200, 60) && !panel.undo.isHidden }
      panel.undo.performClick(nil)
      try await wait("resize Undo") { matches(5, 40, 120, 80) && !panel.restore.isHidden }
      try capture("resize-undo")
      panel.restore.performClick(nil)
      try await wait("resize Restore") { matches(6, 40, 200, 60) && !panel.undo.isHidden }
      history("redo")
      try await wait("manual Redo over resize") { matches(7, 96, 200, 60) && panel.undo.isHidden }
      try capture("resize-redo")
    }
    try await verifyResize("resize")
    try await verifyResize("dimensions")
    try await verifyResize("combined")
    try await verifyResize("opacity")

    func verifyAxes() async throws {
      let previous = active
      open(URL(fileURLWithPath: "axes.fig"))
      try await wait("nested document") { active != previous && state?.revision == 0 }
      guard let child = state?.rows.first?.parts?.first, let owner = self.agent(in: active) else {
        throw Failure("Missing nested frame or host")
      }
      mode = "axes"
      let provider = ProcessCompanion { makeChild(child.id) }
      defer { provider.close() }
      try await owner.attach(provider)
      try await wait("nested chat") { chat?.status.stringValue == "Ready" }
      guard let panel = chat else { throw Failure("Missing nested chat") }
      func matches(_ revision: Int, _ x: CGFloat, _ y: CGFloat) -> Bool {
        guard let row = state?.rows.first?.parts?.first else { return false }
        return state?.revision == revision && row.id == child.id && row.x == x && row.y == y &&
          row.width == 120 && row.height == 80 && !owner.acting
      }
      try await owner.control("send", prompt: "Set X to 20, then Y to 40")
      try await wait("nested X preview") {
        matches(0, 90, 90) && panel.transcript.string.contains("Preview at X 20, Y 30") &&
          owner.state?.preview?.bounds?.x == 100 && owner.state?.preview?.bounds?.y == 90
      }
      try capture("x-preview", preview: true, previewX: 100, previewY: 90)
      try Data().write(to: URL(fileURLWithPath: "x.ready"))
      try await wait("nested Y preview") {
        matches(1, 100, 90) && panel.transcript.string.contains("Preview at X 20, Y 40") &&
          owner.state?.preview?.bounds?.x == 100 && owner.state?.preview?.bounds?.y == 100
      }
      try capture("y-preview", preview: true, previewX: 100, previewY: 100)
      try Data().write(to: URL(fileURLWithPath: "y.ready"))
      try await wait("both axes committed") {
        matches(2, 100, 100) && panel.status.stringValue == "Completed" && !panel.undo.isHidden
      }
      try expect(owner.state?.conversation.last?.calls.map(\.state) == ["committed", "committed"],
                 "Expected one commit per axis")
      try capture("axes-commit", previewX: 100, previewY: 100)
      panel.undo.performClick(nil)
      try await wait("undo both axes") { matches(4, 90, 90) && !panel.restore.isHidden }
      try capture("axes-undo")
      panel.restore.performClick(nil)
      try await wait("restore both axes") { matches(6, 100, 100) && !panel.undo.isHidden }
      try capture("axes-restore")
    }
    try await verifyAxes()
  }
}
