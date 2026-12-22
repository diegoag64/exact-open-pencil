import AppKit
import ExactAppModules

final class BoardModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [Drawing.tag: Drawing.factory { _, events in Drawing(events: events) }]
  }
}

private final class Drawing: LocalBoard_DrawingView {
  private let board = RectangleView()
  override var view: NSView { board }

  override func update(_ props: Props) {
    board.identifier = NSUserInterfaceItemIdentifier(props.pane)
    board.changed = { [weak self] rect in
      print("commit", props.pane, rect)
      try? self?.emitSelected("\(props.documentId)/\(props.pane)/rect \(rect)")
    }
  }

  override func perform(_ command: Command) throws {
    board.zoom()
    print("zoom", board.identifier!.rawValue, board.scale)
    if ProcessInfo.processInfo.environment["BOARD_TEST"] == "zoom", board.scale == 1.5625 {
      DispatchQueue.main.async { [weak board] in board?.probeZoomedDrag() }
    }
  }

  override func destroy() {
    board.changed = nil
    print("destroy", board.identifier!.rawValue, residentBytes())
  }
}

final class RectangleView: NSView {
  var changed: ((NSRect) -> Void)?
  private(set) var scale: CGFloat = 1
  private let anchor = NSPoint(x: 20, y: 20)
  private var box = NSRect(x: 20, y: 20, width: 80, height: 60)
  private var start: NSPoint?
  private var preview: NSRect?
  override var isFlipped: Bool { true }
  override var acceptsFirstResponder: Bool { true }

  override func draw(_ dirtyRect: NSRect) {
    NSColor.systemBlue.setFill()
    projected(preview ?? box).fill()
  }

  private func projected(_ rect: NSRect) -> NSRect {
    NSRect(x: anchor.x + (rect.minX - anchor.x) * scale,
           y: anchor.y + (rect.minY - anchor.y) * scale,
           width: rect.width * scale, height: rect.height * scale)
  }

  func zoom() {
    scale *= 1.25
    needsDisplay = true
  }

  override func mouseDown(with event: NSEvent) {
    let point = convert(event.locationInWindow, from: nil)
    if projected(box).contains(point) {
      window?.makeFirstResponder(self)
      start = point
    }
  }

  override func mouseDragged(with event: NSEvent) {
    guard let start else { return }
    let p = convert(event.locationInWindow, from: nil)
    preview = box.offsetBy(dx: (p.x - start.x) / scale, dy: (p.y - start.y) / scale)
    needsDisplay = true
  }

  override func mouseUp(with event: NSEvent) {
    guard start != nil else { return }
    mouseDragged(with: event)
    box = preview ?? box
    cancelOperation(nil)
    changed?(box)
  }

  override func cancelOperation(_ sender: Any?) {
    start = nil
    preview = nil
    needsDisplay = true
  }
}

// Only the background experiment injects input. Exercise AppKit responders
// without modifying the user's actual pointer position or keyboard focus.
extension RectangleView {
  private func sample(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat) -> NSEvent {
    NSEvent.mouseEvent(with: type, location: convert(NSPoint(x: x, y: y), to: nil),
      modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
      windowNumber: window!.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
  }

  func probeZoomedDrag() {
    guard window != nil else { return }
    // Only the projected rectangle contains this starting point.
    mouseDown(with: self.sample(.leftMouseDown, 130, 90))
    mouseDragged(with: self.sample(.leftMouseDragged, 155, 115))
    mouseUp(with: self.sample(.leftMouseUp, 155, 115))
    print("projected", projected(box))
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    guard window != nil, ProcessInfo.processInfo.environment["BOARD_TEST"] == "1" else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
      guard let self, self.window != nil, self.identifier?.rawValue == "primary",
            self.box.origin.x == 20 else { return }
      let start = ProcessInfo.processInfo.systemUptime
      self.mouseDown(with: self.sample(.leftMouseDown, 30, 30))
      self.mouseDragged(with: self.sample(.leftMouseDragged, 50, 220))
      self.cancelOperation(nil)
      self.mouseUp(with: self.sample(.leftMouseUp, 50, 220))
      print("cancel", self.box.origin.x, self.box.origin.y)
      self.mouseDown(with: self.sample(.leftMouseDown, 30, 30))
      for i in 1...100 {
        self.mouseDragged(with: self.sample(.leftMouseDragged, 30 + CGFloat(i) * 0.4, 30))
      }
      self.mouseUp(with: self.sample(.leftMouseUp, 70, 30))
      print("drag", self.box.origin.x, self.box.origin.y, start, ProcessInfo.processInfo.systemUptime)
    }
  }
}

private func residentBytes() -> UInt64 {
  var info = mach_task_basic_info()
  var count = mach_msg_type_number_t(MemoryLayout.size(ofValue: info) / MemoryLayout<integer_t>.size)
  let status = withUnsafeMutablePointer(to: &info) { pointer in
    pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
      task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count)
    }
  }
  return status == KERN_SUCCESS ? info.resident_size : 0
}
