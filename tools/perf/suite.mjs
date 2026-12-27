import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { openArchive } from "../../engine/archive.mjs";
import { receive } from "../../engine/projection.mjs";
import { bindDocument, openDocument } from "../../engine/session.mjs";

const warmRuns = 5;
const cycles = 20;
const warmCycles = 10;
const retentionLimits = { heapGrowthBytes: 6 * 1048576, liveGraphs: 2 };
const create = { kind: "create", name: "Performance witness", x: 16, y: 20, width: 80, height: 60 };

function summarize(samples) {
  const count = samples.length;
  if (!count) return { count, min: null, p50: null, p95: null, p99: null, max: null, mean: null };
  assert(samples.every(value => Number.isFinite(value) && value >= 0), "invalid latency sample");
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = fraction => sorted[Math.ceil(count * fraction) - 1];
  return { count, min: sorted[0], p50: percentile(0.50), p95: percentile(0.95),
    p99: percentile(0.99), max: sorted.at(-1), mean: samples.reduce((a, b) => a + b, 0) / count };
}

function checkBudget(metrics, { p95BudgetMs }) {
  assert(Number.isFinite(p95BudgetMs) && p95BudgetMs >= 0, "invalid p95 budget");
  const failures = Object.entries(metrics).flatMap(([name, { p95 }]) =>
    p95 === null || !Number.isFinite(p95) || p95 > p95BudgetMs ? [{ name, p95, p95BudgetMs }] : []);
  if (!Object.keys(metrics).length) failures.push({ reason: "no metrics" });
  return { ok: failures.length === 0, failures };
}

function statistics(runs) {
  return Object.fromEntries(Object.keys(runs[0]).map(key => [
    key, summarize(runs.flatMap(run => run[key])),
  ]));
}

async function measureRuns(run) {
  const first = await run();
  const warm = [];
  for (let i = 0; i < warmRuns; i++) warm.push(await run());
  return { cold: statistics([first]), warm: statistics(warm), samples: { first, warm } };
}

function send(view, intent) {
  const reply = view.apply(view.request(intent));
  assert.equal(reply.reason, undefined, intent.kind);
  return reply;
}

async function save(session, write) {
  const ticket = session.beginSave();
  let ok = false;
  try {
    const { data } = await write();
    assert(data.byteLength > 0, "empty FIG save");
    ok = true;
  } finally {
    assert(ticket.complete(ok), "save acknowledgement lost");
  }
}

function lifetime(sessions, views) {
  const leakedDocs = sessions.filter(session => session.ready().reason !== "closed").length;
  const leakedViews = views.filter(view => view.sync(-1).reason !== "detached").length;
  return { ok: leakedDocs + leakedViews === 0, leakedDocs, leakedViews };
}

function memory() {
  const { rss, heapUsed } = process.memoryUsage();
  return { rss, heapUsed };
}

// A turn releases finished jobs and WeakRef targets before the full collection.
async function collectedMemory() {
  await sleep(0);
  Bun.gc(true);
  return memory();
}

async function retentionSamples(cycle) {
  const graphs = [], samples = [];
  for (let i = 0; i < warmCycles; i++) await cycle();
  for (let i = 1; i <= cycles; i++) {
    graphs.push(await cycle());
    const collected = await collectedMemory();
    samples.push({ cycle: i, liveGraphs: graphs.filter(graph => graph.deref()).length, ...collected });
  }
  return samples;
}

// The collector scans the stack conservatively, so a closed graph can survive
// several samples. The lowest heap in each half ignores those survivors.
function checkRetention(samples, limits) {
  const half = Math.floor(samples.length / 2);
  assert(half > 0, "too few retention samples");
  const floor = part => Math.min(...part.map(sample => sample.heapUsed));
  const heapGrowthBytes = floor(samples.slice(-half)) - floor(samples.slice(0, half));
  const { liveGraphs } = samples.at(-1);
  const failures = [];
  if (!(heapGrowthBytes <= limits.heapGrowthBytes)) failures.push("heapGrowthBytes");
  if (liveGraphs > limits.liveGraphs) failures.push("liveGraphs");
  return { ok: failures.length === 0, failures, heapGrowthBytes, liveGraphs };
}

async function figCycle(bytes, write, retained, observe = false) {
  const started = performance.now();
  const archive = await openArchive(bytes);
  const openMs = performance.now() - started;
  const graph = observe || retained ? new WeakRef(archive.graph) : null;
  retained?.push(archive.graph);
  let session, view, detached, metrics;
  try {
    session = bindDocument("gold-preview", archive.graph);
    view = session.attach("main");
    const first = view.sync(-1);
    const firstPageMs = performance.now() - started;
    assert(first.rows?.length > 0 && !archive.pending(first.page), "missing first page");
    const edit = send(view, create);
    assert.equal(edit.revision, first.revision + 1);
    metrics = { openMs, firstPageMs };
    if (write) {
      const saving = performance.now();
      await save(session, archive.save);
      metrics.saveMs = performance.now() - saving;
      assert.equal(view.sync(edit.revision).dirty, false);
    }
  } finally {
    try {
      if (view) {
        view.detach();
        detached = lifetime([], [view]).ok;
      }
    } finally {
      try {
        archive.close();
      } finally {
        session?.close();
      }
    }
  }
  assert(detached, "FIG view leaked before document close");
  const afterClose = lifetime([session], [view]);
  assert(afterClose.ok, "FIG session leaked after close");
  return { metrics, afterClose, graph };
}

function seededScene(count) {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const columns = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    graph.createNode("RECTANGLE", page.id, {
      name: `Rectangle ${i + 1}`, x: (i % columns) * 60, y: Math.floor(i / columns) * 60,
      width: 50, height: 50,
      fills: [{ type: "SOLID", color: { r: 0.25, g: 0.48, b: 0.92, a: 1 }, opacity: 1, visible: true }],
    });
  }
  return { graph, page };
}

function referenceCameras() {
  const editor = createEditor({ graph: new SceneGraph() });
  try {
    return Array.from({ length: 40 }, (_, i) => {
      if (i % 2 === 0) editor.pan(2, 1);
      else editor.applyZoom(i % 4 === 1 ? -1 : 1, 400, 300);
      const { panX: x, panY: y, zoom } = editor.state;
      return { x, y, zoom };
    });
  } finally {
    editor.dispose();
    editor.releaseGraphResources();
  }
}

function navigation(cameras) {
  const { graph } = seededScene(500);
  const session = bindDocument("navigation", graph);
  try {
    const view = session.attach("main");
    const initial = view.sync(-1);
    let projection = initial;
    const samples = { submissionMs: [], deliveryMs: [], inputToSettledMs: [] };
    for (const camera of cameras) {
      const started = performance.now();
      const request = view.request({ kind: "camera", ...camera });
      const reply = view.apply(request);
      const submitted = performance.now();
      const next = receive(projection, reply);
      const settled = performance.now();
      assert.equal(reply.reason, undefined);
      assert(next && next.sequence > projection.sequence, "camera did not settle");
      assert.equal(next.revision, initial.revision);
      assert.deepEqual(next.camera, camera);
      projection = next;
      samples.submissionMs.push(submitted - started);
      samples.deliveryMs.push(settled - submitted);
      samples.inputToSettledMs.push(settled - started);
    }
    view.detach();
    return samples;
  } finally {
    session.close();
  }
}

async function largeEdit(count) {
  const { graph, page } = seededScene(count);
  const session = bindDocument(`edit-${count}`, graph);
  try {
    const view = session.attach("main");
    const snapshot = view.sync(-1);
    assert.equal(snapshot.rows.length, count);
    const selection = new Set();
    const started = performance.now();
    const miss = graph.hitTestSelectable(-1, -1, page.id, selection);
    const missed = performance.now();
    const hit = graph.hitTestSelectable(25, 25, page.id, selection);
    const found = performance.now();
    assert.equal(miss, null);
    assert.equal(hit?.id, snapshot.rows[0].id);

    const beforeEdit = performance.now();
    const edit = send(view, { kind: "move", id: hit.id, x: 2, y: 4 });
    const committed = performance.now();
    assert.equal(edit.revision, snapshot.revision + 1);
    assert.equal(graph.getNode(hit.id).x, 2);
    const beforeHistory = performance.now();
    const undo = send(view, { kind: "undo" });
    const undone = performance.now();
    assert.equal(undo.revision, edit.revision + 1);
    assert.equal(graph.getNode(hit.id).x, 0);
    const beforeRedo = performance.now();
    const redo = send(view, { kind: "redo" });
    const redone = performance.now();
    assert.equal(redo.revision, undo.revision + 1);
    assert.equal(graph.getNode(hit.id).x, 2);

    const saving = performance.now();
    await save(session, () => figFormat.writeDocument(graph));
    const saveMs = performance.now() - saving;
    assert.equal(view.sync(redo.revision).dirty, false);
    view.detach();
    return { hitTestMissMs: missed - started, hitTestHitMs: found - missed,
      editCommitMs: committed - beforeEdit, undoRedoMs: undone - beforeHistory + redone - beforeRedo, saveMs };
  } finally {
    session.close();
  }
}

async function retentionControls(bytes) {
  const graphs = [], copies = [];
  const graphLeak = checkRetention(await retentionSamples(async () =>
    (await figCycle(bytes, false, graphs, true)).graph), retentionLimits);
  assert.deepEqual(graphLeak.failures, ["heapGrowthBytes", "liveGraphs"], "retained graphs passed");
  graphs.length = 0;
  // Two file copies per cycle: no graph stays alive, only memory grows.
  const byteLeak = checkRetention(await retentionSamples(async () => {
    copies.push(new Uint8Array(bytes), new Uint8Array(bytes));
    return (await figCycle(bytes, false, undefined, true)).graph;
  }), retentionLimits);
  assert.deepEqual(byteLeak.failures, ["heapGrowthBytes"], "retained file copies passed");
  return { graphLeak, byteLeak };
}

function negativeControls(metrics) {
  const session = openDocument("controls");
  try {
    const left = session.attach("left");
    const right = session.attach("right");
    left.detach();
    const leak = lifetime([], [left, right]);
    assert.deepEqual(leak, { ok: false, leakedDocs: 0, leakedViews: 1 });

    const initial = right.sync(-1);
    const staleRequest = right.request(create);
    send(right, create);
    const settled = right.sync(-1);
    assert.equal(settled.revision, initial.revision + 1);
    const stale = right.apply(staleRequest);
    assert.equal(stale.reason, "stale");
    assert.deepEqual(right.sync(-1), settled);
    const rejected = ["revision", "sequence"].map(key => {
      assert(initial[key] < settled[key]);
      const late = { ...initial, revision: settled.revision, sequence: settled.sequence, [key]: initial[key] };
      assert.equal(receive(settled, late), settled, `late ${key} replaced the settled projection`);
      return key;
    });
    right.detach();
    const budget = checkBudget(metrics, { p95BudgetMs: 0.0001 });
    assert(!budget.ok && budget.failures.length > 0, "impossible p95 budget unexpectedly passed");
    return { leak, staleRevision: stale.reason, rejected, budget };
  } finally {
    session.close();
  }
}

function checkStatistics() {
  const measured = summarize([4, 1, 2, 3]);
  assert.deepEqual(measured, { count: 4, min: 1, p50: 2, p95: 4, p99: 4, max: 4, mean: 2.5 });
  assert(checkBudget({ measured }, { p95BudgetMs: 4 }).ok);
  assert(!checkBudget({ empty: summarize([]) }, { p95BudgetMs: 4 }).ok);
  const heap = (values, liveGraphs = 0) => values.map(heapUsed => ({ heapUsed, liveGraphs }));
  const limits = { heapGrowthBytes: 1, liveGraphs: 0 };
  assert(checkRetention(heap([1, 1, 1, 1, 2, 2, 2, 2]), limits).ok);
  assert(checkRetention(heap([1, 9, 9, 9, 9, 9, 9, 1]), limits).ok);
  assert.deepEqual(checkRetention(heap([1, 2, 3, 4, 5, 6, 7, 8]), limits).failures, ["heapGrowthBytes"]);
  assert.deepEqual(checkRetention(heap([1, 1], 1), limits).failures, ["liveGraphs"]);
  assert.throws(() => checkRetention(heap([1]), limits), /too few/);
}

function svg(summary) {
  const { workloads, lifetime: life, retention } = summary;
  const groups = [
    ["FIG open and save", workloads.fig.warm],
    ["Camera replay", workloads.navigation.warm],
    ["500-node edits", workloads.edit500.warm],
    ["2,000-node edits", workloads.edit2000.warm],
  ];
  const body = [];
  let y = 116;
  for (const [name, stats] of groups) {
    body.push(`<text class="section" x="32" y="${y}">${name}</text>`);
    for (const [metric, { p50, p95, max }] of Object.entries(stats)) {
      y += 22;
      body.push(`<text x="48" y="${y}">${metric}</text>`,
        ...[p50, p95, max].map((ms, i) => `<text class="number" x="${460 + i * 112}" y="${y}">${ms.toFixed(3)}</text>`));
    }
    y += 36;
  }
  body.push(`<text class="section" x="32" y="${y}">20 FIG open / close cycles (MiB)</text>`);
  y += 24;
  body.push(`<text x="32" y="${y}">Live documents and views after each close: 0</text>`);
  const memorySamples = [life.baseline, ...life.samples];
  const collectedSamples = [retention.baseline, ...retention.samples];
  const low = Math.min(...[...memorySamples, ...collectedSamples].map(sample => sample.heapUsed));
  const high = Math.max(...memorySamples.map(sample => sample.rss));
  const plot = { left: 54, top: y + 50, width: 640, height: 108 };
  const series = [["rss", memorySamples, "rss", "#135db4"], ["heapUsed", memorySamples, "heapUsed", "#8161b5"],
    ["heapUsed after GC", collectedSamples, "heapUsed", "#0b7a4b"]];
  const mib = bytes => (bytes / 1048576).toFixed(1);
  y += 23;
  for (const [i, [label, values, key, color]] of series.entries()) {
    const points = values.map((sample, index) =>
      `${plot.left + plot.width * index / cycles},${plot.top + plot.height * (high - sample[key]) / (high - low || 1)}`);
    body.push(`<text x="${32 + i * 230}" y="${y}" fill="${color}">${label}: ${mib(values[0][key])} → ${mib(values.at(-1)[key])}</text>`,
      `<polyline fill="none" stroke="${color}" stroke-width="2" points="${points.join(" ")}"/>`);
  }
  const bottom = plot.top + plot.height;
  body.push(`<text x="32" y="${plot.top - 5}">${mib(high)} MiB</text>`,
    `<text x="32" y="${bottom + 17}">${mib(low)} MiB</text>`,
    `<text x="${plot.left}" y="${bottom + 37}">Before cycle 1</text>`,
    `<text class="number" x="${plot.left + plot.width}" y="${bottom + 37}">Cycle 20</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="744" height="${bottom + 64}" role="img" aria-labelledby="title description">
  <title id="title">Engine session performance</title>
  <desc id="description">Warm latency percentiles and process memory after each open/close cycle, with and without forced collection.</desc>
  <style>text { font: 14px system-ui, sans-serif; } .number { text-anchor: end; font-variant-numeric: tabular-nums; } .section { font-weight: 700; } .heading { font-size: 24px; font-weight: 700; }</style>
  <rect width="100%" height="100%" fill="#f7f9fc"/>
  <g fill="#18283c">
    <text class="heading" x="32" y="40">Engine session performance</text>
    <text x="32" y="66">LLP 0501 · Bun · ${warmRuns} warm runs per workload · latencies in ms</text>
    <text class="number" x="460" y="91">p50</text>
    <text class="number" x="572" y="91">p95</text>
    <text class="number" x="684" y="91">max</text>
    ${body.join("\n    ")}
  </g>
</svg>
`;
}

checkStatistics();
const bytes = await readFile(join(process.env.FIXTURES, "gold-preview.fig"));
const fig = await measureRuns(async () => (await figCycle(bytes, true)).metrics);
const baseline = memory();
const samples = [];
for (let i = 1; i <= cycles; i++) {
  const { afterClose } = await figCycle(bytes, false);
  samples.push({ cycle: i, activeDocs: afterClose.leakedDocs, activeViews: afterClose.leakedViews, ...memory() });
}
const collectedBaseline = await collectedMemory();
const collected = await retentionSamples(async () => (await figCycle(bytes, true, undefined, true)).graph);
const retention = checkRetention(collected, retentionLimits);
const cameras = referenceCameras();
const workloads = {
  fig, navigation: await measureRuns(() => navigation(cameras)),
  edit500: await measureRuns(() => largeEdit(500)), edit2000: await measureRuns(() => largeEdit(2000)),
};
const controls = { ...negativeControls(workloads.navigation.warm), ...await retentionControls(bytes) };
const summary = {
  host: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model, bun: Bun.version },
  reference: { revision: process.env.PERF_SOURCE, fixture: "gold-preview.fig", sha256: process.env.PERF_FIXTURE_SHA256 },
  configuration: { warmRuns, cameras, timing: "first iteration, then five warm runs; no renderer" },
  workloads,
  lifetime: { baseline, samples },
  retention: { warmCycles, limits: retentionLimits, baseline: collectedBaseline, samples: collected, ...retention },
  controls,
};
for (const [name, { cold, warm }] of Object.entries(workloads)) {
  console.log(`${name} · first iteration / warm p50 / warm p95 / warm p99 / warm max (ms)`);
  for (const [metric, { p50, p95, p99, max }] of Object.entries(warm))
    console.log(`  ${metric}: ${[cold[metric].p50, p50, p95, p99, max].map(ms => ms.toFixed(3)).join(" / ")}`);
}
const mib = bytes => (bytes / 1048576).toFixed(1);
console.log(`Lifetime: ${cycles}/${cycles} cycles closed with 0 active documents and 0 active views`);
for (const key of ["rss", "heapUsed"]) {
  const values = samples.map(sample => sample[key]);
  console.log(`  ${key}: ${mib(baseline[key])} → ${mib(values.at(-1))} MiB (sampled peak ${mib(Math.max(baseline[key], ...values))} MiB)`);
}
console.log(`Forced collection: ${cycles} open / edit / save / close cycles after ${warmCycles} more to warm up`);
for (const key of ["rss", "heapUsed"])
  console.log(`  ${key}: ${mib(collectedBaseline[key])} → ${mib(collected.at(-1)[key])} MiB`);
console.log(`  heap growth ${mib(retention.heapGrowthBytes)} MiB (limit ${mib(retentionLimits.heapGrowthBytes)}), live graphs ${retention.liveGraphs} (limit ${retentionLimits.liveGraphs}): ${retention.ok ? "ok" : "FAILED"}`);
console.log(`Retention controls: retained graphs (+${mib(controls.graphLeak.heapGrowthBytes)} MiB, ${controls.graphLeak.liveGraphs} live) and retained file copies (+${mib(controls.byteLeak.heapGrowthBytes)} MiB) rejected`);
console.log(`Controls: leaked view (${controls.leak.leakedViews}), stale edit (${controls.staleRevision}), ${controls.rejected.join(" and ")} regressions, missed p95 budget (${controls.budget.failures.length} failures) rejected`);
if (process.env.PERF_OUT) {
  await mkdir(process.env.PERF_OUT, { recursive: true });
  await writeFile(join(process.env.PERF_OUT, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  await writeFile(join(process.env.PERF_OUT, "perf-summary.svg"), svg(summary));
}
assert(retention.ok, `memory retained across cycles: ${retention.failures.join(", ")}`);
