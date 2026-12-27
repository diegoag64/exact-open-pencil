import { createEditor } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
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
  const a = graph.createNode("COMPONENT", page.id, { name: "Source", width: 48, height: 40 });
  const b = graph.createNode("COMPONENT", page.id, { name: "Target", width: 64, height: 40 });
  graph.createNode("RECTANGLE", b.id, { name: "Copy" });
  const i = graph.createInstance(a.id, other.id, { x: 16, y: 20 });
  const archive = await openArchive((await figFormat.writeDocument(graph)).data);
  const session = bindDocument("components FIG", archive.graph);
  const writer = session.attach("writer");
  try {
    equal(archive.pending(other.id), true);
    send(writer, { kind: "page", id: other.id });
    send(writer, opacity(i.id, 0.375));
    send(writer, { kind: "instanceSwap", id: i.id, componentId: b.id });
    const reopened = await openArchive((await archive.save()).data);
    try {
      reopened.load(other.id);
      const node = reopened.graph.getNode(i.id);
      equal([node.componentId, node.opacity, node.x, node.y], [b.id, 0.375, 16, 20]);
      equal(reopened.graph.getChildren(i.id).map(node => node.name), ["Copy"]);
    } finally {
      reopened.close();
    }
  } finally {
    session.close();
  }
}
