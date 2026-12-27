import Foundation

@main struct ScopedFilesTest {
  static func expectRevokedScope(_ label: String, _ action: () async throws -> Void) async -> Bool {
    do {
      try await action()
      print("FAIL \(label): expected revoked-scope, got success")
      return false
    } catch ScopedFileError.revokedScope {
      print("PASS \(label) returns revoked-scope")
      return true
    } catch {
      let failure = error as NSError
      print("FAIL \(label): expected revoked-scope, got \(failure.domain):\(failure.code)")
      return false
    }
  }

  static func main() async throws {
    let negative = CommandLine.arguments.contains("--negative-control")
    let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    let store = ScopedFileRecords(root: root.appendingPathComponent("records"))
    let source = root.appendingPathComponent("source.fig")
    let output = root.appendingPathComponent("output.fig")
    let original = Data("fig-kiwi original".utf8)
    let external = Data("fig-kiwi external".utf8)
    let edited = Data("fig-kiwi edited".utf8)
    try original.write(to: source)
    let readGrant = ScopedFile(source, access: .read)
    let writeGrant = ScopedFile(output, access: .create)
    guard try await store.read(readGrant) == original else { fatalError("read changed") }
    do {
      try await store.replace(readGrant, expected: nil, bytes: edited)
      fatalError("read grant accepted a write")
    } catch ScopedFileError.revokedScope {}
    print("PASS scoped read cannot write")

    try await store.put("draft", bytes: edited)
    let reopened = ScopedFileRecords(root: root.appendingPathComponent("records"))
    guard try await reopened.get("draft") == edited else { fatalError("lost draft") }
    guard try await reopened.drafts().isEmpty else { fatalError("unnamed private record listed") }
    let id = "[\"draft\",\"recovered\"]"
    try await store.put(id, bytes: edited, name: "Drawing.fig")
    let drafts = try await reopened.drafts()
    guard drafts.count == 1, drafts[0].id == id, drafts[0].name == "Drawing.fig",
          drafts[0].bytes == edited, try await reopened.get(id) == edited else {
      fatalError("relaunch did not discover the named FIG draft")
    }
    do {
      try await store.put(id, bytes: Data("invalid".utf8), name: "Drawing.fig")
      fatalError("invalid draft was written")
    } catch ScopedFileError.invalidDraft {}
    guard try await reopened.get(id) == edited else { fatalError("invalid update replaced the draft") }
    try await reopened.remove(id)
    guard try await reopened.drafts().isEmpty else { fatalError("removed draft was rediscovered") }
    let corrupt = ScopedFileRecords.Draft(id: id, name: "Drawing.fig", bytes: Data("invalid".utf8))
    let draftPath = root.appendingPathComponent("records/drafts").appendingPathComponent(ScopedFile.key(id))
    try PropertyListEncoder().encode(corrupt).write(to: draftPath)
    guard try await reopened.drafts().isEmpty else { fatalError("invalid stored draft was rediscovered") }
    try await reopened.remove(id)
    print("PASS relaunch discovers named drafts and removal clears recovery")

    try await store.remember(source)
    let restored = try await reopened.reopen(path: source.path)
    guard let restored, try await reopened.read(restored) == original else {
      fatalError("relaunch did not resolve the saved bookmark")
    }
    try await reopened.forget(path: source.path)
    guard try await store.reopen(path: source.path) == nil else { fatalError("forgotten bookmark resolved") }
    print("PASS relaunch resolves remembered bookmarks and forgetting removes them")
    let missing = root.appendingPathComponent("missing.fig")
    try original.write(to: missing)
    try await store.remember(missing)
    try FileManager.default.removeItem(at: missing)
    do {
      if let grant = try await reopened.reopen(path: missing.path), try await reopened.read(grant) != nil {
        fatalError("deleted recent file reopened")
      }
    } catch CocoaError.fileReadNoSuchFile {
    } catch ScopedFileError.revokedScope {}
    try await reopened.forget(path: missing.path)
    guard try await reopened.reopen(path: missing.path) == nil else { fatalError("missing bookmark was not pruned") }
    print("PASS deleted recent file cannot reopen and its bookmark can be pruned")
    try external.write(to: output)
    do {
      if negative { try edited.write(to: output) }
      try await store.replace(writeGrant, expected: nil, bytes: edited)
      fatalError("occupied target accepted a write")
    } catch ScopedFileError.conflict {}
    guard try Data(contentsOf: output) == external else {
      FileHandle.standardError.write(Data("FAIL independent bytes were replaced\n".utf8))
      exit(1)
    }
    guard try !FileManager.default.contentsOfDirectory(atPath: root.path).contains(where: { $0.hasSuffix(".partial") }) else {
      fatalError("refused publication left staging bytes")
    }
    print("PASS no-clobber leaves independent bytes intact")
    try FileManager.default.removeItem(at: output)
    try await store.replace(writeGrant, expected: nil, bytes: edited)
    guard try Data(contentsOf: output) == edited, try Data(contentsOf: source) == original else {
      fatalError("copy changed the source or lost bytes")
    }
    try await store.remove("draft")
    guard try await reopened.get("draft") == nil else { fatalError("draft resurrected") }
    print("PASS created a complete copy and removed the private draft")

    let files = FileManager.default
    guard let sourcePermissions = try files.attributesOfItem(atPath: source.path)[.posixPermissions] else {
      fatalError("could not read source permissions")
    }
    let deniedRead: Bool
    do {
      defer { try? files.setAttributes([.posixPermissions: sourcePermissions], ofItemAtPath: source.path) }
      try files.setAttributes([.posixPermissions: 0o000], ofItemAtPath: source.path)
      deniedRead = await expectRevokedScope("chmod 000 source read") {
        _ = try await store.read(readGrant)
      }
    }

    let destinationParent = root.appendingPathComponent("destination")
    try files.createDirectory(at: destinationParent, withIntermediateDirectories: false,
                              attributes: [.posixPermissions: 0o700])
    let retryGrant = ScopedFile(destinationParent.appendingPathComponent("copy.fig"), access: .create)
    try await store.put(id, bytes: edited, name: "Drawing.fig")
    let deniedSave: Bool
    do {
      defer { try? files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: destinationParent.path) }
      try files.setAttributes([.posixPermissions: 0o500], ofItemAtPath: destinationParent.path)
      deniedSave = await expectRevokedScope("chmod 500 parent Save Copy") {
        try await store.replace(retryGrant, expected: nil, bytes: edited)
      }
    }
    guard deniedRead, deniedSave else { exit(1) }
    guard try files.contentsOfDirectory(atPath: destinationParent.path).isEmpty,
          try Data(contentsOf: source) == original, try await reopened.get(id) == edited else {
      fatalError("denied Save Copy changed the source or draft, or left destination or staging bytes")
    }
    print("PASS denied Save Copy leaves the source and draft intact without publishing or staging bytes")
    try await store.replace(retryGrant, expected: nil, bytes: edited)
    guard try Data(contentsOf: retryGrant.url) == edited, try Data(contentsOf: source) == original else {
      fatalError("retry with the same grant changed the source or lost copy bytes")
    }
    try await store.remove(id)
    guard try await reopened.get(id) == nil else { fatalError("retry draft was not cleared") }
    print("PASS retry with the same grant creates the copy and clears the private draft")

    let deniedPOSIXRead = await expectRevokedScope("POSIX EACCES") {
      try readGrant.withAccess { throw POSIXError(.EACCES) }
    }
    let deniedPOSIXWrite = await expectRevokedScope("POSIX EPERM") {
      try retryGrant.withAccess { throw POSIXError(.EPERM) }
    }
    guard deniedPOSIXRead, deniedPOSIXWrite else { exit(1) }
  }
}
