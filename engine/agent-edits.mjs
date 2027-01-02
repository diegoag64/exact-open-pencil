import { MAX_LAYOUT_LENGTH } from "@open-pencil/scene-graph/layout";
import { appendUndoneCallsContext } from "agent-context";
import { redactText } from "./redact.mjs";

const stopped = Symbol();
const maxText = 64 * 1024;
const maxCalls = 128;

function untilStop(signal, run) {
  if (signal.aborted) return Promise.resolve(stopped);
  return new Promise((resolve, reject) => {
    const abort = () => resolve(stopped);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve().then(() => signal.aborted ? stopped : run()).then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}

// Use the source tool's minimum and the workspace's rectangle limit.
function validLength(value) {
  return Number.isFinite(value) && value >= 1 && value <= 4096;
}

function validPosition(value) {
  return Number.isFinite(value) && Math.abs(value) <= MAX_LAYOUT_LENGTH;
}

const updateFields = new Set(["kind", "id", "x", "y", "width", "height"]);
const opacityFields = new Set(["kind", "id", "opacity"]);

function editIntent(intent) {
  if (typeof intent?.id !== "string" || !intent.id) return null;
  const { kind, id, x, y, width, height } = intent;
  if (Object.hasOwn(intent, "opacity")) {
    if (kind !== "update_node") return null;
    const { opacity } = intent;
    const value = typeof opacity === "string" && /\S/.test(opacity) ? Number(opacity) : opacity;
    return Number.isFinite(value) && value >= 0 && value <= 1 &&
      Object.keys(intent).every(key => opacityFields.has(key)) ? { kind, id, opacity: value } : null;
  }
  if (kind === "move") {
    if (Number.isFinite(x) && Number.isFinite(y)) return { kind, id, x, y };
    // Single-axis updates use update_node's layoutPosition range.
    const value = x === undefined ? y : x;
    if ((x === undefined || y === undefined) && validPosition(value))
      return { kind, id, x, y };
  }
  if (kind === "resize" || kind === "update_node") {
    const supplied = [width, height].filter(value => value !== undefined);
    if (!supplied.length || !supplied.every(validLength)) return null;
    if (kind === "resize") return { kind, id, width, height };
    const positions = [x, y].filter(value => value !== undefined);
    if (positions.length && positions.every(validPosition) && Object.keys(intent).every(key => updateFields.has(key)))
      return { kind, id, x, y, width, height };
  }
  return null;
}

function sameTarget(left, right) {
  return !left.reason && !right.reason && left.doc === right.doc &&
    left.incarnation === right.incarnation && left.page === right.page;
}

export function createAgentEdits({ view, resolveCredential, openStream, schedule = work => work(), historyLimit = Infinity,
  toolCompleted }) {
  if (!["move", "geometry", "agent", "edit"].includes(view.sync(-1).access)) throw new TypeError("Agent edit attachment required");
  let granted = true;
  let credentialRevision = 0;
  let current;
  const conversation = [];
  const diagnostics = [];
  const secrets = new Set();
  const safeText = text => redactText(text, [...secrets]);

  function remember(history, entry) {
    history.push(entry);
    if (history.length > historyLimit) history.shift();
  }

  function scope(turn, state) {
    if (!granted) return "revoked";
    if (current !== turn || turn.signal.aborted) return "stopped";
    if (!sameTarget(turn.target, state) || turn.target.visit !== state.visit) return "target_changed";
    return null;
  }

  function finish(turn, state, reason) {
    if (current !== turn) return;
    current = undefined;
    turn.state = state;
    for (const call of turn.calls.values()) {
      if (call.state !== "preview") continue;
      call.state = reason ? "refused" : "discarded";
      call.reason = reason;
    }
    turn.controller.abort();
  }

  async function updateCall(turn, event) {
    const { callId } = event;
    if (typeof callId !== "string" || !callId || callId.length > 256) return;
    const prior = turn.calls.get(callId);
    const kind = event.intent?.kind;
    const tool = kind === "resize" || kind === "update_node" ? kind : "move";
    const intent = editIntent(event.intent);
    const signature = JSON.stringify(intent);
    if (prior && (prior.state !== "preview" || prior.tool !== tool)) {
      if (event.type === "commit" && (prior.tool !== tool || signature !== prior.signature)) {
        remember(diagnostics, "call_conflict");
        finish(turn, "failed");
      }
      return;
    }
    if (!prior && turn.calls.size === maxCalls) {
      remember(diagnostics, "call_limit");
      finish(turn, "failed");
      return;
    }
    // Time only the first execution. Previews and replayed IDs do not run a tool.
    const start = Date.now();
    let outcome;
    try {
      outcome = await applyCall(turn, event, prior, tool, intent, signature);
    } catch (cause) {
      outcome = { failed: true, cause };
      throw cause;
    } finally {
      if (toolCompleted && event.type === "commit" && outcome) {
        try { toolCompleted({ tool, ...outcome, durationMs: Math.max(0, Date.now() - start) }); }
        catch { /* Recording cannot change the result of an edit. */ }
      }
    }
  }

  async function applyCall(turn, { callId, type }, prior, tool, intent, signature) {
    let failure;
    // Resolve omitted geometry after computing the retry key. An earlier
    // call in this reply can change the layer between preview and commit.
    const opacity = intent?.opacity !== undefined;
    const resize = !opacity && tool !== "move";
    const position = tool === "move" && intent && view.movePosition(intent.id);
    if (position) {
      const { x = position.x, y = position.y } = intent;
      intent = { ...intent, x, y };
    }
    const card = resize && intent && view.cardBounds(intent.id);
    let bounds;
    if (card) {
      const { x = card.x, y = card.y, width = card.width, height = card.height } = intent;
      if (validLength(width) && validLength(height)) {
        bounds = { x, y, width, height };
        // The session's resize applies the complete box in one history step.
        intent = { kind: "resize", id: intent.id, ...bounds };
      }
    }
    const eligible = opacity ? view.canPreviewOpacity(intent.id) : resize ? !!bounds : !!position;
    const check = resize ? view.checkResize : tool === "move" ? view.checkMove : null;
    const baseRevision = prior?.baseRevision ?? view.sync(-1).revision;
    if (type === "commit" && eligible && check) {
      try { await check(intent); }
      catch (cause) { failure = { failed: true, cause }; }
      // Stop or disconnect during validation cancels the call before execution.
      if (current !== turn) return;
    }
    const call = prior ?? { requestId: crypto.randomUUID(), tool, toolCallId: callId };
    turn.calls.set(callId, call);
    const state = view.sync(-1);
    const reason = scope(turn, state);
    if (reason) {
      call.state = "refused";
      call.reason = reason;
      finish(turn, reason, reason);
      return { failed: true };
    }
    call.signature = signature;
    // A hidden preview can become valid after another call resizes the card.
    if (!intent || failure || (type === "commit" && card && !bounds)) {
      call.state = "refused";
      call.reason = "invalid";
      return failure ?? { failed: true };
    }
    // Bind the call on first delivery. A streamed update cannot renew a stale proposal.
    call.baseRevision = baseRevision;
    if (type === "preview") {
      call.state = "preview";
      call.preview = eligible ? { intent: { ...intent, kind: tool }, revision: call.baseRevision } : null;
      if (bounds) call.preview.bounds = bounds;
      else if (call.preview && tool === "move" && view.nestedMoveBounds) call.preview.bounds = view.nestedMoveBounds(intent);
      return;
    }
    if (resize && !eligible) {
      call.state = "refused";
      call.reason = state.access === "move" ? "forbidden" : "unknown-layer";
      return { failed: true };
    }
    if (opacity) intent = { kind: "opacity", id: intent.id, value: intent.opacity, gesture: call.requestId };
    const before = view.undoStep();
    const result = view.apply(view.request(intent, call.requestId, call.baseRevision, state.visit));
    const after = view.undoStep();
    if (result.reason) {
      call.state = "refused";
      call.reason = result.reason;
    } else if (before !== after) {
      call.state = "committed";
      call.step = after;
      call.undoState = view.trackUndoStep(after);
      turn.edits.push(call);
      // Allow out-of-order commits across this reply's own edits only.
      // Keep the drawn preview tied to the revision it was rendered on.
      for (const pending of turn.calls.values()) {
        if (pending.state === "preview" && pending.baseRevision === state.revision)
          pending.baseRevision = result.revision;
      }
    } else {
      call.state = "unchanged";
    }
    return { failed: call.state === "refused" };
  }

  function historyChanges() {
    const changes = { undone: [], redone: [] };
    for (const turn of conversation) {
      if (turn.replaced) continue;
      for (const call of turn.edits) {
        const undone = callState(call) === "undone";
        if (undone === Boolean(call.reportedUndone)) continue;
        if (undone) changes.undone.push(call);
        else changes.redone.push(call);
      }
    }
    return changes;
  }

  function modelPrompt(turn) {
    // The companion supplies IDs. Keep references on one line and avoid
    // echoing credentials to the next provider.
    function reference({ tool, toolCallId }) {
      const id = /^[\w.:-]+$/.test(toolCallId) ? safeText(toolCallId) : "[redacted]";
      return { tool: tool === "resize" ? "update_node" : tool, toolCallId: id };
    }
    return appendUndoneCallsContext(turn.prompt, {
      undone: turn.report.undone.map(reference),
      redone: turn.report.redone.map(reference),
    });
  }

  function start(prompt, { messageId = crypto.randomUUID(), report } = {}) {
    if (typeof prompt !== "string" || !prompt || prompt.length > maxText) throw new TypeError("Invalid agent prompt");
    if (!granted || current) return Promise.resolve(false);
    const target = view.sync(-1);
    if (target.reason) return Promise.resolve(false);
    const controller = new AbortController();
    const turn = { id: crypto.randomUUID(), messageId, target, controller, signal: controller.signal, state: "streaming",
      calls: new Map(), edits: [], prompt, report: report ?? historyChanges(), text: "" };
    remember(conversation, turn);
    current = turn;
    return run(turn, credentialRevision);
  }

  async function run(turn, revision) {
    let iterator;
    let exhausted = false;
    const { signal } = turn;
    try {
      const credential = await untilStop(signal, () => resolveCredential({ signal }));
      if (credential === stopped || signal.aborted) return false;
      if (typeof credential === "string" && credential) secrets.add(credential);
      const stream = await untilStop(signal, () => openStream({
        credential, credentialRevision: revision, prompt: modelPrompt(turn), signal,
      }));
      if (stream === stopped || signal.aborted) return false;
      iterator = stream[Symbol.asyncIterator]();
      while (current === turn) {
        const next = await untilStop(signal, () => iterator.next());
        if (next === stopped || current !== turn) return false;
        if (next.done) {
          exhausted = true;
          const reason = scope(turn, view.sync(-1));
          // Acknowledge the snapshot sent, even if document Undo ran mid-stream.
          if (!reason) {
            for (const call of turn.report.undone) call.reportedUndone = true;
            for (const call of turn.report.redone) call.reportedUndone = false;
            turn.report.acknowledged = true;
          }
          finish(turn, reason ?? "completed", reason);
          return !reason;
        }
        const event = next.value;
        if (event?.type === "preview" || event?.type === "commit") {
          await schedule(() => current === turn && updateCall(turn, event));
        } else if (event?.type === "text" && typeof event.text === "string") {
          if (turn.text.length + event.text.length > maxText) {
            remember(diagnostics, "text_limit");
            finish(turn, "failed");
          } else {
            turn.text += event.text;
          }
        } else if (event?.type === "diagnostic" && typeof event.text === "string" && event.text.length <= maxText) {
          remember(diagnostics, event.text);
        }
      }
    } catch {
      if (current === turn) {
        remember(diagnostics, "stream_failed");
        finish(turn, "failed");
      }
    } finally {
      if (iterator && !exhausted) Promise.resolve().then(() => iterator.return?.()).catch(() => {});
    }
    return false;
  }

  function callState(call) {
    return call.undoState?.() === "undone" ? "undone" : call.state;
  }

  // The provider stays on its last prompt's page. History belongs to the
  // document, but a reply action is available only on that reply's page.
  function replySteps(turn, shown, state) {
    if (!granted || current || !turn || !sameTarget(turn.target, shown)) return [];
    return turn.edits.filter(call => callState(call) === state).map(call => call.step);
  }

  // An omitted ID targets the latest reply (including Regenerate). Never
  // retarget a delayed action when its reply leaves the bounded transcript.
  function reply(id) {
    return id === undefined ? conversation.at(-1) : conversation.find(turn => turn.id === id);
  }

  function undo(visible = view, id) {
    return view.undoSteps(replySteps(reply(id), visible.sync(-1), "committed"));
  }

  function resend(prompt, id, visible = view) {
    const last = conversation.at(-1);
    if (!granted || current || !last || last.id !== id || typeof prompt !== "string" ||
        !prompt.trim() || prompt.length > maxText || !sameTarget(last.target, visible.sync(-1)) ||
        !sameTarget(last.target, view.sync(-1))) return Promise.resolve(false);
    // A transcript placeholder cannot stand in for text hidden from the UI.
    if (prompt.includes("[redacted]") && safeText(last.prompt) !== last.prompt) return Promise.resolve(false);

    // Undo checks the entire suffix. A newer manual edit stays in place.
    undo(visible, id);
    conversation.pop();
    // OpenPencil stores one reported set per earlier reply. Removing the
    // request that carried it makes the current set due again.
    if (last.report.acknowledged) {
      const reported = new Set([...last.report.undone, ...last.report.redone]);
      for (const turn of conversation) {
        if (turn.edits.some(call => reported.has(call))) {
          for (const call of turn.edits) call.reportedUndone = false;
        }
      }
    }
    // Preserve the request identity but issue a fresh reply ID so a stale
    // Undo or a second queued edit cannot target the replacement.
    return start(prompt.trim(), { messageId: last.messageId });
  }

  return {
    send: prompt => start(prompt),
    resend,
    undo,
    restore(visible = view, id) {
      return view.redoSteps(replySteps(reply(id), visible.sync(-1), "undone"));
    },
    regenerate() {
      if (!granted || current || !conversation.length) return Promise.resolve(false);
      const last = conversation.at(-1);
      undo();
      // A manual edit can block rollback. Keep tracking any surviving reply,
      // but omit a fully reverted reply even if the user undid it earlier.
      last.replaced = last.edits.every(call => callState(call) === "undone");
      return start(last.prompt, { report: last.report });
    },
    stop() {
      if (current) finish(current, "stopped");
    },
    revoke() {
      granted = false;
      if (current && scope(current, view.sync(-1)) === "revoked") finish(current, "revoked", "revoked");
    },
    rotateCredential() {
      credentialRevision++;
    },
    snapshot(visible = view) {
      const live = view.sync(-1);
      const shown = visible === view ? live : visible.sync(-1);
      const preview = current && !scope(current, live) && sameTarget(live, shown)
        ? [...current.calls.values()].findLast(call =>
            call.state === "preview" && call.preview?.revision === live.revision)?.preview
        : null;
      // Only one reply can own each history boundary. They can differ.
      const undoReplyId = conversation.findLast(turn =>
        view.ownsUndoSuffix(replySteps(turn, shown, "committed")))?.id ?? null;
      const restoreReplyId = conversation.findLast(turn =>
        view.ownsRedoPrefix(replySteps(turn, shown, "undone")))?.id ?? null;
      const last = conversation.at(-1);
      return {
        granted,
        undoReplyId, restoreReplyId,
        canUndo: undoReplyId === last?.id,
        canRestore: restoreReplyId === last?.id,
        preview: preview ? structuredClone(preview) : null,
        conversation: conversation.map(turn => {
          const prompt = safeText(turn.prompt);
          return {
            id: turn.id,
            messageId: turn.messageId,
            page: turn.target.page,
            prompt,
            promptRedacted: prompt !== turn.prompt,
            state: turn.state,
            text: turn.state === "streaming" ? "" : safeText(turn.text),
            calls: [...turn.calls.values()].map(call => ({
              tool: call.tool, state: callState(call), ...(call.reason && { reason: call.reason }),
            })),
          };
        }),
        diagnostics: diagnostics.map(safeText),
      };
    },
  };
}
