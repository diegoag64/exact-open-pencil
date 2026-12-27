import assert from "node:assert/strict";
import { BUILTIN_IO_FORMATS } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { bindDocument } from "../../engine/session.mjs";
import {
  EXPORT_ADAPTER_MATRIX,
  exportAssets,
  exportCode,
  exportDrawio,
  exportFIG,
  exportHTML,
  exportJSX,
  exportPDF,
  exportSVG,
} from "../../engine/export.mjs";

const adapters = new Map(BUILTIN_IO_FORMATS.map(adapter => [adapter.id, adapter]));
const paint = { type: "SOLID", color: { r: 0, g: 0.5, b: 1, a: 1 }, opacity: 1, visible: true };
const aborted = { name: "AbortError" };

// Runs `render` each time an adapter has been asked for a file, while it is still writing it.
async function watching(formats, render, run) {
  const originals = formats.map(format => [adapters.get(format), adapters.get(format).exportContent]);
  for (const [adapter, exportContent] of originals) adapter.exportContent = (...args) => {
    const result = exportContent.apply(adapter, args);
    render();
    return result;
  };
  try {
    return await run();
  } finally {
    for (const [adapter, exportContent] of originals) adapter.exportContent = exportContent;
  }
}

export async function verifyCancellation(negativeControl) {
  const graph = new SceneGraph();
  const page = graph.getPages()[0];
  const layers = ["First", "Second"].map((name, i) => graph.createNode("RECTANGLE", page.id,
    { name, x: i * 50, width: 40, height: 30, fills: [paint] }));
  const spec = graph.createNode("SPEC", page.id, { name: "Cancelled spec", y: 50 });
  const node = { scope: "node", nodeId: layers[0].id };
  const state = () => structuredClone([...graph.getAllNodes()]);
  const original = state();
  const signalled = signal => negativeControl ? undefined : signal;

  const entryPoints = format => {
    if (format === "fig") return [signal => exportFIG(graph, node, { signal })];
    if (format === "html") return [signal => exportHTML(graph, node, { signal })];
    if (format === "jsx" || format === "tailwind-jsx")
      return [signal => exportJSX(graph, node, { format, signal })];
    const target = ["md", "design-md", "spec"].includes(format) ? { scope: "node", nodeId: spec.id } : node;
    const direct = { svg: exportSVG, pdf: exportPDF }[format];
    return [
      signal => exportAssets(graph, target, [{ format }], { signal }),
      ...direct ? [signal => direct(graph, target, {}, { signal })] : [],
      ...format === "drawio" ? [signal => exportDrawio(graph, target, { signal })] : [],
    ];
  };
  for (const { format } of EXPORT_ADAPTER_MATRIX) {
    for (const run of entryPoints(format)) {
      const controller = new AbortController();
      let renders = 0;
      await watching([format], () => { renders++; controller.abort(); },
        () => assert.rejects(run(signalled(controller.signal)), aborted, `${format} must stop when cancelled`));
      assert.equal(renders, 1, `${format} must be cancelled while its adapter runs`);
      assert.deepEqual(state(), original, `cancelled ${format} export must not edit the document`);
      assert.notEqual((await run(new AbortController().signal)).data, undefined, `${format} must export after a cancellation`);
    }
  }
  for (const framework of ["html", "vue", "react"]) {
    const controller = new AbortController();
    const cancelled = exportCode(graph, node, { framework, signal: signalled(controller.signal) });
    controller.abort();
    await assert.rejects(cancelled, aborted, `${framework} code must stop when cancelled`);
    assert.deepEqual(state(), original);
    assert((await exportCode(graph, node, { framework })).data.length);
  }
  console.log(`PASS all ${EXPORT_ADAPTER_MATRIX.length} adapters and layer code reject a mid-export cancellation, then export again`);

  const both = { scope: "selection", nodeIds: layers.map(({ id }) => id) };
  const rows = [{ format: "svg" }, { format: "png" }];
  // Four files. A request to cancel arrives as a task, so the export has to let one run.
  for (const [cancelAt, deliver] of [[0, null], [1, "task"], [3, "task"], [4, "now"]]) {
    const controller = new AbortController();
    if (cancelAt === 0) controller.abort();
    let renders = 0;
    await watching(["svg", "png"], () => {
      if (++renders !== cancelAt) return;
      if (deliver === "task") setTimeout(() => controller.abort(), 0);
      else controller.abort();
    }, () => assert.rejects(exportAssets(graph, both, rows, { signal: signalled(controller.signal) }), aborted));
    assert.equal(renders, cancelAt, "no file may start after the cancellation");
    assert.deepEqual(state(), original);
  }
  assert.match((await exportAssets(graph, both, rows)).fileName, /\.zip$/);
  console.log("PASS a cancelled package starts no further file and returns no archive");

  for (const layer of layers) graph.updateNode(layer.id, { exportSettings: rows });
  const session = bindDocument("cancelled-exports", graph);
  const view = session.attach("canvas");
  view.apply(view.request({ kind: "select", ids: both.nodeIds }));
  const before = view.snapshot();
  const controller = new AbortController();
  const spare = () => view.applySpec(view.request({ kind: "specSetMarkdown" }));
  let during;
  await watching(["svg"], () => { during ??= spare(); controller.abort(); },
    () => assert.rejects(view.exportCurrent(undefined, undefined, { signal: signalled(controller.signal) }), aborted));
  assert.equal((await during).reason, "spec-busy", "the export must hold the document while it runs");
  assert.notEqual((await spare()).reason, "spec-busy", "a cancelled export must release the document");
  const after = view.snapshot();
  assert.deepEqual([after.revision, after.undo, after.exportSettings.warnings], [before.revision, before.undo, []]);
  assert.match((await view.exportCurrent()).fileName, /\.zip$/);
  console.log("PASS a cancelled session export releases the document, records no result and keeps history");
}
