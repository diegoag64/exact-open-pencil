import { figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { createSlidePlayer } from "@open-pencil/core/present";
import { SceneGraph } from "@open-pencil/scene-graph";
import { bindDocument } from "../../engine/session.mjs";
import { addMotionVariants, checkEasings, checkPresets, checkTrims, clocks, motionLayerReader } from "./motion-variants-fixture.mjs";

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

function presentationDocument(ids) {
  const { graph, page, frame } = animatedDocument(ids);
  graph.createNode("FRAME", page.id, { name: "Skipped", skipped: true });
  graph.createNode("FRAME", frame.id, { name: "Nested" });
  graph.createNode("RECTANGLE", page.id, { name: "Not a slide" });
  graph.createNode("FRAME", page.id, { name: "Hidden", visible: false });
  const last = graph.createNode("FRAME", page.id, {
    name: "Last", timeline: { duration: 2, autoplay: false, loop: true, muted: false },
  });
  return { graph, page, frame, last };
}

export function motionCases(test, equal, ids, send) {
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
