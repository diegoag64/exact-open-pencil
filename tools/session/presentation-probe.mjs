import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createPresentationSession, presentationSlides } from "../../engine/presentation.mjs";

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
