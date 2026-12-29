import { readEmbedderOrigin, serveEmbedder } from "./embed.mjs";

const origin = readEmbedderOrigin(location.search);
if (window.parent !== window && origin) start(origin);

// Each open stages its own document. The FIG worker answers in submission
// order, including edits made while waiting for a host to keep a save.
function documentWorker() {
  const worker = new Worker("/engine/worker.js", { type: "module", name: "pencil-widget" });
  const pending = [];
  let closed = false;
  function close() {
    closed = true;
    worker.terminate();
    for (const request of pending.splice(0)) request.reject(Error("Document closed"));
  }
  worker.onerror = worker.onmessageerror = close;
  worker.onmessage = ({ data }) => {
    if (closed) return;
    const request = pending.shift();
    if (data.error) request.reject(Error(data.error));
    else request.resolve(data.result);
  };
  async function ask(message) {
    if (closed) throw Error("Document closed");
    worker.postMessage(message);
    const request = Promise.withResolvers();
    pending.push(request);
    return request.promise;
  }
  return { ask, close };
}

async function image(png, name) {
  const preview = new Image();
  preview.alt = name;
  preview.src = URL.createObjectURL(new Blob([png], { type: "image/png" }));
  try {
    await preview.decode();
    return preview;
  } finally {
    URL.revokeObjectURL(preview.src);
  }
}

function start(origin) {
  const editable = new URLSearchParams(location.search).get("mode") === "edit";
  const status = document.querySelector("section p");
  const caption = document.querySelector("footer");
  const controls = document.querySelector("nav");
  const indicator = controls.querySelector("p");
  const add = document.querySelector("#add"), undo = document.querySelector("#undo");
  const redo = document.querySelector("#redo"), save = document.querySelector("#save");
  status.textContent = "Waiting for a FIG file";
  let current, opening, stopped = false;
  let mode = "edit", changing = false, editing = false, saving = false, error = "";

  const connection = serveEmbedder({
    origin, listener: window, page: window.parent,
    handlers: {
      open,
      async export() {
        if (opening) throw Error("A file is opening");
        if (!current) throw Error("No document is open");
        return { file: editable ? await write(false) : current.file };
      },
    },
  });

  function refresh() {
    if (!editable || !current) return;
    const { state } = current;
    const blocked = mode !== "edit" || changing || editing || !!opening;
    add.disabled = blocked;
    undo.disabled = blocked || !state.undo;
    redo.disabled = blocked || !state.redo;
    save.hidden = !current.save;
    save.disabled = blocked || saving || !state.dirty;
    const label = state.dirty ? "Unsaved" : "Saved";
    const access = mode === "view" ? "View only · " : "";
    indicator.textContent = access + (error || (saving ? "Saving…" : label));
  }

  function update(state) {
    if (stopped) return;
    if (state.dirty !== current.state.dirty) connection.tell("edited", { edited: state.dirty });
    current.state = state;
    refresh();
  }

  async function open({ file, save }) {
    if (!editable && save) throw Error("The widget is read-only");
    if (!/\.fig$/i.test(file.name)) throw Error("Choose a FIG file");
    if (opening) throw Error("A file is opening");
    if (editing || changing || saving) throw Error("Document busy");
    if (current?.state?.dirty) throw Error("Save unsaved changes first");
    if (file.size > 384 * 1024 * 1024) throw Error("FIG exceeds the 384 MiB preview limit");
    opening = documentWorker();
    status.textContent = "Opening…";
    refresh();
    try {
      const result = await opening.ask({ op: editable ? "widgetOpen" : "widgetPreview", file });
      if (editable && mode === "view") result.state = await opening.ask({ op: "widgetMode", mode });
      const preview = await image(editable ? result.png : result, file.name);
      if (stopped) return {};
      current?.worker?.close();
      current = { file, save };
      if (editable) {
        Object.assign(current, { worker: opening, state: result.state, bounds: result.bounds });
        opening = undefined;
        error = "";
      }
      status.textContent = "";
      status.parentElement.replaceChildren(preview, status);
      caption.hidden = false;
      caption.querySelector("span").textContent = file.name;
      connection.tell("opened", { name: file.name.replace(/\.fig$/i, "") });
      if (current.state?.dirty) connection.tell("edited", { edited: true });
      return {};
    } catch {
      status.textContent = current ? "" : "Preview unavailable";
      throw Error("Cannot preview this FIG file");
    } finally {
      opening?.close();
      opening = undefined;
      refresh();
    }
  }

  async function edit(kind) {
    if (stopped || !current || mode !== "edit" || editing || changing || opening) return;
    editing = true;
    error = "";
    refresh();
    try {
      const intent = { kind };
      if (kind === "create") {
        const { bounds } = current;
        const offset = (current.state.revision % 8) * 16;
        const x = bounds ? (bounds.minX + bounds.maxX) / 2 - 80 : 0;
        const y = bounds ? (bounds.minY + bounds.maxY) / 2 - 60 : 0;
        Object.assign(intent, { name: "Rectangle", x: Math.round(x) + offset, y: Math.round(y) + offset,
          width: 160, height: 120 });
      }
      const result = await current.worker.ask({ op: "widgetEdit", intent });
      update(result.state);
      if (stopped) return;
      const preview = await image(result.png, current.file.name);
      if (stopped) return;
      current.bounds = result.bounds;
      status.parentElement.replaceChildren(preview, status);
    } catch {
      error = "Edit or preview failed";
    } finally {
      editing = false;
      refresh();
    }
  }

  async function write(toHost) {
    if (saving) throw Error("Already saving");
    if (editing || changing || opening) throw Error("Document busy");
    saving = true;
    error = "";
    refresh();
    const { worker, state, file } = current;
    try {
      const { data, revision } = await worker.ask({ op: "save", revision: state.revision });
      let written = false;
      try {
        const copy = new File([data], file.name, { type: "application/octet-stream" });
        if (toHost) {
          if (mode !== "edit" || changing) throw Error("Read-only");
          await connection.request("save", { file: copy });
        }
        written = true;
        return copy;
      } finally {
        if (!stopped) update(await worker.ask({ op: "ack", revision, written, widget: true }));
      }
    } catch (cause) {
      error = "Save failed";
      throw cause;
    } finally {
      saving = false;
      refresh();
    }
  }

  function saveToHost() {
    if (current?.save && mode === "edit" && !save.disabled) {
      void write(true).catch(() => {}); // write reports the failure in the live status.
    }
  }

  const lifetime = new AbortController();
  if (editable) {
    controls.hidden = false;
    add.onclick = () => edit("create");
    undo.onclick = () => edit("undo");
    redo.onclick = () => edit("redo");
    save.onclick = saveToHost;
    window.addEventListener("keydown", event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveToHost();
      }
    }, { signal: lifetime.signal });
    window.addEventListener("message", async event => {
      if (event.origin !== origin || event.source !== parent || event.data?.pencilWidget !== 1) return;
      const next = event.data.mode;
      if (!event.ports[0]) return;
      if (next !== "view" && next !== "edit") return;
      const reply = event.ports[0];
      if (opening || changing) {
        reply.postMessage(false);
        reply.close();
        return;
      }
      changing = true;
      refresh();
      try {
        if (current) update(await current.worker.ask({ op: "widgetMode", mode: next }));
        mode = next;
        reply.postMessage(mode);
      } catch {
        reply.postMessage(false);
      } finally {
        changing = false;
        refresh();
        reply.close();
      }
    }, { signal: lifetime.signal });
  } else controls.remove();

  window.addEventListener("pagehide", event => {
    if (event.persisted) return;
    stopped = true;
    lifetime.abort();
    connection.close();
    opening?.close();
    current?.worker?.close();
    current = undefined;
    document.querySelector("main").replaceChildren();
  }, { signal: lifetime.signal });
}
