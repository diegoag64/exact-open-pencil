import { createEditor, getNodeEditCapability } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import { populateFigInternalPages } from "../../node_modules/@open-pencil/core/dist/kiwi/fig/session/document-state.js";
import { parseFigBuffer, patchFigArchive, readStreamBytes } from "@open-pencil/fig";
import { stringToGuid } from "@open-pencil/kiwi/fig/guid";
import {
  materializeLibraryAsset, publishLibraryInDocument, readPublishedLibraryRevision, serializeLibraryRevision,
  updateLibraryDefinitions,
} from "@open-pencil/core/library";
import { SceneGraph } from "@open-pencil/scene-graph";
import { componentPropertyDefinitions, createComponentPropertyId, exposedInstances } from "@open-pencil/scene-graph/components";
import { canCreateInstance, hasLayerOverride, instanceMainComponent, recordInstanceOverride } from "@open-pencil/scene-graph/instances";
import { clearSlotContent, instanceSlotFrames, slotPropertyId, slotScope } from "@open-pencil/scene-graph/slots";
import { projectPropertyControls } from "../../engine/components.mjs";
import { applyPublicationKeys, publishedSwapIds, publishLocalLibrary } from "../../engine/library-publication.mjs";
import { receive } from "../../engine/projection.mjs";
import { bindDocument, replay } from "../../engine/session.mjs";
import { librarySwapFixture } from "./library-swap.mjs";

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

function visibilityFixture(ids, withMark = false) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const component = graph.createNode("COMPONENT", page.id, { name: "Badge component", width: 80, height: 60 });
  const badge = graph.createNode("RECTANGLE", component.id, { name: "Badge", width: 48, height: 32 });
  const icon = graph.createNode("RECTANGLE", component.id, { name: "Icon", width: 12, height: 12 });
  const mark = withMark && graph.createNode("RECTANGLE", component.id, { name: "Mark", visible: false });
  const locked = graph.createNode("RECTANGLE", component.id, { name: "Accent", locked: true });
  const frame = graph.createNode("FRAME", component.id, { locked: true });
  const inside = graph.createNode("RECTANGLE", frame.id, {});
  const inherited = graph.createInstance(component.id, page.id);
  const overridden = graph.createInstance(component.id, page.id);
  const protectedComponent = graph.createNode("COMPONENT", page.id, { librarySource: {
    readOnly: true, sourceNodeId: "source",
    identity: { libraryId: "library", assetKey: "badge", revisionId: "v1" },
  } });
  const protectedBadge = graph.createNode("RECTANGLE", protectedComponent.id, {});
  return { graph, component, badge, icon, mark, locked, inside, inherited, overridden, protectedComponent, protectedBadge };
}

function visibilityState(graph, { component, badge, inherited, overridden }) {
  return {
    definition: graph.getNode(component.id).componentPropertyDefinitions.map(({ name, type, defaultValue }) =>
      [name, type, defaultValue]),
    reference: graph.getNode(badge.id).componentPropertyReferences.map(({ field }) => field),
    layers: [graph.getNode(badge.id).visible, ...[inherited, overridden].map(({ id }) =>
      graph.getChildren(id)[0].visible)],
    assignment: Object.values(graph.getNode(overridden.id).componentPropertyAssignments),
  };
}

function visibilityCase(equal, ids, send, save) {
  const port = visibilityFixture(ids), core = visibilityFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("visibility", port.graph);
  const writer = session.attach("writer");
  const expose = { kind: "componentPropertyExpose", id: port.badge.id, name: "Show badge" };
  const change = { kind: "componentPropertyDefault", id: port.component.id, value: "false" };
  const assign = { kind: "instancePropertySet", id: port.overridden.id, value: "true" };
  const snapshot = () => visibilityState(port.graph, port);
  const compare = () => {
    source.flushComponentSync();
    equal(snapshot(), visibilityState(core.graph, core));
  };
  const step = (intent, direct, visible) => {
    const before = snapshot(), revision = writer.snapshot().revision;
    const result = send(writer, intent);
    direct();
    compare();
    const after = snapshot();
    equal(result.revision, revision + 1);
    equal(after.layers, visible);
    send(writer, undo);
    source.undo.undo();
    compare();
    equal(snapshot(), before);
    send(writer, redo);
    source.undo.redo();
    compare();
    equal(snapshot(), after);
    return result.propertyId;
  };
  try {
    let coreId;
    const propertyId = step(expose, () => {
      coreId = source.exposeComponentProperty(core.badge.id, "VISIBLE", expose.name);
    }, [true, true, true]);
    equal(propertyId.startsWith("prop:"), true);
    const state = writer.snapshot();
    for (const [intent, reason] of [
      [{ ...expose, name: "  " }, "invalid"],
      [{ ...expose, name: " Show badge " }, "invalid"],
      [{ ...expose, id: port.component.id }, "invalid"],
      [{ ...expose, id: "missing" }, "unknown-layer"],
      [{ ...expose, id: port.graph.getChildren(port.inherited.id)[0].id }, "invalid"],
      [{ ...expose, id: port.protectedBadge.id }, "library-definition"],
      [{ ...change, id: port.protectedComponent.id, propertyId }, "library-definition"],
      [{ ...change, propertyId, value: true }, "invalid"],
      [{ ...assign, propertyId: "missing" }, "invalid"],
      [{ ...assign, id: port.component.id, propertyId }, "invalid"],
    ]) equal(writer.apply(writer.request(intent)).reason, reason);
    equal(writer.snapshot(), state);
    step({ ...change, propertyId }, () => {
      source.setComponentPropertyDefault(core.component.id, coreId, change.value);
    }, [false, false, false]);
    step({ ...assign, propertyId }, () => {
      source.setInstanceComponentProperty(core.overridden.id, coreId, assign.value);
    }, [false, false, true]);
    const beforeNoOp = writer.snapshot();
    send(writer, { ...change, propertyId });
    send(writer, { ...assign, propertyId });
    equal(writer.snapshot(), beforeNoOp);
    const copy = visibilityFixture(ids);
    const playback = replay("visibility replay", session.log(), undefined, copy.graph);
    try {
      const [definition] = copy.graph.getNode(copy.component.id).componentPropertyDefinitions;
      equal(definition.id !== propertyId, true);
      equal(copy.graph.getNode(copy.badge.id).componentPropertyReferences, [{ propertyId: definition.id, field: "VISIBLE" }]);
      equal(copy.graph.getNode(copy.overridden.id).componentPropertyAssignments, { [definition.id]: "true" });
      equal(visibilityState(copy.graph, copy), snapshot());
    } finally {
      playback.session.close();
    }
    if (save) return save(port, snapshot());
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export function visibilityArchiveCase(equal, ids, send) {
  return visibilityCase(equal, ids, send, async (port, expected) => {
    const { openArchive } = await import("../../engine/archive.mjs");
    const reopened = await openArchive((await figFormat.writeDocument(port.graph)).data);
    try {
      equal(visibilityState(reopened.graph, port), expected);
      const [definition] = reopened.graph.getNode(port.component.id).componentPropertyDefinitions;
      equal(reopened.graph.getNode(port.badge.id).componentPropertyReferences, [{ propertyId: definition.id, field: "VISIBLE" }]);
      equal(reopened.graph.getNode(port.overridden.id).componentPropertyAssignments, { [definition.id]: "true" });
    } finally {
      reopened.close();
    }
  });
}

export async function linkedVisibilityArchiveCase(equal, ids, send) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const port = visibilityFixture(ids), core = visibilityFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("linked visibility", port.graph);
  const writer = session.attach("writer");
  const { component, badge, icon, overridden, inherited } = port;
  const read = graph => {
    const [definition] = graph.getNode(component.id).componentPropertyDefinitions;
    return {
      ...visibilityState(graph, port),
      bindings: [badge, icon].map(layer => graph.getNode(layer.id).componentPropertyReferences
        .map(ref => [ref.field, ref.propertyId === definition.id])),
      inherited: graph.getNode(inherited.id).componentPropertyAssignments,
      override: graph.getNode(overridden.id).componentPropertyAssignments[definition.id],
      icons: [component, inherited, overridden].map(layer => graph.getChildren(layer.id)[1].visible),
    };
  };
  const compare = async linked => {
    source.flushComponentSync();
    const { undo, redo } = writer.snapshot();
    equal([undo, redo], [source.undo.undoLabel, source.undo.redoLabel]);
    const expected = read(core.graph);
    equal(expected.layers, [true, true, false]);
    equal(expected.icons, [true, true, !linked]);
    equal(expected.inherited, {});
    equal(expected.override, "false");
    equal(expected.bindings, [[["VISIBLE", true]], linked ? [["VISIBLE", true]] : []]);
    equal(read(port.graph), expected);
    const reference = await parseFigFile((await figFormat.writeDocument(core.graph)).data);
    const copy = await openArchive((await figFormat.writeDocument(port.graph)).data);
    try {
      equal(read(reference), expected);
      equal(read(copy.graph), expected);
      if (linked) {
        // FIG import also records the assigned visibility on the instance layer.
        const editor = createEditor({ graph: reference });
        const reopened = bindDocument("reopened visibility", copy.graph);
        try {
          const [property] = copy.graph.getNode(component.id).componentPropertyDefinitions;
          equal(editor.bindComponentProperty(icon.id, "VISIBLE", null), true);
          editor.flushComponentSync();
          send(reopened.attach("writer"), {
            kind: "componentVisibilityUnbind", id: component.id, propertyId: property.id, layerId: icon.id,
          });
          equal(read(reference), { ...expected, bindings: [[["VISIBLE", true]], []] });
          equal(read(copy.graph), read(reference));
        } finally {
          reopened.close();
          editor.dispose();
          editor.releaseGraphResources();
        }
      }
    } finally {
      copy.close();
    }
  };
  try {
    const name = "Show badge";
    const coreId = source.exposeComponentProperty(core.badge.id, "VISIBLE", name);
    source.setInstanceComponentProperty(core.overridden.id, coreId, "false");
    const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: badge.id, name });
    send(writer, { kind: "instancePropertySet", id: overridden.id, propertyId, value: "false" });
    const bind = { kind: "componentVisibilityBind", id: component.id, propertyId, layerId: icon.id };
    const controls = access => projectPropertyControls(port.graph, component.parentId, component, {
      access, componentPropertyDefinitions: component.componentPropertyDefinitions,
    }).properties[0];
    equal(controls("edit").linkable.map(layer => layer.id), [icon.id]);
    equal(controls("read").linkable, undefined);
    const reader = session.attach("reader", "read");
    equal(reader.apply(reader.request(bind)).reason, "forbidden");
    const before = writer.snapshot();
    for (const layer of [badge, port.locked, port.inside, inherited, port.protectedBadge]) {
      equal(writer.apply(writer.request({ ...bind, layerId: layer.id })).reason, "invalid");
    }
    equal(writer.apply(writer.request({ ...bind, propertyId: "missing" })).reason, "invalid");
    equal(writer.apply(writer.request({ ...bind, id: port.protectedComponent.id })).reason, "library-definition");
    equal(writer.snapshot(), before);
    equal(source.bindComponentProperty(core.icon.id, "VISIBLE", coreId), true);
    equal(send(writer, bind).revision, before.revision + 1);
    equal(controls("edit").linkable, []);
    await compare(true);
    send(writer, undo);
    source.undo.undo();
    await compare(false);
    send(writer, redo);
    source.undo.redo();
    source.flushComponentSync();
    equal(read(port.graph), read(core.graph));
    const detach = { ...bind, kind: "componentVisibilityUnbind" };
    const linked = writer.snapshot();
    equal(source.bindComponentProperty(core.icon.id, "VISIBLE", null), true);
    source.flushComponentSync();
    equal(read(core.graph).icons, [true, true, true]);
    equal(send(writer, detach).revision, linked.revision + 1);
    await compare(false);
    equal(controls("edit").linkable.map(layer => layer.id), [icon.id]);
    equal(controls("edit").detachable.map(layer => layer.id), [badge.id]);
    equal(writer.apply(writer.request(detach)).reason, "invalid");
    send(writer, undo);
    source.undo.undo();
    await compare(true);
    equal(controls("edit").detachable.map(layer => layer.id), [badge.id, icon.id]);
    equal(controls("read").detachable, undefined);
    equal(reader.apply(reader.request(detach)).reason, "forbidden");
    const restored = writer.snapshot();
    for (const layer of [icon, component]) {
      port.graph.updateNode(layer.id, { locked: true });
      equal(controls("edit").detachable.some(candidate => candidate.id === icon.id), false);
      equal(writer.apply(writer.request(detach)).reason, "invalid");
      port.graph.updateNode(layer.id, { locked: false });
    }
    equal(writer.apply(writer.request({ ...detach, propertyId: "missing" })).reason, "invalid");
    equal(writer.apply(writer.request({ ...detach, id: port.protectedComponent.id })).reason, "library-definition");
    equal(writer.snapshot(), restored);
    send(writer, redo);
    source.undo.redo();
    await compare(false);
    equal(component.componentPropertyDefinitions[0].id, propertyId);
    const copy = visibilityFixture(ids);
    const playback = replay("linked replay", session.log(), undefined, copy.graph);
    try {
      equal(read(copy.graph), read(port.graph));
    } finally {
      playback.session.close();
    }
    // A stale row must not detach Icon after it starts following a different Boolean.
    const other = send(writer, { kind: "componentPropertyExpose", id: icon.id, name: "Show icon" });
    const rebound = writer.snapshot();
    equal(writer.apply(writer.request(detach)).reason, "invalid");
    equal(writer.snapshot(), rebound);
    equal(icon.componentPropertyReferences, [{ propertyId: other.propertyId, field: "VISIBLE" }]);
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export async function moveVisibilityArchiveCase(equal, ids, send) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const port = visibilityFixture(ids, true), core = visibilityFixture(ids, true);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("move visibility", port.graph);
  const writer = session.attach("writer");
  const { component, badge, icon, mark, inherited, overridden } = port;
  const read = graph => {
    const definitions = graph.getNode(component.id).componentPropertyDefinitions;
    const index = id => definitions.findIndex(def => def.id === id);
    return {
      properties: definitions.map(def => [def.name, def.type, def.defaultValue]),
      bindings: [badge, icon, mark].map(layer => graph.getNode(layer.id).componentPropertyReferences
        .map(ref => [ref.field, index(ref.propertyId)])),
      assignments: [inherited, overridden].map(layer =>
        Object.entries(graph.getNode(layer.id).componentPropertyAssignments).map(([id, value]) => [index(id), value]).sort()),
      visible: [component, inherited, overridden].map(layer => graph.getChildren(layer.id).slice(0, 3).map(child => child.visible)),
    };
  };
  const compare = async moved => {
    source.flushComponentSync();
    const { undo, redo } = writer.snapshot();
    equal([undo, redo], [source.undo.undoLabel, source.undo.redoLabel]);
    const expected = read(core.graph);
    const defaults = [true, !moved, false];
    equal(expected, {
      properties: [["Show badge", "BOOLEAN", "true"], ["Show mark", "BOOLEAN", "false"]],
      bindings: [0, moved ? 1 : 0, 1].map(index => [["VISIBLE", index]]),
      assignments: [[], [[0, "false"], [1, "true"]]],
      visible: [defaults, defaults, [false, moved, true]],
    });
    equal(read(port.graph), expected);
    const reference = await parseFigFile((await figFormat.writeDocument(core.graph)).data);
    const copy = await openArchive((await figFormat.writeDocument(port.graph)).data);
    try {
      equal(read(reference), expected);
      equal(read(copy.graph), read(reference));
    } finally {
      copy.close();
    }
  };
  try {
    const expose = (layer, name, value) => {
      const coreId = source.exposeComponentProperty(layer.id, "VISIBLE", name);
      source.setInstanceComponentProperty(overridden.id, coreId, value);
      const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: layer.id, name });
      send(writer, { kind: "instancePropertySet", id: overridden.id, propertyId, value });
      return { coreId, propertyId };
    };
    const first = expose(badge, "Show badge", "false");
    const second = expose(mark, "Show mark", "true");
    const bind = { kind: "componentVisibilityBind", id: component.id, layerId: icon.id };
    const move = { ...bind, fromPropertyId: first.propertyId, propertyId: second.propertyId };
    equal(writer.apply(writer.request(move)).reason, "invalid");
    equal(source.bindComponentProperty(icon.id, "VISIBLE", first.coreId), true);
    send(writer, { ...bind, propertyId: first.propertyId });
    await compare(false);
    const before = writer.snapshot();
    const reader = session.attach("reader", "read");
    equal(reader.apply(reader.request(move)).reason, "forbidden");
    for (const locked of [component, icon]) {
      port.graph.updateNode(locked.id, { locked: true });
      equal(writer.apply(writer.request(move)).reason, "invalid");
      port.graph.updateNode(locked.id, { locked: false });
    }
    for (const patch of [{ fromPropertyId: "missing" }, { propertyId: "missing" }, { propertyId: first.propertyId }])
      equal(writer.apply(writer.request({ ...move, ...patch })).reason, "invalid");
    equal(writer.snapshot(), before);
    equal(source.bindComponentProperty(icon.id, "VISIBLE", second.coreId), true);
    source.flushComponentSync();
    equal(read(core.graph).visible[2], [false, true, true]);
    equal(send(writer, move).revision, before.revision + 1);
    await compare(true);
    equal(writer.apply(writer.request(move)).reason, "invalid");
    send(writer, undo);
    source.undo.undo();
    await compare(false);
    send(writer, redo);
    source.undo.redo();
    await compare(true);
    const copy = visibilityFixture(ids, true);
    const playback = replay("move replay", session.log(), undefined, copy.graph);
    try {
      equal(read(copy.graph), read(port.graph));
    } finally {
      playback.session.close();
    }
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

function textPropertyFixture(ids, lines = 1) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const component = graph.createNode("COMPONENT", page.id, {
    name: "Button component", width: 120, height: lines === 3 ? 60 : 40,
  });
  const label = graph.createNode("TEXT", component.id, {
    name: "Label", text: "Button", width: 80, height: 20, textAutoResize: "NONE",
  });
  const icon = graph.createNode("RECTANGLE", component.id, { name: "Icon", width: 16, height: 16 });
  const caption = lines >= 2 && graph.createNode("TEXT", component.id, {
    name: "Caption", text: "Caption", y: 20, width: 96, height: 20, textAutoResize: "NONE",
  });
  const other = lines === 3 && graph.createNode("TEXT", component.id, {
    name: "Other", text: "Details", y: 40, width: 100, height: 20, textAutoResize: "NONE",
  });
  const inherited = graph.createInstance(component.id, page.id);
  const overridden = graph.createInstance(component.id, page.id);
  const protectedComponent = graph.createNode("COMPONENT", page.id, { librarySource: {
    readOnly: true, sourceNodeId: "source",
    identity: { libraryId: "library", assetKey: "button", revisionId: "v1" },
  } });
  const protectedLabel = graph.createNode("TEXT", protectedComponent.id, { text: "Protected", textAutoResize: "NONE" });
  return { graph, component, label, icon, caption, other, inherited, overridden, protectedComponent, protectedLabel };
}

export async function moveTextArchiveCase(equal, ids, send) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const fixture = () => {
    const nodes = textPropertyFixture(ids, 3);
    const { graph, label, caption, other, overridden } = nodes;
    const editor = createEditor({ graph });
    const first = editor.exposeComponentProperty(label.id, "TEXT", "Label");
    const second = editor.exposeComponentProperty(other.id, "TEXT", "Other");
    editor.setInstanceComponentProperty(overridden.id, first, "Upgrade");
    editor.setInstanceComponentProperty(overridden.id, second, "More");
    equal(editor.bindComponentProperty(caption.id, "TEXT", first), true);
    editor.flushComponentSync();
    editor.dispose();
    return nodes;
  };
  const { graph, component, label, caption, other, inherited, overridden } = fixture();
  const core = fixture();
  const definitions = graph => graph.getNode(component.id).componentPropertyDefinitions;
  const read = graph => {
    const properties = definitions(graph);
    const index = id => properties.findIndex(def => def.id === id);
    return {
      defaults: properties.map(def => [def.name, def.type, def.defaultValue]),
      bindings: [label, caption, other].map(layer => graph.getNode(layer.id).componentPropertyReferences
        .map(ref => [ref.field, index(ref.propertyId)])),
      assignments: [inherited, overridden].map(layer => Object.entries(graph.getNode(layer.id).componentPropertyAssignments)
        .map(([id, value]) => [index(id), value]).sort()),
      lines: [component, inherited, overridden].map(layer => graph.getChildren(layer.id)
        .filter(child => child.type === "TEXT").map(child => [child.text, child.width, child.height])),
    };
  };
  const exercise = async (reference, port) => {
    const editor = createEditor({ graph: reference });
    const session = bindDocument("move text", port);
    const view = session.attach("writer");
    const [from, to] = definitions(port);
    const move = { kind: "componentTextBind", id: component.id, layerId: caption.id,
      propertyId: to.id, fromPropertyId: from.id };
    const compare = async moved => {
      editor.flushComponentSync();
      const { undo, redo } = view.snapshot();
      equal([undo, redo], [editor.undo.undoLabel, editor.undo.redoLabel]);
      const expected = read(reference);
      equal(expected, {
        defaults: [["Label", "TEXT", "Button"], ["Other", "TEXT", "Details"]],
        bindings: [0, moved ? 1 : 0, 1].map(index => [["TEXT", index]]),
        assignments: [[], [[0, "Upgrade"], [1, "More"]]],
        lines: [["Button", "Details"], ["Button", "Details"], ["Upgrade", "More"]].map(([first, second]) =>
          [[first, 80, 20], [moved ? second : first, 96, 20], [second, 100, 20]]),
      });
      equal(read(port), expected);
      const reopened = await parseFigFile((await figFormat.writeDocument(reference)).data);
      const copy = await openArchive((await figFormat.writeDocument(port)).data);
      try {
        equal(read(reopened), expected);
        equal(read(copy.graph), read(reopened));
      } finally {
        copy.close();
      }
    };
    try {
      await compare(false);
      const pending = view.request(move);
      const before = view.snapshot();
      const reader = session.attach("reader", "read");
      equal(reader.apply(reader.request(move)).reason, "forbidden");
      for (const locked of [component, caption]) {
        port.updateNode(locked.id, { locked: true });
        equal(view.apply(view.request(move)).reason, "invalid");
        port.updateNode(locked.id, { locked: false });
      }
      const references = port.getNode(caption.id).componentPropertyReferences;
      for (const stale of [[], [...references, ...references]]) {
        port.updateNode(caption.id, { componentPropertyReferences: stale });
        equal(view.apply(view.request(move)).reason, "invalid");
      }
      port.updateNode(caption.id, { componentPropertyReferences: references });
      for (const patch of [{ fromPropertyId: "missing" }, { fromPropertyId: to.id }, { propertyId: from.id },
        { propertyId: "missing" }, { fromPropertyId: undefined }, { fromPropertyId: null }])
        equal(view.apply(view.request({ ...move, ...patch })).reason, "invalid");
      equal(view.snapshot(), before);
      equal(editor.bindComponentProperty(caption.id, "TEXT", definitions(reference)[1].id), true);
      editor.flushComponentSync();
      equal(read(reference).lines[2][1], ["More", 96, 20]);
      equal(send(view, move).revision, 1);
      await compare(true);
      equal(view.apply(pending).reason, "stale");
      equal(view.apply(view.request(move)).reason, "invalid");
      equal(send(view, undo).revision, 2);
      editor.undo.undo();
      await compare(false);
      equal(send(view, redo).revision, 3);
      editor.undo.redo();
      await compare(true);
    } finally {
      session.close();
      editor.dispose();
      editor.releaseGraphResources();
    }
  };
  const reference = await parseFigFile((await figFormat.writeDocument(core.graph)).data);
  const archive = await openArchive((await figFormat.writeDocument(graph)).data);
  try {
    await exercise(reference, archive.graph);
    await exercise(core.graph, graph);
  } finally {
    archive.close();
  }
}

export async function linkTextArchiveCase(equal, ids, send) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const port = textPropertyFixture(ids, 2), core = textPropertyFixture(ids, 2);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("link text", port.graph);
  const writer = session.attach("writer");
  const { component, label, caption, inherited, overridden } = port;
  const read = graph => {
    const [def] = graph.getNode(component.id).componentPropertyDefinitions;
    return {
      definition: [def.name, def.type, def.defaultValue],
      bindings: [label, caption].map(layer => graph.getNode(layer.id).componentPropertyReferences
        .map(ref => [ref.field, ref.propertyId === def.id])),
      assignments: [inherited, overridden].map(layer => graph.getNode(layer.id).componentPropertyAssignments[def.id]),
      text: [component, inherited, overridden].map(layer => graph.getChildren(layer.id)
        .filter(child => child.type === "TEXT").map(child => [child.text, child.width, child.height])),
    };
  };
  const live = { editor: source, view: writer, graph: port.graph };
  const compare = async (linked, { editor, view, graph } = live, unboundText = "Caption") => {
    editor.flushComponentSync();
    const { undo, redo } = view.snapshot();
    equal([undo, redo], [editor.undo.undoLabel, editor.undo.redoLabel]);
    const expected = read(editor.graph);
    equal(expected, {
      definition: ["Label", "TEXT", "Button"],
      bindings: [[["TEXT", true]], linked ? [["TEXT", true]] : []],
      assignments: [undefined, "Upgrade"],
      text: ["Button", "Button", "Upgrade"].map(value => [[value, 80, 20], [linked ? value : unboundText, 96, 20]]),
    });
    equal(read(graph), expected);
    const reference = await parseFigFile((await figFormat.writeDocument(editor.graph)).data);
    const copy = await openArchive((await figFormat.writeDocument(graph)).data);
    try {
      equal(read(reference), expected);
      equal(read(copy.graph), read(reference));
    } finally {
      copy.close();
    }
  };
  try {
    const coreId = source.exposeComponentProperty(label.id, "TEXT", "Label");
    source.exposeComponentProperty(port.icon.id, "VISIBLE", "Show icon");
    source.setInstanceComponentProperty(overridden.id, coreId, "Upgrade");
    const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: label.id, field: "TEXT", name: "Label" });
    const visibility = send(writer, { kind: "componentPropertyExpose", id: port.icon.id, name: "Show icon" });
    send(writer, { kind: "instancePropertySet", id: overridden.id, propertyId, value: "Upgrade" });
    const bind = { kind: "componentTextBind", id: component.id, layerId: caption.id, propertyId };
    const controls = access => projectPropertyControls(port.graph, component.parentId, component, {
      access, componentPropertyDefinitions: component.componentPropertyDefinitions,
    }).properties[0];
    await compare(false);
    equal(source.bindComponentProperty(caption.id, "TEXT", coreId), true);
    source.flushComponentSync();
    equal(read(core.graph).text[2][1], ["Upgrade", 96, 20]);
    equal(controls("edit").linkable.map(layer => layer.id), [caption.id]);
    equal(controls("read").linkable, undefined);
    const reader = session.attach("reader", "read");
    equal(reader.apply(reader.request(bind)).reason, "forbidden");
    const before = writer.snapshot();
    for (const locked of [component, caption]) {
      port.graph.updateNode(locked.id, { locked: true });
      equal(controls("edit").linkable, []);
      equal(writer.apply(writer.request(bind)).reason, "invalid");
      port.graph.updateNode(locked.id, { locked: false });
    }
    const textPathData = {
      network: { vertices: [{ x: 0, y: 10 }, { x: 96, y: 10 }], segments: [], regions: [] },
      normalizedSize: { x: 96, y: 20 }, tValue: 0, forward: true,
    };
    port.graph.updateNode(caption.id, { textPathData });
    equal(controls("edit").linkable, []);
    equal(writer.apply(writer.request(bind)).reason, "invalid");
    equal([caption.text, caption.textPathData], ["Caption", textPathData]);
    port.graph.updateNode(caption.id, { textPathData: null });
    for (const layer of [label, port.icon, port.protectedLabel, port.graph.getChildren(inherited.id)[2]])
      equal(writer.apply(writer.request({ ...bind, layerId: layer.id })).reason, "invalid");
    equal(writer.apply(writer.request({ ...bind, propertyId: "missing" })).reason, "invalid");
    equal(writer.apply(writer.request({ ...bind, propertyId: visibility.propertyId })).reason, "invalid");
    equal(writer.apply(writer.request({ ...bind, id: port.protectedComponent.id })).reason, "library-definition");
    equal(writer.snapshot(), before);
    equal(send(writer, bind).revision, before.revision + 1);
    equal(controls("edit").linkable, []);
    equal(writer.apply(writer.request(bind)).reason, "invalid");
    await compare(true);
    send(writer, undo);
    source.undo.undo();
    await compare(false);
    send(writer, redo);
    source.undo.redo();
    await compare(true);
    const detach = { ...bind, kind: "componentTextUnbind" };
    const checkDetach = async pair => {
      const { editor, view, graph } = pair;
      const [definition] = graph.getNode(component.id).componentPropertyDefinitions;
      const request = { ...detach, propertyId: definition.id };
      const pending = view.request(request);
      const revision = view.snapshot().revision;
      equal(editor.bindComponentProperty(caption.id, "TEXT", null), true);
      editor.flushComponentSync();
      equal(read(editor.graph).text[2], [["Upgrade", 80, 20], ["Button", 96, 20]]);
      equal(send(view, request).revision, revision + 1);
      await compare(false, pair, "Button");
      equal(view.apply(pending).reason, "stale");
      equal(view.apply(view.request(request)).reason, "invalid");
      send(view, undo);
      editor.undo.undo();
      await compare(true, pair);
      send(view, redo);
      editor.undo.redo();
      await compare(false, pair, "Button");
    };
    const reference = await parseFigFile((await figFormat.writeDocument(core.graph)).data);
    const archive = await openArchive((await figFormat.writeDocument(port.graph)).data);
    const editor = createEditor({ graph: reference });
    const reopened = bindDocument("imported text", archive.graph);
    try {
      const imported = { editor, view: reopened.attach("writer"), graph: archive.graph };
      await compare(true, imported);
      await checkDetach(imported);
    } finally {
      reopened.close();
      archive.close();
      editor.dispose();
      editor.releaseGraphResources();
    }
    const linked = writer.snapshot();
    equal(controls("edit").detachable.map(layer => layer.id), [label.id, caption.id]);
    // Layers named after their text can both take the property's default as their name.
    port.graph.updateNode(label.id, { name: "Button" });
    equal(controls("edit").detachable, [
      { id: label.id, name: "1. Button" }, { id: caption.id, name: "2. Button" },
    ]);
    port.graph.updateNode(label.id, { name: "Label" });
    equal(controls("read").detachable, undefined);
    equal(reader.apply(reader.request(detach)).reason, "forbidden");
    for (const locked of [component, caption]) {
      port.graph.updateNode(locked.id, { locked: true });
      equal(controls("edit").detachable.some(layer => layer.id === caption.id), false);
      equal(writer.apply(writer.request(detach)).reason, "invalid");
      port.graph.updateNode(locked.id, { locked: false });
    }
    port.graph.updateNode(caption.id, { textPathData });
    equal(controls("edit").detachable.map(layer => layer.id), [label.id]);
    equal(writer.apply(writer.request(detach)).reason, "invalid");
    equal([caption.text, caption.textPathData], ["Button", textPathData]);
    port.graph.updateNode(caption.id, { textPathData: null });
    const references = caption.componentPropertyReferences;
    port.graph.updateNode(caption.id, { componentPropertyReferences: [...references, ...references] });
    equal(controls("edit").detachable.map(layer => layer.id), [label.id]);
    equal(writer.apply(writer.request(detach)).reason, "invalid");
    port.graph.updateNode(caption.id, { componentPropertyReferences: references });
    for (const invalid of [{ propertyId: "missing" }, { propertyId: visibility.propertyId },
      { layerId: port.graph.getChildren(overridden.id)[2].id }, { layerId: port.protectedLabel.id }])
      equal(writer.apply(writer.request({ ...detach, ...invalid })).reason, "invalid");
    equal(writer.apply(writer.request({ ...detach, id: port.protectedComponent.id })).reason, "library-definition");
    equal(writer.snapshot(), linked);
    await checkDetach(live);
    equal(controls("edit").detachable.map(layer => layer.id), [label.id]);
    equal(controls("edit").linkable.map(layer => layer.id), [caption.id]);
    const copy = textPropertyFixture(ids, 2);
    const playback = replay("link text replay", session.log(), undefined, copy.graph);
    try {
      equal(read(copy.graph), read(port.graph));
    } finally {
      playback.session.close();
    }
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

function textPropertyState(graph, { component, label, inherited, overridden }) {
  return {
    definition: graph.getNode(component.id).componentPropertyDefinitions.map(({ name, type, defaultValue }) =>
      [name, type, defaultValue]),
    reference: graph.getNode(label.id).componentPropertyReferences.map(({ field }) => field),
    layers: [graph.getNode(label.id).text, ...[inherited, overridden].map(({ id }) =>
      graph.getChildren(id)[0].text)],
    assignment: Object.values(graph.getNode(overridden.id).componentPropertyAssignments),
  };
}

function textPropertyCase(equal, ids, send, save) {
  const port = textPropertyFixture(ids), core = textPropertyFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("text property", port.graph);
  const writer = session.attach("writer");
  const expose = { kind: "componentPropertyExpose", id: port.label.id, field: "TEXT", name: "Label" };
  const change = { kind: "componentPropertyDefault", id: port.component.id, value: "Continue" };
  const followUp = { kind: "componentPropertyDefault", id: port.component.id, value: "Proceed" };
  const assign = { kind: "instancePropertySet", id: port.overridden.id, value: "Upgrade" };
  const snapshot = () => textPropertyState(port.graph, port);
  const compare = () => {
    source.flushComponentSync();
    equal(snapshot(), textPropertyState(core.graph, core));
  };
  const step = (intent, direct, texts) => {
    const before = snapshot(), revision = writer.snapshot().revision;
    const result = send(writer, intent);
    direct();
    compare();
    const after = snapshot();
    equal(result.revision, revision + 1);
    equal(after.layers, texts);
    send(writer, undo);
    source.undo.undo();
    compare();
    equal(snapshot(), before);
    send(writer, redo);
    source.undo.redo();
    compare();
    equal(snapshot(), after);
    return result.propertyId;
  };
  try {
    let coreId;
    const propertyId = step(expose, () => {
      coreId = source.exposeComponentProperty(core.label.id, "TEXT", expose.name);
    }, ["Button", "Button", "Button"]);
    equal(propertyId.startsWith("prop:"), true);
    const state = writer.snapshot();
    for (const [intent, reason] of [
      [{ ...expose, name: "  " }, "invalid"],
      [{ ...expose, name: " Label " }, "invalid"],
      [{ kind: "componentVisibilityBind", id: port.component.id, layerId: port.icon.id, propertyId }, "invalid"],
      [{ kind: "componentVisibilityUnbind", id: port.component.id, layerId: port.label.id, propertyId }, "invalid"],
      [{ ...expose, field: "INSTANCE_SWAP", name: "Other" }, "invalid"],
      [{ ...expose, field: "", name: "Other" }, "invalid"],
      [{ ...expose, id: port.icon.id, name: "Icon text" }, "invalid"],
      [{ ...expose, id: port.component.id, name: "Self" }, "invalid"],
      [{ ...expose, id: "missing", name: "Missing" }, "unknown-layer"],
      [{ ...expose, id: port.graph.getChildren(port.inherited.id)[0].id, name: "Instance text" }, "invalid"],
      [{ ...expose, id: port.protectedLabel.id, name: "Locked" }, "library-definition"],
      [{ ...change, id: port.protectedComponent.id, propertyId }, "library-definition"],
      [{ ...change, propertyId, value: 123 }, "invalid"],
      [{ ...assign, propertyId: "missing" }, "invalid"],
      [{ ...assign, id: port.component.id, propertyId }, "invalid"],
      [{ ...assign, propertyId, value: false }, "invalid"],
    ]) equal(writer.apply(writer.request(intent)).reason, reason);
    equal(writer.snapshot(), state);
    step({ ...change, propertyId }, () => {
      source.setComponentPropertyDefault(core.component.id, coreId, change.value);
    }, ["Continue", "Continue", "Continue"]);
    step({ ...assign, propertyId }, () => {
      source.setInstanceComponentProperty(core.overridden.id, coreId, assign.value);
    }, ["Continue", "Continue", "Upgrade"]);
    step({ ...followUp, propertyId }, () => {
      source.setComponentPropertyDefault(core.component.id, coreId, followUp.value);
    }, ["Proceed", "Proceed", "Upgrade"]);
    const beforeNoOp = writer.snapshot();
    send(writer, { ...followUp, propertyId });
    send(writer, { ...assign, propertyId });
    equal(writer.snapshot(), beforeNoOp);
    const copy = textPropertyFixture(ids);
    const playback = replay("text property replay", session.log(), undefined, copy.graph);
    try {
      const [definition] = copy.graph.getNode(copy.component.id).componentPropertyDefinitions;
      equal(definition.id !== propertyId, true);
      equal(copy.graph.getNode(copy.label.id).componentPropertyReferences, [{ propertyId: definition.id, field: "TEXT" }]);
      equal(copy.graph.getNode(copy.overridden.id).componentPropertyAssignments, { [definition.id]: "Upgrade" });
      equal(textPropertyState(copy.graph, copy), snapshot());
    } finally {
      playback.session.close();
    }
    if (save) return save(port, snapshot());
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export function textPropertyArchiveCase(equal, ids, send) {
  return textPropertyCase(equal, ids, send, async (port, expected) => {
    const { openArchive } = await import("../../engine/archive.mjs");
    const reopened = await openArchive((await figFormat.writeDocument(port.graph)).data);
    try {
      equal(textPropertyState(reopened.graph, port), expected);
      const [definition] = reopened.graph.getNode(port.component.id).componentPropertyDefinitions;
      equal(reopened.graph.getNode(port.label.id).componentPropertyReferences, [{ propertyId: definition.id, field: "TEXT" }]);
      equal(reopened.graph.getNode(port.overridden.id).componentPropertyAssignments, { [definition.id]: "Upgrade" });
    } finally {
      reopened.close();
    }
  });
}

export function boundTextCase(equal, ids, send, save = false) {
  const fixture = () => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const propertyId = createComponentPropertyId();
    const component = graph.createNode("COMPONENT", page.id, {
      componentPropertyDefinitions: [{ id: propertyId, name: "Caption", type: "TEXT", defaultValue: "Buy" }],
    });
    const label = (name, bound = true) => graph.createNode("TEXT", component.id, {
      name, text: "Buy", width: 100, height: 20, textAutoResize: "NONE",
      componentPropertyReferences: bound ? [{ propertyId, field: "TEXT" }] : [],
    });
    const labels = [label("Title"), label("Caption"), label("Unbound", false)];
    const instances = [graph.createInstance(component.id, page.id), graph.createInstance(component.id, page.id)];
    return { graph, component, propertyId, labels, instances };
  };
  const port = fixture(), core = fixture();
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("bound text", port.graph);
  const writer = session.attach("writer");
  const state = (graph, { component, instances }) => ({
    defaultValue: graph.getNode(component.id).componentPropertyDefinitions[0].defaultValue,
    texts: [component, ...instances].map(({ id }) => graph.getChildren(id).map(node => node.text)),
    assignments: instances.map(({ id }) => Object.values(graph.getNode(id).componentPropertyAssignments)),
  });
  const check = (expected) => {
    source.flushComponentSync();
    equal(state(port.graph, port), expected);
    equal(state(core.graph, core), expected);
  };
  const edit = (portNode, coreNode, text, ordered = false) => {
    const before = writer.snapshot().revision;
    const change = { start: 0, end: portNode.text.length, text };
    equal(send(writer, choose(portNode.id)).reason, undefined);
    const result = send(writer, ordered
      ? { kind: "editText", id: portNode.id, text, changes: [change] }
      : { kind: "replaceText", id: portNode.id, ...change });
    equal(result.reason, undefined);
    equal(result.revision, before + 1);
    source.replaceTextMatches([{ field: "text", nodeId: coreNode.id, start: change.start, end: change.end,
      text: coreNode.text }], text, { keepCase: false });
  };
  try {
    send(writer, { kind: "instancePropertySet", id: port.instances[1].id, propertyId: port.propertyId, value: "Upgrade" });
    source.setInstanceComponentProperty(core.instances[1].id, core.propertyId, "Upgrade");
    const expected = (value, inherited, assignments) => ({
      defaultValue: value, texts: [[value, value, "Buy"], [inherited, inherited, "Buy"], ["Upgrade", "Upgrade", "Buy"]],
      assignments: [assignments, ["Upgrade"]],
    });
    const initial = expected("Buy", "Buy", []);
    const main = expected("Buy now", "Buy now", []);
    const occurrence = expected("Buy now", "Later", ["Later"]);
    check(initial);
    const before = writer.snapshot().revision;
    equal(writer.apply(writer.request({ kind: "replaceText", id: port.labels[2].id, start: 0, end: 3, text: "No" })).reason,
      "unknown-layer");
    equal(writer.snapshot().revision, before);
    edit(port.labels[0], core.labels[0], "Buy now", true);
    check(main);
    edit(port.graph.getChildren(port.instances[0].id)[0], core.graph.getChildren(core.instances[0].id)[0], "");
    check(expected("Buy now", "", [""]));
    edit(port.graph.getChildren(port.instances[0].id)[0], core.graph.getChildren(core.instances[0].id)[0], "Later");
    check(occurrence);
    const empty = expected("Buy now", "", [""]);
    for (const snapshot of [empty, main, initial]) {
      send(writer, undo);
      source.undo.undo();
      check(snapshot);
    }
    for (const snapshot of [main, empty, occurrence]) {
      send(writer, redo);
      source.undo.redo();
      check(snapshot);
    }
    if (save) return (async () => {
      const { openArchive } = await import("../../engine/archive.mjs");
      const reopened = await openArchive((await figFormat.writeDocument(port.graph)).data);
      try { equal(state(reopened.graph, port), occurrence); }
      finally { reopened.close(); }
    })();
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

function propertyRenameDeleteCase(equal, ids, send, save) {
  const port = textPropertyFixture(ids), core = textPropertyFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("property rename and delete", port.graph);
  const writer = session.attach("writer");
  const expose = { kind: "componentPropertyExpose", id: port.label.id, field: "TEXT", name: "Label" };
  const rename = { kind: "componentPropertyRename", id: port.component.id, name: " Caption " };
  const remove = { kind: "componentPropertyDelete", id: port.component.id };
  const read = ({ graph, component, label, icon, inherited, overridden }) => {
    const definitions = graph.getNode(component.id).componentPropertyDefinitions;
    const keys = new Map(definitions.map(({ id, type }) => [id, type]));
    return {
      definitions: definitions.map(({ name, type, defaultValue }) => [name, type, defaultValue]),
      references: [label, icon].map(node => graph.getNode(node.id).componentPropertyReferences
        .map(({ field, propertyId }) => [field, keys.get(propertyId) ?? propertyId])),
      assignments: [inherited, overridden].map(node => Object.fromEntries(
        Object.entries(graph.getNode(node.id).componentPropertyAssignments).map(([id, value]) =>
          [keys.get(id) ?? id, value]))),
      text: [label, ...[inherited, overridden].map(node => graph.getChildren(node.id)[0])]
        .map(node => graph.getNode(node.id).text),
    };
  };
  const compare = () => {
    source.flushComponentSync();
    equal(read(port), read(core));
  };
  const step = (intent, direct) => {
    const before = read(port), revision = writer.snapshot().revision;
    equal(send(writer, intent).revision, revision + 1);
    equal(direct(), true);
    compare();
    const after = read(port);
    send(writer, undo);
    source.undo.undo();
    compare();
    equal(read(port), before);
    send(writer, redo);
    source.undo.redo();
    compare();
    equal(read(port), after);
    return after;
  };
  try {
    const { propertyId } = send(writer, expose);
    const coreId = source.exposeComponentProperty(core.label.id, "TEXT", expose.name);
    send(writer, { kind: "componentPropertyExpose", id: port.icon.id, name: "Icon" });
    source.exposeComponentProperty(core.icon.id, "VISIBLE", "Icon");
    send(writer, { kind: "instancePropertySet", id: port.overridden.id, propertyId, value: "Upgrade" });
    source.setInstanceComponentProperty(core.overridden.id, coreId, "Upgrade");
    compare();
    const unchanged = writer.snapshot(), log = session.log();
    for (const [intent, reason] of [
      [{ ...rename, propertyId, name: " " }, "invalid"],
      [{ ...rename, propertyId, name: " Icon " }, "invalid"],
      [{ ...rename, propertyId: "missing" }, "invalid"],
      [{ ...remove, propertyId: "missing" }, "invalid"],
      [{ ...rename, propertyId, id: port.overridden.id }, "invalid"],
      [{ ...remove, propertyId, id: port.label.id }, "invalid"],
      [{ ...remove, propertyId, id: "missing" }, "unknown-layer"],
      [{ ...rename, propertyId, id: port.protectedComponent.id }, "library-definition"],
      [{ ...remove, propertyId, id: port.protectedComponent.id }, "library-definition"],
    ]) equal(writer.apply(writer.request(intent)).reason, reason);
    equal(writer.snapshot(), unchanged);
    equal(session.log(), log);

    const renamed = step({ ...rename, propertyId },
      () => source.renameComponentProperty(core.component.id, coreId, rename.name));
    equal(renamed.definitions[0], ["Caption", "TEXT", "Button"]);
    equal(port.graph.getNode(port.component.id).componentPropertyDefinitions[0].id, propertyId);
    equal(renamed.references[0], [["TEXT", "TEXT"]]);
    equal(renamed.assignments, [{}, { TEXT: "Upgrade" }]);
    equal(renamed.text, ["Button", "Button", "Upgrade"]);
    const beforeNoOp = writer.snapshot(), noOpLog = session.log();
    send(writer, { ...rename, propertyId });
    equal(writer.snapshot(), beforeNoOp);
    equal(session.log(), noOpLog);

    const deleted = step({ ...remove, propertyId },
      () => source.deleteComponentProperty(core.component.id, coreId));
    equal(deleted.definitions, [renamed.definitions[1]]);
    equal(deleted.references, [[], renamed.references[1]]);
    equal(deleted.assignments, [{}, {}]);
    equal(writer.apply(writer.request({ ...remove, propertyId })).reason, "invalid");

    function checkReplay(journal, expected, keepsProperty) {
      const copy = textPropertyFixture(ids);
      const playback = replay("property mutation replay", journal, undefined, copy.graph);
      try {
        equal(read(copy), expected);
        const definition = copy.graph.getNode(copy.component.id).componentPropertyDefinitions.find(def => def.type === "TEXT");
        if (keepsProperty) {
          equal(definition.id !== propertyId, true);
          equal(copy.graph.getNode(copy.label.id).componentPropertyReferences, [{ propertyId: definition.id, field: "TEXT" }]);
          equal(copy.graph.getNode(copy.overridden.id).componentPropertyAssignments, { [definition.id]: "Upgrade" });
        } else equal(definition, undefined);
        return copy;
      } finally {
        playback.session.close();
      }
    }
    const renamedCopy = checkReplay(noOpLog, renamed, true);
    const deletedCopy = checkReplay(session.log(), deleted, false);
    if (save) return save(read, [[renamedCopy, renamed], [deletedCopy, deleted]]);
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export function propertyRenameDeleteArchiveCase(equal, ids, send) {
  return propertyRenameDeleteCase(equal, ids, send, async (read, checkpoints) => {
    const { openArchive } = await import("../../engine/archive.mjs");
    for (const [fixture, expected] of checkpoints) {
      const reopened = await openArchive((await figFormat.writeDocument(fixture.graph)).data);
      try {
        equal(read({ ...fixture, graph: reopened.graph }), expected);
      } finally {
        reopened.close();
      }
    }
    const [[renamed]] = checkpoints;
    const otherPage = renamed.graph.addPage("Other instances");
    renamed.graph.reparentNode(renamed.overridden.id, otherPage.id);
    const { data } = await figFormat.writeDocument(renamed.graph);
    const reopened = await openArchive(data), reference = await openArchive(data);
    reference.load(otherPage.id);
    const source = createEditor({ graph: reference.graph });
    const session = bindDocument("delete on unopened page", reopened.graph);
    try {
      const writer = session.attach("writer");
      equal(reopened.graph.getNode(renamed.overridden.id), undefined);
      const { id: propertyId } = reopened.graph.getNode(renamed.component.id).componentPropertyDefinitions
        .find(def => def.type === "TEXT");
      equal(reference.graph.getNode(renamed.overridden.id).componentPropertyAssignments, { [propertyId]: "Upgrade" });
      send(writer, { kind: "componentPropertyDelete", id: renamed.component.id, propertyId });
      send(writer, { kind: "page", id: otherPage.id });
      equal(source.deleteComponentProperty(renamed.component.id, propertyId), true);
      source.flushComponentSync();
      equal(read({ ...renamed, graph: reopened.graph }), read({ ...renamed, graph: reference.graph }));
      equal(reopened.graph.getNode(renamed.overridden.id).componentPropertyAssignments, {});
      const saved = await openArchive((await reopened.save()).data);
      const savedReference = await openArchive((await figFormat.writeDocument(reference.graph)).data);
      try {
        saved.load(otherPage.id);
        savedReference.load(otherPage.id);
        equal(read({ ...renamed, graph: saved.graph }), read({ ...renamed, graph: savedReference.graph }));
        equal(saved.graph.getNode(renamed.overridden.id).componentPropertyAssignments, {});
      } finally {
        saved.close();
        savedReference.close();
      }
      send(writer, undo);
      equal(reopened.graph.getNode(renamed.overridden.id).componentPropertyAssignments, { [propertyId]: "Upgrade" });
    } finally {
      session.close();
      reopened.close();
      source.dispose();
      source.releaseGraphResources();
      reference.close();
    }
  });
}

function propertySetMutationCase(equal, ids, send) {
  const definitions = [
    { id: "prop:swap", name: "Icon", type: "INSTANCE_SWAP", defaultValue: "" },
    { id: "prop:variant", name: "State", type: "VARIANT", defaultValue: "Default", variantOptions: ["Default"] },
    { id: "prop:slot", name: "Content", type: "SLOT", defaultValue: "" },
  ];
  const fixture = () => {
    const graph = new SceneGraph(ids()), [page] = graph.getPages();
    const set = graph.createNode("COMPONENT_SET", page.id, { componentPropertyDefinitions: definitions });
    const variant = graph.createNode("COMPONENT", set.id, { componentPropertyDefinitions: [
      { id: "prop:text", name: "Local label", type: "TEXT", defaultValue: "Button" },
    ] });
    const node = graph.createNode("INSTANCE", variant.id, {
      componentPropertyReferences: [{ propertyId: "prop:swap", field: "INSTANCE_SWAP" }],
    });
    return { graph, set, node };
  };
  const port = fixture(), core = fixture();
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("set property rename and delete", port.graph);
  try {
    const writer = session.attach("writer");
    const rename = { kind: "componentPropertyRename", id: port.set.id, propertyId: "prop:swap", name: "Symbol" };
    const remove = { kind: "componentPropertyDelete", id: port.set.id, propertyId: "prop:swap" };
    const before = writer.snapshot();
    equal(source.renameComponentProperty(core.set.id, rename.propertyId, "Local label"), false);
    for (const intent of [{ ...rename, name: "Local label" }, { ...rename, propertyId: "prop:variant" },
      { ...remove, propertyId: "prop:slot" }]) equal(writer.apply(writer.request(intent)).reason, "invalid");
    equal(writer.snapshot(), before);
    send(writer, rename);
    equal(source.renameComponentProperty(core.set.id, rename.propertyId, rename.name), true);
    equal(port.set.componentPropertyDefinitions, core.set.componentPropertyDefinitions);
    equal(port.node.componentPropertyReferences, core.node.componentPropertyReferences);
    send(writer, remove);
    equal(source.deleteComponentProperty(core.set.id, remove.propertyId), true);
    equal(port.set.componentPropertyDefinitions, core.set.componentPropertyDefinitions);
    equal(port.node.componentPropertyReferences, []);
    equal(port.node.componentPropertyReferences, core.node.componentPropertyReferences);
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

function exposureFixture(ids) {
  const { graph, component, label, inherited, protectedComponent } = textPropertyFixture(ids);
  const page = graph.pageOf(component.id);
  const card = graph.createNode("COMPONENT", page, { name: "Card", width: 150, height: 60 });
  const frame = graph.createNode("FRAME", card.id, { name: "Body", width: 130, height: 50 });
  const action = graph.createInstance(component.id, frame.id);
  const locked = graph.createInstance(component.id, card.id);
  graph.updateNode(locked.id, { locked: true, isExposedInstance: true });
  const protectedAction = graph.createInstance(component.id, protectedComponent.id);
  const plain = graph.createNode("COMPONENT", page, { width: 10, height: 10 });
  const bare = graph.createInstance(plain.id, frame.id);
  return { graph, component, label, inherited, card, action, locked, protectedAction, bare };
}

function nestedExposureState(graph, { action, card }, outer) {
  const read = node => ({
    text: graph.getChildren(node.id)[0].text,
    assignments: componentPropertyDefinitions(graph, node).filter(def => def.type === "TEXT")
      .map(({ id }) => node.componentPropertyAssignments[id] ?? null),
  });
  return {
    exposed: graph.getNode(action.id).isExposedInstance,
    shown: exposedInstances(graph, graph.getNode(outer)).map(node => node.name),
    values: [read(graph.getNode(action.id)), read(graph.getChildren(graph.getChildren(outer)[0].id)[0])],
    outerComponent: graph.getNode(outer).componentId === card.id,
  };
}

async function saveNestedExposure(port, outer, expected, equal) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const reopened = await openArchive((await figFormat.writeDocument(port.graph)).data);
  try {
    equal(nestedExposureState(reopened.graph, port, outer), expected);
  } finally {
    reopened.close();
  }
}

export function nestedExposureCase(equal, ids, send, archive = false) {
  const port = exposureFixture(ids), core = exposureFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("nested exposure", port.graph);
  const writer = session.attach("writer");
  const setExposure = (id, exposed) => ({ kind: "instanceExposureSet", id, exposed });
  try {
    const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: port.label.id, field: "TEXT", name: "Label" });
    const coreProperty = source.exposeComponentProperty(core.label.id, "TEXT", "Label");
    const { created: outer } = send(writer, { kind: "instanceCreate", componentId: port.card.id });
    const coreOuter = source.createInstanceFromComponent(core.card.id, 0, 0, core.graph.pageOf(core.card.id));
    const occurrence = (graph, owner) => graph.getChildren(graph.getChildren(owner)[0].id)[0];
    const nested = occurrence(port.graph, outer);
    const coreNested = occurrence(core.graph, coreOuter);
    const assign = { kind: "instancePropertySet", id: nested.id, propertyId, value: "Upgrade" };
    const snapshot = () => nestedExposureState(port.graph, port, outer);
    const compare = () => {
      source.flushComponentSync();
      equal(snapshot(), nestedExposureState(core.graph, core, coreOuter));
    };
    const step = (intent, direct) => {
      const before = snapshot(), revision = writer.snapshot().revision;
      equal(send(writer, intent).revision, revision + 1);
      direct();
      compare();
      const after = snapshot();
      send(writer, undo);
      source.undo.undo();
      compare();
      equal(snapshot(), before);
      send(writer, redo);
      source.undo.redo();
      compare();
      equal(snapshot(), after);
    };
    const before = writer.snapshot();
    for (const [intent, reason] of [
      [assign, "invalid"],
      [setExposure(nested.id, true), "invalid"],
      [setExposure(port.inherited.id, true), "invalid"],
      [setExposure(port.bare.id, true), "invalid"],
      [setExposure(port.locked.id, false), "invalid"],
      [setExposure(port.action.id, "true"), "invalid"],
      [setExposure(port.protectedAction.id, true), "library-definition"],
      [{ ...assign, id: port.protectedAction.id }, "library-definition"],
      [setExposure("missing", true), "unknown-layer"],
      [{ ...assign, id: exposedInstances(port.graph, port.graph.getNode(outer))[0].id }, "invalid"],
    ]) equal(writer.apply(writer.request(intent)).reason, reason);
    equal(writer.snapshot(), before);
    const toggle = exposed => step(setExposure(port.action.id, exposed),
      () => equal(source.setInstanceExposed(core.action.id, exposed), true));
    toggle(true);
    equal(snapshot().shown.length, 2);
    const exposed = writer.snapshot();
    for (const invalid of [{ ...assign, propertyId: "missing" }, { ...assign, value: true }])
      equal(writer.apply(writer.request(invalid)).reason, "invalid");
    equal(writer.snapshot(), exposed);
    step(assign, () => source.setInstanceComponentProperty(coreNested.id, coreProperty, "Upgrade"));
    equal(snapshot().values, [
      { text: "Button", assignments: [null] }, { text: "Upgrade", assignments: ["Upgrade"] },
    ]);
    toggle(false);
    equal(snapshot().shown.length, 1);
    const hidden = writer.snapshot();
    equal(writer.apply(writer.request({ ...assign, value: "Hidden" })).reason, "invalid");
    equal(writer.snapshot(), hidden);
    toggle(true);
    const unchanged = writer.snapshot(), entries = session.log().length;
    send(writer, setExposure(port.action.id, true));
    send(writer, assign);
    equal(writer.snapshot(), unchanged);
    equal(session.log().length, entries);

    const newId = ids(5252);
    let replaying = false;
    const copy = exposureFixture(() => {
      const fixtureId = ids();
      return () => replaying ? newId() : fixtureId();
    });
    replaying = true;
    const playback = replay("nested exposure replay", session.log(), undefined, copy.graph);
    try {
      const replayed = playback.views.get("writer").snapshot().selection[0];
      const [definition] = copy.graph.getNode(copy.component.id).componentPropertyDefinitions;
      equal(replayed !== outer, true);
      equal(definition.id !== propertyId, true);
      equal(occurrence(copy.graph, replayed).componentPropertyAssignments, { [definition.id]: "Upgrade" });
      equal(nestedExposureState(copy.graph, copy, replayed), snapshot());
    } finally {
      playback.session.close();
    }
    if (archive) return saveNestedExposure(port, outer, snapshot(), equal);
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

function variantFixture(ids) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const axis = [{ id: "prop:state", name: "State", type: "VARIANT", defaultValue: "Default",
    variantOptions: ["Default", "Hover"] }];
  const set = graph.createNode("COMPONENT_SET", page.id, { name: "Button", width: 240, height: 60,
    componentPropertyDefinitions: axis });
  const [normal, hover] = [["Default", "Button", 1], ["Hover", "Hovered", 0.5]].map(([value, text, alpha], i) => {
    const variant = graph.createNode("COMPONENT", set.id, { name: `State=${value}`, x: i * 120,
      width: 100, height: 40, componentPropertyValues: { State: value } });
    graph.createNode("TEXT", variant.id, { name: "Label", text, width: 80, height: 20, textAutoResize: "NONE" });
    graph.createNode("RECTANGLE", variant.id, { name: "Fill", width: 16, height: 16, opacity: alpha });
    return variant;
  });
  const [inherited, overridden] = [0, 1].map(i => graph.createInstance(normal.id, page.id, { x: i * 120, y: 100 }));
  const label = graph.getChildren(overridden.id)[0].id;
  graph.updateNode(label, { text: "Custom" });
  recordInstanceOverride(graph, label, ["text"]);
  const protectedSet = graph.createNode("COMPONENT_SET", page.id, { componentPropertyDefinitions: axis, librarySource: {
    readOnly: true, sourceNodeId: "source",
    identity: { libraryId: "library", assetKey: "button", revisionId: "v1" },
  } });
  const partial = graph.createNode("COMPONENT_SET", page.id, { componentPropertyDefinitions: axis });
  graph.createNode("COMPONENT", partial.id, { locked: true, componentPropertyValues: { State: "Hover" } });
  return { graph, set, normal, hover, inherited, overridden, protectedSet, partial };
}

function variantState(graph, { set, inherited, overridden }) {
  const variants = graph.getChildren(set.id);
  return {
    definitions: graph.getNode(set.id).componentPropertyDefinitions.map(({ name, type, defaultValue, variantOptions }) =>
      [name, type, defaultValue, variantOptions]),
    variants: variants.map(({ name, componentPropertyValues }) => [name, componentPropertyValues]),
    instances: [inherited, overridden].map(({ id }) => [
      variants.findIndex(variant => variant.id === graph.getNode(id).componentId),
      ...graph.getChildren(id).map(child => [child.text, child.opacity]),
    ]),
  };
}

function variantCase(equal, ids, send, save) {
  const port = variantFixture(ids), core = variantFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("variants", port.graph);
  const writer = session.attach("writer");
  const snapshot = () => variantState(port.graph, port);
  const compare = () => {
    source.flushComponentSync();
    equal(snapshot(), variantState(core.graph, core));
  };
  const step = (intent, direct) => {
    const before = snapshot(), revision = writer.snapshot().revision;
    const result = send(writer, intent);
    const created = direct();
    compare();
    const after = snapshot();
    equal(result.revision, revision + 1);
    send(writer, undo);
    source.undo.undo();
    compare();
    equal(snapshot(), before);
    send(writer, redo);
    source.undo.redo();
    compare();
    equal(snapshot(), after);
    return [result.propertyId, created];
  };
  const set = { id: port.set.id }, state = { ...set, propertyId: "prop:state" };
  const switchTo = (node, propertyId, value) => ({ kind: "instancePropertySet", id: node.id, propertyId, value });
  const shown = () => snapshot().instances.map(([variant, [text], [, alpha]]) => [variant, text, alpha]);
  const refuse = cases => {
    const before = writer.snapshot(), graph = snapshot();
    for (const [intent, reason = "invalid"] of cases) equal(writer.apply(writer.request(intent)).reason, reason);
    equal(writer.snapshot(), before);
    equal(snapshot(), graph);
  };
  try {
    for (const node of ["inherited", "overridden"]) {
      step(switchTo(port[node], "prop:state", "Hover"),
        () => source.setInstanceComponentProperty(core[node].id, "prop:state", "Hover"));
    }
    equal(shown(), [[1, "Hovered", 0.5], [1, "Custom", 0.5]]);

    const add = { kind: "variantPropertyAdd", ...set, name: " Size ", value: " Small " };
    const [size, coreSize] = step(add, () => source.addPropertyDefinition(core.set.id, "Size", "VARIANT", "Small"));
    equal(size.startsWith("prop:"), true);
    step({ kind: "variantValueRename", ...state, previousValue: "Hover", value: "Over" },
      () => source.renameVariantValue(core.set.id, "prop:state", "Hover", "Over"));
    step({ kind: "variantValueAdd", ...set, propertyId: size, value: "Large" },
      () => source.addVariantValue(core.set.id, coreSize, "Large"));
    for (const node of ["hover", "normal"]) {
      step({ kind: "variantValueSet", id: port[node].id, propertyId: size, value: "Large" },
        () => source.setVariantPropertyValue(core[node].id, coreSize, "Large"));
    }
    step(switchTo(port.overridden, "prop:state", "Default"),
      () => source.setInstanceComponentProperty(core.overridden.id, "prop:state", "Default"));
    equal(shown(), [[1, "Hovered", 0.5], [0, "Custom", 1]]);
    step({ kind: "variantPropertyRename", ...set, propertyId: size, name: "Scale" },
      () => source.renamePropertyDefinition(core.set.id, coreSize, "Scale"));
    equal(snapshot().variants, [
      ["State=Default, Scale=Large", { State: "Default", Scale: "Large" }],
      ["State=Over, Scale=Large", { State: "Over", Scale: "Large" }],
    ]);
    const twoAxes = [{ ...port }, snapshot(), size];

    refuse([
      [{ ...add, name: "  " }],
      [{ ...add, name: "State" }],
      [{ ...add, value: "  " }],
      [{ ...add, name: "Si\0ze" }],
      [{ ...add, name: "Tone", value: "a\0b" }],
      [{ kind: "variantPropertyRename", ...set, propertyId: size, name: "a\0b" }],
      [{ kind: "variantValueAdd", ...state, value: "a\0b" }],
      [{ kind: "variantValueRename", ...state, previousValue: "Over", value: "a\0b" }],
      [{ kind: "variantValueSet", id: port.hover.id, propertyId: "prop:state", value: "a\0b" }],
      [{ ...add, id: port.normal.id }],
      [{ ...add, id: "missing" }, "unknown-layer"],
      [{ ...add, id: port.protectedSet.id }, "library-definition"],
      [{ kind: "variantPropertyRename", ...state, id: port.partial.id, name: "Mode" }],
      [{ kind: "variantPropertyRename", ...set, propertyId: size, name: "State" }],
      [{ kind: "variantPropertyRemove", ...set, propertyId: "missing" }],
      [{ kind: "variantValueAdd", ...state, value: "Over" }],
      [{ kind: "variantValueRename", ...state, previousValue: "Over", value: "Default" }],
      [{ kind: "variantValueRename", ...state, previousValue: "Missing", value: "Next" }],
      [{ kind: "variantValueRemove", ...state, value: "Over" }],
      [{ kind: "variantValueRemove", ...state, value: "Over", replacement: "Default" }],
      [{ kind: "variantValueSet", id: port.hover.id, propertyId: "prop:state", value: "Default" }],
      [{ kind: "variantValueSet", id: port.set.id, propertyId: "prop:state", value: "Next" }],
      [switchTo(port.overridden, "prop:state", "Missing")],
      [switchTo(port.overridden, size, "Small")],
    ]);
    const unchanged = writer.snapshot();
    for (const intent of [
      { kind: "variantPropertyRename", ...set, propertyId: size, name: " Scale " },
      { kind: "variantValueRename", ...state, previousValue: "Over", value: "Over" },
      { kind: "variantValueSet", id: port.hover.id, propertyId: "prop:state", value: "Over" },
      switchTo(port.overridden, "prop:state", "Default"),
    ]) send(writer, intent);
    equal(writer.snapshot(), unchanged);

    step({ kind: "variantValueRemove", ...set, propertyId: size, value: "Small" },
      () => source.removeVariantValue(core.set.id, coreSize, "Small"));
    step({ kind: "variantValueAdd", ...state, value: "Pressed" },
      () => source.addVariantValue(core.set.id, "prop:state", "Pressed"));
    step({ kind: "variantValueSet", id: port.hover.id, propertyId: "prop:state", value: "Pressed" },
      () => source.setVariantPropertyValue(core.hover.id, "prop:state", "Pressed"));
    step({ kind: "variantValueRemove", ...state, value: "Pressed", replacement: "Over" },
      () => source.removeVariantValue(core.set.id, "prop:state", "Pressed", "Over"));
    step({ kind: "variantPropertyRemove", ...set, propertyId: size },
      () => source.removePropertyDefinition(core.set.id, coreSize));
    step(switchTo(port.overridden, "prop:state", "Over"),
      () => source.setInstanceComponentProperty(core.overridden.id, "prop:state", "Over"));
    equal(shown(), [[1, "Hovered", 0.5], [1, "Custom", 0.5]]);

    const copy = variantFixture(ids);
    const playback = replay("variant replay", session.log(), undefined, copy.graph);
    try {
      equal(variantState(copy.graph, copy), snapshot());
    } finally {
      playback.session.close();
    }
    if (save) return save(port, snapshot(), twoAxes, session.log());
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export function variantArchiveCase(equal, ids, send) {
  return variantCase(equal, ids, send, async (port, final, [, twoAxes, size], log) => {
    const { openArchive } = await import("../../engine/archive.mjs");
    // Replay up to the two-axis state, so it is saved and reopened as well as the final one.
    const mid = variantFixture(ids);
    const renamed = log.findIndex(entry => entry.intent?.kind === "variantPropertyRename");
    const playback = replay("variant two axes", log.slice(0, renamed + 1), undefined, mid.graph);
    playback.session.close();
    for (const [fixture, expected] of [[mid, twoAxes], [port, final]]) {
      const reopened = await openArchive((await figFormat.writeDocument(fixture.graph)).data);
      const session = bindDocument("reopened variants", reopened.graph);
      try {
        equal(variantState(reopened.graph, fixture), expected);
        const axis = reopened.graph.getNode(fixture.set.id).componentPropertyDefinitions
          .find(def => def.name === "State");
        const [index] = expected.instances[1];
        const writer = session.attach("writer");
        send(writer, { kind: "instancePropertySet", id: fixture.overridden.id, propertyId: axis.id,
          value: expected.variants[1 - index][1].State });
        const [variant, [text]] = variantState(reopened.graph, fixture).instances[1];
        equal([variant, text], [1 - index, "Custom"]);
      } finally {
        session.close();
        reopened.close();
      }
    }
  });
}

function slotFixture(ids) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const other = graph.addPage("Occurrences");
  const owner = graph.createNode("COMPONENT_SET", page.id, { name: "Cards" });
  const component = graph.createNode("COMPONENT", owner.id, { name: "Card", width: 120, height: 80 });
  const notSlot = { id: "prop:variant", name: "State", type: "VARIANT", defaultValue: "Default",
    variantOptions: ["Default"] };
  graph.updateNode(owner.id, { componentPropertyDefinitions: [notSlot] });
  graph.updateNode(component.id, { name: "State=Default", componentPropertyValues: { State: "Default" } });
  const frame = graph.createNode("FRAME", component.id, { name: "Body", width: 80, height: 32 });
  const fallback = graph.createNode("RECTANGLE", frame.id, { name: "Default", width: 20, height: 20 });
  const layers = [40, 64].map(x => graph.createNode("RECTANGLE", component.id,
    { name: String(x), x, y: 44, width: 12, height: 12 }));
  const outside = graph.createNode("FRAME", page.id, { name: "Outside" });
  const nonPreferred = graph.createNode("COMPONENT", page.id, { name: "Other badge" });
  const protectedComponent = graph.createNode("COMPONENT", page.id, {
    librarySource: { readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "card", revisionId: "v1" } },
    componentPropertyDefinitions: [{ id: "prop:protected", name: "Protected", type: "SLOT", defaultValue: "" }],
  });
  const protectedFrame = graph.createNode("FRAME", protectedComponent.id);
  const instances = [page, other].map((p, i) => {
    const instance = graph.createInstance(component.id, p.id);
    graph.updateNode(instance.id, { name: i ? "Empty occurrence" : "Owned occurrence" });
    return instance;
  });
  return { graph, page, other, owner, component, frame, fallback, layers, outside, nonPreferred,
    protectedComponent, protectedFrame, instances };
}

function slotState({ graph, owner, component, instances }) {
  const definitions = graph.getNode(owner.id).componentPropertyDefinitions;
  const read = node => graph.getChildren(node.id).map(child => [
    child.name, child.type, child.layoutMode,
    definitions.find(def => def.id === slotPropertyId(child))?.name ?? null, read(child),
  ]);
  return {
    definitions: definitions.map(({ id, ...fields }) => fields),
    localDefinitions: graph.getNode(component.id).componentPropertyDefinitions,
    component: read(component),
    instances: instances.map(node => [read(node), definitions.map(def =>
      Object.hasOwn(graph.getNode(node.id).componentPropertyAssignments, def.id))]),
  };
}

function slotCase(equal, ids, send) {
  const port = slotFixture(ids), core = slotFixture(ids);
  const source = createEditor({ graph: core.graph });
  const session = bindDocument("slots", port.graph);
  const writer = session.attach("writer");
  const compare = () => {
    source.flushComponentSync();
    equal(slotState(port), slotState(core));
  };
  const step = (intent, action) => {
    const revision = writer.snapshot().revision;
    const result = send(writer, intent);
    const sourceId = action();
    equal(result.revision, revision + 1);
    compare();
    send(writer, undo);
    source.undo.undo();
    compare();
    send(writer, redo);
    source.undo.redo();
    compare();
    return [result, sourceId];
  };
  try {
    const [{ propertyId }, coreId] = step({ kind: "slotCreate", id: port.frame.id },
      () => source.convertToSlot(core.frame.id));
    equal(typeof propertyId, "string");
    equal(slotPropertyId(port.graph.getNode(port.frame.id)), propertyId);
    const [{ created: wrapper, propertyId: wrapped }, coreWrapped] = step(
      { kind: "slotCreate", ids: port.layers.map(node => node.id).reverse() }, () => {
        source.select(core.layers.map(node => node.id).reverse());
        return source.createSlot();
      });
    equal(slotPropertyId(port.graph.getNode(wrapper)), wrapped);
    const patch = { name: "Content", description: "Card body", preferredValues: [port.protectedComponent.id],
      slotSettings: { minChildren: 1, maxChildren: 2, allowPreferredValuesOnly: true } };
    const update = { kind: "slotUpdate", id: port.owner.id, propertyId, patch };
    step(update, () => source.updateSlot(core.owner.id, coreId, patch));
    step({ ...update, patch: { slotSettings: { maxChildren: null } } },
      () => source.updateSlot(core.owner.id, coreId, { slotSettings: { maxChildren: undefined } }));
    const target = { id: port.instances[0].id, propertyId };
    const frameId = instanceSlotFrames(core.graph, core.instances[0]).find(frame => slotPropertyId(frame) === coreId).id;
    const add = { kind: "slotAddInstance", ...target, componentId: port.protectedComponent.id };
    const clear = { kind: "slotClear", ...target };
    const reset = { kind: "slotReset", ...target };
    send(writer, { kind: "select", ids: [target.id] });
    const reader = session.attach("reader", "read");
    equal(reader.apply(reader.request(add)).reason, "forbidden");
    const [{ created }] = step(add, () => source.addInstanceToSlot(frameId, core.protectedComponent.id));
    equal(writer.snapshot().selection, [created]);
    send(writer, { kind: "select", ids: [target.id] });
    step(clear, () => source.clearSlot(frameId));
    equal(writer.apply(writer.request(clear)).reason, "invalid");
    step(reset, () => source.resetSlot(frameId));
    equal(writer.snapshot().selection, [target.id]);
    const before = writer.snapshot().revision;
    for (const [intent, reason] of [
      [reset, "invalid"],
      [{ ...clear, id: port.component.id }, "invalid"],
      [{ ...clear, id: port.instances[1].id }, "unknown-layer"],
      [{ ...clear, propertyId: "prop:variant" }, "invalid"],
      [{ ...add, componentId: "missing" }, "unknown-component"],
      [{ ...add, componentId: port.nonPreferred.id }, "invalid"],
      [{ ...add, propertyId: wrapped, componentId: port.component.id }, "invalid"],
      [{ kind: "slotCreate", ids: [] }, "invalid"],
      [{ kind: "slotCreate", id: "missing" }, "unknown-layer"],
      [{ kind: "slotCreate", id: port.outside.id }, "invalid"],
      [{ kind: "slotCreate", ids: [port.layers[0].id, port.fallback.id] }, "invalid"],
      [{ kind: "slotCreate", id: instanceSlotFrames(port.graph, port.instances[0])[0].id }, "invalid"],
      [{ kind: "slotCreate", id: port.protectedFrame.id }, "library-definition"],
      [{ ...update, propertyId: "missing" }, "invalid"],
      [{ ...update, propertyId: "prop:variant" }, "invalid"],
      [{ kind: "slotRemove", id: port.owner.id, propertyId: "prop:variant" }, "invalid"],
      [{ ...update, patch: { name: "bad\0name" } }, "invalid"],
      [{ ...update, patch: { description: "\ud800" } }, "invalid"],
      [{ ...update, patch: { preferredValues: ["bad\0key"] } }, "invalid"],
      [{ ...update, patch: { name: " Slot " } }, "invalid"],
      [{ ...update, patch: { slotSettings: { maxChildren: 0 } } }, "invalid"],
      [{ ...update, patch: { slotSettings: { minChildren: 0.5 } } }, "invalid"],
      [{ ...update, id: port.protectedComponent.id, propertyId: "prop:protected" }, "library-definition"],
      [{ kind: "slotRemove", id: port.protectedComponent.id, propertyId: "prop:protected" }, "library-definition"],
    ]) equal(writer.apply(writer.request(intent)).reason, reason);
    equal(writer.snapshot().revision, before);
    compare();
    // Wrapping also creates a frame ID; use it in a later journal entry.
    const coreWrapper = core.graph.getChildren(core.component.id).find(node => slotPropertyId(node) === coreWrapped).id;
    step({ kind: "slotRemove", id: port.owner.id, propertyId: wrapped },
      () => source.removeSlot(core.owner.id, coreWrapped));
    const [{ propertyId: rebound }] = step({ kind: "slotCreate", id: wrapper }, () => source.convertToSlot(coreWrapper));
    const reboundName = port.graph.getNode(port.owner.id).componentPropertyDefinitions.find(def => def.id === rebound).name;
    const remove = { kind: "slotRemove", id: port.owner.id, propertyId };
    const copy = slotFixture(ids);
    const reserved = copy.graph.createNode("RECTANGLE", copy.page.id);
    copy.graph.deleteNode(reserved.id);
    const playback = replay("slot replay", session.log(), undefined, copy.graph);
    try {
      equal(slotState(copy), slotState(port));
      const replayed = copy.graph.getNode(copy.owner.id).componentPropertyDefinitions;
      equal(replayed.find(def => def.name === "Content").id !== propertyId, true);
      equal(copy.graph.getChildren(copy.component.id).find(node => slotPropertyId(node) ===
        replayed.find(def => def.name === reboundName).id).id !== wrapper, true);
    } finally {
      playback.session.close();
    }
    for (const fixture of [port, core]) {
      for (const [i, instance] of fixture.instances.entries()) {
        const [frame] = instanceSlotFrames(fixture.graph, instance);
        clearSlotContent(fixture.graph, slotScope(fixture.graph, frame.id));
        if (!i) fixture.graph.createNode("RECTANGLE", frame.id, { name: "Owned" });
      }
    }
    step(remove, () => source.removeSlot(core.owner.id, coreId));
    equal(slotState(port).instances.map(([children]) => children[0][4][0][0]), ["Default", "Default"]);
    send(writer, undo);
    equal(slotState(port).instances.map(([children]) => children[0][4].map(child => child[0])), [["Owned"], []]);
    // Imported variants can bind a local slot alongside the set's shared slots.
    const local = { id: "prop:local", name: "Accent", type: "SLOT", defaultValue: "" };
    port.graph.updateNode(port.component.id, { componentPropertyDefinitions: [local] });
    port.graph.createNode("FRAME", port.component.id, {
      name: local.name, componentPropertyReferences: [{ propertyId: local.id, field: "SLOT_CONTENT" }],
    });
    const shared = { ...update, patch: { name: local.name } };
    const variant = { ...update, id: port.component.id, propertyId: local.id, patch: { name: "Content" } };
    for (const intent of [shared, variant]) {
      const node = port.graph.getNode(intent.id);
      const controls = projectPropertyControls(port.graph, port.page.id, node, {
        access: "edit", componentPropertyDefinitions: node.componentPropertyDefinitions,
      });
      const revision = writer.snapshot().revision;
      equal(writer.apply(writer.request(intent)).reason, "invalid");
      equal(controls.slots.names.includes(intent.patch.name), true);
      equal(writer.snapshot().revision, revision);
    }
    const [ownedFrame] = instanceSlotFrames(port.graph, port.instances[0]);
    const nestedDefinition = port.graph.createNode("COMPONENT", ownedFrame.id);
    const nestedFrame = port.graph.createNode("FRAME", nestedDefinition.id);
    const nestedBefore = writer.snapshot().revision;
    equal(writer.apply(writer.request({ kind: "slotCreate", id: nestedFrame.id })).reason, "invalid");
    equal(writer.snapshot().revision, nestedBefore);
    equal(slotPropertyId(port.graph.getNode(nestedFrame.id)), undefined);
    const badName = port.graph.createNode("FRAME", port.component.id, { name: "Bad\0name" });
    equal(writer.apply(writer.request({ kind: "slotCreate", id: badName.id })).reason, "invalid");
    equal(slotPropertyId(port.graph.getNode(badName.id)), undefined);
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export async function slotArchiveCase(equal, ids, send) {
  const fixture = slotFixture(ids);
  const { graph, owner, frame, instances, other } = fixture;
  const session = bindDocument("author slots", graph);
  const writer = session.attach("writer");
  const { propertyId } = send(writer, { kind: "slotCreate", id: frame.id });
  send(writer, { kind: "slotUpdate", id: owner.id, propertyId,
    patch: { name: "Content", description: "Card body", slotSettings: { maxChildren: 2 } } });
  for (const instance of instances) {
    const [slot] = instanceSlotFrames(graph, instance);
    clearSlotContent(graph, slotScope(graph, slot.id));
  }
  const { openArchive } = await import("../../engine/archive.mjs");
  const archive = await openArchive((await figFormat.writeDocument(graph)).data);
  session.close();
  const bound = bindDocument("remove reopened slot", archive.graph);
  try {
    const view = bound.attach("writer");
    const slot = archive.graph.getNode(owner.id).componentPropertyDefinitions.find(def => def.type === "SLOT");
    equal([slot.name, slot.description, slot.slotSettings.maxChildren], ["Content", "Card body", 2]);
    equal(slotPropertyId(archive.graph.getNode(frame.id)), slot.id);
    equal(archive.graph.getNode(instances[1].id), undefined);
    send(view, { kind: "slotRemove", id: owner.id, propertyId: slot.id });
    equal(archive.graph.getNode(instances[1].id).componentPropertyAssignments, {});
    send(view, undo);
    equal(Object.hasOwn(archive.graph.getNode(instances[1].id).componentPropertyAssignments, slot.id), true);
    send(view, redo);
    const saved = await openArchive((await archive.save()).data);
    try {
      saved.load(other.id);
      equal(saved.graph.getNode(owner.id).componentPropertyDefinitions.some(def => def.type === "SLOT"), false);
      equal(slotPropertyId(saved.graph.getNode(frame.id)), undefined);
      for (const { id } of instances) equal(saved.graph.getNode(id).componentPropertyAssignments, {});
    } finally {
      saved.close();
    }
  } finally {
    bound.close();
    archive.close();
  }
}

function swapFixture(generate) {
  const graph = new SceneGraph(generate), [page] = graph.getPages();
  const star = graph.createNode("COMPONENT", page.id, { name: "Star" });
  const button = graph.createNode("COMPONENT", page.id, { name: "Button", componentPropertyDefinitions: [
    { id: "10:1", type: "INSTANCE_SWAP", name: "Icon", defaultValue: star.id },
  ] });
  const icon = graph.createInstance(star.id, button.id);
  graph.updateNode(icon.id, { componentPropertyReferences: [{ propertyId: "10:1", field: "INSTANCE_SWAP" }] });
  const card = graph.createNode("COMPONENT", page.id, { name: "Card" });
  const action = graph.createInstance(button.id, card.id);
  graph.updateNode(action.id, { isExposedInstance: true });
  graph.createInstance(button.id, card.id);
  const outer = graph.createInstance(card.id, page.id);
  const locked = graph.createInstance(card.id, page.id);
  graph.updateNode(locked.id, { locked: true });
  const loop = graph.createNode("COMPONENT", page.id, { name: "Loop" });
  graph.createInstance(card.id, loop.id);
  return { graph, card, button, outer, locked, loop, star };
}

function sharedSwapFixture(generate, extraLayer = false) {
  const graph = new SceneGraph(generate), [page] = graph.getPages();
  const [basic, premium, custom] = ["Basic", "Premium", "Custom"].map(name =>
    graph.createNode("COMPONENT", page.id, { name }));
  const set = graph.createNode("COMPONENT_SET", page.id, { name: "Cards", componentPropertyDefinitions: [
    { id: "prop:state", name: "State", type: "VARIANT", defaultValue: "Light", variantOptions: ["Light", "Dark"] },
  ] });
  const rows = ["Light", "Dark"].map((State, index) => {
    const member = graph.createNode("COMPONENT", set.id, { name: "State=" + State, componentPropertyValues: { State } });
    const layer = graph.createInstance(index ? custom.id : basic.id, member.id);
    if (extraLayer && !index) graph.createInstance(premium.id, member.id);
    return { member, layer, inherited: graph.createInstance(member.id, page.id),
      explicit: graph.createInstance(member.id, page.id) };
  });
  return { graph, set, rows, basic, premium, custom };
}

function sharedSwapState({ graph, set, rows }) {
  const def = set.componentPropertyDefinitions.find(item => item.type === "INSTANCE_SWAP");
  return {
    value: def.defaultValue,
    rows: rows.map(({ member, layer, inherited, explicit }) => ({
      linked: layer.componentPropertyReferences.some(ref => ref.propertyId === def.id && ref.field === "INSTANCE_SWAP"),
      children: [member, inherited, explicit].map(node => graph.getChildren(node.id)[0].componentId),
      assignments: [inherited, explicit].map(node => node.componentPropertyAssignments[def.id] ?? null),
    })),
  };
}

export async function sharedSwapBindingArchiveCase(equal, ids, send, destination, workspaceNames = false) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const moving = destination !== "detach";
  for (const assignFirst of [true, false]) {
    // Pinned Core only records swaps on the paths bound at assignment time.
    const fixture = () => {
      const nodes = sharedSwapFixture(ids(), true);
      const { graph, rows: [light, dark], custom, premium, set } = nodes;
      if (workspaceNames) {
        for (const row of nodes.rows) graph.updateNode(row.layer.id, { name: "Badge" });
        graph.updateNode(light.member.childIds[1], { name: "Second" });
      }
      const editor = createEditor({ graph });
      const id = editor.exposeComponentProperty(light.layer.id, "INSTANCE_SWAP", "Badge");
      const other = moving && editor.exposeComponentProperty(dark.layer.id, "INSTANCE_SWAP", "Other");
      if (moving) {
        equal(editor.setComponentPropertyDefault(set.id, other, premium.id), true);
        if (destination === "Special")
          nodes.lightOverride = graph.createNode("COMPONENT", set.parentId, { name: "Special" });
        if (destination === "Basic") nodes.lightOverride = nodes.basic;
      }
      const assign = () => editor.setInstanceComponentProperty(light.explicit.id, id, custom.id);
      if (assignFirst) assign();
      equal(editor.bindComponentProperty(light.member.childIds[1], "INSTANCE_SWAP", id), true);
      if (nodes.lightOverride) editor.setInstanceComponentProperty(light.explicit.id, other, nodes.lightOverride.id);
      if (!assignFirst) assign();
      editor.flushComponentSync();
      editor.dispose();
      return nodes;
    };
    const { graph, set, rows: [light, dark], basic, custom, premium, lightOverride } = fixture();
    const core = fixture();
    const { member, inherited, explicit } = light;
    const [first, second] = member.childIds;
    const properties = design => design.getNode(set.id).componentPropertyDefinitions.filter(def => def.type === "INSTANCE_SWAP");
    const owners = [member, inherited, explicit, dark.member, dark.inherited, dark.explicit];
    const instances = [inherited, explicit, dark.inherited, dark.explicit];
    const overrides = (design, instance = explicit) => ({
      name: hasLayerOverride(design, design.getNode(instance.id), "name"),
      swaps: design.getChildren(instance.id).map(child => hasLayerOverride(design, child, "componentId")),
    });
    const read = design => {
      const defs = properties(design);
      const name = id => defs.find(def => def.id === id)?.name;
      return {
        properties: defs.map(def => [def.name, def.defaultValue]),
        links: [first, second, dark.layer.id].map(id => design.getNode(id).componentPropertyReferences
          .map(ref => [ref.field, name(ref.propertyId)])),
        members: instances.map(node => design.getNode(node.id).componentId),
        assignments: instances.map(node =>
          Object.entries(design.getNode(node.id).componentPropertyAssignments).map(([key, value]) => [name(key), value]).sort()),
        children: owners.map(node => design.getChildren(node.id).map(child => child.componentId)),
      };
    };
    const withReopened = async (reference, port, check) => {
      const reopened = await parseFigFile((await figFormat.writeDocument(reference)).data);
      const copy = await openArchive((await figFormat.writeDocument(port)).data);
      try {
        await check(reopened, copy.graph);
      } finally {
        copy.close();
      }
    };
    const exercise = async (reference, port, matched) => {
      const editor = createEditor({ graph: reference });
      const session = bindDocument("shared swap", port);
      const writer = session.attach("writer");
      const [badge, other] = properties(port);
      const edit = moving
        ? { kind: "componentSwapBind", id: set.id, fromPropertyId: badge.id, propertyId: other.id, layerId: second }
        : { kind: "componentSwapUnbind", id: set.id, propertyId: badge.id, layerId: second };
      const childIds = design => owners.map(node => [...design.getNode(node.id).childIds]);
      const originalIds = childIds(reference);
      const compare = async (linked, state = {}) => {
        editor.flushComponentSync();
        const { undo, redo } = writer.snapshot();
        equal([undo, redo], [editor.undo.undoLabel, editor.undo.redoLabel]);
        const expected = read(reference);
        const link = [["INSTANCE_SWAP", "Badge"]];
        const hasOther = moving && !state.deleted;
        const otherLink = hasOther ? [["INSTANCE_SWAP", "Other"]] : [];
        const otherDefault = state.otherDefault ?? premium.id;
        const pair = [basic.id, moving && !linked ? otherDefault : basic.id];
        const darkChild = moving ? otherDefault : custom.id;
        const current = state.member ?? member.id;
        const badges = state.badges ?? [custom.id, assignFirst ? pair[1] : custom.id];
        const lightOther = state.lightOther ?? lightOverride?.id;
        const lightAssignments = [["Badge", custom.id]];
        if (hasOther && lightOther) lightAssignments.push(["Other", lightOther]);
        const children = [pair, pair, badges, [darkChild], [darkChild], [state.darkOverride ?? darkChild]];
        // Import drops a child swap that matches the source. The next default
        // drives that child until FIG import applies the saved assignment again.
        const live = children.slice();
        if (matched) {
          if (lightOther === basic.id) live[2] = [custom.id, otherDefault];
          if (state.darkOverride === basic.id) live[5] = [otherDefault];
          equal(instances.map(node => overrides(reference, node).name),
            instances.map((_, index) => index >= (state.resetCount ?? 0)));
          equal(instances.map(node => overrides(reference, node).swaps), [
            [false, false], [true, !!lightOther && lightOther !== basic.id],
            [false], [state.darkOverride !== basic.id],
          ]);
        }
        equal(expected, {
          properties: hasOther ? [["Badge", basic.id], ["Other", otherDefault]] : [["Badge", basic.id]],
          links: [link, linked ? link : otherLink, otherLink],
          members: [member.id, current, dark.member.id, dark.member.id],
          assignments: [[], lightAssignments, [], hasOther && state.darkOverride ? [["Other", state.darkOverride]] : []],
          children: live,
        });
        equal(read(port), expected);
        for (const instance of instances) equal(overrides(port, instance), overrides(reference, instance));
        const expectedIds = originalIds.slice();
        if (current === dark.member.id) expectedIds[owners.indexOf(explicit)] = [`I${explicit.id};${dark.layer.id}`];
        equal(childIds(reference), expectedIds);
        equal(childIds(port), expectedIds);
        await withReopened(reference, port, (reopened, copy) => {
          const saved = { ...expected, children };
          equal(read(reopened), saved);
          equal(read(copy), saved);
          if (matched || otherDefault === basic.id) {
            equal(instances.map(node => overrides(reopened, node).swaps), [
              [false, false], [true, !!lightOther && lightOther !== otherDefault],
              [false], [state.darkOverride !== otherDefault],
            ]);
          }
          for (const instance of instances) equal(overrides(copy, instance), overrides(reopened, instance));
          equal(childIds(copy), childIds(reopened));
        });
      };
      let revision = 0;
      const checkHistory = async (before, after) => {
        editor.undo.undo();
        equal(send(writer, undo).revision, ++revision);
        await compare(false, before);
        editor.undo.redo();
        equal(send(writer, redo).revision, ++revision);
        await compare(false, after);
      };
      const changeDefault = async (before, value) => {
        equal(editor.setComponentPropertyDefault(set.id, properties(reference)[1].id, value), true);
        const change = { kind: "componentPropertyDefault", id: set.id, propertyId: other.id, value };
        equal(send(writer, change).revision, ++revision);
        const lightOther = before.lightOther ?? lightOverride?.id ?? value;
        const after = { ...before, otherDefault: value, badges: [custom.id, lightOther] };
        await compare(false, after);
        await checkHistory(before, after);
        return after;
      };
      const resetInstance = (instance, recorded = true) => {
        const api = new FigmaAPI(reference, { flushComponentSync: editor.flushComponentSync });
        editor.recordEdit({ label: "Reset instance", selection: "keep" }, () => {
          api.getNodeById(instance.id).removeOverrides();
          editor.runLayoutForNode(instance.id);
        });
        if (recorded) revision++;
        equal(send(writer, { kind: "instanceReset", id: instance.id }).revision, revision);
      };
      try {
        if (matched) {
          // The same Basic child can now be inherited or assigned. Change the
          // default in a fresh session to distinguish them after FIG import.
          await compare(false, matched);
          let before = await changeDefault(matched, premium.id);
          // Reset clears the imported name override on just the selected card.
          // It does not recreate the missing Basic swap until FIG import.
          for (const [index, instance] of instances.entries()) {
            resetInstance(instance);
            equal(editor.undo.undoLabel, "Reset instance");
            const after = { ...before, resetCount: index + 1 };
            await compare(false, after);
            await checkHistory(before, after);
            before = after;
          }
          // Edit only explicit Basic assignments while their children still
          // show Premium. Undo must restore that mismatch until FIG import.
          const targets = lightOverride === basic ? [explicit, dark.explicit] : [dark.explicit];
          for (const instance of targets) {
            editor.setInstanceComponentProperty(instance.id, properties(reference)[1].id, custom.id);
            const change = { kind: "instancePropertySet", id: instance.id, propertyId: other.id, value: custom.id };
            equal(send(writer, change).revision, ++revision);
            const after = instance === explicit
              ? { ...before, lightOther: custom.id, badges: [custom.id, custom.id] }
              : { ...before, darkOverride: custom.id };
            await compare(false, after);
            await checkHistory(before, after);
            before = after;
          }
          // A new default should reach inherited children without replacing
          // the swaps recorded by the Custom edits in this live session.
          const basicDefault = await changeDefault(before, basic.id);
          // Deleting Other removes the assignments, but the independent
          // layer swaps must keep the same children even after FIG import.
          equal(editor.deleteComponentProperty(set.id, properties(reference)[1].id), true);
          const remove = { kind: "componentPropertyDelete", id: set.id, propertyId: other.id };
          equal(send(writer, remove).revision, ++revision);
          const deleted = { ...basicDefault, deleted: true };
          await compare(false, deleted);
          await checkHistory(basicDefault, deleted);

          // Reset clears only the unbound swap. With no Light swap to
          // clear, Undo still belongs to the deletion of Other.
          resetInstance(explicit, !!lightOverride);
          const lightReset = { ...deleted, lightOther: basic.id, badges: [custom.id, basic.id] };
          await compare(false, lightReset);
          await checkHistory(lightOverride ? deleted : basicDefault, lightReset);

          resetInstance(dark.explicit);
          const darkReset = { ...lightReset, darkOverride: basic.id };
          await compare(false, darkReset);
          await checkHistory(lightReset, darkReset);
          return;
        }
        await compare(true);
        const pending = writer.request(edit);
        const before = writer.snapshot();
        const reader = session.attach("reader", "read");
        equal(reader.apply(reader.request(edit)).reason, "forbidden");
        const owner = port.getNode(set.id);
        const layers = access => projectPropertyControls(port, owner.parentId, owner, {
          access, componentPropertyDefinitions: owner.componentPropertyDefinitions,
        }).properties[0].detachable;
        const targets = access => layers(access)?.map(layer => layer.id);
        equal(targets("read"), undefined);
        equal(targets("edit"), [first, second]);
        for (const id of [set.id, member.id, second]) {
          port.updateNode(id, { locked: true });
          equal(targets("edit"), id === second ? [first] : []);
          equal(writer.apply(writer.request(edit)).reason, "invalid");
          port.updateNode(id, { locked: false });
        }
        const references = port.getNode(second).componentPropertyReferences;
        port.updateNode(second, { componentPropertyReferences: [...references, ...references] });
        equal(writer.apply(writer.request(edit)).reason, "invalid");
        port.updateNode(second, { componentPropertyReferences: references });
        if (moving) {
          for (const fromPropertyId of [undefined, null, "missing", other.id])
            equal(writer.apply(writer.request({ ...edit, fromPropertyId })).reason, "invalid");
          for (const propertyId of [badge.id, owner.componentPropertyDefinitions[0].id])
            equal(writer.apply(writer.request({ ...edit, propertyId })).reason, "invalid");
          const choices = () => layers("edit").find(layer => layer.id === second).bindingOptions;
          equal(choices().map(option => option.id), [badge.id, other.id]);
          const definitions = owner.componentPropertyDefinitions;
          port.updateNode(set.id, { componentPropertyDefinitions: definitions.map(def =>
            def.id === other.id ? { ...def, defaultValue: member.id } : def) });
          equal(choices(), undefined);
          equal(writer.apply(writer.request(edit)).reason, "invalid");
          port.updateNode(set.id, { componentPropertyDefinitions: definitions });
        }
        for (const patch of [{ id: member.id }, { layerId: port.getNode(explicit.id).childIds[1] },
          { propertyId: "missing" }, { propertyId: undefined }])
          equal(writer.apply(writer.request({ ...edit, ...patch })).reason, "invalid");
        equal(writer.snapshot(), before);
        equal(editor.bindComponentProperty(second, "INSTANCE_SWAP", properties(reference)[1]?.id ?? null), true);
        equal(send(writer, edit).revision, ++revision);
        equal(targets("edit"), [first]);
        await compare(false);
        equal(writer.apply(pending).reason, "stale");
        equal(writer.apply(writer.request(edit)).reason, "invalid");
        editor.undo.undo();
        equal(send(writer, undo).revision, ++revision);
        await compare(true);
        editor.undo.redo();
        equal(send(writer, redo).revision, ++revision);
        await compare(false);
        if (!moving) return;

        // Core matches layers by name. Dark's Badge follows Light's Badge
        // in the workspace, but follows Second with the fixture's default names.
        const secondBadge = assignFirst ? premium.id : custom.id;
        const darkBadge = workspaceNames ? custom.id : secondBadge;
        const returnedBadge = workspaceNames ? premium.id : secondBadge;
        const onDark = { member: dark.member.id, badges: [lightOverride?.id ?? darkBadge] };
        const returned = { member: member.id, badges: [custom.id, lightOverride?.id ?? returnedBadge] };
        const axis = design => design.getNode(set.id).componentPropertyDefinitions.find(def => def.type === "VARIANT").id;
        const switchTo = async (value, before, after) => {
          editor.setInstanceComponentProperty(explicit.id, axis(reference), value);
          const change = { kind: "instancePropertySet", id: explicit.id, propertyId: axis(port), value };
          equal(send(writer, change).revision, ++revision);
          await compare(false, after);
          await checkHistory(before, after);
        };
        await switchTo("Dark", undefined, onDark);
        await switchTo("Light", onDark, returned);

        // FIG import gives the card a name override. Reset clears it even
        // when both badges already show their property values.
        const imported = reference !== core.graph;
        const reset = { member: member.id, badges: [custom.id, lightOverride?.id ?? premium.id] };
        const staleSwap = returned.badges[1] !== reset.badges[1];
        equal(overrides(reference), { name: imported, swaps: [true, !!lightOverride || staleSwap] });
        const recorded = imported || staleSwap;
        resetInstance(explicit, recorded);
        equal(overrides(reference), { name: false, swaps: [true, !!lightOverride] });
        equal(editor.undo.undoLabel, recorded ? "Reset instance" : "Switch variant");
        await compare(false, reset);
        await checkHistory(recorded ? returned : onDark, reset);

        // Give one Dark card its own swap so both variants have a control
        // when the same default changes on Light / Second and Dark / Badge.
        const otherId = properties(reference)[1].id;
        editor.setInstanceComponentProperty(dark.explicit.id, otherId, basic.id);
        const assignDark = { kind: "instancePropertySet", id: dark.explicit.id, propertyId: other.id, value: basic.id };
        equal(send(writer, assignDark).revision, ++revision);
        const assigned = { ...reset, darkOverride: basic.id };
        await compare(false, assigned);

        const changed = await changeDefault(assigned, custom.id);
        const same = await changeDefault(changed, basic.id);
        await withReopened(reference, port, (reopened, copy) => exercise(reopened, copy, same));
      } finally {
        session.close();
        editor.dispose();
        editor.releaseGraphResources();
      }
    };
    await withReopened(core.graph, graph, exercise);
    await exercise(core.graph, graph);
  }
}

function sharedSwitchFixture(generate) {
  const fixture = sharedSwapFixture(generate, true);
  const { graph, set, rows: [, dark] } = fixture;
  const [state] = set.componentPropertyDefinitions;
  graph.updateNode(set.id, {
    componentPropertyDefinitions: [{ ...state, variantOptions: [...state.variantOptions, "Plain"] }],
  });
  const plain = graph.createNode("COMPONENT", set.id, {
    name: "State=Plain", componentPropertyValues: { State: "Plain" },
  });
  const [page] = graph.getPages();
  const pair = graph.createNode("COMPONENT", page.id, { name: "Pair" });
  for (const name of ["Action", "Secondary"])
    graph.createInstance(dark.member.id, pair.id, { name, isExposedInstance: true });
  const peer = graph.createInstance(pair.id, page.id);
  const editable = graph.createInstance(pair.id, page.id);
  return { ...fixture, plain, pair, peer, editable };
}

export async function sharedSwapSwitchArchiveCase(equal, ids, send) {
  const { openArchive, resolveFigComponent } = await import("../../engine/archive.mjs");
  const port = sharedSwitchFixture(ids()), core = sharedSwitchFixture(ids());
  const { graph, set, rows: [light, dark], basic, premium, custom, pair, peer, editable } = port;
  const session = bindDocument("switch shared swap", graph);
  const source = createEditor({ graph: core.graph });
  // Property IDs are generated independently and may change on import. Match each
  // assignment to the actual set definition, including an explicit default value.
  const read = design => {
    const badge = design.getNode(set.id).componentPropertyDefinitions.find(def => def.type === "INSTANCE_SWAP");
    const occurrence = node => ({
      member: node.componentId,
      assignments: Object.entries(node.componentPropertyAssignments).map(([key, value]) => [key === badge.id, value]),
      badges: design.getChildren(node.id).map(child => child.componentId),
    });
    return {
      page: [light.inherited, light.explicit, dark.inherited, dark.explicit].map(({ id }) => occurrence(design.getNode(id))),
      pairs: [pair, peer, editable].map(({ id }) => ({
        assignments: design.getNode(id).componentPropertyAssignments,
        children: design.getChildren(id).map(node => [node.name, occurrence(node)]),
      })),
    };
  };
  const compare = () => {
    source.flushComponentSync();
    equal(read(graph), read(core.graph));
  };
  try {
    const writer = session.attach("writer");
    const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: light.layer.id,
      field: "INSTANCE_SWAP", name: "Badge" });
    const coreId = source.exposeComponentProperty(core.rows[0].layer.id, "INSTANCE_SWAP", "Badge");
    compare();
    for (const layerId of [dark.layer.id, light.member.childIds[1]]) {
      send(writer, { kind: "componentSwapBind", id: set.id, layerId, propertyId });
      equal(source.bindComponentProperty(layerId, "INSTANCE_SWAP", coreId), true);
      compare();
    }
    const [action] = exposedInstances(graph, editable);
    for (const [node, value] of [[light.explicit, custom.id], [dark.explicit, basic.id], [action, custom.id]]) {
      send(writer, { kind: "instancePropertySet", id: node.id, propertyId, value });
      source.setInstanceComponentProperty(node.id, coreId, value);
      compare();
    }
    const setWithHistory = ({ id }, value, key = "prop:state", referenceKey = key) => {
      const before = read(graph);
      source.setInstanceComponentProperty(id, referenceKey, value);
      send(writer, { kind: "instancePropertySet", id, propertyId: key, value });
      compare();
      const after = read(graph);
      send(writer, undo);
      source.undo.undo();
      compare();
      equal(read(graph), before);
      send(writer, redo);
      source.undo.redo();
      compare();
      equal(read(graph), after);
    };
    for (const node of [light.inherited, light.explicit]) setWithHistory(node, "Dark");
    for (const node of [dark.inherited, dark.explicit, action]) setWithHistory(node, "Light");
    send(writer, { kind: "componentPropertyDefault", id: set.id, propertyId, value: premium.id });
    source.setComponentPropertyDefault(set.id, coreId, premium.id);
    compare();
    const inherited = { member: dark.member.id, assignments: [], badges: [premium.id] };
    const switched = { member: light.member.id, assignments: [[true, custom.id]], badges: [custom.id, custom.id] };
    const pairState = actionState => ({
      assignments: {},
      children: [["Action", actionState], ["Secondary", inherited]],
    });
    const checkArchive = async actionState => {
      const expected = {
        page: [
          inherited,
          { member: dark.member.id, assignments: [[true, custom.id]], badges: [custom.id] },
          { member: light.member.id, assignments: [], badges: [premium.id, premium.id] },
          { member: light.member.id, assignments: [[true, basic.id]], badges: [basic.id, basic.id] },
        ],
        pairs: [pairState(inherited), pairState(inherited), pairState(actionState)],
      };
      equal(read(graph), expected);
      const reference = await parseFigFile((await figFormat.writeDocument(core.graph)).data);
      const reopened = await openArchive((await figFormat.writeDocument(graph)).data);
      try {
        equal(read(reopened.graph), read(reference));
        equal(read(reopened.graph), expected);
      } finally {
        reopened.close();
      }
    };
    await checkArchive(switched);
    setWithHistory(action, "Plain");
    await checkArchive({ member: port.plain.id, assignments: [[true, custom.id]], badges: [] });
    setWithHistory(action, "Light");
    await checkArchive(switched);

    setWithHistory(action, "Plain");
    const change = { kind: "instancePropertySet", id: action.id, propertyId, value: basic.id };
    const picker = () => projectPropertyControls(graph, editable.parentId, editable, {
      access: "edit", componentPropertyDefinitions: [],
      exposedInstances: [{ id: action.id, componentPropertyDefinitions: componentPropertyDefinitions(graph, action) }],
    }).exposedGroups[0].swaps[0];
    const before = writer.snapshot();
    for (const value of [pair.id, port.plain.id, light.member.id, dark.member.id, "missing"])
      equal(writer.apply(writer.request({ ...change, value })).reason, "invalid");
    for (const id of [editable.id, light.member.childIds[1]]) {
      graph.updateNode(id, { locked: true });
      equal(picker().disabled, true);
      equal(writer.apply(writer.request(change)).reason, "invalid");
      graph.updateNode(id, { locked: false });
      equal(picker().disabled, false);
    }
    equal(writer.snapshot(), before);
    setWithHistory(action, basic.id, propertyId, coreId);
    await checkArchive({ member: port.plain.id, assignments: [[true, basic.id]], badges: [] });
    const plainCopy = await parseFigFile((await figFormat.writeDocument(graph)).data);
    setWithHistory(action, "Light");
    await checkArchive({ member: light.member.id, assignments: [[true, basic.id]], badges: [basic.id, basic.id] });

    const pairs = plainCopy.addPage("Pairs");
    for (const node of [pair, peer, editable]) plainCopy.reparentNode(node.id, pairs.id);
    const choices = plainCopy.addPage("Choices");
    const parts = plainCopy.addPage("Parts");
    // Both Nested → Violet and Indirect → Contains Pair cross the same page boundary.
    const violet = plainCopy.createNode("COMPONENT", parts.id, { name: "Violet" });
    const mark = plainCopy.createNode("RECTANGLE", violet.id, { name: "Mark" });
    const nested = plainCopy.createNode("COMPONENT", choices.id, { name: "Nested" });
    plainCopy.createInstance(violet.id, nested.id);
    const cyclic = plainCopy.createNode("COMPONENT", parts.id, { name: "Contains Pair" });
    const frame = plainCopy.createNode("FRAME", cyclic.id);
    plainCopy.createInstance(pair.id, frame.id);
    const indirect = plainCopy.createNode("COMPONENT", choices.id, { name: "Indirect" });
    plainCopy.createInstance(cyclic.id, indirect.id);
    const swapped = plainCopy.createNode("COMPONENT", choices.id, { name: "Override" });
    const parent = plainCopy.createInstance(nested.id, swapped.id);
    plainCopy.swapInstanceComponent(parent.childIds[0], pair.id);
    const makeHolder = name => {
      const slot = createComponentPropertyId();
      const holder = plainCopy.createNode("COMPONENT", choices.id, {
        name, componentPropertyDefinitions: [{ id: slot, name: "Body", type: "SLOT", defaultValue: "" }],
      });
      plainCopy.createNode("FRAME", holder.id, {
        name: name + " Body", componentPropertyReferences: [{ propertyId: slot, field: "SLOT_CONTENT" }],
      });
      return holder;
    };
    const holder = makeHolder("Holder");
    const slotted = (component, main = holder) => {
      const badge = plainCopy.createNode("COMPONENT", choices.id, { name: main.name + " with " + component.name });
      const instance = plainCopy.createInstance(main.id, badge.id);
      const [body] = instanceSlotFrames(plainCopy, instance);
      clearSlotContent(plainCopy, slotScope(plainCopy, body.id));
      plainCopy.createInstance(component.id, body.id);
      return badge;
    };
    const safeSlot = slotted(violet);
    const slotCycle = slotted(pair);
    const dormantHolder = makeHolder("Dormant");
    const dormant = slotted(pair, dormantHolder);
    const safe = [violet, nested, safeSlot, dormant];
    const blocked = [cyclic, indirect, swapped, slotCycle];
    const pages = [choices, parts];
    for (const page of pages) plainCopy.createNode("RECTANGLE", page.id, { name: "Unrelated" });
    const roots = design => pages.map(page => design.getChildren(page.id).map(node => node.id));
    const loadedRoots = new Map([
      [violet, [[], [violet.id]]],
      [nested, [[nested.id], [violet.id]]],
      [safeSlot, [[holder.id, safeSlot.id], [violet.id]]],
      [dormant, [[dormantHolder.id, dormant.id], []]],
    ]);
    const checkPending = (file, choice) => {
      for (const page of pages) equal(file.pending(page.id), true);
      equal(roots(file.graph), choice ? loadedRoots.get(choice) : [[], []]);
    };
    // As in Core's slot-content patch test, keep the assignment but remove its frame binding.
    const buffer = (await figFormat.writeDocument(plainCopy)).data.slice().buffer;
    const { nodeChanges, thumbnailPNG, metaJSON } = parseFigBuffer(buffer);
    const { guid, parameterConsumptionMap } = nodeChanges.find(record => record.name === "Dormant Body");
    const bindSlot = (bytes, bound) => {
      const fields = [{ guid, set: { parameterConsumptionMap: bound ? parameterConsumptionMap : { entries: [] } }, unset: [] }];
      return readStreamBytes(patchFigArchive(bytes, { fields, records: [], blobs: [], removed: [], replaceVariables: false },
        { thumbnailPNG, metaJSON, images: [] }));
    };
    const initial = await bindSlot(buffer, false);
    // Keep the override to Pair but delete the layer it addresses, as FIG can do.
    const removed = [stringToGuid(nested.childIds[0])];
    const stale = await readStreamBytes(patchFigArchive(initial.slice().buffer,
      { records: [], blobs: [], removed, replaceVariables: false }, { thumbnailPNG, metaJSON, images: [] }));
    const checkRemovedTarget = async data => {
      const file = await openArchive(data);
      const live = file.graph;
      const editing = bindDocument("removed swap target", live);
      try {
        const view = editing.attach("writer");
        send(view, { kind: "page", id: pairs.id });
        const outer = live.getNode(editable.id);
        const [child] = exposedInstances(live, outer);
        const definitions = componentPropertyDefinitions(live, child);
        const offered = () => projectPropertyControls(live, pairs.id, outer, {
          access: "edit", componentPropertyDefinitions: [],
          exposedInstances: [{ id: child.id, componentPropertyDefinitions: definitions }],
        }).exposedGroups[0].swaps[0].options.some(option => option.id === swapped.id);
        if (data === initial) {
          equal(offered(), false);
          const [target] = resolveFigComponent(live, nested.id).childIds;
          live.reparentNode(target, pairs.id);
          equal(offered(), true);
          live.reparentNode(target, nested.id);
          equal(offered(), false);
          live.deleteNode(target);
        }
        equal(offered(), true);
        equal(live.getNode(swapped.id), undefined);
        send(view, { kind: "instancePropertySet", id: child.id,
          propertyId: definitions.find(def => def.name === "Badge").id, value: swapped.id });
        equal(canCreateInstance(live, swapped.id, child.id), true);
        equal(live.getChildren(swapped.id)[0].childIds, []);
        for (const page of pages) equal(file.pending(page.id), true);
      } finally {
        editing.close();
        file.close();
      }
    };
    await checkRemovedTarget(stale);
    await checkRemovedTarget(initial);
    const step = async (reference, data, choice, property, value, member, count) => {
      const after = { member, assignments: [[true, choice.id]], badges: Array(count).fill(choice.id) };
      const file = await openArchive(data);
      const live = file.graph;
      const editing = bindDocument("unopened swap", live);
      try {
        const view = editing.attach("writer");
        send(view, { kind: "page", id: pairs.id });
        const outer = live.getNode(editable.id);
        const [child] = exposedInstances(live, outer);
        const definitions = componentPropertyDefinitions(live, child);
        const picker = () => projectPropertyControls(live, pairs.id, outer, {
          access: "edit", componentPropertyDefinitions: [],
          exposedInstances: [{ id: child.id, componentPropertyDefinitions: definitions }],
        }).exposedGroups[0].swaps[0];
        const intent = { kind: "instancePropertySet", id: child.id,
          propertyId: definitions.find(def => def.name === property).id, value };
        const before = read(live);
        checkPending(file, property === "Badge" ? undefined : choice);
        equal(before, read(reference.graph));
        const [original] = exposedInstances(reference.graph, reference.graph.getNode(editable.id));
        for (const candidate of [...safe, ...blocked])
          equal(canCreateInstance(reference.graph, candidate.id, original.id), safe.includes(candidate));
        const key = componentPropertyDefinitions(reference.graph, original).find(def => def.name === property).id;
        reference.setInstanceComponentProperty(original.id, key, value);
        reference.flushComponentSync();
        equal(read(reference.graph).pairs[2].children[0][1], after);
        if (property === "Badge") {
          // Pair contains Dark. All paths to Pair are safe under a standalone Light.
          const standalone = live.getNode(dark.inherited.id);
          const standalonePicker = projectPropertyControls(live, standalone.parentId, standalone, {
            access: "edit", componentPropertyDefinitions: componentPropertyDefinitions(live, standalone),
          }).swaps[0];
          for (const { id } of blocked) {
            equal(canCreateInstance(reference.graph, id, standalone.id), true);
            equal(standalonePicker.options.some(option => option.id === id), true);
          }
          checkPending(file);
          const unchanged = view.snapshot();
          for (const id of [editable.id, live.getNode(light.member.id).childIds[1]]) {
            live.updateNode(id, { locked: true });
            equal(picker().disabled, true);
            equal(view.apply(view.request(intent)).reason, "invalid");
            checkPending(file);
            live.updateNode(id, { locked: false });
          }
          equal(view.snapshot(), unchanged);
          const { options, disabled } = picker();
          equal(disabled, false);
          for (const { id, name } of safe)
            equal(options.filter(option => option.id === id), [{ id, label: name, preferred: false }]);
          for (const { id } of blocked) {
            equal(options.some(option => option.id === id), false);
            equal(view.apply(view.request({ ...intent, value: id })).reason, "invalid");
            equal(live.getNode(id), undefined);
          }
          equal(view.snapshot(), unchanged);
          checkPending(file);
          for (const { id } of safe) equal(live.getNode(id), undefined);
        }
        send(view, intent);
        checkPending(file, choice);
        for (const { id } of blocked) equal(live.getNode(id), undefined);
        equal(read(live), read(reference.graph));
        send(view, undo);
        reference.undo.undo();
        checkPending(file, choice);
        equal(read(live), before);
        equal(read(live), read(reference.graph));
        send(view, redo);
        reference.undo.redo();
        checkPending(file, choice);
        equal(read(live), read(reference.graph));
        equal(read(live).pairs[2].children[0][1], after);
        const saved = (await file.save()).data;
        checkPending(file, choice);
        const reopened = await parseFigFile(saved);
        equal(read(reopened), read(reference.graph));
        equal(roots(reopened), roots(plainCopy));
        for (const [container, target] of [[nested, violet], [indirect, cyclic], [frame, pair]]) {
          const [instance] = reopened.getChildren(container.id);
          equal(instanceMainComponent(reopened, instance)?.id, target.id);
        }
        if (choice === dormant) {
          // Binding the frame again must reveal the original Pair after either save.
          const rebound = await parseFigFile(await bindSlot(saved.slice().buffer, true));
          const [instance] = rebound.getChildren(dormant.id);
          const [body] = instanceSlotFrames(rebound, instance);
          equal(rebound.getChildren(body.id)[0]?.componentId, pair.id);
        }
        if (choice !== violet) for (const design of [live, reference.graph, reopened]) {
          const [action] = exposedInstances(design, design.getNode(editable.id));
          for (const badge of [design.getNode(choice.id), ...design.getChildren(action.id)]) {
            if (choice === dormant) {
              const [instance] = design.getChildren(badge.id);
              equal(instanceSlotFrames(design, instance).length, 0);
              equal(design.getChildren(design.getChildren(instance.id)[0].id).length, 0);
              continue;
            }
            const container = choice === safeSlot
              ? instanceSlotFrames(design, design.getChildren(badge.id)[0])[0] : badge;
            const [inner] = design.getChildren(container.id);
            equal(instanceMainComponent(design, inner)?.id, violet.id);
            equal(design.getChildren(inner.id).map(layer => layer.name), ["Mark"]);
          }
        }
        return saved;
      } finally {
        editing.close();
        file.close();
      }
    };
    const editMark = async (file, reference, scenario) => {
      const editing = bindDocument("edit Violet", file.graph);
      const view = editing.attach("writer");
      const savePending = Boolean(scenario);
      const shown = { name: "Show mark", visible: true };
      const off = { ...shown, visible: false };
      const renamed = { ...shown, name: "Show star" };
      // Compare the actual child lists with a full parse, restricting only Core's
      // pending Choices page to the one root already needed by the two badges.
      const layers = (design, pending = false) => {
        const rows = [];
        const visit = id => {
          const node = design.getNode(id);
          rows.push({ id, parent: node.parentId, component: node.componentId, name: node.name, visible: node.visible });
          const children = pending && id === choices.id ? [nested.id] : node.childIds;
          children.forEach(visit);
        };
        for (const page of design.getPages()) visit(page.id);
        equal(new Set(rows.map(row => row.id)).size, rows.length);
        return rows;
      };
      const compare = (design, { name, visible }, { pending = false, core = reference.graph, exposed = true } = {}) => {
        reference.flushComponentSync();
        const expected = layers(core, pending);
        const marks = expected.filter(row => row.name === "Mark");
        equal(marks.map(mark => mark.visible), Array(pending ? 4 : 5).fill(visible));
        equal(layers(design), expected);
        equal(read(design), read(core));
        for (const graph of [core, design]) {
          if (!pending) {
            const [owner] = graph.getChildren(safeSlot.id);
            const [body] = instanceSlotFrames(graph, owner);
            equal(owner.componentPropertyAssignments[slotPropertyId(body)], "");
            equal(graph.getChildren(body.id).map(child => child.componentId), [violet.id]);
          }
          const definitions = graph.getNode(violet.id).componentPropertyDefinitions;
          equal(definitions.length, exposed ? 1 : 0);
          if (!exposed) continue;
          const [definition] = definitions;
          equal([definition.name, definition.type, definition.defaultValue], [name, "BOOLEAN", String(visible)]);
          equal(graph.getNode(mark.id).componentPropertyReferences, [{ propertyId: definition.id, field: "VISIBLE" }]);
        }
      };
      const checkHistory = (revision, dirty) => {
        const state = view.snapshot();
        equal([state.page, state.revision, state.dirty], [savePending ? parts.id : choices.id, revision, dirty]);
        equal([state.undo, state.redo], [reference.undo.undoLabel, reference.undo.redoLabel]);
      };
      const changeHistory = (command, revision, dirty, state) => {
        send(view, command);
        reference.undo[command.kind]();
        checkHistory(revision, dirty);
        compare(file.graph, state);
      };
      const save = async (revision, state) => {
        const ticket = editing.beginSave();
        const saved = (await file.save()).data;
        equal(ticket.complete(true), true);
        checkHistory(revision, false);
        equal(file.pending(choices.id), false);
        compare(file.graph, state);
        const expected = (await figFormat.writeDocument(reference.graph)).data;
        return { saved, expected, state };
      };
      const checkCopy = async ({ saved, expected, state }) => {
        const records = parseFigBuffer(saved.slice().buffer).nodeChanges;
        equal(new Set(records.map(record => JSON.stringify(record.guid))).size, records.length);
        const core = await parseFigFile(expected);
        compare(await parseFigFile(saved), state, { core });
        const copy = await openArchive(saved);
        try {
          await copy.load(pairs.id);
          checkPending(copy, nested);
          await copy.load(parts.id);
          equal(copy.pending(choices.id), true);
          compare(copy.graph, state, { core, pending: true });
          equal(await copy.load(choices.id), true);
          equal(copy.pending(choices.id), false);
          compare(copy.graph, state, { core });
        } finally {
          copy.close();
        }
      };
      try {
        send(view, { kind: "page", id: parts.id });
        equal(file.pending(parts.id), false);
        equal(file.pending(choices.id), true);
        if (scenario === "reopened") {
          checkHistory(0, false);
          compare(file.graph, renamed, { pending: true });
          // Resolve each imported definition independently. FIG can remap property IDs.
          const [property] = file.graph.getNode(violet.id).componentPropertyDefinitions;
          const [original] = reference.graph.getNode(violet.id).componentPropertyDefinitions;
          const hidden = { ...renamed, visible: false };
          send(view, { kind: "componentPropertyDefault", id: violet.id, propertyId: property.id, value: "false" });
          equal(reference.setComponentPropertyDefault(violet.id, original.id, "false"), true);
          checkHistory(1, true);
          equal(file.pending(choices.id), true);
          compare(file.graph, hidden, { pending: true });
          const first = await save(1, hidden);
          changeHistory(undo, 2, true, renamed);
          const second = await save(2, renamed);
          await checkCopy(first);
          await checkCopy(second);
          return;
        }
        compare(file.graph, shown, { pending: true, exposed: false });
        const { propertyId } = send(view, { kind: "componentPropertyExpose", id: mark.id, name: shown.name });
        const key = reference.exposeComponentProperty(mark.id, "VISIBLE", shown.name);
        send(view, { kind: "componentPropertyDefault", id: violet.id, propertyId, value: "false" });
        equal(reference.setComponentPropertyDefault(violet.id, key, "false"), true);
        equal(file.pending(choices.id), true);
        compare(file.graph, off, { pending: true });
        if (!savePending) {
          send(view, { kind: "page", id: choices.id });
          equal(file.pending(choices.id), false);
          compare(file.graph, off);
          changeHistory(undo, 3, true, shown);
          changeHistory(redo, 4, true, off);
        }
        // Core's FIG writer loads pages that use an edited component during export.
        equal(file.pending(choices.id), savePending);
        const hidden = await save(savePending ? 2 : 4, off);
        let redone;
        if (savePending) {
          changeHistory(undo, 3, true, shown);
          const restored = await save(3, shown);
          const branch = scenario === "rename";
          if (branch) {
            send(view, { kind: "componentPropertyRename", id: violet.id, propertyId, name: renamed.name });
            equal(reference.renameComponentProperty(violet.id, key, renamed.name), true);
            checkHistory(4, true);
            compare(file.graph, renamed);
            equal(file.graph.getNode(violet.id).componentPropertyDefinitions[0].id, propertyId);
            const before = view.snapshot();
            equal(view.apply(view.request(redo)).reason, "empty-history");
            equal(reference.undo.redo(), null);
            equal(view.snapshot(), before);
          } else {
            changeHistory(redo, 4, true, off);
          }
          // Undo must return to the second save even though the revision advances.
          changeHistory(undo, 5, false, shown);
          const final = branch ? renamed : off;
          changeHistory(redo, 6, true, final);
          redone = await save(6, final);
          await checkCopy(redone);
          await checkCopy(restored);
        }
        await checkCopy(hidden);
        return redone;
      } finally {
        editing.close();
      }
    };
    const checkChoice = async (choice, afterSecondSave) => {
      const reference = createEditor({ graph: await parseFigFile(initial) });
      try {
        const edited = await step(reference, initial, choice, "Badge", choice.id, port.plain.id, 0);
        const restored = await step(reference, edited, choice, "State", "Light", light.member.id, 2);
        const file = await openArchive(restored);
        try {
          await file.load(pairs.id);
          checkPending(file, choice);
          equal(read(file.graph), read(reference.graph));
          if (choice === nested) return await editMark(file, reference, afterSecondSave);
        } finally {
          file.close();
        }
      } finally {
        reference.dispose();
        reference.releaseGraphResources();
      }
    };
    for (const choice of safe) await checkChoice(choice);
    await checkChoice(nested, "redo");
    const { saved, expected } = await checkChoice(nested, "rename");
    const reopened = createEditor({ graph: await parseFigFile(expected) });
    try {
      const file = await openArchive(saved);
      try {
        await file.load(pairs.id);
        checkPending(file, nested);
        await editMark(file, reopened, "reopened");
      } finally {
        file.close();
      }
    } finally {
      reopened.dispose();
      reopened.releaseGraphResources();
    }
  } finally {
    source.dispose();
    source.releaseGraphResources();
    session.close();
  }
}

export function componentCases(test, equal, ids, send) {
  test("Linking another layer honors earlier swap assignments", () => {
    const { graph, set, rows: [first], basic, premium, custom } = sharedSwapFixture(ids(), true);
    const session = bindDocument("earlier swap", graph);
    try {
      const writer = session.attach("writer");
      const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: first.layer.id,
        field: "INSTANCE_SWAP", name: "Badge" });
      send(writer, { kind: "instancePropertySet", id: first.explicit.id, propertyId, value: custom.id });
      const check = (linked, value) => {
        for (const owner of [first.member, first.inherited, first.explicit]) {
          const expected = owner === first.explicit ? custom.id : value;
          equal(graph.getChildren(owner.id).map(child => child.componentId), [expected, linked ? expected : premium.id]);
          equal(owner.componentPropertyAssignments[propertyId] ?? null, owner === first.explicit ? custom.id : null);
        }
      };
      check(false, basic.id);
      send(writer, { kind: "componentSwapBind", id: set.id, layerId: first.member.childIds[1], propertyId });
      check(true, basic.id);
      send(writer, undo);
      check(false, basic.id);
      send(writer, redo);
      check(true, basic.id);
      send(writer, { kind: "componentPropertyDefault", id: set.id, propertyId, value: premium.id });
      check(true, premium.id);
      // The port recorded the earlier choice on both paths during linking.
      // Detaching Second must leave its own swap in place.
      const layerId = first.member.childIds[1];
      send(writer, { kind: "componentSwapUnbind", id: set.id, layerId, propertyId });
      equal(graph.getNode(layerId).componentPropertyReferences, []);
      send(writer, { kind: "instancePropertySet", id: first.explicit.id, propertyId, value: basic.id });
      equal(graph.getChildren(first.explicit.id).map(child => child.componentId), [basic.id, custom.id]);
      const copy = sharedSwapFixture(ids(), true);
      const playback = replay("detached swap replay", session.log(), undefined, copy.graph);
      try {
        equal(copy.graph.getNode(layerId).componentPropertyReferences, []);
        equal(copy.graph.getChildren(first.explicit.id).map(child => child.componentId), [basic.id, custom.id]);
      } finally {
        playback.session.close();
      }
    } finally {
      session.close();
    }
  });
  test("A set shares a swap default across linked variants through history and replay", () => {
    const port = sharedSwapFixture(ids()), core = sharedSwapFixture(ids());
    const { graph, set, rows: [first, second], basic, premium, custom } = port;
    const session = bindDocument("shared swap", graph);
    const source = createEditor({ graph: core.graph });
    try {
      const writer = session.attach("writer");
      const { propertyId } = send(writer, { kind: "componentPropertyExpose", id: first.layer.id,
        field: "INSTANCE_SWAP", name: "Badge" });
      const coreId = source.exposeComponentProperty(core.rows[0].layer.id, "INSTANCE_SWAP", "Badge");
      const bind = { kind: "componentSwapBind", id: set.id, layerId: second.layer.id, propertyId };
      const change = { kind: "componentPropertyDefault", id: set.id, propertyId, value: premium.id };
      const compare = () => {
        source.flushComponentSync();
        equal(sharedSwapState(port), sharedSwapState(core));
      };
      const step = (intent, direct) => {
        const before = sharedSwapState(port);
        equal(direct(), true);
        send(writer, intent);
        compare();
        const after = sharedSwapState(port);
        send(writer, undo);
        source.undo.undo();
        compare();
        equal(sharedSwapState(port), before);
        send(writer, redo);
        source.undo.redo();
        compare();
        equal(sharedSwapState(port), after);
      };
      const unlinked = writer.snapshot();
      for (const invalid of [{ ...bind, propertyId: "prop:state" }, { ...bind, layerId: first.layer.id },
        { ...bind, layerId: second.explicit.childIds[0] }, { ...bind, id: first.member.id }])
        equal(writer.apply(writer.request(invalid)).reason, "invalid");
      for (const node of [set, second.member, second.layer]) {
        graph.updateNode(node.id, { locked: true });
        equal(writer.apply(writer.request(bind)).reason, "invalid");
        graph.updateNode(node.id, { locked: false });
      }
      equal(writer.snapshot(), unlinked);
      step(bind, () => source.bindComponentProperty(core.rows[1].layer.id, "INSTANCE_SWAP", coreId));
      for (const row of port.rows) {
        const value = row === first ? custom.id : basic.id;
        send(writer, { kind: "instancePropertySet", id: row.explicit.id, propertyId, value });
        source.setInstanceComponentProperty(row.explicit.id, coreId, value);
      }
      compare();
      const before = writer.snapshot();
      for (const intent of [bind, { ...bind, layerId: first.explicit.childIds[0] },
        { ...change, value: first.member.id }, { ...change, value: second.member.id }])
        equal(writer.apply(writer.request(intent)).reason, "invalid");
      graph.updateNode(second.layer.id, { locked: true });
      equal(writer.apply(writer.request(change)).reason, "invalid");
      graph.updateNode(second.layer.id, { locked: false });
      equal(writer.snapshot(), before);
      step(change, () => source.setComponentPropertyDefault(core.set.id, coreId, premium.id));
      equal(sharedSwapState(port), { value: premium.id, rows: [custom.id, basic.id].map(value => ({
        linked: true, children: [premium.id, premium.id, value], assignments: [null, value],
      })) });
      const copy = sharedSwapFixture(ids());
      const playback = replay("shared swap replay", session.log(), undefined, copy.graph);
      try {
        equal(sharedSwapState(copy), sharedSwapState(port));
      } finally {
        playback.session.close();
      }
    } finally {
      source.dispose();
      source.releaseGraphResources();
      session.close();
    }
  });
  test("Slot authoring matches Core through history and replay", () => slotCase(equal, ids, send));
  test("Variant axes and values match Core through history and replay", () => variantCase(equal, ids, send));
  test("Boolean visibility authoring matches Core through history and replay", () => visibilityCase(equal, ids, send));
  test("Text property authoring matches Core through history and replay", () => textPropertyCase(equal, ids, send));
  test("Direct bound-text edits match Core through history", () => boundTextCase(equal, ids, send));
  test("Component property rename and delete match Core through history and replay", () => propertyRenameDeleteCase(equal, ids, send));
  test("Component set property mutations match Core's types and name scope", () => propertySetMutationCase(equal, ids, send));
  test("Exposed nested instances match Core through history and replay", () => nestedExposureCase(equal, ids, send));
  test("A new swap binding edits one page instance and replays with its new property ID", () => {
    const { graph, card, button, outer, locked, loop, star } = swapFixture(ids());
    const session = bindDocument("page swap", graph);
    try {
      const writer = session.attach("writer");
      const [, source] = graph.getChildren(card.id);
      const expose = { kind: "componentPropertyExpose", id: source.id, field: "INSTANCE_SWAP", name: "Accessory" };
      const { propertyId } = send(writer, expose);
      const swap = { kind: "instancePropertySet", id: outer.id, propertyId, value: star.id };
      const before = writer.snapshot();
      for (const intent of [
        { ...expose, name: "Second binding" }, { ...expose, id: outer.childIds[1] },
        { ...swap, id: locked.id }, { ...swap, value: card.id }, { ...swap, value: loop.id },
      ]) equal(writer.apply(writer.request(intent)).reason, "invalid");
      equal(writer.snapshot(), before);
      const check = ({ graph, card, outer }) => {
        const [definition] = card.componentPropertyDefinitions;
        equal(definition.defaultValue, button.id);
        equal(graph.getChildren(card.id)[1].componentPropertyReferences,
          [{ propertyId: definition.id, field: "INSTANCE_SWAP" }]);
        equal(outer.componentPropertyAssignments, { [definition.id]: star.id });
        equal(graph.getChildren(outer.id).map(layer => layer.componentId), [button.id, star.id]);
      };
      send(writer, swap);
      check({ graph, card, outer });
      const copy = swapFixture(ids());
      const playback = replay("page swap replay", session.log(), undefined, copy.graph);
      try {
        equal(copy.card.componentPropertyDefinitions[0].id !== propertyId, true);
        check(copy);
      } finally {
        playback.session.close();
      }
    } finally {
      session.close();
    }
  });
  test("A swap default updates inherited children and remaps its new component on replay", () => {
    const original = swapFixture(ids());
    const { graph, card, outer, loop, button, star } = original;
    const session = bindDocument("swap default", graph);
    try {
      const writer = session.attach("writer");
      const layer = send(writer, make("New", "FRAME")).created;
      const value = send(writer, { kind: "componentCreate", ids: [layer] }).created;
      const [, source] = graph.getChildren(card.id);
      const { propertyId } = send(writer, {
        kind: "componentPropertyExpose", id: source.id, field: "INSTANCE_SWAP", name: "Accessory",
      });
      send(writer, { kind: "instancePropertySet", id: outer.id, propertyId, value: star.id });
      const edit = { kind: "componentPropertyDefault", id: card.id, propertyId, value };
      const before = writer.snapshot();
      for (const invalid of [card.id, loop.id, outer.id, "missing", false])
        equal(writer.apply(writer.request({ ...edit, value: invalid })).reason, "invalid");
      for (const node of [source, card]) {
        graph.updateNode(node.id, { locked: true });
        equal(writer.apply(writer.request(edit)).reason, "invalid");
        graph.updateNode(node.id, { locked: false });
      }
      equal(writer.snapshot(), before);
      send(writer, edit);
      const check = ({ graph, card, locked, outer }, expected) => {
        const [def] = card.componentPropertyDefinitions;
        equal(def.defaultValue, expected);
        for (const node of [card, locked, outer]) {
          equal(graph.getChildren(node.id).map(child => child.componentId),
            [button.id, node === outer ? star.id : expected]);
          equal(node.componentPropertyAssignments, node === outer ? { [def.id]: star.id } : {});
        }
      };
      check(original, value);
      send(writer, { kind: "undo" });
      check(original, button.id);
      send(writer, { kind: "redo" });
      check(original, value);
      let generate = ids();
      const copy = swapFixture(() => generate());
      generate = ids(5252);
      const playback = replay("swap default replay", session.log(), undefined, copy.graph);
      try {
        const target = copy.card.componentPropertyDefinitions[0].defaultValue;
        equal(target !== value, true);
        equal(copy.graph.getNode(target).name, "New");
        check(copy, target);
      } finally {
        playback.session.close();
      }
    } finally {
      session.close();
    }
  });
  test("An exposed swap rejects cycles and replays a newly created choice by ID", () => {
    const { graph, card, button, outer, locked, loop } = swapFixture(ids());
    const session = bindDocument("swap", graph);
    try {
      const writer = session.attach("writer");
      const layer = send(writer, make("New", "FRAME")).created;
      const replacement = send(writer, { kind: "componentCreate", ids: [layer] }).created;
      const [action, hidden] = graph.getChildren(outer.id);
      const swap = { kind: "instancePropertySet", id: action.id, propertyId: "10:1", value: replacement };
      const before = writer.snapshot();
      for (const value of [button.id, card.id, loop.id, outer.id, "missing"])
        equal(writer.apply(writer.request({ ...swap, value })).reason, "invalid");
      for (const id of [hidden.id, locked.childIds[0]])
        equal(writer.apply(writer.request({ ...swap, id })).reason, "invalid");
      for (const layer of [action, graph.getChildren(action.id)[0]]) {
        graph.updateNode(layer.id, { locked: true });
        equal(writer.apply(writer.request(swap)).reason, "invalid");
        graph.updateNode(layer.id, { locked: false });
      }
      equal(writer.snapshot(), before);
      send(writer, swap);
      equal(graph.getChildren(action.id)[0].componentId, replacement);
      let generate = ids();
      const copy = swapFixture(() => generate());
      generate = ids(5252);
      const playback = replay("swap replay", session.log(), undefined, copy.graph);
      try {
        const [nested] = copy.graph.getChildren(copy.outer.id);
        const target = copy.graph.getChildren(nested.id)[0].componentId;
        equal(target !== replacement, true);
        equal(copy.graph.getNode(target).name, "New");
        equal(nested.componentPropertyAssignments["10:1"], target);
      } finally {
        playback.session.close();
      }
    } finally {
      session.close();
    }
  });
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

async function librarySwapCase(equal, ids, send) {
  const { graph: library, card } = swapFixture(ids());
  library.updateNode(card.id, { componentKey: "card" });
  const libraryId = "cards";
  const revision = await publishLibraryInDocument(library, { libraryId, name: "Cards" });
  const graph = new SceneGraph(ids(5252));
  const session = bindDocument("library swap", graph);
  try {
    const writer = session.attach("writer");
    const { created } = send(writer, { type: "libraryInsert", libraryId, revision, assetKey: "card", x: 0, y: 0 });
    const instance = graph.getNode(created);
    const [action] = exposedInstances(graph, instance);
    const [icon] = graph.getChildren(action.id);
    const original = icon.componentId;
    const replacement = graph.createNode("COMPONENT", instance.parentId, { name: "Local" });
    const definitions = componentPropertyDefinitions(graph, action);
    const swap = { kind: "instancePropertySet", id: action.id, propertyId: definitions[0].id, value: replacement.id };
    const picker = () => projectPropertyControls(graph, instance.parentId, instance, {
      access: "edit", componentPropertyDefinitions: [],
      exposedInstances: [{ id: action.id, componentPropertyDefinitions: definitions }],
    }).exposedGroups[0].swaps[0];
    equal([instance.locked, action.locked, icon.locked, picker().disabled], [false, true, true, false]);
    graph.updateNode(created, { locked: true });
    equal(picker().disabled, true);
    equal(writer.apply(writer.request(swap)).reason, "invalid");
    graph.updateNode(created, { locked: false });
    send(writer, swap);
    equal([icon.componentId, picker().value], [replacement.id, replacement.id]);
    const [source] = graph.getChildren(instance.componentId);
    equal(graph.getChildren(source.id)[0].componentId, original);
    send(writer, undo);
    equal(graph.getChildren(action.id)[0].componentId, original);
  } finally {
    session.close();
  }
}

function placedCard(design, node) {
  while (node.type === "FRAME") {
    const children = design.getChildren(node.id);
    node = children.find(child => child.type === "INSTANCE") ?? children[0];
  }
  return node;
}

async function checkDeferredLibraryLock(equal, consumer) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const buffer = consumer.slice().buffer;
  const { nodeChanges, thumbnailPNG, metaJSON } = parseFigBuffer(buffer);
  const { guid, symbolData } = nodeChanges.find(record => record.name === "Later card");
  // A root symbol override can be the only saved lock on the instance.
  symbolData.symbolOverrides.find(item => {
    const [target, child] = item.guidPath.guids;
    return !child && target.sessionID === symbolData.symbolID.sessionID && target.localID === symbolData.symbolID.localID;
  }).locked = true;
  const fields = [{ guid, set: { symbolData }, unset: [] }];
  const data = await readStreamBytes(patchFigArchive(buffer,
    { fields, records: [], blobs: [], removed: [], replaceVariables: false }, { thumbnailPNG, metaJSON, images: [] }));
  const file = await openArchive(data);
  try {
    const [, later] = file.graph.getPages();
    equal(file.pending(later.id), true);
    file.load(later.id);
    for (const design of [await parseFigFile(data), file.graph]) {
      const card = placedCard(design, design.getChildren(later.id)[0]);
      equal([card.locked, card.instanceOverrides.self.get("locked")], [true, true]);
    }
  } finally {
    file.close();
  }
}

async function librarySwapUpdateCase(equal, send, {
  framed = false, horizontal = false, unvisited = false, newIcon = false, recreate = false,
} = {}) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const { consumer, publication } = await librarySwapFixture({ framed, horizontal, newIcon, recreate });
  await checkDeferredLibraryLock(equal, consumer);
  const revision = await readPublishedLibraryRevision(await parseFigFile(publication));
  const reference = await parseFigFile(consumer);
  const editor = createEditor({ graph: reference });
  const file = await openArchive(consumer);
  const { graph } = file;
  const session = bindDocument("selective library swap", graph);
  try {
    const writer = session.attach("writer");
    const [page, later, other] = graph.getPages();
    const [first, second, local] = graph.getChildren(page.id);
    const edited = placedCard(graph, first);
    const inherited = placedCard(graph, second);
    if (framed) equal(graph.hitTestDeep(25, 61, page.id, 3.5)?.id, edited.id);
    if (horizontal) {
      const marker = graph.getChildren(first.id)[1];
      equal(marker.type, "ELLIPSE");
      equal(graph.hitTestDeep(169, 13, page.id, 3.5)?.id, first.id);
      equal(graph.hitTestDeep(178, 60, page.id, 3.5)?.id, marker.id);
      send(writer, { kind: "select", ids: [marker.id] });
      equal(writer.snapshot().selection, [marker.id]);
    }
    const [action] = exposedInstances(graph, edited);
    const [property] = componentPropertyDefinitions(graph, action);
    const [original] = graph.getChildren(action.id);
    const originalId = original.componentId;
    const cardId = edited.componentId, buttonId = action.componentId;
    const definitions = [cardId, buttonId, originalId];
    const sources = design => definitions.map(id => design.getNode(id).librarySource);
    const initial = sources(reference);
    equal(initial.map(source => source.identity.assetKey), ["card", "button", "original"]);
    const expectedRevisionId = initial[0].identity.revisionId;
    const { revisionId, libraryId } = revision.manifest;
    const assetKey = newIcon ? "button" : "card";
    const published = key => {
      const asset = revision.manifest.assets.find(item => item.key === key);
      return {
        identity: { libraryId, assetKey: key, revisionId },
        sourceNodeId: asset.sourceId, readOnly: true, contentHash: asset.contentHash,
      };
    };
    const updated = initial.map(source => source.identity.assetKey === assetKey ? published(assetKey) : source);
    equal(file.pending(later.id), true);
    if (!unvisited) file.load(later.id);
    const third = placedCard(reference, reference.getChildren(later.id)[0]);
    const cards = [edited.id, inherited.id, third.id];
    if (newIcon) {
      for (const row of reference.getChildren(later.id).slice(1)) cards.push(placedCard(reference, row).id);
    }
    const read = design => cards.map(id => {
      const card = design.getNode(id);
      const [button] = exposedInstances(design, card);
      const [icon] = design.getChildren(button.id);
      return [card.componentId, card.width, button.componentId, button.width,
        button.componentPropertyAssignments, icon.componentId];
    });
    const checkLocks = design => {
      equal(cards.slice(0, 3).map(id => design.getNode(id).locked), [false, !framed, false]);
      if (unvisited) {
        const [, editable, locked] = design.getChildren(later.id);
        equal([editable, locked].map(frame => [frame.locked, placedCard(design, frame).locked]),
          [[false, false], [false, true]]);
      }
      equal(definitions.map(id => design.getNode(id).locked), [true, true, true]);
    };
    const checkFrames = (design, width) => {
      if (!framed) return;
      const parents = cards.slice(0, 3).map(id => design.getNode(design.getNode(id).parentId));
      equal(parents.map(frame => [frame.type, frame.name, frame.locked]), [
        ["FRAME", "Editable frame", false], ["FRAME", "Locked frame", true], ["FRAME", "Editable frame", false],
      ]);
      equal(design.getNode(parents[2].parentId).name, "Outer");
      if (!horizontal) return;
      if (unvisited) parents.push(...design.getChildren(later.id).slice(1));
      parents.forEach((frame, index) => {
        const fixed = index === 1;
        equal([frame.layoutMode, frame.primaryAxisSizing, frame.counterAxisSizing, frame.width, frame.height],
          ["HORIZONTAL", fixed ? "FIXED" : "HUG", "HUG", fixed ? 256 : width + 56, 124]);
        const children = design.getChildren(frame.id);
        equal(children.map(child => [child.id, child.x, child.y, child.width, child.height]), [
          [reference.getChildren(frame.id)[0].id, 12, 12, width, 100],
          [reference.getChildren(frame.id)[1].id, width + 24, 12, 20, 100],
        ]);
      });
    };
    const compare = async changed => {
      editor.flushComponentSync();
      const { undo, redo } = writer.snapshot();
      equal([undo, redo], [editor.undo.undoLabel, editor.undo.redoLabel]);
      const width = changed && !newIcon ? 184 : 144;
      const checkCards = (design, core = false) => {
        const [icon] = componentPropertyDefinitions(design, design.getNode(action.id));
        const fresh = [...design.getAllNodes()].filter(node => node.librarySource?.identity.assetKey === "fresh");
        const replaced = newIcon && changed;
        equal(fresh.map(node => [node.name, node.locked, node.librarySource]),
          replaced ? [["Fresh", true, published("fresh")]] : []);
        const defaultId = replaced ? fresh[0].id : originalId;
        equal([icon.name, icon.type, icon.defaultValue], ["Icon", "INSTANCE_SWAP", defaultId]);
        const expected = cards.map(id => {
          const swapped = id === edited.id || (newIcon && id === third.id);
          return [cardId, width, buttonId, replaced ? 120 : 100,
            swapped ? { [icon.id]: local.id } : {}, swapped ? local.id : defaultId];
        });
        // Core keeps the old FIG assignment key in memory, then drops it on save.
        if ((core || recreate) && replaced) {
          const live = design === reference || design === graph;
          for (const index of [0, 2]) expected[index][4] = live ? { [property.id]: local.id } : {};
        }
        equal(read(design), expected);
        if (!core && newIcon) {
          const button = design.getNode(action.id);
          if (recreate && replaced) equal(icon.id !== property.id, true);
          equal(hasLayerOverride(design, button, "componentPropertyAssignments/" + icon.id), !(recreate && replaced));
          if (!recreate && replaced && icon.id !== property.id)
            equal(hasLayerOverride(design, button, "componentPropertyAssignments/" + property.id), false);
        }
      };
      if (unvisited) {
        checkFrames(graph, width);
        checkLocks(graph);
      }
      const reopened = await parseFigFile((await figFormat.writeDocument(reference)).data);
      const copy = await openArchive((await file.save()).data);
      try {
        if (unvisited) {
          equal(file.pending(other.id), true);
          equal(copy.pending(later.id), true);
        }
        copy.load(later.id);
        for (const design of [reference, graph, reopened, copy.graph]) {
          if (newIcon) populateFigInternalPages(design);
          checkCards(design, design === reference || design === reopened);
          checkFrames(design, width);
          equal(design.getNode(local.id)?.name, "Local");
          equal(sources(design), changed ? updated : initial);
          equal(design.enabledLibraries.get(libraryId).revisionId, expectedRevisionId);
        }
        checkLocks(graph);
        checkLocks(copy.graph);
        if (unvisited) {
          const again = await openArchive((await copy.save()).data);
          try {
            again.load(later.id);
            if (newIcon) populateFigInternalPages(again.graph);
            checkFrames(again.graph, width);
            checkLocks(again.graph);
            checkCards(again.graph);
          } finally {
            again.close();
          }
        }
      } finally {
        copy.close();
      }
    };
    if (!unvisited) checkLocks(graph);
    const swap = { kind: "instancePropertySet", id: action.id, propertyId: property.id, value: local.id };
    const [locked] = exposedInstances(graph, inherited);
    if (framed) {
      send(writer, { kind: "select", ids: [inherited.id] });
      equal(writer.snapshot().selection, [inherited.id]);
      equal(writer.apply(writer.request({ kind: "duplicate", id: inherited.id, x: 20, y: 20 })).reason, "locked");
    }
    equal(writer.apply(writer.request({ ...swap, id: locked.id })).reason, "invalid");
    if (framed) {
      send(writer, { kind: "select", ids: [edited.id] });
      equal(writer.snapshot().selection, [edited.id]);
    }
    editor.setInstanceComponentProperty(action.id, property.id, local.id);
    equal(send(writer, swap).revision, 1);
    if (unvisited) {
      const stale = { type: "libraryUpdate", libraryId, revision, assetKeys: [assetKey], expectedRevisionId: "old" };
      equal(writer.apply(writer.request(stale)).reason, "stale-library-update");
      equal([file.pending(later.id), file.pending(other.id)], [true, true]);
    } else await compare(false);
    editor.recordEdit({ label: "Update library assets", selection: "keep" }, () =>
      editor.updateEnabledLibraries(() => updateLibraryDefinitions(reference, revision, { assetKeys: new Set([assetKey]) })));
    equal(send(writer, { type: "libraryUpdate", libraryId, revision, assetKeys: [assetKey], expectedRevisionId }).revision, 2);
    if (unvisited) {
      equal([writer.snapshot().page, writer.snapshot().selection], [page.id, [edited.id]]);
      equal([file.pending(later.id), file.pending(other.id)], [false, true]);
    }
    await compare(true);
    editor.undo.undo();
    equal(send(writer, undo).revision, 3);
    await compare(false);
    editor.undo.redo();
    equal(send(writer, redo).revision, 4);
    await compare(true);
  } finally {
    session.close();
    file.close();
    editor.dispose();
    editor.releaseGraphResources();
  }
}

async function workspacePublicationCase(equal, send, recreate) {
  const { openArchive } = await import("../../engine/archive.mjs");
  let lastPublication;
  const { consumer, publication } = await librarySwapFixture({
    framed: true, newIcon: true, recreate,
    async publishWorkspace(graph) {
      const [button] = [...graph.getAllNodes()].filter(node => node.name === "Button" && node.type === "COMPONENT");
      const [property] = button.componentPropertyDefinitions;
      const root = graph.getNode(graph.rootId);
      const unchanged = [root.pluginData, button.source.editedFields, button.componentKey];
      const next = await publishLocalLibrary(graph, async keys => {
        const restore = [];
        try {
          applyPublicationKeys(graph, keys, restore);
          return (await figFormat.writeDocument(graph)).data;
        } finally {
          for (const undo of restore.reverse()) undo();
        }
      }, "Cards", lastPublication);
      const download = await parseFigFile(next.data);
      equal([...download.getAllNodes()].find(node => node.name === "Button" && node.type === "COMPONENT").componentKey, "button");
      const revision = await readPublishedLibraryRevision(download);
      const publishedButton = revision.graph.getNode(revision.manifest.assets.find(asset => asset.key === "button").sourceId);
      equal(publishedButton.componentPropertyDefinitions[0].id, property.id);
      equal(property.id.startsWith("prop:"), true);
      equal(revision.manifest.previousRevisionId, lastPublication?.manifest.revisionId ?? null);
      equal(revision.manifest.assets.some(asset => asset.name === "Theme"), !!lastPublication);
      equal([root.pluginData, button.source.editedFields, button.componentKey], unchanged);
      lastPublication = next;
      return { ...revision, data: next.data };
    },
  });
  const revision = await readPublishedLibraryRevision(await parseFigFile(publication));
  const file = await openArchive(consumer);
  const { graph } = file;
  const session = bindDocument("workspace library publication", graph);
  try {
    const writer = session.attach("writer");
    const [page, later] = graph.getPages();
    const [first, second, local] = graph.getChildren(page.id);
    const edited = placedCard(graph, first);
    const [action] = exposedInstances(graph, edited);
    const [property] = componentPropertyDefinitions(graph, action);
    equal(property.id.startsWith("0:"), true);
    send(writer, { kind: "instancePropertySet", id: action.id, propertyId: property.id, value: local.id });
    const cards = [edited.id, placedCard(graph, second).id];
    const check = (scene, changed, saved) => {
      const laterCard = placedCard(scene, scene.getChildren(scene.getChildren(later.id)[0].id)[0]);
      [...cards, laterCard.id].forEach((id, index) => {
        const [button] = exposedInstances(scene, scene.getNode(id));
        const [icon] = componentPropertyDefinitions(scene, button);
        const [child] = scene.getChildren(button.id);
        const overridden = index !== 1;
        const replaced = changed && recreate;
        const assignments = !overridden || (replaced && saved) ? {} :
          { [replaced ? property.id : icon.id]: local.id };
        equal(button.componentPropertyAssignments, assignments);
        equal(hasLayerOverride(scene, button, "componentPropertyAssignments/" + icon.id), overridden && !replaced);
        equal([button.width, scene.getNode(child.componentId)?.name],
          [changed ? 120 : 100, overridden ? "Local" : changed ? "Fresh" : "Original"]);
      });
    };
    const compare = async changed => {
      populateFigInternalPages(graph);
      check(graph, changed, false);
      let { data } = await file.save();
      for (let i = 0; i < 2; i++) {
        const copy = await openArchive(data);
        try {
          copy.load(later.id);
          populateFigInternalPages(copy.graph);
          check(copy.graph, changed, true);
          if (!i) ({ data } = await copy.save());
        } finally {
          copy.close();
        }
      }
    };
    const { libraryId } = revision.manifest;
    equal(file.pending(later.id), true);
    const expectedRevisionId = graph.enabledLibraries.get(libraryId).revisionId;
    send(writer, { type: "libraryUpdate", libraryId, revision, assetKeys: ["button"], expectedRevisionId });
    await compare(true);
    send(writer, undo);
    await compare(false);
    send(writer, redo);
    await compare(true);
  } finally {
    session.close();
    file.close();
  }
}

async function reopenedPublisherCase(equal, send, recreate) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const author = new SceneGraph();
  const [page] = author.getPages();
  const component = (graph, name, x) => graph.createNode("COMPONENT", graph.getPages()[0].id, {
    name, x, width: 100, height: 100, componentKey: name.toLowerCase(),
  });
  const unrelated = component(author, "Unrelated", 0);
  const decoration = author.createNode("RECTANGLE", unrelated.id, { width: 10, height: 10 });
  const original = component(author, "Original", 110);
  const button = component(author, "Button", 220);
  const layer = author.createInstance(original.id, button.id);
  const edit = createEditor({ graph: author });
  edit.exposeComponentProperty(decoration.id, "VISIBLE", "Decoration");
  const authored = edit.exposeComponentProperty(layer.id, "INSTANCE_SWAP", "Icon");
  edit.flushComponentSync();
  edit.dispose();

  const first = await publishLocalLibrary(author, async () => (await figFormat.writeDocument(author)).data, "Icons");
  const publisher = await openArchive(first.data);
  try {
    const v1 = await readPublishedLibraryRevision(publisher.graph);
    const reopened = publisher.graph.getNode(button.id);
    const [publisherIcon] = reopened.componentPropertyDefinitions;
    const reopenedMarker = publishedSwapIds(reopened);
    const consumer = new SceneGraph();
    const [target] = consumer.getPages();
    const local = component(consumer, "Local", 0);
    const { componentId } = materializeLibraryAsset(consumer, v1, "button");
    const placed = consumer.createInstance(componentId, target.id, { x: 110 });
    const override = createEditor({ graph: consumer });
    override.setInstanceComponentProperty(placed.id, authored, local.id);
    override.flushComponentSync();
    override.dispose();
    const file = await openArchive((await figFormat.writeDocument(consumer)).data);
    const session = bindDocument("reopened library publisher", file.graph);
    try {
      const writer = session.attach("writer");
      populateFigInternalPages(file.graph);
      const [consumerIcon] = componentPropertyDefinitions(file.graph, file.graph.getNode(placed.id));
      equal([consumerIcon.id, publisherIcon.id], ["0:2", "0:3"]);
      equal(reopenedMarker, { Icon: authored });
      publisher.graph.createCollection("Theme");
      publisher.graph.updateNode(reopened.id, { width: 120 });
      let nextAuthored = authored;
      if (recreate) {
        const reopenEdit = createEditor({ graph: publisher.graph });
        const [iconLayer] = publisher.graph.getChildren(reopened.id);
        equal(reopenEdit.deleteComponentProperty(reopened.id, publisherIcon.id), true);
        nextAuthored = reopenEdit.exposeComponentProperty(iconLayer.id, "INSTANCE_SWAP", "Icon");
        equal(nextAuthored !== authored, true);
        reopenEdit.flushComponentSync();
        reopenEdit.dispose();
      }
      const second = await publishLocalLibrary(publisher.graph, async () => (await publisher.save()).data, "Icons");
      const download = await parseFigFile(second.data);
      const revision = await readPublishedLibraryRevision(download);
      const next = revision.graph.getNode(revision.manifest.assets.find(asset => asset.key === "button").sourceId);
      const [incoming] = next.componentPropertyDefinitions;
      equal([incoming.id, publishedSwapIds(next), publishedSwapIds(download.getNode(button.id))],
        [recreate ? nextAuthored : publisherIcon.id, { Icon: nextAuthored }, { Icon: nextAuthored }]);
      equal(revision.manifest.previousRevisionId, v1.manifest.revisionId);
      const check = (scene, updated, saved) => {
        const instance = scene.getNode(placed.id);
        const [property] = componentPropertyDefinitions(scene, instance);
        const [child] = scene.getChildren(instance.id);
        const replaced = updated && recreate;
        equal(instance.componentPropertyAssignments,
          replaced && saved ? {} : { [replaced ? consumerIcon.id : property.id]: local.id });
        equal([instance.width, scene.getNode(child.componentId).name], [updated ? 120 : 100, "Local"]);
      };
      const roundTrip = async updated => {
        check(file.graph, updated, false);
        let { data } = await file.save();
        for (let i = 0; i < 2; i++) {
          const copy = await openArchive(data);
          try {
            populateFigInternalPages(copy.graph);
            check(copy.graph, updated, true);
            if (!i) ({ data } = await copy.save());
          } finally {
            copy.close();
          }
        }
      };
      check(file.graph, false, true);
      const { libraryId } = revision.manifest;
      send(writer, { type: "libraryUpdate", libraryId, revision, assetKeys: ["button"], expectedRevisionId: v1.manifest.revisionId });
      await roundTrip(true);
      send(writer, undo);
      await roundTrip(false);
      send(writer, redo);
      await roundTrip(true);
    } finally {
      session.close();
      file.close();
    }
  } finally {
    publisher.close();
  }
}

async function refusedWorkspacePublicationCase(equal) {
  const graph = new SceneGraph();
  const root = graph.getNode(graph.rootId);
  const pluginData = root.pluginData;
  const failed = async message => {
    try {
      await publishLocalLibrary(graph, () => { throw Error("write refused"); }, "Cards");
      throw Error("Publication unexpectedly succeeded");
    } catch (error) {
      equal(error.message, message);
    }
    equal(root.pluginData, pluginData);
  };
  await failed("empty-library");
  const component = graph.createNode("COMPONENT", graph.getPages()[0].id, { name: "Button", width: 20, height: 20 });
  const source = structuredClone(component.source);
  await failed("write refused");
  equal([component.componentKey, component.source], [null, source]);
}

export async function libraryComponentArchiveCase(equal, ids, send) {
  await librarySwapCase(equal, ids, send);
  await librarySwapUpdateCase(equal, send);
  await librarySwapUpdateCase(equal, send, { framed: true });
  await librarySwapUpdateCase(equal, send, { framed: true, horizontal: true });
  await librarySwapUpdateCase(equal, send, { framed: true, horizontal: true, unvisited: true });
  await librarySwapUpdateCase(equal, send, { framed: true, horizontal: true, unvisited: true, newIcon: true });
  await librarySwapUpdateCase(equal, send, {
    framed: true, horizontal: true, unvisited: true, newIcon: true, recreate: true,
  });
  await workspacePublicationCase(equal, send, false);
  await workspacePublicationCase(equal, send, true);
  await reopenedPublisherCase(equal, send, false);
  await reopenedPublisherCase(equal, send, true);
  await refusedWorkspacePublicationCase(equal);
  const { openArchive } = await import("../../engine/archive.mjs");
  const clear = await openArchive((await librarySwapFixture({ framed: true, transparent: true })).consumer);
  try {
    const [page] = clear.graph.getPages();
    const points = [[6, 50], [50, 50], [25, 50], [25, 61], [31, 242], [50, 206]];
    equal(points.map(([x, y]) => clear.graph.hitTestSelectable(x, y, page.id, new Set())?.name),
      ["Behind", "Edited card", "Edited card", "Edited card", "Inherited card", "Inherited card"]);
    const padding = [[25, 61], [25, 217], [50, 50], [50, 206], [120, 61]];
    equal(padding.map(([x, y]) => clear.graph.hitTestDeep(x, y, page.id, 3.5)?.name),
      ["Behind", "Backing", "Behind", "Backing", "Editable frame"]);
  } finally {
    clear.close();
  }
  const { graph: library, first, second } = nestedFixture(ids);
  const libraryId = "components";
  const primary = "primary", secondary = "secondary";
  const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
  library.updateNode(first, { componentKey: primary, width: 96, height: 48, fills: fill(0.8, 0.9, 1) });
  library.updateNode(second, { componentKey: secondary, width: 96, height: 48 });
  const spare = library.createCollection("Unrelated");
  const spareValue = library.createVariable("Width", "FLOAT", spare.id, 20);
  library.bindVariable(second, "width", spareValue.id);
  const publish = async () => {
    await publishLibraryInDocument(library, { libraryId, name: "Components", assetIds: [first, second, spare.id] });
    const file = await openArchive((await figFormat.writeDocument(library)).data);
    try {
      return await readPublishedLibraryRevision(file.graph);
    } finally {
      file.close();
    }
  };
  const v1 = await publish();
  const insertGraph = new SceneGraph(ids(4242));
  const insertSession = bindDocument("insert local library", insertGraph);
  const insertView = insertSession.attach("writer");
  try {
    const insert = { type: "libraryInsert", libraryId, revision: v1, assetKey: primary, x: 22, y: 31 };
    equal(insertView.apply(insertView.request({ ...insert, assetKey: "missing" })).reason, "unknown-library-asset");
    equal(insertView.snapshot().revision, 0);
    const { created } = send(insertView, insert);
    const read = (graph, id) => {
      const node = graph.getNode(id);
      return [node.type, node.x, node.y, graph.getNode(node.componentId).librarySource.identity];
    };
    const expected = ["INSTANCE", 22, 31, { libraryId, assetKey: primary, revisionId: v1.manifest.revisionId }];
    equal(read(insertGraph, created), expected);
    equal(insertView.snapshot().selection, [created]);
    send(insertView, undo);
    equal([insertGraph.getNode(created), insertGraph.enabledLibraries.size], [undefined, 0]);
    send(insertView, redo);
    equal(read(insertGraph, created), expected);
    const rebuiltGraph = new SceneGraph(ids(4244));
    const rebuilt = replay("replayed library insert", insertSession.log(), undefined, rebuiltGraph);
    try {
      const [id] = rebuilt.views.get("writer").snapshot().selection;
      equal(read(rebuiltGraph, id), expected);
    } finally {
      rebuilt.session.close();
    }
    const instance = insertGraph.getNode(created);
    const [frame] = instanceSlotFrames(insertGraph, instance);
    const slot = { id: created, propertyId: slotPropertyId(frame) };
    const controls = () => projectPropertyControls(insertGraph, instance.parentId, instance, {
      access: "edit", componentPropertyDefinitions: componentPropertyDefinitions(insertGraph, instance),
    }).slots;
    equal([instance.locked, frame.locked, controls().definitions[0].disabled], [false, true, false]);
    const badge = insertGraph.createNode("COMPONENT", instance.parentId, { name: "Badge" });
    send(insertView, { kind: "slotAddInstance", ...slot, componentId: badge.id });
    equal(controls().definitions[0].count, 2);
    send(insertView, { kind: "slotClear", ...slot });
    equal(controls().definitions[0].count, 0);
    send(insertView, { kind: "slotReset", ...slot });
    equal(insertGraph.getChildren(frame.id).map(child => child.name), ["Supplied"]);
    equal(getNodeEditCapability(insertGraph, instance.componentId).editable, false);
    insertGraph.updateNode(created, { locked: true });
    equal(controls().definitions[0].disabled, true);
    equal(insertView.apply(insertView.request({ kind: "slotClear", ...slot })).reason, "invalid");
  } finally {
    insertSession.close();
  }
  const consumer = new SceneGraph(ids(4243));
  const [page] = consumer.getPages();
  const a = materializeLibraryAsset(consumer, v1, primary).componentId;
  const b = materializeLibraryAsset(consumer, v1, secondary).componentId;
  const api = new FigmaAPI(consumer);
  const outer = api.createComponent();
  outer.resize(160, 80);
  outer.appendChild(api.getNodeById(a).createInstance());
  const occurrence = outer.createInstance();
  const other = consumer.createInstance(b, page.id, { x: 190, y: 0 });
  const [nested] = occurrence.children;
  const [label, body] = nested.children;
  consumer.updateNode(label.id, { text: "Override" });
  recordInstanceOverride(consumer, label.id, ["text"]);
  const theme = api.variables.getVariableCollectionById(
    [...consumer.variableCollections.values()].find(item => item.name === "Theme").id);
  const dark = theme.modes.find(mode => mode.name === "Dark").modeId;
  nested.setExplicitVariableModeForCollection(theme, dark);
  const [supplied] = body.children;
  consumer.updateNode(supplied.id, { opacity: 0.5 });
  recordInstanceOverride(consumer, supplied.id, ["opacity"]);

  library.updateNode(first, { fills: fill(0.5, 1, 0.75) });
  const [sourceLabel] = library.getChildren(first);
  library.updateNode(sourceLabel.id, { x: 12, text: "Changed default" });
  library.updateNode(second, { opacity: 0.25 });
  new FigmaAPI(library).variables.getVariableById(spareValue.id).setValueForMode(spare.defaultModeId, 80);
  const v2 = await publish();
  const update = { type: "libraryUpdate", libraryId, revision: v2,
    assetKeys: [primary], expectedRevisionId: v1.manifest.revisionId };
  const disconnect = { type: "libraryDisconnect", libraryId };
  const fields = graph => {
    const [nested] = graph.getChildren(occurrence.id);
    const [label] = graph.getChildren(nested.id);
    const variable = [...graph.variables.values()].find(item => item.name === "Width");
    const collection = graph.variableCollections.get(variable.collectionId);
    return {
      nested: nestedFields(graph, occurrence.id),
      labelX: label.x,
      fill: nested.fills[0].color,
      other: [graph.getNode(other.id).opacity, graph.getNode(other.id).width],
      resource: [variable.id, variable.key, variable.valuesByMode, collection.id, collection.key],
      sources: [a, b].map(id => graph.getNode(id)?.librarySource),
    };
  };
  const initial = fields(consumer);
  const session = bindDocument("local library", consumer);
  const writer = session.attach("writer");
  const reject = (view, intent, reason, graph = consumer) => {
    const before = view.snapshot(), state = fields(graph);
    equal(view.apply(view.request(intent)).reason, reason);
    equal(view.snapshot(), before);
    equal(fields(graph), state);
  };
  try {
    reject(writer, { ...update, libraryId: "missing" }, "unknown-library");
    reject(writer, { ...disconnect, libraryId: "missing" }, "unknown-library");
    reject(writer, { ...update, revision: null }, "invalid-library-revision");
    reject(writer, { ...update, revision: { ...serializeLibraryRevision(v2), manifest: { ...v2.manifest, libraryId: "other" } } },
      "invalid-library-revision");
    reject(writer, { ...update, expectedRevisionId: "old" }, "stale-library-update");
    reject(writer, { ...update, revision: serializeLibraryRevision(v1) }, "stale-library-update");
    reject(writer, { ...update, assetKeys: [] }, "unknown-library-asset");
    reject(writer, { ...update, assetKeys: [primary, "absent"] }, "unknown-library-asset");
    equal(initial.nested, {
      component: a, text: "Override", modes: { [theme.id]: dark }, color: [0, 0, 1],
      content: [["Supplied", "RECTANGLE", 0.5]],
    });
    equal(initial.sources, [primary, secondary].map(key => {
      const { sourceId, contentHash } = v1.manifest.assets.find(asset => asset.key === key);
      return { identity: { libraryId, assetKey: key, revisionId: v1.manifest.revisionId },
        sourceNodeId: sourceId, readOnly: true, contentHash };
    }));
    const before = writer.snapshot().revision;
    equal(send(writer, update).revision, before + 1);
    const changed = fields(consumer);
    const updated = v2.manifest.assets.find(asset => asset.key === primary);
    equal(changed, { ...initial, labelX: 12, fill: { r: 0.5, g: 1, b: 0.75, a: 1 },
      sources: [{ ...initial.sources[0], identity: { libraryId, assetKey: primary, revisionId: v2.manifest.revisionId },
        sourceNodeId: updated.sourceId, contentHash: updated.contentHash }, initial.sources[1]] });
    equal(consumer.enabledLibraries.get(libraryId).revisionId, v1.manifest.revisionId);
    send(writer, undo);
    equal(fields(consumer), initial);
    send(writer, redo);
    equal(fields(consumer), changed);
    reject(writer, update, "stale-library-update");

    const reopened = await openArchive((await figFormat.writeDocument(consumer)).data);
    const reopenedSession = bindDocument("reopened local library", reopened.graph);
    const reader = reopenedSession.attach("writer");
    try {
      equal(fields(reopened.graph), changed);
      for (const [id, assetKey] of [[a, primary], [b, secondary]]) {
        equal(getNodeEditCapability(reopened.graph, id),
          { editable: false, reason: "library-definition", libraryId, assetKey });
        reject(reader, opacity(id, 0.5), "unknown-layer", reopened.graph);
      }
      const pending = { ...update, assetKeys: [secondary] };
      const before = reader.snapshot().revision;
      equal(send(reader, disconnect).revision, before + 1);
      equal(reopened.graph.enabledLibraries.get(libraryId).enabled, false);
      reject(reader, pending, "library-disconnected", reopened.graph);
      send(reader, undo);
      equal(reopened.graph.enabledLibraries.get(libraryId).enabled, true);
      send(reader, redo);
      equal(reopened.graph.enabledLibraries.get(libraryId).enabled, false);
      equal(fields(reopened.graph), changed);
      if (process.env.LIBRARY_UPDATE_PNG) {
        const { headlessRenderNodes } = await import("@open-pencil/core/io/formats/raster");
        const png = await headlessRenderNodes(reopened.graph, page.id, [occurrence.id], { scale: 2 });
        equal(Boolean(png?.length), true);
        await Bun.write(process.env.LIBRARY_UPDATE_PNG, png);
        console.log("Reopened library occurrence PNG:", png.byteLength, "bytes");
      }
    } finally {
      reopenedSession.close();
      reopened.close();
    }
  } finally {
    session.close();
  }
}
