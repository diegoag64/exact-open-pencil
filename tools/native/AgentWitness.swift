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

  func open(revision: Int = 0) async throws -> Reply {
    let request = try await next("credential")
    let synthetic = "offline fixture \(revision)"
    try await request.reply(["type": "credential", "credential": synthetic])
    let turn = try await next("open")
    guard turn.message["credential"] as? String == synthetic,
          turn.message["credentialRevision"] as? Int == revision,
          turn.message["prompt"] as? String == "Move card",
          turn.message["id"] as? Int == request.message["id"] as? Int else {
      throw Failure("Wrong companion turn")
    }
    return turn.reply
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
    func capture(_ name: String) throws {
      guard let content = window?.contentView,
            let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
        throw Failure("Missing native view")
      }
      content.layoutSubtreeIfNeeded()
      content.cacheDisplay(in: content.bounds, to: bitmap)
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
    let companion = ReplayCompanion()
    try await host.attach(companion)
    func move(_ type: String, _ call: String, _ x: Int) -> [String: Any] {
      let intent: [String: Any] = ["kind": "move", "id": card.id, "x": x, "y": 160]
      return ["type": "event", "event": ["type": type, "callId": call, "intent": intent] as [String: Any]]
    }
    func last() -> [String: Any]? { (host.state?["conversation"] as? [[String: Any]])?.last }
    func calls() -> [String] {
      (last()?["calls"] as? [[String: Any]])?.compactMap { $0["state"] as? String } ?? []
    }
    func positioned(_ snapshot: Snapshot?, _ revision: Int, _ x: CGFloat) -> Bool {
      snapshot?.revision == revision && snapshot?.rows.first?.id == card.id && snapshot?.rows.first?.x == x
    }

    try await host.control("send", prompt: "Move card")
    let first = try await companion.open()
    try await first(move("preview", "one", 340))
    try await wait("speculative move") { calls() == ["preview"] && !host.acting }
    let preview = host.state?["preview"] as? [String: Any]
    try expect((preview?["intent"] as? [String: Any])?["x"] as? Int == 340 &&
               positioned(state, 1, 40), "Preview leaked into document")
    try capture("before")

    newDesign()
    try await wait("second document") { active != a && state?.revision == 0 }
    let b = active
    try await first(move("commit", "one", 340))
    try await first(move("commit", "one", 340))
    try await first(move("preview", "two", 500))
    try await wait("parked card refresh") {
      positioned(tabs[a]?.state, 2, 340) && calls() == ["committed", "preview"]
    }
    try expect(state?.revision == 0 && state?.rows.isEmpty == true, "Move crossed tabs")
    try await host.control("stop")
    _ = try await companion.next("abort")
    try await wait("Stop") { last()?["state"] as? String == "stopped" && calls() == ["committed", "discarded"] }
    activate(a)
    // The Exact tab strip consumes emitSelected on the next render.
    try await Task.sleep(for: .milliseconds(150))
    try expect(positioned(state, 2, 340), "Stopped reply lost committed move")
    try capture("moved")

    try await host.control("rotateCredential")
    try await host.control("regenerate")
    let retry = try await companion.open(revision: 1)
    try await wait("regeneration undo") { positioned(state, 3, 40) }
    try await first(move("commit", "two", 500))
    for text in ["offline ", "fixture 1"] {
      try await retry(["type": "event", "event": ["type": "text", "text": text]])
    }
    try await retry(move("commit", "one", 340))
    try await retry(["type": "done"])
    try await wait("regenerated reply") {
      positioned(state, 4, 340) && last()?["state"] as? String == "completed"
    }
    try expect(last()?["text"] as? String == "[redacted]" && calls() == ["committed"] &&
               host.state?["canUndo"] as? Bool == true, "Wrong redaction or history")
    try await host.control("undo")
    try await wait("reply undo") { positioned(state, 5, 40) && calls() == ["undone"] }
    try capture("undone")

    try await host.control("send", prompt: "Move card")
    let failed = try await companion.open(revision: 1)
    try await failed(["type": "event", "event": ["type": "commit", "callId": "delete",
                                                  "intent": ["kind": "delete", "id": card.id]] as [String: Any]])
    try await failed(move("preview", "one", 400))
    try await failed(["type": "error"])
    try await wait("companion failure") {
      last()?["state"] as? String == "failed" && calls() == ["refused", "discarded"]
    }
    try await host.control("send", prompt: "Move card")
    let final = try await companion.open(revision: 1)
    try await wait("idle turn") { !host.acting && last()?["state"] as? String == "streaming" }
    closeTab { _ in }
    try expect(pendingClose?.id == a, "No close prompt")
    try await final(move("commit", "blocked", 480))
    try await wait("pending close refusal") { calls() == ["refused"] }
    resolveClose("cancel")
    try await final(move("preview", "later", 500))
    try await wait("last preview") { calls() == ["refused", "preview"] }
    try await host.control("revoke")
    _ = try await companion.next("abort")
    try await final(move("commit", "later", 500))
    try await host.control("send", prompt: "Move card")
    try await wait("revocation") { last()?["state"] as? String == "revoked" && !host.acting }
    try expect(host.state?["granted"] as? Bool == false && companion.requests.isEmpty, "Reused revoked grant")

    guard let other = agent(in: b) else { throw Failure("Missing second agent") }
    let parked = ReplayCompanion()
    try await other.attach(parked)
    try await other.control("send", prompt: "Move card")
    let late = try await parked.open()
    try await wait("parked stream") { !other.acting }
    closeInactive(b)
    try await late(move("commit", "late", 600))
    guard let engine else { throw Failure("Missing original engine") }
    let live: Snapshot = try await engine.request(["op": "automationSnapshot"])
    try expect(parked.closed && other.state == nil && agent(in: b) == nil &&
               positioned(state, 5, 40) && positioned(live, 5, 40), "Late reply survived tab close")
  }
}
