import AppKit

@MainActor private final class ProbeWindow: NSWindow {
  private let center = NSWorkspace.shared.notificationCenter
  private let notification = NSWorkspace.accessibilityDisplayOptionsDidChangeNotification
  private var inheritedWindowAppearance: NSAppearance?
  private var inheritedContentAppearance: NSAppearance?
  private var overridingAppearance = false
  let notificationSource = NSObject()
  private(set) var callbacks = 0

  func observeAccessibility() {
    center.addObserver(self, selector: #selector(displayOptionsChanged(_:)), name: notification, object: nil)
  }

  @objc private func displayOptionsChanged(_ note: Notification) {
    if note.object as? NSObject === notificationSource { callbacks += 1 }
  }

  func postAccessibilityChange() {
    center.post(name: notification, object: notificationSource)
  }

  override func close() {
    center.removeObserver(self, name: notification, object: nil)
    super.close()
  }

  func applyTheme(_ theme: String) {
    if theme == "auto" {
      if overridingAppearance {
        appearance = inheritedWindowAppearance
        contentView?.appearance = inheritedContentAppearance
        overridingAppearance = false
      }
      return
    }
    if !overridingAppearance {
      inheritedWindowAppearance = appearance
      inheritedContentAppearance = contentView?.appearance
      overridingAppearance = true
    }
    let scheme = NSAppearance(named: theme == "dark" ? .darkAqua : .aqua)
    appearance = scheme
    contentView?.appearance = scheme
  }
}

@main @MainActor struct SystemStateTest {
  private struct Failure: Error {
    let message: String
  }

  private static func require(_ condition: Bool, _ message: String) throws {
    if !condition { throw Failure(message: message) }
  }

  private static func checkAppearance(_ window: ProbeWindow, content: NSView) throws {
    guard let dark = NSAppearance(named: .darkAqua), let light = NSAppearance(named: .aqua) else {
      throw Failure(message: "could not create Aqua appearances")
    }
    let originals: [(NSAppearance?, NSAppearance?)] = [(nil, nil), (dark, light)]
    for (windowAppearance, contentAppearance) in originals {
      window.appearance = windowAppearance
      content.appearance = contentAppearance
      let inherited = (window.effectiveAppearance.name, content.effectiveAppearance.name)
      for (theme, name) in [("dark", NSAppearance.Name.darkAqua), ("light", .aqua)] {
        window.applyTheme(theme)
        try require(window.appearance?.name == name && content.appearance?.name == name &&
                    window.effectiveAppearance.name == name && content.effectiveAppearance.name == name,
                    "\(theme) did not set window and content appearances")
      }
      window.applyTheme("auto")
      try require(window.appearance === windowAppearance && content.appearance === contentAppearance &&
                  window.effectiveAppearance.name == inherited.0 && content.effectiveAppearance.name == inherited.1,
                  "auto did not restore window and content appearances")
    }
    print("PASS dark and light set AppKit appearances; auto restored inherited appearances")
  }

  private static func checkDefaults() throws {
    let suite = "dev.exact.openpencil.system-state-probe.\(UUID().uuidString)"
    let themeKey = "open-pencil:theme"
    let motionKey = "pencil.animations"
    let recentKey = "pencil.recent.paths"
    let limitKey = "pencil.recent.limit"
    func reload() throws -> UserDefaults {
      guard let store = UserDefaults(suiteName: suite) else { throw Failure(message: "could not open defaults suite") }
      return store
    }
    let store = try reload()
    defer { store.removePersistentDomain(forName: suite) }
    try require(store.persistentDomain(forName: suite)?.isEmpty ?? true, "defaults suite was not empty")
    for (key, values) in [(themeKey, ["dark", "light", "auto"]), (motionKey, ["off", "system"])] {
      for value in values {
        store.set(value, forKey: key)
        let fresh = try reload()
        try require(fresh.string(forKey: key) == value, "did not reload \(key) as \(value)")
      }
    }
    print("PASS fresh UserDefaults instances reloaded dark/light/auto and off/system")

    func remember(_ path: String, in defaults: UserDefaults) throws {
      guard let value = defaults.string(forKey: limitKey), let recentLimit = Int(value), recentLimit > 0 else {
        throw Failure(message: "could not reload recentLimit")
      }
      var paths = defaults.stringArray(forKey: recentKey) ?? []
      paths.removeAll { $0 == path }
      paths.insert(path, at: 0)
      defaults.set(Array(paths.prefix(recentLimit)), forKey: recentKey)
    }

    let (a, b, c) = ("/probe/a.fig", "/probe/b.fig", "/probe/c.fig")
    store.set("2", forKey: limitKey)
    try remember(a, in: reload())
    try remember(b, in: reload())
    let ordered = try reload()
    try require(ordered.stringArray(forKey: recentKey) == [b, a], "recents did not reload newest first")
    try remember(a, in: ordered)
    let deduplicated = try reload()
    try require(deduplicated.stringArray(forKey: recentKey) == [a, b], "reopening a recent did not promote it without a duplicate")
    try remember(c, in: deduplicated)
    let capped = try reload()
    try require(capped.string(forKey: limitKey) == "2" && capped.stringArray(forKey: recentKey) == [c, a],
                "recents did not reload at recentLimit with the oldest path evicted")
    print("PASS fresh UserDefaults instances reloaded ordered, deduplicated and capped recents")
  }

  private static func run() throws {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let window = ProbeWindow(contentRect: NSRect(x: 0, y: 0, width: 200, height: 120),
                             styleMask: [.titled], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    app.finishLaunching()
    guard let content = window.contentView else { throw Failure(message: "missing content view") }
    try checkAppearance(window, content: content)
    try checkDefaults()

    window.observeAccessibility()
    window.postAccessibilityChange()
    try require(window.callbacks == 1, "accessibility notification was not delivered exactly once while open")
    print("PASS AppKit delivered an accessibility display notification while open")
    window.close()
    window.postAccessibilityChange()
    try require(window.callbacks == 1, "accessibility notification delivered after close")
    print("PASS closing the window removed the accessibility notification observer")
    try require(app.activationPolicy() == .prohibited && !app.isActive && app.keyWindow == nil && !window.isVisible,
                "probe did not stay in the background")
  }

  static func main() {
    do {
      try run()
    } catch {
      let message = (error as? Failure)?.message ?? String(describing: error)
      FileHandle.standardError.write(Data("FAIL \(message)\n".utf8))
      exit(1)
    }
  }
}
