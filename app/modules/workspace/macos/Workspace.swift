import AppKit
import ExactAppModules

final class WorkspaceModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [Drawing.tag: Drawing.factory { _, events in Drawing(events: events) }]
  }
}

private final class Drawing: LocalWorkspace_DrawingView {
  private let board = Board()
  override var view: NSView { board }
  override func update(_ props: Props) {
    board.status = { [weak self] text in try? self?.emitStatus(text) }
  }
  override func perform(_ command: Command) throws {
    board.afterInspector { [weak board] in
      guard let board else { return }
      switch command {
      case .choose: board.choose()
      case .rectangle: board.insert()
      case .undo: board.history("undo")
      case .redo: board.history("redo")
      case .saveCopy: board.saveCopy()
      }
    }
  }
  override func destroy() { board.dispose() }
}
