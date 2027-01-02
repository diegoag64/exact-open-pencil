import WebKit

struct AgentState: Decodable {
  struct Turn: Decodable {
    struct Call: Decodable {
      let tool, state: String
      let reason: String?
    }
    let id, page, prompt, text, state: String
    let promptRedacted: Bool
    let calls: [Call]
  }
  struct Preview: Decodable {
    struct Intent: Decodable {
      let kind, id: String
      let x, y, opacity: CGFloat?
    }
    struct Bounds: Decodable {
      let x, y, width, height: CGFloat
    }
    let intent: Intent
    let bounds: Bounds?
    let revision: Int
  }
  let granted, canUndo, canRestore: Bool
  let undoReplyId, restoreReplyId: String?
  let conversation: [Turn]
  let preview: Preview?

  func preview(on document: Snapshot) -> Preview? {
    guard conversation.last?.page == document.page, preview?.revision == document.revision else { return nil }
    return preview
  }
}

// Only the host supplies a companion. Each reply is bound to its originating
// engine and turn, even if the active tab changes while the companion works.
@MainActor protocol AgentCompanion: AnyObject {
  func receive(_ request: [String: Any], reply: @escaping @MainActor ([String: Any]) async throws -> Void)
  func close()
}

// One offline child per explicit turn. Only the host chooses the program and
// working directory. The child gets the prompt, never a credential or turn ID.
@MainActor final class ProcessCompanion: AgentCompanion {
  private let makeChild: () -> Process
  private var active: (id: Int, child: Process)?
  private var closed = false

  init(makeChild: @escaping () -> Process) {
    self.makeChild = makeChild
  }

  typealias Reply = @MainActor ([String: Any]) async throws -> Void

  func receive(_ request: [String: Any], reply: @escaping Reply) {
    guard !closed, let id = request["id"] as? Int else { return }
    switch request["type"] as? String {
    case "credential":
      Task { try? await reply(["type": "credential"]) }
    case "abort":
      if active?.id == id { stop() }
    case "open":
      guard let prompt = request["prompt"] as? String, active == nil else {
        Task { try? await reply(["type": "error"]) }
        return
      }
      let child = makeChild()
      active = (id, child)
      Task {
        guard active?.child === child else { return }
        let terminal: String
        do {
          try await stream(child, prompt: prompt, reply: reply)
          terminal = "done"
        } catch {
          // Keep process diagnostics and launch paths out of the transcript.
          terminal = "error"
        }
        guard active?.child === child else { return }
        stop()
        try? await reply(["type": terminal])
      }
    default: break
    }
  }

  private func stream(_ child: Process, prompt: String, reply: Reply) async throws {
    let input = Pipe(), output = Pipe()
    child.environment = [:]
    child.standardInput = input
    child.standardOutput = output
    child.standardError = FileHandle.nullDevice
    try child.run()
    let data = try JSONSerialization.data(withJSONObject: ["prompt": prompt]) + Data([10])
    try await write(data, to: input.fileHandleForWriting)

    // Drain complete events in order before reporting an unexpected exit.
    // Bound both the wire bytes and the number of queued WebKit messages.
    var remaining = 1024 * 1024
    var events = 512
    var line = Data()
    let reader = output.fileHandleForReading
    while active?.child === child {
      let chunk = await withCheckedContinuation { continuation in
        DispatchQueue.global().async { continuation.resume(returning: reader.availableData) }
      }
      guard active?.child === child else { return }
      remaining -= chunk.count
      guard !chunk.isEmpty, remaining >= 0 else { throw Failure("Incomplete companion reply") }
      line.append(chunk)
      while let newline = line.firstIndex(of: 10) {
        guard let message = try JSONSerialization.jsonObject(with: line[..<newline]) as? [String: Any]
        else { throw Failure("Invalid companion output") }
        line.removeSubrange(...newline)
        if message["type"] as? String == "done" { return }
        guard events > 0, message["type"] as? String == "event",
              let event = message["event"] as? [String: Any] else { throw Failure("Invalid companion event") }
        events -= 1
        try await reply(["type": "event", "event": event])
        guard active?.child === child else { return }
      }
    }
  }

  private func write(_ data: Data, to handle: FileHandle) async throws {
    // A child can exit before reading, or block on a full pipe.
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      DispatchQueue.global().async {
        defer { try? handle.close() }
        continuation.resume(with: Result {
          guard fcntl(handle.fileDescriptor, F_SETNOSIGPIPE, 1) == 0 else {
            throw Failure("Cannot configure companion input")
          }
          try handle.write(contentsOf: data)
        })
      }
    }
  }

  private func stop() {
    let child = active?.child
    active = nil
    if let child, child.isRunning { child.terminate() }
  }

  func close() {
    closed = true
    stop()
  }
}

@MainActor final class NativeAgent {
  weak var web: WKWebView?
  var canEdit: (() -> Bool)?
  private var companion: AgentCompanion?
  private var activeRequest: Int?
  private(set) var state: AgentState?
  private(set) var chat: AgentChat?
  var changed: (() -> Void)?
  private(set) var acting = false

  func attach(_ companion: AgentCompanion) async throws {
    guard let web, self.companion == nil else { throw Failure("Agent unavailable") }
    self.companion = companion
    do {
      let attached = try await web.callAsyncJavaScript("return await window.attachAgent()",
                                                      in: nil, contentWorld: .page)
      guard attached as? Bool == true, self.companion != nil else { throw Failure("Agent unavailable") }
    } catch {
      self.companion?.close()
      self.companion = nil
      throw error
    }
  }

  func control(_ action: String, prompt: String = "", replyId: String? = nil) async throws {
    guard let web, companion != nil else { throw Failure("Agent unavailable") }
    _ = try await web.callAsyncJavaScript("await window.agentControl(action, prompt, replyId ?? undefined)",
                                         arguments: ["action": action, "prompt": prompt, "replyId": (replyId as Any?) ?? NSNull()],
                                         in: nil, contentWorld: .page)
  }

  func begin() -> Bool {
    acting = companion != nil && canEdit?() == true
    return acting
  }

  func receive(_ message: WKScriptMessage) {
    guard let companion, let body = message.body as? [String: Any] else { return }
    switch message.name {
    case "agentEnd": acting = false
    case "agentState":
      guard let data = try? JSONSerialization.data(withJSONObject: body),
            let snapshot = try? JSONDecoder().decode(AgentState.self, from: data) else { return }
      state = snapshot
      if chat == nil { chat = AgentChat(agent: self) }
      changed?()
    case "agentRequest":
      guard let id = body["id"] as? Int else { return }
      // The lookup and its stream share a single request through the last event.
      if body["type"] as? String == "credential" { activeRequest = id }
      if body["type"] as? String == "abort", activeRequest == id { activeRequest = nil }
      companion.receive(body) { [weak self] reply in
        guard let web = self?.web else { return }
        if self?.activeRequest == id, let type = reply["type"] as? String, type == "done" || type == "error" {
          self?.activeRequest = nil
        }
        _ = try await web.callAsyncJavaScript("window.agentReply(id, reply)",
                                             arguments: ["id": id, "reply": reply],
                                             in: nil, contentWorld: .page)
      }
    default: break
    }
  }

  func close() {
    if companion != nil { web?.evaluateJavaScript("window.closeAgent?.()", completionHandler: nil) }
    web = nil
    chat?.removeFromSuperview()
    chat = nil
    state = nil
    acting = false
    // WebKit's queued abort cannot reach the companion after teardown.
    if let id = activeRequest {
      activeRequest = nil
      companion?.receive(["id": id, "type": "abort"]) { _ in }
    }
    companion?.close()
    companion = nil
  }
}
