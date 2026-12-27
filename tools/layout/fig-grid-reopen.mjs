import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";
import { parseFigBuffer } from "@open-pencil/fig";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { guidToString } from "@open-pencil/kiwi/fig/guid";
import { SceneGraph } from "@open-pencil/scene-graph";

const [, copy, oracle, adapter] = process.argv;
const { edits, boxes } = await Bun.file(oracle).json();
const data = await Bun.file(copy).arrayBuffer();
const records = parseFigBuffer(data).nodeChanges;
const record = id => records.find(node => node.guid && guidToString(node.guid) === id);
const root = record(boxes[0].id);
assert.equal(root?.stackMode, "GRID", "Downloaded FIG: stackMode");
assert.equal(root.gridColumnGap, 18, "Downloaded FIG: gridColumnGap");
assert.equal(root.gridRowGap, 24, "Downloaded FIG: gridRowGap");
for (const [axis, template] of [["Columns", "gridTemplateColumns"], ["Rows", "gridTemplateRows"]]) {
  const order = root["grid" + axis].entries;
  const sizes = new Map(root["grid" + axis + "Sizing"].entries.map(entry => [guidToString(entry.id), entry.trackSize.maxSizing]));
  assert.deepEqual(order.map(entry => sizes.get(guidToString(entry.id))), edits[0][1][template].map(track => ({
    type: { FIXED: "FIXED", FR: "FLEX", AUTO: "HUG" }[track.sizing], value: track.value,
  })), "Downloaded FIG: " + template);
}
for (const [id, { gridPosition: position }] of edits.slice(1)) {
  const child = record(id);
  assert.equal(guidToString(child.gridColumnAnchor), guidToString(root.gridColumns.entries[position.column - 1].id));
  assert.equal(guidToString(child.gridRowAnchor), guidToString(root.gridRows.entries[position.row - 1].id));
  assert.equal(child.gridColumnSpan ?? 1, position.columnSpan);
  assert.equal(child.gridRowSpan ?? 1, position.rowSpan);
}
const { openArchive } = await import(adapter);
const { saveFigGrids } = await import(new URL("./fig-grid.mjs", "file://" + adapter).href);
const opened = await openArchive(data);
try {
  const { graph } = opened;
  const frame = graph.getNode(boxes[0].id);
  assert.equal(frame.layoutMode, "GRID");
  assert.equal(frame.gridColumnGap, 18);
  assert.equal(frame.gridRowGap, 24);
  for (const [id, changes] of edits) {
    for (const [field, expected] of Object.entries(changes))
      assert.deepEqual(graph.getNode(id)[field], expected, "Reopened FIG: " + field);
  }
  computeAllLayouts(graph);
  const box = ({ id, name, width, height }, x, y) => ({ id, name, x, y, width, height });
  assert.deepEqual([box(frame, frame.x, frame.y), ...graph.getChildren(frame.id).map(child =>
    box(child, frame.x + child.x, frame.y + child.y))], boxes, "Reopened FIG: settled bounds");
} finally {
  opened.close();
}
console.log("Downloaded FIG: standard grid mode, tracks, gaps, child positions and settled boxes matched");

const fresh = new SceneGraph();
const page = fresh.addPage("Grid page");
const frame = fresh.createNode("FRAME", page.id, {
  name: "Grid", width: 144, height: 124, layoutMode: "GRID",
  ...edits[0][1], gridColumnGap: 18, gridRowGap: 24,
});
const child = fresh.createNode("RECTANGLE", frame.id, { width: 68, height: 16, ...edits[1][1] });
const full = await saveFigGrids(fresh, await figFormat.writeDocument(fresh));
const lazy = await openArchive(full.data);
try {
  assert(lazy.pending(page.id), "Full FIG: grid page starts pending");
  assert(lazy.load(page.id), "Full FIG: populate grid page");
  assert.equal(lazy.graph.getNode(frame.id).layoutMode, "GRID");
  for (const [field, value] of Object.entries(edits[0][1]))
    assert.deepEqual(lazy.graph.getNode(frame.id)[field], value);
  assert.deepEqual(lazy.graph.getNode(child.id).gridPosition, edits[1][1].gridPosition);
  assert.deepEqual((await lazy.save()).data, full.data, "Clean grid reopen preserves archive bytes");
} finally {
  lazy.close();
}
console.log("Full FIG: lazy grid page populated and clean save kept archive bytes");
