import AppKit

@MainActor final class PhotoPicker: NSView, NSSearchFieldDelegate {
  struct Photo: Decodable {
    let provider, author, alt, previewUrl, assetUrl: String
    let authorUrl: URL
    let reportUrl: String?
  }

  private final class Tile: NSButton {
    override func becomeFirstResponder() -> Bool {
      guard super.becomeFirstResponder() else { return false }
      scrollToVisible(bounds)
      return true
    }
  }

  override var isFlipped: Bool { true }
  let service = NSPopUpButton()
  private let key = NSSecureTextField()
  private let search = NSSearchField()
  private let status = NSTextField(wrappingLabelWithString: "")
  private var labels = ["Insert photo", "Service", "API key", "Search photos", "Enter an API key to search this service.",
                        "No photos found.", "Photos could not be loaded.", "Searching photos…"]
  private var message: Int? { didSet { status.stringValue = message.map { labels[$0] } ?? "" } }
  private var results = [(photo: Photo, tile: Tile, credit: NSButton)]()
  private var keys = [String: String]()
  private var provider: String { service.indexOfSelectedItem == 0 ? "unsplash" : "pexels" }
  private var pending: Task<Void, Never>?
  private weak var engine: Engine?
  var onResize: (() -> Void)?
  var onFinish: ((Photo?) -> Void)?
  var editing: Bool { key.currentEditor() != nil || search.currentEditor() != nil }

  override init(frame: NSRect) {
    super.init(frame: frame)
    isHidden = true
    service.addItems(withTitles: ["Unsplash", "Pexels"])
    service.setAccessibilityIdentifier("photo-service")
    service.target = self
    service.action = #selector(switchService)
    key.setAccessibilityIdentifier("photo-key")
    search.setAccessibilityIdentifier("photo-search")
    key.delegate = self
    search.delegate = self
    status.setAccessibilityIdentifier("photo-status")
    status.textColor = .secondaryLabelColor
    status.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
    for view in [service, key, search, status] { addSubview(view) }
    service.nextKeyView = key
    key.nextKeyView = search
    configure(labels)
  }

  required init?(coder: NSCoder) { fatalError() }

  func configure(_ labels: [String]) {
    self.labels = labels
    service.setAccessibilityLabel(labels[1])
    key.placeholderString = labels[2]
    key.setAccessibilityLabel(labels[2])
    search.placeholderString = labels[3]
    search.setAccessibilityLabel(labels[3])
    if let message { status.stringValue = labels[message] }
  }

  func open(_ engine: Engine) {
    self.engine = engine
    isHidden = false
    switchService()
    scrollToVisible(bounds)
  }

  @objc private func switchService() {
    _ = key.abortEditing()
    key.stringValue = keys[provider] ?? ""
    refresh()
    window?.makeFirstResponder(key.stringValue.isEmpty ? key : search)
  }

  func close() {
    guard !isHidden else { return }
    isHidden = true
    _ = search.abortEditing()
    _ = key.abortEditing()
    key.stringValue = ""
    search.stringValue = ""
    reset()
    engine = nil
    onResize?()
  }

  private func reset() {
    pending?.cancel()
    pending = nil
    engine?.cancelPhotoSearch()
    search.nextKeyView = nil
    for result in results {
      result.tile.removeFromSuperview()
      result.credit.removeFromSuperview()
    }
    results.removeAll()
    message = nil
  }

  func arrange(at point: CGPoint) {
    service.frame = CGRect(x: 0, y: 0, width: 172, height: 26)
    key.frame = CGRect(x: 0, y: 30, width: 172, height: 24)
    search.frame = CGRect(x: 0, y: 60, width: 172, height: 24)
    status.frame = CGRect(x: 2, y: 88, width: 168, height: 48)
    status.isHidden = message == nil
    for (index, result) in results.enumerated() {
      let x = index % 2 * 88, y = 90 + index / 2 * 80
      result.tile.frame = CGRect(x: x, y: y, width: 84, height: 54)
      result.credit.frame = CGRect(x: x, y: y + 54, width: 84, height: 20)
    }
    let height = status.isHidden ? 90 + (results.count + 1) / 2 * 80 : 138
    frame = CGRect(origin: point, size: CGSize(width: 172, height: height))
  }

  func controlTextDidChange(_ notification: Notification) {
    guard !isHidden else { return }
    if notification.object as? NSTextField === key {
      keys[provider] = key.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    refresh()
  }

  private func refresh() {
    reset()
    let apiKey = keys[provider] ?? ""
    message = apiKey.isEmpty ? 4 : 7
    onResize?()
    guard let engine, !apiKey.isEmpty, (search.currentEditor() as? NSTextView)?.hasMarkedText() != true else { return }
    let query = search.stringValue
    pending = Task { [weak self, provider] in
      do {
        try await Task.sleep(for: .milliseconds(300))
        let photos: [Photo] = try await engine.request(["op": "photoSearch", "provider": provider,
                                                       "apiKey": apiKey, "query": query])
        guard !Task.isCancelled, let self else { return }
        message = photos.isEmpty ? 5 : nil
        for photo in photos { addResult(photo, engine: engine) }
        onResize?()
      } catch {
        guard !Task.isCancelled, let self else { return }
        message = 6
        onResize?()
      }
    }
  }

  private func addResult(_ photo: Photo, engine: Engine) {
    let title = photo.alt.isEmpty ? photo.author : photo.alt + " — " + photo.author
    let tile = Tile(title: title, target: self, action: #selector(choose(_:)))
    tile.setAccessibilityIdentifier("photo-result-\(results.count)")
    tile.setAccessibilityLabel(title)
    tile.toolTip = title
    tile.imageScaling = .scaleProportionallyUpOrDown
    tile.isBordered = false
    tile.lineBreakMode = .byTruncatingTail
    let credit = NSButton(title: photo.author, target: self, action: #selector(openCredit(_:)))
    credit.isBordered = false
    credit.contentTintColor = .linkColor
    credit.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
    credit.lineBreakMode = .byTruncatingTail
    credit.toolTip = photo.author
    let previous: NSView = results.last?.credit ?? search
    previous.nextKeyView = tile
    tile.nextKeyView = credit
    results.append((photo, tile, credit))
    addSubview(tile)
    addSubview(credit)
    Task { [weak tile] in
      let item = ["provider": photo.provider, "assetUrl": photo.previewUrl]
      guard tile?.superview != nil,
            let data: Data = try? await engine.request(["op": "photoPreview", "item": item]),
            let image = NSImage(data: data) else { return }
      tile?.image = image
      tile?.imagePosition = .imageOnly
    }
  }

  @objc private func openCredit(_ sender: NSButton) {
    guard let result = results.first(where: { $0.credit === sender }) else { return }
    NSWorkspace.shared.open(result.photo.authorUrl)
  }

  @objc private func choose(_ sender: NSButton) {
    guard let result = results.first(where: { $0.tile === sender }) else { return }
    onFinish?(result.photo)
  }

  func reportUse(_ photo: Photo, engine: Engine) {
    guard let url = photo.reportUrl, let apiKey = keys[photo.provider] else { return }
    Task {
      let item = ["provider": photo.provider, "reportUrl": url]
      let _: Bool? = try? await engine.request(["op": "photoReport", "item": item, "apiKey": apiKey])
    }
  }

  override func cancelOperation(_ sender: Any?) {
    onFinish?(nil)
  }

  func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
    switch selector {
    case #selector(NSResponder.cancelOperation(_:)): cancelOperation(control)
    case #selector(NSResponder.insertNewline(_:)):
      if control === key { window?.makeFirstResponder(search) }
      else if let first = results.first { choose(first.tile) }
    default: return false
    }
    return true
  }
}
