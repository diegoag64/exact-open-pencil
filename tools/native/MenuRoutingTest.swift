import AppKit

private final class ProbeWindow: NSWindow, NSWindowDelegate {
  var actions: [String] = []
  let editor = ProbeEditor()

  @objc func newTab(_ sender: Any?) { actions.append("new-tab") }
  @objc func saveCopy(_ sender: Any?) { actions.append("save-copy") }

  func windowWillReturnFieldEditor(_ sender: NSWindow, to client: Any?) -> Any? {
    editor
  }
}

private final class ProbeCanvas: NSView {
  var actions: [String] = []
  override var acceptsFirstResponder: Bool { true }

  @objc func cut(_ sender: Any?) { actions.append("cut") }
  @objc func copy(_ sender: Any?) { actions.append("copy") }
  @objc func paste(_ sender: Any?) { actions.append("paste") }
}

private final class ProbeEditor: NSTextView {
  var actions: [String] = []

  override func cut(_ sender: Any?) { actions.append("cut") }
  override func copy(_ sender: Any?) { actions.append("copy") }
  override func paste(_ sender: Any?) { actions.append("paste") }
}

@MainActor private final class BackgroundMenuTarget: NSObject {
  var focusedWindow: ProbeWindow?
  let firstWindow: ProbeWindow

  init(firstWindow: ProbeWindow) {
    self.firstWindow = firstWindow
  }

  @objc func routeProbeMenuItem(_ sender: NSMenuItem) {
    guard let name = sender.representedObject as? String else { return }
    let window = focusedWindow
    _ = window?.firstResponder?.tryToPerform(NSSelectorFromString(name), with: sender)
  }
}

@main @MainActor struct MenuRoutingTest {
  @MainActor private struct Workspace {
    let window: ProbeWindow
    let canvas: ProbeCanvas
    let field: NSTextField

    init(_ name: String) {
      window = ProbeWindow(contentRect: NSRect(x: 0, y: 0, width: 300, height: 160),
                           styleMask: [.titled], backing: .buffered, defer: false)
      canvas = ProbeCanvas(frame: CGRect(x: 0, y: 0, width: 300, height: 90))
      field = NSTextField(frame: CGRect(x: 20, y: 110, width: 200, height: 24))
      field.stringValue = name
      window.title = name
      window.isReleasedWhenClosed = false
      window.editor.isFieldEditor = true
      window.delegate = window
      window.contentView?.addSubview(canvas)
      window.contentView?.addSubview(field)
    }

    var snapshot: [[String]] { [window.actions, canvas.actions, window.editor.actions] }
  }

  private static func require(_ condition: Bool, _ message: String) {
    guard !condition else { return }
    FileHandle.standardError.write(Data("FAIL \(message)\n".utf8))
    exit(1)
  }

  private static func menu(_ title: String, in bar: NSMenu) -> NSMenu {
    let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    let menu = NSMenu(title: title)
    item.submenu = menu
    bar.addItem(item)
    return menu
  }

  @discardableResult
  private static func add(_ title: String, key: String, action: Selector,
                          to menu: NSMenu, target: BackgroundMenuTarget) -> NSMenuItem {
    let item = menu.addItem(withTitle: title, action: #selector(BackgroundMenuTarget.routeProbeMenuItem(_:)), keyEquivalent: key)
    item.target = target
    item.representedObject = NSStringFromSelector(action)
    return item
  }

  private static func shortcut(_ key: String, code: UInt16, target: BackgroundMenuTarget) {
    guard let window = target.focusedWindow,
          let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
              timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
              context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: code) else {
      require(false, "no focused-window event for Cmd+\(key.uppercased())")
      return
    }
    require(window.performKeyEquivalent(with: event) || NSApp.mainMenu?.performKeyEquivalent(with: event) == true,
            "unhandled Cmd+\(key.uppercased())")
  }

  private static func check(_ workspace: Workspace, inactive: Workspace, newTab: NSMenuItem,
                            target: BackgroundMenuTarget) {
    let window = workspace.window
    let title = window.title
    target.focusedWindow = window
    require(window.makeFirstResponder(workspace.canvas) && window.firstResponder === workspace.canvas,
            "\(title) canvas did not become first responder")
    let inactiveBefore = inactive.snapshot
    let sent = newTab.action.map { NSApp.sendAction($0, to: newTab.target, from: newTab) } ?? false
    require(inactive.snapshot == inactiveBefore, "\(title) menu action changed the wrong workspace")
    require(sent && window.actions == ["new-tab"], "\(title) menu action did not reach the focused workspace exactly once")
    print("PASS \(title) File menu action reached only the modeled focused window")
    shortcut("t", code: 17, target: target)
    shortcut("s", code: 1, target: target)
    shortcut("c", code: 8, target: target)
    shortcut("v", code: 9, target: target)
    require(workspace.snapshot == [["new-tab", "new-tab", "save-copy"], ["copy", "paste"], []] &&
            inactive.snapshot == inactiveBefore, "\(title) canvas shortcuts changed the wrong responder or workspace")
    print("PASS \(title) canvas Cmd+T/S/C/V reached only the focused workspace")
    require(window.makeFirstResponder(workspace.field) && workspace.field.currentEditor() === window.editor &&
            window.firstResponder === window.editor, "\(title) field editor did not become first responder")
    shortcut("x", code: 7, target: target)
    shortcut("c", code: 8, target: target)
    shortcut("v", code: 9, target: target)
    shortcut("t", code: 17, target: target)
    shortcut("s", code: 1, target: target)
    require(workspace.snapshot == [["new-tab", "new-tab", "save-copy", "new-tab", "save-copy"],
                                   ["copy", "paste"], ["cut", "copy", "paste"]] &&
            inactive.snapshot == inactiveBefore, "\(title) field shortcuts changed the wrong responder or workspace")
    print("PASS \(title) field editor received Cut/Copy/Paste while Cmd+T/S stayed in the focused workspace")
  }

  static func main() {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let a = Workspace("Workspace A")
    let b = Workspace("Workspace B")
    defer { a.window.close(); b.window.close() }
    let target = BackgroundMenuTarget(firstWindow: a.window)
    let bar = NSMenu()
    _ = menu("Probe", in: bar)
    let file = menu("File", in: bar)
    let edit = menu("Edit", in: bar)
    let newTab = add("New Tab", key: "t", action: #selector(ProbeWindow.newTab(_:)), to: file, target: target)
    add("Save Copy", key: "s", action: #selector(ProbeWindow.saveCopy(_:)), to: file, target: target)
    add("Cut", key: "x", action: #selector(NSText.cut(_:)), to: edit, target: target)
    add("Copy", key: "c", action: #selector(NSText.copy(_:)), to: edit, target: target)
    add("Paste", key: "v", action: #selector(NSText.paste(_:)), to: edit, target: target)
    app.mainMenu = bar
    app.finishLaunching()

    check(a, inactive: b, newTab: newTab, target: target)
    check(b, inactive: a, newTab: newTab, target: target)
    require(!app.isActive && app.keyWindow == nil && !a.window.isVisible && !b.window.isVisible,
            "probe did not stay in the background")
  }
}
