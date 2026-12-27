import assert from "node:assert/strict";
import { populateAllFigPages } from "@open-pencil/core/io/formats/fig";
import { SceneGraph } from "@open-pencil/scene-graph";
import { DOMParser } from "@xmldom/xmldom";
import { unzipSync, zipSync } from "fflate";
import { exportAssets, exportDrawio, exportFIG, projectExportSettings } from "../../engine/export.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const node = nodeId => ({ scope: "node", nodeId });
const textLayers = graph => [...graph.getAllNodes()].filter(layer => layer.type === "TEXT");

export async function verifyDocuments(io, negativeControl, covered) {
  const literal = 'Open & "close" <script>throw 1</script>';
  const graph = new SceneGraph();
  const first = graph.getPages()[0];
  graph.updateNode(first.id, { name: "First & foremost" });
  const second = graph.addPage("Other page");
  const labels = [literal, "Selected too", "Page only", "Second page only"].map((text, i) =>
    graph.createNode("TEXT", i < 3 ? first.id : second.id,
      { name: `Label ${i + 1}`, text, x: 10, y: i * 35, width: 340, height: 30 }));
  const targets = [
    [{ scope: "document" }, "Export", [first.name, second.name], [0, 1, 2, 3]],
    [{ scope: "page", pageId: first.id }, first.name, [first.name], [0, 1, 2]],
    [{ scope: "selection", nodeIds: [labels[0].id, labels[1].id] }, "Export", [first.name], [0, 1]],
    [node(labels[0].id), labels[0].name, [first.name], [0]],
  ];
  const original = structuredClone([...graph.getAllNodes()]);
  const figProjection = async (data) => {
    const { graph: reopened } = await io.readDocument({ name: "Export.fig", data });
    populateAllFigPages(reopened);
    return [reopened.getPages().map(({ name }) => name), textLayers(reopened).map(({ name, text }) => [name, text])];
  };
  for (const [target, name, pages, kept] of targets) {
    const fig = await exportFIG(graph, target);
    const reference = await io.exportContent("fig", { graph, target });
    assert.deepEqual([fig.fileName, fig.format, fig.extension, fig.mimeType, fig.warnings, fig.warningSummary],
      [name + ".fig", reference.format, reference.extension, reference.mimeType, [], []]);
    const projection = await figProjection(fig.data);
    assert.deepEqual(projection, await figProjection(reference.data), target.scope);
    assert.deepEqual(projection, [pages, kept.map(i => [labels[i].name, labels[i].text])], target.scope);
    covered("fig", target);
  }
  const native = await io.writeDocument("fig", graph);
  const archived = zipSync({ ...unzipSync(native.data), "opaque.bin": Uint8Array.of(0, 1, 255) });
  const { graph: opened } = await io.readDocument({ name: "Open.fig", data: archived });
  assert.equal(textLayers(opened).some(({ text }) => text === labels[3].text), false, "second page starts unpopulated");
  const openedBefore = structuredClone([...opened.getAllNodes()]);
  assert.deepEqual((await exportFIG(opened, targets[0][0])).data, archived, "whole-document export preserves its archive");
  assert.deepEqual([...opened.getAllNodes()], openedBefore, "whole-document export must not populate the open graph");
  for (const [kind, extension] of [["board", "jam"], ["slides", "deck"]]) {
    const other = new SceneGraph();
    other.documentKind = kind;
    const exported = await exportFIG(other, { scope: "document" });
    assert.deepEqual([exported.fileName, exported.extension, other.documentKind], [`Export.${extension}`, extension, kind]);
  }
  console.log("PASS FIG four scopes match Core and reopen; original archive, FIG/JAM/DECK names, and unchanged graph");

  for (const [target, name, pages, kept] of targets) {
    const diagram = await exportDrawio(graph, target);
    const reference = await io.exportContent("drawio", { graph, target });
    const xml = new DOMParser().parseFromString(diagram.data, "application/xml");
    assert.equal(xml.documentElement.tagName, "mxfile");
    assert.deepEqual(Array.from(xml.getElementsByTagName("diagram"), page => page.getAttribute("name")), pages);
    assert.equal(xml.getElementsByTagName("script").length, 0);
    if (negativeControl && target.scope === "node") {
      const label = Array.from(xml.getElementsByTagName("mxCell")).find(cell => cell.getAttribute("vertex") === "1");
      assert(label, "fixture must include an editable draw.io cell to remove");
      label.parentNode.removeChild(label);
      diagram.data = xml.toString();
    }
    const { graph: reopened } = await io.readDocument({ name: diagram.fileName, data: encoder.encode(diagram.data) });
    assert.deepEqual(textLayers(reopened).map(({ text }) => text), kept.map(i => labels[i].text),
      "draw.io must reopen with the exported text as literal characters");
    assert.deepEqual(diagram, { ...reference, fileName: name + ".drawio", warnings: [], warningSummary: [] });
    covered("drawio", target);
  }
  for (const save of [exportFIG, exportDrawio]) {
    for (const [target, error] of [
      [{ scope: "selection", nodeIds: [] }, /Nothing to export/],
      [node("missing"), /Nothing to export/],
      [{ scope: "page", pageId: labels[0].id }, /Nothing to export/],
      [{ scope: "selection", nodeIds: [labels[0].id, labels[3].id] }, /Export selection must stay on a single page/],
    ]) await assert.rejects(save(graph, target), error);
  }
  const drawio = { format: "drawio", suffix: "-Editable" };
  const direct = await exportAssets(graph, node(labels[0].id), [drawio]);
  assert.equal(direct.fileName, "Label 1-Editable.drawio");
  assert.equal(direct.data, (await exportDrawio(graph, node(labels[0].id))).data);
  const mixed = await exportAssets(graph, targets[2][0], [drawio, { format: "svg" }]);
  const entries = unzipSync(mixed.data);
  assert.deepEqual([mixed.fileName, mixed.mimeType, Object.keys(entries)], ["export.zip", "application/zip",
    ["Label 1-Editable.drawio", "Label 1.svg", "Label 2-Editable.drawio", "Label 2.svg"]]);
  for (const { id, name } of labels.slice(0, 2)) {
    assert.equal(decoder.decode(entries[`${name}-Editable.drawio`]), (await exportDrawio(graph, node(id))).data);
    assert.match(decoder.decode(entries[`${name}.svg`]), /<svg\b/);
  }
  await assert.rejects(exportAssets(graph, node(labels[0].id), [{ format: "fig" }]), /No supported export setting/);
  assert(!projectExportSettings(graph, first.id, [labels[0].id]).formats.includes("fig"));
  assert.deepEqual([...graph.getAllNodes()], original, "exports must not change the open graph");
  console.log("PASS draw.io four scopes match Core and reopen literal text; invalid targets, direct file, mixed ZIP, and unchanged graph");
}
