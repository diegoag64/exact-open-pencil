import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { SceneGraph } from "@open-pencil/scene-graph";
import { createSlide, createSlideGrid, createSlideRow, defaultLayerAnimation, defaultSlideSettings,
  defaultSlideTransition, presentedSlides } from "@open-pencil/scene-graph/slides";

const folder = process.env.MOTION_CAPTURE;
const fig = (name, extension = "fig") => Bun.file(folder + "/" + name + "." + extension);

if (process.argv.includes("compare")) {
  async function savedGraph(name, extension = "fig") {
    const file = fig(name, extension);
    return (await figFormat.readDocument({ name: file.name, data: await file.arrayBuffer() })).graph;
  }
  async function savedLayers(name) {
    const graph = await savedGraph(name);
    const [page] = graph.getPages();
    return graph.flattenTree(page.id).map(({ node: { id, parentId, name, x, y, width, height,
      opacity, text, textAutoResize, keyframeTracks, motionPresets, timeline, animation } }) =>
      ({ id, parentId, name, x, y, width, height, opacity, text, textAutoResize, keyframeTracks, motionPresets, timeline, animation }));
  }
  assert.deepEqual(await savedLayers("after"), await savedLayers("before"));
  assert.deepEqual(await savedLayers("presentation-after"), await savedLayers("presentation-before"));
  assert.deepEqual(await savedLayers("builds-after"), await savedLayers("builds-before"));
  assert.deepEqual(await savedLayers("variants-after"), await savedLayers("variants-before"));
  console.log("PASS saved FIG layer geometry, text, opacity and motion are unchanged");
  async function savedDeck(name) {
    const graph = await savedGraph(name, "deck");
    const [page] = graph.getPages();
    return { kind: graph.documentKind, order: presentedSlides(graph, page.id).map(id => graph.getNode(id).name),
      layers: graph.flattenTree(page.id).map(({ node: { id, parentId, childIds, type, name, x, y, width, height,
        visible, opacity, fills, clipsContent, slide, timeline, animation, keyframeTracks,
        layoutMode, layoutWrap, layoutAlignSelf, itemSpacing, counterAxisSpacing } }) =>
        ({ id, parentId, childIds, type, name, x, y, width, height, visible, opacity,
          fills, clipsContent, slide, timeline, animation, keyframeTracks,
          layoutMode, layoutWrap, layoutAlignSelf, itemSpacing, counterAxisSpacing })) };
  }
  async function checkFirstSlide(first) {
    const originalLast = await savedDeck("last-slide");
    const empty = await savedDeck(first + "-empty");
    const originalGrid = originalLast.layers.find(node => node.type === "SLIDE_GRID");
    const emptyGrid = empty.layers.find(node => node.type === "SLIDE_GRID");
    assert.equal(emptyGrid.id, originalGrid.id);
    assert.deepEqual(emptyGrid.childIds, []);
    assert.deepEqual(empty.order, []);
    assert.deepEqual(await savedDeck(first + "-undo"), empty);
    assert.deepEqual(await savedDeck(first + "-restore"), originalLast);
    const addedFirst = await savedDeck(first);
    for (const suffix of ["-redo", "-resaved"])
      assert.deepEqual(await savedDeck(first + suffix), addedFirst);
    assert.equal(addedFirst.kind, "slides");
    assert.deepEqual(addedFirst.order, ["1"]);
    const newGrid = addedFirst.layers.find(node => node.type === "SLIDE_GRID");
    const newRow = addedFirst.layers.find(node => node.type === "SLIDE_ROW");
    const newSlide = addedFirst.layers.find(node => node.type === "SLIDE");
    assert.equal(newGrid.id, originalGrid.id);
    assert.deepEqual(newGrid.childIds, [newRow.id]);
    assert.equal(newRow.name, "Section");
    assert.deepEqual(newRow.childIds, [newSlide.id]);
    assert.ok(!originalLast.layers.some(node => node.id === newRow.id || node.id === newSlide.id));
    assert.deepEqual(newSlide.childIds, []);
    assert.deepEqual([newSlide.name, newSlide.width, newSlide.height, newSlide.clipsContent], ["1", 1920, 1080, true]);
    assert.deepEqual(newSlide.fills, [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 },
      opacity: 1, visible: true, blendMode: "NORMAL" }]);
    assert.deepEqual(newSlide.slide, defaultSlideSettings());
    console.log("PASS Core reopens", first, "with stable new IDs, default slide fields and exact last-slide restoration");
  }
  assert.deepEqual(await savedDeck("deck-before"), await savedDeck("deck"));
  assert.deepEqual(await savedDeck("deck-after"), await savedDeck("deck"));
  assert.deepEqual(await savedDeck("timed-deck-before"), await savedDeck("timed-deck"));
  assert.deepEqual(await savedDeck("timed-deck-after"), await savedDeck("timed-deck"));
  console.log("PASS saved DECK hierarchy, order, skip flags, paints, builds, timeline and transition are unchanged");
  for (const name of ["deck-filmstrip-fold", "deck-filmstrip-fold-webkit"])
    assert.deepEqual(await savedDeck(name), await savedDeck("deck"));
  console.log("PASS Core reopens copies saved with a folded section and finds the original DECK layers and presenter order");
  for (const name of ["deck-stage-view", "deck-stage-view-webkit"])
    assert.deepEqual(await savedDeck(name), await savedDeck("deck"));
  console.log("PASS Core reopens copies saved in Slide view with unchanged DECK layers and presenter order");
  const resizeBefore = await savedDeck("resize-slide");
  const resizeExpected = structuredClone(resizeBefore);
  const resizeTarget = resizeExpected.layers.find(node => node.type === "SLIDE" && node.name === "Blue");
  resizeTarget.width = 160;
  resizeTarget.height = 140;
  for (const node of resizeExpected.layers.filter(node => node.parentId === resizeTarget.id)) {
    node.x *= 0.8;
    node.y = node.y * 0.8 + 30;
    node.width *= 0.8;
    node.height *= 0.8;
  }
  const presetExpected = structuredClone(resizeExpected);
  const presetTarget = presetExpected.layers.find(node => node.id === resizeTarget.id);
  const factor = 1080 / presetTarget.width;
  const shift = (1080 - presetTarget.height * factor) / 2;
  presetTarget.width = presetTarget.height = 1080;
  for (const node of presetExpected.layers.filter(node => node.parentId === presetTarget.id)) {
    node.x *= factor;
    node.y = node.y * factor + shift;
    node.width *= factor;
    node.height *= factor;
  }
  for (const name of ["deck-resize", "deck-resize-webkit"]) {
    assert.deepEqual(await savedDeck(name + "-undo"), resizeBefore);
    for (const suffix of ["", "-redo", "-resaved"])
      assert.deepEqual(await savedDeck(name + suffix), resizeExpected);
    console.log("PASS Core reopens", name, "with only the picked slide and its scaled content changed");
    assert.deepEqual(await savedDeck(name + "-preset-undo"), resizeExpected);
    for (const suffix of ["-preset", "-preset-redo", "-preset-resaved"])
      assert.deepEqual(await savedDeck(name + suffix), presetExpected);
    console.log("PASS Core reopens", name, "with only the picked slide and its scaled content changed by the square preset");
  }
  const editedDeck = await savedDeck("deck");
  editedDeck.layers.find(layer => layer.type === "SLIDE" && layer.name === "Blue").slide.notes = "Edited speaker cue\n第二行";
  assert.deepEqual(await savedDeck("deck-notes"), editedDeck);
  console.log("PASS saving edited DECK notes changes only the target slide's notes");
  const skippedDeck = await savedDeck("deck");
  skippedDeck.layers.find(layer => layer.type === "SLIDE" && layer.name === "Blue").slide.skipped = true;
  skippedDeck.layers.find(layer => layer.type === "SLIDE" && layer.name === "Skipped").slide.skipped = false;
  skippedDeck.order = ["Skipped", "Green", "Red"];
  assert.deepEqual(await savedDeck("deck-skip"), skippedDeck);
  console.log("PASS saving DECK skip edits changes only the target flags and presented order");
  const reordered = await savedDeck("deck");
  const row = reordered.layers.find(layer => layer.type === "SLIDE_ROW");
  const [blue, skipped, green] = row.childIds;
  row.childIds = [green, blue, skipped];
  reordered.order = ["Green", "Blue", "Red"];
  // Compare by identity because a different sibling order also changes tree traversal.
  const reopened = await savedDeck("deck-order");
  for (const deck of [reordered, reopened]) deck.layers.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(reopened, reordered);
  console.log("PASS Core reopens the DECK with only the first row child order and presenter order changed");
  const moved = await savedDeck("deck");
  const [source, destination] = moved.layers.filter(layer => layer.type === "SLIDE_ROW");
  assert.equal(source.childIds.shift(), blue);
  destination.childIds.push(blue);
  moved.layers.find(layer => layer.id === blue).parentId = destination.id;
  moved.order = ["Green", "Red", "Blue"];
  moved.layers.sort((a, b) => a.id.localeCompare(b.id));
  for (const name of ["deck-rows", "deck-rows-webkit"]) {
    const copy = await savedDeck(name);
    copy.layers.sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(copy, moved);
    console.log("PASS Core reopens", name, "with only Blue's parent, both sibling lists and presenter order changed");
    const collision = structuredClone(moved);
    const layer = id => collision.layers.find(node => node.id === id);
    layer(source.id).childIds = [skipped];
    layer(destination.id).childIds.push(green);
    layer(green).parentId = destination.id;
    layer(green).x = layer(blue).x + layer(blue).width;
    collision.order = ["Red", "Blue", "Green"];
    const saved = await savedDeck(name + "-collision");
    saved.layers.sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(saved, collision);
    console.log("PASS Core reopens", name, "with Green clear of Red and Blue");

    const compact = await savedDeck("single-slide-row");
    assert.deepEqual(await savedDeck(name + "-restored"), compact);
    const grid = compact.layers.find(node => node.type === "SLIDE_GRID");
    const [single, remaining] = compact.layers.filter(node => node.type === "SLIDE_ROW");
    const [moving] = single.childIds;
    const slide = compact.layers.find(node => node.id === moving);
    grid.childIds = [remaining.id];
    remaining.childIds.push(moving);
    slide.parentId = remaining.id;
    slide.x = 720;
    compact.layers = compact.layers.filter(node => node.id !== single.id);
    compact.order = ["Green", "Red", "Blue"];
    const collapsed = await savedDeck(name + "-collapsed");
    for (const deck of [compact, collapsed]) deck.layers.sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(collapsed, compact);
    console.log("PASS Core reopens", name, "with the original row after Undo and only the surviving row after Redo");
    for (const side of ["before", "after"]) {
      const copy = name + "-beside-" + side;
      assert.deepEqual(await savedDeck(copy + "-undo"), await savedDeck("single-slide-row"));
      // As for the append above, Blue clears the collision at x=720.
      // Only the child list and presenter order differ from that result.
      const expected = structuredClone(compact);
      const row = expected.layers.find(node => node.id === remaining.id);
      assert.equal(row.childIds.pop(), moving);
      row.childIds.splice(side === "before" ? 0 : 2, 0, moving);
      expected.order = side === "before" ? ["Blue", "Green", "Red"] : ["Green", "Blue", "Red"];
      for (const suffix of ["", "-redo", "-resaved"]) {
        const actual = await savedDeck(copy + suffix);
        actual.layers.sort((a, b) => a.id.localeCompare(b.id));
        assert.deepEqual(actual, expected);
      }
      console.log("PASS Core reopens", copy, "placement, geometry, Undo, Redo and second save");
    }

    const original = await savedDeck("new-row");
    const blank = name + "-blank";
    assert.deepEqual(await savedDeck(blank + "-undo"), original);
    const added = await savedDeck(blank);
    assert.deepEqual(await savedDeck(blank + "-redo"), added);
    assert.deepEqual(await savedDeck(blank + "-resaved"), added);
    const expected = structuredClone(original);
    const newSlide = added.layers.find(node => node.name === "2");
    assert.ok(newSlide && !expected.layers.some(node => node.id === newSlide.id));
    const anchor = expected.layers.find(node => node.name === "Skipped");
    const parent = expected.layers.find(node => node.id === anchor.parentId);
    parent.childIds.splice(2, 0, newSlide.id);
    expected.layers.splice(expected.layers.indexOf(anchor) + 1, 0, {
      ...anchor, id: newSlide.id, name: "2", x: 720, slide: defaultSlideSettings(),
      fills: [{ ...anchor.fills[0], color: { r: 1, g: 1, b: 1, a: 1 } }],
    });
    expected.order = ["Blue", "2", "Green", "Red"];
    assert.deepEqual(added, expected);
    console.log("PASS Core reopens", blank, "with one new white slide, blank settings and stable identity");
    const duplicated = name + "-duplicate";
    assert.deepEqual(await savedDeck(duplicated + "-undo"), original);
    const copied = await savedDeck(duplicated);
    assert.deepEqual(await savedDeck(duplicated + "-redo"), copied);
    const expectedCopy = structuredClone(original);
    const originalIds = new Set(original.layers.map(node => node.id));
    const copies = copied.layers.filter(node => !originalIds.has(node.id));
    assert.equal(copies.length, 3);
    assert.equal(new Set(copies.map(node => node.id)).size, copies.length);
    const sourceSlide = expectedCopy.layers.find(node => node.name === "Blue");
    const sourceIndex = expectedCopy.layers.indexOf(sourceSlide);
    const row = expectedCopy.layers.find(node => node.id === sourceSlide.parentId);
    row.childIds.splice(1, 0, copies[0].id);
    expectedCopy.layers.splice(sourceIndex + 3, 0, {
      ...sourceSlide, id: copies[0].id, x: 720, childIds: copies.slice(1).map(node => node.id),
    }, ...expectedCopy.layers.slice(sourceIndex + 1, sourceIndex + 3).map((node, index) =>
      ({ ...node, id: copies[index + 1].id, parentId: copies[0].id })));
    expectedCopy.order = ["Blue", "Blue", "Green", "Red"];
    assert.deepEqual(copied, expectedCopy);
    expectedCopy.layers[sourceIndex + 3].slide = { ...sourceSlide.slide, notes: "Copy-only cue" };
    assert.deepEqual(await savedDeck(duplicated + "-resaved"), expectedCopy);
    console.log("PASS Core reopens", duplicated, "with independent IDs, builds, motion and edited notes");
    const deleted = name + "-delete";
    const restored = await savedDeck("delete-slide");
    assert.deepEqual(await savedDeck(deleted + "-undo"), restored);
    const deletedGrid = restored.layers.find(node => node.type === "SLIDE_GRID");
    const deletedRow = deletedGrid.childIds.at(-1);
    const removed = new Set([deletedRow]);
    restored.layers = restored.layers.filter(node => {
      if (removed.has(node.parentId)) removed.add(node.id);
      return !removed.has(node.id);
    });
    deletedGrid.childIds.pop();
    restored.order = ["Green", "Red"];
    for (const suffix of ["", "-redo", "-resaved"])
      assert.deepEqual(await savedDeck(deleted + suffix), restored);
    console.log("PASS Core reopens", deleted, "with only the picked slide tree and emptied row removed");
    await checkFirstSlide(name + "-first");
    assert.deepEqual(await savedDeck(name + "-undo"), original);
    const sectioned = await savedDeck(name + "-new");
    assert.deepEqual(await savedDeck(name + "-redo"), sectioned);
    assert.deepEqual(await savedDeck(name + "-resaved"), sectioned);
    const section = sectioned.layers.find(node => node.type === "SLIDE_ROW" && node.name === "Section");
    assert.ok(section && !original.layers.some(node => node.id === section.id));
    const holder = original.layers.find(node => node.type === "SLIDE_GRID");
    const opening = original.layers.find(node => node.id === holder.childIds[0]);
    const movingId = opening.childIds.shift();
    const blueSlide = original.layers.find(node => node.id === movingId);
    holder.childIds.push(section.id);
    holder.height = 350;
    original.layers.push({ ...opening, id: section.id, name: "Section", childIds: [blueSlide.id],
      x: 0, y: 250, width: 940, height: 100, layoutMode: "HORIZONTAL", layoutWrap: "WRAP",
      layoutAlignSelf: "STRETCH", itemSpacing: 240, counterAxisSpacing: 240 });
    Object.assign(blueSlide, { parentId: section.id, x: 0, y: 0 });
    original.order = ["Green", "Red", "Blue"];
    for (const deck of [original, sectioned]) deck.layers.sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(sectioned, original);
    console.log("PASS Core reopens", name, "new row layout and identity through Undo, Redo and a second save");

    const inserted = await savedDeck(name + "-insert");
    assert.deepEqual(await savedDeck(name + "-insert-undo"), await savedDeck("new-row"));
    assert.deepEqual(await savedDeck(name + "-insert-redo"), inserted);
    assert.deepEqual(await savedDeck(name + "-insert-resaved"), inserted);
    // Same slide and section defaults as append. The 30-unit gap leaves
    // 70 units to make up by moving Closing down.
    const middle = inserted.layers.find(node => node.type === "SLIDE_ROW" && node.name === "Section");
    assert.ok(middle && !original.layers.some(node => node.id !== section.id && node.id === middle.id));
    const closing = original.layers.find(node => node.id === holder.childIds[1]);
    holder.childIds = [opening.id, middle.id, closing.id];
    holder.height = 320;
    closing.y = 220;
    Object.assign(original.layers.find(node => node.id === section.id), { id: middle.id, y: 120 });
    blueSlide.parentId = middle.id;
    original.order = ["Green", "Blue", "Red"];
    for (const deck of [original, inserted]) deck.layers.sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(inserted, original);
    console.log("PASS Core reopens", name, "inserted section ID, layout, order, Undo, Redo and second save");

    const wrapped = await savedDeck(name + "-wrapped");
    const sectionRows = wrapped.layers.filter(node => node.type === "SLIDE_ROW");
    assert.deepEqual(wrapped.order, ["Green", "Blue", "3", "4", "Red"]);
    assert.deepEqual(sectionRows.map(row => [row.y, row.height]), [[20, 100], [120, 440], [560, 100]]);
    assert.equal(wrapped.layers.find(node => node.name === "4").y, 340);
    assert.equal(wrapped.layers.find(node => node.type === "SLIDE_GRID").height, 660);
    console.log("PASS Core reopens", name, "with Closing below the wrapped blank slide");

    const fitted = await savedDeck(name + "-fitted");
    const rows = fitted.layers.filter(node => node.type === "SLIDE_ROW");
    assert.deepEqual(rows.map(row => [row.name, row.y]), [["Closing", 20], ["Section", 250]]);
    assert.equal(fitted.layers.find(node => node.type === "SLIDE_GRID").height, 350);
  }
} else {
  const solid = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
  const track = (from, to) => ({
    operation: "SET",
    keyframes: [from, to].map((value, time) => ({
      time, value: { type: "FLOAT", value }, easing: { easing: "LINEAR" },
    })),
  });
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {
    name: "Motion stage", width: 480, height: 120, layoutMode: "HORIZONTAL",
    primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED", fills: [solid(1, 1, 1)],
    timeline: { duration: 1, autoplay: false, loop: false, muted: false },
  });
  graph.createNode("RECTANGLE", frame.id, {
    name: "Animated", width: 100, height: 40, fills: [solid(0, 0, 1)],
    keyframeTracks: { width: track(100, 200), opacity: track(0, 1), "motion/translationY": track(0, 40) },
  });
  graph.createNode("RECTANGLE", frame.id, { name: "Pushed", width: 50, height: 40, fills: [solid(1, 0, 0)] });
  graph.createNode("TEXT", frame.id, {
    name: "Wrapping label", text: "One two three", fontFamily: "Inter", fontSize: 20,
    width: 55, height: 72, textAutoResize: "HEIGHT", fills: [solid(0, 0, 0)],
    keyframeTracks: { width: track(55, 165) },
  });
  graph.addPage("Another page");
  computeAllLayouts(graph);
  await Bun.write(fig("motion"), (await figFormat.writeDocument(graph)).data);
  graph.updateNode(frame.id, {
    name: "Loop stage", timeline: { ...frame.timeline, autoplay: true, loop: true },
  });
  await Bun.write(fig("motion-loop"), (await figFormat.writeDocument(graph)).data);
  graph.updateNode(frame.id, {
    name: "Motion stage", timeline: { ...frame.timeline, autoplay: false, loop: false },
  });
  graph.createNode("FRAME", page.id, {
    name: "Distant slide", x: 6000, width: 160, height: 80, fills: [solid(0, 1, 0)],
  });
  await Bun.write(fig("presentation"), (await figFormat.writeDocument(graph)).data);
  const builds = new SceneGraph();
  const [buildPage] = builds.getPages();
  const slide = builds.createNode("SLIDE", buildPage.id, { width: 260, height: 110, fills: [solid(1, 1, 1)] });
  for (const [order, x, color, trigger] of [
    [0, 20, solid(1, 0, 0), "AFTER_PREVIOUS"],
    [1, 80, solid(0, 0, 1), "ON_CLICK"],
    [2, 140, solid(0, 0, 0), "ON_CLICK"],
  ]) builds.createNode("RECTANGLE", slide.id, {
    x, y: 25, width: 42, height: 60, fills: [color],
    animation: { ...defaultLayerAnimation(order), trigger, style: "FADE", duration: 1, easing: { easing: "LINEAR" } },
  });
  builds.createNode("FRAME", buildPage.id, { x: 6000, width: 160, height: 80, fills: [solid(0, 1, 0)] });
  await Bun.write(fig("builds"), (await figFormat.writeDocument(builds)).data);
  const deck = new SceneGraph();
  deck.documentKind = "slides";
  const [deckPage] = deck.getPages();
  const grid = deck.createNode("SLIDE_GRID", deckPage.id, { x: 170, y: 100, width: 10000, height: 700 });
  const row = deck.createNode("SLIDE_ROW", grid.id, { y: 420, width: 10000, height: 100 });
  const otherRow = deck.createNode("SLIDE_ROW", grid.id, { y: 30, width: 250, height: 100 });
  const addSlide = (parent, name, x, color, skipped = false, notes = "") => deck.createNode("SLIDE", parent.id, {
    name, x, width: 200, height: 100, clipsContent: true, fills: [color],
    slide: { ...defaultSlideSettings(), skipped, notes },
  });
  const first = addSlide(row, "Blue", 9000, solid(0, 0, 1));
  addSlide(row, "Skipped", 270, solid(1, 0, 1), true);
  const green = addSlide(row, "Green", 20, solid(0, 1, 0), false, "Green cue");
  const red = addSlide(otherRow, "Red", 40, solid(1, 0, 0));
  const transition = { ...defaultSlideTransition(), style: "PUSH_FROM_RIGHT", duration: 1,
    easing: { easing: "LINEAR", bezier: { x1: 0, y1: 0, x2: 1, y2: 1 } } };
  deck.updateNode(first.id, {
    slide: { ...defaultSlideSettings(), transition, notes: "Blue cue\nSecond line" },
    timeline: { duration: 1, autoplay: false, loop: false, muted: false },
  });
  deck.createNode("RECTANGLE", first.id, { name: "Build", x: 10, y: 25, width: 30, height: 50,
    fills: [solid(1, 1, 1)], animation: { ...defaultLayerAnimation(0), trigger: "AFTER_PREVIOUS",
      style: "FADE", duration: 1, easing: { easing: "LINEAR" } } });
  deck.createNode("RECTANGLE", first.id, { name: "Motion", x: 150, y: 25, width: 30, height: 50,
    fills: [solid(1, 1, 1)], keyframeTracks: { opacity: track(0, 1) } });
  const deckFile = await figFormat.writeDocument(deck);
  const reopened = await figFormat.readDocument({ name: "deck.deck", data: deckFile.data });
  const orderGraph = reopened.graph;
  const reopenedSlides = presentedSlides(orderGraph, orderGraph.getPages()[0].id).map(id => orderGraph.getNode(id));
  assert.deepEqual(reopenedSlides.map(slide => slide.name), ["Blue", "Green", "Red"]);
  assert.deepEqual(reopenedSlides[0].slide.transition, transition);
  assert.deepEqual(reopenedSlides.map(slide => slide.slide.notes), ["Blue cue\nSecond line", "Green cue", ""]);
  await Bun.write(fig("deck", "deck"), deckFile.data);
  // A visible manual grid. Blue will collide with Green when its row disappears.
  const [single, remaining] = orderGraph.getChildren(orderGraph.getNode(reopenedSlides[0].parentId).parentId);
  const [blueId, skippedId, greenId] = single.childIds;
  orderGraph.updateNode(single.parentId, { width: 940, height: 270 });
  orderGraph.updateNode(single.id, { name: "Opening", y: 20, width: 940 });
  orderGraph.updateNode(remaining.id, { name: "Closing", y: 150, width: 940 });
  orderGraph.updateNode(blueId, { x: 20 });
  orderGraph.updateNode(remaining.childIds[0], { x: 520 });
  orderGraph.updateNode(greenId, { x: 520 });
  await Bun.write(fig("resize-slide", "deck"), (await figFormat.writeDocument(orderGraph)).data);
  await Bun.write(fig("new-row", "deck"), (await figFormat.writeDocument(orderGraph)).data);
  orderGraph.updateNode(remaining.id, { y: 8050 });
  await Bun.write(fig("tall-deck", "deck"), (await figFormat.writeDocument(orderGraph)).data);
  orderGraph.updateNode(remaining.id, { y: 150 });
  orderGraph.updateNode(greenId, { x: 20 });
  orderGraph.insertChildAt(greenId, remaining.id, 0);
  orderGraph.insertChildAt(skippedId, remaining.id, 1);
  await Bun.write(fig("single-slide-row", "deck"), (await figFormat.writeDocument(orderGraph)).data);
  orderGraph.insertChildAt(remaining.id, single.parentId, 0);
  await Bun.write(fig("delete-slide", "deck"), (await figFormat.writeDocument(orderGraph)).data);
  const one = new SceneGraph();
  one.documentKind = "slides";
  const gridOfOne = createSlideGrid(one, one.getPages()[0].id);
  const last = createSlide(one, createSlideRow(one, gridOfOne.id).id);
  one.updateNode(last.id, { name: "Last slide", width: 320, height: 180, fills: [solid(0, 0, 1)],
    slide: { ...defaultSlideSettings(), notes: "Last cue" } });
  computeAllLayouts(one);
  await Bun.write(fig("last-slide", "deck"), (await figFormat.writeDocument(one)).data);
  one.updateNode(last.id, { slide: { ...last.slide, skipped: true } });
  await Bun.write(fig("last-slide-skipped", "deck"), (await figFormat.writeDocument(one)).data);
  orderGraph.insertChildAt(single.id, remaining.parentId, 0);
  // The lowest row is first in presenter order and disappears when Blue leaves.
  orderGraph.updateNode(single.id, { y: 8050 });
  orderGraph.updateNode(remaining.id, { y: 20, height: 230 });
  await Bun.write(fig("low-source", "deck"), (await figFormat.writeDocument(orderGraph)).data);
  const afterDelay = (settings, delay) => ({ ...settings, timing: { type: "AFTER_DELAY", delay } });
  deck.updateNode(first.id, { slide: { ...first.slide, transition: afterDelay(transition, 2) } });
  for (const slide of [green, red])
    deck.updateNode(slide.id, { slide: { ...slide.slide,
      transition: afterDelay({ ...defaultSlideTransition(), style: "NONE" }, 0.5) } });
  deck.createNode("RECTANGLE", first.id, { name: "Click build", x: 60, y: 25, width: 30, height: 50,
    fills: [solid(1, 1, 1)], animation: { ...defaultLayerAnimation(1), trigger: "ON_CLICK",
      style: "FADE", duration: 1, easing: { easing: "LINEAR" } } });
  await Bun.write(fig("timed-deck", "deck"), (await figFormat.writeDocument(deck)).data);
  // Moving Blue past Red would expand the visible grid beyond 8192 pixels.
  deck.updateNode(grid.id, { width: 8180 });
  deck.updateNode(row.id, { width: 8180 });
  deck.updateNode(otherRow.id, { width: 8180 });
  deck.updateNode(first.id, { x: 7980 });
  deck.updateNode(red.id, { x: 7980 });
  deck.updateNode(green.id, { x: 0 });
  await Bun.write(fig("wide-deck", "deck"), (await figFormat.writeDocument(deck)).data);
  const { addMotionVariants } = await import(process.env.MOTION_VARIANTS_FIXTURE);
  const variants = new SceneGraph();
  const { frame: variantsFrame } = addMotionVariants(variants);
  variants.updateNode(variantsFrame.id, { timeline: { ...variantsFrame.timeline, autoplay: false } });
  await Bun.write(fig("variants"), (await figFormat.writeDocument(variants)).data);
}
