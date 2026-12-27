extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {
    if trial == "scoped-files-relaunch" {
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

  private func waitForStorage() async throws {
    while busy { try await Task.sleep(for: .milliseconds(10)) }
  }
}
