@MainActor let roomWitnessPasteboard = NSPasteboard.withUniqueName()
private enum CopyFault { case stage, write, lostOwnership }
@MainActor private var copyFault: CopyFault?
@MainActor private func refuseRoomCopy(_ fault: CopyFault) -> Bool {
  if fault == .write, copyFault == .lostOwnership {
    roomWitnessPasteboard.clearContents()
    roomWitnessPasteboard.setString("New owner", forType: .string)
    copyFault = nil
    return true
  }
  guard copyFault == fault else { return false }
  copyFault = nil
  return true
}

extension Board {
  private static var roomSavePanel: ((URL?) -> Void)?
  private static var roomSaveName = "native-room-live.fig"

  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSave() { saveCopy() }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) {
    if !trial.hasPrefix("native-rooms-interop") && !["native-room-copy.fig", "native-presence-copy.fig",
         "native-drag-delete.jam", "native-drop.jam", "native-drop-undo.jam",
         "native-group-drop.jam", "native-group-undo.jam", "native-group-redo.jam",
         "native-comments-copy.fig", "native-replies-copy.fig", "native-resolution-seed.fig",
         "native-resolution-resolved.fig", "native-resolution-copy.fig",
         "native-pin-threads-copy.fig", "peer-pin-threads-copy.fig",
         "native-pin-before.fig", "peer-pin-before.fig", "native-pin-delete.fig", "peer-pin-delete.fig",
         "native-pin-one.fig", "peer-pin-one.fig", "native-pin-none.fig", "peer-pin-none.fig",
         "native-pin-actions.fig", "peer-pin-actions.fig", "native-pin-removed.fig", "peer-pin-removed.fig",
         "native-pin-drag.fig", "peer-pin-drag.fig"].contains(Self.roomSaveName) {
      Self.roomSavePanel = completion
    } else {
      completion(folder.appendingPathComponent(Self.roomSaveName))
    }
  }
  private func holdDialogSave() async throws {}

  func testOpen() {
    Task { @MainActor in
      do {
        if trial.hasPrefix("native-rooms-interop") { try await testRoomsInterop() }
        else if trial.hasPrefix("native-rooms-presence") { try await testRoomsPresence() }
        else if trial.hasPrefix("native-rooms-comments") { try await testRoomsComments() }
        else if trial.hasPrefix("native-rooms-replies") { try await testRoomsComments(replies: true) }
        else if trial.hasPrefix("native-rooms-resolution") { try await testRoomsComments(resolution: true) }
        else if trial.hasPrefix("native-rooms-pins") { try await testRoomsPins() }
        else if trial.hasPrefix("native-rooms-pin-threads") { try await testRoomsPins(threads: true) }
        else if trial.hasPrefix("native-rooms-pin-clusters") { try await testRoomsPins(clusters: true) }
        else if trial.hasPrefix("native-rooms-pin-drag") { try await testRoomsPins(drag: true) }
        else { try await testRooms() }
      } catch {
        print("FAIL native rooms:", error.localizedDescription)
      }
    }
  }

  private func untilRoom(_ message: String, timeout: Duration = .seconds(12),
                         _ ready: () async throws -> Bool) async throws {
    let clock = ContinuousClock(), deadline = clock.now + timeout
    while !(try await ready()) {
      guard clock.now < deadline else { throw Failure(message) }
      try await Task.sleep(for: .milliseconds(40))
    }
  }

  private func checkRoomPinGeometry() throws {
    func clusters(_ offsets: [(Int, Int)], zoom: CGFloat = 1) -> [RoomPinCluster] {
      RoomPinCluster.clusters(offsets.map { x, y in
        CGPoint(x: CGFloat(x) * zoom + 16, y: CGFloat(y) * zoom - 16)
      })
    }
    let sample = [(0, 0), (30, 40), (70, 10)]
    let crowded = clusters(sample, zoom: 0.25)
    guard clusters([(0, 0), (27, 27)]).first?.center == CGPoint(x: 29.5, y: -2.5),
          clusters([(0, 0), (28, 0)]).isEmpty, clusters([(0, 0), (0, 28)]).isEmpty,
          clusters([(0, 0), (0, 0)], zoom: 2).first?.members.count == 2,
          clusters(sample).isEmpty, crowded.count == 1, crowded[0].members.count == 3,
          crowded[0].center == CGPoint(x: 73.0 / 3, y: -35.5 / 3)
    else { throw Failure("Pin gap or zoom sample differs from usePinClusters") }

    let tips = sample.map { CGPoint(x: $0.0, y: $0.1) }
    // Core's three-pin sample clears at 35/40. A 20-point usable height
    // limits it to 20/40, and a pane too small for insets drops them all.
    guard let camera = RoomPinCluster.camera(for: tips, in: CGSize(width: 400, height: 300)),
          camera.zoom == 0.875, abs(camera.x - 23.571429) < 0.000001, abs(camera.y - 14.285714) < 0.000001,
          RoomPinCluster.camera(for: tips, in: CGSize(width: 400, height: 130)) == PaneCamera(x: 15, y: 10, zoom: 0.5),
          RoomPinCluster.camera(for: tips, in: CGSize(width: 100, height: 300)) == PaneCamera(x: 35, y: 20, zoom: 0.875)
    else { throw Failure("Cluster fit differs from the pinned viewport") }

    // The ring's mean reaches the first inner pin, then the second on another pass.
    var ring = [(-16, 0), (16, 0)]
    for x in [-48, -24, 0, 24, 48] { ring += [(x, -30), (x, 30)] }
    ring += [(-48, -10), (-48, 10), (48, -10), (48, 10)]
    let merged = clusters(ring)
    guard merged.count == 1, merged[0].members.count == 16, merged[0].center == CGPoint(x: 16, y: -16)
    else { throw Failure("Pin centers did not merge to a stable weighted mean") }
    print("PASS strict pin gap, coincident pins, pinned zoom sample and repeated center merges")
  }

  private func capture(_ view: NSView, _ rect: CGRect) throws -> NSBitmapImageRep {
    guard let bitmap = view.bitmapImageRepForCachingDisplay(in: rect) else { throw Failure("Missing canvas bitmap") }
    view.cacheDisplay(in: rect, to: bitmap)
    return bitmap
  }
  private func tip(on board: Board, at point: CGPoint, pane index: Int = 0, pan: CGPoint = .zero) -> CGPoint {
    board.window?.contentView?.layoutSubtreeIfNeeded()
    let pane = board.panes.isEmpty ? board.singlePane : board.panes[index]
    return CGPoint(x: pane.origin.x + point.x * pane.scale + pan.x,
                   y: pane.origin.y + point.y * pane.scale + pan.y)
  }
  private func hasPin(_ board: Board, tip: CGPoint, resolved: Bool = false) throws -> Bool {
    let area = CGRect(x: floor(tip.x) - 4, y: floor(tip.y) - 36, width: 42, height: 42)
    let bitmap = try capture(board, area)
    func color(_ x: CGFloat, _ y: CGFloat) throws -> NSColor {
      let px = Int((tip.x + x - area.minX) * CGFloat(bitmap.pixelsWide) / area.width)
      let py = Int((tip.y + y - area.minY) * CGFloat(bitmap.pixelsHigh) / area.height)
      guard let value = bitmap.colorAt(x: px, y: py)?.usingColorSpace(.sRGB) else { throw Failure("Missing pin pixel") }
      return value
    }
    func light(_ color: NSColor) -> Bool { color.redComponent > 0.74 && color.greenComponent > 0.74 }
    let avatar = try color(16, -23)
    let correctAvatar = resolved
      ? abs(avatar.redComponent - avatar.blueComponent) < 0.04 && (0.24...0.65).contains(avatar.redComponent)
      : max(avatar.redComponent, avatar.greenComponent, avatar.blueComponent) -
        min(avatar.redComponent, avatar.greenComponent, avatar.blueComponent) > 0.16
    return try correctAvatar &&
      light(color(1, -1)) && light(color(16, -31)) && light(color(31, -16)) &&
      !light(color(1, 2)) && !light(color(16, -34)) && !light(color(34, -16))
  }

  private func roomMouse(_ type: NSEvent.EventType, at point: CGPoint, modifiers: NSEvent.ModifierFlags = []) throws {
    guard let window, let content = window.contentView,
          type != .leftMouseDown || content.hitTest(convert(point, to: content.superview)) === self else {
      throw Failure("The native witness point was not on the canvas")
    }
    guard let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: modifiers,
      timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)
    else { throw Failure("Missing background pin mouse event") }
    if type == .leftMouseDown { mouseDown(with: event) }
    else if type == .rightMouseDown { rightMouseDown(with: event) }
    else if type == .leftMouseDragged { mouseDragged(with: event) }
    else { mouseUp(with: event) }
  }

  private func pressRoomCanvas(_ point: CGPoint) throws {
    try roomMouse(.leftMouseDown, at: point)
    try roomMouse(.leftMouseUp, at: point)
  }

  private func testRoomsPinClusters(peer: Board, thread: RoomComment, content: NSView,
                                    click: (String) throws -> Void) async throws {
    guard let engine, let roomId = room?.id else { throw Failure("Missing room for pin clusters") }
    let page = thread.pageId
    let initial = CGPoint(x: thread.x, y: thread.y)
    let negative = trial.hasSuffix("negative")
    try checkRoomPinGeometry()
    func zoom(_ board: Board, _ scale: CGFloat, pane: Int = 0) async throws {
      guard let current = board.state, let source = board.engine else { throw Failure("Missing pin camera") }
      let result: Snapshot = try await source.request(["op": "zoomPane", "revision": current.revision,
        "visit": current.visit, "index": pane, "camera": ["x": initial.x + 24, "y": initial.y, "zoom": scale]])
      board.anchors.removeValue(forKey: pane)
      try board.show(result)
      board.window?.contentView?.layoutSubtreeIfNeeded()
    }
    // At 100% only the third pin can connect the two endpoints.
    let middle = CGPoint(x: initial.x + 24, y: initial.y)
    let end = CGPoint(x: initial.x + 48, y: initial.y)
    func bubble(_ board: Board, at point: CGPoint? = nil, numeralY: Int = 0) throws -> Bool {
      let anchor = tip(on: board, at: point ?? middle)
      let area = CGRect(x: floor(anchor.x) - 20, y: floor(anchor.y) - 52, width: 72, height: 72)
      let bitmap = try capture(board, area)
      func light(_ x: Int, _ y: Int) throws -> Bool {
        guard let color = bitmap.colorAt(x: (36 + x) * bitmap.pixelsWide / 72,
                                         y: (36 + y) * bitmap.pixelsHigh / 72)?.usingColorSpace(.sRGB)
        else { throw Failure("Missing cluster pixel") }
        return color.redComponent > 0.74 && color.greenComponent > 0.74
      }
      for (x, y) in [(1, 0), (-1, 0), (0, 1)] {
        guard try light(x * 29, y * 29), try !light(x * 35, y * 35) else { return false }
      }
      // At 50% the layer ends just above the bubble. Sample the upper
      // edge diagonally to keep both pixels on the layer and off the text.
      guard try light(20, -20), try !light(25, -25) else { return false }
      for y in (numeralY - 3)...(numeralY + 3) {
        if try !light(0, y) { return true }
      }
      return false
    }
    try await zoom(self, 1)
    try await zoom(peer, 1)
    for (text, position) in [("Far end", end), ("Bridge", middle)] {
      guard let current = state, let remote = peer.state,
            try await engine.addRoomComment(text: text, roomId: roomId, pageId: page,
                                            visit: current.visit, at: position)
      else { throw Failure("Could not post cluster member") }
      try await untilRoom("Cluster member did not reach both canvases") {
        !busy && !peer.busy && (state?.revision ?? 0) > current.revision &&
          (peer.state?.revision ?? 0) > remote.revision && peer.roomComments.contains { $0.text == text }
      }
      if position == end {
        guard try hasPin(self, tip: tip(on: self, at: initial)), try hasPin(self, tip: tip(on: self, at: end))
        else { throw Failure("Distant pins clustered without a bridge") }
      }
    }
    guard try bubble(self), try bubble(peer), let bridge = roomComments.first(where: { $0.text == "Bridge" })
    else { throw Failure("Bridge did not form a centered 64 pt count on both peers") }
    print("PASS native bridge formed a count on both peers")
    func activate(_ center: CGPoint, expectedZoom: CGFloat, offset: CGFloat = 0) async throws {
      guard let before = state else { throw Failure("Missing cluster state") }
      let remote = peer.state?.paneCameras
      let target = tip(on: self, at: center)
      try pressRoomCanvas(CGPoint(x: target.x + 16 + offset, y: target.y - 16))
      try await untilRoom("Cluster camera did not settle") { !busy }
      let fitted = tip(on: self, at: center)
      let pane = panes.first ?? singlePane
      guard abs(pane.scale - expectedZoom) < 0.000001,
            abs(fitted.x - pane.bounds.midX - 10) < 0.01, abs(fitted.y - pane.bounds.midY - 5) < 0.01
      else { throw Failure("Count did not fit the document tips at the pinned zoom and insets") }
      guard let after = state, (after.activePane ?? 0) == 0,
            after.paneCameras?.dropFirst() == before.paneCameras?.dropFirst(), peer.state?.paneCameras == remote,
            selectedRoomPin == nil, after.revision == before.revision, after.undo == before.undo,
            after.selection == before.selection, after.paneSelections == before.paneSelections
      else { throw Failure("Count changed another view, a selection or the document") }
    }
    // Press over the hidden first pin, still within the count.
    try await activate(middle, expectedZoom: 35 / 24, offset: -24)
    for member in [initial, middle, end] {
      guard try hasPin(self, tip: tip(on: self, at: member)) else { throw Failure("Zoom failed to separate pins") }
    }
    let firstTip = tip(on: self, at: initial)
    try pressRoomCanvas(CGPoint(x: firstTip.x + 16, y: firstTip.y - 16))
    guard selectedRoomPin?.thread == thread.id else { throw Failure("Separated pin did not open") }
    try await zoom(self, 1)
    let activeTip = tip(on: self, at: initial)
    guard selectedRoomPin?.thread == thread.id else { throw Failure("Zoom lost the open pin") }
    try pressRoomCanvas(CGPoint(x: activeTip.x + 16, y: activeTip.y - 16))
    guard selectedRoomPin == nil, try bubble(self), try bubble(peer)
    else { throw Failure("Open pin joined the count or did not regroup on close") }
    // At 50% the two endpoints form a count centered on the open bridge.
    try await zoom(self, 2)
    func pressBridge() throws {
      let point = tip(on: self, at: middle)
      try pressRoomCanvas(CGPoint(x: point.x + 16, y: point.y - 16))
    }
    try pressBridge()
    guard selectedRoomPin?.thread == bridge.id else { throw Failure("Bridge did not open") }
    try await zoom(self, 0.5)
    guard try bubble(self, numeralY: -24),
          let overlap = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Open bridge obscured the count") }
    try overlap.write(to: folder.appendingPathComponent("native-rooms-pin-overlap.png"))
    try pressBridge()
    guard selectedRoomPin == nil else { throw Failure("Open bridge lost its hit target") }
    try await zoom(self, 1)
    split(down: false)
    try await untilRoom("Missing split for clusters") { !busy && state?.activePane == 1 }
    try await zoom(self, 2, pane: 1)
    guard try bubble(self), try bubble(peer),
          try hasPin(self, tip: tip(on: self, at: middle, pane: 1)),
          let png = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Split zoom changed the other count") }
    try png.write(to: folder.appendingPathComponent("native-rooms-pin-clusters.png"))
    try await zoom(self, 0.5, pane: 1)
    guard state?.activePane == 1 else { throw Failure("Expected an inactive left pane") }
    try await activate(middle, expectedZoom: 35 / 24)
    guard try hasPin(self, tip: tip(on: self, at: middle)), try bubble(peer),
          let fit = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Activation failed to separate the left pins") }
    try fit.write(to: folder.appendingPathComponent("native-rooms-pin-fit.png"))
    print("PASS native count fitted three tips in the clicked pane only")
    try await zoom(self, 1)
    if negative { let _: Bool = try await engine.request(["op": "testDropRoomUpdates"]) }
    guard let current = state, try await setRoomCommentResolved(true, tab: roomCommentTab, roomId: roomId,
        pageId: page, visit: current.visit, threadId: bridge.id) else { throw Failure("Could not resolve bridge") }
    try await untilRoom("Resolved bridge did not split the local count") {
      try !busy && roomComments.count == 2 && hasPin(self, tip: tip(on: self, at: initial))
    }
    if negative {
      let drops: Int = try await engine.request(["op": "testDroppedRoomUpdates"])
      guard drops > 0, peer.roomComments.count == 3, try bubble(peer) else {
        throw Failure("Missing dropped resolution control")
      }
      throw Failure("dropped resolution left the peer clustered")
    }
    try await untilRoom("Resolved bridge did not split the peer count") {
      try peer.roomComments.count == 2 && hasPin(peer, tip: tip(on: peer, at: end))
    }
    try click("room-show-resolved")
    guard try bubble(self), try !bubble(peer), try hasPin(peer, tip: tip(on: peer, at: initial))
    else { throw Failure("Show resolved did not restore only the local count") }
    print("PASS native counts split per pane and respected local resolution visibility")
    try click("room-show-resolved")
    // Keep the far pin clear of the count's right edge pixel samples.
    try await zoom(self, 2)
    guard let before = state, try await engine.addRoomComment(text: "Same spot", roomId: roomId,
        pageId: page, visit: before.visit, at: initial) else { throw Failure("Could not post coincident pin") }
    try await untilRoom("Coincident count did not draw") {
      try !busy && (state?.revision ?? 0) > before.revision && bubble(self, at: initial)
    }
    try await activate(initial, expectedZoom: 256)
    guard try bubble(self, at: initial) else { throw Failure("Coincident pins separated") }
    print("PASS coincident tips remained clustered at 256x")
    // At 30 points apart each numeral sits inside both 64-point circles.
    guard let prior = state, try await engine.addRoomComment(text: "Same far end", roomId: roomId,
        pageId: page, visit: prior.visit, at: end) else { throw Failure("Could not post second pair") }
    try await untilRoom("Missing second pair") {
      !busy && (state?.revision ?? 0) > prior.revision && roomComments.count == 4
    }
    for point in [initial, end] {
      try await zoom(self, 30 / 48)
      try await activate(point, expectedZoom: 256)
      guard try bubble(self, at: point) else { throw Failure("Wrong overlapping count") }
    }
    print("PASS both overlapping numerals fitted their own pins")
  }

  private func testRoomsPinDrag(peer: Board, thread: RoomComment, content: NSView) async throws {
    guard let engine, let remote = peer.engine, let roomId = room?.id, let window, let snapshot = state else {
      throw Failure("Missing room for pin drag")
    }
    let initial = CGPoint(x: thread.x, y: thread.y)
    let moved = CGPoint(x: initial.x + 20, y: initial.y + 20)
    let zoomed: Snapshot = try await engine.request(["op": "zoomPane", "revision": snapshot.revision,
      "visit": snapshot.visit, "index": 0, "camera": ["x": initial.x, "y": initial.y, "zoom": 2]])
    anchors.removeValue(forKey: 0)
    try show(zoomed)
    let split: Snapshot = try await engine.request(["op": "splitRight", "index": 0,
      "revision": zoomed.revision, "visit": zoomed.visit])
    // Give the active pane its own visit and zoom, so using either
    // value for a drop in the inactive pane fails this check.
    let next: Snapshot = try await engine.request(["op": "nextPage", "index": 1,
      "revision": split.revision, "visit": split.visit])
    let back: Snapshot = try await engine.request(["op": "previousPage", "index": 1,
      "revision": next.revision, "visit": next.visit])
    let right: Snapshot = try await engine.request(["op": "zoomPane", "index": 1,
      "revision": back.revision, "visit": back.visit, "camera": ["x": initial.x, "y": initial.y, "zoom": 1]])
    anchors.removeAll()
    try show(right)
    try await untilRoom("Missing split for pin drag") { !busy && state?.activePane == 1 }
    let origin = tip(on: self, at: initial)
    let target = tip(on: self, at: moved)
    guard let before = state, let other = peer.state, target.x - origin.x == 40,
          panes[1].scale == 1, right.visit != zoomed.visit else {
      throw Failure("Expected separate visits at 200% and 100%")
    }
    func mouse(_ type: NSEvent.EventType, _ delta: CGFloat) throws {
      try roomMouse(type, at: CGPoint(x: origin.x + 8 + delta, y: origin.y - 8 + delta))
    }
    func preview() throws {
      try mouse(.leftMouseDown, 0)
      for delta in [10, 20, 30, 40] { try mouse(.leftMouseDragged, CGFloat(delta)) }
      guard try hasPin(self, tip: target), try !hasPin(self, tip: origin),
            try hasPin(self, tip: tip(on: self, at: initial, pane: 1)),
            try hasPin(peer, tip: tip(on: peer, at: initial)), selectedRoomPin == nil,
            state?.revision == before.revision, peer.state?.revision == other.revision,
            window.firstResponder === self else { throw Failure("Missing pane-local 40 pt drag preview") }
    }
    for escape in [true, false] {
      try preview()
      if escape {
        try escapePinDrag(in: window)
      } else {
        NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
      }
      try mouse(.leftMouseUp, 40)
      guard !busy, try hasPin(self, tip: origin), try !hasPin(self, tip: target), selectedRoomPin == nil,
            state?.revision == before.revision, state?.activePane == 1 else { throw Failure("Cancelled pin moved") }
    }
    print("PASS native pin preview stayed local and cancelled")
    let negative = trial.hasSuffix("negative")
    if negative { let _: Bool = try await engine.request(["op": "testDropRoomUpdates"]) }
    try preview()
    guard let png = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing pin drag capture") }
    try png.write(to: folder.appendingPathComponent("native-rooms-pin-drag.png"))
    try mouse(.leftMouseUp, 40)
    try await untilRoom("Local drop did not move the pin") {
      try !busy && state?.revision == before.revision + 1 && hasPin(self, tip: target)
    }
    guard state?.activePane == 1, state?.paneSelections == before.paneSelections,
          state?.paneCameras == before.paneCameras, peer.state?.paneCameras == other.paneCameras,
          state?.undo == before.undo, state?.redo == before.redo, selectedRoomPin == nil,
          try hasPin(self, tip: tip(on: self, at: moved, pane: 1)) else { throw Failure("Drop changed view or history") }
    print("PASS native pin moved once at 200% in the inactive pane")
    if negative {
      try await untilRoom("Move was not dropped") {
        let drops: Int = try await engine.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      guard peer.state?.revision == other.revision, try hasPin(peer, tip: tip(on: peer, at: initial)),
            try !hasPin(peer, tip: tip(on: peer, at: moved)) else { throw Failure("Peer lost the original pin") }
      throw Failure("dropped move left the peer at the original tip")
    }
    try await untilRoom("Peer missed the pin move") {
      try !peer.busy && peer.state?.revision == other.revision + 1 && hasPin(peer, tip: tip(on: peer, at: moved))
    }

    try mouse(.leftMouseDown, 40)
    try mouse(.leftMouseDragged, 0)
    guard try hasPin(self, tip: origin),
          try await remote.addRoomReply(text: "During drag", roomId: roomId, pageId: thread.pageId,
                                        visit: other.visit, threadId: thread.id, replyToResolved: false)
    else { throw Failure("Could not reply during drag") }
    try await untilRoom("Peer update did not discard the preview") {
      try !busy && !peer.busy && state?.revision == before.revision + 2 && hasPin(self, tip: target)
    }
    try mouse(.leftMouseUp, 0)
    guard !busy, selectedRoomPin == nil else { throw Failure("Stale release edited or opened the thread") }
    for (board, name) in [(self, "native-pin-drag.fig"), (peer, "peer-pin-drag.fig")] {
      Self.roomSaveName = name
      board.saveCopy()
      try await untilRoom("Pin drag save was not acknowledged") {
        !board.busy && board.state?.dirty == false && FileManager.default.fileExists(atPath: folder.appendingPathComponent(name).path)
      }
    }
    let down = CGPoint(x: target.x + 8, y: target.y - 8)
    try roomMouse(.leftMouseDown, at: down)
    try roomMouse(.leftMouseDragged, at: CGPoint(x: down.x + 3, y: down.y))
    guard try hasPin(self, tip: CGPoint(x: target.x + 3, y: target.y)) else {
      throw Failure("Exactly three points did not start a drag")
    }
    try roomMouse(.leftMouseUp, at: down)
    guard selectedRoomPin == nil, !busy, state?.dirty == false else { throw Failure("Returning to origin opened or edited") }
    try roomMouse(.leftMouseDown, at: down)
    try roomMouse(.leftMouseDragged, at: CGPoint(x: down.x + 2, y: down.y))
    try roomMouse(.leftMouseUp, at: CGPoint(x: down.x + 2, y: down.y))
    try await untilRoom("Two points did not open the pin") {
      !busy && selectedRoomPin?.thread == thread.id && state?.activePane == 0 && state?.dirty == false
    }
    print("PASS peer edit cancelled the drag and both copies saved")

    guard let peerID = room?.peers.first?.peerId else { throw Failure("Missing peer to follow") }
    followRoomPeer(peerID)
    func peerZoom(_ zoom: CGFloat) async throws {
      guard let current = peer.state else { throw Failure("Missing peer camera") }
      let result: Snapshot = try await remote.request(["op": "zoomPane", "index": 0,
        "revision": current.revision, "visit": current.visit, "camera": ["x": moved.x, "y": moved.y, "zoom": zoom]])
      peer.anchors.removeAll()
      try peer.show(result)
    }
    func awaitZoom(_ zoom: CGFloat) async throws {
      try await untilRoom("Peer camera did not reach the pin pane") {
        !busy && room?.followedPeerId == peerID && (state?.paneCameras?.first ?? nil)?.zoom == zoom
      }
    }
    try await peerZoom(1.25)
    try await awaitZoom(1.25)
    let pin = tip(on: self, at: moved)
    try pressRoomCanvas(CGPoint(x: pin.x + 8, y: pin.y - 8))
    guard selectedRoomPin == nil, !stoppingRoomFollow else { throw Failure("Closing the pin interrupted follow") }
    try await peerZoom(1.5)
    try await awaitZoom(1.5)
    print("PASS pin click preserved peer following")

    let start = tip(on: self, at: moved)
    let end = tip(on: self, at: initial)
    let drop = CGPoint(x: end.x + 8, y: end.y - 8)
    try roomMouse(.leftMouseDown, at: CGPoint(x: start.x + 8, y: start.y - 8))
    try roomMouse(.leftMouseDragged, at: drop)
    try await peerZoom(1.75)
    try await untilRoom("Peer zoom did not arrive during drag") {
      room?.peers.first?.presence.viewport?.zoom == 1.75 && roomPresenceTask == nil && !busy
    }
    guard panes[0].scale == 1.5, try hasPin(self, tip: end) else {
      throw Failure("Peer zoom interrupted the pin drag")
    }
    try roomMouse(.leftMouseUp, at: drop)
    try await awaitZoom(1.75)
    try await untilRoom("Followed drag did not move the pin on both boards") {
      try !busy && !peer.busy && hasPin(self, tip: tip(on: self, at: initial)) &&
        hasPin(peer, tip: tip(on: peer, at: initial))
    }
    print("PASS peer zoom waited for pin release")
  }

  private func testRoomsPins(threads: Bool = false, clusters: Bool = false, drag: Bool = false) async throws {
    try await untilRoom("Missing background workspace") { window != nil && superview is WorkspaceView }
    guard let window, let content = window.contentView, let host = superview as? WorkspaceView else {
      throw Failure("Missing background canvas")
    }
    let peerWindow = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 1000, height: 720),
                              styleMask: [.borderless], backing: .buffered, defer: false)
    let peer = Board(frame: .zero)
    peerWindow.appearance = window.effectiveAppearance
    peerWindow.contentView = WorkspaceView(board: peer)
    defer {
      peer.dispose()
      peerWindow.contentView = nil
    }

    func find(_ view: NSView, _ id: String) -> NSView? {
      if view.identifier?.rawValue == id { return view }
      return view.subviews.lazy.compactMap { find($0, id) }.first
    }
    func click(_ id: String) throws {
      guard let button = find(host.rooms, id) as? NSButton, button.isEnabled, !button.isHiddenOrHasHiddenAncestor else {
        throw Failure("Missing room control: " + id)
      }
      button.performClick(nil)
    }

    open(folder.appendingPathComponent("Room pins.fig"))
    try await untilRoom("Room pin fixture did not open") { !busy && state?.rows.contains { $0.name == "Anchor layer" } == true }
    try click("room-panel")
    try click("room-share")
    try await untilRoom("Host did not share the canvas") { !busy && room?.hasDocument == true }
    guard let roomId = room?.id, let link = room?.link, let engine, let page = state?.page,
          let layer = state?.rows.first(where: { $0.name == "Anchor layer" }) else {
      throw Failure("Missing seeded canvas layer")
    }
    peer.joinRoom(link) {}
    try await untilRoom("Second native canvas did not join") {
      !peer.busy && peer.room?.hasDocument == true && peer.state?.page == page &&
        peer.state?.rows.contains { $0.id == layer.id } == true && room?.peers.count == 1
    }
    print("PASS native guest joined the host document")
    let initial = CGPoint(x: 196, y: 176)
    let moved = CGPoint(x: initial.x + 64, y: initial.y + 48)
    guard try !hasPin(self, tip: tip(on: self, at: initial)),
          try !hasPin(peer, tip: tip(on: peer, at: initial)) else { throw Failure("An empty room rendered a pin") }
    let initialName = room?.guestName ?? ""
    let _: Bool = try await engine.request(["op": "roomSetGuestName", "roomId": roomId, "name": "Native Amber"])
    guard let baseline = state, let remoteBaseline = peer.state,
          try await engine.addRoomComment(text: "Check the anchor", roomId: roomId, pageId: page, visit: baseline.visit, at: initial)
    else { throw Failure("Could not post anchored comment") }
    try await untilRoom("Comment did not reach both canvases") {
      !busy && !peer.busy && (state?.revision ?? 0) > baseline.revision &&
        (peer.state?.revision ?? 0) > remoteBaseline.revision && roomComments.count == 1 && peer.roomComments.count == 1
    }
    guard let thread = roomComments.first,
          try hasPin(self, tip: tip(on: self, at: initial)),
          try hasPin(peer, tip: tip(on: peer, at: initial)) else {
      throw Failure("Missing 32 pt native canvas pin at the posted tip")
    }
    print("PASS both native canvases drew a 32 pt pin at the anchor")
    if drag {
      try click("room-panel")
      try await testRoomsPinDrag(peer: peer, thread: thread, content: content)
      return
    }
    if threads {
      try await testRoomsPinThreads(peer: peer, first: thread, window: window, content: content,
                                    controls: host.rooms, initialName: initialName)
      return
    }

    if clusters {
      try await testRoomsPinClusters(peer: peer, thread: thread, content: content, click: click)
      return
    }

    let negative = trial.hasSuffix("negative")
    if negative { let _: Bool = try await engine.request(["op": "testDropRoomUpdates"]) }
    try await untilRoom("Author canvas was not ready to move the layer") { !busy }
    apply(["kind": "move", "id": layer.id, "x": layer.box.minX + 64, "y": layer.box.minY + 48])
    try await untilRoom("Author pin did not follow the moved layer") {
      try !busy && state?.rows.first(where: { $0.id == layer.id })?.box.minX == layer.box.minX + 64 &&
        hasPin(self, tip: tip(on: self, at: moved))
    }
    guard try !hasPin(self, tip: tip(on: self, at: initial)) else { throw Failure("Author kept the old pin") }
    print("PASS native room pins followed the layer on the author board")
    if negative {
      try await untilRoom("Negative control did not drop a Yjs update") {
        let drops: Int = try await engine.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      do {
        try await untilRoom("dropped Yjs update left the peer pin at the old tip", timeout: .seconds(2)) {
          try hasPin(peer, tip: tip(on: peer, at: moved))
        }
      } catch {
        guard try hasPin(peer, tip: tip(on: peer, at: initial)) else { throw Failure("Peer did not keep the old pin") }
        throw error
      }
      throw Failure("Negative control delivered the dropped move")
    }
    try await untilRoom("Peer pin did not follow the moved layer") { try hasPin(peer, tip: tip(on: peer, at: moved)) }
    guard try !hasPin(peer, tip: tip(on: peer, at: initial)) else { throw Failure("Peer kept the old pin") }

    let beforeZoom = tip(on: self, at: moved)
    wheelInput(at: CGPoint(x: beforeZoom.x + 80, y: beforeZoom.y + 44), dx: 0, dy: 24, flags: [.control])
    try await untilRoom("Canvas zoom did not finish") { !busy && (state?.paneCameras?.first ?? nil)?.zoom ?? 1 > 1 }
    let zoomed = tip(on: self, at: moved)
    guard zoomed != beforeZoom, try hasPin(self, tip: zoomed) else { throw Failure("Zoom did not move a fixed-size pin") }
    let canvas = panes.isEmpty ? singlePane.bounds : panes[0].bounds
    let overlap = CGPoint(x: canvas.midX - zoomed.x, y: canvas.minY + 35 - zoomed.y)
    let avatar = CGRect(x: canvas.midX + 15, y: canvas.minY + 11, width: 2, height: 2)
    func rulerSampleIsColorful() throws -> Bool {
      needsDisplay = true
      let bitmap = try capture(self, avatar)
      guard let pixel = bitmap.colorAt(x: 0, y: 0)?.usingColorSpace(.sRGB) else {
        throw Failure("Missing ruler overlap pixel")
      }
      return max(pixel.redComponent, pixel.greenComponent, pixel.blueComponent) -
        min(pixel.redComponent, pixel.greenComponent, pixel.blueComponent) > 0.16
    }
    panDrag = (0, overlap, false)
    guard rulersVisible, try !rulerSampleIsColorful() else { throw Failure("Native pin painted over the ruler") }
    hiddenRulers.insert(active)
    let uncoveredPin = try rulerSampleIsColorful()
    hiddenRulers.remove(active)
    guard uncoveredPin else { throw Failure("Ruler witness did not place the pin under the ruler") }
    print("PASS native ruler stayed above the pin during live pan")
    let pan = CGPoint(x: 60, y: 42)
    panDrag = (0, pan, false)
    needsDisplay = true
    let preview = tip(on: self, at: moved, pan: pan)
    guard try hasPin(self, tip: preview), try !hasPin(self, tip: zoomed) else {
      throw Failure("Live pan preview did not move the pin")
    }
    finishPan()
    try await untilRoom("Canvas pan did not finish") { !busy && tip(on: self, at: moved) != zoomed }
    let panned = tip(on: self, at: moved)
    guard abs(panned.x - preview.x) < 0.01, abs(panned.y - preview.y) < 0.01,
          try hasPin(self, tip: panned), try hasPin(peer, tip: tip(on: peer, at: moved)) else {
      throw Failure("Committed pan changed the pin size or the peer's projection")
    }
    print("PASS both peers' pins followed the layer and stayed 32 pt through zoom and live pan")
    guard let png = try capture(content, content.bounds).representation(using: .png, properties: [:]) else {
      throw Failure("Missing room pins PNG")
    }
    try png.write(to: folder.appendingPathComponent("native-rooms-pins.png"))

    func setResolved(_ resolved: Bool) async throws {
      guard let visit = state?.visit,
            try await setRoomCommentResolved(resolved, tab: roomCommentTab, roomId: roomId,
                                             pageId: page, visit: visit, threadId: thread.id) else {
        throw Failure(resolved ? "Resolve was refused" : "Reopen was refused")
      }
    }
    guard let openRevision = state?.revision else { throw Failure("Missing open canvas") }
    try await setResolved(true)
    try await untilRoom("Resolved pin did not disappear on both peers") {
      !busy && (state?.revision ?? 0) > openRevision && roomComments.isEmpty && peer.roomComments.isEmpty
    }
    let resolvedTip = tip(on: self, at: moved)
    let peerTip = tip(on: peer, at: moved)
    guard try !hasPin(self, tip: resolvedTip), try !hasPin(self, tip: resolvedTip, resolved: true),
          try !hasPin(peer, tip: peerTip), try !hasPin(peer, tip: peerTip, resolved: true) else {
      throw Failure("Resolved pin still rendered with the filter off")
    }
    try click("room-show-resolved")
    guard roomComments.first?.resolved == true, try hasPin(self, tip: tip(on: self, at: moved), resolved: true),
          peer.roomComments.isEmpty, try !hasPin(peer, tip: tip(on: peer, at: moved), resolved: true) else {
      throw Failure("Showing resolved pins was not local or did not use the resolved style")
    }
    guard let resolvedRevision = state?.revision else { throw Failure("Missing resolved canvas") }
    try await setResolved(false)
    try await untilRoom("Reopened pin did not return on both peers") {
      !busy && (state?.revision ?? 0) > resolvedRevision &&
        roomComments.first?.resolved == false && peer.roomComments.first?.resolved == false
    }
    guard try hasPin(self, tip: tip(on: self, at: moved)), try hasPin(peer, tip: tip(on: peer, at: moved)) else {
      throw Failure("Reopened pin did not render on both peers")
    }
    print("PASS resolution hid both pins, Show resolved revealed one locally, and Reopen restored both")

    guard let snapshot = state else { throw Failure("Missing room canvas before split") }
    let centered: Snapshot = try await engine.request(["op": "zoomPane", "revision": snapshot.revision,
      "visit": snapshot.visit, "index": 0, "camera": ["x": moved.x, "y": moved.y, "zoom": 1]])
    anchors.removeValue(forKey: 0)
    try show(centered)
    split(down: false)
    try await untilRoom("Canvas did not split") { !busy && state?.paneSelections?.count == 2 && state?.activePane == 1 }
    changePage(next: true)
    try await untilRoom("Split panes did not show separate pages") { !busy && state?.page != page }
    guard roomComments.isEmpty, try hasPin(self, tip: tip(on: self, at: moved, pane: 0)),
          try !hasPin(self, tip: tip(on: self, at: moved, pane: 1)) else {
      throw Failure("Pin leaked to the other split page or the inactive pane lost its pin")
    }
    print("PASS native split panes paint pins only on their own page; Share follows the active page")
    try click("room-leave")
    try await untilRoom("Native canvas did not leave the room") { !busy && room == nil }
    guard try !hasPin(self, tip: tip(on: self, at: moved, pane: 0)),
          try hasPin(peer, tip: tip(on: peer, at: moved)) else { throw Failure("Leaving did not clear only the departing canvas") }
    print("PASS native room pins cleared on leave")
  }

  private func chooseRoomThread(_ text: String, picker: NSPopUpButton) async throws {
    try await untilRoom("Thread picker did not become available") { !busy && picker.isEnabled }
    guard let index = picker.itemArray.firstIndex(where: { $0.title.contains(text) }),
          let menu = picker.menu else { throw Failure("Missing thread choice: " + text) }
    menu.performActionForItem(at: index)
    try await untilRoom("Share navigation did not settle") { !busy }
    guard picker.indexOfSelectedItem == index else { throw Failure("Share lost the selected thread") }
  }

  // Capture the sheet response without ordering a window onto the desktop.
  private func askPinDelete(_ thread: RoomComment, pane: Int = 0, from actions: NSMenu? = nil) throws
    -> (NSApplication.ModalResponse) -> Void {
    let present = presentRoomPinMenu, confirm = presentPinDeletion
    defer { presentRoomPinMenu = present; presentPinDeletion = confirm }
    var menu = actions
    var answer: ((NSApplication.ModalResponse) -> Void)?
    presentRoomPinMenu = { captured, _, _ in menu = captured }
    presentPinDeletion = { _, _, completion in answer = completion }
    if actions == nil {
      let origin = tip(on: self, at: CGPoint(x: thread.x, y: thread.y), pane: pane)
      try roomMouse(.rightMouseDown, at: CGPoint(x: origin.x + 16, y: origin.y - 16))
    }
    guard let item = menu?.item(withTitle: "Delete"), let action = item.action,
          NSApp.sendAction(action, to: item.target, from: item), let answer, let pending = pinDeletion,
          pending.target.pin.thread == thread.id, pending.target.pin.pane == pane else {
      throw Failure("Missing pin Delete confirmation for \(thread.text)")
    }
    let alert = pending.alert
    alert.layout()
    guard alert.messageText == "Delete comment?",
          alert.informativeText == "This removes the comment and all of its replies for everyone.",
          alert.buttons.map(\.title) == ["Cancel", "Delete"], alert.buttons[1].hasDestructiveAction,
          alert.buttons[1].keyEquivalent.isEmpty, alert.buttons[0].keyEquivalent == "\u{1b}",
          alert.window.defaultButtonCell == nil,
          alert.window.initialFirstResponder === alert.buttons[0] else {
      throw Failure("Unsafe pin Delete buttons or missing everyone warning")
    }
    return answer
  }

  private func escapePinDelete(_ dismiss: @escaping (NSApplication.ModalResponse) -> Void) throws {
    guard let sheet = pinDeletion?.alert.window, let cancel = pinDeletion?.alert.buttons.first,
          let escape = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
            windowNumber: sheet.windowNumber, context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
            isARepeat: false, keyCode: 53) else { throw Failure("Missing Escape event") }
    // Bridge the button to the captured response in place of the live sheet session.
    final class CancelTarget: NSObject {
      var answer: ((NSApplication.ModalResponse) -> Void)?
      @objc func cancelDelete(_ sender: NSButton) { answer?(.alertFirstButtonReturn) }
    }
    let receiver = CancelTarget()
    receiver.answer = dismiss
    cancel.target = receiver
    cancel.action = #selector(CancelTarget.cancelDelete(_:))
    guard withExtendedLifetime(receiver, { sheet.performKeyEquivalent(with: escape) }) else {
      throw Failure("Escape did not reach Cancel")
    }
  }

  private func testRoomsPinThreads(peer: Board, first: RoomComment, window: NSWindow, content: NSView,
                                   controls: RoomControls, initialName: String) async throws {
    func find(_ view: NSView, _ id: String) -> NSView? {
      if view.identifier?.rawValue == id { return view }
      return view.subviews.lazy.compactMap { find($0, id) }.first
    }
    func click(_ id: String) throws {
      guard let control = find(controls, id) as? NSButton, control.isEnabled, !control.isHiddenOrHasHiddenAncestor else {
        throw Failure("Missing room control: " + id)
      }
      control.performClick(nil)
    }
    guard let native = engine, let remote = peer.engine, let roomId = room?.id, let snapshot = state,
          let picker = find(controls, "room-reply-thread") as? NSPopUpButton,
          let input = find(controls, "room-reply-input") as? NSTextField,
          let send = find(controls, "room-reply-send") as? NSButton,
          let list = find(controls, "room-comment-list") as? NSTextView else {
      throw Failure("Missing native pin thread controls")
    }
    let page = first.pageId
    func setCamera(x: CGFloat, y: CGFloat) async throws {
      guard let state else { throw Failure("Missing camera snapshot") }
      let result: Snapshot = try await native.request(["op": "zoomPane", "revision": state.revision,
        "visit": state.visit, "index": 0, "camera": ["x": x, "y": y, "zoom": 1]])
      anchors.removeValue(forKey: 0)
      try show(result)
      content.layoutSubtreeIfNeeded()
    }
    func point(_ thread: RoomComment, pane index: Int = 0, dx: CGFloat = 16, dy: CGFloat = -16) -> CGPoint {
      content.layoutSubtreeIfNeeded()
      let pane = panes.isEmpty ? singlePane : panes[index]
      return CGPoint(x: pane.origin.x + thread.x * pane.scale + dx, y: pane.origin.y + thread.y * pane.scale + dy)
    }
    let press = pressRoomCanvas
    func editor(_ thread: RoomComment) -> NSTextView? {
      guard picker.selectedItem?.title.contains(thread.text) == true, !input.isHiddenOrHasHiddenAncestor,
            let editor = input.currentEditor() as? NSTextView, window.firstResponder === editor else { return nil }
      return editor
    }
    func type(_ text: String, in editor: NSTextView) {
      editor.selectAll(nil)
      editor.insertText(text, replacementRange: editor.selectedRange())
    }
    func capture(_ view: NSView, _ rect: CGRect) throws -> NSBitmapImageRep {
      guard let bitmap = view.bitmapImageRepForCachingDisplay(in: rect) else { throw Failure("Missing pin thread bitmap") }
      view.cacheDisplay(in: rect, to: bitmap)
      return bitmap
    }
    func edgeColor(_ thread: RoomComment) throws -> NSColor {
      let sample = point(thread, dy: -31)
      let area = CGRect(x: floor(sample.x) - 2, y: floor(sample.y) - 2, width: 4, height: 4)
      let bitmap = try capture(self, area)
      guard let color = bitmap.colorAt(x: bitmap.pixelsWide / 2, y: bitmap.pixelsHigh / 2)?.usingColorSpace(.sRGB)
      else { throw Failure("Missing pin outline pixel") }
      return color
    }
    // At the strict gap the two 32 pt pins still overlap by 4 pt.
    let peerRevision = peer.state?.revision
    guard try await native.addRoomComment(text: "Check spacing", roomId: roomId, pageId: page,
                                          visit: snapshot.visit, at: CGPoint(x: first.x + 28, y: first.y)) else {
      throw Failure("Could not create the second pin")
    }
    try await untilRoom("Both threads did not reach the room peers") {
      !busy && !peer.busy && state?.revision != snapshot.revision && peer.state?.revision != peerRevision &&
        roomComments.count == 2 && peer.roomComments.count == 2
    }
    guard let second = roomComments.first(where: { $0.id != first.id }), let top = roomComments.last else {
      throw Failure("Missing overlapping pin")
    }
    try click("room-panel")
    try await setCamera(x: first.x, y: first.y)
    guard input.isHiddenOrHasHiddenAncestor, list.isHiddenOrHasHiddenAncestor else {
      throw Failure("Share was not closed before the first pin click")
    }
    try await untilRoom("Board still refreshing before Pen") { !busy }
    armVector(.pen)
    try press(point(first, dx: -48))
    guard penDraft?.points.count == 1 else { throw Failure("Pen did not start beside the pin") }
    try press(point(first))
    guard drawTool == .pen, penDraft?.points.count == 2, window.firstResponder === self,
          list.isHiddenOrHasHiddenAncestor else {
      throw Failure("Clicking the pin intercepted the unfinished Pen path")
    }
    cancelOperation(nil)
    print("PASS active Pen added a vertex over the pin without opening Share")

    let idle = try edgeColor(first)
    try press(point(first))
    guard let field = editor(first), !list.isHiddenOrHasHiddenAncestor, !send.isEnabled else {
      throw Failure("Canvas pin did not open Share and focus its Reply field")
    }
    guard try edgeColor(first) != idle else { throw Failure("The selected pin did not draw a distinct outline") }
    print("PASS canvas pin opened Share, focused Reply and drew a selected outline")

    let reply = "Native reply from canvas"
    let negative = trial.hasSuffix("negative")
    if negative { let _: Bool = try await native.request(["op": "testDropRoomUpdates"]) }
    type(reply, in: field)
    try await untilRoom("Canvas reply never became sendable") { canPostRoomComment && send.isEnabled }
    let revisionBeforeReply = state?.revision
    let peerRevisionBeforeReply = peer.state?.revision
    field.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await untilRoom("Canvas reply did not post locally and clear its field") {
      list.string.contains(reply) && (input.currentEditor()?.string ?? input.stringValue).isEmpty
    }
    func delivered() -> Bool {
      peer.roomComments.first(where: { $0.id == first.id })?.replies.contains {
        $0.author == "Native Amber" && $0.text == reply
      } == true
    }
    if negative {
      try await untilRoom("Negative control did not drop a Yjs update") {
        let drops: Int = try await native.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      do {
        try await untilRoom("dropped Yjs update left the peer without the pin reply", timeout: .seconds(2), delivered)
      } catch {
        guard peer.roomComments.count == 2, peer.roomComments.allSatisfy({ $0.replies.isEmpty }) else { throw error }
        throw error
      }
      throw Failure("Negative control delivered the dropped pin reply")
    }
    try await untilRoom("Pin reply did not reach the peer under its thread", delivered)
    // The comment list can update before the board accepts the new revision.
    try await untilRoom("Board still refreshing after the pin reply") {
      !busy && state?.revision != revisionBeforeReply && !peer.busy && peer.state?.revision != peerRevisionBeforeReply
    }
    print("PASS pin reply reached the peer under the selected thread")

    content.layoutSubtreeIfNeeded()
    guard let png = try capture(content, content.bounds).representation(using: .png, properties: [:]) else {
      throw Failure("Missing selected pin PNG")
    }
    try png.write(to: folder.appendingPathComponent("native-rooms-pin-threads.png"))
    guard let firstEditor = editor(first) else { throw Failure("Posting lost Reply focus") }
    type("Keep anchor draft", in: firstEditor)
    try press(point(first, dx: 30))
    if top.id == first.id {
      guard picker.indexOfSelectedItem == 0 else { throw Failure("Click through the top pin selected the lower pin") }
    } else {
      guard editor(top) != nil else { throw Failure("Overlapping pins did not select the top pin") }
    }
    if editor(second) == nil { try press(point(second)) }
    guard let secondEditor = editor(second), secondEditor.string.isEmpty else {
      throw Failure("Switching pins carried the first thread's draft to the second")
    }
    type("Keep spacing draft", in: secondEditor)
    try press(point(first))
    guard editor(first)?.string == "Keep anchor draft" else { throw Failure("First pin lost its draft on switch") }
    try press(point(first))
    guard picker.indexOfSelectedItem == 0, input.isHiddenOrHasHiddenAncestor, try edgeColor(first) == idle else {
      throw Failure("Clicking the active pin did not clear selection and outline")
    }
    try press(point(first))
    guard editor(first)?.string == "Keep anchor draft" else { throw Failure("Toggling the first pin lost its draft") }
    guard let search = find(controls, "room-comment-search") as? NSSearchField,
          search.accessibilityLabel() == "Search comments", !search.isHiddenOrHasHiddenAncestor,
          let searchIndex = controls.stops.firstIndex(of: search),
          controls.stops.dropFirst(searchIndex + 1).first?.identifier?.rawValue == "room-show-resolved",
          let pageInput = find(controls, "room-comment-input") as? NSTextField,
          window.makeFirstResponder(pageInput), let pageEditor = pageInput.currentEditor() as? NSTextView else {
      throw Failure("Missing native Share search before Show resolved")
    }
    type("Page draft", in: pageEditor)
    guard let before = state, let peerBefore = peer.state,
          window.makeFirstResponder(search), let query = search.currentEditor() as? NSTextView else {
      throw Failure("Could not focus native Share search")
    }
    guard let sort = find(controls, "room-comment-sort") as? NSPopUpButton,
          sort.accessibilityLabel() == "Filter and sort", sort.itemTitles == ["Newest first", "Oldest first"],
          sort.indexOfSelectedItem == 0, sort.isEnabled, !sort.isHiddenOrHasHiddenAncestor,
          searchIndex > 0, controls.stops[searchIndex - 1] === sort, let sortMenu = sort.menu else {
      throw Failure("Missing native Share thread sorting")
    }
    // The deleted first thread and a live thread on the other page precede both posts.
    let numbers = ["Check margins": 2, first.text: 3, second.text: 4, "Zulu": 5, "Alpha": 6]
    func checkOrder(_ expected: [String], pageName: String = "Anchor review") throws {
      let rows = list.string.components(separatedBy: "\n\n")
      let options = picker.itemArray.dropFirst().filter { !$0.isHidden }
      guard rows.count == expected.count, options.count == expected.count,
            zip(rows, expected).allSatisfy({ $0.contains($1) }),
            zip(options, expected).allSatisfy({ $0.title.contains($1) }) else {
        throw Failure("Wrong Share list or Reply order for " + expected.joined(separator: ", "))
      }
      for (index, text) in expected.enumerated() {
        let row = rows[index], item = options[index]
        guard let number = numbers[text], row.hasPrefix("#\(number) · \u{2068}\(pageName)\u{2069}"),
              item.title.hasPrefix("#\(number) ") else {
          throw Failure("Wrong Share number or page for \(text): \(row) / \(item.title)")
        }
      }
    }
    guard let onlyPage = find(controls, "room-only-page") as? NSButton, onlyPage.state == .off,
          onlyPage.title == "Only current page", controls.stops.dropFirst(searchIndex + 3).first === onlyPage,
          let margins = room?.comments?.threads.first(where: { $0.id == "other" }),
          list.string.contains("#2 · \u{2068}Second page\u{2069}"),
          picker.itemArray.last?.title.contains(margins.text) == true else {
      throw Failure("Missing Only current page or default all-page Share results")
    }
    guard let hide = find(controls, "room-hide-comments") as? NSButton, hide.state == .off,
          hide.title == "Hide comments", controls.stops.dropFirst(searchIndex + 4).first === hide else {
      throw Failure("Missing native Hide comments in Share")
    }
    try click("room-only-page")
    try checkOrder([second.text, first.text])
    // Exercise equal start times without depending on two real posts sharing a millisecond.
    let savedComments = native.room?.comments
    let tied = ["Zulu", "Alpha"].enumerated().map { index, title -> [String: Any] in
      ["id": title, "pageId": page, "number": 5 + index, "displayPageName": "Anchor review",
       "author": "Ada", "text": title, "createdAt": "9999-01-01T00:00:00.000Z",
       "x": 0, "y": 0, "fill": ["r": 1, "g": 0, "b": 0, "a": 1], "resolved": false, "replies": []]
    }
    let original = roomComments
    func appendTies(_ records: [[String: Any]]) throws {
      let data = try JSONSerialization.data(withJSONObject: records)
      let extra = try JSONDecoder().decode([RoomComment].self, from: data)
      native.room?.comments = .init(threads: original + extra)
    }
    try appendTies(tied)
    try checkOrder(["Zulu", "Alpha", second.text, first.text])
    // An intervening off-page start shifts both late numbers, leaving the picker IDs in place.
    var shifted = tied
    shifted[0]["number"] = 6
    shifted[1]["number"] = 7
    try appendTies(shifted)
    guard list.string.hasPrefix("#6 · "), picker.item(at: 1)?.title.hasPrefix("#6 ") == true,
          picker.item(at: 2)?.title.hasPrefix("#7 ") == true else {
      throw Failure("Reply retained stale numbers for the same thread IDs")
    }
    try appendTies(tied)
    sortMenu.performActionForItem(at: 1)
    try checkOrder([first.text, second.text, "Zulu", "Alpha"])
    native.room?.comments = savedComments
    try checkOrder([first.text, second.text])
    guard sort.indexOfSelectedItem == 1, picker.indexOfSelectedItem == 1,
          input.stringValue == "Keep anchor draft", pageInput.stringValue == "Page draft",
          try edgeColor(first) != idle else { throw Failure("Sorting changed selection, drafts or pin") }
    guard let sortedPNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing sorted Share PNG") }
    try sortedPNG.write(to: folder.appendingPathComponent("native-rooms-thread-sort.png"))
    func searchFor(_ text: String, _ expected: [RoomComment]) throws {
      type(text, in: query)
      content.layoutSubtreeIfNeeded()
      let options = picker.itemArray.dropFirst().filter { !$0.isHidden }
      guard options.count == expected.count, expected.allSatisfy({ thread in
        list.string.contains(thread.text) && options.contains { $0.title.contains(thread.text) }
      }), [first, second].allSatisfy({ list.string.contains($0.text) == expected.contains($0) }),
        window.firstResponder === query else { throw Failure("Wrong Share matches for " + text) }
    }
    try searchFor("  SPACİNG  ", [second])
    sortMenu.performActionForItem(at: 0)
    try checkOrder([second.text])
    guard picker.selectedItem?.title.contains(first.text) == true, input.stringValue == "Keep anchor draft",
          roomPins(in: singlePane, index: 0, page: page, pan: .zero).pins.count == 2,
          try edgeColor(first) != idle else { throw Failure("Search changed the selected pin or reply target") }
    try searchFor("from canvas", [first])
    for term in ["amber", "Anchor layer", "anchor revıew", "   "] { try searchFor(term, [first, second]) }
    guard let mine = find(controls, "room-only-mine") as? NSButton, mine.state == .off,
          mine.title == "Only my threads", controls.stops.dropFirst(searchIndex + 2).first === mine,
          let name = find(controls, "room-guest-name") as? NSTextField, let action = name.action,
          let fallback = peer.room?.guestName, fallback != "Guest", !fallback.isEmpty else {
      throw Failure("Missing native Only my threads or generated guest name")
    }
    func rename(_ value: String, to expected: String) async throws {
      name.stringValue = value
      guard name.sendAction(action, to: name.target) else { throw Failure("Guest name did not commit") }
      try await untilRoom("Guest name did not refresh") { room?.guestName == expected }
    }
    try click("room-only-mine")
    try searchFor("", [first, second])
    try checkOrder([second.text, first.text])
    sortMenu.performActionForItem(at: 1)
    try checkOrder([first.text, second.text])
    try await rename("native amber", to: "native amber")
    guard list.string == "No comments match.", picker.itemArray.dropFirst().allSatisfy(\.isHidden),
          picker.selectedItem?.title.contains(first.text) == true,
          roomPins(in: singlePane, index: 0, page: page, pan: .zero).pins.count == 2,
          try edgeColor(first) != idle else { throw Failure("Only my threads ignored case or changed pins") }
    try await rename("  Native Amber  ", to: "Native Amber")
    guard list.string.contains(second.text) else { throw Failure("Rename did not restore a started thread") }
    try await rename("   ", to: initialName)
    guard name.stringValue.split(separator: " ").count == 2, list.string == "No comments match." else {
      throw Failure("Clearing the guest name did not restore the generated name")
    }
    try await rename("Peer Indigo", to: "Peer Indigo")
    guard list.string == "No comments match." else { throw Failure("Matched before participation") }
    let restored = Board(frame: .zero)
    defer { restored.dispose() }
    let restoredControls = RoomControls(board: restored)
    guard let restoredPage = find(restoredControls, "room-only-page") as? NSButton,
          restoredPage.state == .on else { throw Failure("Only current page preference was not restored") }
    guard let restoredSort = find(restoredControls, "room-comment-sort") as? NSPopUpButton,
          restoredSort.indexOfSelectedItem == 1 else { throw Failure("Oldest first was not restored") }
    guard let restoredFilter = find(restoredControls, "room-only-mine") as? NSButton,
          restoredFilter.state == .on else { throw Failure("Only my threads preference was not restored") }
    try click("room-hide-comments")
    guard hide.state == .on, roomPins(in: singlePane, index: 0, page: page, pan: .zero).pins.isEmpty else {
      throw Failure("Hide comments left a pin on the canvas")
    }
    try searchFor("Adjusted", [])
    query.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    guard list.string == "No comments match.", window.firstResponder === query else {
      throw Failure("Empty search or Enter changed Share")
    }
    guard let after = state, after.revision == before.revision, after.visit == before.visit,
          after.paneCameras == before.paneCameras, after.paneSelections == before.paneSelections,
          after.dirty == before.dirty, after.undo == before.undo, after.redo == before.redo else {
      throw Failure("Share filters changed the document or canvas")
    }
    guard peer.state?.revision == peerBefore.revision, peer.state?.paneCameras == peerBefore.paneCameras else {
      throw Failure("Share filters changed the peer's document or camera")
    }
    let range = NSRange(location: 2, length: 3)
    query.setSelectedRange(range)
    let _: Bool = try await remote.request(["op": "roomSetGuestName", "roomId": roomId, "name": "Peer Indigo"])
    guard try await remote.addRoomReply(text: "Adjusted the layout", roomId: roomId, pageId: page,
                                        visit: peerBefore.visit, threadId: first.id, replyToResolved: false) else {
      throw Failure("Could not post the matching peer reply")
    }
    try await untilRoom("Matching peer reply did not reveal the thread") {
      !busy && !peer.busy && list.string.contains("Adjusted the layout") && !list.string.contains(second.text)
    }
    guard window.firstResponder === query, query.string == "Adjusted", query.selectedRange() == range,
          pageInput.stringValue == "Page draft", input.stringValue == "Keep anchor draft",
          let peerControls = (peer.superview as? WorkspaceView)?.rooms,
          let peerList = find(peerControls, "room-comment-list") as? NSTextView,
          peerList.string.contains(margins.text), !list.string.contains(margins.text),
          peerList.string.contains(second.text), peerList.string.contains("Adjusted the layout") else {
      throw Failure("Peer reply changed search focus, drafts or the other peer's list")
    }
    guard hide.state == .on, let peerHide = find(peerControls, "room-hide-comments") as? NSButton,
          peerHide.state == .off, peer.roomPins(in: peer.singlePane, index: 0, page: page, pan: .zero).pins.count == 2
    else { throw Failure("Hide comments leaked to the other peer") }
    try click("room-hide-comments")
    content.layoutSubtreeIfNeeded()
    guard let searchPNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing search PNG") }
    try searchPNG.write(to: folder.appendingPathComponent("native-rooms-search.png"))
    try searchFor("spacing", [])
    try searchFor("", [first])
    guard let peerMine = find(peerControls, "room-only-mine") as? NSButton, peerMine.state == .off,
          mine.state == .on, let minePNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Only my threads leaked to the peer or failed to capture") }
    try minePNG.write(to: folder.appendingPathComponent("native-rooms-my-threads.png"))
    try click("room-only-mine")
    try checkOrder([first.text, second.text])
    guard let peerSort = find(peerControls, "room-comment-sort") as? NSPopUpButton,
          peerSort.indexOfSelectedItem == 0, peerList.string.hasPrefix("#4 · "),
          peerList.string.components(separatedBy: "\n\n").first?.contains(second.text) == true,
          peerList.string.contains("\n\n#3 · "),
          picker.selectedItem?.title.contains(first.text) == true, input.stringValue == "Keep anchor draft" else {
      throw Failure("Peer reply reordered Share or lost the selected thread")
    }
    try click("room-only-mine")
    try searchFor("indigo", [first])
    try await chooseRoomThread(first.text, picker: picker)
    guard editor(first)?.string == "Keep anchor draft" else { throw Failure("Filtered result lost Reply focus") }
    try click("room-hide-comments")
    try await chooseRoomThread(first.text, picker: picker)
    guard window.firstResponder === picker, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("Hidden result focus \(String(describing: window.firstResponder)), Reply hidden \(input.isHiddenOrHasHiddenAncestor)")
    }
    print("PASS native Share searched text, authors and anchors with local pins, drafts and live reply focus")
    guard let visit = peer.state?.visit, let revision = state?.revision else {
      throw Failure("Missing remote resolution snapshot")
    }
    let resolved: Bool = try await remote.request(["op": "roomResolveComment", "roomId": roomId,
                                                   "pageId": page, "visit": visit, "threadId": first.id])
    guard resolved else { throw Failure("Peer could not resolve the first thread") }
    try await untilRoom("Remote resolution did not clear the selected thread") {
      !busy && (state?.revision ?? 0) > revision && roomComments.count == 1 &&
        picker.indexOfSelectedItem == 0 && input.isHiddenOrHasHiddenAncestor
    }
    guard list.string == "No comments match." else { throw Failure("Search included a hidden resolved reply") }
    try click("room-hide-comments")
    guard selectedRoomPin == nil, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("Showing pins reopened a remotely resolved thread")
    }
    print("PASS hidden Share received the peer reply and rejected the resolved target")
    try click("room-show-resolved")
    try checkOrder([first.text])
    guard list.string.contains(first.text), !list.string.contains(second.text) else {
      throw Failure("Show resolved ignored the active search")
    }
    try click("room-show-resolved")
    guard window.makeFirstResponder(search), let clear = search.currentEditor() as? NSTextView else {
      throw Failure("Could not return to search")
    }
    clear.selectAll(nil)
    clear.deleteBackward(nil)
    guard list.string == "No comments match." else { throw Failure("Clearing search cleared Only my threads") }
    try click("room-only-mine")
    print("PASS native Only my threads followed names, live replies, search and resolution locally")
    try checkOrder([second.text])
    guard list.string.contains(second.text), !list.string.contains(first.text) else {
      throw Failure("Clearing search did not restore the open list")
    }
    print("PASS native Share combined search with remote resolution and Show resolved")
    try await untilRoom("Board still refreshing after search") { !busy }
    try press(point(second))
    guard editor(second)?.string == "Keep spacing draft" else { throw Failure("Remote resolution lost the other draft") }
    try click("room-show-resolved")
    try checkOrder([first.text, second.text])
    sortMenu.performActionForItem(at: 0)
    try checkOrder([second.text, first.text])
    guard editor(second)?.string == "Keep spacing draft", pageInput.stringValue == "Page draft" else {
      throw Failure("Sorting resolved comments changed the active draft")
    }
    print("PASS native Share sorted by start time with stable ties, filters, live replies and local drafts")
    try press(point(first))
    guard editor(first)?.string == "Keep anchor draft" else { throw Failure("Resolved pin lost its reply draft") }
    try click("room-show-resolved")
    guard picker.indexOfSelectedItem == 0, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("Hiding resolved pins did not clear the selected thread")
    }
    print("PASS overlap, toggle, pin switches and remote resolution preserved independent drafts")

    try click("room-panel")
    content.layoutSubtreeIfNeeded()
    try await setCamera(x: second.x, y: second.y + singlePane.bounds.height / 2 - 28)
    let covered = point(second)
    guard rulersVisible, (0..<20).contains(covered.y - singlePane.bounds.minY) else {
      throw Failure("Ruler witness missed the top ruler")
    }
    try press(covered)
    guard list.isHiddenOrHasHiddenAncestor else { throw Failure("Ruler click opened the pin underneath") }
    toggleCanvasAid("view-rulers")
    try press(covered)
    toggleCanvasAid("view-rulers")
    guard editor(second)?.string == "Keep spacing draft" else {
      throw Failure("Ruler witness did not click a real pin with the ruler hidden")
    }
    print("PASS ruler blocked the pin click; hiding it made the same point clickable")

    try await setCamera(x: second.x, y: second.y)
    split(down: false)
    try await untilRoom("Canvas did not activate its new split pane") {
      !busy && state?.activePane == 1 && state?.paneSelections?.count == 2
    }
    changePage(next: true)
    try await untilRoom("Split panes did not show separate pages") { !busy && state?.page != page }
    try checkOrder(["Check margins"], pageName: "Second page")
    guard window.makeFirstResponder(search), let otherPage = search.currentEditor() as? NSTextView else {
      throw Failure("Could not search the second page")
    }
    type("Former name", in: otherPage)
    try checkOrder(["Check margins"], pageName: "Second page")
    content.layoutSubtreeIfNeeded()
    guard let pagePNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing second page Share PNG") }
    try pagePNG.write(to: folder.appendingPathComponent("native-rooms-thread-numbers.png"))
    type("spacing", in: otherPage)
    guard list.string == "No comments match.", picker.isHidden else {
      throw Failure("Search leaked a thread from the other page")
    }
    try press(point(second, pane: 1))
    guard state?.activePane == 1, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("Pin hit testing leaked onto a different split page")
    }
    try await untilRoom("Other-page click did not finish") { !busy }
    try press(point(second))
    try await untilRoom("Inactive-pane pin did not activate its page and focus Reply") {
      !busy && state?.activePane == 0 && state?.page == page && editor(second)?.string == "Keep spacing draft"
    }
    guard search.stringValue == "spacing", list.string.contains(second.text) else {
      throw Failure("Search did not follow the active page")
    }
    try checkOrder([second.text])
    print("PASS native Share kept document numbers across pages, deletion, filters and sorts")
    guard window.makeFirstResponder(search), let restored = search.currentEditor() as? NSTextView else {
      throw Failure("Could not clear the first page search")
    }
    restored.selectAll(nil)
    restored.deleteBackward(nil)
    print("PASS inactive-pane pin activated its own page and focused Reply with its draft")

    var menu: NSMenu?
    let present = presentRoomPinMenu
    presentRoomPinMenu = { captured, _, _ in menu = captured }
    defer { presentRoomPinMenu = present }
    func pinItem(_ title: String) throws -> NSMenuItem {
      menu = nil
      try roomMouse(.rightMouseDown, at: point(second))
      guard let menu, menu.items.map(\.title) == [title, "Copy text", "", "Delete", "", "Hide comments"],
            let item = menu.items.first, menu.items[2].isSeparatorItem, menu.items[4].isSeparatorItem,
            menu.items.allSatisfy({ $0.isSeparatorItem || $0.isEnabled }), roomPinPress == nil else {
        throw Failure("Missing Delete between Copy text and Hide comments")
      }
      return item
    }
    func sendPinAction(_ item: NSMenuItem) throws {
      guard let action = item.action, NSApp.sendAction(action, to: item.target, from: item) else {
        throw Failure("Missing pin action \(item.title)")
      }
    }
    let clipboard = roomWitnessPasteboard
    defer { clipboard.releaseGlobally() }
    func copyItem() throws -> NSMenuItem {
      guard let item = menu?.item(withTitle: "Copy text") else { throw Failure("Missing pin Copy text") }
      return item
    }
    func checkCopy(resolved: Bool, fault: CopyFault? = nil, liveBody: String? = nil) throws {
      guard let before = state, let comments = native.room?.comments,
            let thread = comments.threads.first(where: { $0.id == second.id }), thread.resolved == resolved else {
        throw Failure("Wrong thread before Copy text")
      }
      _ = try pinItem(resolved ? "Reopen" : "Resolve")
      let copy = try copyItem()
      // Imported bodies can be empty or contain whitespace that posting would trim.
      // Change the projection after opening the menu to catch a captured excerpt.
      if let liveBody {
        let updated = RoomComment(id: thread.id, pageId: thread.pageId, author: thread.author, text: liveBody,
          createdAt: thread.createdAt, number: thread.number, pageName: thread.pageName,
          displayPageName: thread.displayPageName, nodeName: thread.nodeName, x: thread.x, y: thread.y,
          fill: thread.fill, resolved: thread.resolved, replies: thread.replies)
        native.room?.comments = .init(threads: comments.threads.map { $0.id == thread.id ? updated : $0 })
      }
      defer { if liveBody != nil { native.room?.comments = comments } }
      let prior = native.room?.comments
      clipboard.clearContents()
      guard clipboard.setString("Previous", forType: .string) else { throw Failure("Could not seed test clipboard") }
      let change = clipboard.changeCount
      copyFault = fault
      try sendPinAction(copy)
      let expected: String
      switch fault {
      case .stage: expected = "Previous"
      case .lostOwnership: expected = "New owner"
      default: expected = liveBody ?? thread.text
      }
      guard copyFault == nil, (clipboard.changeCount == change) == (fault == .stage),
            clipboard.string(forType: .string)?.utf8.elementsEqual(expected.utf8) == true,
            clipboard.pasteboardItems?.count == 1, clipboard.pasteboardItems?.first?.types == [.string] else {
        throw Failure("Wrong plain text or clipboard change after pin Copy text (fault: \(String(describing: fault)))")
      }
      guard let after = state, !busy, after.revision == before.revision, after.dirty == before.dirty,
            after.undo == before.undo, after.redo == before.redo, after.activePane == before.activePane,
            after.paneSelections == before.paneSelections, after.paneCameras == before.paneCameras,
            native.room?.comments == prior, selectedRoomPin?.thread == second.id, window.firstResponder === self,
            !input.isHiddenOrHasHiddenAncestor, input.stringValue == "Keep spacing draft",
            pageInput.stringValue == "Page draft" else { throw Failure("Pin copy changed focus, drafts or document") }
    }
    func waitForResolution(_ resolved: Bool, after revision: Int) async throws {
      try await untilRoom("Pin resolution did not converge") {
        !busy && !peer.busy && (state?.revision ?? 0) > revision &&
          [self, peer].allSatisfy { board in
            board.room?.comments?.threads.first(where: { $0.id == second.id })?.resolved == resolved
          }
      }
    }
    func peerResolves(_ value: Bool) async throws {
      guard let revision = state?.revision, let visit = peer.state?.visit,
            try await remote.setRoomCommentResolved(value, roomId: roomId, pageId: page,
                                                     visit: visit, threadId: second.id) else {
        throw Failure("Peer could not change pin resolution")
      }
      try await waitForResolution(value, after: revision)
    }
    try click("room-show-resolved")
    let held = try pinItem("Resolve")
    try await peerResolves(true)
    guard let replacement = menu?.items.first, replacement.title == "Reopen", held.menu == nil,
          input.stringValue == "Keep spacing draft", peer.roomComments.isEmpty else {
      throw Failure("Peer Resolve did not replace the held pin action")
    }
    try await peerResolves(false)
    guard menu?.items.first?.title == "Resolve", replacement.menu == nil else {
      throw Failure("Peer Reopen did not replace the held pin action")
    }
    // Even after a round trip, the original Resolve must be inert.
    try sendPinAction(held)
    guard !busy else { throw Failure("A held Resolve survived the peer round trip") }
    try click("room-show-resolved")
    _ = try pinItem("Resolve")
    let staleCopy = try copyItem()
    guard let staleDelete = menu?.item(withTitle: "Delete") else { throw Failure("Missing Delete") }
    let change = clipboard.changeCount
    try await peerResolves(true)
    guard menu?.items.isEmpty == true, selectedRoomPin == nil, input.isHiddenOrHasHiddenAncestor,
          window.firstResponder === self else { throw Failure("Remote Resolve left a hidden pin menu or draft open") }
    try await peerResolves(false)
    try sendPinAction(staleCopy)
    guard clipboard.changeCount == change else { throw Failure("Dismissed pin copied after peer Reopen") }
    try sendPinAction(staleDelete)
    guard pinDeletion == nil else { throw Failure("Dismissed pin offered Delete after peer Reopen") }
    let obsolete = try askPinDelete(second)
    try await peerResolves(true)
    guard pinDeletion == nil else { throw Failure("Remote Resolve left a hidden pin confirmation open") }
    try await peerResolves(false)
    let freshPrompt = try askPinDelete(second)
    obsolete(.alertSecondButtonReturn)
    guard !busy, pinDeletion != nil else { throw Failure("Obsolete confirmation affected a new prompt") }
    freshPrompt(.cancel)
    try press(point(second))
    guard editor(second)?.string == "Keep spacing draft" else { throw Failure("Remote Resolve lost the draft") }
    print("PASS peer resolution replaced stale pin actions and dismissed the hidden menu")

    paneCommand("focusPane", index: 1)
    try await untilRoom("Missing inactive pin page") { !busy && state?.page == margins.pageId }
    let resolve = try pinItem("Resolve")
    guard let visit = state?.paneVisits?[0] else { throw Failure("Missing pin pane visit") }
    do {
      _ = try await native.setRoomCommentResolved(true, roomId: roomId, pageId: page,
                                                visit: visit + 1, threadId: second.id, pane: 0)
      throw Failure("Inactive pin accepted a stale visit")
    } catch {
      guard error.localizedDescription.contains("Page changed") else { throw error }
    }
    // Hold the peer refresh while AppKit dispatches the still-valid item.
    var refreshing = false
    var releaseRefresh = false
    native.witnessNativeReply = { request in
      guard request["op"] as? String == "automationSnapshot" else { return }
      native.witnessNativeReply = nil
      refreshing = true
      while !releaseRefresh { try? await Task.sleep(for: .milliseconds(10)) }
    }
    defer { releaseRefresh = true; native.witnessNativeReply = nil }
    guard let splitBefore = state, let peerVisit = peer.state?.visit,
          try await remote.addRoomReply(text: "Spacing reviewed", roomId: roomId, pageId: page,
                                       visit: peerVisit, threadId: second.id, replyToResolved: false) else {
      throw Failure("Could not reply while Resolve was open")
    }
    try await untilRoom("Peer reply missed the menu target") {
      refreshing && busy &&
        room?.comments?.threads.first(where: { $0.id == second.id })?.replies.last?.text == "Spacing reviewed"
    }
    guard resolve.menu === menu else { throw Failure("Reply replaced a valid Resolve") }
    try sendPinAction(resolve)
    releaseRefresh = true
    try await waitForResolution(true, after: splitBefore.revision + 1)
    guard state?.activePane == 0, state?.page == page, window.firstResponder === self,
          state?.paneCameras == splitBefore.paneCameras, state?.paneSelections == splitBefore.paneSelections,
          roomComments.isEmpty, peer.roomComments.isEmpty, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("Inactive pin Resolve missed its pane or changed the split")
    }
    try click("room-show-resolved")
    try press(point(second))
    guard editor(second)?.string == "Keep spacing draft", let resolvedState = state else {
      throw Failure("Menu Resolve lost the reply draft")
    }
    try checkCopy(resolved: true)
    guard window.makeFirstResponder(search), let field = search.currentEditor() as? NSTextView,
          field.readSelection(from: clipboard), field.string == second.text else {
      throw Failure("Could not paste resolved pin text into Search")
    }
    content.layoutSubtreeIfNeeded()
    guard let copyPNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing copied pin PNG") }
    try copyPNG.write(to: folder.appendingPathComponent("native-rooms-pin-copy.png"))
    field.selectAll(nil)
    field.deleteBackward(nil)
    try checkCopy(resolved: true, fault: .stage)
    try checkCopy(resolved: true, fault: .write)
    try checkCopy(resolved: true, fault: .lostOwnership)
    let cancelDelete = try askPinDelete(second)
    cancelDelete(.alertFirstButtonReturn)
    guard !busy, pinDeletion == nil, state?.revision == resolvedState.revision,
          state?.dirty == resolvedState.dirty, state?.undo == resolvedState.undo, state?.redo == resolvedState.redo,
          input.stringValue == "Keep spacing draft", pageInput.stringValue == "Page draft",
          selectedRoomPin?.thread == second.id, window.firstResponder === self else {
      throw Failure("Cancel changed the resolved thread, focus or drafts")
    }
    let reopen = try pinItem("Reopen")
    guard let resolvedPNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing resolved pin PNG") }
    try resolvedPNG.write(to: folder.appendingPathComponent("native-rooms-pin-resolution.png"))
    try sendPinAction(reopen)
    try await waitForResolution(false, after: resolvedState.revision)
    try click("room-show-resolved")
    guard roomComments.map(\.id) == [second.id], peer.roomComments.map(\.id) == [second.id],
          selectedRoomPin?.thread == second.id, input.stringValue == "Keep spacing draft",
          pageInput.stringValue == "Page draft", window.firstResponder === self else {
      throw Failure("Menu Reopen lost a pin, draft or canvas focus")
    }
    print("PASS inactive pin Resolve and Reopen preserved a concurrent reply, drafts and pane focus")

    func savePins(_ suffix: String) async throws {
      for (board, prefix) in [(self, "native"), (peer, "peer")] {
        Self.roomSaveName = "\(prefix)-pin-\(suffix).fig"
        let copy = folder.appendingPathComponent(Self.roomSaveName)
        board.saveCopy()
        try await untilRoom("Pin thread scoped save was not acknowledged") {
          !board.busy && board.state?.dirty == false && FileManager.default.fileExists(atPath: copy.path)
        }
      }
    }
    try await savePins("threads-copy")
    print("PASS both native pin thread peers saved scoped FIG copies")
    try checkCopy(resolved: false)
    try checkCopy(resolved: false, liveBody: "  **Ship it**\r\n[Proof](/details)  ")
    try checkCopy(resolved: false, liveBody: "")
    print("PASS native Copy text kept open and resolved pin bodies exact, drafts and focus through refusal")

    // Follow the peer offscreen in the right pane. Share should navigate
    // this pane, even though the left pane already shows the chosen pin.
    paneCommand("focusPane", index: 1)
    try await untilRoom("Missing second pane for Share") { !busy && state?.activePane == 1 }
    guard let peerID = room?.peers.first?.peerId, let other = peer.state,
          let comment = find(controls, "room-comment-input") as? NSTextField else {
      throw Failure("Missing Share peer or page comment field")
    }
    // Remember a distinct zoom on each page of the right pane.
    paneCommand("zoomPane", index: 1, zoom: 2)
    try await untilRoom("Missing second page zoom") { !busy && state?.paneCameras?[1]?.zoom == 2 }
    guard pageInput.stringValue.isEmpty, window.makeFirstResponder(pageInput),
          let pageField = pageInput.currentEditor() as? NSTextView else {
      throw Failure("Page draft leaked to the second page")
    }
    type("Margins page draft", in: pageField)
    try click("room-only-page")
    guard list.string.contains(second.text), list.string.contains(margins.text),
          !list.string.contains(first.text) else { throw Failure("Wrong open threads across pages") }
    selectLayers("selectAll")
    try await untilRoom("Missing source selection") { !busy && state?.selection.count == 1 }
    guard let origin = state else { throw Failure("Missing source visit") }
    for (id, thread, visit, reason) in [
      (roomId + "-other", second.id, origin.visit, "Room changed"),
      (roomId, margins.id, origin.visit, "Thread changed"),
      (roomId, "gone", origin.visit, "Thread changed"),
      (roomId, second.id, origin.visit + 1, "Page changed"),
    ] {
      do {
        let _: Snapshot = try await native.request(["op": "roomViewport", "roomId": id, "threadId": thread,
          "pageId": second.pageId, "visit": visit, "revision": origin.revision])
        throw Failure("Share accepted invalid thread navigation")
      } catch {
        guard error.localizedDescription.contains(reason) else { throw error }
      }
    }
    func crossPage(_ thread: RoomComment, zoom: CGFloat, pageDraft: String, reply: String?) async throws {
      guard let source = state, source.page != thread.pageId else { throw Failure("Expected an off-page result") }
      try await chooseRoomThread(thread.text, picker: picker)
      content.layoutSubtreeIfNeeded()
      let tip = point(thread, pane: 1, dx: 0, dy: 0)
      let pane = panes[1]
      guard let result = state, result.page == thread.pageId, result.activePane == 1,
            result.selection.isEmpty, result.visit != source.visit, pane.scale == zoom,
            abs(tip.x - pane.bounds.midX) < 0.01, abs(tip.y - pane.bounds.midY) < 0.01 else {
        throw Failure("Share did not switch and center \(thread.text) at \(zoom) in the active pane")
      }
      guard pageInput.stringValue == pageDraft else { throw Failure("Cross-page Share lost the page draft") }
      if let reply {
        guard selectedRoomPin?.thread == thread.id, editor(thread)?.string == reply else {
          throw Failure("Cross-page Share lost Reply focus or drafts for \(thread.text)")
        }
      } else {
        guard hide.state == .on, window.firstResponder === picker, selectedRoomPin == nil,
              input.isHiddenOrHasHiddenAncestor,
              roomPins(in: pane, index: 1, page: thread.pageId, pan: .zero).pins.isEmpty,
              roomPins(in: panes[0], index: 0, page: page, pan: .zero).pins.isEmpty else {
          throw Failure("Hidden Share lost focus or showed a pin for \(thread.text)")
        }
      }
      guard (result.panePages?[0].page ?? result.page) == page, result.paneCameras?[0] == source.paneCameras?[0],
            result.paneSelections?[0] == source.paneSelections?[0], result.revision == source.revision,
            !result.dirty, result.undo == source.undo, result.redo == source.redo,
            peer.state?.page == other.page, peer.state?.paneCameras == other.paneCameras,
            peer.state?.revision == other.revision else { throw Failure("Cross-page Share changed the other view or history") }
    }
    try await crossPage(second, zoom: 1, pageDraft: "Page draft", reply: "Keep spacing draft")
    guard window.makeFirstResponder(search), let across = search.currentEditor() as? NSTextView else {
      throw Failure("Could not search across pages")
    }
    type("Former name", in: across)
    try checkOrder([margins.text], pageName: "Second page")
    try await crossPage(margins, zoom: 2, pageDraft: "Margins page draft", reply: "")
    guard let marginsEditor = editor(margins), search.stringValue == "Former name" else {
      throw Failure("Opening the search result lost the query")
    }
    type("Margins reply draft", in: marginsEditor)
    guard window.makeFirstResponder(search), let reset = search.currentEditor() as? NSTextView else {
      throw Failure("Could not reset cross-page search")
    }
    reset.selectAll(nil)
    reset.deleteBackward(nil)
    try await crossPage(second, zoom: 1, pageDraft: "Page draft", reply: "Keep spacing draft")
    try await crossPage(margins, zoom: 2, pageDraft: "Margins page draft", reply: "Margins reply draft")
    guard let crossPNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing cross-page Share PNG") }
    try crossPNG.write(to: folder.appendingPathComponent("native-rooms-thread-pages.png"))
    print("PASS native Share switched pages at destination zoom with local filters, selection cleared and drafts restored")
    try click("room-hide-comments")
    try await crossPage(second, zoom: 1, pageDraft: "Page draft", reply: nil)
    guard let hiddenPNG = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing hidden Share PNG") }
    try hiddenPNG.write(to: folder.appendingPathComponent("native-rooms-hidden.png"))
    try await crossPage(margins, zoom: 2, pageDraft: "Margins page draft", reply: nil)
    try click("room-hide-comments")
    guard editor(margins)?.string == "Margins reply draft", selectedRoomPin?.pane == 1 else {
      throw Failure("Showing pins lost the destination Reply draft")
    }
    print("PASS hidden Share centered both pages and restored the destination draft")
    let distant: Snapshot = try await remote.request(["op": "zoomPane", "index": 0,
      "revision": other.revision, "visit": other.visit, "camera": ["x": -900, "y": 500, "zoom": 2]])
    try peer.show(distant)
    followRoomPeer(peerID)
    try await untilRoom("Share did not start offscreen at 200%") {
      !busy && state?.page == page && state?.activePane == 1 && state?.paneCameras?[1]?.zoom == 2
    }
    try click("room-show-resolved")
    guard !panes[1].bounds.contains(point(first, pane: 1)) else { throw Failure("Expected an offscreen pin") }
    func choose(_ thread: RoomComment, zoom: CGFloat, draft: String) async throws {
      guard let before = state else { throw Failure("Missing Share snapshot") }
      try await chooseRoomThread(thread.text, picker: picker)
      let tip = point(thread, pane: 1, dx: 0, dy: 0)
      let pane = panes[1]
      guard abs(tip.x - pane.bounds.midX) < 0.01, abs(tip.y - pane.bounds.midY) < 0.01 else {
        throw Failure("Share left the pin off center by \(tip.x - pane.bounds.midX), \(tip.y - pane.bounds.midY)")
      }
      guard pane.scale == zoom else { throw Failure("Share changed zoom to \(pane.scale)") }
      let marks = roomPins(in: pane, index: 1, page: page, pan: .zero)
      guard marks.pins.contains(where: { $0.selected && $0.thread.id == thread.id }),
            editor(thread)?.string == draft, comment.stringValue == "Page draft" else {
        throw Failure("Share lost the selected pin, focus or drafts")
      }
      guard let after = state, after.activePane == 1, after.paneCameras?[0] == before.paneCameras?[0],
            after.paneSelections == before.paneSelections, after.visit == before.visit,
            after.revision == before.revision, !after.dirty, after.undo == before.undo, after.redo == before.redo,
            peer.state?.paneCameras == distant.paneCameras, peer.state?.revision == distant.revision else {
        throw Failure("Share changed another pane, peer, selection or document")
      }
    }
    try await choose(first, zoom: 2, draft: "Keep anchor draft")
    try await untilRoom("Share kept following the peer") { room?.followedPeerId == nil }
    guard let centered = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing centered pin PNG") }
    try centered.write(to: folder.appendingPathComponent("native-rooms-share-thread.png"))
    picker.menu?.performActionForItem(at: 0)
    guard selectedRoomPin == nil, input.isHiddenOrHasHiddenAncestor else { throw Failure("Share kept the pin selected") }
    paneCommand("zoomPane", index: 1, zoom: 0.5)
    try await untilRoom("Share zoom did not settle") { !busy }
    content.layoutSubtreeIfNeeded()
    guard roomPins(in: panes[1], index: 1, page: page, pan: .zero).counts.count == 1 else {
      throw Failure("Expected a cluster at 50%")
    }
    func shiftC() throws {
      guard window.makeFirstResponder(self),
            let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .shift, timestamp: 0,
              windowNumber: window.windowNumber, context: nil, characters: "C", charactersIgnoringModifiers: "C",
              isARepeat: false, keyCode: 8) else { throw Failure("Missing Shift+C event") }
      keyDown(with: event)
    }
    try roomMouse(.leftMouseDown, at: point(second), modifiers: .control)
    guard menu?.item(withTitle: "Hide comments") != nil, roomPinPress == nil, hide.state == .off else {
      throw Failure("Control-click did not offer Hide comments without dragging")
    }
    menu = nil
    try roomMouse(.rightMouseDown, at: point(second))
    guard let item = menu?.item(withTitle: "Hide comments"), let action = item.action,
          NSApp.sendAction(action, to: item.target, from: item), hide.state == .on,
          roomPins(in: panes[0], index: 0, page: page, pan: .zero).pins.isEmpty,
          roomPins(in: panes[1], index: 1, page: page, pan: .zero).counts.isEmpty,
          list.string.contains(first.text), list.string.contains(second.text) else {
      throw Failure("Pin menu did not hide pins and counts across panes")
    }
    let fresh = Board(frame: .zero)
    defer { fresh.dispose() }
    guard (find(RoomControls(board: fresh), "room-hide-comments") as? NSButton)?.state == .on else {
      throw Failure("Hide comments preference was not restored")
    }
    try shiftC()
    guard hide.state == .off, roomPins(in: panes[0], index: 0, page: page, pan: .zero).pins.count == 2,
          roomPins(in: panes[1], index: 1, page: page, pan: .zero).counts.count == 1 else {
      throw Failure("Shift+C did not restore both panes")
    }
    print("PASS native pin menu and Shift+C hid and restored split pins and counts")
    try await choose(second, zoom: 0.5, draft: "Keep spacing draft")
    print("PASS Share centered offscreen and clustered tips at 200% and 50% with Reply focused")

    // Moving focus from Properties to Reply commits the anchor's new X.
    selectLayers("selectAll")
    try await untilRoom("Missing anchor selection") { !busy && state?.selection.count == 1 }
    guard window.makeFirstResponder(xField), let xEditor = xField.currentEditor() as? NSTextView else {
      throw Failure("Missing Properties X field")
    }
    type("144", in: xEditor)
    try await chooseRoomThread(first.text, picker: picker)
    try await untilRoom("Share did not commit the X edit") {
      !busy && roomComments.first(where: { $0.id == first.id })?.x == first.x + 64
    }
    content.layoutSubtreeIfNeeded()
    guard state?.paneCameras?[1]?.x == first.x + 64, state?.paneCameras?[1]?.y == first.y,
          editor(first)?.string == "Keep anchor draft" else {
      throw Failure("Share missed the moved tip after the Properties commit")
    }
    print("PASS Share centered the moved tip after committing Properties")

    // Fit a short pane by height, then let the Reply row take 29 points.
    picker.menu?.performActionForItem(at: 0)
    split(down: true)
    try await untilRoom("Missing lower pane for Fit") { !busy && state?.activePane == 2 }
    zoomActive(to: nil)
    try await untilRoom("Fit did not settle") { !busy && state?.paneCameras?[2] == nil }
    content.layoutSubtreeIfNeeded()
    let fitted = panes[2]
    guard fitted.scale < 1, input.isHiddenOrHasHiddenAncestor else { throw Failure("Expected height-limited Fit") }
    try await chooseRoomThread(second.text, picker: picker)
    content.layoutSubtreeIfNeeded()
    guard panes[2].bounds.height < fitted.bounds.height, editor(second)?.string == "Keep spacing draft" else {
      throw Failure("Reply did not shorten the fitted pane")
    }
    guard panes[2].scale == fitted.scale else {
      throw Failure("Share shrank Fit from \(fitted.scale) to \(panes[2].scale)")
    }
    print("PASS Share preserved Fit zoom when Reply shortened the pane")
    // Return to Fit with Reply still selected, then reopen it from the other page.
    zoomActive(to: nil)
    try await untilRoom("Missing Fit with a remembered reply") { !busy && state?.paneCameras?[2] == nil }
    changePage(next: true)
    try await untilRoom("Missing second page in lower pane") { !busy && state?.page == margins.pageId }
    picker.menu?.performActionForItem(at: 0)
    content.layoutSubtreeIfNeeded()
    guard input.isHiddenOrHasHiddenAncestor, panes[2].bounds.height == fitted.bounds.height else {
      throw Failure("Expected the original pane height before opening a remembered reply")
    }
    try await chooseRoomThread(second.text, picker: picker)
    content.layoutSubtreeIfNeeded()
    guard state?.page == page, panes[2].scale == fitted.scale, editor(second)?.string == "Keep spacing draft" else {
      throw Failure("Restoring Reply across pages changed Fit from \(fitted.scale) to \(panes[2].scale)")
    }
    print("PASS cross-page Share preserved Fit with a remembered reply")
    try shiftC()
    try await chooseRoomThread(second.text, picker: picker)
    try click("room-panel")
    paneCommand("closePane", index: 0)
    try await untilRoom("Hidden view did not shift left") { !busy && state?.activePane == 1 }
    try shiftC()
    guard selectedRoomPin?.pane == 1, editor(second)?.string == "Keep spacing draft" else {
      throw Failure("Closing a sibling lost the hidden view's draft")
    }
    // Start from a fresh view so both the closed and replacement visits are zero.
    split(down: false)
    try await untilRoom("Missing fresh split") { !busy && state?.activePane == 2 }
    try shiftC()
    try await chooseRoomThread(second.text, picker: picker)
    let oldVisit = state?.visit
    split(down: false)
    try await untilRoom("Missing replacement split") { !busy && state?.activePane == 3 }
    paneCommand("closePane", index: 2)
    try await untilRoom("Replacement view did not shift left") { !busy && state?.activePane == 2 }
    try shiftC()
    guard state?.visit == oldVisit, selectedRoomPin == nil, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("A replacement pane inherited a hidden pin")
    }
    print("PASS hidden Share followed its view through reindexing and rejected a replacement")

    try await chooseRoomThread(second.text, picker: picker)
    guard let spacing = roomComments.first(where: { $0.id == second.id }),
          let guest = peer.state, let pane = state?.activePane, let beforePrompt = state?.revision,
          spacing.author != peer.room?.guestName, editor(second)?.string == "Keep spacing draft" else {
      throw Failure("Missing Delete target or draft")
    }
    let near: Snapshot = try await remote.request(["op": "zoomPane", "index": 0, "revision": guest.revision,
      "visit": guest.visit, "camera": ["x": spacing.x, "y": spacing.y, "zoom": 2]])
    try peer.show(near)
    let dismiss = try askPinDelete(spacing, pane: pane)
    guard try await remote.addRoomReply(text: "While confirming", roomId: roomId, pageId: page, visit: guest.visit,
                                        threadId: second.id, replyToResolved: false) else {
      throw Failure("Peer could not reply during confirmation")
    }
    try await untilRoom("Reply missed the pending Delete") {
      !busy && !peer.busy && (state?.revision ?? 0) > beforePrompt && (peer.state?.revision ?? 0) > guest.revision &&
        [list, peerList].allSatisfy { $0.string.contains("While confirming") }
    }
    guard pinDeletion != nil, let updated = state else { throw Failure("Reply dismissed a valid Delete") }
    try escapePinDelete(dismiss)
    guard !busy, pinDeletion == nil, state?.revision == updated.revision, selectedRoomPin?.thread == spacing.id,
          input.stringValue == "Keep spacing draft", pageInput.stringValue == "Page draft",
          window.firstResponder === self else { throw Failure("Dismissal lost draft or edited the thread") }
    try await savePins("before")
    guard let clean = state, let peerClean = peer.state else { throw Failure("Missing clean pin state") }
    for (room, visit, thread, index, reason) in [
      (roomId, peerClean.visit + 1, spacing.id, 0, "Page changed"),
      (roomId, peerClean.visit, spacing.id, 1, "Page changed"),
      (roomId + "-old", peerClean.visit, spacing.id, 0, "Room changed"),
      (roomId, peerClean.visit, margins.id, 0, "Thread changed")
    ] {
      do {
        _ = try await remote.deleteRoomComment(roomId: room, pageId: page, visit: visit, threadId: thread, pane: index)
        throw Failure("Accepted stale pin Delete")
      } catch {
        guard error.localizedDescription.contains(reason) else { throw error }
      }
    }
    let heldDelete = try askPinDelete(spacing, pane: pane)
    let remove = try peer.askPinDelete(spacing)
    guard let panel = peer.pinDeletion?.alert.window.contentView,
          state?.dirty == false, peer.state?.dirty == false else { throw Failure("Missing clean Delete prompt") }
    // Offscreen alerts lack the window's material behind the content view.
    let prompt = try capture(panel, panel.bounds)
    guard let context = NSGraphicsContext(bitmapImageRep: prompt) else { throw Failure("Missing alert bitmap") }
    context.cgContext.setBlendMode(.destinationOver)
    context.cgContext.setFillColor(NSColor.white.cgColor)
    context.cgContext.fill(panel.bounds)
    guard let deletePNG = prompt.representation(using: .png, properties: [:]) else { throw Failure("Missing alert PNG") }
    try deletePNG.write(to: folder.appendingPathComponent("native-rooms-pin-delete.png"))
    remove(.alertSecondButtonReturn)
    try await untilRoom("Guest Delete did not close both prompts and remove the thread") {
      [self, peer].allSatisfy { board in
        !board.busy && board.state?.dirty == true && board.pinDeletion == nil &&
          board.room?.comments?.threads.contains(where: { $0.id == spacing.id }) == false
      }
    }
    heldDelete(.alertSecondButtonReturn)
    remove(.alertSecondButtonReturn)
    do {
      _ = try await remote.deleteRoomComment(roomId: roomId, pageId: page, visit: peerClean.visit,
                                              threadId: spacing.id, pane: 0)
      throw Failure("Accepted an already deleted pin")
    } catch {
      guard error.localizedDescription.contains("Thread changed") else { throw error }
    }
    for (board, before) in [(self, clean), (peer, peerClean)] {
      let index = before.activePane ?? 0
      let surface = board.panes.isEmpty ? board.singlePane : board.panes[index]
      let marks = board.roomPins(in: surface, index: index, page: page, pan: .zero)
      guard !marks.pins.contains(where: { $0.thread.id == spacing.id }),
            !marks.counts.contains(where: { $0.ids.contains(spacing.id) }) else { throw Failure("Deleted pin still drawn") }
      guard !board.busy, let after = board.state, after.revision == before.revision + 1,
            after.undo == before.undo, after.redo == before.redo, after.paneSelections == before.paneSelections,
            after.paneCameras == before.paneCameras, board.window?.firstResponder === board,
            board.selectedRoomPin == nil else { throw Failure("Delete changed history, focus or another pane") }
    }
    guard [list, peerList].allSatisfy({ !$0.string.contains(spacing.text) && !$0.string.contains("While confirming") }),
          picker.indexOfSelectedItem == 0, input.isHiddenOrHasHiddenAncestor, pageInput.stringValue == "Page draft"
    else { throw Failure("Deleted thread still in Share or page draft lost") }
    try await chooseRoomThread(first.text, picker: picker)
    guard editor(first)?.string == "Keep anchor draft" else { throw Failure("Delete changed another reply draft") }
    try await savePins("delete")
    print("PASS guest Delete invalidated both prompts, preserved other drafts and saved both copies")
    try await testReplyDeletion(peer: peer, threadId: first.id, controls: controls, other: peerControls,
                                lists: [list, peerList], content: content, save: savePins)
    try await testThreadActions(peer: peer, thread: first, controls: controls, other: peerControls,
                                picker: picker, content: content, save: savePins)
    try await chooseRoomThread(margins.text, picker: picker)
    guard editor(margins)?.string == "Margins reply draft", pageInput.stringValue == "Margins page draft"
    else { throw Failure("Thread Delete lost drafts on the other page") }
    try click("room-show-resolved")
    try await testSplitPinZoom(peer: peer, thread: margins, content: content)
    try click("room-show-resolved")
    content.layoutSubtreeIfNeeded()
    let lower = roomPins(in: panes[1], index: 1, page: margins.pageId, pan: .zero)
    guard let pin = lower.pins.first, pin.thread.id == margins.id, pin.thread.resolved,
          panes[1].bounds.contains(pin.frame),
          let png = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing resolved pin after Zoom In") }
    try png.write(to: folder.appendingPathComponent("native-rooms-split-zoom.png"))
    try await chooseRoomThread(margins.text, picker: picker)
    guard editor(margins)?.string == "Margins reply draft", pageInput.stringValue == "Margins page draft"
    else { throw Failure("Split zoom lost the second page drafts") }
    try click("room-leave")
    try await untilRoom("Leaving did not clear the selected pin thread") {
      !busy && room == nil && picker.indexOfSelectedItem == 0 && input.isHiddenOrHasHiddenAncestor
    }
    print("PASS leaving the room cleared the selected pin thread")
  }

  private func testSplitPinZoom(peer: Board, thread: RoomComment, content: NSView) async throws {
    guard let window, let native = engine, state?.activePane == 2, !showResolvedRoomComments,
          let guest = peer.state, let layer = guest.rows.first(where: { $0.name == "Anchor layer" }) else {
      throw Failure("Missing split room pages for Zoom In")
    }
    paneCommand("closePane", index: 1)
    try await untilRoom("Missing lower pin pane") { !busy && state?.activePane == 1 }
    zoomActive(to: 1)
    try await untilRoom("Missing lower camera") { !busy && state?.paneCameras?[1]?.zoom == 1 }
    paneCommand("zoomPane", index: 0, zoom: 1)
    try await untilRoom("Missing active upper pane") { !busy && state?.activePane == 0 }
    content.layoutSubtreeIfNeeded()
    guard let before = state, before.page == guest.page, before.page != thread.pageId,
          before.panePages?[1].page == thread.pageId, panes.map(\.scale) == [1, 1],
          let key = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command, timestamp: 0,
            windowNumber: window.windowNumber, context: nil, characters: "=", charactersIgnoringModifiers: "=",
            isARepeat: false, keyCode: 24) else { throw Failure("Expected two different pages at 100%") }

    var menu: NSMenu?
    let present = presentRoomPinMenu
    presentRoomPinMenu = { captured, _, _ in menu = captured }
    defer { presentRoomPinMenu = present }
    let origin = tip(on: self, at: CGPoint(x: thread.x, y: thread.y), pane: 1)
    try roomMouse(.rightMouseDown, at: CGPoint(x: origin.x + 16, y: origin.y - 16))
    guard let item = menu?.item(withTitle: "Resolve"), let action = item.action,
          state?.activePane == 0, window.firstResponder === self else { throw Failure("Missing inactive Resolve") }

    // Hold the native acknowledgement after the engine has switched panes.
    // A peer move must reach the room before AppKit installs the new projection.
    var resolving = false, release = false
    native.witnessNativeReply = { request in
      guard request["op"] as? String == "roomResolveComment" else { return }
      resolving = true
      while !release { try? await Task.sleep(for: .milliseconds(10)) }
    }
    defer { release = true; native.witnessNativeReply = nil }
    guard NSApp.sendAction(action, to: item.target, from: item) else { throw Failure("Could not resolve lower pin") }
    try await untilRoom("Peer did not receive Resolve") {
      resolving && busy && !peer.busy && peer.state?.revision == guest.revision + 1 &&
        peer.room?.comments?.threads.first(where: { $0.id == thread.id })?.resolved == true
    }
    var moved = false
    let changed = native.onRoomDocumentChanged
    native.onRoomDocumentChanged = { ids in moved = true; changed?(ids) }
    defer { native.onRoomDocumentChanged = changed }
    let y = layer.box.minY + 1
    peer.apply(["kind": "move", "id": layer.id, "x": layer.box.minX, "y": y])
    try await untilRoom("Missing peer move during Resolve") {
      moved && !peer.busy && peer.state?.rows.first(where: { $0.id == layer.id })?.box.minY == y
    }
    // Dispatch at the first idle turn, before the queued refresh starts.
    var pendingZoomHandled = false
    afterEdit = { [self] in
      pendingZoomHandled = state?.activePane == 0 && window.firstResponder === self &&
        !busy && performKeyEquivalent(with: key) && !busy
    }
    release = true
    try await untilRoom("Lower pane did not receive the refreshed focus") {
      !busy && state?.activePane == 1 && state?.revision == before.revision + 2
    }
    guard pendingZoomHandled else { throw Failure("Zoom In escaped while pin focus was pending") }
    content.layoutSubtreeIfNeeded()
    guard let focused = state, focused.page == thread.pageId, window.firstResponder === self,
          focused.panePages?[0].rows.first(where: { $0.id == layer.id })?.box.minY == y,
          focused.paneCameras == before.paneCameras, focused.paneSelections == before.paneSelections,
          roomPins(in: panes[1], index: 1, page: thread.pageId, pan: .zero).pins.isEmpty,
          performKeyEquivalent(with: key) else { throw Failure("Resolve lost focus, peer edit or cameras") }
    try await untilRoom("Zoom In did not finish") { !busy }
    content.layoutSubtreeIfNeeded()
    guard let zoomed = state, zoomed.activePane == 1, window.firstResponder === self,
          panes.map(\.scale) == [1, 1.25], zoomed.paneCameras?[0] == focused.paneCameras?[0],
          zoomed.paneSelections == focused.paneSelections, zoomed.revision == focused.revision,
          zoomed.dirty == focused.dirty, zoomed.undo == focused.undo, zoomed.redo == focused.redo,
          peer.state?.revision == guest.revision + 2, peer.state?.paneCameras == guest.paneCameras
    else { throw Failure("Zoom In did not isolate the resolved pin pane") }
    print("PASS inactive Resolve kept canvas focus through a peer move and Zoom In changed only the lower pane")
  }

  private func replyButtons(_ panel: RoomControls) -> [NSButton] {
    panel.stops.compactMap { $0 as? NSButton }.filter { $0.identifier?.rawValue.hasPrefix("room-delete-reply-") == true }
  }

  private func testReplyDeletion(peer: Board, threadId: String, controls: RoomControls, other: RoomControls,
                                 lists: [NSTextView], content: NSView, save: (String) async throws -> Void) async throws {
    guard replyButtons(controls).count == 2 else { throw Failure("Expected two Delete reply buttons on the open pin") }
    guard let thread = roomComments.first(where: { $0.id == threadId }), thread.resolved, thread.replies.count == 2,
          let guest = peer.engine, let roomId = room?.id, let window, let peerWindow = peer.window else {
      throw Failure("Missing resolved thread for Delete reply")
    }
    let removed = thread.replies[0], retained = thread.replies[1]
    guard removed.author != peer.room?.guestName, replyButtons(other).isEmpty,
          let panel = other.stops.first as? NSButton else { throw Failure("Delete reply leaked into a closed thread") }
    panel.performClick(nil)
    guard let resolved = other.stops.first(where: { $0.identifier?.rawValue == "room-show-resolved" }) as? NSButton
    else { throw Failure("Missing peer resolved filter") }
    resolved.performClick(nil)
    guard let picker = other.stops.first(where: { $0.identifier?.rawValue == "room-reply-thread" }) as? NSPopUpButton,
          replyButtons(other).isEmpty else { throw Failure("Delete reply leaked into the general list") }
    try await peer.chooseRoomThread(thread.text, picker: picker)
    func field(_ panel: RoomControls, _ id: String) throws -> NSTextField {
      guard let input = panel.stops.first(where: { $0.identifier?.rawValue == id }) as? NSTextField
      else { throw Failure("Missing \(id)") }
      return input
    }
    let localInput = try field(controls, "room-reply-input"), peerInput = try field(other, "room-reply-input")
    let pageInput = try field(controls, "room-comment-input")
    guard let draft = peerInput.currentEditor() as? NSTextView else { throw Failure("Peer Reply lost focus") }
    draft.insertText("Keep peer draft", replacementRange: draft.selectedRange())
    let local = replyButtons(controls), remote = replyButtons(other)
    for rows in [local, remote] {
      guard rows.count == 2, zip(rows, thread.replies).allSatisfy({ button, reply in
        button.title == "Delete reply" && button.accessibilityLabel()?.contains(reply.text) == true &&
          button.identifier?.rawValue == "room-delete-reply-" + reply.id
      }) else { throw Failure("Missing localized Delete reply or wrong row identity") }
    }
    guard let before = state, let guestBefore = peer.state, !before.dirty, !guestBefore.dirty else {
      throw Failure("Opening Delete reply dirtied a clean copy")
    }
    let visit = guestBefore.visit
    func refuse(_ room: String, _ at: Int, _ pane: Int, _ parent: String, _ reply: String, _ reason: String) async throws {
      do {
        _ = try await guest.deleteRoomReply(roomId: room, pageId: thread.pageId, visit: at,
                                            threadId: parent, replyId: reply, pane: pane)
        throw Failure("Accepted stale Delete reply")
      } catch {
        guard error.localizedDescription.contains(reason) else { throw error }
      }
    }
    try await refuse(roomId, visit + 1, 0, threadId, removed.id, "Page changed")
    try await refuse(roomId, visit, 1, threadId, removed.id, "Page changed")
    try await refuse(roomId + "-old", visit, 0, threadId, removed.id, "Room changed")
    try await refuse(roomId, visit, 0, "missing", removed.id, "Thread changed")
    try await refuse(roomId, visit, 0, threadId, "missing", "Reply changed")
    content.layoutSubtreeIfNeeded()
    guard window.makeFirstResponder(local[1]), peerWindow.makeFirstResponder(remote[0]),
          let png = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing focused reply capture") }
    try png.write(to: folder.appendingPathComponent("native-rooms-pin-replies.png"))

    func check(_ replies: [RoomComment.Reply], localStart: Snapshot, peerStart: Snapshot) async throws {
      try await untilRoom("Expected \(replies.count) live replies on both boards after Delete reply") {
        [self, peer].allSatisfy { board in
          !board.busy && board.state?.dirty == true && board.roomComments.contains {
            $0.id == threadId && $0.resolved && $0.replies == replies
          }
        }
      }
      for (board, start) in [(self, localStart), (peer, peerStart)] {
        guard let end = board.state, end.revision == start.revision + 1, end.undo == start.undo, end.redo == start.redo,
              end.paneCameras == start.paneCameras, end.paneSelections == start.paneSelections,
              board.pinDeletion == nil, board.selectedRoomPin?.thread == threadId else {
          throw Failure("Delete reply changed selection, camera, history or revision")
        }
      }
      guard lists.allSatisfy({ list in
        list.string.contains(thread.text) && !list.string.contains(removed.text) &&
          list.string.contains(retained.text) == replies.contains(retained)
      }) else { throw Failure("Share list retained a deleted reply or lost the thread") }
      guard localInput.stringValue == "Keep anchor draft", peerInput.stringValue == "Keep peer draft",
            pageInput.stringValue == "Page draft", replyButtons(controls).count == replies.count,
            replyButtons(other).count == replies.count else { throw Failure("Delete reply lost a draft or left stale buttons") }
    }
    remote[0].performClick(nil)
    try await check([retained], localStart: before, peerStart: guestBefore)
    guard window.firstResponder === local[1], peerWindow.firstResponder === remote[1],
          let action = local[0].action, NSApp.sendAction(action, to: local[0].target, from: local[0])
    else { throw Failure("Peer delete stole focus or missing stale action") }
    try await refuse(roomId, visit, 0, threadId, removed.id, "Reply changed")
    try await save("one")
    guard let one = state, let guestOne = peer.state, one.revision == before.revision + 1,
          window.makeFirstResponder(local[1]), peerWindow.makeFirstResponder(remote[1]) else {
      throw Failure("Stale action affected the remaining reply")
    }
    func space(_ type: NSEvent.EventType, repeating: Bool = false) throws -> NSEvent {
      guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [], timestamp: 0,
        windowNumber: window.windowNumber, context: nil, characters: " ", charactersIgnoringModifiers: " ",
        isARepeat: repeating, keyCode: 49) else { throw Failure("Missing Delete reply key event") }
      return event
    }
    local[1].keyDown(with: try space(.keyDown))
    local[1].keyDown(with: try space(.keyDown, repeating: true))
    guard window.firstResponder === local[1], local[1].isEnabled else {
      throw Failure("Holding Space moved focus before release")
    }
    local[1].keyUp(with: try space(.keyUp))
    try await check([], localStart: one, peerStart: guestOne)
    guard localInput.currentEditor() != nil, peerInput.currentEditor() != nil else {
      throw Failure("Last Delete reply did not return both peers to Reply")
    }
    try await save("none")
    print("PASS both peers deleted individual replies and preserved drafts, focus and the resolved pin")
  }

  private func testThreadActions(peer: Board, thread: RoomComment, controls: RoomControls, other: RoomControls,
                                 picker: NSPopUpButton, content: NSView, save: (String) async throws -> Void) async throws {
    func button(_ panel: RoomControls, _ id: String) throws -> NSButton {
      guard let button = panel.stops.first(where: { $0.identifier?.rawValue == id }) as? NSButton
      else { throw Failure("Missing \(id) on the selected thread") }
      return button
    }
    let more = try button(controls, "room-more-actions"), guestMore = try button(other, "room-more-actions")
    let close = try button(controls, "room-close-thread")
    guard let window, let guestWindow = peer.window, let before = state, let guestBefore = peer.state,
          let index = controls.stops.firstIndex(of: more),
          controls.stops.dropFirst(index).prefix(3).compactMap({ ($0 as? NSButton)?.title }) ==
            ["More actions", "Reopen", "Close"],
          more.accessibilityLabel() == more.title, more.toolTip == more.title,
          let reply = controls.stops.first(where: { $0.identifier?.rawValue == "room-reply-input" }) as? NSTextField,
          let guestReply = other.stops.first(where: { $0.identifier?.rawValue == "room-reply-input" }) as? NSTextField,
          let page = controls.stops.first(where: { $0.identifier?.rawValue == "room-comment-input" }) as? NSTextField
    else { throw Failure("Wrong thread controls or tab order") }
    func drafts() -> Bool {
      reply.stringValue == "Keep anchor draft" && guestReply.stringValue == "Keep peer draft" &&
        page.stringValue == "Page draft"
    }
    func open(_ board: Board, _ trigger: NSButton, _ title: String, keyboard: Bool = false) throws -> NSMenu {
      let present = board.presentRoomThreadMenu
      defer { board.presentRoomThreadMenu = present }
      var captured: NSMenu?
      board.presentRoomThreadMenu = { menu, source in if source === trigger { captured = menu } }
      if keyboard {
        guard let window = board.window, window.makeFirstResponder(trigger) else { throw Failure("Missing trigger focus") }
        for type: NSEvent.EventType in [.keyDown, .keyUp] {
          guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [], timestamp: 0,
            windowNumber: window.windowNumber, context: nil, characters: " ", charactersIgnoringModifiers: " ",
            isARepeat: false, keyCode: 49) else { throw Failure("Missing Space event") }
          if type == .keyDown { trigger.keyDown(with: event) } else { trigger.keyUp(with: event) }
        }
      } else { trigger.performClick(nil) }
      guard let menu = captured, menu.items.map(\.title) == [title, "Copy text", "", "Delete"],
            menu.items[2].isSeparatorItem, menu.items.allSatisfy({ $0.isSeparatorItem || $0.isEnabled }),
            board.window?.firstResponder === trigger else { throw Failure("Incorrect More actions menu or focus") }
      return menu
    }
    func send(_ item: NSMenuItem) throws {
      guard let action = item.action, NSApp.sendAction(action, to: item.target, from: item)
      else { throw Failure("Missing thread menu action") }
    }
    let clipboard = roomWitnessPasteboard
    let dismissed = try open(self, more, "Reopen")
    let stale = dismissed.items
    let change = clipboard.changeCount
    close.performClick(nil)
    guard dismissed.items.isEmpty, more.isHiddenOrHasHiddenAncestor, window.firstResponder === self,
          selectedRoomPin == nil else { throw Failure("Close left the thread menu active") }
    try await chooseRoomThread(thread.text, picker: picker)
    for item in stale where !item.isSeparatorItem { try send(item) }
    guard !busy, pinDeletion == nil, clipboard.changeCount == change else { throw Failure("Stale thread action fired") }
    let previous = try open(self, more, "Reopen")
    let previousCopy = previous.items[1]
    changePage(next: true)
    try await untilRoom("More actions survived a page change") {
      !busy && state?.page != thread.pageId && previous.items.isEmpty
    }
    try await chooseRoomThread(thread.text, picker: picker)
    try send(previousCopy)
    guard state?.visit != before.visit, clipboard.changeCount == change, drafts() else {
      throw Failure("Returning to the thread revived Copy or lost a draft")
    }
    let pane = state?.activePane ?? 0
    let abandoned = try askPinDelete(thread, pane: pane, from: open(self, more, "Reopen"))
    close.performClick(nil)
    try await chooseRoomThread(thread.text, picker: picker)
    abandoned(.alertSecondButtonReturn)
    guard !busy, pinDeletion == nil, let selected = state, selectedRoomPin?.thread == thread.id else {
      throw Failure("Reopening the thread revived its abandoned Delete")
    }
    let menu = try open(self, more, "Reopen", keyboard: true)
    try send(menu.items[1])
    guard clipboard.changeCount != change, clipboard.string(forType: .string) == thread.text,
          clipboard.pasteboardItems?.first?.types == [.string], window.firstResponder === more, drafts(),
          let copied = state, copied.revision == before.revision, peer.state?.revision == guestBefore.revision,
          copied.paneSelections == selected.paneSelections, copied.paneCameras == selected.paneCameras,
          copied.undo == selected.undo, copied.redo == selected.redo, selectedRoomPin?.thread == thread.id,
          state?.dirty == false, peer.state?.dirty == false else { throw Failure("Copy changed focus, drafts or document") }
    content.layoutSubtreeIfNeeded()
    guard let png = try capture(content, content.bounds).representation(using: .png, properties: [:])
    else { throw Failure("Missing thread actions capture") }
    try png.write(to: folder.appendingPathComponent("native-rooms-thread-actions.png"))
    let held = try open(self, more, "Reopen")
    let old = held.items[0]
    let guestMenu = try open(peer, guestMore, "Reopen")
    guestMenu.performActionForItem(at: 0)
    func waitFor(_ resolved: Bool, edits: Int) async throws {
      try await untilRoom("Thread resolution did not converge") {
        state?.revision == before.revision + edits && peer.state?.revision == guestBefore.revision + edits &&
          [self, peer].allSatisfy { board in
            !board.busy && board.state?.dirty == true &&
              board.roomComments.contains { $0.id == thread.id && $0.resolved == resolved }
          }
      }
    }
    try await waitFor(false, edits: 1)
    guard old.menu == nil, let resolve = held.items.first, resolve.title == "Resolve", drafts() else {
      throw Failure("Peer Reopen did not replace the held action")
    }
    try send(old)
    guard !busy else { throw Failure("A held Reopen fired after the peer edit") }
    try send(resolve)
    try await waitFor(true, edits: 2)
    try await save("actions")
    let cancel = try askPinDelete(thread, pane: pane, from: open(self, more, "Reopen"))
    cancel(.alertFirstButtonReturn)
    guard window.firstResponder === more, pinDeletion == nil, drafts(), !busy, !peer.busy,
          let clean = state, let guestClean = peer.state, !clean.dirty, !guestClean.dirty,
          clean.revision == before.revision + 2, guestClean.revision == guestBefore.revision + 2
    else { throw Failure("Cancel lost More actions focus, drafts or clean copies") }
    let pending = try open(self, more, "Reopen")
    let removed = pending.items
    let copiedAt = clipboard.changeCount
    let confirm = try peer.askPinDelete(thread, from: open(peer, guestMore, "Reopen"))
    confirm(.alertSecondButtonReturn)
    try await untilRoom("Confirmed Delete did not reach both boards") {
      [self, peer].allSatisfy { board in
        !board.busy && board.state?.dirty == true && board.selectedRoomPin == nil &&
          !board.roomComments.contains { $0.id == thread.id }
      }
    }
    for item in removed where !item.isSeparatorItem { try send(item) }
    guard pending.items.isEmpty, more.isHiddenOrHasHiddenAncestor, guestMore.isHiddenOrHasHiddenAncestor,
          window.firstResponder === self, guestWindow.firstResponder === peer, page.stringValue == "Page draft",
          clipboard.changeCount == copiedAt, clipboard.string(forType: .string) == thread.text
    else { throw Failure("Delete left stale actions or focus") }
    for (board, start) in [(self, clean), (peer, guestClean)] {
      guard let end = board.state, end.revision == start.revision + 1, board.pinDeletion == nil,
            end.undo == start.undo, end.redo == start.redo, end.paneSelections == start.paneSelections,
            end.paneCameras == start.paneCameras else { throw Failure("Thread deletion changed history or panes") }
    }
    try await save("removed")
    print("PASS selected More actions, peer resolution, Copy text, Cancel and confirmed Delete")
  }

  private func testRoomsPresence() async throws {
    try await untilRoom("Missing background workspace") { window != nil && superview is WorkspaceView }
    guard let content = window?.contentView, let controls = (superview as? WorkspaceView)?.rooms else {
      throw Failure("Missing native room controls")
    }
    func find(_ view: NSView, _ id: String) -> NSView? {
      if view.identifier?.rawValue == id { return view }
      return view.subviews.lazy.compactMap { find($0, id) }.first
    }
    func button(_ id: String) throws -> NSButton {
      guard let button = find(controls, id) as? NSButton, !button.isHiddenOrHasHiddenAncestor, button.isEnabled else {
        throw Failure("Missing native presence control: " + id)
      }
      return button
    }
    func capture(_ view: NSView, _ area: CGRect) throws -> Data {
      view.layoutSubtreeIfNeeded()
      guard let bitmap = view.bitmapImageRepForCachingDisplay(in: area) else { throw Failure("Missing native bitmap") }
      view.cacheDisplay(in: area, to: bitmap)
      guard let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("Missing native PNG") }
      return png
    }
    open(folder.appendingPathComponent("Presence.fig"))
    try await untilRoom("Room fixture did not open") { !busy && state?.hasNextPage == true }
    guard let baseline = state else { throw Failure("Missing pre-room snapshot") }
    try button("room-panel").performClick(nil)
    try button("room-share").performClick(nil)
    try await untilRoom("Share did not attach the fixture") { !busy && room?.hasDocument == true }
    guard let local = room, let guest = find(controls, "room-guest-name") as? NSTextField,
          controls.stops.contains(where: { $0 === guest }) else { throw Failure("Missing guest name stop") }
    let peer = Engine()
    defer { peer.close() }
    try await peer.start()
    let _: Snapshot = try await peer.request(["op": "new", "name": "Peer.fig"])
    peer.room = try await peer.request(["op": "roomAttach", "roomId": local.link, "seed": false])
    try await untilRoom("Second native WebKit peer did not join") {
      let status: RoomStatus? = try await peer.request(["op": "roomStatus"])
      return status?.hasDocument == true && status?.peers.count == 1 && room?.peers.count == 1
    }
    guard let remote = room?.peers.first, let native = engine else { throw Failure("Missing native peer") }
    let followID = "room-follow-" + remote.peerId
    print("PASS native presence established before mutation")

    guest.stringValue = "Native Amber"
    guard let action = guest.action, guest.sendAction(action, to: guest.target) else {
      throw Failure("Guest name could not commit")
    }
    try await untilRoom("Native guest name or viewport did not reach peer") {
      let status: RoomStatus? = try await peer.request(["op": "roomStatus"])
      guard let remote = status?.peers.first?.presence else { return false }
      return remote.name == "Native Amber" && remote.pageId == baseline.page && remote.viewport != nil
    }
    let negative = trial.hasSuffix("negative")
    if negative {
      let _: Bool = try await peer.request(["op": "testDropRoomUpdates", "awareness": true])
    }
    let _: Bool = try await peer.request(["op": "roomSetGuestName", "roomId": local.id, "name": "رفيق"])
    if negative {
      try await untilRoom("Negative control did not drop awareness") {
        let drops: Int = try await peer.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      print("PASS negative control: outbound awareness dropped after join")
    }
    try await untilRoom("peer awareness did not reach native", timeout: .seconds(5)) {
      room?.peers.first?.presence.name == "رفيق" && ((try? button(followID).title.contains("رفيق")) == true)
    }
    let followed = try button(followID)
    guard controls.stops.contains(where: { $0 === followed }) else { throw Failure("Follow missing from keyboard stops") }
    print("PASS native guest name committed; peer name projected in the visible peer list")

    let original: Snapshot = try await peer.request(["op": "automationSnapshot"])
    let second: Snapshot = try await peer.request(["op": "nextPage", "revision": original.revision, "visit": original.visit])
    guard original.page != second.page else { throw Failure("Peer could not visit the second page") }
    let target = PaneCamera(x: 130, y: 110, zoom: 2)
    func publish(_ zoom: CGFloat, cursor: Any = NSNull(), selection: [String] = [], from sender: Engine? = nil) async throws {
      let _: Bool = try await (sender ?? peer).request(["op": "roomPresence", "roomId": local.id,
        "pageId": second.page, "viewport": ["x": target.x, "y": target.y, "zoom": zoom],
        "cursor": cursor, "selection": selection])
    }
    try await publish(target.zoom)
    try await untilRoom("Remote second-page viewport did not arrive") {
      room?.peers.first?.presence.viewport == target
    }
    guard state?.page == baseline.page else { throw Failure("Presence switched the page without Follow") }
    native.witnessNativeReply = { [weak self, weak native] request in
      guard request["op"] as? String == "roomViewport" else { return }
      native?.witnessNativeReply = nil
      self?.followRoomPeer(nil)
    }
    followed.performClick(nil)
    try await untilRoom("Unfollowing during a page switch left the canvas on the old page") {
      !busy && room?.followedPeerId == nil && state?.page == second.page
    }
    let switched: Snapshot = try await native.request(["op": "automationSnapshot"])
    guard state?.visit == switched.visit, switched.page == second.page,
          (state?.paneCameras?.first ?? nil) == (switched.paneCameras?.first ?? nil),
          (switched.paneCameras?.first ?? nil) != target else {
      throw Failure("Unfollowing during a page switch applied the peer camera or left stale state")
    }
    changePage(next: false)
    try await untilRoom("Could not navigate after unfollowing an in-flight page switch") {
      !busy && state?.page == baseline.page
    }
    print("PASS unfollow during page switch keeps native and engine pages aligned without applying the peer camera")
    followed.performClick(nil)
    try await untilRoom("Follow did not apply the remote page and camera") {
      !busy && room?.followedPeerId == remote.peerId && state?.page == second.page &&
        (state?.paneCameras?.first ?? nil) == target
    }
    layoutSubtreeIfNeeded()
    let pane = panes.isEmpty ? singlePane : panes[state?.activePane ?? 0]
    let patch = CGRect(x: pane.bounds.midX, y: pane.bounds.midY, width: 64, height: 36)
    let clear = try capture(self, patch)
    try await publish(target.zoom, cursor: ["x": target.x, "y": target.y])
    try await untilRoom("Remote cursor did not arrive") {
      room?.peers.first?.presence.cursor == RoomPeer.Point(x: target.x, y: target.y)
    }
    let visible = try capture(self, patch)
    guard visible != clear else { throw Failure("Remote cursor did not change the canvas pixels") }
    guard let card = second.rows.first(where: { $0.name == "Review card" }) else { throw Failure("Missing review card") }
    let edge = pane.project(card.box)
    let strip = CGRect(x: floor(edge.midX) - 10, y: floor(edge.minY) - 3, width: 20, height: 6)
    let plain = try capture(self, strip)
    let localSelection = state?.selection
    try await publish(target.zoom, cursor: ["x": target.x, "y": target.y], selection: [card.id])
    try await untilRoom("Missing peer selection") { room?.peers.first?.presence.selection == [card.id] }
    guard try capture(self, strip) != plain, state?.selection == localSelection else {
      throw Failure("Missing peer border or changed local selection")
    }
    try capture(content, content.bounds).write(to: folder.appendingPathComponent("native-rooms-presence.png"))
    try await publish(target.zoom, cursor: ["x": target.x, "y": target.y])
    try await untilRoom("Stale peer selection") { room?.peers.first?.presence.selection == nil }
    guard try capture(self, strip) == plain else { throw Failure("Peer deselection left a border") }
    print("PASS peer selection changed the card edge and deselection restored it without changing local selection")
    try await publish(1.5, cursor: ["x": target.x, "y": target.y])
    try await untilRoom("Follow stopped tracking later camera updates") {
      !busy && (state?.paneCameras?.first ?? nil)?.zoom == 1.5
    }
    print("PASS Follow tracks page and later viewport; remote cursor changes canvas pixels")

    wheelInput(at: CGPoint(x: patch.midX, y: patch.midY), dx: 20, dy: 0, flags: [])
    try await untilRoom("Manual pan did not stop following") { !busy && room?.followedPeerId == nil }
    let panCamera = state?.paneCameras?.first ?? nil
    guard panCamera?.x != target.x else { throw Failure("Manual pan did not move the camera") }
    try await publish(3)
    try await untilRoom("Unfollowed peer update did not arrive") { room?.peers.first?.presence.viewport?.zoom == 3 }
    guard (state?.paneCameras?.first ?? nil) == panCamera else { throw Failure("An unfollowed peer moved the canvas") }
    followed.performClick(nil)
    try await untilRoom("Follow could not restart") { !busy && room?.followedPeerId == remote.peerId }
    followed.performClick(nil)
    try await untilRoom("Follow toggle did not stop following") { room?.followedPeerId == nil }
    layoutSubtreeIfNeeded()
    let dragPane = panes.isEmpty ? singlePane : panes[state?.activePane ?? 0]
    guard let window, window.makeFirstResponder(self),
          let rectangleKey = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: "r",
            charactersIgnoringModifiers: "r", isARepeat: false, keyCode: 15) else {
      throw Failure("Could not start the rectangle drag")
    }
    func dragEvent(_ type: NSEvent.EventType, offset: CGFloat) throws -> NSEvent {
      let point = CGPoint(x: dragPane.bounds.midX + offset, y: dragPane.bounds.midY + offset)
      guard let event = NSEvent.mouseEvent(with: type, location: convert(point, to: nil), modifierFlags: [],
        timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 1,
        clickCount: 1, pressure: 1) else { throw Failure("Could not make a canvas drag event") }
      return event
    }
    keyDown(with: rectangleKey)
    mouseDown(with: try dragEvent(.leftMouseDown, offset: 0))
    defer { if start != nil { cancelOperation(nil) } }
    for offset: CGFloat in [16, 32] {
      mouseDragged(with: try dragEvent(.leftMouseDragged, offset: offset))
      let expected = RoomPeer.Point(x: (dragPane.bounds.midX + offset - dragPane.origin.x) / dragPane.scale,
                                    y: (dragPane.bounds.midY + offset - dragPane.origin.y) / dragPane.scale)
      try await untilRoom("Remote cursor did not track the rectangle drag") {
        guard let cursor = peer.room?.peers.first?.presence.cursor else { return false }
        return abs(cursor.x - expected.x) < 0.01 && abs(cursor.y - expected.y) < 0.01
      }
    }
    cancelOperation(nil)
    print("PASS remote cursor tracks both canvas drag positions before mouse-up")
    followed.performClick(nil)
    try await untilRoom("Follow could not restart before disconnect") { !busy && room?.followedPeerId == remote.peerId }
    try await publish(3, cursor: ["x": target.x, "y": target.y])
    try await untilRoom("Missing cursor before disconnect") { room?.peers.first?.presence.cursor != nil }
    let _: Bool = try await peer.request(["op": "roomLeave"])
    try await untilRoom("Disconnect did not clear peers, cursor and follow") {
      room?.peers.isEmpty == true && room?.followedPeerId == nil && find(controls, followID) == nil
    }
    print("PASS manual pan and toggle stop follow; peer disconnect clears row, cursor and follow")

    let stale: Bool? = try await native.request(["op": "roomPresence", "roomId": "stale", "pageId": second.page])
    guard stale == nil else { throw Failure("Stale room presence request was accepted") }
    let observer = Engine()
    defer { observer.close() }
    try await observer.start()
    let _: Snapshot = try await observer.request(["op": "new", "name": "Observer.fig"])
    observer.room = try await observer.request(["op": "roomAttach", "roomId": local.link, "seed": false])
    try await untilRoom("Observer could not join before native leave") {
      let status: RoomStatus? = try await observer.request(["op": "roomStatus"])
      return status?.hasDocument == true && status?.peers.count == 1 && room?.peers.count == 1
    }
    try await publish(3, cursor: ["x": target.x, "y": target.y], from: observer)
    try await untilRoom("Observer did not publish presence") { room?.peers.first?.presence.cursor != nil }
    guard state?.revision == baseline.revision, state?.dirty == baseline.dirty,
          state?.undo == baseline.undo, state?.redo == baseline.redo else {
      throw Failure("Presence changed document revision, dirty state or history")
    }
    try button("room-leave").performClick(nil)
    try await untilRoom("Leave did not clear presence on both sides") {
      let status: RoomStatus? = try await observer.request(["op": "roomStatus"])
      return !busy && room == nil && guest.isHiddenOrHasHiddenAncestor && status?.peers.isEmpty == true
    }
    Self.roomSaveName = "native-presence-copy.fig"
    saveCopy()
    let copy = folder.appendingPathComponent(Self.roomSaveName)
    try await untilRoom("Detached native presence copy did not save") {
      !busy && state?.dirty == false && FileManager.default.fileExists(atPath: copy.path)
    }
    print("PASS native presence cleared and scoped FIG saved without document or history changes")

    let owner = Engine()
    defer { owner.close() }
    try await owner.start()
    func edit(_ intent: [String: Any]) async throws -> Snapshot {
      let current: Snapshot = try await owner.request(["op": "automationSnapshot"])
      return try await owner.request(["op": "apply", "intent": intent, "revision": current.revision,
                                      "visit": current.visit, "requestId": UUID().uuidString])
    }
    let _: Snapshot = try await owner.request(["op": "new", "documentKind": "board"])
    let board = try await edit(["kind": "create", "name": "Drag target", "x": 40, "y": 30,
                                "width": 80, "height": 60])
    owner.room = try await owner.request(["op": "roomAttach", "seed": true])
    guard let id = board.rows.first?.id, let shared = owner.room,
          let link = find(controls, "room-input") as? NSTextField else { throw Failure("Missing drag fixture") }
    link.stringValue = shared.link
    try button("room-join").performClick(nil)
    try await untilRoom("Native guest did not join drag fixture") {
      !busy && room?.id == shared.id && state?.rows.first?.id == id
    }
    apply(["kind": "create", "name": "Local Undo witness", "x": 180, "y": 30, "width": 50, "height": 40])
    try await untilRoom("Missing native Undo witness") {
      let seen: Snapshot = try await owner.request(["op": "automationSnapshot"])
      return !busy && state?.rows.count == 2 && seen.rows.count == 2
    }
    apply(["kind": "select", "ids": [id]])
    try await untilRoom("Missing selected drag target") { !busy && state?.selection == [id] }
    layoutSubtreeIfNeeded()
    let canvas = panes.first ?? singlePane
    let down = CGPoint(x: canvas.origin.x + 80 * canvas.scale, y: canvas.origin.y + 60 * canvas.scale)
    let moved = CGPoint(x: down.x + 35, y: down.y + 50)
    try roomMouse(.leftMouseDown, at: down)
    try roomMouse(.leftMouseDragged, at: moved)
    guard moveTarget?.id == id, preview != nil, let held = state else { throw Failure("No native move preview") }
    let removed = try await edit(["kind": "delete", "id": id])
    try await untilRoom("Native move survived peer deletion") {
      !busy && start == nil && preview == nil && moveTarget == nil && state?.selection == [] &&
        state?.rows.map(\.name) == ["Local Undo witness"]
    }
    try roomMouse(.leftMouseUp, at: moved)
    guard !busy, state?.revision == held.revision + 1, state?.undo == held.undo,
          state?.redo == held.redo else { throw Failure("Stale native release changed history") }
    Self.roomSaveName = "native-drag-delete.jam"
    saveCopy()
    try await untilRoom("Native drag copy did not save") {
      !busy && FileManager.default.fileExists(atPath: folder.appendingPathComponent(Self.roomSaveName).path)
    }
    let grant = ScopedFile(folder.appendingPathComponent("peer-drag-delete.jam"), access: .create)
    owner.scopedFiles.grant(grant)
    defer { owner.scopedFiles.revoke(grant.id) }
    let _: Snapshot = try await owner.request(["op": "scopedSave", "id": grant.id, "roomId": shared.id,
                                               "revision": removed.revision, "visit": removed.visit])
    apply(["kind": "undo"])
    try await untilRoom("Native Undo did not remove only the local witness") {
      let seen: Snapshot = try await owner.request(["op": "automationSnapshot"])
      return !busy && state?.rows.isEmpty == true && seen.rows.isEmpty
    }
    _ = try await edit(["kind": "undo"])
    try await untilRoom("Owner Undo did not restore the original layer") {
      !busy && state?.rows.count == 1 && state?.rows.first?.id == id && state?.rows.first?.x == 40 &&
        state?.rows.first?.y == 30
    }
    print("PASS peer deletion retired the native drag before release and preserved both Undo stacks")

    func saveDragCopies(_ name: String) async throws {
      Self.roomSaveName = "native-\(name).jam"
      saveCopy()
      try await untilRoom("Native move copy did not save") {
        !busy && FileManager.default.fileExists(atPath: folder.appendingPathComponent(Self.roomSaveName).path)
      }
      let seen: Snapshot = try await owner.request(["op": "automationSnapshot"])
      let file = ScopedFile(folder.appendingPathComponent("peer-\(name).jam"), access: .create)
      owner.scopedFiles.grant(file)
      defer { owner.scopedFiles.revoke(file.id) }
      let _: Snapshot = try await owner.request(["op": "scopedSave", "id": file.id, "roomId": shared.id,
                                                 "revision": seen.revision, "visit": seen.visit])
    }
    func expectPosition(_ x: CGFloat, _ y: CGFloat, save name: String? = nil) async throws {
      try await untilRoom("Both guests expected the drag target at \(x), \(y)") {
        let seen: Snapshot = try await owner.request(["op": "automationSnapshot"])
        guard !busy, let state else { return false }
        return [state, seen].allSatisfy { snapshot in
          snapshot.rows.count == 1 && snapshot.rows.first?.id == id &&
            snapshot.rows.first?.x == x && snapshot.rows.first?.y == y
        }
      }
      if let name { try await saveDragCopies(name) }
    }
    apply(["kind": "select", "ids": [id]])
    try await untilRoom("Restored layer was not selected") {
      !busy && state?.selection == [id] && !automationRefreshes.contains(active)
    }
    layoutSubtreeIfNeeded()
    let restored = panes.first ?? singlePane
    let press = CGPoint(x: restored.origin.x + 80 * restored.scale, y: restored.origin.y + 60 * restored.scale)
    let drop = CGPoint(x: press.x + 35 * restored.scale, y: press.y + 50 * restored.scale)
    try roomMouse(.leftMouseDown, at: press)
    try roomMouse(.leftMouseDragged, at: drop, modifiers: .control)
    guard moveTarget?.id == id, let landing = preview, let before = state else { throw Failure("No second preview") }
    _ = try await edit(["kind": "move", "id": id, "x": 20, "y": 115])
    try await untilRoom("Peer move did not reach the held drag") { automationRefreshes.contains(active) }
    guard preview == landing else { throw Failure("Peer move displaced the preview") }
    try roomMouse(.leftMouseUp, at: drop, modifiers: .control)
    try await expectPosition(75, 80, save: "drop")
    guard state?.selection == [id], state?.revision == before.revision + 2 else { throw Failure("Unexpected drop state") }
    apply(["kind": "undo"])
    try await expectPosition(20, 115, save: "drop-undo")
    _ = try await edit(["kind": "undo"])
    try await expectPosition(40, 30)
    _ = try await edit(["kind": "redo"])
    try await expectPosition(20, 115)
    apply(["kind": "redo"])
    try await expectPosition(75, 80)
    print("PASS native drop after peer move preserved both positions through Undo and Redo")

    apply(["kind": "undo"])
    try await expectPosition(20, 115)
    _ = try await edit(["kind": "undo"])
    try await expectPosition(40, 30)
    apply(["kind": "create", "name": "Local Undo witness", "x": 180, "y": 30, "width": 50, "height": 40])
    try await untilRoom("Missing native group witness") {
      let seen: Snapshot = try await owner.request(["op": "automationSnapshot"])
      return !busy && state?.rows.count == 2 && seen.rows.count == 2
    }
    guard let other = state?.rows.last?.id, other != id else { throw Failure("Missing second group layer") }
    let ids = [id, other]
    func expectGroup(_ a: CGPoint, _ b: CGPoint, save name: String? = nil) async throws {
      try await untilRoom("Both guests expected group at \(a), \(b)") {
        let seen: Snapshot = try await owner.request(["op": "automationSnapshot"])
        guard !busy, let state else { return false }
        return [state, seen].allSatisfy { snapshot in
          snapshot.rows.map(\.id) == ids && snapshot.rows.map { CGPoint(x: $0.x, y: $0.y) } == [a, b]
        }
      }
      if let name { try await saveDragCopies(name) }
    }
    let originalA = CGPoint(x: 40, y: 30), originalB = CGPoint(x: 180, y: 30)
    let peerA = CGPoint(x: 20, y: 115), landedA = CGPoint(x: 75, y: 80), landedB = CGPoint(x: 215, y: 80)
    apply(["kind": "select", "ids": ids])
    try await untilRoom("Native group was not selected") {
      !busy && state?.selection == ids && !automationRefreshes.contains(active)
    }
    layoutSubtreeIfNeeded()
    let groupCanvas = panes.first ?? singlePane
    let groupPress = CGPoint(x: groupCanvas.origin.x + 80 * groupCanvas.scale,
                             y: groupCanvas.origin.y + 60 * groupCanvas.scale)
    let groupDrop = CGPoint(x: groupPress.x + 35 * groupCanvas.scale, y: groupPress.y + 50 * groupCanvas.scale)
    try roomMouse(.leftMouseDown, at: groupPress)
    try roomMouse(.leftMouseDragged, at: groupDrop, modifiers: .control)
    guard let heldGroup = preview, let groupStart = state, moveTarget?.id == id, movable == ids,
          heldGroup.origin == landedA else { throw Failure("Missing native group preview") }
    _ = try await edit(["kind": "move", "id": id, "x": peerA.x, "y": peerA.y])
    try await untilRoom("Peer move did not reach the held group") { automationRefreshes.contains(active) }
    guard preview == heldGroup, start != nil, movable == ids, state?.selection == ids,
          state?.revision == groupStart.revision else { throw Failure("Peer move displaced the group preview") }
    try roomMouse(.leftMouseUp, at: groupDrop, modifiers: .control)
    try await expectGroup(landedA, landedB, save: "group-drop")
    guard state?.selection == ids, state?.revision == groupStart.revision + 2 else {
      throw Failure("Unexpected native group drop state")
    }
    apply(["kind": "undo"])
    try await expectGroup(peerA, originalB, save: "group-undo")
    _ = try await edit(["kind": "undo"])
    try await expectGroup(originalA, originalB)
    _ = try await edit(["kind": "redo"])
    try await expectGroup(peerA, originalB)
    apply(["kind": "redo"])
    try await expectGroup(landedA, landedB, save: "group-redo")
    print("PASS native group drop kept both absolute landings and preserved peer history through Undo and Redo")

    try button("room-leave").performClick(nil)
    try await untilRoom("Native guest did not leave the drag fixture") { !busy && room == nil }
    let mixed = Engine()
    defer { mixed.close() }
    try await mixed.start()
    let fixture = folder.appendingPathComponent("Locked group.jam")
    let mixedBoard: Snapshot = try await mixed.request(["op": "open", "name": fixture.lastPathComponent,
      "data": Data(contentsOf: fixture).base64EncodedString()])
    let mixedIDs = mixedBoard.rows.map(\.id)
    guard mixedIDs.count == 4, mixedBoard.rows[1].locked == true, mixedBoard.rows[3].hidden == true else {
      throw Failure("Missing locked or hidden group fixture")
    }
    let mixedRoom: RoomStatus = try await mixed.request(["op": "roomAttach", "seed": true])
    mixed.room = mixedRoom
    link.stringValue = mixedRoom.link
    try button("room-join").performClick(nil)
    try await untilRoom("Native guest did not join the locked group fixture") {
      !busy && room?.id == mixedRoom.id && state?.rows.map(\.id) == mixedIDs
    }
    selectAll(nil)
    try await untilRoom("Native locked group was not selected") {
      !busy && state?.selection == mixedIDs && !automationRefreshes.contains(active)
    }
    layoutSubtreeIfNeeded()
    let mixedCanvas = panes.first ?? singlePane
    let mixedPress = CGPoint(x: mixedCanvas.origin.x + 80 * mixedCanvas.scale, y: mixedCanvas.origin.y + 60 * mixedCanvas.scale)
    let mixedDrop = CGPoint(x: mixedPress.x + 35 * mixedCanvas.scale, y: mixedPress.y + 50 * mixedCanvas.scale)
    try roomMouse(.leftMouseDown, at: mixedPress)
    try roomMouse(.leftMouseDragged, at: mixedDrop, modifiers: .control)
    guard preview?.origin == landedA, movable == [mixedIDs[0], mixedIDs[2], mixedIDs[3]] else {
      throw Failure("Missing native movable-subset preview")
    }
    let beforeMove: Snapshot = try await mixed.request(["op": "automationSnapshot"])
    let _: Snapshot = try await mixed.request(["op": "apply", "revision": beforeMove.revision, "visit": beforeMove.visit,
      "requestId": UUID().uuidString, "intent": ["kind": "move", "id": mixedIDs[0], "x": peerA.x, "y": peerA.y]])
    try await untilRoom("Peer move did not reach the held movable subset") { automationRefreshes.contains(active) }
    try roomMouse(.leftMouseUp, at: mixedDrop, modifiers: .control)
    let expected = [landedA, CGPoint(x: 150, y: 30), CGPoint(x: 275, y: 80), CGPoint(x: 375, y: 80)]
    try await untilRoom("Native group drop did not move only the movable subset") {
      let seen: Snapshot = try await mixed.request(["op": "automationSnapshot"])
      guard !busy, let state, state.selection == mixedIDs else { return false }
      return [state, seen].allSatisfy { $0.rows.map { CGPoint(x: $0.x, y: $0.y) } == expected }
    }
    print("PASS native room group drop moved the ordered movable subset and left the locked layer unchanged")
    print("PASS native group drop moved the selected hidden layer")
  }

  private func testRoomsComments(replies: Bool = false, resolution: Bool = false) async throws {
    struct Comment: Decodable, Equatable {
      let author, text: String
    }
    struct Status: Decodable {
      struct PageComments: Decodable { let threads: [Comment] }
      let comments: PageComments?
    }
    try await untilRoom("Missing background workspace") { window != nil && superview is WorkspaceView }
    guard let window, let content = window.contentView, let controls = (superview as? WorkspaceView)?.rooms else {
      throw Failure("Missing native room controls")
    }
    func find(_ view: NSView, _ id: String) -> NSView? {
      if view.identifier?.rawValue == id { return view }
      return view.subviews.lazy.compactMap { find($0, id) }.first
    }
    func button(_ id: String) throws -> NSButton {
      guard let button = find(controls, id) as? NSButton, button.isEnabled, !button.isHiddenOrHasHiddenAncestor else {
        throw Failure("Missing enabled native control: " + id)
      }
      return button
    }
    let peer = Engine()
    defer { peer.close() }
    try await peer.start()
    let fixture = folder.appendingPathComponent("Room comments.fig")
    let _: Snapshot = try await peer.request(["op": "open", "name": fixture.lastPathComponent,
                                              "data": try Data(contentsOf: fixture).base64EncodedString()])
    peer.room = try await peer.request(["op": "roomAttach", "seed": true])
    guard let remote = peer.room else { throw Failure("Missing seeded room") }
    let _: Bool = try await peer.request(["op": "roomSetGuestName", "roomId": remote.id, "name": "Peer Indigo"])
    try button("room-panel").performClick(nil)
    guard let link = find(controls, "room-input") as? NSTextField else { throw Failure("Missing join field") }
    link.stringValue = remote.link
    try button("room-join").performClick(nil)
    try await untilRoom("Native guest did not join the host document") {
      !busy && room?.id == remote.id && room?.hasDocument == true && room?.peers.count == 1
    }
    print("PASS native guest joined the host document")
    if resolution {
      try await testRoomsResolution(peer, roomId: remote.id, controls: controls, window: window, content: content, find: find)
      return
    }
    if replies {
      try await testRoomsReplies(peer, roomId: remote.id, controls: controls, window: window, content: content, find: find)
      return
    }
    guard let composer = find(controls, "room-comment-input") as? NSTextField,
          let send = find(controls, "room-comment-send") as? NSButton,
          let list = find(controls, "room-comment-list") as? NSTextView,
          !composer.isHiddenOrHasHiddenAncestor, let native = engine, let baseline = state else {
      throw Failure("Joined room is missing native comment controls")
    }
    func peerComments() async throws -> [Comment] {
      let status: Status = try await peer.request(["op": "roomStatus"])
      guard let comments = status.comments else { throw Failure("Peer is missing its comment projection") }
      return comments.threads
    }
    func post(_ host: Engine, _ snapshot: Snapshot, text: String, visit: Int? = nil) async throws {
      let accepted: Bool = try await host.request(["op": "addRoomComment", "roomId": remote.id,
        "pageId": snapshot.page, "visit": visit ?? snapshot.visit, "text": text, "x": 10, "y": 20])
      guard accepted else { throw Failure("Room refused comment") }
    }
    let _: Bool = try await native.request(["op": "roomSetGuestName", "roomId": remote.id, "name": "Native Amber"])
    try await untilRoom("Guest name was not updated") { room?.guestName == "Native Amber" }
    guard window.makeFirstResponder(composer), let editor = composer.currentEditor() as? NSTextView else {
      throw Failure("Could not focus native comment composer")
    }
    func type(_ text: String) {
      editor.selectAll(nil)
      editor.insertText(text, replacementRange: editor.selectedRange())
    }
    func enter() { editor.doCommand(by: #selector(NSResponder.insertNewline(_:))) }
    guard !send.isEnabled else { throw Failure("Empty comment enabled Send") }
    type("   ")
    guard !send.isEnabled else { throw Failure("Whitespace comment enabled Send") }
    enter()
    for (text, visit, reason) in [
      ("  \n", baseline.visit, "invalid comment text"),
      ("stale page", baseline.visit + 1, "Page changed"),
    ] {
      do {
        try await post(native, baseline, text: text, visit: visit)
        throw Failure("Invalid comment was accepted")
      } catch {
        guard error.localizedDescription.contains(reason) else { throw error }
      }
    }
    let blankPeer = try await peerComments()
    guard list.string.isEmpty, blankPeer.isEmpty, state?.revision == baseline.revision else {
      throw Failure("A refused post changed the room document")
    }
    print("PASS native composer and engine rejected blank input and the engine refused a stale page visit")

    guard window.makeFirstResponder(composer), let draft = composer.currentEditor() as? NSTextView else {
      throw Failure("Could not focus native comment composer before page switch")
    }
    draft.selectAll(nil)
    draft.insertText("Only for this page", replacementRange: draft.selectedRange())
    guard send.isEnabled else { throw Failure("Missing draft before page switch") }
    changePage(next: true)
    try await untilRoom("Native did not switch the room page") {
      !busy && state?.hasPreviousPage == true && state?.page != baseline.page
    }
    guard (composer.currentEditor()?.string ?? composer.stringValue).isEmpty, !send.isEnabled else {
      throw Failure("Native carried an unsent comment draft to another page (Send enabled: \(send.isEnabled))")
    }
    changePage(next: false)
    try await untilRoom("Native did not return to the original room page") { !busy && state?.page == baseline.page }
    guard (composer.currentEditor()?.string ?? composer.stringValue) == "Only for this page", send.isEnabled else {
      throw Failure("Native lost the draft on returning to its page")
    }
    print("PASS native composer restored its unsent draft only on its original page")

    let host: Snapshot = try await peer.request(["op": "automationSnapshot"])
    let peerLine = "Peer Indigo\u{2069}: Check the layout"
    try await post(peer, host, text: "Check the layout")
    try await untilRoom("Host comment was not displayed in native Share") {
      !list.isHiddenOrHasHiddenAncestor && list.string.contains(peerLine)
    }
    guard window.makeFirstResponder(composer), let field = composer.currentEditor() as? NSTextView else {
      throw Failure("Could not refocus the native composer")
    }
    let negative = trial.hasSuffix("negative")
    if negative {
      let _: Bool = try await native.request(["op": "testDropRoomUpdates"])
    }
    field.selectAll(nil)
    field.insertText("  Native review <24 px>  ", replacementRange: field.selectedRange())
    guard send.isEnabled else { throw Failure("Nonblank comment did not enable Send") }
    if negative { send.performClick(nil) }
    else { field.doCommand(by: #selector(NSResponder.insertNewline(_:))) }
    let nativeLine = "Native Amber\u{2069}: Native review <24 px>"
    try await untilRoom("Native post did not appear locally") { list.string.contains(nativeLine) }
    try await untilRoom("Native post did not clear its composer") {
      (composer.currentEditor()?.string ?? composer.stringValue).isEmpty && !send.isEnabled
    }
    let expected = Comment(author: "Native Amber", text: "Native review <24 px>")
    if negative {
      try await untilRoom("Negative control did not drop a Yjs update") {
        let drops: Int = try await native.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      do {
        try await untilRoom("dropped Yjs update left the host without the native post", timeout: .seconds(2)) {
          try await peerComments().contains(expected)
        }
      } catch {
        guard try await peerComments() == [Comment(author: "Peer Indigo", text: "Check the layout")] else { throw error }
        print("PASS negative control: native Share displayed its own post; relay peer retained only its original post")
        throw error
      }
      throw Failure("Negative control delivered the dropped comment")
    }
    try await untilRoom("Native Enter post did not reach the host") { try await peerComments().contains(expected) }
    guard window.makeFirstResponder(composer), let second = composer.currentEditor() as? NSTextView else {
      throw Failure("Could not focus composer for the Send button")
    }
    second.insertText("Sent with the button", replacementRange: second.selectedRange())
    // A peer can receive the Enter post before the local snapshot finishes refreshing.
    try await untilRoom("Native Send did not enable for the next draft") { !busy && send.isEnabled }
    send.performClick(nil)
    let clicked = Comment(author: "Native Amber", text: "Sent with the button")
    try await untilRoom("Native Send post did not reach both peers and clear its composer") {
      guard list.string.contains("Native Amber\u{2069}: Sent with the button"),
            (composer.currentEditor()?.string ?? composer.stringValue).isEmpty else { return false }
      return try await peerComments().contains(clicked)
    }
    print("PASS native Share displayed both authors and bodies; Enter and Send posted and cleared the composer")
    content.layoutSubtreeIfNeeded()
    guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
      throw Failure("Missing native comment capture")
    }
    content.cacheDisplay(in: content.bounds, to: bitmap)
    guard let png = bitmap.representation(using: .png, properties: [:]) else {
      throw Failure("Missing native comment PNG")
    }
    try png.write(to: folder.appendingPathComponent("native-rooms-comments.png"))

    try await untilRoom("Native comments did not dirty the document") { !busy && state?.dirty == true }
    Self.roomSaveName = "native-comments-copy.fig"
    let copy = folder.appendingPathComponent(Self.roomSaveName)
    saveCopy()
    try await untilRoom("Native comment save was not acknowledged") {
      !busy && state?.dirty == false && FileManager.default.fileExists(atPath: copy.path)
    }
    let peerSnapshot: Snapshot = try await peer.request(["op": "automationSnapshot"])
    let grant = ScopedFile(folder.appendingPathComponent("peer-comments-copy.fig"), access: .create)
    peer.scopedFiles.grant(grant)
    defer { peer.scopedFiles.revoke(grant.id) }
    let saved: Snapshot = try await peer.request(["op": "scopedSave", "id": grant.id, "roomId": remote.id,
                                                  "revision": peerSnapshot.revision, "visit": peerSnapshot.visit])
    guard !saved.dirty else { throw Failure("Peer comment save was not acknowledged") }
    print("PASS both native room peers saved scoped FIG copies")
  }

  private func testRoomsReplies(_ peer: Engine, roomId: String, controls: NSView, window: NSWindow, content: NSView,
                                find: (NSView, String) -> NSView?) async throws {
    struct Reply: Decodable, Equatable { let id, author, text: String }
    struct Thread: Decodable, Equatable {
      let id, author, text: String
      let replies: [Reply]
    }
    struct Status: Decodable {
      struct Comments: Decodable { let threads: [Thread] }
      let comments: Comments?
    }
    guard let picker = find(controls, "room-reply-thread") as? NSPopUpButton,
          let input = find(controls, "room-reply-input") as? NSTextField,
          let send = find(controls, "room-reply-send") as? NSButton,
          let list = find(controls, "room-comment-list") as? NSTextView, let native = engine, let baseline = state else {
      throw Failure("Joined room is missing native reply controls")
    }
    guard picker.isHiddenOrHasHiddenAncestor, input.isHiddenOrHasHiddenAncestor, !send.isEnabled else {
      throw Failure("An empty page exposed reply controls")
    }
    let _: Bool = try await native.request(["op": "roomSetGuestName", "roomId": roomId, "name": "Native Amber"])
    try await untilRoom("Guest name was not updated") { room?.guestName == "Native Amber" }
    func threads(_ host: Engine) async throws -> [Thread] {
      let room: Status = try await host.request(["op": "roomStatus"])
      guard let threads = room.comments?.threads else { throw Failure("Missing room thread projection") }
      return threads
    }
    func reply(_ engine: Engine, text: String, page: String, visit: Int, threadId: String, roomId: String) async throws {
      let accepted: Bool = try await engine.request(["op": "addRoomComment", "roomId": roomId,
        "pageId": page, "visit": visit, "threadId": threadId, "text": text])
      guard accepted else { throw Failure("Room refused reply") }
    }
    let host: Snapshot = try await peer.request(["op": "automationSnapshot"])
    for text in ["Check layout", "Check color"] {
      let accepted: Bool = try await peer.request(["op": "addRoomComment", "roomId": roomId,
        "pageId": host.page, "visit": host.visit, "x": 10, "y": 20, "text": text])
      guard accepted else { throw Failure("Peer refused thread") }
    }
    let original = try await threads(peer)
    // Share can update before the canvas finishes the remote edit. Post
    // stays disabled while that refresh is in flight.
    try await untilRoom("Two reply targets did not reach Share") {
      !busy && (state?.revision ?? 0) > baseline.revision &&
        !picker.isHiddenOrHasHiddenAncestor && picker.numberOfItems == 3
    }
    guard let layout = original.first(where: { $0.text == "Check layout" }) else { throw Failure("Missing layout thread") }
    func select(_ text: String) async throws {
      try await chooseRoomThread(text, picker: picker)
      guard !input.isHiddenOrHasHiddenAncestor, window.firstResponder === input.currentEditor() else {
        throw Failure("Thread selection did not open and focus Reply")
      }
    }
    func field() throws -> NSTextView {
      guard window.makeFirstResponder(input), let field = input.currentEditor() as? NSTextView else {
        throw Failure("Could not focus Reply")
      }
      return field
    }
    func type(_ text: String) throws {
      let field = try field()
      field.selectAll(nil)
      field.insertText(text, replacementRange: field.selectedRange())
    }
    func draft() -> String { input.currentEditor()?.string ?? input.stringValue }
    try await select("Check layout")
    try type("    ")
    guard !send.isEnabled else { throw Failure("Whitespace reply enabled Post reply") }
    try field().doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try type("  Native reply <24 px>  ")
    try await select("Check color")
    guard draft().isEmpty, !send.isEnabled else { throw Failure("Reply draft crossed threads") }
    try type("Color draft")
    try await select("Check layout")
    guard draft() == "  Native reply <24 px>  " && send.isEnabled else { throw Failure("Switching threads lost a draft") }
    changePage(next: true)
    try await untilRoom("Native did not switch to an empty page") {
      !busy && state?.page != baseline.page && !picker.isHiddenOrHasHiddenAncestor &&
        picker.indexOfSelectedItem == 0 && input.isHiddenOrHasHiddenAncestor && !send.isEnabled
    }
    changePage(next: false)
    try await untilRoom("Returning to the page did not restore Reply with its draft") {
      !busy && state?.page == baseline.page && !input.isHiddenOrHasHiddenAncestor && draft() == "  Native reply <24 px>  "
    }
    guard let current = state, current.visit != baseline.visit else { throw Failure("Missing new page visit") }
    for (text, visit, target, id, reason) in [
      ("  \n", current.visit, layout.id, roomId, "invalid comment text"),
      ("stale page", baseline.visit, layout.id, roomId, "Page changed"),
      ("missing thread", current.visit, "missing", roomId, "Thread changed"),
      ("wrong room", current.visit, layout.id, "wrong", "Room changed"),
    ] {
      do {
        try await reply(native, text: text, page: current.page, visit: visit, threadId: target, roomId: id)
        throw Failure("Invalid reply was accepted: " + reason)
      } catch {
        guard error.localizedDescription.contains(reason) else { throw error }
      }
    }
    let before = try await threads(native)
    guard before == original, state?.revision == current.revision else { throw Failure("A refused reply changed the document") }
    print("PASS native Reply rejected blank, stale page, wrong room and missing thread requests")
    let negative = trial.hasSuffix("negative")
    let editor = try field()
    let peerReply = "Peer reply"
    try await reply(peer, text: peerReply, page: host.page, visit: host.visit, threadId: layout.id, roomId: roomId)
    try await untilRoom("Peer reply not displayed under its thread") {
      !busy && (state?.revision ?? 0) > current.revision &&
        list.string.contains("Check layout\n    \u{2068}Peer Indigo\u{2069}: " + peerReply)
    }
    guard window.firstResponder === editor, draft() == "  Native reply <24 px>  ", send.isEnabled else {
      throw Failure("Incoming peer reply changed native focus or draft")
    }
    print("PASS native Reply preserved separate drafts on thread and page switches and kept focus through a peer reply")
    let peerBefore = try await threads(peer)
    if negative { let _: Bool = try await native.request(["op": "testDropRoomUpdates"]) }
    editor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    let nativeReply = "Native reply <24 px>"
    try await untilRoom("Enter did not post and clear native Reply") {
      list.string.contains("\u{2068}Native Amber\u{2069}: " + nativeReply) && draft().isEmpty && !send.isEnabled
    }
    func delivered() async throws -> Bool {
      try await threads(peer).first(where: { $0.id == layout.id })?.replies.contains {
        $0.author == "Native Amber" && $0.text == nativeReply
      } == true
    }
    if negative {
      try await untilRoom("Negative control did not drop a Yjs update") {
        let drops: Int = try await native.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      do {
        try await untilRoom("dropped Yjs update left the host without the native reply", timeout: .seconds(2), delivered)
      } catch {
        guard try await threads(peer) == peerBefore else { throw error }
        print("PASS negative control: native Share displayed its own reply; host kept its original replies")
        throw error
      }
      throw Failure("Negative control delivered the dropped reply")
    }
    try await untilRoom("Enter reply did not reach the host", delivered)
    try await select("Check color")
    guard draft() == "Color draft" else { throw Failure("Posting cleared a different thread's draft") }
    try await select("Check layout")
    guard draft().isEmpty else { throw Failure("Sent reply returned as a draft") }
    try type("Button reply")
    send.performClick(nil)
    try await untilRoom("Post reply button did not publish and clear the draft") {
      let remoteThreads = try await threads(peer)
      return draft().isEmpty && !send.isEnabled && list.string.contains("\u{2068}Native Amber\u{2069}: Button reply") &&
        remoteThreads.first(where: { $0.id == layout.id })?.replies.contains {
          $0.author == "Native Amber" && $0.text == "Button reply"
        } == true
    }
    print("PASS native Enter and Post reply both published to the selected thread and cleared its draft")
    content.layoutSubtreeIfNeeded()
    guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else { throw Failure("Missing reply capture") }
    content.cacheDisplay(in: content.bounds, to: bitmap)
    guard let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("Missing reply PNG") }
    try png.write(to: folder.appendingPathComponent("native-rooms-replies.png"))
    try await untilRoom("Native replies did not dirty the document") { !busy && state?.dirty == true }
    Self.roomSaveName = "native-replies-copy.fig"
    let copy = folder.appendingPathComponent(Self.roomSaveName)
    saveCopy()
    try await untilRoom("Native reply save was not acknowledged") {
      !busy && state?.dirty == false && FileManager.default.fileExists(atPath: copy.path)
    }
    let peerSnapshot: Snapshot = try await peer.request(["op": "automationSnapshot"])
    guard peerSnapshot.dirty else { throw Failure("Room replies did not dirty the host") }
    let grant = ScopedFile(folder.appendingPathComponent("peer-replies-copy.fig"), access: .create)
    peer.scopedFiles.grant(grant)
    defer { peer.scopedFiles.revoke(grant.id) }
    let saved: Snapshot = try await peer.request(["op": "scopedSave", "id": grant.id, "roomId": roomId,
                                                  "revision": peerSnapshot.revision, "visit": peerSnapshot.visit])
    guard !saved.dirty else { throw Failure("Peer reply save was not acknowledged") }
    print("PASS both native reply peers saved scoped FIG copies")
  }

  private func testRoomsResolution(_ peer: Engine, roomId: String, controls: NSView, window: NSWindow, content: NSView,
                                    find: (NSView, String) -> NSView?) async throws {
    struct Thread: Decodable, Equatable {
      struct Reply: Decodable, Equatable { let author, text: String }
      let id, text: String
      let resolved: Bool
      let replies: [Reply]
    }
    struct Status: Decodable {
      struct Comments: Decodable { let threads: [Thread] }
      let comments: Comments?
    }
    guard let show = find(controls, "room-show-resolved") as? NSButton,
          let action = find(controls, "room-resolve-thread") as? NSButton,
          let picker = find(controls, "room-reply-thread") as? NSPopUpButton,
          let input = find(controls, "room-reply-input") as? NSTextField,
          let send = find(controls, "room-reply-send") as? NSButton,
          let list = find(controls, "room-comment-list") as? NSTextView,
          let native = engine else { throw Failure("Joined room is missing native resolution controls") }
    guard show.state == .off, !show.isHiddenOrHasHiddenAncestor, action.isHiddenOrHasHiddenAncestor else {
      throw Failure("Incorrect resolution controls on an empty page")
    }
    let _: Bool = try await native.request(["op": "roomSetGuestName", "roomId": roomId, "name": "Native Amber"])
    try await untilRoom("Guest name was not updated") { room?.guestName == "Native Amber" }
    func threads(_ engine: Engine) async throws -> [Thread] {
      let status: Status = try await engine.request(["op": "roomStatus"])
      guard let threads = status.comments?.threads else { throw Failure("Missing room thread projection") }
      return threads
    }
    func thread(_ engine: Engine, _ id: String) async throws -> Thread {
      guard let thread = try await threads(engine).first(where: { $0.id == id }) else {
        throw Failure("Missing thread in unfiltered room projection")
      }
      return thread
    }
    func select(_ text: String) async throws {
      try await chooseRoomThread(text, picker: picker)
      guard !input.isHiddenOrHasHiddenAncestor else {
        throw Failure("Thread selection did not show Reply")
      }
    }
    func draft() -> String { input.currentEditor()?.string ?? input.stringValue }
    func savePeers(_ suffix: String) async throws {
      Self.roomSaveName = "native-resolution-\(suffix).fig"
      let copy = folder.appendingPathComponent(Self.roomSaveName)
      // Share can update before the canvas finishes refreshing. The file
      // panel rejects Save Copy while the board is busy.
      try await untilRoom("Native resolution save was not ready (\(suffix))") {
        !busy && state?.dirty == true
      }
      saveCopy()
      try await untilRoom("Native resolution save was not acknowledged (\(suffix))") {
        !busy && state?.dirty == false && FileManager.default.fileExists(atPath: copy.path)
      }
      let snapshot: Snapshot = try await peer.request(["op": "automationSnapshot"])
      let grant = ScopedFile(folder.appendingPathComponent("peer-resolution-\(suffix).fig"), access: .create)
      peer.scopedFiles.grant(grant)
      defer { peer.scopedFiles.revoke(grant.id) }
      let saved: Snapshot = try await peer.request(["op": "scopedSave", "id": grant.id, "roomId": roomId,
                                                    "revision": snapshot.revision, "visit": snapshot.visit])
      guard !saved.dirty else { throw Failure("Peer resolution save was not acknowledged") }
    }
    func requireBothDirty() async throws {
      try await untilRoom("Resolution did not dirty both room copies") {
        let snapshot: Snapshot = try await peer.request(["op": "automationSnapshot"])
        return !busy && state?.dirty == true && snapshot.dirty
      }
    }

    let host: Snapshot = try await peer.request(["op": "automationSnapshot"])
    for text in ["Check contrast", "Check spacing"] {
      let accepted: Bool = try await peer.request(["op": "addRoomComment", "roomId": roomId,
        "pageId": host.page, "visit": host.visit, "text": text, "x": 10, "y": 20])
      guard accepted else { throw Failure("Peer refused thread") }
    }
    try await untilRoom("The two open threads did not reach Share") { picker.numberOfItems == 3 && state?.dirty == true }
    let original = try await threads(peer)
    guard let contrast = original.first(where: { $0.text == "Check contrast" }),
          let spacing = original.first(where: { $0.text == "Check spacing" }) else {
      throw Failure("Missing seeded threads")
    }
    try await savePeers("seed")
    guard let clean = state else { throw Failure("Missing room snapshot") }
    let invalid: [(String, String, Int, String, String)] = [
      ("roomResolveComment", roomId, clean.visit + 1, contrast.id, "Page changed"),
      ("roomResolveComment", roomId, clean.visit, "missing-thread", "Thread changed"),
      ("roomReopenComment", roomId, clean.visit, contrast.id, "Thread changed"),
      ("roomResolveComment", roomId + "-other", clean.visit, contrast.id, "Room changed"),
    ]
    for (op, id, visit, threadId, reason) in invalid {
      do {
        let _: Bool = try await native.request(["op": op, "roomId": id, "pageId": clean.page,
                                                "visit": visit, "threadId": threadId])
        throw Failure("A stale resolution action was accepted")
      } catch {
        guard error.localizedDescription.contains(reason) else { throw error }
      }
    }
    guard try await threads(native) == original, try await threads(peer) == original,
          state?.revision == clean.revision, state?.dirty == false else {
      throw Failure("A refused resolution action changed either room copy")
    }
    print("PASS native resolution refused stale page, wrong room, missing thread and wrong resolution")

    try await select("Check contrast")
    guard let editor = input.currentEditor() as? NSTextView, action.isEnabled, action.title == "Resolve" else {
      throw Failure("Missing Resolve on the selected open thread")
    }
    editor.insertText("Keep this draft", replacementRange: editor.selectedRange())
    let negative = trial.hasSuffix("negative")
    if negative { let _: Bool = try await native.request(["op": "testDropRoomUpdates"]) }
    action.performClick(nil)
    try await untilRoom("Resolve did not hide and deselect the thread locally") {
      let local = try await thread(native, contrast.id)
      return local.resolved && picker.numberOfItems == 2 && picker.indexOfSelectedItem == 0 &&
        input.isHiddenOrHasHiddenAncestor && action.isHiddenOrHasHiddenAncestor && !list.string.contains(contrast.text)
    }
    if negative {
      try await untilRoom("Negative control did not drop a Yjs update") {
        let drops: Int = try await native.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
      do {
        try await untilRoom("dropped Yjs update left the host thread open", timeout: .seconds(2)) {
          try await thread(peer, contrast.id).resolved
        }
      } catch {
        guard try await thread(peer, contrast.id) == contrast else { throw error }
        print("PASS negative control: native Share hid the resolved thread; the host thread stayed open")
        throw error
      }
      throw Failure("Negative control delivered the dropped resolution")
    }
    try await untilRoom("Native resolution did not reach the host") { try await thread(peer, contrast.id).resolved }
    try await requireBothDirty()
    try await savePeers("resolved")
    show.performClick(nil)
    guard show.state == .on, picker.numberOfItems == 3, picker.indexOfSelectedItem == 0,
          list.string.contains(contrast.text) else { throw Failure("Show resolved did not reveal the deselected thread") }
    try await select(contrast.text)
    guard draft() == "Keep this draft", action.title == "Reopen" else {
      throw Failure("Showing a resolved thread lost its draft or Reopen action")
    }
    show.performClick(nil)
    guard show.state == .off, picker.indexOfSelectedItem == 0, input.isHiddenOrHasHiddenAncestor else {
      throw Failure("Hiding a selected resolved thread did not deselect it")
    }
    show.performClick(nil)
    try await select(contrast.text)
    guard draft() == "Keep this draft", state?.dirty == false else {
      throw Failure("Local visibility changed the draft or dirtied the saved document")
    }
    action.performClick(nil)
    try await untilRoom("Reopen did not update the selected thread on both peers") {
      let remote = try await thread(peer, contrast.id)
      return !remote.resolved && action.title == "Resolve" && action.isEnabled && draft() == "Keep this draft"
    }
    try await requireBothDirty()
    print("PASS native Resolve and Reopen converged, dirtied both copies, and preserved the draft across visibility changes")

    func resolveFromPeer(_ id: String) async throws {
      let snapshot: Snapshot = try await peer.request(["op": "automationSnapshot"])
      let accepted: Bool = try await peer.request(["op": "roomResolveComment", "roomId": roomId,
        "pageId": snapshot.page, "visit": snapshot.visit, "threadId": id])
      guard accepted else { throw Failure("Peer refused resolution") }
    }
    try await resolveFromPeer(contrast.id)
    try await untilRoom("Peer resolution did not reach the selected thread") {
      action.title == "Reopen" && send.isEnabled && draft() == "Keep this draft"
    }
    guard let resolved = state else { throw Failure("Missing resolved room snapshot") }
    do {
      let _: Bool = try await native.request(["op": "addRoomComment", "roomId": roomId, "pageId": resolved.page,
        "visit": resolved.visit, "threadId": contrast.id, "text": "Stale reply"])
      throw Failure("A reply composed against an open thread reopened it")
    } catch {
      guard error.localizedDescription.contains("Thread changed") else { throw error }
    }
    send.performClick(nil)
    try await untilRoom("Reply did not reopen the resolved thread on both peers") {
      let remote = try await thread(peer, contrast.id)
      return !remote.resolved && remote.replies == [Thread.Reply(author: "Native Amber", text: "Keep this draft")] &&
        draft().isEmpty && action.title == "Resolve"
    }
    try await resolveFromPeer(spacing.id)
    try await select(spacing.text)
    try await untilRoom("Peer resolution did not update native Reopen") { action.title == "Reopen" && action.isEnabled }
    print("PASS replying to a visibly resolved thread reopened it on both peers")

    content.layoutSubtreeIfNeeded()
    guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
      throw Failure("Missing resolution capture")
    }
    content.cacheDisplay(in: content.bounds, to: bitmap)
    guard let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure("Missing resolution PNG") }
    try png.write(to: folder.appendingPathComponent("native-rooms-resolution.png"))
    try await savePeers("copy")
    print("PASS both native resolution peers saved scoped FIG copies")
  }

  private func testRooms() async throws {
    try await untilRoom("Missing background workspace") { window != nil && superview is WorkspaceView }
    guard let content = window?.contentView, let controls = (superview as? WorkspaceView)?.rooms else {
      throw Failure("Missing native room controls")
    }
    func find(_ view: NSView, _ id: String) -> NSView? {
      if view.identifier?.rawValue == id { return view }
      return view.subviews.lazy.compactMap { find($0, id) }.first
    }
    func button(_ id: String) throws -> NSButton {
      guard let button = find(controls, id) as? NSButton, button.isEnabled, !button.isHiddenOrHasHiddenAncestor else {
        throw Failure("Missing enabled native control: " + id)
      }
      return button
    }
    func capture(_ name: String) throws {
      content.layoutSubtreeIfNeeded()
      guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
        throw Failure("Missing native room capture")
      }
      content.cacheDisplay(in: content.bounds, to: bitmap)
      guard let png = bitmap.representation(using: .png, properties: [:]) else {
        throw Failure("Missing native room PNG")
      }
      try png.write(to: folder.appendingPathComponent(name))
    }
    func peerState(_ peer: Engine) async throws -> Snapshot {
      try await peer.request(["op": "automationSnapshot"])
    }
    func edit(_ peer: Engine, _ intent: [String: Any]) async throws -> Snapshot {
      let state = try await peerState(peer)
      return try await peer.request(["op": "apply", "intent": intent, "revision": state.revision,
                                     "visit": state.visit, "requestId": UUID().uuidString])
    }

    newDesign()
    try await untilRoom("Could not open original native tab") { !busy && state != nil }
    insert()
    try await untilRoom("Missing original native edit") { !busy && state?.rows.contains { $0.name == "Port witness" } == true }
    guard let original = state?.rows.first(where: { $0.name == "Port witness" }) else { throw Failure("Missing original") }
    let originalTab = active
    try button("room-panel").performClick(nil)
    try button("room-share").performClick(nil)
    try await untilRoom("Share did not attach the active file") { !busy && room?.hasDocument == true }
    try button("room-copy").performClick(nil)
    guard let share = room, roomWitnessPasteboard.string(forType: .string) == share.link,
          let input = find(controls, "room-input") as? NSTextField else {
      throw Failure("Missing copied share link or join input")
    }

    let peer = Engine()
    defer { peer.close() }
    try await peer.start()
    let pending: Snapshot = try await peer.request(["op": "new", "name": "Room peer.fig"])
    let waiting: RoomStatus = try await peer.request(["op": "roomAttach", "roomId": UUID().uuidString, "seed": false])
    guard !waiting.hasDocument else { throw Failure("Empty room unexpectedly contained a document") }
    let blank = folder.appendingPathComponent("waiting-room.fig")
    let grant = ScopedFile(blank, access: .create)
    peer.scopedFiles.grant(grant)
    do {
      let _: Snapshot = try await peer.request(["op": "scopedSave", "id": grant.id, "roomId": waiting.id,
                                                "revision": pending.revision, "visit": pending.visit])
      throw Failure("Save Copy accepted a missing room document")
    } catch {
      guard error.localizedDescription.contains("Room document unavailable"),
            !FileManager.default.fileExists(atPath: blank.path) else { throw error }
    }
    peer.scopedFiles.revoke(grant.id)
    let _: Bool = try await peer.request(["op": "roomLeave"])
    print("PASS room Save Copy refused the empty guest placeholder")
    let _: RoomStatus = try await peer.request(["op": "roomAttach", "roomId": share.link, "seed": false])
    try await untilRoom("Share did not deliver the original file to the peer") {
      try await peerState(peer).rows.contains { $0.name == original.name && $0.x == original.x }
    }
    let _: Bool = try await peer.request(["op": "roomLeave"])
    let created = try await edit(peer, ["kind": "create", "name": "Room badge", "x": 40, "y": 80,
                                        "width": 80, "height": 60])
    guard let rectangle = created.selection.first else { throw Failure("Peer could not create shape") }
    let converted = try await edit(peer, ["kind": "componentCreate", "ids": [rectangle]])
    guard let component = converted.selection.first else { throw Failure("Peer could not create component") }
    let instanceState = try await edit(peer, ["kind": "instanceCreate", "componentId": component, "x": 140, "y": 80])
    guard let instance = instanceState.rows.first(where: { $0.componentId == component }) else {
      throw Failure("Peer could not create the component instance")
    }
    let alternate = try await edit(peer, ["kind": "create", "shape": "FRAME", "name": "Alternate badge",
                                          "x": 40, "y": 180, "width": 80, "height": 60])
    guard let frame = alternate.selection.first else { throw Failure("Peer could not create alternate frame") }
    let alternateComponent = try await edit(peer, ["kind": "componentCreate", "ids": [frame]])
    guard let replacement = alternateComponent.selection.first else { throw Failure("Missing alternate component") }
    let remote: RoomStatus = try await peer.request(["op": "roomAttach", "seed": true])
    for value in [remote.id, "openpencil://join?room=" + remote.id, "https://example.test/?room=" + remote.id] {
      let parsed: String? = try await peer.request(["op": "roomParse", "value": value])
      guard parsed == remote.id else { throw Failure("A supported room invitation was rejected") }
    }
    for value in ["", remote.link + "?room=" + remote.id, "openpencil://other?room=" + remote.id] {
      let parsed: String? = try await peer.request(["op": "roomParse", "value": value])
      guard parsed == nil else { throw Failure("An empty or ambiguous room invitation was accepted") }
    }

    let previousOrder = order
    input.stringValue = "not a room"
    try button("room-join").performClick(nil)
    try await untilRoom("Invalid room link did not stop the join") {
      !busy && notice.stringValue == (roomLabels["invalidRoomLink"] ?? "Enter a valid room link or ID.")
    }
    guard active == originalTab, order == previousOrder, room == share else {
      throw Failure("Invalid room link changed an open tab")
    }
    input.stringValue = remote.link
    try button("room-join").performClick(nil)
    try await untilRoom("Join did not open and project the peer document") {
      !busy && room?.id == remote.id && room?.hasDocument == true &&
        state?.rows.contains { $0.id == instance.id && $0.componentId == component } == true
    }
    let joinedTab = active
    guard joinedTab != originalTab, order == previousOrder + [joinedTab],
          tabs[originalTab]?.state.rows.contains(where: { $0.id == original.id && $0.x == original.x }) == true else {
      throw Failure("Join did not preserve the original open file")
    }
    apply(["kind": "create", "name": "Native room edit", "x": 16, "y": 110, "width": 80, "height": 60])
    try await untilRoom("Native edit did not reach the peer") {
      try await peerState(peer).rows.contains { $0.name == "Native room edit" && $0.x == 16 }
    }
    print("PASS native Share, copy link, invalid join, new tab and edit to peer")

    if trial.hasSuffix("negative") {
      let _: Bool = try await peer.request(["op": "testDropRoomUpdates"])
    }
    let updated = try await edit(peer, ["kind": "instanceSwap", "id": instance.id, "componentId": replacement])
    guard updated.rows.contains(where: { $0.id == instance.id && $0.componentId == replacement }) else {
      throw Failure("Peer could not swap the instance component")
    }
    if trial.hasSuffix("negative") {
      try await untilRoom("Negative control did not drop a Yjs update") {
        let drops: Int = try await peer.request(["op": "testDroppedRoomUpdates"])
        return drops > 0
      }
    }
    do {
      try await untilRoom("peer instance swap did not reach native") {
        !busy && state?.rows.contains { $0.id == instance.id && $0.componentId == replacement } == true
      }
    } catch {
      if trial.hasSuffix("negative"),
         state?.rows.contains(where: { $0.id == instance.id && $0.componentId == component }) == true {
        print("PASS negative-control baseline retained the original component")
      }
      throw error
    }
    print("PASS peer component instance swap projected in native")
    content.layoutSubtreeIfNeeded()
    guard let link = find(controls, "room-link") as? NSTextField,
          let disclosure = find(controls, "room-disclosure") as? NSTextField,
          link.stringValue == remote.link, !link.isHiddenOrHasHiddenAncestor,
          disclosure.stringValue == "Anyone holding this link can edit this document.",
          !disclosure.isHiddenOrHasHiddenAncestor else {
      throw Failure("Missing visible room link or edit warning")
    }
    try capture("native-rooms.png")

    let text = try await edit(peer, ["kind": "create", "shape": "TEXT", "name": "Room text",
                                     "x": 260, "y": 180, "width": 100, "height": 40])
    guard let label = text.selection.first else { throw Failure("Peer could not create text") }
    try await untilRoom("Room text layer did not reach native") { !busy && state?.rows.contains { $0.id == label } == true }
    let beforeSeed = state?.revision ?? 0
    _ = try await edit(peer, ["kind": "replaceText", "id": label, "start": 0, "end": 0, "text": "ABCD"])
    try await untilRoom("Room text did not reach native") { !busy && (state?.revision ?? 0) > beforeSeed }
    apply(["kind": "select", "ids": [label]])
    try await untilRoom("Native could not select room text") { !busy && state?.labelTarget == label }
    window?.makeFirstResponder(self)
    openLabel(label, in: state?.activePane ?? 0)
    try await untilRoom("Native could not select text characters") { !busy && selectedRange().length > 0 }
    guard let native = engine else { throw Failure("Missing native text engine") }
    requestLabelSelection(label, engine: native, edit: .move("right", false))
    for _ in 0..<2 { requestLabelSelection(label, engine: native, edit: .move("left", true)) }
    let suffix = NSRange(location: 2, length: 2)
    try await untilRoom("Native could not select the text suffix") { !busy && selectedRange() == suffix }
    guard let layerSize = state?.fontSize, selectedText?.caseStyle?.fontSize != 32 else {
      throw Failure("Font-size fixture did not start with a distinct size")
    }
    let beforeFormat = state?.revision ?? 0
    _ = try await edit(peer, ["kind": "formatText", "id": label, "toggle": "fontSize", "input": 32,
                              "start": 2, "end": 4])
    try await untilRoom("Peer formatting did not reach native") { !busy && (state?.revision ?? 0) > beforeFormat }
    let size = lengthFields[sizeField]
    guard selectedRange() == suffix, state?.fontSize == layerSize, Double(size.stringValue) == 32 else {
      throw Failure("Peer formatting left the retained range's size inspector stale")
    }
    size.selectText(nil)
    guard let sizeEditor = size.currentEditor() as? NSTextView else { throw Failure("Missing range size editor") }
    sizeEditor.insertText("*2", replacementRange: sizeEditor.selectedRange())
    sizeEditor.doCommand(by: #selector(NSResponder.moveUp(_:)))
    sizeEditor.doCommand(by: #selector(NSResponder.insertNewline(_:)))
    try await untilRoom("Relative size step did not use the peer's range size") {
      !busy && selectedRange() == suffix && selectedText?.caseStyle?.fontSize == 65 && state?.fontSize == layerSize
    }
    print("PASS peer range formatting refreshed the font size inspector and relative step")
    requestLabelSelection(label, engine: native, edit: .move("all", false))
    try await untilRoom("Native could not reselect the full label") { !busy && selectedRange().length == 4 }
    let range = selectedRange()
    var raceFailure: Error?
    var intervening: String?
    native.witnessNativeReply = { request in
      guard request["op"] as? String == "automationSnapshot" else { return }
      native.witnessNativeReply = nil
      let notify = native.onRoomDocumentChanged
      var arrived = false
      native.onRoomDocumentChanged = { ids in
        arrived = true
        notify?(ids)
      }
      defer { native.onRoomDocumentChanged = notify }
      do {
        let next = try await edit(peer, ["kind": "create", "name": "Intervening peer edit",
                                         "x": 360, "y": 230, "width": 80, "height": 40])
        try await self.untilRoom("Peer edit did not arrive before range measurement") { arrived }
        intervening = next.selection.first
      } catch {
        raceFailure = error
      }
    }
    let unrelated = try await edit(peer, ["kind": "create", "name": "Unrelated peer edit",
                                         "x": 360, "y": 180, "width": 80, "height": 40])
    try await untilRoom("Unrelated peer edit did not reach native") {
      !busy && state?.rows.contains { $0.name == "Unrelated peer edit" } == true
    }
    if let raceFailure { throw raceFailure }
    guard let firstRaster = unrelated.selection.first, let intervening,
          state?.rows.contains(where: { $0.id == intervening }) == true,
          state?.images.contains(where: { $0.id == firstRaster }) == false,
          pictures[firstRaster] != nil, pictures[intervening] != nil else {
      throw Failure("A stale range measurement lost a raster from the earlier snapshot")
    }
    print("PASS peer edit between snapshot and range measurement retained both rasters")
    guard selectedRange() == range, let window,
          let backspace = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: "\u{7f}",
            charactersIgnoringModifiers: "\u{7f}", isARepeat: false, keyCode: 51) else {
      throw Failure("Unrelated peer edit ended native text editing")
    }
    keyDown(with: backspace)
    try await untilRoom("Backspace did not edit the text in place") {
      !busy && state?.labelTarget == label && state?.labelText == "" && selectedRange().location == 0
    }
    print("PASS unrelated peer edit preserved the text range and Backspace kept the layer")

    _ = try await edit(peer, ["kind": "select", "ids": [label]])
    try await untilRoom("Backspace did not sync to the peer") { try await peerState(peer).labelText == "" }
    _ = try await edit(peer, ["kind": "replaceText", "id": label, "start": 0, "end": 0, "text": "ABCD"])
    try await untilRoom("Peer text refill did not reach native") { !busy && state?.labelText == "ABCD" }
    openLabel(label, in: state?.activePane ?? 0)
    try await untilRoom("Native could not reselect text characters") { !busy && selectedRange().length > 0 }
    let beforePrefix = state?.revision ?? 0
    _ = try await edit(peer, ["kind": "replaceText", "id": label, "start": 0, "end": 0, "text": "peer "])
    try await untilRoom("Peer text refresh retained stale character offsets") {
      !busy && (state?.revision ?? 0) > beforePrefix && selectedRange().location == NSNotFound
    }
    print("PASS native peer text refresh discarded stale character offsets")
    let removable = try await edit(peer, ["kind": "create", "shape": "TEXT", "name": "Removable text",
                                          "x": 260, "y": 250, "width": 100, "height": 40])
    guard let removed = removable.selection.first else { throw Failure("Peer could not create removable text") }
    try await untilRoom("Removable text did not reach native") { !busy && state?.rows.contains { $0.id == removed } == true }
    apply(["kind": "select", "ids": [removed]])
    try await untilRoom("Native could not select removable text") { !busy && state?.labelTarget == removed }
    openLabel(removed, in: state?.activePane ?? 0)
    try await untilRoom("Native could not enter editing before removal") { !busy && selectedRange().location == 0 }
    _ = try await edit(peer, ["kind": "undo"])
    try await untilRoom("Removing the peer text layer did not end native editing") {
      !busy && state?.rows.contains { $0.id == removed } == false && selectedRange().location == NSNotFound
    }
    print("PASS removing the peer text layer ended native editing")

    saveCopy()
    guard let accept = Self.roomSavePanel else { throw Failure("Missing live room Save Copy panel") }
    Self.roomSavePanel = nil
    _ = try await edit(peer, ["kind": "create", "name": "Edit during Save Copy",
                              "x": 260, "y": 80, "width": 80, "height": 60])
    try await untilRoom("Peer edit did not arrive while Save Copy was open") {
      !busy && state?.rows.contains { $0.name == "Edit during Save Copy" } == true
    }
    let live = folder.appendingPathComponent(Self.roomSaveName)
    accept(live)
    try await untilRoom("Save Copy silently lost the destination after a peer edit") {
      !busy && state?.dirty == false && FileManager.default.fileExists(atPath: live.path)
    }
    print("PASS room Save Copy retained the destination after a peer edit")
    Self.roomSaveName = "native-room-copy.fig"

    try button("room-leave").performClick(nil)
    try await untilRoom("Leave did not detach the native copy") { !busy && room == nil }
    let latest = try await edit(peer, ["kind": "instanceSwap", "id": instance.id, "componentId": component])
    guard latest.rows.contains(where: { $0.id == instance.id && $0.componentId == component }) else {
      throw Failure("Peer could not edit after native leave")
    }
    try await Task.sleep(for: .milliseconds(600))
    guard active == joinedTab,
          state?.rows.contains(where: { $0.id == instance.id && $0.componentId == replacement }) == true else {
      throw Failure("Detached copy accepted a later peer update")
    }
    let url = folder.appendingPathComponent("native-room-copy.fig")
    saveCopy()
    try await untilRoom("Scoped Save Copy did not acknowledge the detached FIG") {
      !busy && state?.dirty == false && FileManager.default.fileExists(atPath: url.path)
    }
    print("PASS native leave retained the swapped component while the peer reverted; scoped save acknowledged")

    try await Task.sleep(for: .seconds(5))
    input.stringValue = remote.id
    try button("room-join").performClick(nil)
    try await untilRoom("Second join did not create the room tab") {
      !busy && active != joinedTab && room?.id == remote.id
    }
    if trial == "native-rooms-rejoin-control" {
      print("PASS negative control: second join opened a room tab")
    }
    try await untilRoom("Second join did not reopen the room", timeout: .seconds(24)) {
      !busy && room?.id == remote.id && room?.hasDocument == true
    }
    try await untilRoom("Second join did not project the current room document") {
      !busy && active != joinedTab &&
        state?.rows.contains { $0.id == instance.id && $0.componentId == component } == true
    }
    try capture("native-rooms-rejoin.png")
    print("PASS native second join opened a new tab with the current room document")
    let closingTab = active
    _ = try await edit(peer, ["kind": "create", "name": "Edit before closing",
                              "x": 370, "y": 80, "width": 70, "height": 60])
    try await untilRoom("Peer edit did not dirty the new tab") { !busy && state?.dirty == true }
    Self.roomSaveName = "native-room-close.fig"
    saveCopy(closeAfter: true)
    guard let closeAccept = Self.roomSavePanel else { throw Failure("Missing Save and Close panel") }
    Self.roomSavePanel = nil
    _ = try await edit(peer, ["kind": "create", "name": "Edit during Save and Close",
                              "x": 450, "y": 80, "width": 70, "height": 60])
    try await untilRoom("Peer edit did not arrive while Save and Close was open") {
      !busy && state?.rows.contains { $0.name == "Edit during Save and Close" } == true
    }
    let closeCopy = folder.appendingPathComponent(Self.roomSaveName)
    closeAccept(closeCopy)
    try await untilRoom("Save and Close lost its destination or did not close the tab") {
      !busy && !order.contains(closingTab) && FileManager.default.fileExists(atPath: closeCopy.path)
    }
    print("PASS room Save and Close wrote the copy after a peer edit and closed the tab")
  }

  private func escapePinDrag(in window: NSWindow) throws {
    guard let key = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
      windowNumber: window.windowNumber, context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
      isARepeat: false, keyCode: 53) else { throw Failure("Missing Escape event") }
    keyDown(with: key)
  }

  private func testRoomsInterop() async throws {
    try await untilRoom("Missing background workspace") { window != nil && superview is WorkspaceView }
    guard let content = window?.contentView, let controls = (superview as? WorkspaceView)?.rooms else {
      throw Failure("Missing native room controls")
    }
    func find(_ view: NSView, _ id: String) -> NSView? {
      if view.identifier?.rawValue == id { return view }
      return view.subviews.lazy.compactMap { find($0, id) }.first
    }
    func button(_ id: String) throws -> NSButton {
      guard let button = find(controls, id) as? NSButton, button.isEnabled, !button.isHiddenOrHasHiddenAncestor else {
        throw Failure("Missing enabled native control: " + id)
      }
      return button
    }
    func writeMarker(_ name: String, _ value: String = "ok") throws {
      let tmp = folder.appendingPathComponent(name + ".tmp")
      let dst = folder.appendingPathComponent(name)
      try value.write(to: tmp, atomically: true, encoding: .utf8)
      try FileManager.default.moveItem(at: tmp, to: dst)
    }
    func waitForMarker(_ name: String, timeout: Duration = .seconds(35)) async throws -> String {
      let path = folder.appendingPathComponent(name)
      try await untilRoom("Timed out waiting for marker: " + name, timeout: timeout) {
        FileManager.default.fileExists(atPath: path.path)
      }
      return try String(contentsOf: path, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    newDesign()
    try await untilRoom("Could not open native tab") { !busy && state != nil }
    insert()
    try await untilRoom("Missing initial native layer") {
      !busy && state?.rows.contains { $0.name == "Port witness" } == true
    }
    let originalTab = active
    try button("room-panel").performClick(nil)
    try button("room-share").performClick(nil)
    try await untilRoom("Native Share did not attach the active file") { !busy && room?.hasDocument == true }
    try button("room-copy").performClick(nil)
    guard let share = room, roomWitnessPasteboard.string(forType: .string) == share.link,
          let input = find(controls, "room-input") as? NSTextField else {
      throw Failure("Missing copied native share link or join input")
    }
    try writeMarker("native-link.txt", share.link)

    _ = try await waitForMarker("browser-live.txt")
    try await untilRoom("Browser live edit did not reach native", timeout: .seconds(25)) {
      !busy && state?.rows.contains { $0.name == "Browser live edit" && $0.x == 180 } == true
    }
    apply(["kind": "create", "name": "Native live edit", "x": 16, "y": 110, "width": 80, "height": 60])
    try await untilRoom("Native live edit did not commit") {
      !busy && state?.rows.contains { $0.name == "Native live edit" && $0.x == 16 } == true
    }
    layoutSubtreeIfNeeded()
    let pane = panes.first ?? singlePane
    let point = CGPoint(x: pane.origin.x + 56 * pane.scale, y: pane.origin.y + 140 * pane.scale)
    guard pane.bounds.contains(point), let cursorWindow = window,
          let event = NSEvent.mouseEvent(with: .mouseMoved, location: convert(point, to: nil),
            modifierFlags: [], timestamp: 0, windowNumber: cursorWindow.windowNumber, context: nil,
            eventNumber: 1, clickCount: 0, pressure: 0) else { throw Failure("Missing native room cursor") }
    mouseMoved(with: event)
    try writeMarker("native-live.txt", share.guestName)

    if trial.hasSuffix("negative") {
      _ = try await waitForMarker("negative-sent.txt")
      do {
        try await untilRoom("dropped browser update did not reach native", timeout: .seconds(4)) {
          !busy && state?.rows.contains { $0.name == "Dropped browser edit" } == true
        }
        try writeMarker("negative-done.txt", "unexpected")
        throw Failure("dropped browser update unexpectedly reached native")
      } catch let error as Failure where error.localizedDescription == "dropped browser update did not reach native" {
        try writeMarker("negative-done.txt", "missed")
        throw error
      }
    }

    _ = try await waitForMarker("partitioned.txt")
    apply(["kind": "create", "name": "Native offline layer", "x": 20, "y": 190, "width": 80, "height": 60])
    try await untilRoom("Native offline layer did not commit") {
      !busy && state?.rows.contains { $0.name == "Native offline layer" && $0.x == 20 } == true
    }
    guard state?.rows.contains(where: { $0.name == "Browser offline layer" }) == false else {
      throw Failure("Browser offline layer leaked across partitioned WebRTC link")
    }
    try writeMarker("native-offline.txt")

    _ = try await waitForMarker("reconnected.txt")
    try await untilRoom("Browser offline layer did not converge on native after reconnect", timeout: .seconds(25)) {
      !busy && state?.rows.contains { $0.name == "Browser offline layer" && $0.x == 120 && $0.y == 190 } == true
    }
    guard let link = find(controls, "room-link") as? NSTextField,
          let disclosure = find(controls, "room-disclosure") as? NSTextField,
          link.stringValue == share.link, !link.isHiddenOrHasHiddenAncestor,
          disclosure.stringValue == "Anyone holding this link can edit this document.",
          !disclosure.isHiddenOrHasHiddenAncestor else {
      throw Failure("Missing visible room link or edit warning after reconnect")
    }
    guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
      throw Failure("Missing native interop room capture")
    }
    content.cacheDisplay(in: content.bounds, to: bitmap)
    guard let png = bitmap.representation(using: .png, properties: [:]) else {
      throw Failure("Missing native interop room PNG")
    }
    try png.write(to: folder.appendingPathComponent("native-browser-rooms.png"))

    try button("room-leave").performClick(nil)
    try await untilRoom("Native did not leave room") { !busy && room == nil }
    Self.roomSaveName = "native-interop-copy.fig"
    saveCopy()
    let copy = folder.appendingPathComponent(Self.roomSaveName)
    try await untilRoom("Detached native interop copy did not save") {
      !busy && state?.dirty == false && FileManager.default.fileExists(atPath: copy.path)
    }
    try writeMarker("native-left.txt")

    _ = try await waitForMarker("browser-post-leave.txt")
    try await Task.sleep(for: .milliseconds(500))
    guard state?.rows.contains(where: { $0.name == "Post-leave browser edit" }) == false else {
      throw Failure("Post-leave browser edit leaked into detached native document")
    }
    try writeMarker("native-detached-verified.txt")

    let browserLink = try await waitForMarker("browser-link.txt")
    let previousOrder = order
    input.stringValue = browserLink
    try button("room-join").performClick(nil)
    try await untilRoom("Native did not join browser-hosted room", timeout: .seconds(25)) {
      !busy && room?.hasDocument == true &&
        state?.rows.contains { $0.name == "Browser host layer" && $0.x == 40 && $0.y == 80 } == true
    }
    guard active != originalTab, order == previousOrder + [active],
          tabs[originalTab]?.state.rows.contains(where: { $0.name == "Browser offline layer" }) == true else {
      throw Failure("Joining browser room did not open a new tab preserving the detached native tab")
    }
    apply(["kind": "create", "name": "Native guest edit", "x": 160, "y": 80, "width": 80, "height": 60])
    try await untilRoom("Native guest edit did not commit") {
      !busy && state?.rows.contains { $0.name == "Native guest edit" && $0.x == 160 } == true
    }
    try writeMarker("native-guest.txt")

    guard let guest = find(controls, "room-guest-name") as? NSTextField, let rename = guest.action,
          let picker = find(controls, "room-reply-thread") as? NSPopUpButton,
          let reply = find(controls, "room-reply-input") as? NSTextField,
          let list = find(controls, "room-comment-list") as? NSTextView,
          let action = find(controls, "room-resolve-thread") as? NSButton else {
      throw Failure("Missing mixed room comment controls")
    }
    guest.stringValue = "Native Amber"
    guard guest.sendAction(rename, to: guest.target) else { throw Failure("Native guest rename failed") }
    try await untilRoom("Missing browser comment") {
      !busy && room?.guestName == "Native Amber" && roomComments.first?.author == "Browser Indigo" &&
        list.string.contains("Check spacing")
    }
    try await chooseRoomThread("Check spacing", picker: picker)
    guard let editor = reply.currentEditor() as? NSTextView else { throw Failure("Missing native Reply editor") }
    editor.insertText("Updated spacing", replacementRange: editor.selectedRange())
    try button("room-reply-send").performClick(nil)
    try await untilRoom("Native reply did not commit") {
      !busy && roomComments.first?.replies.first?.text == "Updated spacing"
    }
    guard let original = roomComments.first else { throw Failure("Missing conversation") }

    var revision: Int?
    func checkpoint(_ stage: String, resolved: Bool, live: [RoomComment.Reply]? = nil) async throws {
      let expected = live ?? original.replies
      try await untilRoom("Native conversation did not converge: " + stage) {
        guard !busy, let state, state.dirty, let threads = room?.comments?.threads,
              threads.count == 1, let thread = threads.first else { return false }
        return (revision.map { state.revision == $0 + 1 } ?? true) &&
          thread.id == original.id && thread.resolved == resolved && thread.replies == expected
      }
      if resolved {
        guard !showResolvedRoomComments, !list.string.contains(original.text),
              action.isHiddenOrHasHiddenAncestor else { throw Failure("Resolve left the native thread visible") }
        try button("room-show-resolved").performClick(nil)
        try await chooseRoomThread(original.text, picker: picker)
      } else if showResolvedRoomComments {
        try button("room-show-resolved").performClick(nil)
      }
      guard !action.isHiddenOrHasHiddenAncestor, action.isEnabled, action.title == (resolved ? "Reopen" : "Resolve"),
            list.string.contains(original.text),
            list.string.contains("Updated spacing") == expected.contains(where: { $0.text == "Updated spacing" }),
            list.string.contains("Looks good") == expected.contains(where: { $0.text == "Looks good" }) else {
        throw Failure("Native Share lost the conversation or action: " + stage)
      }
      if let live {
        let buttons = replyButtons(controls)
        guard selectedRoomPin?.thread == original.id, reply.stringValue == "Native draft",
              buttons.compactMap({ $0.identifier?.rawValue }) == live.map({ "room-delete-reply-" + $0.id })
        else { throw Failure("Native Delete reply lost selection, draft or row identity: " + stage) }
        if buttons.count == 1 && window?.firstResponder !== buttons.first {
          throw Failure("Lost focus on the remaining reply")
        }
        if buttons.isEmpty && reply.currentEditor() == nil {
          throw Failure("Last deletion did not focus Reply")
        }
      }
      try await save(stage, capturePNG: stage == "native-resolved" || stage == "native-reopened" || live != nil)
    }

    func save(_ stage: String, capturePNG: Bool) async throws {
      revision = state?.revision
      Self.roomSaveName = "native-\(stage).fig"
      let copy = folder.appendingPathComponent(Self.roomSaveName)
      saveCopy()
      try await untilRoom("Missing native FIG: " + stage) {
        !busy && state?.dirty == false && state?.revision == revision && FileManager.default.fileExists(atPath: copy.path)
      }
      if capturePNG {
        content.layoutSubtreeIfNeeded()
        guard let png = try capture(content, content.bounds).representation(using: .png, properties: [:])
        else { throw Failure("Missing mixed room PNG") }
        try png.write(to: folder.appendingPathComponent("native-\(stage).png"))
      }
      try writeMarker("native-\(stage).txt")
      _ = try await waitForMarker("browser-\(stage).txt")
    }

    try await checkpoint("seed", resolved: false)
    action.performClick(nil)
    try await checkpoint("native-resolved", resolved: true)
    action.performClick(nil)
    try await checkpoint("native-reopened", resolved: false)
    try await checkpoint("browser-resolved", resolved: true)
    try await checkpoint("browser-reopened", resolved: false)
    print("PASS native Share synchronized Resolve and Reopen in both directions")

    try await untilRoom("Missing browser reply") {
      !busy && roomComments.first?.replies.count == 2
    }
    guard let added = roomComments.first?.replies.last, added.author == "Browser Indigo", added.text == "Looks good"
    else { throw Failure("Wrong browser reply") }
    try await chooseRoomThread(original.text, picker: picker)
    guard let draft = reply.currentEditor() as? NSTextView else { throw Failure("Missing native draft editor") }
    draft.insertText("Native draft", replacementRange: draft.selectedRange())
    try await checkpoint("both-replies", resolved: false, live: original.replies + [added])
    let remove = try button("room-delete-reply-" + added.id)
    guard window?.makeFirstResponder(remove) == true else { throw Failure("Cannot focus Delete reply") }
    remove.performClick(nil)
    try await checkpoint("native-deleted", resolved: false, live: original.replies)
    try await checkpoint("browser-deleted", resolved: false, live: [])
    print("PASS mixed room Delete reply in both directions with native draft intact")

    for actor in ["native", "browser"] {
      let first = actor == "native"
      if !first {
        guard let composer = find(controls, "room-comment-input") as? NSTextField,
              window?.makeFirstResponder(composer) == true, let editor = composer.currentEditor() as? NSTextView
        else { throw Failure("Missing native comment composer") }
        editor.insertText("Check alignment", replacementRange: editor.selectedRange())
        try button("room-comment-send").performClick(nil)
      }
      try await untilRoom("Missing thread before " + actor + " Delete") {
        !busy && state?.dirty == true && roomComments.count == 1 && roomComments.first?.replies.count == (first ? 1 : 0)
      }
      guard let target = roomComments.first, let prior = revision, state?.revision == prior + 1,
            target.text == (first ? original.text : "Check alignment"),
            target.author == (first ? original.author : "Native Amber"),
            first ? target.id == original.id && target.replies.first?.text == "Spacing approved" : target.id != original.id
      else { throw Failure("Wrong thread before " + actor + " Delete") }
      if !first {
        try await chooseRoomThread(target.text, picker: picker)
        guard let editor = reply.currentEditor() as? NSTextView else { throw Failure("Missing new Reply editor") }
        editor.insertText("Native draft", replacementRange: editor.selectedRange())
      }
      try await save(actor + "-before", capturePNG: false)
      guard let before = state, !before.dirty, reply.stringValue == "Native draft" else {
        throw Failure("Missing clean native draft")
      }
      let cancel = try askPinDelete(target)
      cancel(.alertFirstButtonReturn)
      guard !busy, pinDeletion == nil, state?.dirty == false, state?.revision == before.revision,
            state?.undo == before.undo, state?.redo == before.redo, roomComments == [target],
            selectedRoomPin?.thread == target.id, reply.stringValue == "Native draft",
            list.string.contains(target.text), window?.firstResponder === self else {
        throw Failure("Native Cancel changed the thread, draft or focus")
      }
      try await save(actor + "-cancel", capturePNG: true)

      // Both prompts must be open before the non-author confirms.
      let answer = try askPinDelete(target)
      _ = try await waitForMarker("browser-\(actor)-pending.txt")
      try writeMarker("native-\(actor)-pending.txt")
      if first { answer(.alertSecondButtonReturn) }
      try await untilRoom("Missing " + actor + " thread deletion") {
        !busy && state?.dirty == true && pinDeletion == nil && room?.comments?.threads.isEmpty == true
      }
      answer(.alertSecondButtonReturn)
      let marks = roomPins(in: singlePane, index: 0, page: before.page, pan: .zero)
      guard !busy, state?.revision == before.revision + 1, state?.undo == before.undo, state?.redo == before.redo,
            marks.pins.isEmpty, marks.counts.isEmpty, selectedRoomPin == nil, window?.firstResponder === self,
            !list.string.contains(target.text), picker.indexOfSelectedItem == 0, reply.isHiddenOrHasHiddenAncestor
      else { throw Failure("Whole-thread Delete left stale UI or changed history: " + actor) }
      try await save(actor + "-removed", capturePNG: true)
    }
    print("PASS mixed room Cancel and whole-thread Delete in both directions")

    try await untilRoom("Missing browser pin on host layer") {
      !busy && state?.dirty == true && roomComments.first?.text == "Move  this pin → café"
    }
    guard let engine, let window, let posted = state, let prior = revision, posted.revision == prior + 1,
          let pin = roomComments.first, pin.author == "Browser Indigo", pin.nodeName == "Browser host layer",
          pin.x == 80, pin.y == 110 else { throw Failure("Wrong starting pin") }
    guard let composer = find(controls, "room-comment-input") as? NSTextField,
          window.makeFirstResponder(composer), let pageDraft = composer.currentEditor() as? NSTextView
    else { throw Failure("Missing page comment editor before moving the pin") }
    pageDraft.insertText("Native page draft", replacementRange: pageDraft.selectedRange())
    try await chooseRoomThread(pin.text, picker: picker)
    guard let pinDraft = reply.currentEditor() as? NSTextView, pinDraft.string.isEmpty else {
      throw Failure("Expected an empty Reply for the new pin")
    }
    pinDraft.insertText("Native pin draft", replacementRange: pinDraft.selectedRange())
    picker.menu?.performActionForItem(at: 0)
    try button("room-panel").performClick(nil)
    func positionCamera(_ snapshot: Snapshot, x: CGFloat, y: CGFloat) async throws -> Snapshot {
      let zoomed: Snapshot = try await engine.request(["op": "zoomPane", "revision": snapshot.revision,
        "visit": snapshot.visit, "index": 0, "camera": ["x": x, "y": y, "zoom": 1.5]])
      anchors.removeValue(forKey: 0)
      try show(zoomed)
      content.layoutSubtreeIfNeeded()
      return zoomed
    }
    let zoomed = try await positionCamera(posted, x: 130, y: 110)
    let start = CGPoint(x: 80, y: 110)
    let canvas = CGPoint(x: 140, y: 160)
    let layer = CGPoint(x: 180, y: 100)
    func checkTip(_ point: CGPoint) throws {
      let at = tip(on: self, at: point)
      let marks = roomPins(in: singlePane, index: 0, page: posted.page, pan: .zero)
      guard singlePane.scale == 1.5, marks.pins.count == 1, let mark = marks.pins.first,
            mark.thread.id == pin.id, mark.frame == CGRect(x: at.x, y: at.y - 32, width: 32, height: 32),
            selectedRoomPin == nil, !busy, state?.undo == posted.undo, state?.redo == posted.redo,
            state?.paneSelections == posted.paneSelections, state?.paneCameras == zoomed.paneCameras
      else { throw Failure("Wrong native pin or changed view/history at \(point)") }
    }
    func mouse(_ type: NSEvent.EventType, _ point: CGPoint) throws {
      let at = tip(on: self, at: point)
      try roomMouse(type, at: CGPoint(x: at.x + 8, y: at.y - 8))
    }
    func preview(from origin: CGPoint, to target: CGPoint) throws {
      try mouse(.leftMouseDown, origin)
      try mouse(.leftMouseDragged, target)
      try checkTip(target)
      guard state?.revision == revision, state?.dirty == false, roomComments.first?.x == origin.x,
            roomComments.first?.y == origin.y else { throw Failure("Drag changed the saved pin before release") }
    }
    try checkTip(start)
    try await save("pin-start", capturePNG: true)
    try preview(from: start, to: canvas)
    try writeMarker("native-preview.txt")
    _ = try await waitForMarker("native-preview-seen.txt")
    try escapePinDrag(in: window)
    try mouse(.leftMouseUp, canvas)
    _ = try await waitForMarker("browser-preview.txt")
    try checkTip(start)
    guard roomPinPress == nil, state?.revision == revision, state?.dirty == false, roomComments == [pin]
    else { throw Failure("Escape or remote preview moved the native pin") }
    try writeMarker("browser-preview-seen.txt")
    try await save("pin-cancel", capturePNG: false)

    func moved(_ stage: String, to point: CGPoint, node: String?) async throws {
      guard let previous = revision else { throw Failure("Missing revision before drop") }
      try await untilRoom("Missing mixed pin drop: " + stage) {
        !busy && state?.revision == previous + 1 && state?.dirty == true && roomPinPress == nil &&
          roomComments.first?.x == point.x && roomComments.first?.y == point.y && roomComments.first?.nodeName == node
      }
      try checkTip(point)
    }
    try preview(from: start, to: canvas)
    try mouse(.leftMouseUp, canvas)
    try await moved("native", to: canvas, node: nil)
    try await save("pin-canvas", capturePNG: true)

    // The browser drops while AppKit is still holding a different preview.
    try preview(from: canvas, to: start)
    try writeMarker("native-holding.txt")
    try await moved("browser", to: layer, node: "Native guest edit")
    let dropped = state?.revision
    try mouse(.leftMouseUp, start)
    try checkTip(layer)
    guard state?.revision == dropped, state?.dirty == true else { throw Failure("Stale release changed the drop") }
    try await save("pin-layer", capturePNG: true)
    print("PASS mixed room pin previews, Escape, both drops and stale release")

    guard let saved = state, let movedPin = roomComments.first else { throw Failure("Missing saved pin") }
    let distant = try await positionCamera(saved, x: -900, y: 500)
    try button("room-panel").performClick(nil)
    _ = try await waitForMarker("browser-away.txt")
    guard !singlePane.bounds.contains(tip(on: self, at: layer)), singlePane.scale == 1.5,
          state?.paneCameras == distant.paneCameras, selectedRoomPin == nil, picker.indexOfSelectedItem == 0
    else { throw Failure("Expected an offscreen, unselected native pin") }
    try await chooseRoomThread(pin.text, picker: picker)
    func checkOpenedPin(afterReply: Bool = false) throws {
      let at = tip(on: self, at: layer)
      let pane = singlePane
      let marks = roomPins(in: pane, index: 0, page: saved.page, pan: .zero)
      guard state?.paneCameras == [PaneCamera(x: layer.x, y: layer.y, zoom: 1.5)],
            abs(at.x - pane.bounds.midX) < 0.01, abs(at.y - pane.bounds.midY) < 0.01,
            pane.scale == 1.5, let mark = marks.pins.first, mark.selected, mark.thread.id == pin.id,
            mark.frame.minX == at.x, mark.frame.maxY == at.y
      else { throw Failure("Native Share did not center the moved pin at 150%") }
      guard composer.stringValue == "Native page draft", reply.stringValue == (afterReply ? "" : "Native pin draft"),
            let state, !busy, state.dirty == afterReply, state.revision == saved.revision + (afterReply ? 1 : 0),
            afterReply || roomComments == [movedPin],
            state.page == saved.page, state.visit == saved.visit, state.selection == saved.selection,
            state.undo == saved.undo, state.redo == saved.redo
      else { throw Failure("Share lost a native draft or changed the document") }
    }
    func checkReplyFocus() throws {
      try checkOpenedPin()
      guard (reply.currentEditor() as? NSTextView)?.string == "Native pin draft"
      else { throw Failure("Share lost native Reply focus") }
    }
    try checkReplyFocus()
    try writeMarker("native-opened.txt")
    _ = try await waitForMarker("browser-opened.txt")
    try checkReplyFocus()
    try await save("share-moved", capturePNG: true)
    print("PASS native Share centered the moved pin at 150% and retained the local draft")

    _ = try await waitForMarker("browser-filtered.txt")
    try checkReplyFocus()
    guard let search = find(controls, "room-comment-search") as? NSSearchField,
          search.accessibilityLabel() == "Search comments", !search.isHiddenOrHasHiddenAncestor,
          search.stringValue.isEmpty, list.string.contains(pin.text),
          window.makeFirstResponder(search), let query = search.currentEditor() as? NSTextView
    else { throw Failure("Missing native Share search after the move") }
    func checkResults(_ name: String, matches: Bool, afterReply: Bool = false) throws {
      content.layoutSubtreeIfNeeded()
      try checkOpenedPin(afterReply: afterReply)
      guard window.firstResponder === query, query.string == name,
            picker.selectedItem?.title.contains(pin.text) == true, !reply.isHiddenOrHasHiddenAncestor
      else { throw Failure("Native search lost focus or its Reply target") }
      let options = picker.itemArray.dropFirst().filter { !$0.isHidden }
      if matches {
        guard list.string.hasPrefix("#3 · "), list.string.contains(pin.text), options.count == 1,
              options.first === picker.selectedItem, picker.isEnabled
        else { throw Failure("Missing moved pin in native layer search") }
      } else {
        guard list.string == "No comments match.", options.isEmpty
        else { throw Failure("Unexpected native Share match for " + name) }
      }
    }
    func searchLayer(_ name: String, matches: Bool, afterReply: Bool = false) throws {
      query.selectAll(nil)
      query.insertText(name, replacementRange: query.selectedRange())
      try checkResults(name, matches: matches, afterReply: afterReply)
    }
    try searchLayer("Browser host layer", matches: false)
    try await save("search-old", capturePNG: true)
    try searchLayer("Native guest edit", matches: true)
    try await save("search-new", capturePNG: true)
    print("PASS native Share found the moved pin only by its new layer")

    let mine = try button("room-only-mine")
    guard mine.title == "Only my threads", mine.state == .off else { throw Failure("Expected all threads") }
    mine.performClick(nil)
    try checkResults("Native guest edit", matches: false)
    try await save("mine-before", capturePNG: true)
    _ = try await waitForMarker("browser-mine-waiting.txt")
    try checkResults("Native guest edit", matches: false)
    guard mine.state == .on, room?.guestName == "Native Amber" else { throw Failure("Lost native filter or name") }

    // A filtered-out selection still has its own Reply editor.
    try button("room-reply-send").performClick(nil)
    try await untilRoom("Native pin reply did not commit") {
      !busy && roomComments.first?.replies.count == 1 && reply.stringValue.isEmpty
    }
    guard let postedReply = roomComments.first?.replies.first, postedReply.author == "Native Amber",
          postedReply.text == "Native pin draft", !postedReply.id.isEmpty,
          list.string.contains(postedReply.text), list.string.contains(postedReply.author), mine.state == .on
    else { throw Failure("Only my threads missed the native reply") }
    try checkResults("Native guest edit", matches: true, afterReply: true)
    try searchLayer("Browser host layer", matches: false, afterReply: true)
    try searchLayer("Native guest edit", matches: true, afterReply: true)
    try writeMarker("pin-reply.txt", postedReply.id)
    try await save("mine-replied", capturePNG: true)
    let restored = Board(frame: .zero)
    defer { restored.dispose() }
    guard restored.onlyMyThreads else { throw Failure("Native Only my threads was not restored") }
    print("PASS native Only my threads matched the filtered pin after replying")

    guard let sort = find(controls, "room-comment-sort") as? NSPopUpButton,
          sort.accessibilityLabel() == "Filter and sort", sort.isEnabled, !sort.isHiddenOrHasHiddenAncestor,
          let menu = sort.menu, let baseline = state, let older = roomComments.first,
          window.makeFirstResponder(reply), let pending = reply.currentEditor() as? NSTextView
    else { throw Failure("Missing native sort or selected Reply") }
    pending.insertText("Keep native reply", replacementRange: pending.selectedRange())
    guard window.makeFirstResponder(search), let filter = search.currentEditor() as? NSTextView
    else { throw Failure("Missing native sort search") }
    func filterBy(_ text: String) {
      filter.selectAll(nil)
      filter.insertText(text, replacementRange: filter.selectedRange())
    }
    filterBy("Browser Indigo")
    try writeMarker("native-sort-ready.txt")
    try await untilRoom("Missing newer browser thread") { !busy && roomComments.count == 2 }
    guard let newer = roomComments.last, newer.text == "Check margins", newer.author == "Browser Indigo",
          newer.createdAt > older.createdAt, older.number == 3, newer.number == 4,
          roomComments == [older, newer], mine.state == .on
    else { throw Failure("Wrong room order before sorting") }

    func checkOrder(_ expected: [RoomComment], oldest: Bool, edits: Int, dirty: Bool) throws {
      content.layoutSubtreeIfNeeded()
      let rows = list.string.components(separatedBy: "\n\n")
      let choices = picker.itemArray.dropFirst().filter { !$0.isHidden }
      guard sort.indexOfSelectedItem == (oldest ? 1 : 0),
            rows.count == expected.count, choices.count == expected.count,
            zip(rows, expected).allSatisfy({ row, thread in
              let page = thread.pageId == baseline.page ? "Page 1" : "Proofs"
              return row.hasPrefix("#\(thread.number) · \u{2068}\(page)\u{2069}") && row.contains(thread.text)
            }),
            zip(choices, expected).allSatisfy({ $0.title.hasPrefix("#\($1.number) ") && $0.title.contains($1.text) })
      else { throw Failure("Wrong native Share or Reply order: " + list.string) }
      let marks = roomPins(in: singlePane, index: 0, page: baseline.page, pan: .zero)
      guard marks.pins.count == roomComments.count, marks.counts.isEmpty,
            Set(marks.pins.map(\.thread.id)) == Set(roomComments.map(\.id)),
            marks.pins.contains(where: { $0.selected && $0.thread.id == older.id })
      else { throw Failure("Native Share lost the selected pin or changed page pins") }
      guard picker.selectedItem?.title.contains(older.text) == true, !reply.isHiddenOrHasHiddenAncestor,
            reply.stringValue == "Keep native reply", composer.stringValue == "Native page draft"
      else { throw Failure("Native Share lost the Reply target or drafts") }
      guard let state, !busy, state.revision == baseline.revision + edits, state.dirty == dirty
      else { throw Failure("Wrong native Share revision or save state after \(edits) edits") }
      guard state.page == baseline.page, state.visit == baseline.visit, state.selection == baseline.selection,
            state.paneCameras == baseline.paneCameras, state.undo == baseline.undo, state.redo == baseline.redo
      else { throw Failure("Native Share changed view or history after \(edits) edits") }
    }
    try checkOrder([older], oldest: false, edits: 1, dirty: true)
    mine.performClick(nil)
    guard mine.state == .off else { throw Failure("Native participation filter stayed on") }
    try checkOrder([newer, older], oldest: false, edits: 1, dirty: true)
    try await save("sort-before", capturePNG: true)

    let liveID = try await waitForMarker("sort-reply.txt")
    try await untilRoom("Missing live browser reply while sorting") {
      !busy && roomComments.first?.replies.last?.id == liveID
    }
    guard let updated = roomComments.first, updated.id == older.id, updated.createdAt == older.createdAt,
          updated.replies == older.replies + [.init(id: liveID, author: "Browser Indigo", text: "Browser pin draft")],
          roomComments == [updated, newer], list.string.contains("Browser pin draft"),
          window.firstResponder === filter, filter.string == "Browser Indigo"
    else { throw Failure("Browser reply changed the native search or wrong thread") }
    try checkOrder([newer, updated], oldest: false, edits: 2, dirty: true)
    try await save("sort-replied", capturePNG: true)

    filterBy("margins")
    try checkOrder([newer], oldest: false, edits: 2, dirty: false)
    menu.performActionForItem(at: 1)
    try checkOrder([newer], oldest: true, edits: 2, dirty: false)
    filterBy("Browser Indigo")
    try checkOrder([updated, newer], oldest: true, edits: 2, dirty: false)
    try await save("sort-swapped", capturePNG: true)
    try checkOrder([updated, newer], oldest: true, edits: 2, dirty: false)
    let reopened = Board(frame: .zero)
    defer { reopened.dispose() }
    guard reopened.oldestCommentsFirst else { throw Failure("Native sort preference was not restored") }
    print("PASS native Share and Reply kept independent start order through a live reply and filters")

    let onlyPage = try button("room-only-page")
    try await untilRoom("Missing browser thread on Proofs") {
      !busy && listedRoomComments.count == 3 && state?.revision == baseline.revision + 3
    }
    guard onlyPage.state == .off, mine.state == .off,
          let folio = listedRoomComments.last, folio.pageId != baseline.page, folio.number == 5,
          folio.text == "Review folio", folio.author == "Browser Indigo", folio.createdAt > newer.createdAt,
          roomComments == [updated, newer], listedRoomComments == [updated, newer, folio]
    else { throw Failure("Wrong document numbers before deletion") }
    try checkOrder([updated, newer, folio], oldest: true, edits: 3, dirty: true)
    try await save("numbers-all", capturePNG: true)

    onlyPage.performClick(nil)
    try checkOrder([updated, newer], oldest: true, edits: 3, dirty: false)
    _ = try await waitForMarker("browser-folio-filtered.txt")
    let deleteMargins = try askPinDelete(newer)
    deleteMargins(.alertSecondButtonReturn)
    // The room can publish its new list before the board receives the dirty revision.
    try await untilRoom("Native Delete did not remove #4") {
      !busy && pinDeletion == nil && roomComments == [updated] && state?.revision == baseline.revision + 4
    }
    guard onlyPage.state == .on, search.stringValue == "Browser Indigo", mine.state == .off,
          room?.comments?.threads == [updated, folio]
    else { throw Failure("Delete changed a surviving thread or the native filters") }
    try checkOrder([updated], oldest: true, edits: 4, dirty: true)
    try await save("numbers-filtered", capturePNG: true)

    onlyPage.performClick(nil)
    try checkOrder([updated, folio], oldest: true, edits: 4, dirty: false)
    try await save("numbers-restored", capturePNG: true)
    try checkOrder([updated, folio], oldest: true, edits: 4, dirty: false)
    print("PASS native Share and Reply kept document numbers across pages, deletion and filters")

    // Leave Page 1 away from its pin. A page switch alone must not satisfy centering.
    guard let clean = state else { throw Failure("Missing saved native page") }
    _ = try await positionCamera(clean, x: -900, y: 500)
    selectLayers("selectAll")
    try await untilRoom("Missing native source selection") { !busy && state?.selection.count == 2 }
    let hide = try button("room-hide-comments")
    func checkVisit(_ target: RoomComment, visit: Int, zoom: CGFloat, pageDraft: String, replyDraft: String?) throws {
      content.layoutSubtreeIfNeeded()
      let pane = singlePane
      let point = tip(on: self, at: CGPoint(x: target.x, y: target.y))
      let marks = roomPins(in: pane, index: 0, page: target.pageId, pan: .zero)
      guard let result = state, result.page == target.pageId, result.visit == visit,
            result.selection.isEmpty, result.paneCameras == [PaneCamera(x: target.x, y: target.y, zoom: zoom)],
            pane.scale == zoom, abs(point.x - pane.bounds.midX) < 0.01, abs(point.y - pane.bounds.midY) < 0.01
      else { throw Failure("Native Share did not visit and center " + target.text) }
      guard picker.selectedItem?.title.contains(target.text) == true, search.stringValue == "Browser Indigo",
            composer.stringValue == pageDraft, marks.counts.isEmpty
      else { throw Failure("Wrong native Share target or page draft on " + target.text) }
      if let replyDraft {
        guard hide.state == .off, marks.pins.count == 1, let mark = marks.pins.first,
              mark.selected, mark.thread.id == target.id, mark.frame.minX == point.x, mark.frame.maxY == point.y,
              let editor = reply.currentEditor() as? NSTextView, window.firstResponder === editor,
              editor.string == replyDraft
        else { throw Failure("Wrong native pin, focus or reply draft on " + target.text) }
      } else {
        guard hide.state == .on, marks.pins.isEmpty, selectedRoomPin == nil, reply.isHiddenOrHasHiddenAncestor,
              window.firstResponder === picker, hiddenRoomThread == target.id
        else { throw Failure("Hidden native Share lost picker focus or exposed a pin or reply") }
      }
      guard !busy, !result.dirty, result.revision == clean.revision, result.undo == clean.undo,
            result.redo == clean.redo, room?.comments?.threads == [updated, folio]
      else { throw Failure("Native Share navigation changed history or comments") }
    }
    func openAcrossPages(_ target: RoomComment, zoom: CGFloat, pageDraft: String, replyDraft: String?) async throws {
      guard let source = state, source.page != target.pageId else { throw Failure("Expected off-page native result") }
      try await chooseRoomThread(target.text, picker: picker)
      try checkVisit(target, visit: source.visit + 1, zoom: zoom, pageDraft: pageDraft, replyDraft: replyDraft)
    }
    _ = try await waitForMarker("browser-on-folio.txt")
    guard state?.page == updated.pageId, state?.selection.count == 2,
          state?.paneCameras == [PaneCamera(x: -900, y: 500, zoom: 1.5)]
    else { throw Failure("Browser navigation changed the native view") }
    try await openAcrossPages(folio, zoom: 1, pageDraft: "", replyDraft: "")
    guard let folioReply = reply.currentEditor() as? NSTextView else { throw Failure("Missing folio Reply") }
    folioReply.insertText("Native folio reply", replacementRange: folioReply.selectedRange())
    guard window.makeFirstResponder(composer), let folioPage = composer.currentEditor() as? NSTextView
    else { throw Failure("Missing folio composer") }
    folioPage.insertText("Native folio draft", replacementRange: folioPage.selectedRange())
    try writeMarker("native-on-folio.txt")
    try await save("pages-open", capturePNG: false)
    try await openAcrossPages(updated, zoom: 1.5, pageDraft: "Native page draft", replyDraft: "Keep native reply")
    try await save("pages-return", capturePNG: true)
    // Leave Page 1 off center for the hidden visit.
    guard let returned = state else { throw Failure("Missing Page 1") }
    _ = try await positionCamera(returned, x: -900, y: 500)
    try await openAcrossPages(folio, zoom: 1, pageDraft: "Native folio draft", replyDraft: "Native folio reply")
    try await save("pages-revisit", capturePNG: true)
    print("PASS native Share visited off-page pins and restored Reply focus and both pages' drafts")

    _ = try await waitForMarker("browser-before-hide.txt")
    hide.performClick(nil)
    try await openAcrossPages(updated, zoom: 1.5, pageDraft: "Native page draft", replyDraft: nil)
    let visit = returned.visit + 2
    try writeMarker("native-hidden.txt")
    _ = try await waitForMarker("browser-hidden.txt")
    try checkVisit(updated, visit: visit, zoom: 1.5, pageDraft: "Native page draft", replyDraft: nil)
    try await save("pages-hidden", capturePNG: true)

    hide.performClick(nil)
    try checkVisit(updated, visit: visit, zoom: 1.5, pageDraft: "Native page draft", replyDraft: "Keep native reply")
    try writeMarker("native-shown.txt")
    try await save("pages-shown", capturePNG: true)
    try checkVisit(updated, visit: visit, zoom: 1.5, pageDraft: "Native page draft", replyDraft: "Keep native reply")
    print("PASS hidden native Share kept picker focus and restored Reply independently")

    // Keep #3 visible on both guests while the other guest changes the menu action.
    try button("room-show-resolved").performClick(nil)
    var pinMenu: NSMenu?
    let present = presentRoomPinMenu
    presentRoomPinMenu = { captured, _, _ in pinMenu = captured }
    defer { presentRoomPinMenu = present }
    func openMenu(_ title: String) throws -> NSMenuItem {
      pinMenu = nil
      try mouse(.rightMouseDown, layer)
      guard let item = pinMenu?.items.first, item.title == title, item.isEnabled,
            window.firstResponder === self else { throw Failure("Missing native pin menu " + title) }
      return item
    }
    func dispatch(_ item: NSMenuItem) throws {
      guard let selector = item.action, NSApp.sendAction(selector, to: item.target, from: item)
      else { throw Failure("Could not dispatch native pin " + item.title) }
    }
    func checkPin(_ stage: String, resolved: Bool) throws {
      let marks = roomPins(in: singlePane, index: 0, page: updated.pageId, pan: .zero)
      let title = resolved ? "Reopen" : "Resolve"
      guard showResolvedRoomComments, marks.pins.count == 1, let mark = marks.pins.first, mark.selected,
            mark.thread.id == updated.id, mark.thread.resolved == resolved, mark.thread.replies == updated.replies,
            listedRoomComments == [mark.thread, folio], action.title == title, pinMenu?.items.first?.title == title,
            window.firstResponder === self, !reply.isHiddenOrHasHiddenAncestor,
            reply.stringValue == "Keep native reply", composer.stringValue == "Native page draft"
      else { throw Failure("Native pin menu lost action, focus or drafts: " + stage) }
      guard let state, state.page == updated.pageId, state.visit == visit, state.selection.isEmpty,
            state.paneCameras == [PaneCamera(x: layer.x, y: layer.y, zoom: 1.5)],
            state.undo == clean.undo, state.redo == clean.redo
      else { throw Failure("Native pin menu changed view or history: " + stage) }
    }
    func checkMenu(_ stage: String, resolved: Bool) async throws {
      guard let previous = revision else { throw Failure("Missing saved revision before " + stage) }
      try await untilRoom("Native pin did not converge: " + stage) {
        !busy && state?.revision == previous + 1 && state?.dirty == true &&
          roomComments.first?.resolved == resolved
      }
      try checkPin(stage, resolved: resolved)
      try await save(stage, capturePNG: true)
    }
    _ = try await waitForMarker("browser-holding-resolve.txt")
    try dispatch(openMenu("Resolve"))
    try await checkMenu("menu-native-resolved", resolved: true)
    try dispatch(openMenu("Reopen"))
    try await checkMenu("menu-native-reopened", resolved: false)

    let held = try openMenu("Resolve")
    try writeMarker("native-holding-resolve.txt")
    try await checkMenu("menu-browser-resolved", resolved: true)
    guard held.menu == nil, let replacement = pinMenu?.items.first
    else { throw Failure("Browser Resolve left the native action attached") }
    try writeMarker("native-saw-reopen.txt")
    try await checkMenu("menu-browser-reopened", resolved: false)
    guard replacement.menu == nil else { throw Failure("Browser Reopen left its old native action attached") }
    try dispatch(held)
    guard !busy, state?.dirty == false, state?.revision == clean.revision + 4,
          room?.comments?.threads == [updated, folio], window.firstResponder === self
    else { throw Failure("Stale native Resolve survived the browser round trip") }
    print("PASS native pin menu followed browser changes and rejected stale Resolve")

    let clipboard = roomWitnessPasteboard
    defer { clipboard.releaseGlobally() }
    for resolved in [true, false] {
      let stage = resolved ? "resolved" : "reopened"
      clipboard.clearContents()
      guard clipboard.setString("Native sentinel", forType: .string) else { throw Failure("Missing sentinel") }
      let change = clipboard.changeCount
      if resolved {
        _ = try await waitForMarker("browser-holding-copy.txt")
        try dispatch(openMenu("Resolve"))
        try await checkMenu("menu-copy-resolved", resolved: true)
      }
      _ = try openMenu("Reopen")
      guard let copy = pinMenu?.item(withTitle: "Copy text"), copy.isEnabled
      else { throw Failure("Missing native pin Copy text") }
      if !resolved {
        try writeMarker("native-holding-copy.txt")
        try await checkMenu("menu-copy-reopened", resolved: false)
      }
      _ = try await waitForMarker("browser-copied-" + stage + ".txt")
      guard clipboard.changeCount == change, clipboard.string(forType: .string) == "Native sentinel"
      else { throw Failure("Browser Copy changed native pasteboard") }
      guard let before = room?.comments?.threads, copy.menu === pinMenu, copy.isEnabled,
            !busy, state?.dirty == false, state?.revision == revision
      else { throw Failure("Native Copy lost its menu or clean revision") }
      try dispatch(copy)
      guard clipboard.changeCount != change, let items = clipboard.pasteboardItems, items.count == 1,
            items[0].types == [.string], let body = items[0].string(forType: .string),
            body.utf8.elementsEqual(updated.text.utf8)
      else { throw Failure("Wrong native pin Copy text body: " + stage) }
      try checkPin(stage, resolved: resolved)
      guard !busy, state?.dirty == false, state?.revision == revision, room?.comments?.threads == before
      else { throw Failure("Native Copy edited the document") }
      try writeMarker("native-copied-" + stage + ".txt")
      try await save("menu-copied-" + stage, capturePNG: true)
    }
    print("PASS native pin Copy text kept exact bodies, focus and drafts through peer changes")

    _ = try await waitForMarker("browser-delete-held.txt")
    try dispatch(openMenu("Resolve"))
    try await checkMenu("menu-pending-browser-resolved", resolved: true)
    try dispatch(openMenu("Reopen"))
    try await checkMenu("menu-pending-browser-reopened", resolved: false)

    let showResolved = try button("room-show-resolved")
    showResolved.performClick(nil)
    let lateDelete = try askPinDelete(updated)
    guard let alert = pinDeletion?.alert, !showResolvedRoomComments, let beforeResolve = revision
    else { throw Failure("Missing native Delete with resolved pins hidden") }
    try writeMarker("native-delete-held.txt")
    try await untilRoom("Missing browser Resolve during native Delete") {
      !busy && state?.revision == beforeResolve + 1 && state?.dirty == true &&
        room?.comments?.threads.first?.resolved == true
    }
    let hiddenPins = roomPins(in: singlePane, index: 0, page: updated.pageId, pan: .zero)
    guard pinDeletion == nil, window.firstResponder === self, selectedRoomPin == nil,
          hiddenPins.pins.isEmpty, hiddenPins.counts.isEmpty, listedRoomComments == [folio],
          !list.string.contains(updated.text), picker.indexOfSelectedItem == 0,
          reply.isHiddenOrHasHiddenAncestor, composer.stringValue == "Native page draft"
    else { throw Failure("Peer Resolve left native Delete or its target active, or lost focus or draft") }
    try await save("menu-pending-native-resolved", capturePNG: true)
    try await untilRoom("Missing browser Reopen after native Delete") {
      !busy && state?.revision == beforeResolve + 2 && state?.dirty == true &&
        room?.comments?.threads == [updated, folio]
    }
    // Keep the weakly captured alert alive so a late response tests invalidation.
    withExtendedLifetime(alert) { lateDelete(.alertSecondButtonReturn) }
    guard !busy, pinDeletion == nil, let reopened = state, reopened.revision == beforeResolve + 2,
          reopened.visit == visit, reopened.page == updated.pageId, reopened.selection.isEmpty,
          reopened.paneCameras == [PaneCamera(x: layer.x, y: layer.y, zoom: 1.5)],
          reopened.undo == clean.undo, reopened.redo == clean.redo, listedRoomComments == [updated, folio]
    else { throw Failure("Late native Delete changed the reopened thread, view or history") }
    try await chooseRoomThread(updated.text, picker: picker)
    guard selectedRoomPin?.thread == updated.id, let editor = reply.currentEditor() as? NSTextView,
          window.firstResponder === editor, editor.string == "Keep native reply",
          composer.stringValue == "Native page draft"
    else { throw Failure("Reopened native pin lost Reply focus or drafts") }
    try await save("menu-pending-native-reopened", capturePNG: true)
    showResolved.performClick(nil)
    print("PASS native invalidated pending Delete across peer Resolve and Reopen")

    func deletePin(_ target: RoomComment, actor: String, pageDraft: String, replyDraft: String) async throws {
      let stage = "menu-delete-" + actor
      let remaining = actor == "browser" ? [folio] : []
      guard let before = state, !before.dirty, before.revision == revision, before.page == target.pageId,
            room?.comments?.threads == [target] + remaining, selectedRoomPin?.thread == target.id,
            reply.stringValue == replyDraft, composer.stringValue == pageDraft
      else { throw Failure("Missing native target or drafts before " + stage) }
      func checkView() throws {
        guard let state, state.page == before.page, state.visit == before.visit,
              state.selection == before.selection, state.paneCameras == before.paneCameras,
              state.undo == before.undo, state.redo == before.redo, composer.stringValue == pageDraft,
              pinDeletion == nil, window.firstResponder === self
        else { throw Failure("Native Delete changed view, history, page draft or focus: " + stage) }
      }
      let dismiss = try askPinDelete(target)
      if actor == "browser" { dismiss(.alertFirstButtonReturn) }
      else { try escapePinDelete(dismiss) }
      try checkView()
      guard !busy, state?.dirty == false, state?.revision == before.revision,
            selectedRoomPin?.thread == target.id, listedRoomComments == [target] + remaining,
            !reply.isHiddenOrHasHiddenAncestor, reply.stringValue == replyDraft
      else { throw Failure("Native pin dismissal edited the thread or lost Reply: " + stage) }
      try await save(stage + "-cancel", capturePNG: true)

      // The deleting guest must still be answering the original alert after each peer edit.
      let deleting = actor == "native"
      let author = deleting ? "Browser Indigo" : "Native Amber"
      var current = target
      var answer: ((NSApplication.ModalResponse) -> Void)?
      func post(_ step: String, text: String) async throws -> RoomComment.Reply {
        guard let previous = revision else { throw Failure("Missing revision before " + step) }
        if !deleting {
          guard window.makeFirstResponder(reply), let editor = reply.currentEditor() as? NSTextView
          else { throw Failure("Missing Reply editor: " + step) }
          editor.insertText(text, replacementRange: NSRange(location: 0, length: editor.string.utf16.count))
          try button("room-reply-send").performClick(nil)
        }
        try await untilRoom("Missing peer reply: " + step) {
          !busy && state?.revision == previous + 1 && state?.dirty == true &&
            roomComments.first?.replies.count == current.replies.count + 1 &&
            (deleting || reply.stringValue.isEmpty)
        }
        guard let changed = roomComments.first, changed.id == current.id, !changed.resolved, let posted = changed.replies.last,
              !posted.id.isEmpty, posted.author == author, posted.text == text,
              changed.replies == current.replies + [posted]
        else { throw Failure("Wrong peer reply: " + step) }
        current = changed
        if deleting {
          let id = try await waitForMarker(step + "-id.txt")
          guard posted.id == id, pinDeletion?.target.pin.thread == current.id
          else { throw Failure("Peer reply lost the native prompt or changed identity: " + step) }
        } else {
          try writeMarker(step + "-id.txt", posted.id)
        }
        guard selectedRoomPin?.thread == current.id, listedRoomComments == [current] + remaining,
              list.string.contains(text), reply.stringValue == (deleting ? replyDraft : ""),
              composer.stringValue == pageDraft
        else { throw Failure("Native Delete lost reply or draft: " + step) }
        try await save(step, capturePNG: true)
        return posted
      }
      for outcome in ["cancel", "confirm"] {
        let step = "menu-reply-" + actor + "-" + outcome
        if deleting {
          answer = try askPinDelete(current)
          try writeMarker(step + "-open.txt")
        } else {
          _ = try await waitForMarker(step + "-open.txt")
        }
        let obsolete = try await post(step + "-extra", text: author + " withdraw before " + outcome)
        let kept = try await post(step, text: author + " before " + outcome)
        guard let previous = revision else { throw Failure("Missing saved replies: " + step) }
        if !deleting {
          let remove = try button("room-delete-reply-" + obsolete.id)
          guard window.makeFirstResponder(remove) else { throw Failure("Cannot focus Delete reply: " + step) }
          remove.performClick(nil)
        }
        let live = current.replies.filter { $0.id != obsolete.id }
        try await untilRoom("Missing reply deletion: " + step) {
          !busy && state?.revision == previous + 1 && state?.dirty == true && roomComments.first?.replies == live
        }
        let buttons = replyButtons(controls)
        guard let changed = roomComments.first, changed.id == current.id,
              buttons.compactMap({ $0.identifier?.rawValue }) == live.map({ "room-delete-reply-" + $0.id }),
              deleting || window.firstResponder === buttons.first,
              !list.string.contains(obsolete.text), list.string.contains(kept.text)
        else { throw Failure("Native Delete reply removed the wrong row: " + step) }
        current = changed
        if deleting {
          guard pinDeletion?.target.pin.thread == current.id, let answer
          else { throw Failure("Reply deletion closed the native prompt: " + step) }
          if outcome == "cancel" {
            try escapePinDelete(answer)
            try checkView()
          }
        }
        guard !busy, state?.revision == previous + 1, state?.dirty == true,
              selectedRoomPin?.thread == current.id, listedRoomComments == [current] + remaining,
              reply.stringValue == (deleting ? replyDraft : ""),
              composer.stringValue == pageDraft
        else { throw Failure("Native Delete lost reply or drafts: " + step) }
        try await save(step + "-removed", capturePNG: true)

        let visible = "menu-visible-" + actor + "-" + outcome
        guard let saved = revision else { throw Failure("Missing revision before " + visible) }
        if deleting {
          if outcome == "cancel" { answer = try askPinDelete(current) }
          try writeMarker(visible + "-open.txt")
        } else {
          _ = try await waitForMarker(visible + "-open.txt")
          guard action.title == "Resolve" else { throw Failure("Missing Resolve: " + visible) }
          action.performClick(nil)
        }
        try await untilRoom("Missing peer Resolve: " + visible) {
          !busy && state?.revision == saved + 1 && state?.dirty == true && roomComments.first?.resolved == true
        }
        if deleting {
          guard pinDeletion?.target.pin.thread == current.id, let answer
          else { throw Failure("Visible resolution closed native Delete: " + visible) }
          if outcome == "cancel" {
            try escapePinDelete(answer)
            try checkView()
          }
        }
        let marks = roomPins(in: singlePane, index: 0, page: target.pageId, pan: .zero)
        guard !busy, state?.revision == saved + 1, state?.dirty == true, showResolvedRoomComments,
              let resolved = roomComments.first, resolved.id == current.id, resolved.resolved,
              resolved.replies == current.replies, listedRoomComments == [resolved] + remaining,
              marks.pins.contains(where: { $0.selected && $0.thread == resolved }),
              action.title == "Reopen", !reply.isHiddenOrHasHiddenAncestor,
              reply.stringValue == (deleting ? replyDraft : ""), composer.stringValue == pageDraft
        else { throw Failure("Native Resolve lost pin, replies or drafts: " + visible) }
        current = resolved
        try await save(visible, capturePNG: true)
      }

      if actor == "browser" { answer = try askPinDelete(current) }
      guard let answer, let saved = revision else { throw Failure("Missing pending Delete: " + stage) }
      _ = try await waitForMarker("browser-" + stage + "-pending.txt")
      guard pinDeletion?.target.pin.thread == target.id else { throw Failure("Lost native prompt: " + stage) }
      try writeMarker("native-" + stage + "-pending.txt")
      if actor == "native" { answer(.alertSecondButtonReturn) }
      try await untilRoom("Missing native pin deletion: " + stage) {
        !busy && state?.dirty == true && state?.revision == saved + 1 &&
          pinDeletion == nil && room?.comments?.threads == remaining
      }
      // Late sheet completion after peer deletion must not target a surviving thread.
      answer(.alertSecondButtonReturn)
      try checkView()
      let marks = roomPins(in: singlePane, index: 0, page: target.pageId, pan: .zero)
      guard !busy, state?.revision == saved + 1, marks.pins.isEmpty, marks.counts.isEmpty,
            selectedRoomPin == nil, listedRoomComments == remaining, !list.string.contains(target.text),
            picker.indexOfSelectedItem == 0, reply.isHiddenOrHasHiddenAncestor
      else { throw Failure("Native pin Delete left stale controls: " + stage) }
      try await save(stage, capturePNG: true)
    }
    try await deletePin(updated, actor: "browser", pageDraft: "Native page draft", replyDraft: "Keep native reply")
    try await chooseRoomThread(folio.text, picker: picker)
    try await deletePin(folio, actor: "native", pageDraft: "Native folio draft", replyDraft: "Native folio reply")
    print("PASS native pin Delete kept drafts on Cancel and Escape and cleared both pending prompts")
    _ = try await waitForMarker("interop-done.txt")
    print("PASS native-to-browser room interop, reconnect convergence, and reverse join")
  }
}
