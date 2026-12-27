import Foundation

enum DeepLink: Equatable, Sendable {
  case newDocument
  case openFile(URL)
  case joinRoom(String)
}

enum LaunchIntent: Equatable, Sendable {
  case openFile(URL)
  case deepLink(DeepLink)

  static func parse(_ url: URL) -> LaunchIntent? {
    guard let scheme = url.scheme?.lowercased() else { return nil }
    if scheme == "file" {
      guard let fileURL = parseFileURL(url) else { return nil }
      return .openFile(fileURL)
    }
    if scheme == LaunchRouter.urlScheme {
      guard let link = parseDeepLink(url) else { return nil }
      return .deepLink(link)
    }
    return nil
  }

  private static func parseFileURL(_ url: URL) -> URL? {
    guard url.isFileURL, !url.hasDirectoryPath else { return nil }
    if let host = url.host, !host.isEmpty, host.lowercased() != "localhost" { return nil }
    let rawPath = url.path
    guard rawPath.hasPrefix("/"), !rawPath.utf8.contains(0) else { return nil }
    let clean = url.standardizedFileURL
    guard clean.path.hasPrefix("/"), !clean.hasDirectoryPath, !clean.path.utf8.contains(0) else { return nil }
    guard LaunchRouter.supportedExtensions.contains(clean.pathExtension.lowercased()) else { return nil }
    let stem = clean.deletingPathExtension().lastPathComponent
    guard !stem.isEmpty else { return nil }
    return clean
  }

  private static func parseDeepLink(_ url: URL) -> DeepLink? {
    guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          components.user == nil, components.password == nil,
          components.port == nil, components.fragment == nil,
          let action = components.host?.lowercased(), !action.isEmpty else {
      return nil
    }
    let path = components.path
    guard !path.utf8.contains(0) else { return nil }
    let query = components.queryItems ?? []

    switch action {
    case "new":
      guard (path.isEmpty || path == "/"), query.isEmpty else { return nil }
      return .newDocument
    case "open":
      guard path.isEmpty || path == "/", query.count == 1,
            query[0].name == "path", let rawFilePath = query[0].value,
            rawFilePath.hasPrefix("/"), !rawFilePath.hasPrefix("//"),
            !rawFilePath.utf8.contains(0),
            !rawFilePath.split(separator: "/").contains("..") else {
        return nil
      }
      guard let clean = parseFileURL(URL(fileURLWithPath: rawFilePath)) else { return nil }
      return .openFile(clean)
    case "room":
      guard query.isEmpty, path.hasPrefix("/") else { return nil }
      let id = String(path.dropFirst())
      guard (1...64).contains(id.utf8.count),
            id.utf8.allSatisfy({ (48...57).contains($0) || (65...90).contains($0) ||
                                 (97...122).contains($0) || $0 == 45 || $0 == 95 }) else {
        return nil
      }
      return .joinRoom(id)
    default:
      return nil
    }
  }
}

struct LaunchBundleError: Error, CustomStringConvertible {
  let description: String
}

// Routes macOS file-association and custom URL-scheme launches to the active workspace.
@MainActor final class LaunchRouter {
  nonisolated static let supportedExtensions: Set<String> = ["fig", "jam"]
  nonisolated static let documentUTIs: [String: String] = [
    "fig": "dev.exact.openpencil.fig",
    "jam": "dev.exact.openpencil.jam",
  ]
  nonisolated static let urlScheme = "openpencil"
  nonisolated static let defaultMaxPending = 32

  private let maxPending: Int
  private(set) var pending: [LaunchIntent] = []
  private var handler: ((LaunchIntent) -> Void)?
  private(set) var disposed = false

  init(maxPending: Int = LaunchRouter.defaultMaxPending) {
    self.maxPending = max(1, maxPending)
  }

  nonisolated static func validateBundle(_ info: [String: Any]?) throws {
    guard let info else { throw LaunchBundleError(description: "missing bundle Info.plist") }
    guard let documents = info["CFBundleDocumentTypes"] as? [[String: Any]] else {
      throw LaunchBundleError(description: "missing CFBundleDocumentTypes")
    }
    var editorUTIs = Set<String>()
    for entry in documents {
      guard entry["CFBundleTypeRole"] as? String == "Editor",
            let types = entry["LSItemContentTypes"] as? [String] else { continue }
      editorUTIs.formUnion(types)
    }
    for uti in documentUTIs.values where !editorUTIs.contains(uti) {
      throw LaunchBundleError(description: "CFBundleDocumentTypes missing Editor UTI \(uti)")
    }

    let declarations = (info["UTImportedTypeDeclarations"] as? [[String: Any]] ?? []) +
      (info["UTExportedTypeDeclarations"] as? [[String: Any]] ?? [])
    for (ext, uti) in documentUTIs {
      let matched = declarations.contains { entry in
        guard entry["UTTypeIdentifier"] as? String == uti,
              let conforms = entry["UTTypeConformsTo"] as? [String], conforms.contains("public.data"),
              let tags = entry["UTTypeTagSpecification"] as? [String: Any] else { return false }
        if let single = tags["public.filename-extension"] as? String { return single.lowercased() == ext }
        if let list = tags["public.filename-extension"] as? [String] {
          return list.contains { $0.lowercased() == ext }
        }
        return false
      }
      if !matched {
        throw LaunchBundleError(description: "missing UTType declaration for .\(ext) (\(uti))")
      }
    }

    guard let urlTypes = info["CFBundleURLTypes"] as? [[String: Any]] else {
      throw LaunchBundleError(description: "missing CFBundleURLTypes")
    }
    let hasScheme = urlTypes.contains { entry in
      guard let name = entry["CFBundleURLName"] as? String, !name.isEmpty,
            let schemes = entry["CFBundleURLSchemes"] as? [String] else { return false }
      return schemes.contains { $0.lowercased() == urlScheme }
    }
    if !hasScheme {
      throw LaunchBundleError(description: "CFBundleURLTypes missing \(urlScheme) scheme")
    }
  }

  @discardableResult
  func route(_ urls: [URL]) -> [LaunchIntent] {
    guard !disposed else { return [] }
    let intents = urls.compactMap(LaunchIntent.parse)
    if handler != nil {
      var delivered: [LaunchIntent] = []
      for (index, intent) in intents.enumerated() {
        guard !disposed else { break }
        if let active = handler {
          active(intent)
          delivered.append(intent)
        } else {
          for remaining in intents[index...] where pending.count < maxPending {
            pending.append(remaining)
          }
          break
        }
      }
      return delivered
    }
    var queued: [LaunchIntent] = []
    for intent in intents {
      guard pending.count < maxPending else { break }
      pending.append(intent)
      queued.append(intent)
    }
    return queued
  }

  func attach(_ handler: @escaping (LaunchIntent) -> Void) {
    guard !disposed else { return }
    self.handler = handler
    let queued = pending
    pending.removeAll()
    for (index, intent) in queued.enumerated() {
      guard !disposed else { break }
      if let active = self.handler {
        active(intent)
      } else {
        let remaining = Array(queued[index...])
        pending = Array((remaining + pending).prefix(maxPending))
        break
      }
    }
  }

  func detach() {
    handler = nil
  }

  func dispose() {
    disposed = true
    handler = nil
    pending.removeAll()
  }
}
