import AppKit

extension AgentState.Preview {
  // The board already clips and pans this pane. Nested coordinates are
  // parent-local, so use the absolute bounds supplied by the engine.
  func draw(rows: [Layer], origin: CGPoint, scale: CGFloat) {
    guard let context = NSGraphicsContext.current?.cgContext else { return }
    context.saveGState()
    defer { context.restoreGState() }
    context.translateBy(x: origin.x, y: origin.y)
    context.scaleBy(x: scale, y: scale)
    let rect: CGRect
    if let bounds {
      rect = CGRect(x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height)
    } else {
      guard let row = rows.first(where: { $0.id == intent.id }) else { return }
      context.concatenate(row.transform(at: CGPoint(x: intent.x ?? row.x, y: intent.y ?? row.y)))
      rect = row.localBox
    }
    let purple = NSColor(srgbRed: 124 / 255, green: 58 / 255, blue: 237 / 255, alpha: 1)
    if intent.opacity == nil {
      context.setFillColor(purple.withAlphaComponent(0.125).cgColor)
      context.fill(rect)
    }
    context.setStrokeColor(purple.cgColor)
    context.setLineDash(phase: 0, lengths: [6 / scale, 4 / scale])
    context.stroke(rect, width: 2 / scale)
  }
}

// Kept with the engine while a tab is parked. Only the active inspector mounts it.
final class AgentChat: NSView, NSTextViewDelegate {
  final class Transcript: NSTextView {
    weak var chat: AgentChat?
    override func keyDown(with event: NSEvent) {
      if chat?.board?.traverseStops(event, from: self) != true { super.keyDown(with: event) }
    }
  }

  final class Composer: NSTextView {
    weak var chat: AgentChat?
    private let edits = UndoManager()
    override var undoManager: UndoManager? { edits }

    override func keyDown(with event: NSEvent) {
      if hasMarkedText() { return super.keyDown(with: event) }
      if chat?.board?.traverseStops(event, from: self) == true { return }
      switch event.keyCode {
      case 36, 76:
        if event.modifierFlags.contains(.shift) { insertNewline(nil) }
        else if !event.isARepeat { chat?.submit() }
      case 53 where chat?.stop.isHidden == false:
        chat?.stop.performClick(nil)
      case 53 where chat?.editing != nil:
        chat?.edit.performClick(nil)
      default: super.keyDown(with: event)
      }
    }
  }

  final class Button: NSButton {
    weak var chat: AgentChat?
    var replyId: String?
    override var acceptsFirstResponder: Bool { true }
    override func keyDown(with event: NSEvent) {
      if chat?.board?.traverseStops(event, from: self) != true { super.keyDown(with: event) }
    }
  }

  weak var board: Board?
  private weak var agent: NativeAgent?
  private let heading = NSTextField(labelWithString: "Chat")
  let status = NSTextField(labelWithString: "")
  private let history = Transcript.scrollableTextView()
  lazy var transcript = history.documentView as! Transcript
  private let editor = NSScrollView()
  private let draft = Composer()
  private let replacement = Composer()
  private var editing: String?
  var input: Composer { editing == nil ? draft : replacement }
  let send = Button(title: "Send", target: nil, action: nil)
  let stop = Button(title: "Stop", target: nil, action: nil)
  let revoke = Button(title: "Revoke access", target: nil, action: nil)
  let undo = Button(title: "Undo reply", target: nil, action: nil)
  let restore = Button(title: "Restore reply", target: nil, action: nil)
  let again = Button(title: "Regenerate", target: nil, action: nil)
  let edit = Button(title: "Edit message", target: nil, action: nil)
  private var pending = false
  private var failed = false
  override var isFlipped: Bool { true }

  var stops: [NSView] {
    var views: [NSView] = [transcript]
    if input.isEditable { views.append(input) }
    for button in [send, stop, undo, restore, edit, again, revoke] where !button.isHidden && button.isEnabled {
      views.append(button)
    }
    return views
  }

  init(agent: NativeAgent) {
    self.agent = agent
    super.init(frame: CGRect(x: 0, y: 0, width: 172, height: 276))
    setAccessibilityElement(true)
    setAccessibilityRole(.group)
    setAccessibilityLabel("Chat")
    heading.font = .boldSystemFont(ofSize: 13)
    status.font = .systemFont(ofSize: 11, weight: .medium)
    status.textColor = .secondaryLabelColor
    status.alignment = .right
    heading.frame = CGRect(x: 0, y: 0, width: 42, height: 20)
    status.frame = CGRect(x: 42, y: 2, width: 130, height: 18)
    history.frame = CGRect(x: 0, y: 24, width: 172, height: 100)
    history.drawsBackground = false
    transcript.chat = self
    transcript.drawsBackground = false
    transcript.isEditable = false
    transcript.setAccessibilityLabel("Recent replies")
    editor.frame = CGRect(x: 0, y: 184, width: 172, height: 52)
    editor.borderType = .bezelBorder
    editor.hasVerticalScroller = true
    editor.autohidesScrollers = true
    for field in [draft, replacement] {
      field.chat = self
      field.isRichText = false
      field.allowsUndo = true
      field.font = .systemFont(ofSize: 13)
      field.textContainerInset = NSSize(width: 2, height: 5)
      field.autoresizingMask = [.width]
      field.frame.size = editor.contentSize
      field.delegate = self
    }
    draft.setAccessibilityLabel("Message")
    replacement.setAccessibilityLabel("Edit message")
    editor.documentView = input
    for view in [heading, status, history, editor] as [NSView] { addSubview(view) }
    for button in [send, stop, revoke, undo, restore, again, edit] {
      button.chat = self
      button.controlSize = .small
      button.bezelStyle = .rounded
      button.target = self
      button.action = #selector(press)
      addSubview(button)
    }
    revoke.toolTip = "End agent access for this document until it closes"
    send.bezelColor = .controlAccentColor
    undo.frame = CGRect(x: -3, y: 154, width: 88, height: 26)
    restore.frame = CGRect(x: -3, y: 154, width: 94, height: 26)
    again.frame = CGRect(x: 84, y: 154, width: 91, height: 26)
    revoke.frame = CGRect(x: -3, y: 240, width: 110, height: 26)
    send.frame = CGRect(x: 108, y: 240, width: 67, height: 26)
    stop.frame = send.frame
  }

  required init?(coder: NSCoder) { fatalError() }

  func textDidChange(_ notification: Notification) { syncSend() }

  private var prompt: String { input.string.trimmingCharacters(in: .whitespacesAndNewlines) }

  private func syncSend() {
    guard let snapshot = agent?.state else { return }
    let last = snapshot.conversation.last
    let masked = editing != nil && last?.promptRedacted == true && input.string.contains("[redacted]")
    status.stringValue = failed ? "Action failed" : !snapshot.granted ? "Access revoked" :
      masked ? "Replace [redacted]" : last.map { label($0.state) } ?? "Ready"
    send.isEnabled = !pending && board?.busy == false && !send.isHidden && !masked &&
      (editing == nil || last?.page == board?.state?.page) &&
      !prompt.isEmpty && input.string.utf16.count <= 65536
  }

  private func setEditing(_ turn: AgentState.Turn?) {
    let focused = window?.firstResponder === input
    editing = turn?.id
    replacement.string = turn?.prompt ?? ""
    replacement.undoManager?.removeAllActions()
    editor.documentView = input
    edit.title = editing == nil ? "Edit message" : "Cancel"
    send.title = editing == nil ? "Send" : "Resend"
    if focused { window?.makeFirstResponder(input) }
  }

  private func submit() {
    guard send.isEnabled, !input.hasMarkedText() else { return }
    perform(editing == nil ? "send" : "resend", draft: input.string, replyId: editing)
  }

  @objc private func press(_ sender: NSButton) {
    guard sender.isEnabled, !sender.isHidden else { return }
    switch sender {
    case send: submit()
    case edit:
      setEditing(editing == nil ? agent?.state?.conversation.last : nil)
      syncControls()
      window?.makeFirstResponder(input)
    case stop: perform("stop")
    case revoke: perform("revoke")
    case undo: perform("undo", replyId: undo.replyId)
    case restore: perform("restore", replyId: restore.replyId)
    case again: perform("regenerate")
    default: break
    }
  }

  private func perform(_ action: String, draft: String? = nil, replyId: String? = nil) {
    guard let agent, let board, board.chat === self, !pending else { return }
    let message = draft == nil ? "" : prompt
    pending = true
    failed = false
    syncControls()
    Task { @MainActor in
      do {
        try await agent.control(action, prompt: message, replyId: replyId)
        if action == "send", let draft, input.string == draft {
          input.string = ""
          input.undoManager?.removeAllActions()
        }
      } catch { failed = true }
      pending = false
      syncControls()
      if board.chat === self && (window?.firstResponder as? Button)?.chat === self {
        window?.makeFirstResponder(input.isEditable ? input : board)
      }
    }
  }

  private func label(_ value: String) -> String {
    value.prefix(1).uppercased() + value.dropFirst().replacingOccurrences(of: "_", with: " ")
  }

  func syncControls() {
    guard let snapshot = agent?.state, let document = board?.state else { return }
    let last = snapshot.conversation.last
    let streaming = last?.state == "streaming"
    if let editing, !snapshot.granted || editing != last?.id { setEditing(nil) }
    input.isEditable = snapshot.granted
    stop.isHidden = !streaming
    revoke.isHidden = !snapshot.granted
    stop.isEnabled = !pending
    revoke.isEnabled = !pending
    send.isHidden = streaming || !snapshot.granted
    again.isHidden = !snapshot.granted || streaming || last == nil
    func historyAction(_ button: Button, _ verb: String, _ replyId: String?) {
      button.replyId = replyId
      guard !again.isHidden, let index = snapshot.conversation.firstIndex(where: { $0.id == replyId }) else {
        button.isHidden = true
        return
      }
      let turn = snapshot.conversation[index]
      let earlier = turn.id != last?.id
      button.title = earlier ? "\(verb) #\(index + 1)" : "\(verb) reply"
      button.toolTip = earlier ? turn.prompt : nil
      button.setAccessibilityLabel(earlier ? "\(verb) reply \(index + 1)" : button.title)
      button.isHidden = false
      button.isEnabled = !pending && board?.busy == false && turn.page == document.page
    }
    historyAction(undo, "Undo", snapshot.undoReplyId)
    historyAction(restore, "Restore", snapshot.restoreReplyId)
    // A partially undone reply can offer both directions.
    let both = !undo.isHidden && !restore.isHidden
    edit.frame = CGRect(x: both ? 84 : -3, y: 128, width: both ? 91 : 178, height: 26)
    undo.frame.origin.y = both ? 128 : 154
    again.frame.origin.x = restore.isHidden ? 84 : 90
    again.frame.size.width = restore.isHidden ? 91 : 85
    edit.isHidden = again.isHidden
    edit.isEnabled = !pending && (editing != nil || (board?.busy == false && last?.page == document.page))
    again.isEnabled = editing == nil && !pending && board?.busy == false && last?.page == document.page
    syncSend()
  }

  func refresh() {
    let follow = transcript.visibleRect.maxY >= transcript.bounds.maxY - 2
    syncControls()
    guard let snapshot = agent?.state, let document = board?.state else { return }
    let text = NSMutableAttributedString()
    func line(_ value: String, _ color: NSColor, weight: NSFont.Weight = .regular) {
      text.append(NSAttributedString(string: value + "\n", attributes: [
        .font: NSFont.systemFont(ofSize: 12, weight: weight), .foregroundColor: color
      ]))
    }
    for (index, turn) in snapshot.conversation.enumerated() {
      if text.length > 0 { line("", .labelColor) }
      let number = snapshot.conversation.count > 1 ? "#\(index + 1)  " : ""
      line(number + turn.prompt, .labelColor, weight: .semibold)
      if !turn.text.isEmpty { line(turn.text, .labelColor) }
      var committed = 0, undone = 0
      for call in turn.calls {
        if call.state == "committed" { committed += 1 }
        if call.state == "undone" { undone += 1 }
        let reason = call.reason.map { " · " + label($0) } ?? ""
        line(label(call.tool) + " · " + label(call.state) + reason, .secondaryLabelColor)
      }
      if undone > 0 && committed > 0 {
        line("\(undone) of \(undone + committed) changes undone", .secondaryLabelColor)
      }
      if turn.state != "streaming" && turn.state != "completed" {
        line(label(turn.state), .secondaryLabelColor)
      }
    }
    if let preview = snapshot.preview(on: document) {
      func number(_ value: CGFloat) -> NSNumber { NSNumber(value: Double(value)) }
      if let opacity = preview.intent.opacity {
        line("Preview opacity: \(number(opacity))", .systemPurple, weight: .medium)
      } else if ["resize", "update_node"].contains(preview.intent.kind), let bounds = preview.bounds {
        var text = "Preview \(number(bounds.width)) × \(number(bounds.height))"
        if preview.intent.kind == "update_node" {
          text += " at X \(number(bounds.x)), Y \(number(bounds.y))"
        }
        line(text, .systemPurple, weight: .medium)
      } else if let x = preview.intent.x, let y = preview.intent.y {
        line("Preview at X \(number(x)), Y \(number(y))", .systemPurple, weight: .medium)
      }
    }
    guard transcript.string != text.string else { return }
    transcript.textStorage?.setAttributedString(text)
    if follow { transcript.scrollToEndOfDocument(nil) }
  }
}
