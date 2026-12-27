@MainActor private var automationPrompt = ""

private struct WitnessConsent: Sendable {
  let code, access, credential: String?
}

extension Board {
  private var trial: String { ProcessInfo.processInfo.environment["TRIAL"] ?? "" }

  func testFieldTraversal() {}
  func reportEditorStatus() { print("editor-status", notice.stringValue) }
  func testSaveURL(_ completion: @escaping (URL?) -> Void) { completion(nil) }
  private func holdDialogSave() async throws {}
  func testSave() {}
  func testAutomationConsent(_ value: String) { automationPrompt = value }

  func testOpen() {
    Task { @MainActor in
      do {
        try await verifyAutomation()
        print("automation workspace passed")
      } catch { print("automation workspace failed:", error.localizedDescription) }
    }
  }

  private func verifyAutomation() async throws {
    let origin = "https://allowed.example", foreign = "https://foreign.example"
    let client = "Native automation witness"
    let allowedOrigins = trial == "automation-negative-control" ? [origin, foreign] : [origin]
    let rectangle: [String: Any] = ["name": "Native automation rectangle", "x": 24, "y": 32, "width": 120, "height": 80]
    func expect(_ condition: Bool, _ message: String) throws {
      if !condition { throw Failure(message) }
    }
    func result(_ reply: [String: Any], _ operation: String) throws -> [String: Any] {
      guard reply["ok"] as? Bool == true, let result = reply["result"] as? [String: Any] else {
        throw Failure(operation + " refused: " + (code(reply) ?? "missing result"))
      }
      return result
    }
    func code(_ reply: [String: Any]) -> String? { (reply["error"] as? [String: String])?["code"] }
    func wait(_ condition: () -> Bool, _ operation: String, attempts: Int = 150) async throws {
      for _ in 0..<attempts {
        if condition() { return }
        try await Task.sleep(for: .milliseconds(20))
      }
      throw Failure("Timed out: " + operation)
    }
    func exchange(_ op: String, _ tab: String, _ fields: [String: Any] = [:],
                  from sender: String? = nil) async throws -> [String: Any] {
      let context: [String: Any] = ["op": op, "origin": sender ?? origin, "tabId": tab, "allowedOrigins": allowedOrigins]
      return try await automationRequest(context.merging(fields) { current, _ in current }, in: tab)
    }
    func call(_ tab: String, _ credential: String, _ tool: String, _ input: [String: Any] = [:],
              from sender: String? = nil) async throws -> [String: Any] {
      try await exchange("automationCall", tab, ["credential": credential, "tool": tool, "input": input], from: sender)
    }
    func discover(_ tab: String) async throws -> [String: String] {
      let reply = try result(await exchange("automationDiscover", tab), "discover")
      guard let sessions = reply["sessions"] as? [[String: String]], sessions.count == 1,
            let session = sessions.first else { throw Failure("Expected one discovered document") }
      return session.merging(["tabId": tab]) { _, tab in tab }
    }
    func consent(_ tab: String, _ target: [String: String], from sender: String? = nil) async throws -> WitnessConsent {
      let reply = try await exchange("automationConsent", tab,
        ["request": ["clientName": client, "target": target, "access": "edit"]], from: sender)
      let grant = reply["result"] as? [String: Any]
      return WitnessConsent(code: code(reply), access: grant?["access"] as? String,
                            credential: grant?["credential"] as? String)
    }
    func checkPrompt(_ doc: [String: String], from sender: String? = nil) async throws {
      try await wait({ !automationPrompt.isEmpty }, "consent prompt")
      func label(_ value: String) -> String { "\u{2068}" + value + "\u{2069}" }
      let lines = automationPrompt.components(separatedBy: "\n")
      guard let tab = doc["tabId"], let id = doc["docId"], lines.count == 5 else { throw Failure("Invalid prompt") }
      try expect(lines[0] == "Client: " + label(client) && lines[1] == "Origin: " + label(sender ?? origin) &&
                 lines[2].hasPrefix("Tab: ") && lines[2].hasSuffix(" · " + label(tab)) &&
                 lines[3] == "Document: " + label(id) && lines[4] == "Requested access: " + label("edit"),
                 "Consent prompt explains the wrong request")
    }
    func answer(_ choice: String) {
      resolveAutomationConsent(choice)
      onAutomationConsent?("")
    }
    func credential(_ reply: WitnessConsent, access: String) throws -> String {
      guard reply.access == access, let token = reply.credential else {
        throw Failure("Consent returned the wrong access: " + (reply.code ?? "missing grant"))
      }
      return token
    }

    newDesign()
    try await wait({ !busy && state?.revision == 0 }, "open Tab A")
    let a = active
    newDesign()
    try await wait({ !busy && active != a && state?.revision == 0 }, "open Tab B")
    let b = active
    let docA = try await discover(a), docB = try await discover(b)
    try expect(docA["docId"] == tabs[a]?.state.doc && docB["docId"] == state?.doc &&
               docA["docId"] != docB["docId"], "Discovery did not bind two distinct live documents")

    async let denied = consent(a, docA)
    try await checkPrompt(docA)
    answer("deny")
    try expect(await denied.code == "consent_denied" && tabs[a]?.state.revision == 0, "Deny changed Tab A")

    async let readGrant = consent(a, docA)
    try await checkPrompt(docA)
    answer("read")
    let read = try credential(await readGrant, access: "read")
    let inspected = try result(await call(a, read, "inspect"), "inspect")
    let roots = try result(await exchange("automationListRoots", a, ["credential": read]), "list roots")
    try expect(inspected["revision"] as? Int == 0 && (roots["roots"] as? [Any])?.isEmpty == true &&
               tabs[a]?.state.revision == 0, "Read grant has roots or changed Tab A")
    try expect(code(try await call(a, read, "create", rectangle)) == "insufficient_access", "Read grant could create")
    try expect(code(try await exchange("automationResolvePath", a, ["credential": read, "candidate": "outside.fig"]))
               == "outside_root" && tabs[a]?.state.revision == 0, "Read grant resolved a path or changed Tab A")

    async let editGrant = consent(a, docA)
    try await checkPrompt(docA)
    answer("edit")
    let edit = try credential(await editGrant, access: "edit")
    _ = try result(await call(a, edit, "create", rectangle), "create")
    try await wait({ !busy && tabs[a]?.state.revision == 1 }, "refresh parked Tab A")
    try expect(tabs[a]?.state.rows.contains { $0.name == rectangle["name"] as? String } == true,
               "Created rectangle is missing from Tab A")
    try expect(code(try await call(b, edit, "create", rectangle)) == "invalid_credential", "Credential crossed tabs")
    try expect(await consent(b, docA).code == "wrong_session" && automationPrompt.isEmpty, "Consent crossed tabs")

    let foreignDiscovery = try await exchange("automationDiscover", a, from: foreign)
    if foreignDiscovery["ok"] as? Bool == true {
      async let foreignGrant = consent(a, docA, from: foreign)
      try await checkPrompt(docA, from: foreign)
      answer("edit")
      let foreignEdit = try credential(await foreignGrant, access: "edit")
      _ = try result(await call(a, foreignEdit, "create", rectangle, from: foreign), "foreign create")
      try await wait({ tabs[a]?.state.revision == 2 }, "refresh foreign edit")
      throw Failure("foreign origin discovered and changed the live workspace tab")
    }
    try expect(code(foreignDiscovery) == "wrong_origin" && tabs[a]?.state.revision == 1 && state?.revision == 0,
               "Foreign origin was not refused or a refused request changed a document")

    try await wait({ !busy && !awaitingAutomation(a) }, "settle automation")
    activate(a)
    try expect(state?.revision == 1 && state?.dirty == true, "Activating Tab A lost the refreshed edit")
    closeTab()
    try expect(pendingClose?.id == a, "Dirty Tab A did not request close confirmation")
    try await wait({ !busy && active == b }, "close Tab A: " + notice.stringValue, attempts: 450)
    try expect(code(try await call(a, edit, "inspect")) == "transport_error" && state?.revision == 0,
               "Closed Tab A answered or Tab B changed")

    // Leave the actual Contract consent dialog open for the host snapshot.
    Task { _ = try? await consent(b, docB) }
    try await checkPrompt(docB)
  }
}
