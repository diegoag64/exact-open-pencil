import WebKit

struct AgentState: Decodable {
  struct Turn: Decodable {
    struct Call: Decodable {
      let tool, state: String
      let reason: String?
    }
    let page, prompt, text, state: String
    let calls: [Call]
  }
  struct Preview: Decodable {
    struct Move: Decodable {
      let id: String
      let x, y: CGFloat
    }
    struct Bounds: Decodable {
      let x, y, width, height: CGFloat
    }
    let intent: Move
    let bounds: Bounds?
    let revision: Int
  }
  let granted, canUndo: Bool
  let conversation: [Turn]
  let preview: Preview?

  func move(on document: Snapshot) -> Preview? {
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

@MainActor final class NativeAgent {
  weak var web: WKWebView?
  var canEdit: (() -> Bool)?
  private var companion: AgentCompanion?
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

  func control(_ action: String, prompt: String = "") async throws {
    guard let web, companion != nil else { throw Failure("Agent unavailable") }
    _ = try await web.callAsyncJavaScript("await window.agentControl(action, prompt)",
                                         arguments: ["action": action, "prompt": prompt],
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
      companion.receive(body) { [weak self] reply in
        guard let web = self?.web else { return }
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
    companion?.close()
    companion = nil
  }
}
