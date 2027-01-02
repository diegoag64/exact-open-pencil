import CryptoKit
import Foundation
import Security
import WebKit

enum ScopedFileError: String, Error {
  case revokedScope = "revoked-scope"
  case invalidDraft = "invalid-draft-bytes"
  case conflict
}

struct ScopedFile: Sendable {
  enum Access: Sendable { case read, create }
  let url: URL
  let access: Access
  let id: String
  private let requiresScope: Bool

  init(_ url: URL, access: Access, requiresScope: Bool = false) {
    self.url = url
    self.access = access
    self.id = Self.key(url.standardizedFileURL.path)
    self.requiresScope = requiresScope
  }

  static func key(_ value: String) -> String {
    SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  func withAccess<T>(_ action: () throws -> T) throws -> T {
    let scoped = url.startAccessingSecurityScopedResource()
    guard scoped || !requiresScope else { throw ScopedFileError.revokedScope }
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    do { return try action() }
    catch {
      let failure = error as NSError
      switch (failure.domain, failure.code) {
      case (NSCocoaErrorDomain, CocoaError.fileReadNoPermission.rawValue),
           (NSCocoaErrorDomain, CocoaError.fileWriteNoPermission.rawValue),
           (NSPOSIXErrorDomain, Int(EACCES)),
           (NSPOSIXErrorDomain, Int(EPERM)):
        throw ScopedFileError.revokedScope
      default:
        throw error
      }
    }
  }
}

// Only this classification crosses into the local log. No document identity,
// engine error or precise elapsed time is needed to describe a preparation.
struct FIGPreparation: Sendable {
  enum Kind: String, Sendable {
    case documentOpen = "document-open"
    case recoveryRestore = "recovery-restore"
    case pageSwitch = "page-switch"
    case fontRetry = "font-retry"
  }

  enum Phase: String, Sendable {
    case reading
    case decoding
    case populating = "populating-page"
    case rendering = "preparing-render"
  }

  enum Outcome: String, Sendable { case completed, cancelled, failed }

  enum Bucket: String, Sendable {
    case short = "under-100ms"
    case subsecond = "100ms-1s"
    case seconds = "1s-5s"
    case long = "5s-30s"
    case longest = "over-30s"

    init(_ elapsed: Duration) {
      switch elapsed {
      case ..<Duration.milliseconds(100): self = .short
      case ..<Duration.seconds(1): self = .subsecond
      case ..<Duration.seconds(5): self = .seconds
      case ..<Duration.seconds(30): self = .long
      default: self = .longest
      }
    }

    var label: String {
      switch self {
      case .short: "< 100 ms"
      case .subsecond: "0.1–1 s"
      case .seconds: "1–5 s"
      case .long: "5–30 s"
      case .longest: "> 30 s"
      }
    }
  }

  let kind: Kind
  let phase: Phase
  let outcome: Outcome
  let bucket: Bucket
  var level: String { outcome == .failed ? "error" : "info" }
  var failure: String {
    // A font retry keeps its failure code even during render preparation.
    if kind == .fontRetry { return "font-failed" }
    return switch phase {
    case .reading: "read-failed"
    case .decoding: "decode-failed"
    case .populating: "layout-failed"
    case .rendering: "render-failed"
    }
  }
  var failureCode: String? { outcome == .failed ? failure : nil }
  var cancellationReason: String? { outcome == .cancelled ? "tab-closed" : nil }
}

// A board shares this history across its document engines. Never hydrate it
// from disk, where events from other windows and earlier launches coexist.
@MainActor final class ReportActivity {
  private var recent: [(id: String, event: Data)] = []

  func record(id: String, event: Data) {
    recent.insert((id, event), at: 0)
    if recent.count > 50 { recent.removeLast() }
  }

  func snapshot() -> Task<[Data], Never> {
    Task { [recent] in
      guard !recent.isEmpty, let retained = try? await ScopedFileRecords.shared.retainedDiagnosticIDs() else { return [] }
      return recent.filter { retained.contains($0.id) }.map(\.event)
    }
  }
}

actor ScopedFileRecords {
  struct Draft: Codable, Sendable {
    let id: String
    let name: String
    let bytes: Data

    var valid: Bool {
      guard let key = try? JSONDecoder().decode([String].self, from: Data(id.utf8)),
            key.count == 2, key[0] == "draft", !key[1].isEmpty,
            [".fig", ".jam"].contains(where: name.lowercased().hasSuffix) else {
        return false
      }
      return bytes.starts(with: [80, 75, 3, 4]) || bytes.starts(with: "fig-kiwi".utf8)
    }
  }

  private struct Bookmark: Codable {
    let data: Data
    let scoped: Bool
  }

  static let shared = ScopedFileRecords(root: URL.applicationSupportDirectory
    .appendingPathComponent(Bundle.main.bundleIdentifier ?? "dev.exact.openpencil")
    .appendingPathComponent("storage-v1"))
  private let root: URL
  private var draftRoot: URL { root.appendingPathComponent("drafts") }
  private var bookmarkRoot: URL { root.appendingPathComponent("bookmarks") }

  static let sandboxed: Bool = {
    guard let task = SecTaskCreateFromSelf(nil) else { return true }
    return SecTaskCopyValueForEntitlement(task, "com.apple.security.app-sandbox" as CFString, nil) as? Bool == true
  }()

  init(root: URL) { self.root = root }

  private func read(_ url: URL) throws -> Data? {
    do { return try Data(contentsOf: url) }
    catch CocoaError.fileReadNoSuchFile { return nil }
  }

  func read(_ grant: ScopedFile) throws -> Data? {
    try grant.withAccess { try read(grant.url) }
  }

  private func record(_ id: String, in directory: URL) -> URL {
    directory.appendingPathComponent(ScopedFile.key(id))
  }

  private func write(_ bytes: Data, to url: URL) throws {
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true,
                                           attributes: [.posixPermissions: 0o700])
    try bytes.write(to: url, options: .atomic)
  }

  private func delete(_ url: URL) throws {
    do { try FileManager.default.removeItem(at: url) }
    catch CocoaError.fileNoSuchFile {}
  }

  static let diagnosticsChanged = Notification.Name("pencil.diagnosticsChanged")
  static let knownErrorNames = ["TypeError", "RangeError", "AbortError", "NotReadableError", "QuotaExceededError",
                                "SecurityError", "InvalidStateError", "DataError", "UnknownError"]
  private var diagnosticsLog: URL { root.appendingPathComponent("diagnostics.json") }
  private var retentionFile: URL { root.appendingPathComponent("preferences/diagnostics-retention") }
  private static let retentionRange = 50...20_000

  private func diagnosticsRetention() throws -> Int {
    guard let bytes = try read(retentionFile),
          let number = Double(String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)),
          number.isFinite else { return 500 }
    let range = Self.retentionRange
    return Int(min(Double(range.upperBound), max(Double(range.lowerBound), number.rounded())))
  }

  // Commit the policy first. An interrupted or refused prune leaves the
  // original log and the new bound, so Settings can offer Retry on relaunch.
  enum RetentionResult { case invalid, unavailable, overflow, saved }

  func setDiagnosticsRetention(_ value: String) -> RetentionResult {
    guard value.allSatisfy({ $0.isASCII && $0.isNumber }),
          let limit = Int(value), Self.retentionRange.contains(limit) else { return .invalid }
    do {
      try write(Data(String(limit).utf8), to: retentionFile)
    } catch { return .unavailable }
    do {
      let events = try readDiagnostics()
      if events.count > limit { try writeDiagnostics(events, limit: limit) }
    } catch { return .overflow }
    return .saved
  }

  private typealias IndexedDiagnostic = (timestamp: Double, id: String, event: [String: Any])

  // Match IndexedDB's by-timestamp index, including primary-key ties.
  private func orderedDiagnostics(_ events: [[String: Any]]) throws -> [IndexedDiagnostic] {
    let indexed = try events.map { event -> IndexedDiagnostic in
      guard let timestamp = event["timestamp"] as? NSNumber, CFGetTypeID(timestamp) != CFBooleanGetTypeID(),
            let id = event["id"] as? String else { throw CocoaError(.fileReadCorruptFile) }
      return (timestamp.doubleValue, id, event)
    }
    return indexed.sorted { ($0.timestamp, $0.id) < ($1.timestamp, $1.id) }
  }

  private func writeDiagnostics(_ events: [[String: Any]], limit: Int) throws {
    var retained = events
    if events.count > limit {
      retained = try orderedDiagnostics(events).suffix(limit).map(\.event)
    }
    try write(JSONSerialization.data(withJSONObject: retained), to: diagnosticsLog)
  }

  private func readDiagnostics() throws -> [[String: Any]] {
    guard let bytes = try read(diagnosticsLog) else { return [] }
    guard let events = try JSONSerialization.jsonObject(with: bytes) as? [[String: Any]] else {
      throw CocoaError(.fileReadCorruptFile)
    }
    return events
  }

  struct DiagnosticRow: Sendable {
    enum Summary: Sendable {
      case document(String)
      case preparation(FIGPreparation)
      case runtime(String)
      case tool(String, Int?, failed: Bool)
      case chatCompleted(String)
      case chatStopped
      case chatFailed
      case rendererSample
    }

    let id: String
    let date: Date
    let category: String
    let level: String
    let summary: Summary
    let fields: String
  }

  struct DiagnosticsStats: Sendable {
    let count: Int
    let sizeKB: Int
    let recent: [DiagnosticRow]
  }

  // Project only classified fields. Never pass raw log strings, session
  // identifiers, paths or exception messages through the Settings bridge.
  private func recentDiagnostics(_ events: [[String: Any]]) -> [DiagnosticRow] {
    guard let ordered = try? orderedDiagnostics(events) else { return [] }
    var seen = Set<String>()
    // Keep only the safe projection for paging. Contract can hold one full
    // retention window, even when a smaller requested limit failed to prune.
    return ordered.suffix(Self.retentionRange.upperBound).reversed().compactMap { entry in
      // UUID parsing alone accepts a NUL followed by arbitrary text.
      guard entry.id.utf8.count == 36, UUID(uuidString: entry.id) != nil, seen.insert(entry.id).inserted,
            abs(entry.timestamp) <= 8.64e15,
            let event = entry.event["name"] as? String,
            let category = entry.event["category"] as? String,
            let level = entry.event["level"] as? String,
            let attributes = entry.event["attributes"] as? [String: Any]
      else { return nil }
      func row(_ summary: DiagnosticRow.Summary, _ fields: String) -> DiagnosticRow {
        DiagnosticRow(id: entry.id, date: Date(timeIntervalSince1970: entry.timestamp / 1000),
                      category: category, level: level, summary: summary, fields: fields)
      }
      let name = attributes["errorName"] as? String ?? ""
      let errorName = Self.knownErrorNames.contains(name) ? name : "Error"
      func errorFields() -> String {
        var fields = "errorName: \(errorName)"
        if let code = attributes["errorCode"] as? String, let number = Int(code), (0...25).contains(number) {
          fields += " · errorCode: \(number)"
        }
        if let retryable = attributes["retryable"] as? NSNumber, CFGetTypeID(retryable) == CFBooleanGetTypeID() {
          fields += " · retryable: \(retryable.boolValue)"
        }
        return fields
      }
      func duration(_ value: Any?) -> Int? {
        guard let ms = value as? NSNumber, CFGetTypeID(ms) != CFBooleanGetTypeID(),
              let rounded = Int(exactly: ms.doubleValue.rounded()), rounded >= 0 else { return nil }
        return rounded
      }
      switch (category, level, event) {
      case ("document", _, "editor.preparation.finished"):
        guard let kind = FIGPreparation.Kind(rawValue: attributes["kind"] as? String ?? ""),
              let phase = FIGPreparation.Phase(rawValue: attributes["terminalPhase"] as? String ?? ""),
              kind == .fontRetry ? (phase == .reading || phase == .rendering) : phase != .reading,
              let outcome = FIGPreparation.Outcome(rawValue: attributes["outcome"] as? String ?? ""),
              let bucket = FIGPreparation.Bucket(rawValue: attributes["durationBucket"] as? String ?? "")
        else { return nil }
        let result = FIGPreparation(kind: kind, phase: phase, outcome: outcome, bucket: bucket)
        guard level == result.level, attributes["failureCode"] as? String == result.failureCode,
              attributes["cancellationReason"] as? String == result.cancellationReason else { return nil }
        var fields = "kind: \(kind.rawValue) · outcome: \(outcome.rawValue)"
        if let reason = result.cancellationReason { fields += " · cancellationReason: \(reason)" }
        if let code = result.failureCode { fields += " · failureCode: \(code)" }
        fields += " · terminalPhase: \(phase.rawValue) · durationBucket: \(bucket.rawValue)"
        return row(.preparation(result), fields)
      case ("document", "error", "document.operation.failed"):
        guard let operation = attributes["operation"] as? String,
              let format = attributes["format"] as? String else { return nil }
        switch (operation, format) {
        case ("open", "fig"), ("save", "fig"), ("import", "svg"), ("import", "unknown"), ("export", "svg"):
          return row(.document(errorName), "operation: \(operation) · format: \(format) · " + errorFields())
        default: return nil
        }
      case ("runtime", "error", "runtime.error"):
        var fields = errorFields()
        if let source = attributes["source"] as? String, ["window", "rejection", "vue"].contains(source) {
          fields += " · source: \(source)"
        }
        if let ms = duration(entry.event["durationMs"]) { fields += " · durationMs: \(ms)" }
        return row(.runtime(errorName), fields)
      case ("ai", "error", "chat.failed"):
        guard name == "AgentTurnError" else { return nil }
        return row(.chatFailed, "errorName: AgentTurnError")
      case ("ai", "info", "chat.stopped"):
        return row(.chatStopped, "category: ai · level: info")
      case ("ai", "info", "chat.completed"):
        let reason = attributes["finishReason"] as? String ?? ""
        let knownReasons = ["stop", "length", "content-filter", "tool-calls", "error", "other", "unknown"]
        if knownReasons.contains(reason) { return row(.chatCompleted(reason), "finishReason: \(reason)") }
        return row(.chatCompleted(""), "category: ai · level: info")
      case ("ai", _, "tool.completed"):
        if let tool = attributes["tool"] as? String, EditDiagnostic.tools.contains(tool) {
          guard let edit = EditDiagnostic(level: level, attributes: attributes) else { return nil }
          var fields = "tool: \(tool) · durationMs: \(edit.durationMs) · mutates: true · failed: \(edit.failed)"
          if let errorName = edit.errorName { fields += " · errorName: \(errorName)" }
          return row(.tool(tool, edit.durationMs, failed: edit.failed), fields)
        }
        guard level == "warning", let failed = attributes["failed"] as? NSNumber, CFGetTypeID(failed) == CFBooleanGetTypeID(),
              failed.boolValue else { return nil }
        // Tool names can come from external providers. Only show known local names.
        let tool = attributes["tool"] as? String == "get_selection" ? "get_selection" : "?"
        var fields = "tool: \(tool)"
        let ms = duration(attributes["durationMs"])
        if let ms { fields += " · durationMs: \(ms)" }
        if let mutates = attributes["mutates"] as? NSNumber, CFGetTypeID(mutates) == CFBooleanGetTypeID() {
          fields += " · mutates: \(mutates.boolValue)"
        }
        return row(.tool(tool, ms, failed: true), fields + " · failed: true")
      case ("renderer", "debug", "renderer.sample"):
        return row(.rendererSample, "category: renderer · level: debug")
      default:
        return nil
      }
    }
  }

  func diagnosticsSnapshot() -> (limit: Int?, stats: DiagnosticsStats?, retryUnreadable: Bool) {
    let limit = try? diagnosticsRetention()
    let stats = try? diagnosticsStats()
    // A saved bound still needs enforcement when we cannot even count the events.
    let retry = stats == nil && limit != nil && FileManager.default.fileExists(atPath: retentionFile.path)
    return (limit, stats, retry)
  }

  private func diagnosticsStats() throws -> DiagnosticsStats {
    let events = try readDiagnostics()
    // Match JSON.stringify(events).length in Settings, including the empty array.
    let compact = try JSONSerialization.data(withJSONObject: events, options: .withoutEscapingSlashes)
    let length = String(decoding: compact, as: UTF8.self).utf16.count
    return DiagnosticsStats(count: events.count, sizeKB: (length + 1023) / 1024, recent: recentDiagnostics(events))
  }

  func clearDiagnostics() throws {
    // Revalidate the log in case it became unreadable while confirmation was open.
    guard try !readDiagnostics().isEmpty else { return }
    try delete(diagnosticsLog)
  }

  func retainedDiagnosticIDs() throws -> Set<String> {
    try Set(readDiagnostics().compactMap { $0["id"] as? String })
  }

  func recordFIGPreparation(_ result: FIGPreparation, in activity: ReportActivity) async throws {
    try await appendDiagnostic(activity, category: "document", name: "editor.preparation.finished", level: result.level,
                               attributes: [
      "kind": result.kind.rawValue, "outcome": result.outcome.rawValue,
      "terminalPhase": result.phase.rawValue, "durationBucket": result.bucket.rawValue,
      "failureCode": result.failureCode as Any? ?? NSNull(),
      "cancellationReason": result.cancellationReason as Any? ?? NSNull()
    ])
  }

  enum DocumentFailure: Sendable {
    case openFIG, saveFIG, drop(svg: Bool), exportSVG
  }

  func recordDocumentFailure(_ failure: DocumentFailure, in activity: ReportActivity) async throws {
    // The engine bridge provides error text, not a trusted name or code.
    let (operation, format) = switch failure {
    case .openFIG: ("open", "fig")
    case .saveFIG: ("save", "fig")
    case .drop(let svg): ("import", svg ? "svg" : "unknown")
    case .exportSVG: ("export", "svg")
    }
    try await appendDiagnostic(activity, category: "document", name: "document.operation.failed", attributes: [
      "operation": operation, "format": format, "errorName": "Error",
      "errorCode": NSNull(), "retryable": NSNull()
    ])
  }

  // Validate the same closed set at the WebKit boundary and on log read.
  // A failed fetch and an internal fault can both be TypeError.
  struct EditDiagnostic: Sendable {
    static let tools = ["move", "resize", "update_node"]
    let tool: String
    let level: String
    let durationMs: Int
    let errorName: String?
    var failed: Bool { level != "info" }

    init?(level: String, attributes: [String: Any]) {
      guard let tool = attributes["tool"] as? String, Self.tools.contains(tool),
            let ms = attributes["durationMs"] as? NSNumber, CFGetTypeID(ms) != CFBooleanGetTypeID(),
            let duration = Int(exactly: ms.doubleValue), duration >= 0,
            let mutates = attributes["mutates"] as? NSNumber, CFGetTypeID(mutates) == CFBooleanGetTypeID(), mutates.boolValue,
            let failed = attributes["failed"] as? NSNumber, CFGetTypeID(failed) == CFBooleanGetTypeID(),
            failed.boolValue == (level != "info") else { return nil }
      let name = attributes["errorName"] as? String
      guard attributes["errorName"] == nil || name != nil else { return nil }
      switch (level, name) {
      case ("info", nil), ("warning", nil), ("warning", "Error"), ("warning", "TypeError"),
           ("warning", "UnknownError"), ("error", "TypeError"), ("error", "RangeError"),
           ("error", "ReferenceError"): break
      default: return nil
      }
      self.level = level
      self.tool = tool
      durationMs = duration
      errorName = name
    }
  }

  func recordEdit(_ edit: EditDiagnostic, in activity: ReportActivity) async throws {
    var attributes: [String: Any] = [
      "tool": edit.tool, "durationMs": edit.durationMs, "mutates": true, "failed": edit.failed
    ]
    attributes["errorName"] = edit.errorName
    try await appendDiagnostic(activity, category: "ai", name: "tool.completed", level: edit.level, attributes: attributes)
  }

  enum ChatOutcome: String, Sendable { case stopped, completed, failed }

  func recordChatOutcome(_ outcome: ChatOutcome, in activity: ReportActivity) async throws {
    // The companion protocol supplies no trusted finish reason or error details.
    switch outcome {
    case .stopped:
      try await appendDiagnostic(activity, category: "ai", name: "chat.stopped", level: "info", attributes: [:])
    case .completed:
      try await appendDiagnostic(activity, category: "ai", name: "chat.completed", level: "info",
                                 attributes: ["finishReason": NSNull()])
    case .failed:
      try await appendDiagnostic(activity, category: "ai", name: "chat.failed", attributes: [
        "errorName": "AgentTurnError", "errorCode": NSNull(), "message": NSNull(), "stack": NSNull()
      ])
    }
  }

  func recordRuntimeFailure(source: String, name: String, code: String?, in activity: ReportActivity) async throws {
    guard ["window", "rejection"].contains(source) else { return }
    let number = code.flatMap(Int.init).flatMap { (0...25).contains($0) ? String($0) : nil }
    try await appendDiagnostic(activity, category: "runtime", name: "runtime.error", attributes: [
      "source": source, "errorName": Self.knownErrorNames.contains(name) ? name : "Error",
      "errorCode": number as Any? ?? NSNull()
    ])
  }

  // Serialize the read and atomic replacement across windows.
  private func appendDiagnostic(_ activity: ReportActivity, category: String, name: String, level: String = "error",
                                attributes: [String: Any]) async throws {
    var events = try readDiagnostics()
    let id = UUID().uuidString.lowercased()
    let event: [String: Any] = [
      "id": id,
      "timestamp": Int64(Date().timeIntervalSince1970 * 1000),
      "category": category, "level": level, "name": name, "attributes": attributes
    ]
    let data = try JSONSerialization.data(withJSONObject: event)
    events.append(event)
    try writeDiagnostics(events, limit: diagnosticsRetention())
    await MainActor.run {
      activity.record(id: id, event: data)
      NotificationCenter.default.post(name: Self.diagnosticsChanged, object: nil)
    }
  }

  func get(_ id: String) throws -> Data? {
    if let stored = try read(record(id, in: draftRoot)) {
      return try PropertyListDecoder().decode(Draft.self, from: stored).bytes
    }
    return try read(record(id, in: root))
  }

  func put(_ id: String, bytes: Data, name: String? = nil) throws {
    if let name {
      let draft = Draft(id: id, name: name, bytes: bytes)
      guard draft.valid else { throw ScopedFileError.invalidDraft }
      try write(PropertyListEncoder().encode(draft), to: record(id, in: draftRoot))
    } else {
      try write(bytes, to: record(id, in: root))
    }
  }

  func remove(_ id: String) throws {
    try delete(record(id, in: root))
    try delete(record(id, in: draftRoot))
  }

  func drafts() throws -> [Draft] {
    let files: [URL]
    do {
      files = try FileManager.default.contentsOfDirectory(at: draftRoot, includingPropertiesForKeys: nil,
                                                          options: [.skipsHiddenFiles])
    } catch CocoaError.fileReadNoSuchFile { return [] }
    return files.sorted { $0.lastPathComponent < $1.lastPathComponent }.compactMap { file in
      guard let bytes = try? read(file), let draft = try? PropertyListDecoder().decode(Draft.self, from: bytes),
            record(draft.id, in: draftRoot) == file, draft.valid else { return nil }
      return draft
    }
  }

  func remember(_ url: URL) throws {
    let grant = ScopedFile(url, access: .read)
    try grant.withAccess { try saveBookmark(url, path: url.standardizedFileURL.path) }
  }

  private func saveBookmark(_ url: URL, path: String) throws {
    let bookmark: Bookmark
    do {
      bookmark = Bookmark(data: try url.bookmarkData(options: [.withSecurityScope, .securityScopeAllowOnlyReadAccess]),
                          scoped: true)
    } catch where !Self.sandboxed {
      bookmark = Bookmark(data: try url.bookmarkData(), scoped: false)
    }
    try write(PropertyListEncoder().encode(bookmark), to: record(path, in: bookmarkRoot))
  }

  func reopen(path: String) throws -> ScopedFile? {
    guard let bytes = try read(record(path, in: bookmarkRoot)) else { return nil }
    var stale = false
    let url: URL
    do {
      let bookmark = try PropertyListDecoder().decode(Bookmark.self, from: bytes)
      guard bookmark.scoped || !Self.sandboxed else { throw ScopedFileError.revokedScope }
      var options: URL.BookmarkResolutionOptions = [.withoutUI, .withoutMounting]
      if bookmark.scoped { options.insert(.withSecurityScope) }
      url = try URL(resolvingBookmarkData: bookmark.data, options: options, relativeTo: nil, bookmarkDataIsStale: &stale)
    } catch {
      throw ScopedFileError.revokedScope
    }
    let grant = ScopedFile(url, access: .read, requiresScope: Self.sandboxed)
    try grant.withAccess {
      guard try url.checkResourceIsReachable() else { throw CocoaError(.fileReadNoSuchFile) }
      if stale { try? saveBookmark(url, path: path) }
    }
    return grant
  }

  func forget(path: String) throws {
    try delete(record(path, in: bookmarkRoot))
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
          try await store.put(id, bytes: bytes, name: body["name"] as? String)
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
