import AppKit

@MainActor private final class ProbeDelegate: NSObject, NSApplicationDelegate {
  let router: LaunchRouter

  init(router: LaunchRouter) {
    self.router = router
  }

  func application(_ application: NSApplication, open urls: [URL]) {
    router.route(urls)
  }
}

@main @MainActor struct LaunchRoutingTest {
  private struct Failure: Error {
    let message: String
  }

  private static func require(_ condition: Bool, _ message: String) throws {
    if !condition { throw Failure(message: message) }
  }

  private static func run() throws {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let router = LaunchRouter(maxPending: 4)
    let delegate = ProbeDelegate(router: router)
    app.delegate = delegate
    app.finishLaunching()

    try LaunchRouter.validateBundle(Bundle.main.infoDictionary)
    var missingDocs = Bundle.main.infoDictionary ?? [:]
    missingDocs.removeValue(forKey: "CFBundleDocumentTypes")
    var missingScheme = Bundle.main.infoDictionary ?? [:]
    missingScheme.removeValue(forKey: "CFBundleURLTypes")
    var missingJamUTI = Bundle.main.infoDictionary ?? [:]
    missingJamUTI["UTImportedTypeDeclarations"] = (missingJamUTI["UTImportedTypeDeclarations"] as? [[String: Any]] ?? [])
      .filter { $0["UTTypeIdentifier"] as? String != "dev.exact.openpencil.jam" }
    for (label, broken) in [("CFBundleDocumentTypes", missingDocs), ("CFBundleURLTypes", missingScheme), ("jam UTType", missingJamUTI)] {
      do {
        try LaunchRouter.validateBundle(broken)
        throw Failure(message: "bundle validator accepted plist missing \(label)")
      } catch is LaunchBundleError { }
    }
    print("PASS bundle Info.plist declares .fig/.jam document types and openpencil URL scheme")

    let invalid = [
      "https://example.com/design.fig",
      "javascript:alert(1)",
      "file:///tmp/notes.txt",
      "file:///tmp/folder/",
      "file:///tmp/.fig",
      "file://remote.example/tmp/design.fig",
      "openpencil://cloud/login",
      "openpencil://auth/callback?token=secret",
      "openpencil://user:pass@new",
      "openpencil://new:8080",
      "openpencil://new/extra",
      "openpencil://new?foo=1",
      "openpencil://open?path=relative.fig",
      "openpencil://open?path=//remote.example/share/design.fig",
      "openpencil://open?path=/tmp/../etc/passwd.fig",
      "openpencil://open?path=/tmp/readme.md",
      "openpencil://room/",
      "openpencil://room/a/b",
      "openpencil://room/bad%20id",
      "openpencil://room/" + String(repeating: "a", count: 65),
    ].compactMap(URL.init(string:))
    try require(invalid.count == 20, "could not construct all invalid test URLs")
    app.delegate?.application?(app, open: invalid)
    try require(router.pending.isEmpty, "invalid launch URL was accepted")
    print("PASS rejected 20 unsupported, malformed, Cloud, and traversal launch URLs")

    let figURL = URL(fileURLWithPath: "/probe/workspace/demo.fig")
    let jamURL = URL(fileURLWithPath: "/probe/workspace/board.JAM")
    let newURL = URL(string: "openpencil://new")!
    let roomURL = URL(string: "openpencil://room/Design_Room-42")!
    let overflowURL = URL(string: "openpencil://open?path=/probe/workspace/overflow.fig")!
    app.delegate?.application?(app, open: [figURL, jamURL, newURL, roomURL, overflowURL])
    let expectedQueued: [LaunchIntent] = [
      .openFile(figURL.standardizedFileURL),
      .openFile(jamURL.standardizedFileURL),
      .deepLink(.newDocument),
      .deepLink(.joinRoom("Design_Room-42")),
    ]
    try require(router.pending == expectedQueued, "cold-start queue did not preserve FIFO order and capacity bound")
    print("PASS cold-start AppKit open-URLs queued .fig, .jam, and deep links in FIFO order with capacity bound")

    var delivered: [LaunchIntent] = []
    router.attach { delivered.append($0) }
    try require(delivered == expectedQueued && router.pending.isEmpty,
                "attach did not drain queued launch intents exactly once")
    let openDeepLink = URL(string: "openpencil://open?path=/probe/workspace/linked.fig")!
    app.delegate?.application?(app, open: [openDeepLink])
    try require(delivered == expectedQueued + [.deepLink(.openFile(URL(fileURLWithPath: "/probe/workspace/linked.fig")))],
                "live deep link was not delivered immediately after attach")
    print("PASS attach drained queued intents and delivered live openpencil://open immediately")

    router.detach()
    let afterDetach = URL(fileURLWithPath: "/probe/workspace/detached.fig")
    let secondAfterDetach = URL(fileURLWithPath: "/probe/workspace/second.jam")
    app.delegate?.application?(app, open: [afterDetach, secondAfterDetach])
    try require(router.pending == [.openFile(afterDetach.standardizedFileURL), .openFile(secondAfterDetach.standardizedFileURL)],
                "detach did not resume buffering incoming launch intents")
    var redelivered: [LaunchIntent] = []
    router.attach { intent in
      redelivered.append(intent)
      if redelivered.count == 1 { router.detach() }
    }
    try require(redelivered == [.openFile(afterDetach.standardizedFileURL)] &&
                router.pending == [.openFile(secondAfterDetach.standardizedFileURL)],
                "mid-drain detach did not preserve remaining queued intents")
    router.attach { redelivered.append($0) }
    try require(redelivered == [.openFile(afterDetach.standardizedFileURL), .openFile(secondAfterDetach.standardizedFileURL)] &&
                router.pending.isEmpty,
                "re-attach did not drain intents preserved across mid-drain detach")
    print("PASS detach buffered incoming launches and preserved remaining intents across mid-drain detach")

    let countBeforeDispose = redelivered.count
    router.dispose()
    app.delegate?.application?(app, open: [figURL, newURL])
    try require(router.pending.isEmpty && redelivered.count == countBeforeDispose,
                "disposed router accepted launch intent after teardown")
    var lateDelivered: [LaunchIntent] = []
    router.attach { lateDelivered.append($0) }
    app.delegate?.application?(app, open: [roomURL])
    try require(lateDelivered.isEmpty && router.pending.isEmpty,
                "disposed router allowed attach or delivery after teardown")
    print("PASS dispose cleared state and blocked further launch routing")

    try require(app.activationPolicy() == .prohibited && !app.isActive && app.keyWindow == nil,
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
