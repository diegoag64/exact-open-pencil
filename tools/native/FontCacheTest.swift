import CoreText
import Foundation

@main struct FontCacheTest {
  static func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data("FAIL \(message)\n".utf8))
    exit(1)
  }

  static func require(_ condition: Bool, _ message: String) {
    if !condition { fail(message) }
  }

  static func probe(_ root: URL) async throws {
    let files = FileManager.default
    require(!files.fileExists(atPath: root.path), "cache root already exists")
    let cache = FontCache(root: root)
    let families = CTFontManagerCopyAvailableFontFamilyNames() as NSArray
    require(families.contains("Helvetica"), "CoreText did not discover Helvetica")
    require(CTFontCreateUIFontForLanguage(.system, 13, nil) != nil, "CoreText did not resolve the system UI font")
    print("PASS CoreText discovered Helvetica and resolved the system UI font")

    let metaKey = "fonts:meta:inter"
    let meta = "{\"family\":\"Inter\"}"
    try await require(cache.access(key: metaKey, value: meta, version: 0) == "stored", "metadata was not stored")
    try await require(cache.access(key: metaKey, value: nil, version: 0) == meta, "metadata round-trip changed JSON")
    await require(cache.usage() == (0, 0), "metadata counted toward raw file usage")
    print("PASS metadata round-trip is exact and excluded from raw usage")

    let rawKey = "fonts:files:inter-400"
    let rawBytes = Data([0x00, 0x01, 0x80, 0xff])
    let rawBase64 = rawBytes.base64EncodedString()
    try await require(cache.access(key: rawKey, value: rawBase64, version: 0) == "stored", "raw bytes were not stored")
    try await require(cache.access(key: rawKey, value: nil, version: 0) == rawBase64, "raw round-trip changed bytes")
    await require(cache.usage() == (1, rawBytes.count), "raw file usage did not count decoded bytes")
    print("PASS raw file round-trip and usage count decoded bytes")

    let smallBytes = Data([0x7f])
    let smallBase64 = smallBytes.base64EncodedString()
    let parent = root.deletingLastPathComponent()
    let folder = root.appendingPathComponent("files")
    let parentBefore = Set(try files.contentsOfDirectory(atPath: parent.path))
    let rootBefore = Set(try files.contentsOfDirectory(atPath: root.path))
    let filesBefore = Set(try files.contentsOfDirectory(atPath: folder.path))
    try await require(cache.access(key: "fonts:files:../../escape", value: smallBase64, version: 0) == "stored",
                      "path-like key was not stored")
    let added = Set(try files.contentsOfDirectory(atPath: folder.path)).subtracting(filesBefore)
    guard added.count == 1, let name = added.first, name.utf8.count == 64,
          name.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
      fail("path-like key did not create one SHA256-named file")
    }
    try require(Data(contentsOf: folder.appendingPathComponent(name)) == smallBytes, "path-like key lost bytes")
    try require(Set(files.contentsOfDirectory(atPath: parent.path)) == parentBefore, "path-like key escaped the cache root")
    try require(Set(files.contentsOfDirectory(atPath: root.path)) == rootBefore, "path-like key escaped the files directory")
    print("PASS path-like key stored under a SHA256 filename inside the cache")

    let usage = await cache.usage()
    let oversized = Data(repeating: 0, count: 32 * 1024 * 1024 + 1).base64EncodedString()
    try await require(cache.access(key: "fonts:files:oversized", value: oversized, version: 0) == nil,
                      "oversized payload was accepted")
    await require(cache.usage() == usage, "oversized payload changed usage")
    print("PASS payload over 32 MiB rejected without changing usage")

    try await require(cache.access(key: "fonts:files:bad", value: "!!!not-base64!!!", version: 0) == nil,
                      "invalid base64 was accepted")
    await require(cache.usage() == usage, "invalid base64 changed usage")
    print("PASS invalid base64 rejected without changing usage")

    try await cache.clear()
    await require(cache.usage() == (0, 0), "clear did not reset usage")
    require(!files.fileExists(atPath: root.path), "clear left the cache root on disk")
    try await require(cache.access(key: rawKey, value: smallBase64, version: 0) == nil,
                      "stale generation write was accepted")
    require(!files.fileExists(atPath: root.path), "stale generation write recreated the cache root")
    try await require(cache.access(key: rawKey, value: nil, version: 0) == nil, "stale generation read was accepted")
    try await require(cache.access(key: rawKey, value: smallBase64, version: 1) == "stored",
                      "current generation write was rejected")
    try await require(cache.access(key: rawKey, value: nil, version: 1) == smallBase64,
                      "current generation read did not match")
    try await require(cache.access(key: rawKey, value: nil, version: 0) == nil,
                      "stale generation could read current bytes")
    await require(cache.usage() == (1, smallBytes.count), "current generation usage did not match")
    print("PASS clear removes the root, fences stale access, and permits the current generation")
  }

  static func main() async {
    guard CommandLine.arguments.count == 2 else { fail("expected an unused cache root path") }
    do {
      try await probe(URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true))
    } catch {
      fail(String(describing: error))
    }
  }
}
