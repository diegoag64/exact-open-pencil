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
    let first = try result(await call(a, edit, "create", rectangle), "create")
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

    guard let initial = tabs[a]?.state, let other = state, let rect = first["created"] as? String else {
      throw Failure("Missing initial workspace projection")
    }
    func projection(_ id: String) -> Snapshot? {
      active == id ? state : tabs[id]?.state
    }
    func unchangedOther() throws {
      let current = projection(b)
      try expect(current?.doc == other.doc && current?.incarnation == other.incarnation &&
                 current?.page == other.page && current?.revision == 0 && current?.nodes == other.nodes &&
                 current?.rows.isEmpty == true && current?.selection == other.selection && current?.dirty == other.dirty &&
                 current?.undo == other.undo && current?.redo == other.redo, "Broader edits changed Tab B")
    }
    var revision = 1
    func commit(_ tool: String, _ input: [String: Any] = [:]) async throws -> (Snapshot, [String: Any]) {
      let reply = try result(await call(a, edit, tool, input), tool)
      revision += 1
      try expect(reply["revision"] as? Int == revision && reply["docId"] as? String == initial.doc &&
                 reply["incarnation"] as? String == initial.incarnation, tool + " returned the wrong document or revision")
      try await wait({ !busy && projection(a)?.revision == revision }, "workspace refresh after " + tool)
      try unchangedOther()
      guard let next = projection(a) else { throw Failure("Missing workspace Tab A") }
      try expect(next.doc == initial.doc && next.incarnation == initial.incarnation &&
                 next.page == initial.page, tool + " changed the workspace document or page")
      return (next, reply)
    }
    func createdID(_ reply: [String: Any]) throws -> String {
      guard let id = reply["created"] as? String else { throw Failure("Missing created layer ID") }
      return id
    }
    func checkRoots(_ snapshot: Snapshot, _ roots: [String]) throws {
      try expect(snapshot.rows.map(\.id) == roots && snapshot.rows.allSatisfy { $0.parentId == initial.page },
                 "Wrong top-level layer order or parent at revision \(snapshot.revision)")
    }
    func checkBox(_ row: Layer?, _ id: String, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) throws {
      try expect(row?.id == id && row?.x == x && row?.y == y && row?.width == w && row?.height == h,
                 "Wrong geometry for \(id)")
    }
    let (framed, frameReply) = try await commit("create", [
      "name": "Automation frame", "shape": "FRAME", "x": 8, "y": 12, "width": 300, "height": 240])
    let frame = try createdID(frameReply)
    try checkRoots(framed, [rect, frame])
    try expect(framed.rows.last?.frame == true, "Typed frame is missing from the projection")
    try checkBox(framed.rows.last, frame, 8, 12, 300, 240)
    let (resized, _) = try await commit("resize", ["id": rect, "x": 29, "y": 37, "width": 102, "height": 70])
    try checkRoots(resized, [rect, frame])
    try checkBox(resized.rows.first, rect, 29, 37, 102, 70)
    let (duplicated, copyReply) = try await commit("duplicate", ["id": rect, "x": 360, "y": 85])
    let copy = try createdID(copyReply)
    try checkRoots(duplicated, [rect, frame, copy])
    try checkBox(duplicated.rows.last, copy, 360, 85, 102, 70)
    let (before, childReply) = try await commit("create", [
      "name": "Automation child", "parentId": frame, "x": 124, "y": 102, "width": 80, "height": 40])
    let child = try createdID(childReply)
    func checkHierarchy(_ snapshot: Snapshot, nested: Bool) throws {
      try checkRoots(snapshot, nested ? [frame, copy] : [rect, frame, copy])
      let container = snapshot.rows.first { $0.id == frame }
      let parts = container?.parts ?? container?.contents ?? []
      try expect(parts.map(\.id) == (nested ? [rect, child] : [child]) && parts.allSatisfy { $0.parentId == frame },
                 "Wrong child order or parent at revision \(snapshot.revision)")
      try checkBox(parts.last, child, 132, 114, 80, 40)
      try checkBox(nested ? parts.first : snapshot.rows.first, rect, 29, 37, 102, 70)
      try checkBox(snapshot.rows.last, copy, 360, 85, 102, 70)
    }
    try checkHierarchy(before, nested: false)
    try await wait({ !busy && !awaitingAutomation(a) }, "settle parked automation")
    activate(a)
    try expect(active == a && state?.revision == before.revision && tabs[b] != nil,
               "Activating Tab A lost the refreshed edit or did not park Tab B")
    try unchangedOther()
    let (reparented, _) = try await commit("reparent", ["id": rect, "parentId": frame, "index": 0])
    try checkHierarchy(reparented, nested: true)
    try expect(code(try await call(a, edit, "reparent", ["id": frame, "parentId": rect])) == "cycle",
               "Cycle was not refused")
    guard let refused = projection(a) else { throw Failure("Missing Tab A after cycle refusal") }
    try expect(refused.revision == reparented.revision && refused.nodes == reparented.nodes &&
               refused.selection == reparented.selection && refused.undo == reparented.undo && refused.redo == reparented.redo,
               "Cycle refusal changed Tab A")
    try checkHierarchy(refused, nested: true)
    try unchangedOther()
    let (undone, _) = try await commit("undo")
    try checkHierarchy(undone, nested: false)
    try expect(undone.undo == before.undo && undone.redo == reparented.undo, "Undo did not restore the history boundary")
    let (redone, _) = try await commit("redo")
    try checkHierarchy(redone, nested: true)
    try await wait({ !busy && !awaitingAutomation(a) }, "settle automation")
    try expect(active == a && redone.dirty, "Refreshed Tab A is not active and dirty")
    print("Step 10 live layer projection passed: reparent 6, undo 7, redo 8; cycle refused; parked Tab B unchanged")
    closeTab()
    try expect(pendingClose?.id == a, "Dirty Tab A did not request close confirmation")
    try await wait({ !busy && active == b }, "close Tab A: " + notice.stringValue, attempts: 750)
    try expect(code(try await call(a, edit, "inspect")) == "transport_error" && state?.revision == 0,
               "Closed Tab A answered or Tab B changed")
    try unchangedOther()

    let file = URL(fileURLWithPath: ProcessInfo.processInfo.environment["WITNESS"]!).appendingPathComponent("draft.fig")
    func openFile() async throws -> (String, [String: String]) {
      let tabs = order
      open(file)
      try await wait({ !busy && !tabs.contains(active) && paths[active] != nil && state?.revision == 0 },
                     "open FIG: " + notice.stringValue, attempts: 750)
      try expect(state?.rows.map(\.name) == ["Draft witness"], "Opened FIG has the wrong layers")
      return (active, try await discover(active))
    }
    func grantEdit(_ tab: String, _ doc: [String: String]) async throws -> String {
      async let grant = consent(tab, doc)
      try await checkPrompt(doc)
      answer("edit")
      return try credential(await grant, access: "edit")
    }
    let (c, docC) = try await openFile()
    let stale = try await grantEdit(c, docC)
    _ = try result(await call(c, stale, "create", rectangle), "create before close")
    try await wait({ !busy && state?.revision == 1 && !awaitingAutomation(c) }, "refresh before close")
    closeTab(prompt: { _ in })
    try expect(pendingClose?.id == c, "Edited FIG did not request close confirmation")
    resolveClose("discard")
    try await wait({ !busy && active == b && !order.contains(c) }, "close FIG: " + notice.stringValue, attempts: 750)
    let (d, docD) = try await openFile()
    try expect(docD["docId"] != docC["docId"] && docD["incarnation"] != docC["incarnation"],
               "Reopen reused the closed document identity")
    guard let reopened = state else { throw Failure("Missing reopened projection") }
    func unchanged() throws {
      try expect(state?.revision == 0 && state?.nodes == reopened.nodes && state?.dirty == reopened.dirty &&
                 state?.undo == reopened.undo, "A refused request changed the reopened document")
    }
    try expect(code(try await call(c, stale, "inspect")) == "transport_error", "Closed tab answered")
    for target in [docC, docC.merging(["tabId": d]) { _, tab in tab }] {
      try expect(await consent(d, target).code == "wrong_session" && automationPrompt.isEmpty,
                 "Old target was accepted after reopen")
    }
    try expect(code(try await call(d, stale, "create", rectangle)) == "invalid_credential",
               "Stale credential was not refused before a fresh grant")
    try unchanged()
    let fresh = try await grantEdit(d, docD)
    let unedited = try result(await call(d, fresh, "inspect"), "inspect reopened")
    try expect(code(try await call(d, stale, "create", rectangle)) == "invalid_credential",
               "stale credential edited the reopened document")
    let after = try result(await call(d, fresh, "inspect"), "inspect reopened")
    try expect(unedited["revision"] as? Int == 0 && NSDictionary(dictionary: after).isEqual(to: unedited),
               "A refused request changed the reopened document")
    try unchanged()
    let accepted = try result(await call(d, fresh, "create", rectangle), "create after reopen")
    try await wait({ !busy && state?.revision == 1 && !awaitingAutomation(d) }, "refresh reopened tab")
    try expect(accepted["revision"] as? Int == 1 &&
               state?.rows.contains { $0.name == rectangle["name"] as? String } == true,
               "Fresh grant did not edit the reopened document")
    print("Step 12 reopen passed: old target wrong_session; stale credential invalid_credential; fresh grant revision 1")

    // Leave the actual Contract consent dialog open for the host snapshot.
    Task { _ = try? await consent(d, docD) }
    try await checkPrompt(docD)
  }
}
