// The Status section, the Statuses dialog and the labels on the canvas.
import { statusKeys, statusLabels } from "./locale.mjs";

const COLORS = ["#b3b3b3", "#0d99ff", "#9747ff", "#14ae5c", "#ffcd29", "#ff8c1a", "#f24822", "#ff24bd"];
const FIGMA = { "ready-for-dev": "readyForDev", completed: "completed" };
const PRESETS = [["handoff", "presetHandoff"], ["simple", "presetSimple"], ["review", "presetReview"]];

const channel = value => Math.round(value * 255).toString(16).padStart(2, "0");
const hex = ({ r, g, b }) => "#" + channel(r) + channel(g) + channel(b);
const rgba = value => ({ r: parseInt(value.slice(1, 3), 16) / 255, g: parseInt(value.slice(3, 5), 16) / 255,
  b: parseInt(value.slice(5, 7), 16) / 255, a: 1 });
const sameStates = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function element(tag, properties, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}
function button(text, onclick, properties) {
  return element("button", { type: "button", textContent: text, onclick, ...properties });
}
function dot(color) {
  const node = element("i", { className: "status-dot" });
  node.style.background = hex(color);
  return node;
}

export class Statuses {
  constructor(app) {
    this.app = app;
    this.section = app.find(".statuses");
    this.dialog = app.find(".statuses-dialog");
    this.menu = app.find(".status-menu");
    this.dialog.oncancel = event => {
      event.preventDefault();
      this.requestClose();
    };
    this.dialog.onkeydown = event => {
      const key = event.key.toLowerCase();
      if (!(event.metaKey || event.ctrlKey) || event.altKey || (key !== "z" && key !== "y") ||
          event.target.matches("input:not([type=color])")) return;
      event.preventDefault();
      if (!this.dirty()) app.command(key === "y" || event.shiftKey ? "redo" : "undo");
    };
    this.menu.onkeydown = event => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const items = [...this.menu.querySelectorAll("button")];
      const at = items.indexOf(app.host.shadowRoot.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
        : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    };
  }
  text() {
    const values = (statusLabels[this.app.language] ?? statusLabels.en).split("|");
    return Object.fromEntries(statusKeys.map((key, index) => [key, values[index]]));
  }
  layers(count) {
    const text = this.text();
    return (count === 1 ? text.oneLayer : text.manyLayers).replace("{count}", count);
  }
  writable() {
    const { state, busy } = this.app;
    return !!state && !state.tour && state.access === "edit" && !busy;
  }
  inspect() {
    this.inspectSection();
    this.refreshDialog();
  }
  inspectSection() {
    const state = this.app.state;
    const info = state?.statusSelection;
    const text = this.text();
    const enabled = this.writable();
    const selected = !!state?.selection.length;
    const show = !!info && !state.tour && (selected
      ? !!(info.eligible.length || info.state || info.mixed || info.hidden)
      : true);
    this.section.hidden = !show;
    const key = show ? JSON.stringify([this.app.language, this.app.active, enabled, selected,
      state.statusWorkflow, info]) : "";
    if (this.section.dataset.key === key) return;
    this.section.dataset.key = key;
    const focused = this.app.host.shadowRoot.activeElement;
    const refocus = this.section.contains(focused) ? focused.dataset.status : null;
    // As in OpenPencil, a layer's status leads the inspector; the document's states follow its styles.
    const styles = this.app.find(".shared-styles"), position = this.app.find("#position-heading");
    if (selected) position.before(this.section);
    else styles.after(this.section);
    this.section.replaceChildren();
    if (!show) return;
    const header = element("div", { className: "status-heading" },
      element("h3", { textContent: selected ? text.status : text.statuses }),
      button("⚙", () => this.open(), { ariaLabel: text.editStatuses, title: text.editStatuses, disabled: !enabled }));
    header.lastChild.dataset.status = "edit";
    this.section.append(header);
    const states = state.statusWorkflow.states;
    if (!selected) {
      this.section.append(element("ul", { className: "status-states" },
        ...states.map(entry => element("li", {}, dot(entry.color), element("span", { dir: "auto", textContent: entry.name })))));
    } else {
      if (info.state || info.mixed) {
        const remove = button("−", () => this.set(info.targets, null),
          { ariaLabel: text.removeStatus, title: text.removeStatus, disabled: !enabled });
        remove.dataset.status = "remove";
        header.append(remove);
      }
      if (info.eligible.length) {
        const select = element("select", { ariaLabel: text.status, dir: "auto", disabled: !enabled });
        select.dataset.status = "select";
        if (info.state && !states.some(entry => entry.id === info.state)) {
          const imported = new Option(text[FIGMA[info.state]] ?? info.state, info.state);
          imported.disabled = true;
          select.add(imported);
        } else if (!info.state) {
          const placeholder = new Option(info.mixed ? text.mixed : text.addStatus, "");
          placeholder.disabled = true;
          select.add(placeholder);
        }
        for (const entry of states) select.add(new Option(entry.name, entry.id));
        select.value = info.state;
        select.onchange = () => this.set(info.eligible, select.value);
        const current = states.find(entry => entry.id === info.state);
        this.section.append(element("div", { className: "status-choice" },
          ...current ? [dot(current.color)] : [], select));
        if (info.eligible.length < info.targets.length)
          this.section.append(element("small", { textContent: text.setFor
            .replace("{count}", info.eligible.length).replace("{total}", info.targets.length) }));
      }
      if (info.hidden)
        this.section.append(element("small", { dir: "auto", textContent: text.hiddenInside
          .replace("{state}", () => info.hidden.state).replace("{layer}", () => info.hidden.inside) }));
    }
    if (refocus) this.section.querySelector(`[data-status="${refocus}"]`)?.focus({ preventScroll: true });
  }
  set(ids, state) {
    if (!this.writable()) return;
    return this.app.apply({ kind: "setStatus", ids, state });
  }

  // Canvas labels are buttons over each pane so they take pointer, touch and keyboard.
  place(pane, labels, left, top, scale) {
    let layer = pane.statusLayer;
    if (!layer) {
      if (!labels.length) return;
      layer = pane.statusLayer = element("div", { className: "status-labels" });
      // Scrolling and pinching over a label still move the canvas.
      layer.addEventListener("wheel", event => {
        if (!pane.canvas.dispatchEvent(new WheelEvent("wheel", event))) event.preventDefault();
      }, { passive: false });
      // Not beside the canvas, whose siblings are its guides and rulers.
      pane.section.append(layer);
    }
    const { offsetLeft, offsetTop, clientWidth, clientHeight } = pane.canvas;
    Object.assign(layer.style, { left: offsetLeft + "px", top: offsetTop + "px",
      width: clientWidth + "px", height: clientHeight + "px" });
    const shown = new Map();
    for (const label of labels) {
      const width = label.width * scale;
      const x = left + label.x * scale, y = top + label.y * scale;
      if (width < 8 || x > clientWidth || x + width < 0 || y < 0 || y > clientHeight + 24) continue;
      shown.set(label.id, { label, x, y, width });
    }
    for (const node of [...layer.children]) if (!shown.has(node.dataset.layer)) node.remove();
    const old = new Map([...layer.children].map(node => [node.dataset.layer, node]));
    let cursor = layer.firstChild;
    for (const [id, { label, x, y, width }] of shown) {
      let node = old.get(id);
      if (!node) {
        node = element("button", { type: "button", className: "status-label", ariaHasPopup: "menu" },
          element("i", { className: "status-dot" }), element("span", { dir: "auto" }));
        node.dataset.layer = id;
      }
      // Move only what is out of order: moving a focused button blurs it.
      if (node === cursor) cursor = node.nextSibling;
      else layer.insertBefore(node, cursor);
      node.onclick = () => this.openMenu(pane, node, label);
      node.dataset.state = label.state;
      node.firstChild.style.background = hex(label.color);
      if (node.lastChild.textContent !== label.name) node.lastChild.textContent = label.name;
      node.title = label.name;
      Object.assign(node.style, { left: x + "px", top: y + "px", maxWidth: Math.max(width, 96) + "px" });
    }
  }
  async openMenu(pane, anchor, label) {
    const app = this.app;
    if (app.busy) return;
    const index = app.panes.indexOf(pane);
    if (index !== (app.state.activePane ?? 0)) await app.command("focusPane", { index });
    // An open text edit defers the pane switch.
    if (index !== (app.state.activePane ?? 0)) return;
    if (label.selectable && (app.state.selection.length !== 1 || app.state.selection[0] !== label.id))
      await app.apply({ kind: "select", ids: [label.id] });
    if (app.closed || !anchor.isConnected || (label.selectable && app.state.selection[0] !== label.id)) return;
    const text = this.text();
    const enabled = this.writable();
    const item = (textContent, action, properties = {}) => {
      const node = button(textContent, () => {
        this.menu.hidePopover();
        action();
      }, properties);
      node.setAttribute("role", properties.ariaChecked ? "menuitemradio" : "menuitem");
      return node;
    };
    this.menu.ariaLabel = text.status;
    this.menu.replaceChildren(
      ...app.state.statusWorkflow.states.map(entry => {
        const node = item("", () => this.set([label.id], entry.id),
          { ariaChecked: String(entry.id === label.state), disabled: !enabled });
        node.dataset.state = entry.id;
        node.append(dot(entry.color), element("span", { dir: "auto", textContent: entry.name }));
        return node;
      }),
      element("hr"),
      item(text.removeStatus, () => this.set([label.id], null), { disabled: !enabled }),
      item(text.editStatuses, () => this.open(), { disabled: !enabled }),
    );
    this.menu.showPopover();
    const box = anchor.getBoundingClientRect();
    const { width, height } = this.menu.getBoundingClientRect();
    this.menu.style.left = Math.max(4, Math.min(box.left, innerWidth - width - 4)) + "px";
    this.menu.style.top = Math.max(4, Math.min(box.bottom + 4, innerHeight - height - 4)) + "px";
    (this.menu.querySelector('[aria-checked="true"]') ?? this.menu.querySelector("button")).focus();
  }

  open() {
    if (!this.writable() || this.dialog.open) return;
    this.tab = this.app.active;
    this.reset();
    this.dialog.showModal();
    this.renderDialog();
  }
  reset() {
    const workflow = this.app.state.statusWorkflow;
    this.saved = structuredClone(workflow);
    this.draft = structuredClone(workflow.states);
    this.removals = new Map();
    this.review = null;
    this.reviewed = "";
    this.confirming = false;
    this.fresh = "";
  }
  dirty() {
    return !!this.draft && !sameStates(this.draft, this.saved.states);
  }
  used(id) {
    return this.review?.usage[id] ?? 0;
  }
  moves() {
    return Object.fromEntries([...this.removals].filter(([id, target]) => target !== undefined && this.used(id)));
  }
  unresolved() {
    return [...this.removals].some(([id, target]) => target === undefined && this.used(id));
  }
  next() {
    const preset = PRESETS.map(([id]) => this.review?.presets[id]).find(entry => entry && sameStates(entry.states, this.draft));
    return preset ? structuredClone(preset) : { states: structuredClone(this.draft) };
  }
  // Follows edits made under the open dialog, such as Undo, and counts again.
  refreshDialog() {
    if (!this.draft || !this.dialog.open) return;
    const app = this.app;
    if (app.active !== this.tab || !app.state || app.state.tour) return this.close();
    if (app.busy) return;
    if (!sameStates(app.state.statusWorkflow, this.saved) && !this.dirty()) {
      this.reset();
      this.renderDialog();
    } else {
      this.patchDialog();
      this.count();
    }
  }
  reviewKey() {
    return JSON.stringify([this.app.state.revision, this.draft, [...this.removals]]);
  }
  async count() {
    const app = this.app;
    const key = this.reviewKey();
    if (this.reviewed === key) return;
    this.reviewed = key;
    const { revision, visit } = app.state;
    // Usage must be known before moves can be chosen, so ask with the draft alone first.
    const moves = this.moves();
    try {
      const review = await app.ask(app.worker, { op: "statusReview", workflow: this.next(), moves, revision, visit });
      if (app.closed || !this.dialog.open || this.reviewed !== key) return;
      // Rebuilding under a pressed pointer would drop its click, so only new counts rebuild.
      const same = JSON.stringify(review.usage) === JSON.stringify(this.review?.usage);
      this.review = review;
      if (same) this.patchDialog();
      else this.renderDialog();
    } catch {
      if (this.reviewed === key) this.reviewed = "";
    }
  }
  change(update) {
    update();
    for (const [id, target] of this.removals)
      if (typeof target === "string" && !this.draft.some(entry => entry.id === target)) this.removals.set(id, undefined);
    this.confirming = false;
    this.renderDialog();
  }
  add(name) {
    name = name.trim();
    if (!name) return;
    this.change(() => {
      this.fresh = "";
      this.draft.push({ id: "s_" + crypto.randomUUID().replaceAll("-", "").slice(0, 8), name,
        color: rgba(COLORS[this.draft.length % COLORS.length]) });
    });
  }
  remove(index) {
    if (this.draft.length < 2) return;
    this.change(() => {
      const [state] = this.draft.splice(index, 1);
      if (this.saved.states.some(entry => entry.id === state.id)) this.removals.set(state.id, undefined);
    });
  }
  restore(id) {
    this.change(() => {
      const index = this.saved.states.findIndex(entry => entry.id === id);
      this.removals.delete(id);
      this.draft.splice(Math.min(index, this.draft.length), 0, structuredClone(this.saved.states[index]));
    });
  }
  move(index, step) {
    this.change(() => this.draft.splice(index + step, 0, ...this.draft.splice(index, 1)));
  }
  applyPreset(id) {
    const preset = this.review?.presets[id];
    if (!preset) return;
    this.change(() => {
      this.draft = structuredClone(preset.states);
      const kept = new Set(this.draft.map(entry => entry.id));
      this.removals = new Map(this.saved.states.filter(entry => !kept.has(entry.id))
        .map(entry => [entry.id, this.removals.get(entry.id)]));
    });
  }
  canApply() {
    return this.writable() && this.dirty() && !!this.review && !this.unresolved() &&
      sameStates(this.app.state.statusWorkflow, this.saved);
  }
  async apply() {
    if (!this.canApply()) return;
    const intent = { kind: "statusWorkflow", workflow: this.next(), moves: this.moves() };
    const { revision } = this.app.state;
    await this.app.apply(intent);
    if (this.app.state?.revision !== revision) this.close();
  }
  requestClose() {
    if (!this.dirty()) return this.close();
    this.confirming = true;
    this.renderDialog();
    this.dialog.querySelector('[data-status="discard"]').focus();
  }
  close() {
    this.draft = null;
    if (this.dialog.open) this.dialog.close();
  }
  // Everything that follows a draft edit without rebuilding the controls.
  patchDialog() {
    if (!this.draft || !this.dialog.open) return;
    const text = this.text();
    const part = selector => this.dialog.querySelector(selector);
    const preset = part('[data-status="preset"]');
    if (!preset) return;
    preset.value = this.next().preset ?? (sameStates(this.draft, this.saved.states) ? this.saved.preset ?? "" : "");
    part('[data-status="cancel"]').disabled = !this.dirty();
    part('[data-status="apply"]').disabled = !this.canApply();
    for (const option of this.dialog.querySelectorAll(".status-removed option"))
      option.textContent = this.draft.find(entry => entry.id === option.value)?.name ?? option.textContent;
    const stale = !sameStates(this.app.state.statusWorkflow, this.saved);
    const alert = part("p[role=alert]");
    alert.textContent = stale ? text.workflowChanged : text.chooseWhere;
    alert.hidden = !stale && !this.unresolved();
    const impact = part(".status-impact");
    const changes = this.dirty() ? this.review?.impact ?? [] : [];
    impact.hidden = !changes.length;
    impact.replaceChildren(...changes.length ? [
      element("h3", { textContent: text.impactHeading }),
      element("ul", {}, ...changes.map(({ from, to, count }) => element("li", { dir: "auto",
        textContent: `${this.layers(count)}: ${from} → ${to ?? text.noStatus}` })))] : []);
  }
  renderDialog() {
    if (!this.dialog.open) return;
    const text = this.text();
    const active = this.app.host.shadowRoot.activeElement;
    const refocus = this.dialog.contains(active) ? active.dataset.status : null;
    const keyed = (node, key) => (node.dataset.status = key, node);
    const state = (entry, key) => entry.id === key;

    const preset = keyed(element("select", { ariaLabel: text.preset }), "preset");
    for (const [id, label] of PRESETS) preset.add(new Option(text[label], id));
    const custom = new Option(text.custom, "");
    custom.disabled = true;
    preset.add(custom);
    preset.onchange = () => this.applyPreset(preset.value);

    const rows = this.draft.map((entry, index) => {
      const color = keyed(element("input", { type: "color", value: hex(entry.color), ariaLabel: text.color }), "color-" + entry.id);
      color.onchange = () => this.change(() => { entry.color = rgba(color.value); });
      const name = keyed(element("input", { value: entry.name, dir: "auto", maxLength: 100, ariaLabel: text.name }), "name-" + entry.id);
      let committed = entry.name;
      name.oninput = () => {
        entry.name = name.value.trim() || committed;
        this.confirming = false;
        this.patchDialog();
      };
      name.onchange = () => {
        committed = name.value = entry.name;
        this.count();
      };
      name.onkeydown = event => {
        if (event.key === "Enter" && !event.isComposing) name.blur();
      };
      const up = keyed(button("↑", () => this.move(index, -1),
        { ariaLabel: text.moveUp, title: text.moveUp, disabled: !index }), "up-" + entry.id);
      const down = keyed(button("↓", () => this.move(index, 1),
        { ariaLabel: text.moveDown, title: text.moveDown, disabled: index === this.draft.length - 1 }), "down-" + entry.id);
      const remove = keyed(button("×", () => this.remove(index),
        { ariaLabel: text.deleteStatus, title: text.deleteStatus, disabled: this.draft.length < 2 }), "delete-" + entry.id);
      const row = element("li", { className: "status-row" }, color, name, up, down, remove);
      row.dataset.state = entry.id;
      if (FIGMA[entry.id])
        row.append(element("small", { textContent: text.figmaShows.replace("{status}", text[FIGMA[entry.id]]) }));
      return row;
    });

    const removed = [...this.removals].filter(([id]) => this.used(id)).map(([id, target]) => {
      const saved = this.saved.states.find(entry => state(entry, id));
      const move = keyed(element("select", { ariaLabel: text.moveTo, dir: "auto" }), "move-" + id);
      const placeholder = new Option(text.moveTo, "?");
      placeholder.disabled = true;
      move.add(placeholder);
      move.add(new Option(text.noStatus, ""));
      for (const entry of this.draft) move.add(new Option(entry.name, entry.id));
      move.value = target === undefined ? "?" : target ?? "";
      move.onchange = () => this.change(() => this.removals.set(id, move.value || null));
      const row = element("li", { className: "status-removed" },
        element("s", { dir: "auto", textContent: saved.name }),
        element("label", {}, element("span", { dir: "auto", textContent: text.inUse
          .replace("{state}", () => saved.name).replace("{layers}", this.layers(this.used(id))) }), move),
        keyed(button(text.restore, () => this.restore(id)), "restore-" + id));
      row.dataset.state = id;
      return row;
    });

    const added = keyed(element("input", { value: this.fresh, dir: "auto", maxLength: 100,
      placeholder: text.newStatus, ariaLabel: text.newStatus }), "new");
    added.oninput = () => { this.fresh = added.value; };
    added.onkeydown = event => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      this.add(added.value);
    };

    const content = [
      element("h2", { id: "statuses-heading", textContent: text.statuses }),
      element("label", {}, element("span", { textContent: text.preset }), preset),
      element("ul", {}, ...rows, ...removed),
      element("div", { className: "status-new" }, added,
        button(text.addStatus, () => this.add(added.value))),
    ];
    content.push(element("p", { role: "alert", textContent: text.chooseWhere }),
      element("div", { className: "status-impact" }));
    if (this.confirming)
      content.push(element("div", { role: "alertdialog", ariaLabel: text.discardTitle },
        element("strong", { textContent: text.discardTitle }),
        element("p", { textContent: text.discardDescription }),
        keyed(button(text.discard, () => this.close()), "discard"),
        button(text.cancel, () => { this.confirming = false; this.renderDialog(); })));
    content.push(element("div", { className: "status-actions" },
      keyed(button(text.close, () => this.requestClose()), "close"),
      keyed(button(text.cancel, () => { this.reset(); this.renderDialog(); }), "cancel"),
      keyed(button(text.apply, () => this.apply()), "apply")));
    this.dialog.replaceChildren(...content);
    this.patchDialog();
    if (refocus) this.dialog.querySelector(`[data-status="${refocus}"]:not(:disabled)`)?.focus();
    this.count();
  }
}
