import Foundation

@main struct ScopedFilesTest {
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
    print("PASS no-clobber leaves independent bytes intact")
    try FileManager.default.removeItem(at: output)
    try await store.replace(writeGrant, expected: nil, bytes: edited)
    guard try Data(contentsOf: output) == edited, try Data(contentsOf: source) == original else {
      fatalError("copy changed the source or lost bytes")
    }
    try await store.remove("draft")
    guard try await reopened.get("draft") == nil else { fatalError("draft resurrected") }
    print("PASS created a complete copy and removed the private draft")
  }
}
