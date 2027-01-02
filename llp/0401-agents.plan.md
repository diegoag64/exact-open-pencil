# LLP 0401: Connect chat, providers and coding agents

**Type:** Plan
**Status:** Active
**Governs:** `engine/agents.mjs`, `engine/agent-process.mjs`, `engine/agent-edits.mjs`, `engine/agent-host.mjs`, `engine/redact.mjs`, `app/modules/workspace/web/chat.mjs`, `app/modules/workspace/macos/NativeAgent.swift`, `app/modules/workspace/macos/AgentChat.swift`, `tools/agents.py`, `tools/agents/`, `tools/native/AgentWitness.swift`
**Source:** `packages/core/src/ai`, `src/app/ai/agents/process.ts`, `src/app/ai/transports`, `src/app/ai/skills`, `packages/harness/src`, `desktop/src/agents`, `desktop/src/host`, `tests/e2e/chat`, `packages/harness/tests`, `tests/e2e/native/agents.spec.ts`
**Related:** LLP 0400, LLP 0201

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0401/agents` | Provider responses can propose and commit scoped edits once with revocable permissions. (Step 3) | — | unmeasured |

## Implementation

1. Map model selection, onboarding, credentials, provider settings, streaming messages, attachments, generation, previews, context and review. Separate API, ACP and Harness sessions. Keep independently configured providers, agent skills and tool permissions compatible. Omit the OpenPencil Cloud provider, credits and hosted generation until 0403.
2. Port local process lifecycle, bounded output, cancellation, project trust, nested agents and reconnect. Use provider doubles for ordinary checks. Keep secrets in the OS store and redact logs. No paid calls or real account writes in default tests.

## Verification

3. Replay a streamed response with two tool calls, cancel between them, retry and undo. Compare preview, committed changes and conversation state. Revoke authorization, crash the companion, rotate credentials and switch files mid-stream. Require zero leaked secrets or writes to the wrong file.

**Step 10.** Kill an offline child process while AppKit displays its move preview. Require a failed reply, discarded preview and unchanged documents. Regenerate explicitly, verify a new process commits once and undo the reply. Stop a third live child.

**Step 11.** Kill the offline process after a committed move and a second preview. Undo and redo the failed reply's first move. With another document active, regenerate on the original host and check the rollback before the new child commits. Return to the owner and undo the replacement once.

**Step 12.** After the same partial failure, edit the card's X field in AppKit. Regenerate while the manual edit is newest. Check the replacement preview against that revision, undo the replacement and walk both directions through all three edits.

**Step 13.** Edit X while Regenerate shows a replacement move. Check that the preview vanishes, a late commit is refused as stale and document Undo reaches the manual edit. Preserve out-of-order commits within one reply.

**Step 14.** Regenerate after the stale refusal. Reuse the refused call ID, preview on the manual edit and deliver the fresh commit twice. Require one move, Undo reply back to X 96 and the earlier refusal still visible.

**Step 15.** Stop a fresh retry at its preview. Regenerate with the same call ID and a different destination. Deliver the stopped commit while the new preview is visible. Require the same revision and manual edit until the live turn commits once. Undo reply must restore X 96 and leave the stopped call discarded.

**Step 16.** Stop one retry and revoke access during the next preview. Deliver both commits on their original requests after revocation. Check the manual edit and revision after each delivery, the discarded and refused calls, the cleared overlay and document Undo.

**Step 17.** Rotate the synthetic credential while the retry preview is visible. Stop and regenerate with the new credential and the same call ID. Deliver the stopped commit during the replacement preview. Check both values are redacted, the manual edit survives late delivery and duplicate live commits produce one undoable move.

**Step 18.** Stop while the offline credential lookup is pending. Regenerate on the same port and return the stopped lookup's value before resolving its replacement. Require an abort for the stopped request, exactly one stream with the replacement ID and value, and one undoable move over the manual edit.

**Step 19.** Fail the live offline credential lookup before stream open. Deliver a late success on the failed ID and wait for its receipt. Require Failed with Regenerate available, zero new streams or children and no document change. Regenerate on a fresh ID and undo the one move produced by duplicate commits.

**Step 20.** Regenerate after a failed lookup. While the new request waits on the same port, deliver the failed ID's late success. Check its receipt before answering the new request. Only the fresh ID and value may open a stream. Undo reply must preserve the failure and the manual move.

**Step 21.** Revoke access before the replacement lookup answers. Require an abort for that ID and acknowledge its late success. Keep both Failed and Revoked visible with zero opens or new children. Document Undo must restore the position before the manual move.

**Step 22.** Switch documents while the replacement lookup waits. Answer it with the other tab active, inspect the owner's speculative preview, then switch away for duplicate commit delivery. Check both histories through Undo reply and exercise the other tab's Redo and the owner's document Undo.

**Step 23.** Cancel close, then discard the document awaiting the replacement lookup. Abort that request before disconnecting the companion. Start another document's retry with the same local request number and deliver the old answer. Check zero opens, stop the new retry and exercise its Undo and the surviving tab's Redo independently.

**Step 24.** Cancel close during a replacement preview, then discard its owner. Abort the open request before companion close. Deliver its held commit while another document previews a move with the same local request and call IDs. Commit the live move twice, undo the reply once and check the surviving tab's Redo and the new document's Undo independently.

**Step 25.** Commit the replacement's first move and cancel close while its second call previews. Discard the owner, check the stream abort and deliver the second commit while another tab previews a move with the same request and call IDs. Check the live move through duplicate delivery, Undo reply and document Undo. Redo the stopped tab's manual move independently.

**Step 26.** Keep the owner open and stop the replacement while its second move previews. Deliver the held commit after the abort. Check that Undo reply reverses the first move once and document Undo reverses the preceding manual move.

**Step 27.** Choose Regenerate before Undo reply on the stopped replacement. Check the first move rolls back once before the fresh lookup resolves. Reuse the second call ID at a different destination, deliver the stopped commit during that preview and commit the fresh move twice. Undo the fresh reply and the manual move separately.

**Step 28.** Edit X after Stop. Check that Undo reply disappears and Regenerate preserves both the edit and the stopped reply's first move. Deliver the old second commit during the new preview. Send the fresh commit twice, undo that reply once and use document Undo for each of the three older moves.

**Step 29.** From X 40 after Step 28, redo all four moves with document Redo. Track each reply's calls and the Undo reply control after each move. Use Undo reply once it returns and check that the newer manual edit survives.

**Step 30.** At X 216 after Step 29, move the card manually to X 288. Check that this clears Redo. Undo and redo the new edit, checking the history step IDs and the regenerated reply's Undone state.

**Step 31.** Choose Regenerate again at X 288. Hold the lookup open, then preview X 400 using the previous call ID. Check that the manual edit survives both waits. Deliver the commit twice, undo the new reply and check the manual step ID again.

**Step 32.** Use document Redo to restore X 400. Check that only the newest reply regains Undo reply even though its call ID matches the X 340 call. Undo that reply again and verify the original X 288 step survives.

**Step 33.** Redo X 400 again and enter X 448 in the inspector. Keep the X 400 call Committed and refuse Undo reply while the manual step is newest. Use document Undo to recover X 400, then Undo reply to recover X 288. Check that both steps survive in Redo order.

**Step 34.** Offer Restore reply at X 288 when the latest reply owns every required Redo step in order. Restore X 400 through chat and X 448 through document Redo. Undo both again, replace the branch with X 320 and refuse a queued Restore. After undoing X 320, reserve its Move for document Redo.

**Step 35.** After moving the card manually to X 96, commit two moves in one reply. Undo the second move through document history. Show the partial count and both reply actions. Restore just the second move, undo both through chat, then redo one through the document and undo only the remaining reply edit. Check the manual step independently.

**Step 36.** From Step 35's partial Undo, replace the second move by entering X 320. Keep the partial count, hide both reply actions and refuse both queued requests. Undo the manual edit and require only Undo reply to return. Undo the first move through chat and verify both surviving step IDs through document Redo.

**Step 38.** Stop Step 37's regenerated request during credential lookup. Require an abort for that request and a receipt for the late answer at revision 8. Keep X 96 and both Redo steps until document Redo restores the first reply move at X 180 and the manual replacement at X 320.

**Step 39.** Regenerate again before the stopped lookup answers. Deliver the old value while the fresh lookup waits. Require the stopped ID's receipt, the manual Undo step and both Redo IDs through preview. Only the fresh ID and value may open a stream. Commit X 340 twice with the reused call ID, require one new step and undo the reply to X 96.

**Step 40.** Stop Step 39's fresh stream with the X 340 preview visible. Wait for its abort before delivering the held commit. Require a discarded call, a clear canvas overlay and the same stopped transcript at revision 8. Use document Redo twice to restore X 180 then X 320 with their original step IDs.

**Step 41.** After Step 40's abort, use document Redo once before delivering the held commit. Require its receipt at revision 9 to preserve X 180, one of two changes undone and the original replacement step in Redo. Redo that step to X 320 and check that Redo is empty.

**Step 42.** Use both document Redos before releasing the stopped request's X 340 commit. Require a revision 10 receipt with X 320, one of two changes undone and Redo empty. Undo the manual replacement to X 180 and verify that its original step ID is next in Redo.

**Step 43.** Hold the stopped commit through both document Redos and Undo of the manual replacement. Require its receipt at revision 11 with X 180 and the original replacement ID next in Redo. Redo that move to X 320 at revision 12 and verify one of two changes undone and empty Redo.

**Step 44.** Undo the first reply move as well before delivering the stopped commit. Require a revision 12 receipt at X 96 with both calls undone and the original first and replacement IDs next in Redo order. Redo to X 180 then X 320 with one of two changes undone and Redo empty after the second move.

**Step 45.** Undo the initial manual move too. Deliver the held X 340 commit at X 40 and require its revision 13 receipt. Check the original manual, first reply and replacement IDs before and after delivery. Redo to X 96, 180 and 320 in order. Require both calls undone at X 96, one of two undone at X 180 and X 320, and empty Redo at the end.

**Step 46.** Undo card creation before releasing the stopped X 340 commit. Require a revision 14 receipt with no card, selection or Undo. Check all four original Redo IDs across delivery. Restore the same card at X 40 and replay X 96, 180 and 320. Require both calls undone through X 96, one of two undone thereafter and empty Redo at revision 18.

**Step 47.** Redo card creation before releasing the stopped X 340 commit. Require a revision 15 receipt and the original unselected card at X 40 across delivery. Keep the creation ID on Undo and the three original move IDs in order through Redo to X 96, 180 and 320. Keep the second reply move out of history.

**Step 48.** Reselect the recreated card and move it to X 224 before the stopped X 340 commit arrives. Require a revision 16 receipt, the new move on Undo and empty Redo. Undo to X 40 and redo only the new move. Keep both earlier calls undone and the stopped move discarded.

**Step 49.** Undo the recreated card's new X 224 move before releasing the stopped X 340 commit. Require a revision 17 receipt, the selected card at X 40, the original creation ID on Undo and the new move ID on Redo. Redo to X 224 and require empty Redo with both earlier calls undone and the retry discarded.

**Step 50.** Undo and restore an earlier retained reply by ID after a text-only follow-up. Show the action on its owning reply in the browser and identify it by number in AppKit. Check both history boundaries independently, including two different replies at the same time. Reject expired IDs, covered edits and requests during streaming, saves or revocation.

**Step 51.** Include undone and restored moves in the next companion prompt. Use OpenPencil's context formatter and keep the user-facing prompt intact. Check partial Undo, changes during a response, retries and document isolation. Restore the earlier reply and commit a follow-up move against its restored position.

**Step 52.** Edit and resend the latest request. Keep the user message ID, replace its reply and roll back only moves at the Undo boundary. Rebuild the provider note from earlier messages. Check cancellation, an independent draft, a blocked rollback and retries.

**Step 53.** Preview and commit a scoped width and height change on an empty card. Preserve the current position, deduplicate the commit and refuse a move-only grant. Check reply Undo and Restore with a manual move on top.

**Step 54.** Accept width or height alone. Resolve the other dimension from the current card. Check two calls in one reply, duplicate delivery, a stale preview after a manual resize and grouped Undo and Restore.

**Step 55.** Accept X or Y alone. Read the other coordinate in the layer's parent space. Check the nested preview on the canvas, an earlier commit in the same reply, duplicate delivery, a stale proposal after a manual move and grouped Undo and Restore.

**Step 56.** Move and resize an editable card in one scoped `update_node`. Resolve omitted fields at commit. Refuse the entire change for invalid fields, read-only definitions and move-only grants. Check one history entry through duplicate delivery, Undo and Restore.

**Step 57.** Change a card's opacity in one scoped `update_node`. Preview without committing, then check one history entry through duplicate delivery, Undo and Restore. Refuse invalid values, read-only definitions and insufficient grants without changing the document. An intervening manual edit makes the proposal stale.

## Proof

[Evidence](../evidence/0401.md) maps the pinned sources and records the Step 1 settings checks: saved model, tool and skill settings read as the pinned app reads them, API, ACP and Harness sessions are described separately, and Cloud sessions are refused. No UI consumes the module, and onboarding, credential storage, streaming, attachments, generation, previews, context and review are mapped but not ported. The `0401/agents` claim remains unmeasured.

[Step 2 evidence](../evidence/0401.md#step-2-process-lifecycle) verifies ACP and Harness startup, bounded JSONL, cancellation, exit handling, and diagnostic redaction over provider doubles consuming `describeSession`. No native launcher, credential store, or chat UI is wired.

[Workspace gate evidence](../evidence/0401.md#step-2-host-workspace-gate) verifies that ACP needs an app-owned workspace from the host and cannot select a different one on launch or at session open. Harness receives no project directory. The probe uses launcher doubles; real companions are not enabled.

[Nested agents and reconnect evidence](../evidence/0401.md#nested-agents-and-reconnect) verifies turn-scoped ACP attribution and transcripts, caller-driven process replacement, ACP session resume refusals, and Harness session recreation over launcher doubles. No native agent or chat UI is wired.

[Step 5 evidence](../evidence/0401.md#step-5-scoped-edit-replay) exercises Step 3 at the engine boundary with scripted streams and real document sessions. The probe compares speculative previews, document edits, Core undo state and reply outcomes through Stop, explicit regeneration, grant revocation, companion failure, credential rotation and document switching.

[Step 6 evidence](../evidence/0401.md#step-6-web-workspace-host-wiring) connects the replay boundary to the web workspace's document worker. A provider on a message port receives the turn and its credential, commits refresh the canvas, and Stop, revocation, undo, regeneration and tab close act on the owning document. The provider is a double and no chat UI calls these controls.

[Step 7 evidence](../evidence/0401.md#step-7-web-chat-panel) covers the per-document composer, last eight turns, move preview and reply controls over `attachAgentPort` and `agentControl`. The headless Chromium and WebKit probe uses an offline port double.

[Step 8 evidence](../evidence/0401.md#step-8-native-host-replay) covers an offline companion double attached to a single AppKit document. Background replay checks preview state, parked commits, Stop, regeneration, undo, failure, rotation, revocation and tab closure. Removing the refresh leaves the parked document stale.

[Step 9 evidence](../evidence/0401.md#step-9-native-chat-and-move-preview) covers the AppKit composer, transcript, move overlay and reply controls with the offline companion double. Drafts belong to the attached document. The active pane draws the proposal until it becomes stale or the turn ends.

[Step 10 evidence](../evidence/0401.md#step-10-offline-process-exit-and-reconnect) replaces the simulated exit with SIGKILL in a separate AppKit trial. The native host starts an offline process on demand. Regenerate preserves the failed turn and retries in a fresh child. The witness checks preview pixels, duplicate output, reply undo and Stop.

[Step 11 evidence](../evidence/0401.md#step-11-process-exit-after-a-commit) covers the failed reply's surviving move, discarded second preview and Undo/Redo. Regeneration on the parked host rolls back the first move before a fresh child commits. A control that skips this rollback fails at the parked preview.

[Step 12 evidence](../evidence/0401.md#step-12-regeneration-after-a-manual-edit) shows the new child previewing over X 72 and Undo reply restoring X 72. The earlier witness accepted a control that reapplied the failed move over the edit. The new witness rejects it at revision 11.

[Step 13 evidence](../evidence/0401.md#step-13-edit-during-a-replacement-preview) records the overwrite when commit used the latest revision. The call now keeps its preview's base revision across manual edits. The offline trials check stale refusal, the card at X 96 and the undo boundary.

[Step 14 evidence](../evidence/0401.md#step-14-regenerate-after-a-stale-refusal) covers the fresh turn in the engine, both browsers and background AppKit. The earlier probes stopped at document history after the refusal.

[Step 15 evidence](../evidence/0401.md#step-15-stop-a-retry-during-preview) covers late delivery across two retries on one provider port. The host probe distinguishes the stopped X 30 move from the live X 50 move. The workspaces use X 240 for the stopped move.

[Step 16 evidence](../evidence/0401.md#step-16-revoke-during-the-next-retry-preview) traces the two commits through the same host port after revocation. The earlier retry stays discarded and the next call records the revoked refusal.

[Step 17 evidence](../evidence/0401.md#step-17-rotate-during-a-retry-preview) covers the credential revision at Regenerate, the stopped request's late commit and the redacted replacement reply.

[Step 18 evidence](../evidence/0401.md#step-18-stop-during-credential-lookup) covers the stopped lookup's late result, stream identity, replacement preview and Undo reply. Both premature-open controls passed the Step 17 host suite and failed the new case.

[Step 19 evidence](../evidence/0401.md#step-19-failure-before-stream-open) extends the stopped lookup trial to a live failure. Three controls escaped Step 18 and failed the new host case. Chromium, WebKit and background AppKit showed Failed through late delivery and restored X 96 on Undo reply. Exact host checks passed. Hostless verification and ownership diagnostics matched the base.

[Step 20 evidence](../evidence/0401.md#step-20-late-success-during-the-replacement-lookup) covers the interval between Regenerate and the fresh answer. Four controls passed Step 19 and failed the new host case.

[Step 21 evidence](../evidence/0401.md#step-21-revoke-during-the-replacement-lookup) extends revocation coverage to the wait before open. The host caught four mutations that passed Step 20. Chromium, WebKit and background AppKit showed the revoked retry at X 96 and document Undo at X 40. Exact host checks passed. Hostless verification and ownership diagnostics matched the base.

[Step 22 evidence](../evidence/0401.md#step-22-switch-documents-during-the-replacement-lookup) covers the wait before the earlier mid-stream switch. Sharing either host registry or clearing the visible tab's redo escaped Step 21 and failed the new probes. Chromium, WebKit and background AppKit show the owner at X 96, preview and commit at X 340 and Undo reply at X 96. The other card stays at X 40 until Redo. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 23 evidence](../evidence/0401.md#step-23-close-during-the-replacement-lookup) records the missing AppKit abort before companion close and the synchronous fix. The host catches missing and misnumbered aborts. Chromium, WebKit and background AppKit show the new retry waiting at X 96 after late delivery, with zero opens. Undo there restores X 40 and the surviving document's Redo restores X 96. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 24 evidence](../evidence/0401.md#step-24-discard-during-the-replacement-preview) records how AppKit lost the request number on credential resolution. It now aborts an open stream before companion close. Misrouting the held commit or aborting the wrong request fails the new probes. Chromium, WebKit and background AppKit show X 340 still previewing after late delivery, a single commit and Undo reply to X 96. The stopped tab's Redo and the live tab's Undo remain independent. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 25 evidence](../evidence/0401.md#step-25-discard-during-the-second-preview) extends the discard trial past a committed move to X 180. The host catches a misnumbered abort and a misrouted second commit that escaped Step 24. The live retry keeps its X 340 preview, commits once and undoes to X 96.

[Step 26 evidence](../evidence/0401.md#step-26-stop-during-the-second-preview) covers the stopped reply that survives in the open tab. Chromium, WebKit and background AppKit keep X 180 after late delivery, then restore X 96 and X 40 in order. The new probes catch lost undo history, a false Completed status and a late write. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 27 evidence](../evidence/0401.md#step-27-regenerate-before-undo-reply) shows Regenerate rolling back X 180 to X 96 before the lookup resolves. Chromium, WebKit and background AppKit retain the X 340 preview after the old X 240 commit arrives. Duplicate commits produce one move, then the two undo controls restore X 96 and X 40. Skipping rollback, misrouting the late event and undoing too far all fail the new host check. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 28 evidence](../evidence/0401.md#step-28-manual-move-between-stop-and-regenerate) shows the newer manual edit blocking Step 27's rollback. Chromium, WebKit and background AppKit retain X 216 and the X 340 preview after late delivery. Undo reply restores X 216 and document Undo reaches X 180, 96 and 40. The new host case catches forced rollback, misrouted delivery and an extra Undo. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 29 evidence](../evidence/0401.md#step-29-redo-after-a-manual-move-and-regenerate) extends Step 28 past X 40. Chromium, WebKit and background AppKit redo X 96, 180, 216 and 340. Undo reply returns only at X 340 and restores X 216. The host catches stale call state, lost ownership and refused Undo after Redo. Exact host checks passed with the same hostless and ownership findings as the base.

[Step 30 evidence](../evidence/0401.md#step-30-manual-move-after-undo-reply) shows the manual edit clearing Redo in Chromium, WebKit and background AppKit. Undo restores X 216 and Redo restores X 288 with the regenerated call still Undone. The host catches four faults, including loss of the preceding move despite a correct X value. Exact host checks passed. Hostless verification and ownership diagnostics matched the base.

[Step 31 evidence](../evidence/0401.md#step-31-regenerate-after-manual-redo) extends the manual branch through a second Regenerate. Chromium, WebKit and background AppKit retain X 288 through lookup and preview, commit X 400 once and restore X 288 with Undo reply. The new host checks caught five faults that passed Step 30. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 32 evidence](../evidence/0401.md#step-32-redo-the-newest-reply) shows document Redo restoring X 400 and Undo reply returning to X 288 in Chromium, WebKit and background AppKit. The X 340 call stayed Undone. The host caught six faults, including a substituted manual step ID. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 33 evidence](../evidence/0401.md#step-33-manual-move-over-a-redone-reply) shows the X 400 call staying Committed under a manual move to X 448. Chromium, WebKit and background AppKit hide Undo reply until document Undo restores X 400. Undo reply then restores X 288. The host refused a stale request and verified both Redo step IDs. Seven faults escaped Step 32 and failed Step 33. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 34 evidence](../evidence/0401.md#step-34-restore-reply) covers the new chat action, the step IDs and attachment checks at dispatch, and stale refusal after replacing the branch. The Step 33 host lacked Restore. The new host and replay checks caught nine injected faults.

[Step 35 evidence](../evidence/0401.md#step-35-partially-undo-a-two-move-reply) shows the missing partial count alongside both actions at X 180 in Chromium, WebKit and background AppKit. Restore reached X 240 and Undo reply preserved the manual move to X 96. The host checks the original step IDs. Five injected faults passed Step 34 and failed the new case. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 36 evidence](../evidence/0401.md#step-36-replace-the-undone-second-move) confirms the existing behavior on Chromium, WebKit and background AppKit. At X 320 the partial count survived and neither queued action changed history. Document Undo returned only Undo reply. The new host case caught five injected faults that passed Step 35. Hostless verification and ownership findings matched the base.

[Step 37 evidence](../evidence/0401.md#step-37-regenerate-after-undoing-the-manual-replacement) extends Step 36 at X 180. Regenerate rolls back the first move before lookup. Preview keeps both Redo steps, the X 340 commit clears them and Undo reply returns to X 96. Five injected faults escaped Step 36 and failed the new host case. Chromium, WebKit, background AppKit and Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 38 evidence](../evidence/0401.md#step-38-stop-the-regenerated-lookup) shows Stop aborting the regenerated lookup at revision 8. Chromium, WebKit and background AppKit acknowledged the late answer and kept X 96. Document Redo restored X 180 then X 320 with the same history IDs in the host replay. Six injected faults passed Step 37 and failed Step 38. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 39 evidence](../evidence/0401.md#step-39-regenerate-before-the-stopped-lookup-answers) covers a fresh lookup waiting for its own answer. The stopped lookup's late answer left both Redo IDs intact through preview. The fresh stream committed X 340 once and Undo reply restored X 96. Six injected faults passed Step 38 and failed Step 39. Headless Chromium, WebKit, background AppKit and Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 40 evidence](../evidence/0401.md#step-40-stop-the-fresh-preview) shows the X 340 overlay clearing on Stop. The late commit left the card at X 96 and revision 8 in headless Chromium, WebKit and background AppKit. Document Redo restored X 180 then X 320. The host verified the original IDs and caught seven injected faults that passed Step 39. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 41 evidence](../evidence/0401.md#step-41-deliver-the-held-commit-between-redos) covers the late commit between document Redos. The pinned replay kept the original manual step next. Chromium, WebKit and background AppKit acknowledged the commit at revision 9 with X 180 and one of two changes undone. The host verified the original replacement ID through Redo to X 320 and caught six faults that passed Step 40. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 42 evidence](../evidence/0401.md#step-42-deliver-the-held-commit-after-both-redos) extends delivery from revisions 8 and 9 to revision 10. Chromium, WebKit and background AppKit kept X 320, one of two changes undone and Redo empty. Captures matched across delivery. Undo restored X 180. The host verified the original Redo ID against pinned behavior and caught seven faults that passed Step 41. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 43 evidence](../evidence/0401.md#step-43-deliver-the-held-commit-after-manual-undo) extends delivery to revision 11 after manual Undo. Chromium, WebKit and background AppKit kept X 180 with matching captures across delivery. Redo restored X 320 with one of two changes undone and empty Redo. The host verified the original replacement ID and caught eight faults that passed Step 42. Chromium rejected a revision 10 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 44 evidence](../evidence/0401.md#step-44-deliver-the-held-commit-after-two-undos) extends delivery through a second Undo. Headless Chromium, WebKit and background AppKit acknowledged the commit at revision 12 with identical captures at X 96 across delivery. The host checked both original IDs through Redo to X 180 and X 320. Twelve injected faults passed Step 43 and failed Step 44. Chromium rejected a revision 11 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 45 evidence](../evidence/0401.md#step-45-deliver-the-held-commit-at-the-initial-position) covers delivery after undoing the initial manual move. Headless Chromium, WebKit and background AppKit acknowledged the commit at revision 13 with identical captures across delivery at X 40. The host checked the three original moves through Redo to X 96, 180 and 320. Eighteen injected faults passed Step 44 and failed Step 45. Chromium rejected a revision 12 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 46 evidence](../evidence/0401.md#step-46-deliver-the-held-commit-after-undoing-card-creation) extends Step 45 past X 40 to an absent card. Headless Chromium, WebKit and background AppKit acknowledged delivery at revision 14 with identical captures across delivery. Redo restored the unselected card and all three moves in the original order. The host caught 28 faults that passed Step 45. Chromium rejected a revision 13 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 47 evidence](../evidence/0401.md#step-47-deliver-the-held-commit-after-redoing-card-creation) covers delivery after the card ID becomes valid again at revision 15. Headless Chromium, WebKit and background AppKit kept the unselected card at X 40 with identical captures across delivery. The host kept the original creation ID on Undo and all three move IDs through Redo. It caught 24 faults that passed Step 46. Chromium rejected a revision 14 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 48 evidence](../evidence/0401.md#step-48-edit-the-recreated-card-before-delivery) covers replacing all three pending moves with a new inspector edit. Chromium, WebKit and background AppKit kept identical captures across delivery at X 224. Only that move returned after Undo to X 40. The host caught 13 faults that passed Step 47. Chromium rejected a revision 15 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 49 evidence](../evidence/0401.md#step-49-deliver-after-undoing-the-new-move) covers the new move as the only Redo. Chromium, WebKit and background AppKit kept identical captures of the selected card at X 40 across delivery. Redo restored X 224 and exhausted the stack. The host caught 13 faults that passed Step 48. Chromium rejected a revision 16 receipt. Exact host checks passed. Hostless verification and ownership findings matched the base.

[Step 50 evidence](../evidence/0401.md#step-50-undo-and-restore-earlier-replies) covers two editable replies followed by a text-only reply. Chromium, WebKit and AppKit undid both moves and restored them in order. The host refused stale and evicted IDs, intervening manual edits, a different page, saving, streaming and revoked access. The pinned replay passed 14 assertions. Hostless verification and ownership findings matched the base.

[Step 51 evidence](../evidence/0401.md#step-51-report-document-changes-to-the-companion) covers Undo and Restore context on subsequent prompts. Chromium, WebKit and the offline AppKit child received the Undo once and the Restore before committing X 224. Undo reply returned to X 180. The host checked failed and stopped streams, regenerated prompts, repeated IDs and document isolation. Hostless verification and ownership findings matched the base.

[Step 52 evidence](../evidence/0401.md#step-52-edit-and-resend-the-latest-request) covers replacing the latest prompt and rebuilding its Undo note. The host refused stale reply IDs, blank edits, another page and requests during a save, a stream or revoked access. Undo after a replacement over a manual move restored X 96.

[Step 53 evidence](../evidence/0401.md#step-53-resize-a-card) covers preview and one resize through two deliveries. A manual move blocks reply Undo until document Undo removes it. Restore returns the size and leaves the manual move available to Redo.

[Step 54 evidence](../evidence/0401.md#step-54-change-one-dimension) covers a width change followed by a height change. A pending call picks up the other dimension from an earlier commit in the reply. A manual resize invalidates the proposal.

[Step 55 evidence](../evidence/0401.md#step-55-move-one-axis) follows a nested frame from (10, 30) to (20, 40) in two calls. Preview bounds include the parent offset. Reply Undo and Restore cover both moves.

[Step 56 evidence](../evidence/0401.md#step-56-move-and-resize-a-card) follows one call from (40, 40) at 120 × 80 to (96, 120) at 200 × 60. Undo and Restore each change all four fields in one revision.

[Step 57 evidence](../evidence/0401.md#step-57-change-a-cards-opacity) follows an opacity-only call through preview, duplicate delivery, reply Undo and Restore.

Next, compare a scoped visibility change with pinned `update_node`, including how a hidden card is previewed and restored. Real-companion and credential-store acceptance and prerequisites LLP 0400 and LLP 0201 remain open. The `0401/agents` property remains unmeasured.
