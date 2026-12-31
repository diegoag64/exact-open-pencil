import AppKit

struct FontNoticeText: Decodable, Equatable {
  struct Row: Decodable, Equatable { let name, detail, hint, layers: String }
  let saved: Bool
  let headline, select, retry, retrying, show, hide: String
  let rows: [Row]
}

// The board, below a notice while the open page lacks fonts. As in OpenPencil,
// the notice spans the window and stays when the panels are hidden.
final class WorkspaceView: NSView {
  private let board: Board
  private let notice = FontNotice()
  let rooms: RoomControls
  private var issues = [FontIssue]()
  private var text: FontNoticeText?
  var describe: (([FontIssue]) -> FontNoticeText?)? {
    didSet { text = nil; refresh() }
  }

  init(board: Board) {
    self.board = board
    rooms = RoomControls(board: board)
    super.init(frame: .zero)
    addSubview(rooms)
    addSubview(notice)
    addSubview(board)
    notice.isHidden = true
    notice.select = { [weak board] in board?.selectFontLayers() }
    notice.retry = { [weak board] in board?.retryFonts() }
    notice.toggle = { [weak board] in board?.toggleFonts() }
    rooms.layoutChanged = { [weak self] in self?.needsLayout = true }
    rooms.traverse = { [weak board] event, view in board?.traverseStops(event, from: view) ?? false }
    board.roomsChanged = { [weak rooms] in rooms?.refresh() }
    board.roomPinOpened = { [weak rooms] in rooms?.openPinThread($0) }
    board.noticeStops = { [weak notice, weak rooms] in
      let stops = rooms?.stops ?? []
      guard let notice, !notice.isHidden else { return stops }
      return stops + notice.buttons
    }
    for button in notice.buttons {
      button.traverse = { [weak board, weak button] event in
        guard let board, let button else { return false }
        return board.traverseStops(event, from: button)
      }
    }
    // A design dropped on the notice opens like one dropped on the canvas.
    registerForDraggedTypes([.fileURL])
    board.fontsChanged = { [weak self] in self?.refresh() }
  }
  required init?(coder: NSCoder) { nil }

  override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation { board.draggingEntered(sender) }
  override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation { board.draggingUpdated(sender) }
  override func performDragOperation(_ sender: NSDraggingInfo) -> Bool { board.performDragOperation(sender) }

  override var isFlipped: Bool { true }
  // Exact focuses the view it was given.
  override var acceptsFirstResponder: Bool { true }
  override func becomeFirstResponder() -> Bool {
    DispatchQueue.main.async { [weak self] in
      guard let self, let window, window.firstResponder === self else { return }
      window.makeFirstResponder(board)
    }
    return true
  }

  private func refresh() {
    if text == nil || issues != board.fontIssues {
      issues = board.fontIssues
      text = issues.isEmpty ? nil : describe?(issues)
    }
    if let text {
      notice.show(text, open: board.fontsOpen, retrying: board.retryingFonts, arabic: board.arabic)
    } else if !notice.isHidden, let focus = window?.firstResponder as? NSView, focus.isDescendant(of: notice) {
      window?.makeFirstResponder(board)
    }
    notice.isHidden = text == nil
    needsLayout = true
  }

  override func layout() {
    super.layout()
    let roomHeight = rooms.height(for: bounds.width)
    rooms.frame = CGRect(x: 0, y: 0, width: bounds.width, height: roomHeight)
    let height = notice.isHidden ? 0 : min(notice.height(for: bounds.width), (bounds.height * 0.35).rounded())
    notice.frame = CGRect(x: 0, y: roomHeight, width: bounds.width, height: height)
    let top = roomHeight + height
    board.frame = CGRect(x: 0, y: top, width: bounds.width, height: max(0, bounds.height - top))
  }
}

private final class NoticeButton: NSButton {
  var traverse: ((NSEvent) -> Bool)?
  override var acceptsFirstResponder: Bool { true }
  override func keyDown(with event: NSEvent) {
    if traverse?(event) == true { return }
    let plain = event.modifierFlags.isDisjoint(with: [.command, .option, .control, .shift])
    if plain, !event.isARepeat, [36, 49, 76].contains(event.keyCode) { performClick(nil) }
    else { super.keyDown(with: event) }
  }
}

private final class FontNotice: NSView {
  var select, retry, toggle: (() -> Void)?
  private let headline = NSTextField(wrappingLabelWithString: "")
  let buttons = (0..<3).map { _ in NoticeButton(title: "", target: nil, action: nil) }
  private let scroll = NSScrollView()
  private let list = FlippedView()
  private var rows = [(face: NSTextField, layers: NSTextField)]()
  private var text: FontNoticeText?
  private var arabic = false
  private var retrying = false
  private var open = false

  private final class FlippedView: NSView { override var isFlipped: Bool { true } }

  override init(frame: NSRect) {
    super.init(frame: frame)
    headline.font = .systemFont(ofSize: 12)
    addSubview(headline)
    for (button, (id, action)) in zip(buttons, [("font-status-select", #selector(selectLayers)),
        ("font-status-retry", #selector(retryFonts)), ("font-status-toggle", #selector(toggleList))]) {
      button.target = self
      button.action = action
      button.isBordered = false
      button.font = .systemFont(ofSize: 12, weight: .semibold)
      button.setAccessibilityIdentifier(id)
      addSubview(button)
    }
    buttons[2].imagePosition = .imageOnly
    scroll.drawsBackground = false
    scroll.hasVerticalScroller = true
    scroll.autohidesScrollers = true
    scroll.documentView = list
    addSubview(scroll)
    setAccessibilityElement(true)
    setAccessibilityRole(.group)
  }
  required init?(coder: NSCoder) { nil }
  override var isFlipped: Bool { true }

  @objc private func selectLayers() { select?() }
  @objc private func retryFonts() { if !retrying { retry?() } }
  @objc private func toggleList() { toggle?() }

  private func color(_ light: UInt32, _ dark: UInt32) -> NSColor {
    NSColor(name: nil) { appearance in
      let value = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light
      return NSColor(srgbRed: CGFloat(value >> 16) / 255, green: CGFloat(value >> 8 & 255) / 255,
                     blue: CGFloat(value & 255) / 255, alpha: 1)
    }
  }
  private var ink: NSColor { text?.saved == false ? color(0x78350F, 0xFDE68A) : .labelColor }

  func show(_ next: FontNoticeText, open: Bool, retrying: Bool, arabic: Bool) {
    if !isHidden, text == next, (self.open, self.retrying, self.arabic) == (open, retrying, arabic) { return }
    if text?.headline != next.headline || isHidden {
      NSAccessibility.post(element: NSApp as Any, notification: .announcementRequested, userInfo: [
        .announcement: next.headline,
        .priority: (next.saved ? NSAccessibilityPriorityLevel.medium : .high).rawValue])
    }
    text = next
    self.arabic = arabic
    self.retrying = retrying
    self.open = open
    headline.stringValue = next.headline
    headline.textColor = ink
    headline.alignment = arabic ? .right : .left
    setAccessibilityLabel(next.headline)
    buttons[0].title = next.select
    buttons[1].title = retrying ? next.retrying : next.retry
    buttons[2].image = NSImage(systemSymbolName: open ? "chevron.up" : "chevron.down",
                               accessibilityDescription: open ? next.hide : next.show)
    buttons[2].setAccessibilityLabel(open ? next.hide : next.show)
    buttons[2].setAccessibilityExpanded(open)
    for button in buttons { button.contentTintColor = ink }
    for row in rows { row.face.removeFromSuperview(); row.layers.removeFromSuperview() }
    rows = (open ? next.rows : []).map { row in
      let face = NSMutableAttributedString(string: row.name, attributes: [.font: NSFont.systemFont(ofSize: 12, weight: .semibold)])
      face.append(NSAttributedString(string: row.detail, attributes: [.font: NSFont.systemFont(ofSize: 12)]))
      let paragraph = NSMutableParagraphStyle()
      paragraph.baseWritingDirection = arabic ? .rightToLeft : .leftToRight
      paragraph.alignment = arabic ? .right : .left
      face.addAttributes([.foregroundColor: ink, .paragraphStyle: paragraph], range: NSRange(location: 0, length: face.length))
      let label = NSTextField(wrappingLabelWithString: ""), layers = NSTextField(labelWithString: row.layers)
      label.attributedStringValue = face
      label.toolTip = row.hint.isEmpty ? nil : row.hint
      layers.font = .systemFont(ofSize: 11)
      layers.textColor = ink
      list.addSubview(label)
      list.addSubview(layers)
      return (label, layers)
    }
    needsLayout = true
    needsDisplay = true
  }

  // Lays out for a width and returns the full height.
  @discardableResult private func arrange(_ width: CGFloat) -> CGFloat {
    func place(_ view: NSView, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, in total: CGFloat) {
      view.frame = CGRect(x: arabic ? total - x - w : x, y: y, width: w, height: h)
    }
    func tall(_ label: NSTextField, _ width: CGFloat) -> CGFloat {
      ceil(label.cell?.cellSize(forBounds: CGRect(x: 0, y: 0, width: width, height: 10_000)).height ?? 16)
    }
    let widths = buttons.enumerated().map { $0 == 2 ? 26 : ceil($1.fittingSize.width) + 12 }
    let actions = widths.reduce(0, +)
    let beside = width - actions - 36 >= 180
    let room = max(0, beside ? width - actions - 36 : width - 24)
    let height = tall(headline, room)
    place(headline, 12, max(8, beside ? (36 - height) / 2 : 8), room, height, in: width)
    var x = beside ? width - 12 - actions : 6
    let top = beside ? 6 : height + 10
    for (button, w) in zip(buttons, widths) {
      place(button, x, top, w, 24, in: width)
      x += w
    }
    let head = max(top + 30, height + 16)
    var y: CGFloat = 4
    for (face, layers) in rows {
      let count = ceil(layers.fittingSize.width)
      let room = max(0, width - 36 - count)
      let height = tall(face, room)
      place(face, 12, y, room, height, in: width)
      place(layers, width - 12 - count, y, count, 16, in: width)
      y += height + 5
    }
    let content = rows.isEmpty ? 0 : y + 4
    list.frame.size = CGSize(width: width, height: content)
    scroll.frame = CGRect(x: 0, y: head, width: width, height: max(0, min(content, bounds.height - head)))
    return head + content
  }
  func height(for width: CGFloat) -> CGFloat { arrange(width) }
  override func layout() {
    super.layout()
    arrange(bounds.width)
  }
  override func draw(_ dirtyRect: NSRect) {
    (text?.saved == false ? color(0xFEF3C7, 0x3B2F12) : color(0xE5E7EB, 0x353B46)).setFill()
    bounds.fill()
    ink.withAlphaComponent(0.25).setFill()
    CGRect(x: 0, y: bounds.maxY - 1, width: bounds.width, height: 1).fill()
    if !rows.isEmpty { CGRect(x: 12, y: scroll.frame.minY, width: bounds.width - 24, height: 1).fill() }
  }
}
