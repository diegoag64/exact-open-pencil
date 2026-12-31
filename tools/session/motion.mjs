import { createEditor, resolvePlayState } from "@open-pencil/core";
import { extractExportGraph, figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { createSlidePlayer } from "@open-pencil/core/present";
import { SceneGraph } from "@open-pencil/scene-graph";
import { findLayerByPath, layerPath, readBehaviour, withBehaviour } from "@open-pencil/scene-graph/behaviours";
import { easingPosition } from "@open-pencil/scene-graph/variables";
import { createSlide, createSlideGrid, createSlideRow, defaultLayerAnimation, defaultSlideSettings,
  defaultSlideTransition, presentedSlides } from "@open-pencil/scene-graph/slides";
import { bindDocument, replay } from "../../engine/session.mjs";
import { preserveRenderVariableModes } from "../../engine/variables.mjs";
import { addMotionVariants, checkEasings, checkPresets, checkTrims, clocks, motionLayerReader } from "./motion-variants-fixture.mjs";
import { behaviourTransitionDocument } from "./behaviour-transition-fixture.mjs";

const linear = (from, to) => ({
  operation: "SET",
  keyframes: [from, to].map((value, time) => ({
    time, value: { type: "FLOAT", value }, easing: { easing: "LINEAR" },
  })),
});

function animatedDocument(ids) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {
    name: "Stage", width: 400, height: 100, layoutMode: "HORIZONTAL",
    primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
    timeline: { duration: 1, autoplay: true, loop: false, muted: false },
  });
  const grows = graph.createNode("RECTANGLE", frame.id, {
    name: "Grows", width: 100, height: 40,
    keyframeTracks: { width: linear(100, 200), opacity: linear(0, 1), "motion/translationY": linear(0, 40) },
  });
  const pushed = graph.createNode("RECTANGLE", frame.id, { name: "Pushed", width: 50, height: 40 });
  computeAllLayouts(graph);
  return { graph, page, frame, grows, pushed };
}

// The values a sample draws, without the document-specific layer ids.
function drawn(layers, grows, pushed) {
  const of = id => layers.find(layer => layer.id === id);
  const moving = of(grows);
  return [moving.fields.width, moving.fields.opacity, moving.transform.y, of(pushed)?.fields.x ?? null];
}

function behaviourDocument(ids) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const root = graph.createNode("FRAME", page.id, { name: "Playback", width: 200, height: 120 });
  const nested = graph.createNode("FRAME", root.id, { name: "Nested", width: 120, height: 90 });
  const variants = (kind, property, values, bindings) => {
    const set = graph.createNode("COMPONENT_SET", page.id, {
      name: kind, width: 200, height: 80,
      componentPropertyDefinitions: [{ id: property, name: property, type: "VARIANT",
        defaultValue: values[0], variantOptions: values }],
    });
    graph.updateNode(set.id, { pluginData: withBehaviour(set, {
      kind, booleans: {}, texts: {}, numbers: {}, parts: {}, ...bindings,
    }) });
    return values.map((value, index) => graph.createNode("COMPONENT", set.id, {
      name: `${property}=${value}`, x: index * 60, width: 50, height: 24,
      componentPropertyValues: { [property]: value },
      fills: [{ type: "SOLID", color: { r: index / 4, g: 0.25, b: 0.5, a: 1 }, opacity: 1, visible: true }],
    }));
  };
  const [rest, hover] = variants("button", "Interaction", ["Default", "Hover"], {
    states: { propertyId: "Interaction", rest: "Default", hover: "Hover" },
  });
  const [off, on] = variants("switch", "Checked", ["Off", "On"], {
    booleans: { value: { propertyId: "Checked", off: "Off", on: "On" } },
  });
  const button = graph.createInstance(rest.id, root.id, { x: 12, y: 12 });
  const first = graph.createInstance(off.id, nested.id, { x: 12, y: 48 });
  const second = graph.createInstance(off.id, nested.id, { x: 66, y: 48 });
  const otherPage = graph.addPage("Other");
  return { graph, page, otherPage, root, nested, button, first, second, rest, hover, on, off };
}

function presentationDocument(ids) {
  const { graph, page, frame } = animatedDocument(ids);
  graph.createNode("FRAME", page.id, { name: "Skipped", skipped: true });
  graph.createNode("FRAME", frame.id, { name: "Nested" });
  graph.createNode("RECTANGLE", page.id, { name: "Not a slide" });
  graph.createNode("FRAME", page.id, { name: "Hidden", visible: false });
  graph.createNode("SLIDE", page.id, {
    name: "Skipped slide", slide: { ...defaultSlideSettings(), skipped: true },
  });
  const last = graph.createNode("FRAME", page.id, {
    name: "Last", timeline: { duration: 2, autoplay: false, loop: true, muted: false },
  });
  return { graph, page, frame, last };
}

function notesDocument(ids, deck) {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  if (deck) graph.documentKind = "slides";
  const grid = deck && graph.createNode("SLIDE_GRID", page.id, { width: 400, height: 300 });
  const row = deck && graph.createNode("SLIDE_ROW", grid.id, { width: 400, height: 300 });
  const parent = row || page;
  const slide = graph.createNode("SLIDE", parent.id, {
    name: "Speaker", width: 200, height: 100,
    slide: { ...defaultSlideSettings(), notes: "Original cue\nSecond line",
      transition: { ...defaultSlideTransition(), style: "PUSH_FROM_RIGHT", duration: 1,
        timing: { type: "AFTER_DELAY", delay: 2 } } },
  });
  const other = graph.createNode("SLIDE", parent.id, {
    name: "Other slide", width: 200, height: 100, slide: { ...defaultSlideSettings(), skipped: true, notes: "Unchanged" },
  });
  return { graph, page, slide, other };
}

export function slideBuildDocument(ids) {
  const graph = new SceneGraph(ids?.());
  const [page] = graph.getPages();
  const slide = graph.createNode("SLIDE", page.id, { width: 260, height: 110, fills: [
    { type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true },
  ] });
  const rect = (name, x, color, order, trigger, style, phase = "IN") =>
    graph.createNode("RECTANGLE", slide.id, {
      name, x, y: 25, width: 42, height: 60,
      fills: [{ type: "SOLID", color: { ...color, a: 1 }, opacity: 1, visible: true }],
      animation: { ...defaultLayerAnimation(order), trigger, style, phase, duration: 1,
        easing: { easing: "LINEAR" } },
    });
  const chained = rect("Chained", 140, { r: 0, g: 0, b: 1 }, 2, "AFTER_PREVIOUS", "FADE");
  const auto = rect("Automatic", 20, { r: 1, g: 0, b: 0 }, 0, "AFTER_PREVIOUS", "FADE");
  const click = rect("Click", 80, { r: 0, g: 0.5, b: 0 }, 1, "ON_CLICK", "SLIDE_FROM_TOP");
  const exit = rect("Exit", 200, { r: 0, g: 0, b: 0 }, 3, "ON_CLICK", "FADE", "OUT");
  return { graph, page, slide, ids: [auto.id, click.id, chained.id, exit.id] };
}

function rowDocument(ids) {
  const { graph, page, slide, other } = notesDocument(ids, true);
  const first = graph.getNode(slide.parentId);
  const second = graph.createNode("SLIDE_ROW", first.parentId, { y: 400 });
  const start = graph.createNode("SLIDE", second.id, { x: 200, width: 100 });
  const end = graph.createNode("SLIDE", second.id, { x: 0, width: 100 });
  const third = graph.createNode("SLIDE_ROW", first.parentId);
  const last = graph.createNode("SLIDE", third.id);
  const loose = graph.createNode("SLIDE", page.id);
  return { graph, page, slide, other, first, second, start, end, third, last, loose };
}

export function motionCases(test, equal, ids, send) {
  test("held Switch activation interpolates a same-path child on the private graph", () => {
    const { graph, root, control, transition } = behaviourTransitionDocument(ids());
    const session = bindDocument("held behaviour", graph);
    try {
      const view = session.attach("writer");
      send(view, { kind: "select", ids: [root.id] });
      const before = view.snapshot();
      const history = view.undoStep();
      const stored = JSON.stringify([...graph.getAllNodes()]);
      const play = view.startBehaviourPlayback(root.id);
      const path = layerPath(graph, root.id, control.id);
      const original = findLayerByPath(graph, root.id, path + "/Thumb");
      equal(play.trigger(path, "Enter").checked, true);
      const target = play.sample().layers.find(node => node.name === "Thumb");
      equal([target.id === original.id, target.opacity], [false, 1]);
      for (const [time, at] of [[0.2, 0.2], [0, 0], [0.4, 0.4], [1, 0.4], [-1, 0], [0.2, 0.2]]) {
        const sample = play.sample(time);
        const progress = easingPosition(transition.easing, at, transition.duration);
        equal([sample.time, sample.duration, sample.progress], [at, 0.4, progress]);
        equal(sample.layers.find(node => node.id === target.id).opacity, 0.25 + 0.75 * progress);
      }
      equal(play.sample(null).reason, "invalid");
      play.reset();
      equal(play.sample(0.2).layers.find(node => node.id === original.id).opacity, 0.25);
      equal(play.sample(0.2).duration, 0);
      equal(view.snapshot(), before);
      equal(view.undoStep(), history);
      equal(JSON.stringify([...graph.getAllNodes()]), stored);
    } finally {
      session.close();
    }
  });

  test("a timed Switch reversal uses the input clock, not the last sampled frame", () => {
    const { graph, root, control } = behaviourTransitionDocument(ids());
    const session = bindDocument("reversing behaviour", graph);
    try {
      const play = session.attach("reader", "read").startBehaviourPlayback(root.id);
      const path = layerPath(graph, root.id, control.id);
      const opacity = time => play.sample(time).layers.find(node => node.name === "Thumb").opacity;
      equal(play.trigger(path, "Space", 0).checked, true);
      equal(opacity(0), 0.25);
      equal(play.trigger(path, "Enter", 0.2).checked, false);
      const duration = play.sample(0).duration;
      equal(Math.abs(duration - 0.2738573) < 1e-5, true);
      equal(Math.abs(opacity(0) - 0.763482) < 1e-5, true);
      equal(Math.abs(opacity(0.1) - 0.492167) < 1e-5, true);
      equal(opacity(duration), 0.25);
    } finally {
      session.close();
    }
  });

  test("interactive behaviour playback projects pinned Core variants without editing either view", () => {
    const { graph, page, otherPage, root, nested, button, first, second, hover, on, off } = behaviourDocument(ids);
    const session = bindDocument("behaviours", graph);
    try {
      const writer = session.attach("writer");
      const reader = session.attach("reader", "read");
      send(writer, { kind: "select", ids: [root.id] });
      send(writer, { kind: "opacity", id: root.id, value: 0.75, gesture: "picker" });
      const before = [writer.snapshot(), reader.snapshot(), writer.undoStep(), [...graph.getAllNodes()]];
      const stored = JSON.stringify(before);
      const paths = [button, first, second].map(node => layerPath(graph, root.id, node.id));
      const [buttonPath, firstPath, secondPath] = paths;
      const play = writer.startBehaviourPlayback(root.id);
      const other = reader.startBehaviourPlayback(root.id);
      equal(play.state().controls.map(control => control.path).sort(), [...paths].sort());
      equal(play.trigger(buttonPath, "pointerEnter").value, "Hover");
      equal(play.trigger(firstPath, "Space").checked, true);
      equal(play.state().controls.find(control => control.path === secondPath).checked, false);
      const core = resolvePlayState(graph, root.id, new Map([
        [buttonPath, { prefer: { Interaction: "Hover" } }],
        [firstPath, { variants: { Checked: "On" } }],
      ]));
      const sample = play.sample();
      const painted = [button, first, second].map(({ id }) => sample.layers.find(node => node.id === id));
      equal(painted.map(node => node.componentId), [hover.id, on.id, off.id]);
      equal(painted.map(node => node.fills), painted.map(({ id }) => core.getNode(id).fills));
      equal(other.sample().layers.find(node => node.id === first.id).componentId, off.id);
      painted[0].fills.length = 0;
      equal(JSON.stringify([writer.snapshot(), reader.snapshot(), writer.undoStep(), [...graph.getAllNodes()]]), stored);
      equal(writer.startBehaviourPlayback(button.id).trigger("", "pointerEnter").value, "Hover");
      equal(writer.startBehaviourPlayback(nested.id).state().controls.length, 2);
      equal(writer.startBehaviourPlayback(otherPage.id).reason, "unknown-layer");
      equal(writer.startBehaviourPlayback(hover.id).reason, "no-controls");
      equal(writer.startBehaviourPlayback(null).reason, "invalid");
      send(writer, { kind: "page", id: otherPage.id });
      equal(writer.startBehaviourPlayback(root.id).reason, "unknown-layer");
      equal(play.sample().reason, "stale");
      send(writer, { kind: "page", id: page.id });
      equal(play.state().reason, "stale");
      const fresh = writer.startBehaviourPlayback(root.id);
      equal(fresh.state().controls.find(control => control.path === firstPath).checked, false);
      send(writer, { kind: "undo" });
      equal(fresh.sample().reason, "stale");
      reader.detach();
      equal(other.trigger(buttonPath, "click").reason, "detached");
      equal(reader.startBehaviourPlayback(root.id).reason, "detached");
      equal(session.attach("reader", "read").startBehaviourPlayback(root.id)
        .state().controls.find(control => control.path === firstPath).checked, false);
    } finally {
      session.close();
    }
  });

  test("DECK resizes only the picked slide, matching Core fit, layout and history", () => {
    function deck(automatic, generateId = ids()) {
      const graph = new SceneGraph(generateId);
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const row = createSlideRow(graph, grid.id);
      const nextRow = createSlideRow(graph, grid.id);
      const slide = createSlide(graph, row.id);
      const neighbor = createSlide(graph, row.id);
      const next = createSlide(graph, nextRow.id);
      for (const node of [slide, neighbor, next]) graph.updateNode(node.id, { width: 320, height: 240 });
      graph.updateNode(slide.id, { slide: { ...defaultSlideSettings(), skipped: true, notes: "Keep this cue" } });
      const child = graph.createNode("RECTANGLE", slide.id, { x: 110, y: 70, width: 100, height: 100,
        horizontalConstraint: "CENTER", verticalConstraint: "CENTER" });
      computeAllLayouts(graph);
      if (!automatic) for (const node of [grid, row, nextRow]) graph.updateNode(node.id, { layoutMode: "NONE" });
      return { graph, page, grid, row, nextRow, slide, neighbor, child };
    }
    for (const [fit, automatic] of [["scale", true], ["constraints", true], ["scale", false], ["constraints", false]]) {
      const { graph, page, grid, row, nextRow, slide, neighbor, child } = deck(automatic);
      const core = createEditor({ graph: deck(automatic).graph });
      const session = bindDocument("slide-resize", graph);
      const writer = session.attach("writer");
      const resize = { kind: "slideResize", id: slide.id, width: 240, height: 300, fit };
      const refuse = (intent = resize, view = writer) => view.apply(view.request(intent)).reason;
      const rect = (scene, id) => {
        const { x, y, width, height } = scene.getNode(id);
        return [x, y, width, height];
      };
      const tree = scene => scene.flattenTree(page.id).map(({ node }) =>
        [node.id, node.parentId, [...node.childIds], rect(scene, node.id), node.slide]);
      const before = tree(graph);
      const neighborBefore = rect(graph, neighbor.id);
      const nextRowBefore = rect(graph, nextRow.id);
      equal(refuse(resize, session.attach("reader", "read")), "forbidden");
      equal(refuse(resize, session.attach("mover", "move")), "forbidden");
      for (const invalid of [{ id: undefined }, { width: 0.5 }, { height: 0 }, { width: NaN },
        { height: Infinity }, { height: "300" }, { fit: "stretch" }])
        equal(refuse({ ...resize, ...invalid }), "invalid");
      const beforeNoop = session.log();
      equal(send(writer, { ...resize, width: 320, height: 240 }).revision, 0);
      equal(session.log(), beforeNoop);
      equal(refuse({ ...resize, id: row.id }), "unknown-layer");
      equal(refuse({ ...resize, id: "missing" }), "unknown-layer");
      graph.documentKind = "design";
      equal(refuse(), "unknown-layer");
      graph.documentKind = "slides";
      for (const node of [slide, row, grid]) {
        graph.updateNode(node.id, { locked: true });
        equal(refuse(), "locked");
        graph.updateNode(node.id, { locked: false });
      }
      graph.updateNode(slide.id, { librarySource: { readOnly: true, sourceNodeId: "source",
        identity: { libraryId: "library", assetKey: "slide", revisionId: "v1" } } });
      equal(refuse(), "library-definition");
      graph.updateNode(slide.id, { librarySource: null });
      equal(tree(graph), before);
      equal(writer.snapshot().revision, 0);
      equal(send(writer, resize).pickedSlide, slide.id);
      core.setSlideSize([slide.id], { width: 240, height: 300 }, fit);
      const after = tree(graph);
      equal(after, tree(core.graph));
      equal(rect(graph, child.id), fit === "scale" ? [82.5, 112.5, 75, 75] : [70, 100, 100, 100]);
      equal(rect(graph, neighbor.id), automatic
        ? [neighborBefore[0] - 80, ...neighborBefore.slice(1)] : neighborBefore);
      equal(rect(graph, nextRow.id)[1], nextRowBefore[1] + (automatic ? 60 : 0));
      equal(graph.getNode(slide.id).slide.skipped, true);
      equal(send(writer, { kind: "undo" }).pickedSlide, slide.id);
      core.undo.undo();
      equal(tree(graph), before);
      equal(tree(graph), tree(core.graph));
      equal(send(writer, { kind: "redo" }).pickedSlide, slide.id);
      core.undo.redo();
      equal(tree(graph), after);
      equal(tree(graph), tree(core.graph));
      const added = send(writer, { kind: "slideAdd", id: neighbor.id }).created;
      send(writer, { ...resize, id: added, width: 260.5, height: 200 });
      let nextId = ids();
      const fresh = deck(automatic, () => nextId());
      nextId = ids(5272);
      const replayed = replay("resize-replay", session.log(), ids(5272), fresh.graph);
      const copy = fresh.graph.getChildren(fresh.row.id).at(-1);
      equal(copy.id === added, false);
      equal([copy.width, copy.height], [260.5, 200]);
      equal([fresh.graph.getNode(fresh.slide.id).width, fresh.graph.getNode(fresh.slide.id).height], [240, 300]);
      replayed.session.close();
      core.dispose();
      session.close();
    }
  });

  test("DECK creates the first slide after deleting the last, with Core history and defaults", () => {
    function deck(generateId = ids()) {
      const graph = new SceneGraph(generateId);
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const row = createSlideRow(graph, grid.id);
      const slide = createSlide(graph, row.id);
      graph.updateNode(slide.id, { name: "1", width: 320, height: 180 });
      computeAllLayouts(graph);
      return { graph, page, grid, slide };
    }
    const { graph, page, grid, slide } = deck();
    const core = createEditor({ graph: deck().graph });
    const session = bindDocument("slide-add-first", graph);
    const writer = session.attach("writer");
    const add = { kind: "slideAddFirst" };
    const refuse = view => view.apply(view.request(add)).reason;
    equal(refuse(session.attach("reader", "read")), "forbidden");
    equal(refuse(writer), "invalid");
    graph.updateNode(slide.id, { slide: { ...defaultSlideSettings(), skipped: true } });
    equal(writer.presentationSlides().slides, []);
    equal(refuse(writer), "invalid");
    graph.updateNode(slide.id, { slide: defaultSlideSettings(),
      librarySource: { readOnly: true, sourceNodeId: "source",
        identity: { libraryId: "library", assetKey: "slide", revisionId: "v1" } } });
    equal(refuse(writer), "invalid");
    graph.updateNode(slide.id, { librarySource: null });
    const tree = scene => scene.flattenTree(page.id).map(({ node }) =>
      [node.id, node.parentId, [...node.childIds], node.type, node.name, node.x, node.y,
        node.width, node.height, node.fills, node.clipsContent, node.slide]);
    const original = tree(graph);
    send(writer, { kind: "slideDelete", id: slide.id });
    core.deleteSlides([slide.id]);
    equal(graph.getNode(grid.id).childIds, []);
    graph.updateNode(grid.id, { locked: true });
    equal(refuse(writer), "locked");
    graph.updateNode(grid.id, { locked: false });
    const request = writer.request(add);
    const result = writer.apply(request);
    if (result.reason) throw Error(JSON.stringify(result));
    const added = core.addSlide();
    equal([result.created, result.pickedSlide, writer.apply(request).created], [added, added, added]);
    equal(writer.snapshot().selection, [added]);
    equal([...core.state.selectedIds], [added]);
    equal(tree(graph), tree(core.graph));
    equal(refuse(writer), "invalid");
    equal(send(writer, { kind: "undo" }).pickedSlide, undefined);
    core.undo.undo();
    equal(writer.snapshot().selection, []);
    equal(tree(graph), tree(core.graph));
    equal(send(writer, { kind: "undo" }).pickedSlide, slide.id);
    core.undo.undo();
    equal(tree(graph), original);
    equal(tree(graph), tree(core.graph));
    send(writer, { kind: "redo" });
    core.undo.redo();
    equal(tree(graph), tree(core.graph));
    equal(send(writer, { kind: "redo" }).pickedSlide, added);
    core.undo.redo();
    equal(writer.snapshot().selection, [added]);
    equal(tree(graph), tree(core.graph));
    send(writer, { kind: "slideNotes", id: added, notes: "Replay cue" });
    let generateId = ids();
    const fresh = deck(() => generateId());
    generateId = ids(5272);
    const replayed = replay("slide-add-first-replay", session.log(), ids(5272), fresh.graph);
    const [replayedId] = presentedSlides(fresh.graph, page.id);
    equal(replayedId === added, false);
    equal(fresh.graph.getNode(replayedId).slide.notes, "Replay cue");
    replayed.session.close();
    core.dispose();
    session.close();
  });

  test("First-slide creation requires a DECK and restores a gridless page on Undo", () => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const session = bindDocument("slide-add-first-gridless", graph);
    const writer = session.attach("writer");
    const add = { kind: "slideAddFirst" };
    equal(writer.apply(writer.request(add)).reason, "invalid");
    graph.documentKind = "slides";
    equal(writer.apply(writer.request({ ...add, id: page.id })).reason, "invalid");
    const { created } = send(writer, add);
    const slide = graph.getNode(created), row = graph.getNode(slide.parentId);
    const grid = graph.getNode(row.parentId);
    equal([slide.name, row.type, grid.type, grid.parentId], ["1", "SLIDE_ROW", "SLIDE_GRID", page.id]);
    send(writer, { kind: "undo" });
    equal(graph.getChildren(page.id), []);
    equal(send(writer, { kind: "redo" }).pickedSlide, created);
    equal(graph.getChildren(page.id).map(node => node.id), [grid.id]);
    session.close();
  });

  test("DECK deletes one slide with Core's layout and history, including the last slide", () => {
    function deck(generateId = ids()) {
      const graph = new SceneGraph(generateId);
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const row = createSlideRow(graph, grid.id);
      const a = createSlide(graph, row.id);
      const b = createSlide(graph, row.id);
      const closing = createSlideRow(graph, grid.id);
      const c = createSlide(graph, closing.id);
      graph.updateNode(b.id, { name: "Imported title", slide: { ...defaultSlideSettings(), skipped: true } });
      graph.updateNode(c.id, { slide: { ...defaultSlideSettings(), notes: "Closing cue" } });
      const frame = graph.createNode("FRAME", c.id, { x: 10, y: 20, width: 160, height: 90 });
      const rect = graph.createNode("RECTANGLE", frame.id, { width: 20, height: 40,
        animation: defaultLayerAnimation(0), keyframeTracks: { opacity: linear(0, 1) } });
      computeAllLayouts(graph);
      return { graph, page, grid, row, a, b, c, closing, rect };
    }
    const { graph, page, grid, row, a, b, c, closing, rect } = deck();
    const core = createEditor({ graph: deck().graph });
    const session = bindDocument("slide-delete", graph);
    const writer = session.attach("writer");
    const del = { kind: "slideDelete", id: a.id };
    const refuse = (view, intent) => view.apply(view.request(intent)).reason;
    equal(refuse(session.attach("reader", "read"), del), "forbidden");
    equal(refuse(session.attach("mover", "move"), del), "forbidden");
    equal(refuse(writer, { kind: del.kind }), "invalid");
    equal(refuse(writer, { ...del, id: row.id }), "unknown-layer");
    for (const node of [a, row, grid]) {
      graph.updateNode(node.id, { locked: true });
      equal(refuse(writer, del), "locked");
      graph.updateNode(node.id, { locked: false });
    }
    const tree = scene => scene.flattenTree(page.id).map(({ node }) =>
      [node.id, node.parentId, node.childIds, node.x, node.y, node.width, node.height,
        node.fills, node.slide, node.animation, node.keyframeTracks]);
    function compare() {
      equal(tree(graph), tree(core.graph));
      equal(writer.presentationSlides().slides.map(slide => slide.id), presentedSlides(core.graph, page.id));
    }
    const stale = writer.request(del);
    for (const [target, next] of [[a, b], [c, b], [b, undefined]]) {
      const request = writer.request({ ...del, id: target.id });
      equal(writer.apply(request).pickedSlide, next?.id);
      equal(writer.apply(request).pickedSlide, next?.id);
      core.select([target.id]);
      core.deleteSlides([target.id]);
      equal([...core.state.selectedIds], next ? [next.id] : []);
      compare();
      if (target === c) {
        equal(graph.getNode(closing.id), undefined);
        equal(graph.getNode(rect.id), undefined);
      }
      if (target !== b) equal(graph.getNode(b.id).name, "Imported title");
      equal(send(writer, { kind: "undo" }).pickedSlide, target.id);
      core.undo.undo();
      compare();
      equal(graph.getNode(b.id).name, "Imported title");
      equal(send(writer, { kind: "redo" }).pickedSlide, next?.id);
      core.undo.redo();
      compare();
    }
    equal(writer.apply(stale).reason, "stale");
    equal(refuse(writer, del), "unknown-layer");
    equal(graph.getNode(grid.id).childIds, []);
    send(writer, { kind: "undo" });
    const added = send(writer, { kind: "slideAdd", id: b.id }).created;
    send(writer, { kind: "slideDelete", id: added });
    let generateId = ids();
    const fresh = deck(() => generateId());
    generateId = ids(5272);
    const replayed = replay("slide-delete-replay", session.log(), ids(5272), fresh.graph);
    equal(tree(fresh.graph), tree(graph));
    replayed.session.close();
    core.dispose();
    session.close();
  });

  test("DECK duplicates the picked slide tree with Core's order, layout and one-step history", () => {
    function deck(seed) {
      const graph = new SceneGraph(seed);
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const row = createSlideRow(graph, grid.id);
      const source = createSlide(graph, row.id);
      createSlide(graph, row.id);
      graph.updateNode(source.id, { name: "Imported title", width: 320, height: 240,
        slide: { ...defaultSlideSettings(), skipped: true, notes: "Keep this cue",
          transition: defaultSlideTransition() } });
      const frame = graph.createNode("FRAME", source.id, { x: 5, y: 7, width: 160, height: 90 });
      graph.createNode("RECTANGLE", frame.id, { width: 20, height: 40,
        fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
        animation: defaultLayerAnimation(0), keyframeTracks: { opacity: linear(0, 1) } });
      computeAllLayouts(graph);
      return { graph, page, grid, row, source };
    }
    const { graph, page, grid, row, source } = deck(ids());
    const core = createEditor({ graph: deck(ids()).graph });
    const session = bindDocument("slide-copy", graph);
    const writer = session.attach("writer");
    const duplicate = { kind: "slideDuplicate", id: source.id };
    const refuse = (view, intent) => view.apply(view.request(intent)).reason;
    equal(refuse(session.attach("reader", "read"), duplicate), "forbidden");
    equal(refuse(session.attach("mover", "move"), duplicate), "forbidden");
    equal(refuse(writer, { kind: duplicate.kind }), "invalid");
    equal(refuse(writer, { ...duplicate, id: row.id }), "unknown-layer");
    for (const node of [source, row, grid]) {
      graph.updateNode(node.id, { locked: true });
      equal(refuse(writer, duplicate), "locked");
      graph.updateNode(node.id, { locked: false });
    }
    const stale = writer.request(duplicate);
    const request = writer.request(duplicate);
    const reply = writer.apply(request);
    const copy = reply.created;
    equal(reply.pickedSlide, copy);
    equal(writer.apply(request).created, copy);
    equal(writer.apply(stale).reason, "stale");
    core.duplicateSlides([source.id]);
    equal([...core.state.selectedIds], [copy]);
    const tree = (scene, root) => scene.flattenTree(root).map(({ node }) =>
      [node.id, node.parentId, node.childIds, node.x, node.y, node.width, node.height,
        node.fills, node.clipsContent, node.slide, node.animation, node.keyframeTracks]);
    function check() {
      equal(tree(graph, page.id), tree(core.graph, page.id));
      equal(writer.presentationSlides().slides.map(slide => slide.id), presentedSlides(core.graph, page.id));
      equal(source.name, "Imported title");
    }
    check();
    equal(graph.getNode(copy).name, source.name);
    equal(send(writer, { kind: "undo" }).pickedSlide, source.id);
    core.undo.undo();
    check();
    equal(writer.snapshot().dirty, false);
    equal(send(writer, { kind: "redo" }).pickedSlide, copy);
    core.undo.redo();
    check();
    send(writer, { kind: "slideNotes", id: copy, notes: "Copy only" });
    const layer = graph.flattenTree(copy).at(-1).node;
    send(writer, { kind: "setShaderPaint", id: layer.id, list: "fills", index: 0,
      preset: { components: [{ type: "Aurora" }] } });
    let nextId = ids();
    const fresh = deck(() => nextId());
    nextId = ids(5272);
    const replayed = replay("slide-copy-replay", session.log(), ids(5272), fresh.graph);
    const nextCopy = fresh.graph.getChildren(fresh.row.id)[1];
    equal(nextCopy.id === copy, false);
    equal([fresh.source.slide.notes, nextCopy.slide.notes], ["Keep this cue", "Copy only"]);
    equal([fresh.graph.flattenTree(fresh.source.id).at(-1).node.fills[0].type,
      fresh.graph.flattenTree(nextCopy.id).at(-1).node.fills[0].type], ["SOLID", "IMAGE"]);
    replayed.session.close();
    core.dispose();
    session.close();
  });

  test("DECK New slide matches Core size, defaults, layout, numbering and one-step history", () => {
    function deck() {
      const graph = new SceneGraph(ids());
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const row = createSlideRow(graph, grid.id);
      const anchor = createSlide(graph, row.id);
      const last = createSlide(graph, row.id);
      graph.updateNode(anchor.id, { name: "Intro", width: 1440, height: 900,
        slide: { ...defaultSlideSettings(), notes: "Cue", transition: defaultSlideTransition() } });
      graph.updateNode(last.id, { name: "12" });
      computeAllLayouts(graph);
      return { graph, page, grid, row, anchor, last };
    }
    const { graph, page, grid, row, anchor, last } = deck();
    const core = createEditor({ graph: deck().graph });
    core.select([anchor.id]);
    const session = bindDocument("blank", graph);
    const writer = session.attach("writer");
    const add = { kind: "slideAdd", id: anchor.id };
    const refuse = (view, intent) => view.apply(view.request(intent)).reason;
    equal(refuse(session.attach("reader", "read"), add), "forbidden");
    equal(refuse(session.attach("mover", "move"), add), "forbidden");
    equal(refuse(writer, { ...add, id: row.id }), "unknown-layer");
    for (const node of [anchor, row, grid]) {
      graph.updateNode(node.id, { locked: true });
      equal(refuse(writer, add), "locked");
      graph.updateNode(node.id, { locked: false });
    }
    const stale = writer.request(add);
    const request = writer.request(add);
    const result = writer.apply(request);
    const added = core.addSlide(anchor.id);
    equal(result.created, added);
    equal(writer.apply(request).created, added);
    equal(writer.apply(stale).reason, "stale");
    const layout = scene => scene.flattenTree(page.id).map(({ node }) =>
      [node.id, node.parentId, node.childIds, node.x, node.y, node.width, node.height]);
    function check(reply, revision, inserted) {
      equal([reply.pickedSlide], [...core.state.selectedIds]);
      equal([writer.snapshot().revision, writer.snapshot().dirty], [revision, inserted]);
      equal(layout(graph), layout(core.graph));
      equal([anchor.name, last.name], ["Intro", "12"]);
      equal(writer.presentationSlides().slides.map(slide => slide.id), presentedSlides(core.graph, page.id));
      if (inserted) {
        const blank = graph.getNode(added);
        const reference = core.graph.getNode(added);
        equal([blank.name, blank.slide, blank.fills, blank.clipsContent],
          [reference.name, reference.slide, reference.fills, reference.clipsContent]);
      }
    }
    check(result, 1, true);
    core.undo.undo();
    check(send(writer, { kind: "undo" }), 2, false);
    core.undo.redo();
    check(send(writer, { kind: "redo" }), 3, true);
    core.dispose();
    session.close();
  });

  test("DECK adds after a skipped slide and replays edits with fresh slide IDs", () => {
    const { graph, page, first, other, loose } = rowDocument(ids);
    const session = bindDocument("skipped", graph);
    const writer = session.attach("writer");
    const add = id => ({ kind: "slideAdd", id });
    equal(writer.apply(writer.request(add(loose.id))).reason, "unknown-layer");
    const foreign = createSlide(graph, createSlideRow(graph, createSlideGrid(graph, page.id).id).id);
    equal(writer.apply(writer.request(add(foreign.id))).reason, "unknown-layer");
    const { created } = send(writer, add(other.id));
    equal(first.childIds.at(-1), created);
    equal(graph.getNode(created).name, "2");
    send(writer, { kind: "slideNotes", id: created, notes: "New cue" });
    const next = send(writer, add(created)).created;
    send(writer, { kind: "slideReorder", id: created, besideId: next });
    const copy = rowDocument(ids);
    const restored = replay("replayed", session.log(), undefined, copy.graph);
    const inserted = copy.graph.getChildren(copy.first.id).slice(2);
    equal(inserted.map(node => [node.name, node.slide.notes]), [["3", ""], ["2", "New cue"]]);
    restored.session.close();
    session.close();
  });

  function checkSection(position) {
    function deck() {
      const graph = new SceneGraph(ids());
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const source = createSlideRow(graph, grid.id);
      const first = createSlide(graph, source.id);
      const second = createSlide(graph, source.id);
      const last = createSlide(graph, createSlideRow(graph, grid.id).id);
      graph.updateNode(first.id, { name: "Opening" });
      computeAllLayouts(graph);
      return { graph, page, grid, source, first, second, last };
    }
    const { graph, page, grid, source, first, second, last } = deck();
    const core = createEditor({ graph: deck().graph });
    const session = bindDocument("new section", graph);
    const writer = session.attach("writer");
    const closing = last.parentId;
    const beforeId = { final: null, middle: closing, first: source.id }[position];
    const moving = position === "first" ? last : first;
    const move = { kind: "slideNewRow", id: moving.id, ...(beforeId && { beforeId }) };
    const refuse = (view, intent) => view.apply(view.request(intent)).reason;
    equal(refuse(session.attach("reader", "read"), move), "forbidden");
    equal(refuse(session.attach("mover", "move"), move), "forbidden");
    equal(refuse(writer, { ...move, id: source.id }), "unknown-layer");
    equal(refuse(writer, { kind: "slideNewRow", id: last.id }), "invalid");
    for (const node of [grid, graph.getNode(moving.parentId), moving]) {
      graph.updateNode(node.id, { locked: true });
      equal(refuse(writer, move), "locked");
      graph.updateNode(node.id, { locked: false });
    }
    const layout = scene => scene.flattenTree(page.id).map(({ node }) =>
      [node.id, node.parentId, node.childIds, node.x, node.y, node.width, node.height,
        node.layoutMode, node.layoutWrap, node.layoutAlignSelf, node.primaryAxisSizing, node.counterAxisSizing,
        node.itemSpacing, node.counterAxisSpacing, node.maxWidth]);
    const before = structuredClone(layout(graph));
    const stale = writer.request(move);
    core.moveSlides([moving.id], { type: "section", before: beforeId });
    const { created } = send(writer, move);
    equal(writer.apply(stale).reason, "stale");
    equal(refuse(writer, move), "invalid");
    function check(revision, moved) {
      const state = writer.snapshot();
      equal([state.revision, state.dirty], [revision, moved]);
      equal(graph.getNode(first.id).name, "Opening");
      equal(graph.getNode(created)?.name, moved ? "Section" : undefined);
      const rows = { final: [source.id, closing, created], middle: [source.id, created, closing], first: [created, source.id] };
      equal(grid.childIds, moved ? rows[position] : [source.id, closing]);
      equal(layout(graph), layout(core.graph));
      if (!moved) equal(layout(graph), before);
      const orders = { final: [second.id, last.id, first.id], middle: [second.id, first.id, last.id],
        first: [last.id, first.id, second.id] };
      const order = moved ? orders[position] : [first.id, second.id, last.id];
      equal(writer.presentationSlides().slides.map(s => s.id), order);
      equal(presentedSlides(core.graph, page.id), order);
    }
    check(1, true);
    core.undo.undo();
    send(writer, { kind: "undo" });
    check(2, false);
    core.undo.redo();
    send(writer, { kind: "redo" });
    check(3, true);
    core.dispose();
  }
  for (const position of ["final", "middle", "first"]) {
    test(`DECK new ${position} section matches Core's row identity, layout and presentation through history`,
      () => checkSection(position));
  }

  test("DECK Add slide makes room for a wrapping section in a manual grid", () => {
    const graph = new SceneGraph(ids());
    graph.documentKind = "slides";
    const grid = graph.createNode("SLIDE_GRID", graph.getPages()[0].id, { width: 600, height: 350 });
    const row = createSlideRow(graph, grid.id);
    graph.updateNode(row.id, { x: 200, width: 200, counterAxisSpacing: 0 });
    const anchor = createSlide(graph, row.id);
    graph.updateNode(anchor.id, { width: 200, height: 100 });
    const left = graph.createNode("SLIDE_ROW", grid.id, { width: 200, height: 100 });
    graph.createNode("SLIDE", left.id, { width: 200, height: 100 });
    const right = graph.createNode("SLIDE_ROW", grid.id, { x: 400, width: 200, height: 100, locked: true });
    graph.createNode("SLIDE", right.id, { width: 200, height: 100 });
    // This wider row would land on the lower right section when pushed.
    const lowerRight = graph.createNode("SLIDE_ROW", grid.id, { x: 400, y: 250, width: 200, height: 100 });
    graph.createNode("SLIDE", lowerRight.id, { width: 200, height: 100 });
    const below = graph.createNode("SLIDE_ROW", grid.id, { x: 200, y: 130, width: 400, height: 100 });
    graph.createNode("SLIDE", below.id, { width: 400, height: 100 });
    // Only this section's overhanging slide reaches the growing column.
    const last = graph.createNode("SLIDE_ROW", grid.id, { y: 250, width: 200, height: 100 });
    graph.createNode("SLIDE", last.id, { x: 200, width: 200, height: 100 });
    computeAllLayouts(graph);
    const session = bindDocument("wrap", graph);
    const writer = session.attach("writer");
    const add = { kind: "slideAdd", id: anchor.id };
    const geometry = () => [row.height, below.y, last.y, grid.height];
    const { created } = send(writer, add);
    equal(graph.getNode(created).y, 100);
    equal([left.y, right.y], [0, 0]);
    equal(geometry(), [200, 200, 320, 420]);
    equal(lowerRight.y, 320);
    send(writer, { kind: "undo" });
    equal(geometry(), [100, 130, 250, 350]);
    equal(lowerRight.y, 250);
    send(writer, { kind: "redo" });
    equal(geometry(), [200, 200, 320, 420]);
    equal(lowerRight.y, 320);
    graph.updateNode(lowerRight.id, { locked: true });
    equal(writer.apply(writer.request(add)).reason, "locked");
    equal(geometry(), [200, 200, 320, 420]);
    equal([writer.snapshot().revision, row.childIds.length], [3, 2]);
    // A section beyond the shifted rows' reach must not block insertion.
    graph.updateNode(lowerRight.id, { locked: false });
    graph.updateNode(grid.id, { height: 800 });
    const distant = graph.createNode("SLIDE_ROW", grid.id, {
      x: 400, y: 700, width: 200, height: 100, locked: true,
    });
    graph.createNode("SLIDE", distant.id, { width: 200, height: 100 });
    send(writer, add);
    equal([lowerRight.y, distant.y, grid.height], [420, 700, 800]);
    session.close();
  });

  test("DECK insertion reuses space freed by a shrinking wrapped source in a manual grid", () => {
    const graph = new SceneGraph(ids());
    graph.documentKind = "slides";
    const grid = graph.createNode("SLIDE_GRID", graph.getPages()[0].id, { width: 200, height: 300 });
    const source = createSlideRow(graph, grid.id);
    graph.updateNode(source.id, { width: 200, counterAxisSpacing: 0 });
    const first = createSlide(graph, source.id);
    graph.updateNode(first.id, { width: 200, height: 100 });
    const moving = createSlide(graph, source.id);
    const closing = graph.createNode("SLIDE_ROW", grid.id, { y: 200, width: 200, height: 100 });
    graph.createNode("SLIDE", closing.id, { width: 200, height: 100 });
    computeAllLayouts(graph);
    const session = bindDocument("wrapped source", graph);
    const writer = session.attach("writer");
    const geometry = () => [source.height, moving.y, closing.y, grid.height];
    equal(geometry(), [200, 100, 200, 300]);
    const { created } = send(writer, { kind: "slideNewRow", id: moving.id, beforeId: closing.id });
    equal(geometry(), [100, 0, 200, 300]);
    equal(graph.getNode(created).y, 100);
    send(writer, { kind: "undo" });
    equal(geometry(), [200, 100, 200, 300]);
    send(writer, { kind: "redo" });
    equal(geometry(), [100, 0, 200, 300]);
    equal(graph.getNode(created).y, 100);
    session.close();
  });

  test("DECK insertion protects manual rows and replays a newly created anchor by identity", () => {
    const { graph, page, slide, first, second, third, start, end, last } = rowDocument(ids);
    const session = bindDocument("insert", graph);
    const writer = session.attach("writer");
    const move = { kind: "slideNewRow", id: slide.id, beforeId: first.id };
    const refuse = intent => writer.apply(writer.request(intent)).reason;
    equal(refuse({ ...move, beforeId: "" }), "invalid");
    equal(refuse({ ...move, beforeId: start.id }), "unknown-layer");
    equal(refuse({ ...move, id: last.id, beforeId: third.id }), "invalid");
    const foreign = graph.createNode("SLIDE_ROW", graph.createNode("SLIDE_GRID", page.id).id);
    equal(refuse({ ...move, beforeId: foreign.id }), "unknown-layer");
    graph.updateNode(second.id, { locked: true });
    equal(refuse(move), "locked");
    equal(refuse({ ...move, beforeId: second.id }), "locked");
    graph.updateNode(second.id, { locked: false });
    graph.updateNode(third.id, { librarySource: { readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "row", revisionId: "v1" } } });
    equal(refuse({ ...move, beforeId: third.id }), "library-definition");
    graph.updateNode(third.id, { librarySource: null });
    equal(writer.snapshot().revision, 0);
    const { created } = send(writer, move);
    send(writer, { kind: "slideNewRow", id: start.id, beforeId: created });
    const copy = rowDocument(ids);
    const restored = replay("replayed", session.log(), undefined, copy.graph);
    equal(restored.views.get("writer").presentationSlides().slides.map(node => node.id), [start.id, slide.id, end.id, last.id]);
    restored.session.close();
    session.close();
  });

  for (const side of ["before", "after"]) {
    test(`DECK moves ${side} a skipped slide across nonadjacent rows with Core layout and history`, () => {
      function deck() {
        const graph = new SceneGraph(ids());
        graph.documentKind = "slides";
        const [page] = graph.getPages();
        const grid = createSlideGrid(graph, page.id);
        const source = createSlideRow(graph, grid.id);
        const moving = createSlide(graph, source.id);
        const stay = createSlide(graph, source.id);
        createSlide(graph, createSlideRow(graph, grid.id).id);
        const row = createSlideRow(graph, grid.id);
        const first = createSlide(graph, row.id);
        const anchor = createSlide(graph, row.id);
        const last = createSlide(graph, row.id);
        graph.updateNode(anchor.id, { slide: { ...defaultSlideSettings(), skipped: true } });
        graph.updateNode(moving.id, { name: "Opening" });
        computeAllLayouts(graph);
        return { graph, page, grid, source, moving, stay, row, first, anchor, last };
      }
      const { graph, page, grid, source, moving, stay, row, first, anchor, last } = deck();
      const core = createEditor({ graph: deck().graph });
      const session = bindDocument("beside", graph);
      const writer = session.attach("writer");
      const move = { kind: "slideMoveRow", id: moving.id, besideId: anchor.id, side };
      const refuse = (view, intent) => view.apply(view.request(intent)).reason;
      equal(refuse(session.attach("reader", "read"), move), "forbidden");
      equal(refuse(session.attach("mover", "move"), move), "forbidden");
      for (const invalid of [{ side: "left" }, { side: undefined }, { besideId: "" }, { besideId: stay.id, side: "before" },
        { besideId: moving.id }, { afterId: last.id }]) equal(refuse(writer, { ...move, ...invalid }), "invalid");
      equal(refuse(writer, { ...move, besideId: row.id }), "unknown-layer");
      for (const node of [grid, source, moving, row, anchor]) {
        graph.updateNode(node.id, { locked: true });
        equal(refuse(writer, move), "locked");
        graph.updateNode(node.id, { locked: false });
      }
      const layout = scene => scene.flattenTree(page.id).map(({ node }) =>
        [node.id, node.parentId, node.childIds, node.x, node.y, node.width, node.height]);
      const stale = writer.request(move);
      core.moveSlides([moving.id], { type: "beside", slideId: anchor.id, side });
      equal(send(writer, move).pickedSlide, moving.id);
      equal(writer.apply(stale).reason, "stale");
      function check(revision, moved) {
        const state = writer.snapshot();
        equal([state.revision, state.dirty], [revision, moved]);
        equal(graph.getNode(moving.id).name, "Opening");
        equal(layout(graph), layout(core.graph));
        const children = [first.id, anchor.id, last.id];
        if (moved) children.splice(side === "before" ? 1 : 2, 0, moving.id);
        equal(row.childIds, children);
        equal(writer.presentationSlides().slides.map(s => s.id), presentedSlides(core.graph, page.id));
      }
      check(1, true);
      core.undo.undo();
      send(writer, { kind: "undo" });
      check(2, false);
      core.undo.redo();
      send(writer, { kind: "redo" });
      check(3, true);
      core.dispose();
      session.close();
    });
  }

  test("DECK moves a slide within its row in one step without selecting it on canvas", () => {
    const { graph, slide, other } = notesDocument(ids, true);
    const row = graph.getNode(slide.parentId);
    const last = graph.createNode("SLIDE", row.id);
    const session = bindDocument("beside in row", graph);
    const writer = session.attach("writer");
    const move = { kind: "slideMoveRow", id: slide.id, besideId: last.id, side: "after" };
    send(writer, { kind: "select", ids: [other.id] });
    equal(writer.apply(writer.request({ ...move, besideId: other.id, side: "before" })).reason, "invalid");
    equal(writer.snapshot().revision, 0);
    for (const [index, intent, order] of [
      [1, move, [other.id, last.id, slide.id]],
      [2, { kind: "undo" }, [slide.id, other.id, last.id]],
      [3, { kind: "redo" }, [other.id, last.id, slide.id]],
    ]) {
      equal(send(writer, intent).pickedSlide, slide.id);
      equal(writer.snapshot().revision, index);
      equal(writer.snapshot().selection, [other.id]);
      equal(row.childIds, order);
    }
    session.close();
  });

  test("DECK before placement respects intervening non-slide children and foreign grids", () => {
    const { graph, page, other, second, start, end } = rowDocument(ids);
    const label = graph.createNode("TEXT", second.id);
    graph.insertChildAt(label.id, second.id, 1);
    const foreign = graph.createNode("SLIDE_ROW", graph.createNode("SLIDE_GRID", page.id).id);
    const session = bindDocument("mixed row", graph);
    const writer = session.attach("writer");
    const move = { kind: "slideMoveRow", id: other.id, besideId: end.id, side: "before" };
    const outside = graph.createNode("SLIDE", foreign.id);
    equal(writer.apply(writer.request({ ...move, besideId: outside.id })).reason, "unknown-layer");
    send(writer, move);
    equal(second.childIds, [start.id, other.id, label.id, end.id]);
    equal(graph.getNode(other.id).slide.skipped, true);
    equal(writer.presentationSlides().slides.some(slide => slide.id === other.id), false);
    send(writer, { kind: "undo" });
    equal(second.childIds, [start.id, label.id, end.id]);
    session.close();
  });

  test("DECK row moves keep both rows populated and restore parent, siblings and presenter in one step", () => {
    const { graph, page, slide, other, first, second, start, end, third, last, loose } = rowDocument(ids);
    const core = createEditor({ graph: rowDocument(ids).graph });
    const session = bindDocument("slide rows", graph);
    const writer = session.attach("writer");
    const move = { kind: "slideMoveRow", id: slide.id, afterId: end.id };
    const refuse = (view, intent) => view.apply(view.request(intent)).reason;
    equal(refuse(session.attach("reader", "read"), move), "forbidden");
    equal(refuse(session.attach("mover", "move"), move), "forbidden");
    equal(refuse(writer, { ...move, afterId: null }), "invalid");
    equal(refuse(writer, { ...move, afterId: loose.id }), "unknown-layer");
    for (const afterId of [start.id, other.id, last.id]) equal(refuse(writer, { ...move, afterId }), "invalid");
    for (const { id } of [slide, end, first, second]) {
      graph.updateNode(id, { locked: true });
      equal(refuse(writer, move), "locked");
      graph.updateNode(id, { locked: false });
    }
    graph.updateNode(end.id, { librarySource: { readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "slide", revisionId: "v1" } } });
    equal(refuse(writer, move), "library-definition");
    graph.updateNode(end.id, { librarySource: null });
    const check = (revision, dirty, left, right, x) => {
      const state = writer.snapshot();
      equal([state.revision, state.dirty], [revision, dirty]);
      equal(graph.getNode(slide.id).x, x);
      equal(first.childIds, left);
      equal(second.childIds, right);
      equal(third.childIds, [last.id]);
      for (const row of [first, second, third]) {
        equal(row.childIds, core.graph.getNode(row.id).childIds);
        for (const child of row.childIds) equal(graph.getNode(child).parentId, row.id);
      }
      const order = [...left, ...right, last.id].filter(id => id !== other.id);
      equal(writer.presentationSlides().slides.map(s => s.id), order);
      equal(presentedSlides(core.graph, page.id), order);
    };
    const initial = [slide.id, other.id], destination = [start.id, end.id];
    check(0, false, initial, destination, 0);
    const stale = writer.request(move);
    core.moveSlides([slide.id], { type: "beside", slideId: end.id, side: "after" });
    send(writer, move);
    equal(writer.apply(stale).reason, "stale");
    equal(refuse(writer, { ...move, id: other.id, afterId: last.id }), "invalid");
    check(1, true, [other.id], [...destination, slide.id], 300);
    core.undo.undo();
    send(writer, { kind: "undo" });
    check(2, false, initial, destination, 0);
    core.undo.redo();
    send(writer, { kind: "redo" });
    check(3, true, [other.id], [...destination, slide.id], 300);
    core.moveSlides([slide.id], { type: "beside", slideId: other.id, side: "after" });
    send(writer, { ...move, afterId: other.id });
    check(4, true, [other.id, slide.id], destination, 300);
    core.undo.undo();
    send(writer, { kind: "undo" });
    check(5, true, [other.id], [...destination, slide.id], 300);
    core.dispose();
  });

  test("DECK moving a lone slide removes and restores its middle row and reflows the grid like Core", () => {
    function deck() {
      const graph = new SceneGraph(ids());
      graph.documentKind = "slides";
      const [page] = graph.getPages();
      const grid = createSlideGrid(graph, page.id);
      const slides = ["First", "Middle", "Last"].map(name => {
        const row = createSlideRow(graph, grid.id);
        graph.updateNode(row.id, { name });
        return createSlide(graph, row.id);
      });
      computeAllLayouts(graph);
      return { graph, page, grid, slides };
    }
    const { graph, page, grid, slides: [first, middle, last] } = deck();
    const rowId = middle.parentId;
    const originalRows = [...grid.childIds];
    const core = createEditor({ graph: deck().graph });
    const writer = bindDocument("empty row", graph).attach("writer");
    const geometry = scene => scene.flattenTree(page.id).map(({ node }) =>
      [node.id, node.parentId, node.x, node.y, node.width, node.height]);
    const original = geometry(graph);
    function check(revision, moved) {
      const state = writer.snapshot();
      equal([state.revision, state.dirty], [revision, moved]);
      equal(grid.childIds, moved ? [first.parentId, last.parentId] : originalRows);
      equal(graph.getNode(rowId)?.name, moved ? undefined : "Middle");
      equal(graph.getNode(middle.id).parentId, moved ? last.parentId : rowId);
      equal(geometry(graph), geometry(core.graph));
      if (!moved) equal(geometry(graph), original);
      const order = moved ? [first.id, last.id, middle.id] : [first.id, middle.id, last.id];
      equal(writer.presentationSlides().slides.map(s => s.id), order);
      equal(presentedSlides(core.graph, page.id), order);
    }
    check(0, false);
    core.moveSlides([middle.id], { type: "beside", slideId: last.id, side: "after" });
    send(writer, { kind: "slideMoveRow", id: middle.id, afterId: last.id });
    check(1, true);
    core.undo.undo();
    send(writer, { kind: "undo" });
    check(2, false);
    core.undo.redo();
    send(writer, { kind: "redo" });
    check(3, true);
    core.dispose();
  });

  test("DECK moving the last slide preserves a row with non-slide content", () => {
    const { graph, third, last, end } = rowDocument(ids);
    const label = graph.createNode("TEXT", third.id, { text: "Keep me" });
    const writer = bindDocument("mixed row", graph).attach("writer");
    send(writer, { kind: "slideMoveRow", id: last.id, afterId: end.id });
    equal(graph.getNode(third.id).childIds, [label.id]);
    equal(graph.getNode(label.id).text, "Keep me");
    send(writer, { kind: "undo" });
    equal(graph.getNode(third.id).childIds, [last.id, label.id]);
  });

  test("DECK reorder moves one sibling per step and respects row, access and revision boundaries", () => {
    const { graph, page, slide, other } = notesDocument(ids, true);
    const row = graph.getNode(slide.parentId);
    const last = graph.createNode("SLIDE", row.id);
    const nextRow = graph.createNode("SLIDE_ROW", row.parentId);
    const end = graph.createNode("SLIDE", nextRow.id);
    const loose = graph.createNode("SLIDE", page.id);
    const session = bindDocument("slide order", graph);
    const writer = session.attach("writer");
    const move = { kind: "slideReorder", id: slide.id, besideId: other.id };
    const refuse = (view, intent) => view.apply(view.request(intent)).reason;
    equal(refuse(session.attach("reader", "read"), move), "forbidden");
    equal(refuse(session.attach("mover", "move"), move), "forbidden");
    equal(refuse(writer, { ...move, besideId: null }), "invalid");
    equal(refuse(writer, { ...move, besideId: slide.id }), "invalid");
    equal(refuse(writer, { ...move, besideId: last.id }), "invalid");
    equal(refuse(writer, { ...move, id: last.id, besideId: end.id }), "unknown-layer");
    equal(refuse(writer, { ...move, id: loose.id }), "unknown-layer");
    graph.updateNode(other.id, { locked: true });
    equal(refuse(writer, move), "locked");
    graph.updateNode(other.id, { locked: false });
    const initial = [slide.id, other.id, last.id];
    const check = (revision, dirty, siblings, order) => {
      const state = writer.snapshot();
      equal([state.revision, state.dirty], [revision, dirty]);
      equal(row.childIds, siblings);
      equal(nextRow.childIds, [end.id]);
      equal(writer.presentationSlides().slides.map(s => s.id), [...order, end.id]);
      equal(presentedSlides(graph, page.id), [...order, end.id]);
    };
    check(0, false, initial, [slide.id, last.id]);
    const stale = writer.request(move);
    send(writer, move);
    equal(writer.apply(stale).reason, "stale");
    check(1, true, [other.id, slide.id, last.id], [slide.id, last.id]);
    send(writer, { ...move, besideId: last.id });
    check(2, true, [other.id, last.id, slide.id], [last.id, slide.id]);
    send(writer, { kind: "undo" });
    check(3, true, [other.id, slide.id, last.id], [slide.id, last.id]);
    send(writer, { kind: "undo" });
    check(4, false, initial, [slide.id, last.id]);
    send(writer, { kind: "redo" });
    check(5, true, [other.id, slide.id, last.id], [slide.id, last.id]);
    send(writer, move);
    check(6, true, initial, [slide.id, last.id]);
  });

  test("DECK skip edits validate targets and access, preserve settings and reverse presenter order", () => {
    const { graph, page, slide, other } = notesDocument(ids, true);
    const loose = graph.createNode("SLIDE", page.id);
    const protectedSlide = graph.createNode("SLIDE", slide.parentId, {
      slide: { ...defaultSlideSettings(), skipped: true },
      librarySource: { readOnly: true, sourceNodeId: "source",
        identity: { libraryId: "library", assetKey: "slide", revisionId: "v1" } },
    });
    const alternate = graph.addPage("Elsewhere");
    const session = bindDocument("slide skip", graph);
    const writer = session.attach("writer"), reader = session.attach("reader", "read"), mover = session.attach("mover", "move");
    const original = structuredClone(slide.slide), otherSettings = structuredClone(other.slide);
    const edit = { kind: "slideSkip", id: slide.id, skipped: true };
    const reason = (view, intent) => view.apply(view.request(intent)).reason;
    const order = () => writer.presentationSlides().slides.map(({ id }) => id);
    equal(reason(writer, { ...edit, skipped: null }), "invalid");
    equal(reason(writer, { ...edit, id: "missing" }), "unknown-layer");
    equal(reason(writer, { ...edit, id: loose.id }), "unknown-layer");
    equal(reason(writer, { ...edit, id: protectedSlide.id, skipped: false }), "library-definition");
    equal(reason(writer, { kind: "slideReorder", id: other.id, besideId: protectedSlide.id }), "library-definition");
    equal(reason(reader, edit), "forbidden");
    equal(reason(mover, edit), "forbidden");
    const design = notesDocument(ids, false);
    equal(reason(bindDocument("design", design.graph).attach("writer"), { ...edit, id: design.slide.id }), "unknown-layer");
    send(writer, { kind: "page", id: alternate.id });
    equal(reason(writer, edit), "unknown-layer");
    send(writer, { kind: "page", id: page.id });
    equal(order(), [slide.id]);
    const noOp = send(writer, { ...edit, skipped: false });
    equal([noOp.revision, noOp.dirty], [0, false]);
    const stale = writer.request({ ...edit, id: other.id, skipped: false });
    const skipped = send(writer, edit);
    equal([skipped.revision, skipped.dirty, order()], [1, true, []]);
    equal(writer.apply(stale).reason, "stale");
    equal(graph.getNode(slide.id).slide, { ...original, skipped: true });
    equal(graph.getNode(other.id).slide, otherSettings);
    equal(send(writer, edit).revision, 1);
    const undone = send(writer, { kind: "undo" });
    equal([undone.revision, undone.dirty, order()], [2, false, [slide.id]]);
    equal(graph.getNode(slide.id).slide, original);
    const redone = send(writer, { kind: "redo" });
    equal([redone.revision, redone.dirty, order()], [3, true, []]);
    send(writer, { ...edit, id: other.id, skipped: false });
    equal(order(), [other.id]);
    send(writer, { ...edit, skipped: false });
    equal(order(), [slide.id, other.id]);
  });

  test("speaker notes edits validate access, target, revision and visit and reverse cleanly", () => {
    const { graph, page, slide, other } = notesDocument(ids, true);
    const shape = graph.createNode("RECTANGLE", page.id, { width: 100, height: 100 });
    const alternate = graph.addPage("Elsewhere");
    const session = bindDocument("speaker notes", graph);
    const writer = session.attach("writer"), reader = session.attach("reader", "read"), mover = session.attach("mover", "move");
    const original = structuredClone(slide.slide), otherSettings = structuredClone(other.slide);
    const edit = { kind: "slideNotes", id: slide.id, notes: "Edited\n第二行" };
    const reason = (view, intent) => view.apply(view.request(intent)).reason;
    equal(reason(writer, { ...edit, notes: null }), "invalid");
    equal(reason(writer, { ...edit, id: 3 }), "invalid");
    equal(reason(writer, { ...edit, id: "missing" }), "unknown-layer");
    equal(reason(writer, { ...edit, id: shape.id }), "unknown-layer");
    equal(reason(reader, edit), "forbidden");
    equal(reason(mover, edit), "forbidden");
    const detached = reader.request(edit);
    reader.detach();
    equal(reader.apply(detached).reason, "detached");
    const oldVisit = writer.request(edit);
    send(writer, { kind: "page", id: alternate.id });
    equal(reason(writer, edit), "unknown-layer");
    send(writer, { kind: "page", id: page.id });
    equal(writer.apply(oldVisit).reason, "stale");
    equal(writer.snapshot().dirty, false);
    const staleRevision = writer.request(edit);
    const edited = send(writer, edit);
    equal([edited.revision, edited.dirty], [1, true]);
    equal(writer.apply(staleRevision).reason, "stale");
    equal(writer.presentationSlides().slides[0].notes, edit.notes);
    equal(graph.getNode(slide.id).slide, { ...original, notes: edit.notes });
    equal(graph.getNode(other.id).slide, otherSettings);
    equal(send(writer, edit).revision, edited.revision);
    const undone = send(writer, { kind: "undo" });
    equal([undone.revision, undone.dirty, writer.presentationSlides().slides[0].notes], [2, false, original.notes]);
    const redone = send(writer, { kind: "redo" });
    equal([redone.revision, redone.dirty, writer.presentationSlides().slides[0].notes], [3, true, edit.notes]);
    equal(session.beginSave().complete(true), true);
    equal(writer.snapshot().dirty, false);
    equal(send(writer, { ...edit, notes: "" }).dirty, true);
    equal(writer.presentationSlides().slides[0].notes, undefined);
    equal(graph.getNode(slide.id).slide, { ...original, notes: "" });
    equal(send(writer, { kind: "undo" }).dirty, false);
    equal(writer.presentationSlides().slides[0].notes, edit.notes);
  });

  test("motion seek samples transforms and alpha at start, midpoint and end", () => {
    const { graph, frame, grows, pushed } = animatedDocument(ids);
    const view = bindDocument("motion", graph).attach("reader", "read");
    const at = time => {
      const { layers, reason } = view.sampleMotion(frame.id, time);
      equal(reason, undefined);
      return drawn(layers, grows.id, pushed.id);
    };
    equal(at(0), [100, 0, 0, null]);
    equal(at(0.5), [150, 0.5, 20, 150]);
    equal(at(1), [200, 1, 40, 200]);
    equal(at(-1), at(0));
    equal(at(9), at(1));
    equal(view.sampleMotion(frame.id, 9).time, 1);
  });

  test("motion seek matches the presentation player on the same clock", () => {
    const { graph, frame } = animatedDocument(ids);
    const view = bindDocument("motion", graph).attach("reader", "read");
    const player = createSlidePlayer(graph, [frame.id]);
    player.start(10);
    for (const time of [0, 0.25, 0.5, 1]) {
      const sampled = view.sampleMotion(frame.id, time).layers;
      equal(sampled, [...player.sceneAt(10 + time).motion].map(([id, layer]) => ({ id, ...layer })));
    }
  });

  test("motion seek leaves the document, history and id sequence alone", () => {
    const { graph, frame, grows, pushed } = animatedDocument(ids);
    const writer = bindDocument("motion", graph).attach("writer");
    send(writer, { kind: "opacity", id: frame.id, value: 0.5, gesture: "picker" });
    const before = writer.snapshot();
    const stored = JSON.stringify([...graph.getAllNodes()]);
    const sample = writer.sampleMotion(frame.id, 0.5);
    sample.layers[0].fields.width = 0;
    sample.layers[0].transform.y = 0;
    equal(writer.snapshot(), before);
    equal(JSON.stringify([...graph.getAllNodes()]), stored);
    equal(drawn(writer.sampleMotion(frame.id, 0.5).layers, grows.id, pushed.id), [150, 0.5, 20, 150]);
    equal(graph.getNode(grows.id).width, 100);
    const create = { kind: "create", name: "Next", x: 0, y: 0, width: 10, height: 10 };
    const control = bindDocument("motion", animatedDocument(ids).graph).attach("writer");
    equal(send(writer, create).created, send(control, create).created);
  });

  test("motion seek refuses unknown frames, bad times and detached views", () => {
    const { graph, frame, grows } = animatedDocument(ids);
    const view = bindDocument("motion", graph).attach("reader", "read");
    equal(view.sampleMotion("missing", 0).reason, "unknown-layer");
    equal(view.sampleMotion(grows.id, 0).reason, "unknown-layer");
    for (const time of [NaN, Infinity, "0.5", null, undefined]) {
      equal(view.sampleMotion(frame.id, time).reason, "invalid");
    }
    send(view, { kind: "page", id: graph.addPage("Other").id });
    equal(view.sampleMotion(frame.id, 0).reason, "unknown-layer");
    view.detach();
    equal(view.sampleMotion(frame.id, 0).reason, "detached");
  });

  test("motion seek refuses to estimate text that animated layout would resize", () => {
    const { graph, frame } = animatedDocument(ids);
    graph.createNode("TEXT", frame.id, { text: "Label", textAutoResize: "WIDTH_AND_HEIGHT" });
    const view = bindDocument("motion", graph).attach("reader", "read");
    equal(view.sampleMotion(frame.id, 0.5).reason, "unmeasured-text");
  });

  for (const [name, check] of [
    ["easing variants", checkEasings], ["ordered presets", checkPresets], ["stroke trim", checkTrims],
  ]) {
    test("held motion " + name + " match the player without editing", () => {
      const graph = new SceneGraph(ids());
      const { frame } = addMotionVariants(graph);
      const view = bindDocument("motion variants", graph).attach("reader", "read");
      const snapshot = view.snapshot();
      const stored = JSON.stringify([...graph.getAllNodes()]);
      const player = createSlidePlayer(graph, [frame.id]);
      player.start(10);
      const samples = new Map();
      for (const time of [0, 0.25, 0.5, 0.75, 1]) {
        const sample = view.sampleMotion(frame.id, time);
        equal(sample.time, time);
        equal(sample.layers, [...player.sceneAt(10 + time).motion].map(([id, layer]) => ({ id, ...layer })));
        samples.set(time, sample);
      }
      check(motionLayerReader(graph, frame.id, time => samples.get(time)), equal);
      equal(view.snapshot(), snapshot);
      equal(JSON.stringify([...graph.getAllNodes()]), stored);
    });
  }

  test("presentation lists visible, unskipped top-level slides in page order", () => {
    const { graph, frame, last } = presentationDocument(ids);
    const view = bindDocument("presentation", graph).attach("reader", "read");
    const expected = [
      { id: frame.id, name: "Stage", index: 0, slideNumber: 1, duration: 1, autoplay: true, loop: false },
      { id: last.id, name: "Last", index: 1, slideNumber: 2, duration: 2, autoplay: false, loop: true },
    ];
    const listed = view.presentationSlides();
    equal(listed.slides, expected);
    listed.slides[0].name = "Changed";
    listed.slides.reverse();
    equal(view.presentationSlides().slides, expected);
  });

  test("presentation sampling matches motion seek without editing the document or history", () => {
    const { graph, frame, last } = presentationDocument(ids);
    const view = bindDocument("presentation", graph).attach("writer");
    send(view, { kind: "opacity", id: frame.id, value: 0.5, gesture: "picker" });
    const before = view.snapshot();
    const stored = JSON.stringify([...graph.getAllNodes()]);
    for (const [index, clock, clamped, slide, at] of [
      [-5, -1, 0, frame, 0], [0.9, 0.5, 0, frame, 0.5], [0, 1, 0, frame, 1], [99, 9, 1, last, 2],
    ]) {
      const { slideIndex, slideNumber, slideCount, ...sample } = view.samplePresentation(index, clock);
      equal([slideIndex, slideNumber, slideCount], [clamped, clamped + 1, 2]);
      equal(sample, view.sampleMotion(slide.id, at));
    }
    equal(view.snapshot(), before);
    equal(JSON.stringify([...graph.getAllNodes()]), stored);
  });

  test("presentation reads refuse invalid samples, empty pages and detached views", () => {
    const { graph } = presentationDocument(ids);
    const view = bindDocument("presentation", graph).attach("reader", "read");
    for (const bad of [NaN, Infinity, -Infinity, "0", null]) {
      equal(view.samplePresentation(bad, 0).reason, "invalid");
      equal(view.samplePresentation(0, bad).reason, "invalid");
    }
    send(view, { kind: "page", id: graph.addPage("Empty").id });
    equal(view.presentationSlides().slides, []);
    equal(view.samplePresentation(0, 0).reason, "no-slides");
    view.detach();
    equal(view.presentationSlides().reason, "detached");
    equal(view.samplePresentation(0, 0).reason, "detached");
  });

  test("deck presentation samples ordered nested slides and keeps editor scrubbing top-level", () => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const grid = graph.createNode("SLIDE_GRID", page.id);
    const firstRow = graph.createNode("SLIDE_ROW", grid.id, { y: 200 });
    const secondRow = graph.createNode("SLIDE_ROW", grid.id);
    const first = graph.createNode("SLIDE", firstRow.id, { x: 300,
      timeline: { duration: 1, autoplay: true, loop: false, muted: false } });
    const box = graph.createNode("RECTANGLE", first.id, {
      keyframeTracks: { opacity: linear(0, 1) },
      animation: { ...defaultLayerAnimation(0), trigger: "AFTER_PREVIOUS", style: "FADE", duration: 1,
        easing: { easing: "LINEAR" } },
    });
    graph.createNode("SLIDE", firstRow.id, { slide: { ...defaultSlideSettings(), skipped: true } });
    const second = graph.createNode("SLIDE", firstRow.id);
    const third = graph.createNode("SLIDE", secondRow.id);
    const loose = graph.createNode("FRAME", page.id);
    const nested = graph.createNode("FRAME", loose.id);
    const view = bindDocument("deck presentation", graph).attach("reader", "read");
    const before = view.snapshot();
    const stored = JSON.stringify([...graph.getAllNodes()]);
    const expected = [first.id, second.id, third.id];
    equal(presentedSlides(graph, page.id), expected);
    equal(view.presentationSlides().slides.map(slide => slide.id), expected);
    for (const [index, id] of expected.entries()) {
      const sample = view.samplePresentation(index, 0);
      equal([sample.frameId, sample.slideNumber, sample.slideCount], [id, index + 1, 3]);
    }
    const sample = view.samplePresentation(0, 0.25, { clicks: 0, time: 0.5 });
    equal(sample.layers.find(layer => layer.id === box.id).fields.opacity, 0.25);
    equal(sample.build.layers.find(layer => layer.id === box.id).opacity, 0.5);
    equal(view.samplePresentation(0, Infinity).reason, "invalid");
    equal(view.sampleMotion(first.id, 0.25).reason, "unknown-layer");
    equal(view.sampleMotion(nested.id, 0.25).reason, "unknown-layer");
    equal(view.snapshot(), before);
    equal(JSON.stringify([...graph.getAllNodes()]), stored);
  });

  test("held deck transitions match Core with outgoing playback and incoming overlays waiting", () => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const grid = graph.createNode("SLIDE_GRID", page.id);
    const row = graph.createNode("SLIDE_ROW", grid.id);
    const nextRow = graph.createNode("SLIDE_ROW", grid.id);
    const transition = { ...defaultSlideTransition(), duration: 1, timing: { type: "AFTER_DELAY", delay: 0.5 } };
    const timeline = { duration: 2, autoplay: true, loop: false, muted: false };
    const first = graph.createNode("SLIDE", row.id, {
      x: 200, timeline, slide: { ...defaultSlideSettings(), transition },
    });
    const skipped = graph.createNode("SLIDE", row.id, { slide: { ...defaultSlideSettings(), skipped: true } });
    const second = graph.createNode("SLIDE", nextRow.id, {
      timeline, slide: { ...defaultSlideSettings(), transition: { ...defaultSlideTransition(), style: "NONE" } },
    });
    const build = (parentId, order, trigger) => graph.createNode("RECTANGLE", parentId, {
      animation: { ...defaultLayerAnimation(order), trigger, style: "FADE" },
    });
    const auto = build(first.id, 0, "AFTER_PREVIOUS");
    const click = build(first.id, 1, "ON_CLICK");
    const waiting = build(second.id, 0, "AFTER_PREVIOUS");
    const track = parentId => graph.createNode("RECTANGLE", parentId, { keyframeTracks: { opacity: linear(0, 1) } });
    const outgoingMotion = track(first.id);
    const incomingMotion = track(second.id);
    const view = bindDocument("deck transition", graph).attach("reader", "read");
    const before = view.snapshot();
    const stored = JSON.stringify([...graph.getAllNodes()]);
    const order = presentedSlides(graph, page.id);
    equal(order, [first.id, second.id]);
    const records = map => [...map].map(([id, frame]) => ({ id, ...frame }));
    for (const byTimer of [true, false]) {
      const player = createSlidePlayer(graph, order);
      player.start(10);
      if (!byTimer) equal(player.next(10.25), true);
      const departure = 10.5;
      equal(byTimer ? player.tick(departure) : player.next(departure), true);
      const options = { outgoingElapsed: 0.5, ...(byTimer && { outgoingBuildPlayed: 1 }) };
      for (const time of [0, 0.25, 0.5, 1, 4]) {
        const at = Math.min(time, 1);
        const now = departure + at;
        player.tick(now);
        const expected = player.sceneAt(now);
        const sample = view.samplePresentationTransition(first.id, time, options);
        equal([sample.revision, sample.fromSlideId, sample.toSlideId, sample.slideNumber, sample.slideCount,
          sample.time, sample.duration], [before.revision, first.id, second.id, 2, 2, at, 1]);
        equal(sample.slides, expected.slides);
        equal(sample.layers, records(expected.layers));
        equal(sample.motion, records(expected.motion));
        if (time === 0.25) {
          equal(sample.layers.find(layer => layer.id === auto.id).opacity, 1);
          equal(sample.layers.find(layer => layer.id === click.id).opacity, byTimer ? 0 : 1);
          equal(sample.layers.find(layer => layer.id === waiting.id).opacity, 0);
          equal(sample.motion.find(layer => layer.id === outgoingMotion.id).fields.opacity, 0.75);
          equal(sample.motion.find(layer => layer.id === incomingMotion.id).fields.opacity, 0);
        }
      }
    }
    for (const outgoingTimelinePlaying of [false, true]) {
      const sample = view.samplePresentationTransition(first.id, 0.25, {
        outgoingTimelineTime: 0.5, outgoingTimelinePlaying,
      });
      equal(sample.motion.find(layer => layer.id === outgoingMotion.id).fields.opacity,
        outgoingTimelinePlaying ? 0.75 : 0.5);
      equal(sample.layers.find(layer => layer.id === click.id).opacity, 1);
    }
    for (const bad of [-1, NaN, Infinity, "0", null])
      equal(view.samplePresentationTransition(first.id, bad).reason, "invalid");
    for (const options of [null, [], { outgoingElapsed: Infinity }, { outgoingElapsed: -1 },
      { outgoingTimelineTime: Infinity }, { outgoingTimelineTime: -1 }, { outgoingTimelinePlaying: 1 },
      { outgoingBuildPlayed: -1 }, { outgoingBuildPlayed: 0.5 }, { outgoingBuildPlayed: 3 }])
      equal(view.samplePresentationTransition(first.id, 0, options).reason, "invalid");
    equal(view.samplePresentationTransition(skipped.id, 0).reason, "unknown-slide");
    equal(view.samplePresentationTransition(second.id, 0).reason, "no-next-slide");
    equal(view.snapshot(), before);
    equal(JSON.stringify([...graph.getAllNodes()]), stored);
    view.detach();
    equal(view.samplePresentationTransition(first.id, 0).reason, "detached");
  });

  test("isolating a deck slide keeps grid and row themes without overwriting more specific modes", () => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const addTheme = id => {
      graph.addCollection({ id, name: id, variableIds: [], defaultModeId: "default",
        modes: ["default", "grid", "row", "slide", "child"].map(modeId => ({ modeId, name: modeId })) });
      graph.addVariable({ id, name: id, collectionId: id, type: "FLOAT", description: "",
        hiddenFromPublishing: false, valuesByMode: { default: 0, grid: 1, row: 2, slide: 3, child: 4 } });
    };
    for (const id of ["gridTheme", "rowTheme", "slideTheme", "defaultTheme"]) addTheme(id);
    const grid = graph.createNode("SLIDE_GRID", page.id, {
      variableModes: { gridTheme: "grid", rowTheme: "grid", slideTheme: "grid" },
    });
    const row = graph.createNode("SLIDE_ROW", grid.id, { variableModes: { rowTheme: "row", slideTheme: "row" } });
    const slide = graph.createNode("SLIDE", row.id, { variableModes: { gridTheme: "removed", slideTheme: "slide" } });
    const leaf = graph.createNode("RECTANGLE", slide.id, {
      variableModes: { slideTheme: "child" },
      boundVariables: { x: "gridTheme", y: "rowTheme", width: "slideTheme", height: "defaultTheme" },
    });
    const { graph: scene } = extractExportGraph(graph, { scope: "selection", nodeIds: [slide.id] });
    const renderSlide = scene.getNode(slide.id);
    preserveRenderVariableModes(graph, scene, renderSlide);
    scene.getNode(page.id).childIds = [slide.id];
    renderSlide.parentId = page.id;
    const resolve = (id, theme) => scene.resolveVariableForNode(id, theme);
    equal(["gridTheme", "rowTheme", "slideTheme", "defaultTheme"].map(theme => resolve(slide.id, theme)), [1, 2, 3, 0]);
    equal(resolve(leaf.id, "slideTheme"), 4);
    equal(slide.parentId, row.id);
    equal(slide.variableModes, { gridTheme: "removed", slideTheme: "slide" });
  });

  test("held presentation builds match Core without affecting timeline-only samples or edits", () => {
    const { graph, slide, ids: layers } = slideBuildDocument(ids);
    graph.updateNode(slide.id, { timeline: { duration: 1, autoplay: true, loop: false, muted: false } });
    graph.updateNode(layers[0], { keyframeTracks: { opacity: linear(0, 1) } });
    const view = bindDocument("slide build", graph).attach("reader", "read");
    const before = view.snapshot();
    const stored = JSON.stringify([...graph.getAllNodes()]);
    const timelineOnly = view.samplePresentation(0, 0.25);
    equal(timelineOnly.layers[0].fields.opacity, 0.25);
    for (const [clicks, time, opacity] of [
      [0, 0, [0, 0, 0, 1]], [0, 0.5, [0.5, 0, 0, 1]], [0, 1, [1, 0, 0, 1]],
      [1, 0, [1, 0, 0, 1]], [1, 0.5, [1, 0.5, 0, 1]], [1, 1, [1, 1, 0, 1]],
      [1, 1.5, [1, 1, 0.5, 1]], [1, 2, [1, 1, 1, 1]], [2, 0.5, [1, 1, 1, 0.5]],
      [2, 1, [1, 1, 1, 0]], [0, -1, [0, 0, 0, 1]],
    ]) {
      const player = createSlidePlayer(graph, [slide.id]);
      player.start(10);
      for (let i = 0; i < clicks; i++) player.next(15 + i);
      const clock = Math.max(0, time);
      const expected = player.sceneAt((clicks ? 14 + clicks : 10) + clock);
      const { build, ...sample } = view.samplePresentation(0, 0.25, { clicks, time });
      equal(sample, timelineOnly);
      equal([build.clicks, build.time, build.clickCount], [clicks, clock, 2]);
      const actual = new Map(build.layers.map(({ id, ...frame }) => [id, frame]));
      equal(layers.map(id => actual.get(id)), layers.map(id => expected.layers.get(id)));
      equal(layers.map(id => actual.get(id).opacity), opacity);
    }
    for (const build of [null, {}, { clicks: 0.5, time: 0 }, { clicks: 3, time: 0 }, { clicks: 0, time: Infinity }])
      equal(view.samplePresentation(0, 0, build).reason, "invalid");
    equal(view.samplePresentation(0, 0.25), timelineOnly);
    equal(view.snapshot(), before);
    equal(JSON.stringify([...graph.getAllNodes()]), stored);

    const automatic = graph.getNode(layers[0]);
    graph.updateNode(automatic.id, { animation: { ...automatic.animation, trigger: "ON_CLICK" } });
    const waiting = view.samplePresentation(0, 0, { clicks: 0, time: 10 }).build;
    equal(waiting.clickCount, 3);
    equal(waiting.layers.map(layer => layer.opacity), [0, 0, 0, 1]);
    equal(view.samplePresentation(0, 0, { clicks: 1, time: 0.5 }).build.layers[0].opacity, 0.5);
  });
}

export async function behaviourArchiveCase(equal, ids) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const { graph, root } = behaviourDocument(ids);
  const source = await openArchive((await figFormat.writeDocument(graph)).data);
  const sourceSession = bindDocument("behaviour FIG", source.graph);
  try {
    const rootId = [...source.graph.getAllNodes()].find(node => node.name === root.name).id;
    const view = sourceSession.attach("reader", "read");
    const play = view.startBehaviourPlayback(rootId);
    const [first, second] = play.state().controls.filter(control => control.kind === "switch");
    equal([first.checked, second.checked], [false, false]);
    equal(play.trigger(first.path, "Enter").checked, true);
    equal(view.snapshot().dirty, false);
    const saved = await openArchive((await source.save()).data);
    const reopened = bindDocument("reopened behaviour", saved.graph);
    try {
      const result = reopened.attach("reader", "read").startBehaviourPlayback(rootId).state();
      equal(result.controls.filter(control => control.kind === "switch").map(control => control.checked), [false, false]);
    } finally {
      reopened.close();
      saved.close();
    }
  } finally {
    sourceSession.close();
    source.close();
  }
}

export async function behaviourTransitionArchiveCase(equal, ids) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const { graph, root, set, transition } = behaviourTransitionDocument(ids());
  const source = await openArchive((await figFormat.writeDocument(graph)).data);
  const session = bindDocument("held behaviour FIG", source.graph);
  const named = (scene, name) => [...scene.getAllNodes()].find(node => node.name === name);
  const stored = scene => {
    const stage = named(scene, root.name);
    const owner = named(scene, set.name);
    return [readBehaviour(owner).transition, scene.getChildren(owner.id).map(variant => scene.getChildren(variant.id)[0].opacity),
      findLayerByPath(scene, stage.id, "Switch/Thumb").opacity];
  };
  try {
    const authored = stored(source.graph);
    equal(authored, [transition, [0.25, 1], 0.25]);
    const view = session.attach("reader", "read");
    const play = view.startBehaviourPlayback(named(source.graph, root.name).id);
    const path = play.state().controls[0].path;
    equal(play.trigger(path, "Space").checked, true);
    equal(play.sample(0.2).layers.find(node => node.name === "Thumb").opacity,
      0.25 + 0.75 * easingPosition(transition.easing, 0.2, 0.4));
    equal(view.snapshot().dirty, false);
    const saved = await openArchive((await source.save()).data);
    try {
      equal(stored(saved.graph), authored);
    } finally {
      saved.close();
    }
  } finally {
    session.close();
    source.close();
  }
}

export async function motionArchiveCase(equal, ids) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const { graph, frame, grows, pushed } = animatedDocument(ids);
  const expected = drawn(bindDocument("motion", graph).attach("reader", "read")
    .sampleMotion(frame.id, 0.5).layers, grows.id, pushed.id);
  const archive = await openArchive((await figFormat.writeDocument(graph)).data);
  try {
    const session = bindDocument("motion FIG", archive.graph);
    const view = session.attach("reader", "read");
    const named = name => [...archive.graph.getAllNodes()].find(node => node.name === name);
    const sample = view.sampleMotion(named("Stage").id, 0.5);
    equal(drawn(sample.layers, named("Grows").id, named("Pushed").id), expected);
    equal(sample.duration, 1);
    equal(view.snapshot().dirty, false);
  } finally {
    archive.close();
  }
  for (const deck of [false, true]) {
    const { graph } = notesDocument(ids, deck);
    const source = await openArchive((await figFormat.writeDocument(graph)).data);
    try {
      const session = bindDocument("notes archive", source.graph);
      const view = session.attach("writer");
      const { id } = view.presentationSlides().slides[0];
      const original = structuredClone(source.graph.getNode(id).slide);
      const notes = "Saved cue\n第二行";
      const apply = intent => {
        const result = view.apply(view.request(intent));
        equal(result.reason, undefined);
        return result;
      };
      equal(apply({ kind: "slideNotes", id, notes }).dirty, true);
      const saved = await openArchive((await source.save()).data);
      try {
        const reopened = bindDocument("reopened notes", saved.graph).attach("reader", "read");
        const [slide] = reopened.presentationSlides().slides;
        equal(slide.notes, notes);
        equal(saved.graph.getNode(slide.id).slide, { ...original, notes });
        equal(saved.graph.documentKind, source.graph.documentKind);
      } finally {
        saved.close();
      }
      equal(apply({ kind: "undo" }).dirty, false);
      equal(source.graph.getNode(id).slide, original);
      equal(view.presentationSlides().slides[0].notes, original.notes);
      if (deck) {
        const other = [...source.graph.getAllNodes()].find(node => node.name === "Other slide");
        equal(apply({ kind: "slideSkip", id, skipped: true }).dirty, true);
        equal(apply({ kind: "slideSkip", id: other.id, skipped: false }).dirty, true);
        const saved = await openArchive((await source.save()).data);
        try {
          const reopened = bindDocument("reopened skip", saved.graph).attach("reader", "read");
          equal(reopened.presentationSlides().slides.map(slide => slide.name), [other.name]);
          const nodes = [...saved.graph.getAllNodes()];
          equal(nodes.find(node => node.name === "Speaker").slide, { ...original, skipped: true });
          equal(nodes.find(node => node.name === other.name).slide, { ...other.slide, skipped: false });
        } finally {
          saved.close();
        }
      }
    } finally {
      source.close();
    }
  }
}

export async function motionVariantsArchiveCase(equal, ids) {
  const { openArchive } = await import("../../engine/archive.mjs");
  const graph = new SceneGraph(ids());
  const { frame } = addMotionVariants(graph);
  const archive = await openArchive((await figFormat.writeDocument(graph)).data);
  try {
    const archived = [...archive.graph.getAllNodes()].find(node => node.name === frame.name);
    const view = bindDocument("motion variants FIG", archive.graph).attach("reader", "read");
    const named = motionLayerReader(archive.graph, archived.id, time => view.sampleMotion(archived.id, time));
    const snapshot = view.snapshot();
    const stored = JSON.stringify([...archive.graph.getAllNodes()]);
    const saved = new Map(archive.graph.flattenTree(archived.id).map(({ node }) => [node.name, node]));
    for (const { node } of graph.flattenTree(frame.id)) {
      const reopened = saved.get(node.name);
      equal(reopened.motionPresets.map(preset => preset.kind), node.motionPresets.map(preset => preset.kind));
      node.motionPresets.forEach((preset, i) => {
        const actual = reopened.motionPresets[i];
        equal(actual.offset, preset.offset);
        for (const [key, value] of Object.entries(preset.settings))
          equal(key === "easing" ? actual.settings.easing.easing : actual.settings[key],
            key === "easing" ? value.easing : value);
      });
    }
    checkEasings(named, equal);
    checkPresets(named, equal);
    checkTrims(named, equal);
    for (const time of clocks) equal(view.sampleMotion(archived.id, time).time, time);
    equal(view.snapshot(), snapshot);
    equal(view.snapshot().dirty, false);
    equal(JSON.stringify([...archive.graph.getAllNodes()]), stored);
  } finally {
    archive.close();
  }
}
