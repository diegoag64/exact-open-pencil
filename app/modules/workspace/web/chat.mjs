// One composer per attached document. Only the active one is mounted.
export function createChatPanel(control) {
  const panel = document.createElement("section");
  panel.className = "chat-panel";
  panel.setAttribute("aria-label", "Chat");
  panel.innerHTML = `
    <style>
      .shell:not(.compact,.home,.tour,.collapsed) .room-controls {grid-column-end:3}
      .chat-panel {border-bottom:1px solid var(--border);margin-bottom:16px;padding-bottom:16px;overflow-wrap:anywhere}
      .chat-panel :is(header,footer,.chat-actions) {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .chat-panel header {justify-content:space-between}
      .chat-panel [role=status] {font-weight:500;color:var(--muted)}
      .chat-panel .transcript {max-height:32vh;overflow:auto;overscroll-behavior:contain}
      .chat-panel article {margin-bottom:12px}
      .chat-panel p {white-space:pre-wrap;margin:6px 0}
      .chat-panel .question {background:var(--field);padding:8px 10px;border-radius:10px;margin-inline-start:12px}
      .chat-panel .call {color:var(--muted);font-size:.95em;margin-block:4px}
      .chat-panel .preview {color:light-dark(#6d28d9,#c4b5fd);font-weight:600}
      .chat-panel textarea {display:block;resize:vertical;width:100%;min-height:4em;max-height:10em;
        margin:10px 0 6px;padding:8px;font:inherit;color:inherit;background:var(--panel);
        border:1px solid var(--border);border-radius:8px;field-sizing:content}
      .chat-panel button {text-align:center;overflow-wrap:anywhere}
      .chat-panel footer {justify-content:space-between}
      .chat-panel .revoke {background:transparent;color:var(--muted);padding-inline:0}
      .chat-panel .revoke:hover {color:var(--error)}
      .chat-panel .send:enabled {background:var(--primary);color:var(--panel);padding-inline:16px}
    </style>
    <header>Chat <span role="status"></span></header>
    <div class="transcript" tabindex="0" role="log" aria-label="Recent replies"></div>
    <div class="chat-actions">
      <button class="undo">Undo reply</button>
      <button class="restore">Restore reply</button>
      <button class="edit">Edit message</button>
      <button class="again">Regenerate</button>
    </div>
    <textarea rows="2" dir="auto" maxlength="65536" aria-label="Message" placeholder="Ask for a change…"></textarea>
    <footer>
      <button class="revoke" title="End agent access for this document until it closes">Revoke access</button>
      <button class="stop">Stop</button>
      <button class="send">Send</button>
    </footer>`;
  const find = selector => panel.querySelector(selector);
  const input = find("textarea"), send = find(".send"), stop = find(".stop");
  const edit = find(".edit"), editor = input.cloneNode();
  editor.setAttribute("aria-label", "Edit message");
  const again = find(".again"), undo = find(".undo"), restore = find(".restore"), revoke = find(".revoke");
  const log = find(".transcript"), status = find("[role=status]");
  let state, shownIntent, blocked, shownPage, editing;

  function setEditing(turn) {
    if (turn) {
      editing = turn.id;
      editor.value = turn.prompt;
      input.replaceWith(editor);
    } else {
      editing = undefined;
      editor.replaceWith(input);
      editor.value = "";
    }
    edit.textContent = editing ? "Cancel" : "Edit message";
    send.textContent = editing ? "Resend" : "Send";
    syncSend();
  }

  function syncSend() {
    const field = editing ? editor : input;
    const last = state.conversation.at(-1);
    const masked = editing && last?.promptRedacted && field.value.includes("[redacted]");
    status.textContent = !state.granted ? "Access revoked" : masked ? "Replace [redacted]" :
      last ? label(last.state) : "Ready";
    send.disabled = blocked || field.disabled || send.hidden || !field.value.trim() || masked ||
      field.value.length > field.maxLength || (editing && last.page !== shownPage);
  }

  function submit() {
    if (send.disabled) return;
    if (editing) {
      if (!control("resend", editor.value.trim(), editing)) return;
    } else {
      if (!control("send", input.value.trim())) return;
      input.value = "";
      input.focus();
    }
    blocked = true;
    syncSend();
  }
  input.oninput = editor.oninput = syncSend;
  input.onkeydown = editor.onkeydown = event => {
    if (editing && event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      edit.click();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat) submit();
  };
  send.onclick = submit;
  edit.onclick = () => {
    setEditing(editing ? null : state.conversation.at(-1));
    again.disabled = Boolean(editing) || blocked || state.conversation.at(-1).page !== shownPage;
    (editing ? editor : input).focus();
  };
  stop.onclick = () => control("stop");
  revoke.onclick = () => control("revoke");
  again.onclick = () => control("regenerate");
  undo.onclick = () => control("undo", undefined, state.undoReplyId);
  restore.onclick = () => control("restore", undefined, state.restoreReplyId);

  function update(snapshot, page, revision, busy) {
    const { conversation, granted, preview } = snapshot;
    const last = conversation.at(-1);
    const streaming = last?.state === "streaming";
    const samePage = page === last?.page;
    const intent = samePage && preview?.revision === revision ? preview.intent : null;
    if (state !== snapshot || shownIntent !== intent || shownPage !== page || blocked !== busy) {
      const follow = log.scrollTop + log.clientHeight >= log.scrollHeight - 2;
      log.replaceChildren(...conversation.map(turn => {
        const item = reply(turn, turn === last ? intent : null);
        if (turn === last || turn.page !== page) return item;
        function action(kind, title) {
          const button = document.createElement("button");
          button.textContent = title;
          button.disabled = busy;
          button.onclick = () => control(kind, undefined, turn.id);
          item.append(button);
        }
        if (turn.id === snapshot.undoReplyId) action("undo", "Undo this reply");
        if (turn.id === snapshot.restoreReplyId) action("restore", "Restore this reply");
        return item;
      }));
      if (follow) log.scrollTop = log.scrollHeight;
      state = snapshot;
      shownIntent = intent;
      shownPage = page;
    }
    input.disabled = editor.disabled = revoke.hidden = !granted;
    if (editing && (!granted || last?.id !== editing)) {
      const focused = editor.matches(":focus") || send.matches(":focus");
      setEditing(null);
      if (focused) input.focus();
    }
    stop.hidden = !streaming;
    send.hidden = streaming || !granted;
    again.hidden = !granted || !last || streaming;
    undo.hidden = again.hidden || !snapshot.canUndo;
    restore.hidden = again.hidden || !snapshot.canRestore;
    edit.hidden = again.hidden;
    edit.disabled = !editing && (busy || !samePage);
    undo.disabled = restore.disabled = busy || !samePage;
    again.disabled = Boolean(editing) || busy || !samePage;
    blocked = busy;
    syncSend();
  }
  return { panel, update };
}

function label(value) {
  return value[0].toUpperCase() + value.slice(1).replaceAll("_", " ");
}

function reply(turn, intent) {
  const item = document.createElement("article");
  function add(text, className) {
    const line = document.createElement("p");
    line.dir = "auto";
    line.className = className;
    line.textContent = text;
    item.append(line);
  }
  add(turn.prompt, "question");
  if (turn.text) add(turn.text, "answer");
  let committed = 0, undone = 0;
  for (const call of turn.calls) {
    if (call.state === "committed") committed++;
    if (call.state === "undone") undone++;
    const reason = call.reason ? " · " + label(call.reason) : "";
    add(label(call.tool) + " · " + label(call.state) + reason, "call");
  }
  if (undone && committed) add(`${undone} of ${undone + committed} changes undone`, "call");
  if (intent?.opacity !== undefined) add(`Preview opacity: ${intent.opacity}`, "preview");
  else if (intent?.kind === "update_node")
    add(`Preview ${intent.width} × ${intent.height} at X ${intent.x}, Y ${intent.y}`, "preview");
  else if (intent?.kind === "resize") add(`Preview ${intent.width} × ${intent.height}`, "preview");
  else if (intent) add("Preview at X " + intent.x + ", Y " + intent.y, "preview");
  if (turn.state !== "completed" && turn.state !== "streaming") add(label(turn.state), "call");
  return item;
}

export function drawAgentPreview(ctx, agent, page, revision, scale) {
  const preview = agent?.preview;
  if (!preview || preview.revision !== revision || agent.conversation.at(-1)?.page !== page.page) return;
  const { id, x, y, opacity } = preview.intent;
  const row = preview.bounds ?? page.rows.find(row => row.id === id);
  if (!row || row.hidden) return;
  ctx.save();
  ctx.translate(preview.bounds?.x ?? x ?? row.x, preview.bounds?.y ?? y ?? row.y);
  if (row.axes) ctx.transform(...row.axes);
  if (opacity === undefined) {
    ctx.fillStyle = "#7c3aed20";
    ctx.fillRect(0, 0, row.width, row.height);
  }
  ctx.strokeStyle = "#7c3aed";
  ctx.lineWidth = 2 / scale;
  ctx.setLineDash([6 / scale, 4 / scale]);
  const inset = opacity === undefined ? 0 : 3 / scale;
  ctx.strokeRect(-inset, -inset, row.width + 2 * inset, row.height + 2 * inset);
  ctx.restore();
}
