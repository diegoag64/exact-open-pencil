import CryptoKit
import WebKit

// Share only Core's provider answers and decoded font files across documents.
// Serialise disk access with Clear, away from the UI thread.
actor FontCache {
  static let shared = FontCache()
  private let root: URL
  private var generation = 0

  init(root: URL = URL.cachesDirectory.appendingPathComponent("dev.exact.openpencil/font-cache/v1")) {
    self.root = root
  }

  func access(key: String, value: String?, version: Int) throws -> String? {
    guard version == generation else { return nil }
    let raw = key.hasPrefix("fonts:files:")
    let name = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
    let folder = root.appendingPathComponent(raw ? "files" : "metadata")
    let url = folder.appendingPathComponent(name)
    let limit = 32 * 1024 * 1024
    if let value {
      guard let data = raw ? Data(base64Encoded: value) : Data(value.utf8),
            data.count <= limit else { return nil }
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try data.write(to: url, options: .atomic)
      return "stored"
    }
    let info = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
    guard info.isRegularFile == true, let size = info.fileSize, size <= limit else { return nil }
    let data = try Data(contentsOf: url)
    return raw ? data.base64EncodedString() : String(data: data, encoding: .utf8)
  }

  func usage() -> (Int, Int) {
    let files = (try? FileManager.default.contentsOfDirectory(at: root.appendingPathComponent("files"),
      includingPropertiesForKeys: [.fileSizeKey], options: .skipsHiddenFiles)) ?? []
    return (files.count, files.reduce(0) { $0 + ((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) })
  }

  func clear() throws {
    do { try FileManager.default.removeItem(at: root) }
    catch CocoaError.fileNoSuchFile { }
    generation += 1
  }
}

@MainActor final class FontStore: NSObject, WKScriptMessageHandlerWithReply {
  static var version = 0
  static let changed = Notification.Name("pencil.fontCacheChanged")

  func userContentController(_ userContentController: WKUserContentController,
      didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
    guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.absoluteString == "pencil://local/index.html",
          let body = message.body as? [String: Any], let key = body["key"] as? String,
          key.hasPrefix("fonts:"), let version = body["version"] as? Int else {
      replyHandler(nil, "Invalid font request")
      return
    }
    let value = body["value"] as? String
    Task {
      let result = try? await FontCache.shared.access(key: key, value: value, version: version)
      replyHandler(result ?? NSNull() as Any, nil)
      if value != nil && key.hasPrefix("fonts:files:") {
        NotificationCenter.default.post(name: Self.changed, object: nil)
      }
    }
  }
}
