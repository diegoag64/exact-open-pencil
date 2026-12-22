import { style } from "./style.mjs";
import { storeCopy, getCopy, keys } from "./copies.mjs";

class Workspace {
  constructor({ element, events }) {
    this.events = events;
    this.tabs = new Map();
    this.active = "";
    this.host = document.createElement("div");
    this.host.style.height = "100%";
    element.append(this.host);
    const root = this.host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${style}</style>
      <div class="shell">
        <aside><header id="page">Pages</header><h3>Layers</h3><div class="layers"></div></aside>
        <main>
          <canvas aria-label="Drawing" tabindex="0"></canvas>
          <div class="empty"><strong>Open a FIG to start</strong>Choose a local file with Open FIG.</div>
        </main>
        <aside>
          <header>Inspector</header><strong id="name">No selection</strong>
          <h3>Position</h3>
          <div class="fields"><label>X<input type="number" step="any" disabled></label>
            <label>Y<input type="number" step="any" disabled></label></div>
          <output role="status"></output>
          <h3>Browser copies</h3><small>Save Copy stores a new file in this browser. Download it to keep it outside this site.</small>
          <select aria-label="Saved copies" hidden></select><a hidden>Download FIG</a>
          <input type="file" accept=".fig" hidden>
        </aside>
      </div>`;
    this.find = (q) => root.querySelector(q);
    this.canvas = this.find("canvas");
    this.file = this.find('[type="file"]');
    this.fields = [...root.querySelectorAll('[type="number"]')];
    this.images = new Map();
    this.file.onchange = () => {
      const file = this.file.files[0];
      this.file.value = "";
      if (!file || this.busy) return;
      this.run(() => this.open(file));
    };
    this.fields.forEach((field, index) => {
      // The first edit has no history until blur. Keep Undo clickable
      // while that move is pending so the click can queue behind it.
      field.oninput = () => {
        const row = this.selected();
        const value = field.valueAsNumber;
        this.publishHistory(row && Number.isFinite(value) && value !== (index ? row.y : row.x));
      };
      field.onchange = () => {
        const row = this.selected();
        if (!row || !Number.isFinite(field.valueAsNumber) || this.busy) return this.inspect();
        this.apply({
          kind: "move",
          id: row.id,
          x: row.x,
          y: row.y,
          [index ? "y" : "x"]: field.valueAsNumber,
        });
      };
    });
    this.find("select").onchange = () =>
      this.link().catch(() => this.notice("Cannot read copy", true));
    this.shelf().catch(() => this.notice("Browser storage unavailable", true));
    this.beforeUnload = (event) => {
      if (this.editing || [...this.tabs.values()].some(tab => tab.state.dirty)) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", this.beforeUnload);
    this.bindInput();
    this.observer = new ResizeObserver(() => this.paint());
    this.observer.observe(this.canvas);
  }
  setProps() {}
  notice(message, error = false) {
    const output = this.find("output");
    output.textContent = message;
    output.className = error ? "error" : "";
  }
  async run(action, editing = false) {
    if (this.busy || this.closed) return;
    let followUp;
    this.busy = true;
    // Disabling a field during a move breaks Tab navigation and repeated arrow keys.
    if (!editing) {
      for (const field of this.fields) field.disabled = true;
    }
    this.editing = editing;
    this.host.setAttribute("aria-busy", "true");
    this.notice("Working…");
    try {
      await action();
      followUp = this.afterEdit;
    } catch (error) {
      if (!this.closed) this.notice(error.message, true);
    } finally {
      this.afterEdit = undefined;
      this.editing = this.busy = false;
      this.host.setAttribute("aria-busy", "false");
      this.inspect();
    }
    if (followUp && !this.closed) this.command(...followUp);
  }
  command(name, args = {}) {
    // A toolbar click can blur a number input and start a move before the click fires.
    if (this.editing && ["saveCopy", "undo", "activate", "closeTab"].includes(name)) {
      this.afterEdit ??= [name, args];
      return;
    }
    if (this.busy || this.drag || this.closed) return;
    if (name === "activate") return this.activate(args.key);
    if (name === "closeTab") return this.closeTab();
    if (name === "choose") {
      this.file.click();
      return;
    }
    if (!this.state) return this.notice("Open a FIG first", true);
    if (name === "saveCopy") return void this.run(() => this.save());
    if (name === "rectangle") {
      this.apply({ kind: "create", name: "Port witness", x: 16, y: 20, width: 80, height: 60 });
    } else if (this.state[name]) this.apply({ kind: name });
    else this.notice("Nothing to " + name);
  }
  ask(worker, message) {
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error(data.error)) : resolve(data.result);
      worker.onerror = () => reject(Error("Document worker failed"));
      worker.postMessage(message);
    });
  }
  async open(file) {
    if (!file.name.toLowerCase().endsWith(".fig"))
      throw Error("Unsupported file. Choose a .fig document.");
    const next = (this.loading = new Worker(new URL("engine/worker.js", document.baseURI), {
      type: "module",
    }));
    try {
      const state = await this.ask(next, {
        op: "open",
        name: file.name,
        data: await file.arrayBuffer(),
      });
      const images = await this.decode(state);
      if (this.closed) {
        for (const { bitmap } of images.values()) bitmap.close();
        return;
      }
      const id = crypto.randomUUID();
      this.tabs.set(id, { worker: next, filename: file.name, images, state });
      this.activate(id);
    } catch (error) {
      next.terminate();
      throw Error("Could not open FIG. " + error.message);
    } finally {
      this.loading = null;
    }
  }
  activate(id) {
    const tab = this.tabs.get(id);
    if (id !== "" && !tab) return;
    this.active = id;
    this.events.emit("selected", id);
    delete this.host.dataset.saved;
    if (tab) {
      this.worker = tab.worker;
      this.filename = tab.filename;
      this.images = tab.images;
      if (tab.saved !== undefined) this.host.dataset.saved = tab.saved;
      this.update(tab.state);
      this.canvas.focus();
    } else {
      this.worker = this.state = this.filename = undefined;
      this.images = new Map();
      for (const key of Object.keys(this.host.dataset)) delete this.host.dataset[key];
      this.canvas.width = this.canvas.width;
      this.find("#page").textContent = "Pages";
      this.find(".layers").replaceChildren();
      this.find(".empty").hidden = false;
      this.notice("");
    }
    this.inspect();
  }
  closeTab() {
    const id = this.active;
    if (!id || (this.state.dirty && !confirm("Discard unsaved edits to " + this.filename + "?"))) return;
    const keys = [...this.tabs.keys()];
    const index = keys.indexOf(id);
    this.release(this.tabs.get(id));
    this.tabs.delete(id);
    this.events.emit("removed", id);
    this.activate(keys[index + 1] ?? keys[index - 1] ?? "");
  }
  async decode(state) {
    const images = new Map();
    for (const { id, data, dx, dy } of state.images) {
      const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
      images.set(id, { bitmap, dx, dy });
    }
    return images;
  }
  apply(intent) {
    return this.run(async () => {
      const state = await this.ask(this.worker, {
        op: "apply",
        revision: this.state.revision,
        requestId: crypto.randomUUID(),
        intent,
      });
      for (const [id, image] of await this.decode(state)) this.images.set(id, image);
      this.update(state);
    }, true);
  }
  async save() {
    const { revision, data } = await this.ask(this.worker, {
      op: "save",
      revision: this.state.revision,
    });
    const name = this.filename.replace(/\.fig$/i, "") + " copy.fig";
    let key;
    try {
      key = await storeCopy(new File([data], name, { type: "application/octet-stream" }));
    } catch (error) {
      throw Error("Save failed. " + error.message + ". Retry Save Copy.");
    } finally {
      if (!this.closed)
        this.update(
          await this.ask(this.worker, { op: "ack", revision, written: key !== undefined }),
        );
    }
    if (this.closed) return;
    await this.shelf(key);
    this.notice("Copy saved · revision " + revision);
    this.tabs.get(this.active).saved = revision;
    this.host.dataset.saved = revision;
  }
  async shelf(preferred) {
    const select = this.find("select");
    const list = (await keys()).reverse();
    select.replaceChildren(...list.map((k) => new Option("Copy " + k, k)));
    select.hidden = !list.length;
    if (preferred) select.value = preferred;
    if (list.length) await this.link();
  }
  async link() {
    const select = this.find("select"),
      link = this.find("a");
    link.hidden = true;
    const key = select.value;
    const file = await getCopy(Number(key));
    if (this.closed || key !== select.value) return;
    if (this.url) URL.revokeObjectURL(this.url);
    link.href = this.url = URL.createObjectURL(file);
    link.download = file.name;
    link.title = file.name;
    link.hidden = false;
  }
  update(state) {
    if (this.closed) return;
    this.tabs.get(this.active).state = state;
    this.state = state;
    state.images = [];
    const { revision, dirty, page, pageName, rows, selection, nodes } = state;
    Object.assign(this.host.dataset, {
      revision,
      page,
      nodes,
      dirty,
      selection: selection.join(","),
      children: rows.map((r) => r.id).join(","),
      undo: state.undo || "",
      redo: state.redo || "",
    });
    this.events.emit("status", this.filename + (dirty ? "  •  Unsaved" : "  ·  Saved"));
    this.find("#page").textContent = pageName;
    this.find(".empty").hidden = true;
    this.find(".layers").replaceChildren(
      ...rows.map((row) => {
        const button = document.createElement("button");
        button.textContent = row.name;
        button.setAttribute("aria-pressed", selection.includes(row.id));
        button.onclick = () => this.apply({ kind: "select", ids: [row.id] });
        return button;
      }),
    );
    this.notice("Revision " + revision + " · " + nodes.toLocaleString() + " nodes");
    this.inspect();
    this.paint();
  }
  selected() {
    return this.state?.rows.find((row) => row.id === this.state.selection[0]);
  }
  publishHistory(draft = false) {
    if (!this.state || this.closed) return;
    const { undo, redo } = this.state;
    this.events.emit("history", draft ? "undo" : undo ? (redo ? "both" : "undo") : (redo ? "redo" : "none"));
  }
  inspect() {
    this.publishHistory();
    const row = this.selected();
    this.find("#name").textContent = row?.name || "No selection";
    this.fields.forEach((field, index) => {
      field.disabled = (this.busy && !this.editing) || !row || row === this.state.rows[0];
      field.value = row ? (index ? row.y : row.x) : "";
    });
  }
  paint() {
    if (!this.state) return;
    const canvas = this.canvas,
      ctx = canvas.getContext("2d");
    const width = canvas.clientWidth,
      height = canvas.clientHeight,
      ratio = devicePixelRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const [frame] = this.state.rows;
    const scale = (this.scale = Math.max(
      0.01,
      Math.min(1, (width - 64) / frame.width, (height - 80) / frame.height),
    ));
    const left = (this.left = Math.round((width - frame.width * scale) / 2) - frame.x * scale);
    const top = (this.top = Math.round((height - frame.height * scale) / 2) - frame.y * scale);
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, left * ratio, top * ratio);
    for (const row of this.state.rows) {
      const { x, y } = this.drag?.id === row.id ? this.drag : row;
      const { bitmap, dx, dy } = this.images.get(row.id);
      ctx.drawImage(bitmap, x + dx, y + dy);
      if (row === this.selected()) {
        ctx.lineWidth = 2 / scale;
        ctx.strokeStyle = "#285df6";
        ctx.strokeRect(x, y, row.width, row.height);
      }
    }
  }
  bindInput() {
    const c = this.canvas;
    c.onpointerdown = (e) => {
      if (this.busy || !this.state || this.drag || e.button !== 0) return;
      const x = (e.offsetX - this.left) / this.scale,
        y = (e.offsetY - this.top) / this.scale;
      const hit = [...this.state.rows]
        .reverse()
        .find((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
      c.focus();
      if (!hit || hit !== this.selected() || hit === this.state.rows[0]) {
        this.apply({ kind: "select", ids: hit ? [hit.id] : [] });
        return;
      }
      c.setPointerCapture(e.pointerId);
      this.drag = { ...hit, startX: e.clientX, startY: e.clientY, pointer: e.pointerId };
    };
    c.onpointermove = (e) => {
      if (this.drag?.pointer !== e.pointerId) return;
      const row = this.selected();
      this.drag.x = row.x + Math.round((e.clientX - this.drag.startX) / this.scale);
      this.drag.y = row.y + Math.round((e.clientY - this.drag.startY) / this.scale);
      this.paint();
    };
    c.onpointerup = (e) => {
      if (this.drag?.pointer !== e.pointerId) return;
      c.onpointermove(e);
      const { x, y, id } = this.drag;
      this.drag = null;
      this.apply({ kind: "move", id, x, y });
    };
    const cancel = () => {
      if (!this.drag) return;
      const { pointer } = this.drag;
      this.drag = null;
      if (c.hasPointerCapture(pointer)) c.releasePointerCapture(pointer);
      this.paint();
    };
    c.onpointercancel = c.onlostpointercapture = cancel;
    c.onkeydown = (e) => {
      if (e.key === "Escape") cancel();
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        this.command(e.shiftKey ? "redo" : "undo");
      }
    };
  }
  release(tab) {
    tab.worker.terminate();
    for (const { bitmap } of tab.images.values()) bitmap.close();
    tab.images.clear();
  }
  destroy() {
    this.closed = true;
    window.removeEventListener("beforeunload", this.beforeUnload);
    this.observer.disconnect();
    for (const tab of this.tabs.values()) this.release(tab);
    this.tabs.clear();
    this.loading?.terminate();
    if (this.url) URL.revokeObjectURL(this.url);
    this.host.remove();
  }
}

export const roster = { "drawing-view": { view: Workspace } };
