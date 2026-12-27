import CryptoKit
import Foundation
import WebKit

enum ScopedFileError: String, Error {
  case revokedScope = "revoked-scope"
  case conflict
}

struct ScopedFile: Sendable {
  enum Access: Sendable { case read, create }
  let url: URL
  let access: Access
  let id: String

  init(_ url: URL, access: Access) {
    self.url = url
    self.access = access
    self.id = Self.key(url.standardizedFileURL.path)
  }

  static func key(_ value: String) -> String {
    SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  func withAccess<T>(_ action: () throws -> T) throws -> T {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    do { return try action() }
    catch let error as CocoaError where error.code == .fileReadNoPermission || error.code == .fileWriteNoPermission {
      throw ScopedFileError.revokedScope
    }
  }
}

actor ScopedFileRecords {
  static let shared = ScopedFileRecords(root: URL.applicationSupportDirectory
    .appendingPathComponent(Bundle.main.bundleIdentifier ?? "dev.exact.openpencil")
    .appendingPathComponent("storage-v1"))
  private let root: URL

  init(root: URL) { self.root = root }

  private func read(_ url: URL) throws -> Data? {
    do { return try Data(contentsOf: url) }
    catch CocoaError.fileReadNoSuchFile { return nil }
  }

  func read(_ grant: ScopedFile) throws -> Data? {
    try grant.withAccess { try read(grant.url) }
  }

  func get(_ id: String) throws -> Data? { try read(root.appendingPathComponent(ScopedFile.key(id))) }

  func put(_ id: String, bytes: Data) throws {
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true,
                                           attributes: [.posixPermissions: 0o700])
    try bytes.write(to: root.appendingPathComponent(ScopedFile.key(id)), options: .atomic)
  }

  func remove(_ id: String) throws {
    do { try FileManager.default.removeItem(at: root.appendingPathComponent(ScopedFile.key(id))) }
    catch CocoaError.fileNoSuchFile {}
  }

  func replace(_ grant: ScopedFile, expected: String?, bytes: Data) throws {
    guard grant.access == .create else { throw ScopedFileError.revokedScope }
    guard expected == nil else { throw ScopedFileError.conflict }
    try grant.withAccess {
      let directory = grant.url.deletingLastPathComponent()
      let staging = directory.appendingPathComponent(".pencil-\(UUID().uuidString).partial")
      try bytes.write(to: staging, options: .withoutOverwriting)
      defer { try? FileManager.default.removeItem(at: staging) }
      let file = try FileHandle(forWritingTo: staging)
      defer { try? file.close() }
      try file.synchronize()
      do { try FileManager.default.linkItem(at: staging, to: grant.url) }
      catch CocoaError.fileWriteFileExists { throw ScopedFileError.conflict }
    }
  }
}

@MainActor final class ScopedFileBridge: NSObject, WKScriptMessageHandlerWithReply {
  private var grants: [String: ScopedFile] = [:]
  private var closed = false

  func grant(_ file: ScopedFile) { if !closed { grants[file.id] = file } }
  func revoke(_ id: String) { grants[id] = nil }
  func close() {
    closed = true
    grants.removeAll()
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
      replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
    guard !closed, message.frameInfo.isMainFrame,
          message.frameInfo.request.url?.absoluteString == "pencil://local/index.html",
          let body = message.body as? [String: Any], let op = body["op"] as? String,
          let id = body["id"] as? String, id.utf8.count <= 512 else {
      replyHandler(nil, "Invalid storage request")
      return
    }
    Task {
      do {
        let store = ScopedFileRecords.shared
        let data: Data?
        switch op {
        case "read":
          guard let grant = grants[id] else { throw ScopedFileError.revokedScope }
          data = try await store.read(grant)
        case "replace":
          guard let grant = grants[id] else { throw ScopedFileError.revokedScope }
          guard let encoded = body["bytes"] as? String, let bytes = Data(base64Encoded: encoded) else {
            return replyHandler(nil, "Invalid storage bytes")
          }
          try await store.replace(grant, expected: body["expected"] as? String, bytes: bytes)
          data = nil
        case "get":
          data = try await store.get(id)
        case "put":
          guard let encoded = body["bytes"] as? String, let bytes = Data(base64Encoded: encoded) else {
            return replyHandler(nil, "Invalid storage bytes")
          }
          try await store.put(id, bytes: bytes)
          data = nil
        case "remove":
          try await store.remove(id)
          data = nil
        default:
          return replyHandler(nil, "Unknown storage request")
        }
        replyHandler(["data": data.map { $0.base64EncodedString() } as Any? ?? NSNull()], nil)
      } catch let error as ScopedFileError {
        replyHandler(["code": error.rawValue], nil)
      } catch {
        replyHandler(["error": error.localizedDescription], nil)
      }
    }
  }
}
