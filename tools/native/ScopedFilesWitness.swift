extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }
  private var folder: URL { URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!) }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) {
    completion(folder.appendingPathComponent("copy.fig"))
  }
  private func holdDialogSave() async throws {}
  func testSave() { saveCopy() }

  func testOpen() {
    let source = folder.appendingPathComponent("gold-preview.fig")
    open(source)
    Task { @MainActor in
      do {
        try await waitForStorage()
        let original = try Data(contentsOf: source)
        let destination = folder.appendingPathComponent("copy.fig")
        insert()
        try await waitForStorage()
        guard let edited = state?.rows.last, state?.dirty == true else { throw Failure("Missing edit") }
        let records = folder.appendingPathComponent("dev.exact.openpencil.witness/storage-v1")
        try await Task.sleep(for: .milliseconds(1500))
        let draft = try FileManager.default.contentsOfDirectory(at: records, includingPropertiesForKeys: nil)
        guard draft.contains(where: { (try? Data(contentsOf: $0).prefix(4)) == Data([80, 75, 3, 4]) }),
              state?.dirty == true else { throw Failure("Missing dirty FIG draft") }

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
        let remaining = try FileManager.default.contentsOfDirectory(at: records, includingPropertiesForKeys: nil)
        guard state?.dirty == false, !remaining.contains(where: { draft.contains($0) }),
              try Data(contentsOf: source) == original else {
          throw Failure("Copy did not acknowledge, or source changed: " + notice.stringValue)
        }
        open(destination)
        try await waitForStorage()
        guard filename == "copy.fig", state?.dirty == false,
              state?.rows.last?.box == edited.box, state?.rows.last?.id == edited.id else {
          throw Failure("Reopened copy lost edit: " + notice.stringValue)
        }
        print("scoped-files workspace passed")
      } catch { print("scoped-files workspace failed", error, notice.stringValue) }
    }
  }

  private func waitForStorage() async throws {
    while busy { try await Task.sleep(for: .milliseconds(10)) }
  }
}
