import { createEditor } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { createComponentPropertyId } from "@open-pencil/scene-graph/components";
import { instanceMainComponent, recordInstanceOverride } from "@open-pencil/scene-graph/instances";
import { receive } from "../../engine/projection.mjs";
import { bindDocument, replay } from "../../engine/session.mjs";

const make = (name, shape = "RECTANGLE") => ({ kind: "create", name, shape, x: 16, y: 20, width: 80, height: 60 });
const choose = (...ids) => ({ kind: "select", ids });
const opacity = (id, value) => ({ kind: "opacity", id, value, gesture: "picker" });
const undo = { kind: "undo" }, redo = { kind: "redo" };

function state(graph, normalizeIds = false) {
  const nodes = [];
  const visit = node => {
    nodes.push(node);
    graph.getChildren(node.id).forEach(visit);
  };
  graph.getPages().forEach(visit);
  const ids = new Map(nodes.map((node, i) => [node.id, normalizeIds ? i : node.id]));
  return nodes.map(node => ({
    id: ids.get(node.id), parent: ids.get(node.parentId), component: ids.get(node.componentId),
    type: node.type, name: node.name, opacity: node.opacity,
    box: [node.x, node.y, node.width, node.height], layout: node.layoutMode,
    variants: node.componentPropertyDefinitions.map(({ type, name, defaultValue, variantOptions }) =>
      [type, name, defaultValue, variantOptions]),
    values: node.componentPropertyValues,
  }));
}

export function componentCases(test, equal, ids, send) {
  for (const acrossPages of [false, true]) {
    test(`component propagation ${acrossPages ? "across pages" : "on one page"}`, () => {
      const fixture = () => {
        const graph = new SceneGraph(ids());
        const [page] = graph.getPages();
        const other = acrossPages ? graph.addPage("Instances") : page;
        const component = graph.createNode("COMPONENT", page.id, { width: 80, height: 60 });
        const local = graph.createInstance(component.id, page.id);
        const instance = acrossPages ? graph.createInstance(component.id, other.id) : local;
        return { graph, page, other, component, local, instance };
      };
      const port = fixture(), core = fixture();
      const source = createEditor({ graph: core.graph });
      const session = bindDocument("components", port.graph);
      const writer = session.attach("writer"), peer = session.attach("peer");
      if (acrossPages) send(peer, { kind: "page", id: port.other.id });
      let local = writer.snapshot(), remote = peer.snapshot();
      const opacities = (state, id) => state.rows.find(row => row.id === id).opacity;
      const edit = opacity(port.component.id, 0.5);
      const update = (view, before, incremental) => {
        const reply = view.sync(before.revision, before.visit);
        equal(Boolean(reply.delta), incremental);
        equal(reply.revision, before.revision + 1);
        equal(reply.sequence, before.sequence + 1);
        const after = receive(before, reply);
        equal(after, view.snapshot());
        return after;
      };
      try {
        for (const [intent, direct, expected] of [
          [edit, () => source.updateNodeWithUndo(core.component.id, { opacity: 0.5 }), 0.5],
          [undo, () => source.undo.undo(), 1],
          [redo, () => source.undo.redo(), 0.5],
        ]) {
          direct();
          source.flushComponentSync();
          equal(core.graph.getNode(core.instance.id).opacity, expected);
          const editsOtherPage = acrossPages && intent.kind === "undo";
          send(editsOtherPage ? peer : writer, intent);
          local = update(writer, local, !editsOtherPage);
          remote = update(peer, remote, !acrossPages || editsOtherPage);
          equal(opacities(local, port.local.id), core.graph.getNode(core.local.id).opacity);
          equal(opacities(remote, port.instance.id), core.graph.getNode(core.instance.id).opacity);
        }
        const before = local;
        send(writer, opacity(port.component.id, 0.75));
        const reply = writer.sync(before.revision, before.visit);
        const stale = { ...reply, delta: { ...reply.delta,
          changed: reply.delta.changed.filter(row => row.id !== port.local.id),
        } };
        equal(opacities(receive(before, stale), port.local.id), 0.5);
        equal(opacities(receive(before, reply), port.local.id), 0.75);
        equal(opacities(writer.snapshot(), port.local.id), 0.75);
      } finally {
        session.close();
        source.dispose();
        source.releaseGraphResources();
      }
    });
  }

  test("component and instance intents match Core through one-step history and replay", () => {
    const graph = new SceneGraph(ids()), reference = new SceneGraph(ids());
    const session = bindDocument("component authoring", graph);
    const writer = session.attach("writer");
    const source = createEditor({ graph: reference });
    const figma = new FigmaAPI(reference, { flushComponentSync: source.flushComponentSync });
    const page = reference.getPages()[0].id;
    const step = (intent, action) => {
      const before = state(graph);
      const revision = writer.snapshot().revision;
      const result = send(writer, intent);
      action();
      source.flushComponentSync();
      const after = state(graph);
      equal(result.revision, revision + 1);
      equal(after, state(reference));
      send(writer, undo);
      source.undo.undo();
      source.flushComponentSync();
      equal(state(graph), before);
      equal(state(graph), state(reference));
      send(writer, redo);
      source.undo.redo();
      source.flushComponentSync();
      equal(state(graph), after);
      equal(state(graph), state(reference));
      return result.created;
    };
    const layer = (name, shape) => {
      const intent = make(name, shape);
      const id = send(writer, intent).created;
      equal(id, source.createShape(intent.shape, intent.x, intent.y, intent.width, intent.height, page, name));
      return id;
    };
    try {
      const frame = layer("Button/Default", "FRAME");
      send(writer, choose(frame));
      source.select([frame]);
      equal(step({ kind: "componentCreate" }, () => source.createComponentFromSelection()), frame);
      const rectangle = layer("Button/Hover");
      const second = step({ kind: "componentCreate", ids: [rectangle] }, () => {
        source.select([rectangle]);
        source.createComponentFromSelection();
      });
      equal(graph.getNode(second).childIds, [rectangle]);
      const set = step({ kind: "componentSetCreate", ids: [frame, second] }, () => {
        source.select([frame, second]);
        source.recordEdit({ label: "Create component set", selection: "restore" }, () => {
          source.createComponentSetFromComponents();
        });
      });
      equal(graph.getNode(set).childIds, [frame, second]);
      equal(graph.getNode(set).componentPropertyDefinitions[0].variantOptions, ["Default", "Hover"]);
      const instance = step({ kind: "instanceCreate", componentId: frame }, () => {
        source.createInstanceFromComponent(frame);
      });
      send(writer, opacity(instance, 0.375));
      source.updateNodeWithUndo(instance, { opacity: 0.375 });
      step({ kind: "instanceSwap", id: instance, componentId: second }, () => {
        source.recordEdit({ label: "swap", selection: "keep" }, () => {
          figma.getNodeById(instance).swapComponent(figma.getNodeById(second));
          source.runLayoutForNode(instance);
        });
      });
      equal([graph.getNode(instance).componentId, graph.getNode(instance).opacity], [second, 0.375]);
      step({ kind: "instanceReset", id: instance }, () => {
        source.recordEdit({ label: "reset", selection: "keep" }, () => {
          figma.getNodeById(instance).removeOverrides();
          source.runLayoutForNode(instance);
        });
      });
      equal(graph.getNode(instance).opacity, 1);
      step({ kind: "instanceDetach", id: instance }, () => {
        source.select([instance]);
        source.detachInstance();
      });
      equal(graph.getNode(instance).type, "FRAME");
      equal(graph.getChildren(instance).length, 1);
      const copy = new SceneGraph(ids(4243));
      const playback = replay("component replay", session.log(), undefined, copy);
      try {
        const copied = playback.views.get("writer").snapshot();
        equal(copied.selection[0] === instance, false);
        equal(copy.getNode(copied.selection[0]).type, "FRAME");
        equal(state(copy, true), state(graph, true));
      } finally {
        playback.session.close();
      }
    } finally {
      session.close();
      source.dispose();
      source.releaseGraphResources();
    }
  });

  test("component intents refuse empty, invalid, protected and unauthorized targets", () => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const other = graph.addPage("Library");
    const source = {
      readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "asset", revisionId: "v1" },
    };
    const protectedComponent = graph.createNode("COMPONENT", page.id, { librarySource: source });
    const local = graph.createNode("COMPONENT", page.id, {});
    const remote = graph.createNode("COMPONENT", other.id, { librarySource: source });
    const instance = graph.createInstance(local.id, page.id);
    graph.updateNode(instance.id, { librarySource: source });
    const session = bindDocument("protected components", graph);
    const writer = session.attach("writer"), reader = session.attach("reader", "read");
    const initial = writer.snapshot();
    const blocked = { kind: "instanceCreate", componentId: local.id };
    try {
      for (const [intent, reason] of [
        [{ kind: "componentCreate" }, "invalid"],
        [{ kind: "componentCreate", ids: [local.id, local.id] }, "invalid"],
        [{ kind: "componentCreate", ids: [remote.id] }, "unknown-layer"],
        [{ kind: "componentSetCreate", ids: [local.id] }, "invalid"],
        [{ kind: "componentSetCreate", ids: [local.id, protectedComponent.id] }, "library-definition"],
        [{ ...blocked, componentId: "missing" }, "unknown-component"],
        [{ ...blocked, x: 12 }, "invalid"],
        [{ kind: "instanceReset", id: instance.id }, "library-definition"],
        [{ kind: "instanceSwap", id: instance.id, componentId: local.id }, "library-definition"],
        [{ kind: "instanceDetach", id: instance.id }, "library-definition"],
        [opacity(protectedComponent.id, 0.5), "library-definition"],
        [{ kind: "delete", id: protectedComponent.id }, "library-definition"],
      ]) equal(writer.apply(writer.request(intent)).reason, reason);
      equal(reader.apply(reader.request(blocked)).reason, "forbidden");
      equal(writer.beginDrag(protectedComponent.id), null);
      equal(writer.snapshot(), initial);
      const placed = send(writer, { ...blocked, componentId: remote.id, x: 10, y: 20 }).created;
      equal(graph.getNode(placed).componentId, remote.id);
      equal(graph.getNode(remote.id).librarySource, source);
      const before = writer.snapshot();
      send(writer, { kind: "instanceSwap", id: placed, componentId: remote.id });
      equal(writer.snapshot(), before);
    } finally {
      session.close();
    }
  });
}

export async function componentArchiveCase(equal, ids, send) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const other = graph.addPage("Instances");
  const definitions = graph.addPage("Definitions");
  const a = graph.createNode("COMPONENT", page.id, { name: "Source", width: 48, height: 40 });
  const b = graph.createNode("COMPONENT", definitions.id, { name: "Target", width: 64, height: 40 });
  const c = graph.createNode("COMPONENT", definitions.id, { name: "Second target" });
  const sibling = graph.createNode("RECTANGLE", definitions.id, { name: "Unrelated", opacity: 0.75 });
  graph.createNode("RECTANGLE", b.id, { name: "Copy" });
  const i = graph.createInstance(a.id, other.id, { x: 16, y: 20 });
  const archive = await openArchive((await figFormat.writeDocument(graph)).data);
  const session = bindDocument("components FIG", archive.graph);
  const writer = session.attach("writer");
  try {
    equal(archive.pending(other.id), true);
    send(writer, { kind: "page", id: other.id });
    send(writer, opacity(i.id, 0.375));
    equal(archive.pending(definitions.id), true);
    equal(archive.graph.getNode(b.id), undefined);
    const invalid = { kind: "instanceCreate", componentId: sibling.id };
    const before = writer.snapshot();
    equal(writer.apply(writer.request(invalid)).reason, "unknown-component");
    equal(writer.snapshot(), before);
    send(writer, { kind: "instanceSwap", id: i.id, componentId: b.id });
    send(writer, undo);
    equal(archive.graph.getNode(i.id).componentId, a.id);
    send(writer, redo);
    equal(archive.graph.getNode(i.id).componentId, b.id);
    equal(archive.graph.getNode(c.id), undefined);
    const created = send(writer, { kind: "instanceCreate", componentId: c.id }).created;
    send(writer, undo);
    equal(archive.graph.getNode(created), undefined);
    send(writer, redo);
    equal(archive.graph.getNode(created).componentId, c.id);
    equal(archive.pending(definitions.id), true);
    equal(archive.graph.getNode(sibling.id), undefined);
    const reopened = await openArchive((await archive.save()).data);
    try {
      equal(archive.pending(definitions.id), true);
      reopened.load(other.id);
      const node = reopened.graph.getNode(i.id);
      equal([node.componentId, node.opacity, node.x, node.y], [b.id, 0.375, 16, 20]);
      equal(reopened.graph.getChildren(i.id).map(node => node.name), ["Copy"]);
      equal(reopened.graph.getNode(created).componentId, c.id);
      equal(reopened.pending(definitions.id), true);
      reopened.load(definitions.id);
      equal(reopened.graph.getChildren(definitions.id).map(node => node.id), [b.id, c.id, sibling.id]);
      equal(reopened.graph.getNode(sibling.id).opacity, 0.75);
    } finally {
      reopened.close();
    }
  } finally {
    session.close();
  }
}

function nestedFixture(ids) {
  const graph = new SceneGraph(ids());
  const api = new FigmaAPI(graph);
  const collection = api.variables.createVariableCollection("Theme");
  const dark = collection.addMode("Dark");
  const slot = createComponentPropertyId();
  const tone = api.variables.createVariable("Tone", collection, "COLOR");
  tone.setValueForMode(collection.modes[0].modeId, { r: 1, g: 0, b: 0, a: 1 });
  tone.setValueForMode(dark, { r: 0, g: 0, b: 1, a: 1 });
  const icon = (name, text) => {
    const component = api.createComponent();
    component.name = name;
    const label = graph.createNode("TEXT", component.id, {
      name: "Label", autoRename: false, text, width: 72, height: 20, textAutoResize: "NONE",
    });
    api.getNodeById(label.id).fills = [api.variables.setBoundVariableForPaint(
      { type: "SOLID", color: { r: 0, g: 0, b: 0 }, opacity: 1 }, "color", tone)];
    graph.updateNode(component.id, {
      componentPropertyDefinitions: [{ id: slot, name: "Body", type: "SLOT", defaultValue: "" }],
    });
    graph.createNode("FRAME", component.id, {
      name: "Body", componentPropertyReferences: [{ propertyId: slot, field: "SLOT_CONTENT" }],
    });
    component.children[1].appendChild(Object.assign(api.createRectangle(), { name: "Supplied" }));
    return component;
  };
  const first = icon("Original", "Default"), second = icon("Replacement", "Alternate");
  const outer = api.createComponent();
  outer.appendChild(first.createInstance());
  const occurrence = outer.createInstance();
  const nested = occurrence.children[0];
  const label = nested.children[0].id;
  graph.updateNode(label, { text: "Override" });
  recordInstanceOverride(graph, label, ["text"]);
  nested.setExplicitVariableModeForCollection(collection, dark);
  const supplied = nested.children[1].children[0].id;
  graph.updateNode(supplied, { opacity: 0.5 });
  recordInstanceOverride(graph, supplied, ["opacity"]);
  return { graph, first: first.id, second: second.id, outer: outer.id,
    occurrence: occurrence.id, collection: collection.id, dark };
}

function nestedFields(graph, occurrence) {
  const [nested] = graph.getChildren(occurrence);
  const [label, slot] = graph.getChildren(nested.id);
  const { r, g, b } = label.fills[0].color;
  return {
    component: instanceMainComponent(graph, nested)?.id,
    text: label.text,
    modes: { ...nested.variableModes },
    color: [r, g, b],
    content: graph.getChildren(slot.id).map(({ name, type, opacity }) => [name, type, opacity]),
  };
}

export async function nestedComponentArchiveCase(equal, ids, send) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const { graph, first, second, outer, occurrence, collection, dark } = nestedFixture(ids);
  const initial = (await figFormat.writeDocument(graph)).data;
  const archive = await openArchive(initial);
  const reference = await openArchive(initial);
  const session = bindDocument("nested components", archive.graph);
  const writer = session.attach("writer");
  const source = createEditor({ graph: reference.graph });
  const api = new FigmaAPI(reference.graph, { flushComponentSync: source.flushComponentSync });
  const current = () => nestedFields(archive.graph, occurrence);
  const compare = (actual = current()) => equal(actual, nestedFields(reference.graph, occurrence));
  const checkArchive = async () => {
    const reopened = await openArchive((await archive.save()).data);
    try {
      equal(nestedFields(reopened.graph, occurrence), current());
    } finally {
      reopened.close();
    }
  };
  const checkReplay = async () => {
    const copy = await openArchive(initial);
    try {
      const playback = replay("nested components replay", session.log(), undefined, copy.graph);
      try {
        equal(nestedFields(copy.graph, occurrence), current());
      } finally {
        playback.session.close();
      }
    } finally {
      copy.close();
    }
  };
  const step = (intent, edit) => {
    const id = archive.graph.getChildren(occurrence)[0].id;
    const before = writer.snapshot().revision;
    const result = send(writer, { ...intent, id });
    source.recordEdit({ label: intent.kind, selection: "keep" }, () => {
      edit(api.getNodeById(id));
      source.runLayoutForNode(id);
    });
    source.flushComponentSync();
    equal(result.revision, before + 1);
    compare();
    send(writer, undo);
    source.undo.undo();
    source.flushComponentSync();
    compare();
    send(writer, redo);
    source.undo.redo();
    source.flushComponentSync();
    compare();
  };
  try {
    compare();
    const before = current();
    equal([before.component, before.text, before.modes[collection], before.color, before.content],
      [first, "Override", dark, [0, 0, 1], [["Supplied", "RECTANGLE", 0.5]]]);
    step({ kind: "instanceSwap", componentId: second }, nested => nested.swapComponent(api.getNodeById(second)));
    equal(current().component, second);
    equal(current().content.map(n => n[0]), ["Supplied"]);
    let detected = false;
    try {
      compare({ ...current(), content: [] });
    } catch {
      detected = true;
    }
    equal(detected, true);
    await checkArchive();
    await checkReplay();
    step({ kind: "instanceReset" }, nested => nested.removeOverrides());
    const reset = current();
    equal([reset.component, reset.text, reset.modes, reset.color, reset.content],
      [first, "Default", {}, [1, 0, 0], [["Supplied", "RECTANGLE", 1]]]);
    await checkArchive();
    await checkReplay();
    const created = send(writer, { kind: "instanceCreate", componentId: outer }).created;
    send(writer, { kind: "instanceSwap", id: archive.graph.getChildren(created)[0].id, componentId: second });
    const copy = await openArchive(initial);
    try {
      const playback = replay("created nested instance replay", session.log(), undefined, copy.graph);
      try {
        const [replayed] = playback.views.get("writer").snapshot().selection;
        equal(replayed === created, false);
        equal(nestedFields(copy.graph, replayed), nestedFields(archive.graph, created));
      } finally {
        playback.session.close();
      }
    } finally {
      copy.close();
    }
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
    archive.close();
    reference.close();
  }
}
