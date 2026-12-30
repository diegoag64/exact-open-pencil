import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as presentation from "../../engine/presentation.mjs";

const { createPresentationSession, presentationSlides } = presentation;

const negative = process.argv[2];
const nodes = {
  page: { childIds: ["intro", "skipped", "shape", "last", "alsoSkipped", "hidden"] },
  intro: { id: "intro", name: "Intro", type: "FRAME", childIds: ["nested"],
    timeline: { duration: 2, autoplay: false, loop: false } },
  skipped: { id: "skipped", name: "Skipped", type: "SLIDE", skipped: true },
  shape: { id: "shape", name: "Shape", type: "RECTANGLE" },
  last: { id: "last", name: "Last", type: "SLIDE", timeline: { duration: 4 } },
  alsoSkipped: { id: "alsoSkipped", type: "FRAME", slideSkipped: true },
  hidden: { id: "hidden", type: "FRAME", visible: false },
  nested: { id: "nested", type: "FRAME" },
};
const graph = { nodes, getNode: id => nodes[id] };
const before = JSON.stringify(graph);
const deckNodes = {
  page: { childIds: ["loose", "grid", "otherGrid"] },
  loose: { id: "loose", type: "FRAME" },
  grid: { id: "grid", type: "SLIDE_GRID", childIds: ["rowTwo", "loose", "rowOne"] },
  otherGrid: { id: "otherGrid", type: "SLIDE_GRID", childIds: ["ignoredRow"] },
  ignoredRow: { id: "ignoredRow", type: "SLIDE_ROW", childIds: ["ignored"] },
  ignored: { id: "ignored", type: "SLIDE" },
  rowTwo: { id: "rowTwo", type: "SLIDE_ROW", childIds: ["right", "skipped", "loose", "left"] },
  rowOne: { id: "rowOne", type: "SLIDE_ROW", childIds: ["earlier"] },
  right: { id: "right", type: "SLIDE", parentId: "rowTwo", x: 300, y: 200 },
  skipped: { id: "skipped", type: "SLIDE", parentId: "rowTwo", width: 320, height: 240, slide: { skipped: true } },
  left: { id: "left", type: "SLIDE", parentId: "rowTwo", x: 10, y: 200 },
  earlier: { id: "earlier", type: "SLIDE", parentId: "rowOne", x: 0, y: 0, visible: false },
};
const deck = { documentKind: "slides", getNode: id => deckNodes[id] };
const deckBefore = JSON.stringify(deckNodes);
let projectDeck = presentationSlides;
if (negative === "--negative-control=deck-order") {
  const source = await readFile(new URL("../../engine/presentation.mjs", import.meta.url), "utf8");
  const sorted = source.replace("return slides.map", "return slides.toSorted((a, b) => a.x - b.x).map");
  assert.notEqual(sorted, source, "deck order negative control must change the projection");
  ({ presentationSlides: projectDeck } = await import("data:text/javascript," + encodeURIComponent(sorted)));
}
const projectedDeck = projectDeck(deck, "page");
assert.deepEqual(projectedDeck.map(({ id }) => id), ["right", "left", "earlier"],
  "deck order follows rows and slides, omitting skipped slides");
assert.deepEqual(projectedDeck.map(({ slideNumber }) => slideNumber), [1, 2, 3]);
const deckPlayer = createPresentationSession(deck, "page");
assert.equal(deckPlayer.start().slide.id, "right");
assert.equal(deckPlayer.next().slide.id, "left");
assert.equal(deckPlayer.next().slide.id, "earlier");
assert.equal(deckPlayer.prev().slide.id, "left");
deckPlayer.close();
assert.deepEqual(presentationSlides({ getNode: id => id === "grid" ? { ...deckNodes.grid, childIds: [] } : deckNodes[id] },
  "page"), [], "an empty deck does not fall back to loose frames");
assert.equal(JSON.stringify(deckNodes), deckBefore, "presenting a deck does not mutate its graph");
console.log("PASS deck order, skipped slides, empty deck and graph non-mutation");
let { deckSlideEditorRows, deckSlideTarget } = presentation;
assert.equal(typeof deckSlideEditorRows, "function", "DECK inspector needs an editor projection including skipped slides");
if (negative === "--negative-control=skip-target") {
  const source = await readFile(new URL("../../engine/presentation.mjs", import.meta.url), "utf8");
  const broken = source.replace('if (graph.documentKind !== "slides") return null;',
    'if (graph.documentKind !== "slides") return graph.getNode(id);');
  assert.notEqual(broken, source);
  ({ deckSlideTarget } = await import("data:text/javascript," + encodeURIComponent(broken)));
}
assert.deepEqual(deckSlideEditorRows(deck, "page").map(({ id, skipped }) => [id, skipped]),
  [["right", false], ["skipped", true], ["left", false], ["earlier", false]]);
assert.deepEqual(deckSlideEditorRows(deck, "page").map(({ rowId }) => rowId),
  ["rowTwo", "rowTwo", "rowTwo", "rowOne"], "filmstrip section identity comes from its graph row");
const picked = graph => deckSlideEditorRows(graph, "page").find(row => row.id === "skipped");
assert.deepEqual([picked(deck).width, picked(deck).height, picked(deck).canResize], [320, 240, true]);
for (const id of ["skipped", "rowTwo", "grid"]) {
  assert.equal(picked({ ...deck, getNode: key => key === id ? { ...deckNodes[key], locked: true } : deckNodes[key] }).canResize, false);
}
assert.ok(!deckSlideEditorRows(deck, "page", id => id !== "skipped").some(row => row.id === "skipped"));
console.log("PASS skipped slide keeps its resize dimensions and edit eligibility follows its locks and capability");
assert.deepEqual(deckSlideEditorRows(deck, "page").map(({ earlierId, laterId }) => [earlierId, laterId]),
  [[null, "skipped"], ["right", "left"], ["skipped", null], [null, null]],
  "moves include skipped slides and stop at row boundaries");
assert.deepEqual(deckSlideEditorRows(deck, "page").map(({ rowNumber, previousRowEndId, nextRowEndId }) =>
  [rowNumber, previousRowEndId, nextRowEndId]),
  [[1, null, "earlier"], [1, null, "earlier"], [1, null, "earlier"], [2, "left", null]],
  "even a lone slide can move to the adjacent row's last slide");
assert.equal(deckSlideEditorRows(deck, "page", id => id !== "earlier")[0].nextRowEndId, null);
assert.deepEqual(deckSlideEditorRows(deck, "page").map(entry => entry.canMoveToNewRow),
  [true, true, true, false], "a slide already alone in the final row cannot be moved to a new final row");
assert.deepEqual(presentation.deckRowTargets(deck, "page").map(row => [row.id, row.rowNumber]),
  [["rowTwo", 1], ["rowOne", 2]], "the section picker follows the first grid's sibling order");
assert.deepEqual(presentation.deckRowTargets(deck, "page", id => id !== "rowTwo").map(row => row.id), ["rowOne"]);
console.log("PASS adjacent row targets include skipped slides and respect protected and single-slide rows");
assert.deepEqual(deckSlideEditorRows(deck, "missing"), []);
assert.deepEqual(deckSlideEditorRows({ ...deck, documentKind: "design" }, "page"), []);
const targetNodes = {
  ...deckNodes,
  right: { ...deckNodes.right, parentId: "rowTwo" },
  rowTwo: { ...deckNodes.rowTwo, parentId: "grid" },
  grid: { ...deckNodes.grid, parentId: "page" },
  ignored: { ...deckNodes.ignored, parentId: "ignoredRow" },
  ignoredRow: { ...deckNodes.ignoredRow, parentId: "otherGrid" },
  otherGrid: { ...deckNodes.otherGrid, parentId: "page" },
};
const targetDeck = { ...deck, getNode: id => targetNodes[id] };
assert.equal(deckSlideTarget(targetDeck, "page", "right"), targetNodes.right);
assert.equal(deckSlideTarget(targetDeck, "page", "ignored"), null);
assert.equal(deckSlideTarget(targetDeck, "missing", "right"), null);
assert.equal(deckSlideTarget({ ...targetDeck, documentKind: "design" }, "page", "right"), null,
  "a non-DECK slide cannot be a skip edit target");
console.log("PASS DECK editor order includes skipped slides and skip targets are limited to the active deck");
const expected = [
  { id: "intro", name: "Intro", index: 0, slideNumber: 1, duration: 2, autoplay: false, loop: false },
  { id: "last", name: "Last", index: 1, slideNumber: 2, duration: 4, autoplay: true, loop: true },
];
const slides = presentationSlides(graph, "page");
const expectedOrder = negative === "--negative-control=skip" ? ["intro", "skipped", "last"] : ["intro", "last"];
assert.deepEqual(slides.map(slide => slide.id), expectedOrder, "ordered slides exclude skipped slides");
assert.deepEqual(slides, expected);
const fallback = { getChildren: id => nodes[id].childIds.map(child => nodes[child]) };
assert.deepEqual(presentationSlides(fallback, "page"), expected);
assert.deepEqual(presentationSlides(graph, "page", { timeline: node => ({ duration: node.id === "intro" ? -1 : Infinity }) }),
  expected.map(slide => ({ ...slide, duration: 0, autoplay: true, loop: true })));
assert.deepEqual(presentationSlides(graph, "page", { timeline: () => undefined }),
  expected.map(slide => ({ ...slide, duration: 0, autoplay: true, loop: true })));
slides[0].name = "Changed";
assert.deepEqual(presentationSlides(graph, "page"), expected);
console.log("PASS ordered slides, skip/visibility filters, timeline defaults and cloned records");

let createWithNotes = createPresentationSession;
let projectWithNotes = presentationSlides;
if (negative === "--negative-control=notes") {
  const source = await readFile(new URL("../../engine/presentation.mjs", import.meta.url), "utf8");
  const withoutNotes = source.replace("...(notes && { notes })", "");
  assert.notEqual(withoutNotes, source, "notes negative control must change the projection");
  ({ createPresentationSession: createWithNotes, presentationSlides: projectWithNotes } =
    await import("data:text/javascript," + encodeURIComponent(withoutNotes)));
}
const notedDeckNodes = {
  ...deckNodes,
  right: { ...deckNodes.right, slide: { notes: "Opening\nSpeaker cue" }, notes: "Not the DECK notes" },
  left: { ...deckNodes.left, slide: { notes: "" }, notes: "Do not replace empty DECK notes" },
};
const notedDeck = { getNode: id => notedDeckNodes[id] };
const notedDeckBefore = structuredClone(notedDeckNodes);
const [opening, emptyNotes, absentNotes] = projectWithNotes(notedDeck, "page", { deckOnly: true });
assert.equal(opening.notes, "Opening\nSpeaker cue", "DECK speaker notes must be projected");
assert(!Object.hasOwn(emptyNotes, "notes"), "empty notes must be omitted");
assert(!Object.hasOwn(absentNotes, "notes"), "absent notes must be omitted");
const noteNodes = {
  ...nodes,
  intro: { ...nodes.intro, notes: "Top-level cue" },
  last: { ...nodes.last, notes: { text: "Not a string" } },
};
const [topLevel, invalid] = projectWithNotes({ getNode: id => noteNodes[id] }, "page");
assert.equal(topLevel.notes, "Top-level cue", "top-level speaker notes must be projected");
assert(!Object.hasOwn(invalid, "notes"), "non-string notes must be omitted");
const notedPlayer = createWithNotes(notedDeck, "page");
notedPlayer.slides()[0].notes = "Changed";
const notedState = notedPlayer.start();
assert.equal(notedState.slide.notes, opening.notes);
notedState.slide.notes = "Changed";
assert.equal(notedPlayer.state().slide.notes, opening.notes);
assert(!Object.hasOwn(notedPlayer.next().slide, "notes"));
assert.equal(notedPlayer.close().slide, null);
assert.deepEqual(notedDeckNodes, notedDeckBefore);
console.log("PASS DECK and top-level speaker notes, omitted empty or invalid values and cloned session records");

let notesTarget = presentation.slideNotesTarget;
if (negative === "--negative-control=notes-target") {
  const source = await readFile(new URL("../../engine/presentation.mjs", import.meta.url), "utf8");
  const broken = source.replace('if (node?.type !== "SLIDE") return null;', "if (!node) return null;");
  assert.notEqual(broken, source, "notes target negative control must remove the node type guard");
  ({ slideNotesTarget: notesTarget } = await import("data:text/javascript," + encodeURIComponent(broken)));
}
const editableNodes = {
  page: { id: "page", type: "CANVAS" },
  grid: { id: "grid", type: "SLIDE_GRID", parentId: "page" },
  row: { id: "row", type: "SLIDE_ROW", parentId: "grid" },
  nested: { id: "nested", type: "SLIDE", parentId: "row" },
  top: { id: "top", type: "SLIDE", parentId: "page" },
  frame: { id: "frame", type: "FRAME", parentId: "page" },
  invalid: { id: "invalid", type: "SLIDE", parentId: "frame" },
};
const editableGraph = { getNode: id => editableNodes[id] };
assert.equal(typeof notesTarget, "function", "speaker notes edits must validate slide ancestry");
assert.equal(notesTarget(editableGraph, "page", "nested"), editableNodes.nested);
assert.equal(notesTarget(editableGraph, "page", "top"), editableNodes.top);
assert.equal(notesTarget(editableGraph, "page", "frame"), null, "a non-slide cannot be a speaker notes edit target");
assert.equal(notesTarget(editableGraph, "page", "invalid"), null);
assert.equal(notesTarget(editableGraph, "other", "nested"), null);
assert.equal(notesTarget(editableGraph, "page", "missing"), null);
console.log("PASS speaker notes edit targets: nested DECK and top-level slides only on the active page");

let create = createPresentationSession;
if (negative === "--negative-control=clamp") {
  const source = await readFile(new URL("../../engine/presentation.mjs", import.meta.url), "utf8");
  const unclamped = source.replace("Math.min(Math.max(0, clock), slide.duration)", "clock");
  assert.notEqual(unclamped, source, "clamp negative control must change the controller");
  ({ createPresentationSession: create } = await import("data:text/javascript," + encodeURIComponent(unclamped)));
}

const sample = (id, time) => ({ id, time, alpha: time / nodes[id].timeline.duration });
const controller = create(graph, "page", { sample });
const inactive = { active: false, slideIndex: 0, slideNumber: 0, slideCount: 2, time: 0, slide: null };
assert.deepEqual(controller.state(), inactive);
assert.deepEqual(controller.slides(), expected);
controller.slides()[0].name = "Changed";
assert.deepEqual(controller.slides(), expected);
function check(state, index, time = 0) {
  const { sample: _, ...current } = state;
  assert.deepEqual(current, { active: true, slideIndex: index, slideNumber: index + 1, slideCount: 2,
    time, slide: expected[index] });
}
check(controller.start(-9), 0);
check(controller.start(99), 1);
check(controller.prev(), 0);
check(controller.prev(), 0);
check(controller.goTo(1.9), 1);
check(controller.goTo(-9), 0);
for (const { id, index, duration } of expected) {
  check(controller.goTo(index), index);
  for (const [clock, at] of [[0, 0], [duration / 2, duration / 2], [duration, duration], [-5, 0], [99, duration]]) {
    const result = controller.seek(clock);
    assert.deepEqual(result.sample, sample(id, at), "sampler receives the clamped clock for " + id + " at " + clock);
    check(result, index, at);
  }
  check(controller.next(), Math.min(index + 1, expected.length - 1));
}
controller.state().slide.name = "Changed";
check(controller.state(), 1);
assert.deepEqual(controller.close(), inactive);
check(controller.start(), 0);
assert.deepEqual(controller.close(), inactive);
assert.equal(JSON.stringify(graph), before, "navigation must not mutate the graph");
console.log("PASS fixed-clock sampling, clamped navigation, close/restart and graph non-mutation");

const empty = create(graph, "missing");
assert.deepEqual(empty.slides(), []);
assert.deepEqual(empty.start(), { reason: "no-slides" });
for (const result of [controller.next(), controller.prev(), controller.goTo(0), controller.seek(0)]) {
  assert.deepEqual(result, { reason: "inactive" });
}
const failing = create(graph, "page", { sample: (_, time) => time === 1 ? null : { reason: "unmeasured-text" } });
failing.start();
assert.equal(failing.seek(1).sample, null);
const held = failing.state();
assert.deepEqual(failing.seek(2), { reason: "unmeasured-text" });
for (const bad of [NaN, Infinity, -Infinity, "0", null]) {
  for (const result of [failing.start(bad), failing.goTo(bad), failing.seek(bad)]) {
    assert.deepEqual(result, { reason: "invalid" });
  }
}
assert.deepEqual(failing.state(), held);
const noSampler = create(graph, "page");
noSampler.start();
assert.equal(noSampler.seek(1).sample, null);
console.log("PASS empty/inactive/invalid refusals, sampler error preserves time, optional sampler");

let { sampleDeckTransition } = await import("../../engine/presentation.mjs");
assert.equal(typeof sampleDeckTransition, "function", "fixed-clock deck transition sampler");
if (["--negative-control=transition-owner", "--negative-control=transition-clock"].includes(negative)) {
  const source = await readFile(new URL("../../engine/presentation.mjs", import.meta.url), "utf8");
  const broken = negative === "--negative-control=transition-owner"
    ? source.replace("resolve(graph.getNode(from.id))", "resolve(graph.getNode(to.id))")
    : source.replace("frames(transition, at)", "frames(transition, 0)");
  assert.notEqual(broken, source, "negative control must change the transition sampler");
  ({ sampleDeckTransition } = await import("data:text/javascript," + encodeURIComponent(broken)));
}

deckNodes.right.slide = { transition: { style: "DISSOLVE", seconds: 2 } };
deckNodes.skipped.slide.transition = { style: "NONE", seconds: 4 };
deckNodes.left.slide = { transition: { style: "SLIDE_OUT_TO_LEFT", seconds: 1 } };
const transitionBefore = JSON.stringify(deckNodes);
const still = { x: 0, y: 0, opacity: 1, dim: 0 };
const evaluators = {
  resolve: node => node.slide?.transition,
  frames: ({ style }, time) => style === "DISSOLVE"
    ? { from: still, to: { ...still, opacity: time / 2 }, above: "to" }
    : { from: { ...still, x: time }, to: still, above: "from" },
};
const sampleTransition = (from, time) => sampleDeckTransition(deck, "page", from, time, evaluators);
for (const [time, opacity] of [[0, 0], [1, 0.5]]) {
  const sample = sampleTransition("right", time);
  assert.deepEqual([sample.fromSlideId, sample.toSlideId, sample.slideIndex, sample.slideNumber, sample.slideCount],
    ["right", "left", 1, 2, 3], "transition skips the intervening slide");
  assert.equal(sample.duration, 2, "outgoing slide owns the transition");
  assert.equal(sample.time, time);
  assert.deepEqual(sample.slides, [
    { id: "right", frame: still }, { id: "left", frame: { ...still, opacity } },
  ], "transition frames at " + time + " s");
}
for (const time of [2, 9]) {
  const sample = sampleTransition("right", time);
  assert.equal(sample.time, 2);
  assert.deepEqual(sample.slides, [{ id: "left", frame: still }]);
}
assert.deepEqual(sampleTransition("left", 0.5).slides, [
  { id: "earlier", frame: still }, { id: "left", frame: { ...still, x: 0.5 } },
], "the next row is used and outgoing can be drawn above incoming");
console.log("PASS held transition start, midpoint, completion, draw order and outgoing slide ownership across deck rows");

for (const bad of [-1, NaN, Infinity, -Infinity, "0", null])
  assert.deepEqual(sampleTransition("right", bad), { reason: "invalid" });
assert.deepEqual(sampleTransition("earlier", 0), { reason: "no-next-slide" });
assert.deepEqual(sampleTransition("skipped", 0), { reason: "unknown-slide" });
assert.deepEqual(sampleDeckTransition(deck, "missing", "right", 0, evaluators), { reason: "no-slides" });
assert.deepEqual(sampleDeckTransition(graph, "page", "intro", 0, evaluators), { reason: "no-slides" });
assert.equal(JSON.stringify(deckNodes), transitionBefore, "transition sampling does not mutate the graph");
for (const transition of [undefined, { style: "NONE", seconds: 2 }, { style: "DISSOLVE", seconds: 0 }]) {
  deckNodes.right.slide = { transition };
  const sample = sampleDeckTransition(deck, "page", "right", 1, {
    ...evaluators, frames: () => assert.fail("instant cuts must not evaluate frames"),
  });
  assert.equal(sample.duration, 0);
  assert.equal(sample.time, 0);
  assert.deepEqual(sample.slides, [{ id: "left", frame: still }]);
}
console.log("PASS absent, NONE and zero-duration cuts; invalid, final, skipped and empty refusals; graph non-mutation");
