import AppKit

@MainActor final class IconPicker: NSView, NSSearchFieldDelegate {
  private struct Preview: Decodable {
    let png: String
    let template: Bool
  }

  private final class ResultButton: NSButton {
    override func becomeFirstResponder() -> Bool {
      guard super.becomeFirstResponder() else { return false }
      scrollToVisible(bounds)
      return true
    }
  }

  override var isFlipped: Bool { true }
  let search = NSSearchField()
  private let status = NSTextField(wrappingLabelWithString: "")
  private var results = [NSButton]()
  private var pending: Task<Void, Never>?
  private weak var engine: Engine?
  private var empty = "No icons found."
  private var failure = "Icons could not be loaded."
  var onResize: (() -> Void)?
  var onFinish: ((String?) -> Void)?

  override init(frame: NSRect) {
    super.init(frame: frame)
    isHidden = true
    search.delegate = self
    search.setAccessibilityIdentifier("icon-search")
    status.setAccessibilityIdentifier("icon-status")
    status.textColor = .secondaryLabelColor
    status.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
    addSubview(search)
    addSubview(status)
  }

  required init?(coder: NSCoder) { fatalError() }

  func configure(_ labels: [String]) {
    search.placeholderString = labels[1]
    search.setAccessibilityLabel(labels[1])
    empty = labels[2]
    failure = labels[3]
  }

  func open(_ engine: Engine) {
    self.engine = engine
    isHidden = false
    onResize?()
    search.scrollToVisible(search.bounds)
    window?.makeFirstResponder(search)
  }

  func close() {
    guard !isHidden else { return }
    isHidden = true
    _ = search.abortEditing()
    search.stringValue = ""
    reset()
    engine = nil
    onResize?()
  }

  private func reset() {
    pending?.cancel()
    pending = nil
    engine?.cancelIconSearch()
    // Remove the dynamic results from the inspector's key-view chain.
    if let last = results.last { search.nextKeyView = last.nextKeyView }
    for button in results { button.removeFromSuperview() }
    results.removeAll()
    status.stringValue = ""
  }

  func arrange(at point: CGPoint) {
    search.frame = CGRect(x: 0, y: 0, width: 172, height: 24)
    status.frame = CGRect(x: 2, y: 28, width: 168, height: 40)
    status.isHidden = status.stringValue.isEmpty
    for (index, button) in results.enumerated() {
      button.frame = CGRect(x: 0, y: 28 + index * 32, width: 172, height: 30)
    }
    frame = CGRect(origin: point, size: CGSize(width: 172, height: status.isHidden ? 28 + results.count * 32 : 68))
  }

  func controlTextDidChange(_ notification: Notification) {
    reset()
    onResize?()
    let query = search.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let engine, !query.isEmpty, (search.currentEditor() as? NSTextView)?.hasMarkedText() != true else { return }
    pending = Task { [weak self] in
      do {
        try await Task.sleep(for: .milliseconds(250))
        let names: [String] = try await engine.request(["op": "iconSearch", "query": query])
        guard !Task.isCancelled, let self else { return }
        if names.isEmpty { status.stringValue = empty }
        for name in names { addResult(name, engine: engine) }
        onResize?()
      } catch {
        guard !Task.isCancelled, let self else { return }
        status.stringValue = failure
        onResize?()
      }
    }
  }

  private func addResult(_ name: String, engine: Engine) {
    let button = ResultButton(title: name, target: self, action: #selector(choose(_:)))
    button.setAccessibilityIdentifier("icon-" + name)
    button.setAccessibilityLabel(name)
    button.toolTip = name
    button.bezelStyle = .regularSquare
    button.alignment = .left
    button.lineBreakMode = .byTruncatingMiddle
    button.imagePosition = .imageLeading
    button.imageScaling = .scaleProportionallyDown
    button.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
    let previous: NSView = results.last ?? search
    results.append(button)
    addSubview(button)
    button.nextKeyView = previous.nextKeyView
    previous.nextKeyView = button
    // A missing thumbnail still leaves a named, usable result.
    Task { [weak button] in
      guard button?.superview != nil,
            let preview: Preview = try? await engine.request(["op": "iconPreview", "name": name]),
            let data = Data(base64Encoded: preview.png), let image = NSImage(data: data) else { return }
      image.size = CGSize(width: 22, height: 22)
      image.isTemplate = preview.template
      button?.image = image
    }
  }

  @objc private func choose(_ sender: NSButton) {
    guard results.contains(sender) else { return }
    onFinish?(sender.title)
  }

  override func cancelOperation(_ sender: Any?) {
    onFinish?(nil)
  }

  func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
    switch selector {
    case #selector(NSResponder.cancelOperation(_:)): cancelOperation(control)
    case #selector(NSResponder.insertNewline(_:)):
      if let first = results.first { choose(first) }
    default: return false
    }
    return true
  }
}
