enum ScopedFilesRace {
  static var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  static var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  static func exists(_ name: String) -> Bool {
    FileManager.default.fileExists(atPath: folder.appendingPathComponent(name).path)
  }

  static func mark(_ name: String) throws {
    try Data().write(to: folder.appendingPathComponent(name), options: .atomic)
  }

  static func beforeLink() throws {
    guard trial == "scoped-files-before-link" || trial == "scoped-files-external-race" else { return }
    try mark("before-link")
    let clock = ContinuousClock(), deadline = clock.now + .seconds(25)
    while !exists("before-link.release") {
      guard clock.now < deadline else { throw CocoaError(.userCancelled) }
      Thread.sleep(forTimeInterval: 0.02)
    }
  }

  static func hold(_ name: String) async throws {
    try mark(name)
    try await wait(name + ".release")
  }

  static func wait(_ name: String) async throws {
    let clock = ContinuousClock(), deadline = clock.now + .seconds(25)
    while !exists(name) {
      guard clock.now < deadline else { throw CocoaError(.userCancelled) }
      try await Task.sleep(for: .milliseconds(20))
    }
  }
}

extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {
    if trial.hasSuffix("-relaunch") {
      DispatchQueue.main.async { [weak self] in self?.testOpen() }
    }
  }
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) {
    completion(folder.appendingPathComponent("copy.fig"))
  }
  private func holdDialogSave() async throws {}
  func testSave() { saveCopy() }

  func testOpen() {
    let source = folder.appendingPathComponent("gold-preview.fig")
    Task { @MainActor in
      do {
        try await waitForStorage()
        if trial != "scoped-files-edit", trial != "scoped-files-relaunch" {
          try await testStorageRace(source)
          return
        }
        let original = try Data(contentsOf: source)
        let store = ScopedFileRecords.shared
        if trial == "scoped-files-edit" {
          guard let token = recentFiles.first(where: { $0.path == source.path })?.token,
                try await store.reopen(path: source.path) == nil else {
            throw Failure("Missing legacy path-only recent")
          }
          reopen(token)
          try await waitForStorage()
          guard filename == "gold-preview.fig", state?.dirty == false,
                try await store.reopen(path: source.path) != nil else {
            throw Failure("Legacy recent did not reopen and acquire a bookmark")
          }
          print("scoped-files migrated path-only recent")
          insert()
          try await waitForStorage()
          guard let edited = state?.rows.last, state?.dirty == true else { throw Failure("Missing edit") }
          for _ in 0..<400 {
            if try await store.drafts().contains(where: { $0.name == filename && $0.bytes.starts(with: [80, 75, 3, 4]) }) {
              try Data(edited.id.utf8).write(to: folder.appendingPathComponent("edited-layer"))
              print("scoped-files draft ready for relaunch")
              return
            }
            try await Task.sleep(for: .milliseconds(20))
          }
          throw Failure("Missing dirty FIG draft")
        }
        let destination = folder.appendingPathComponent("copy.fig")
        let editedId = try String(contentsOf: folder.appendingPathComponent("edited-layer"), encoding: .utf8)
        let recovered = active
        guard let edited = state?.rows.last, edited.id == editedId, state?.dirty == true,
              filename == "gold-preview.fig", paths[recovered] == nil,
              try await store.drafts().count == 1 else { throw Failure("Draft did not restore as an unsaved tab") }
        print("scoped-files restored dirty unsaved tab", editedId)
        try captureRestoredDraft()

        guard let token = recentFiles.first(where: { $0.path == source.path })?.token else {
          throw Failure("Missing recent file on relaunch")
        }
        reopen(token)
        try await waitForStorage()
        guard active != recovered, paths[active] == source.standardizedFileURL, state?.dirty == false,
              state?.rows.contains(where: { $0.id == editedId }) == false else {
          throw Failure("Recent bookmark did not reopen the original")
        }
        activate(recovered)
        print("scoped-files reopened original through persisted bookmark")

        let external = Data("independent writer".utf8)
        try external.write(to: destination)
        saveCopy()
        try await waitForStorage()
        guard state?.dirty == true, try Data(contentsOf: destination) == external else {
          throw Failure("Existing destination was replaced or the edit was cleaned")
        }
        try FileManager.default.removeItem(at: destination)
        saveCopy()
        try await waitForStorage()
        guard state?.dirty == false, try await store.drafts().isEmpty,
              try Data(contentsOf: source) == original else {
          throw Failure("Copy did not acknowledge, or source changed: " + notice.stringValue)
        }
        open(destination)
        try await waitForStorage()
        guard filename == "copy.fig", state?.dirty == false,
              state?.rows.last?.box == edited.box, state?.rows.last?.id == edited.id else {
          throw Failure("Reopened copy lost edit: " + notice.stringValue)
        }
        try FileManager.default.removeItem(at: source)
        reopen(token)
        try await waitForStorage()
        guard !recentFiles.contains(where: { $0.token == token }), !notice.stringValue.isEmpty,
              !(recentStore.stringArray(forKey: recentKey) ?? []).contains(source.path),
              try await store.reopen(path: source.path) == nil else { throw Failure("Missing recent was not pruned") }
        print("scoped-files pruned missing recent with notice")
        print("scoped-files workspace passed")
      } catch { print("scoped-files workspace failed", error, notice.stringValue) }
    }
  }

  private func testStorageRace(_ source: URL) async throws {
    let destination = folder.appendingPathComponent("copy.fig")
    let geometry = folder.appendingPathComponent("expected-layer.json")
    let revisionRace = trial.hasPrefix("scoped-files-revision-race")
    if trial.hasSuffix("-relaunch") {
      let expected = try JSONDecoder().decode(StorageLayer.self, from: Data(contentsOf: geometry))
      let drafts = try await ScopedFileRecords.shared.drafts()
      guard let edited = state?.rows.last, expected == StorageLayer(edited), state?.dirty == true,
            filename == source.lastPathComponent, paths[active] == nil, drafts.count == 1 else {
        throw Failure("Interrupted edit did not restore as a dirty unsaved tab with matching geometry")
      }
      print("scoped-files race restored dirty unsaved tab", edited.id, edited.box)
      try captureRestoredDraft()
      if trial == "scoped-files-after-link-relaunch" {
        guard try Data(contentsOf: destination) == drafts[0].bytes else {
          throw Failure("Published bytes do not match the complete saved draft")
        }
        let recovered = active
        open(destination)
        try await waitForStorage()
        guard active != recovered, let copied = state?.rows.last, expected == StorageLayer(copied),
              state?.dirty == false, paths[active] == destination.standardizedFileURL else {
          throw Failure("Published copy did not reopen clean with matching geometry")
        }
        print("scoped-files race reopened complete published copy", copied.id, copied.box)
      }
      print("scoped-files race relaunch passed")
      return
    }

    open(source)
    try await waitForStorage()
    guard state?.dirty == false, paths[active] == source.standardizedFileURL else {
      throw Failure("Race fixture did not open clean")
    }
    let revision = state?.revision
    insert()
    try await waitForStorage()
    guard let edited = state?.rows.last, state?.dirty == true, state?.revision != revision,
          edited.name == "Port witness" else { throw Failure("Race fixture edit missing") }
    if revisionRace {
      try await ScopedFilesRace.wait("draft-held")
      apply(["kind": "move", "id": edited.id, "x": 157, "y": edited.y])
      try await waitForStorage()
      guard let latest = state?.rows.last, latest.id == edited.id, latest.x == 157,
            latest.box != edited.box, state?.dirty == true else {
        throw Failure("Queued second edit did not apply while staying dirty")
      }
      try await ScopedFilesRace.wait("second-draft-written")
      guard state?.dirty == true else { throw Failure("Autosave marked the second edit clean") }
      try JSONEncoder().encode(StorageLayer(latest)).write(to: geometry, options: .atomic)
      print("scoped-files race queued second edit persisted while dirty", latest.id, latest.box)
      try ScopedFilesRace.mark("second-edit-dirty")
      return
    }

    try JSONEncoder().encode(StorageLayer(edited)).write(to: geometry, options: .atomic)
    saveCopy()
    try await waitForStorage()
    guard trial == "scoped-files-external-race" else { throw Failure("Save returned before interruption") }
    guard state?.dirty == true, state?.rows.last.map(StorageLayer.init) == StorageLayer(edited),
          notice.stringValue.contains("conflict"),
          try Data(contentsOf: destination) == Data("independent writer".utf8) else {
      throw Failure("Racing writer was not refused with the edit still dirty")
    }
    print("scoped-files race refused independent writer and kept dirty edit")
    try ScopedFilesRace.mark("conflict-held-dirty")
  }

  private struct StorageLayer: Codable, Equatable {
    let id: String
    let box: CGRect

    init(_ layer: Layer) {
      id = layer.id
      box = layer.box
    }
  }

  private func captureRestoredDraft() throws {
    guard let content = window?.contentView else { throw Failure("Missing relaunch window") }
    content.layoutSubtreeIfNeeded()
    guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else {
      throw Failure("Missing relaunch capture")
    }
    content.cacheDisplay(in: content.bounds, to: bitmap)
    guard let png = bitmap.representation(using: .png, properties: [:]) else {
      throw Failure("Missing relaunch PNG")
    }
    try png.write(to: folder.appendingPathComponent("scoped-files-restored.png"))
  }

  private func waitForStorage() async throws {
    while busy { try await Task.sleep(for: .milliseconds(10)) }
  }
}
