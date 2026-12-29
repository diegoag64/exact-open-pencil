import assert from "node:assert/strict";
import { basename } from "node:path";
import { figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";

const [, copy, oracle, field, value, revision = "1"] = process.argv;
const expected = (await Bun.file(oracle).json())[revision];
const { graph } = await figFormat.readDocument({ name: basename(copy), data: await Bun.file(copy).bytes() });
computeAllLayouts(graph);
const [page] = graph.getPages();
const root = graph.getChildren(page.id).find(node => node.id === expected[0].id);
assert.ok(root, "Downloaded FIG in Core: missing Column");
if (field === "sizeLimits") {
  const { minWidth, maxWidth, minHeight } = root;
  assert.deepEqual({ minWidth, maxWidth, minHeight }, JSON.parse(value), "Downloaded FIG in Core: size limits");
  if (expected[0].height === 0) assert.equal(root.maxHeight, 0, "Downloaded FIG lost the imported maximum");
} else assert.equal(root[field], JSON.parse(value), "Downloaded FIG in Core: " + field);
const box = ({ id, name, width, height }, x, y) => ({ id, name, x, y, width, height });
const boxes = [box(root, root.x, root.y), ...graph.getChildren(root.id).map(child =>
  box(child, root.x + child.x, root.y + child.y))];
assert.deepEqual(boxes, expected, "Downloaded FIG in Core: settled boxes");
console.log("Downloaded FIG in Core: " + field + " " + value + " and " + boxes.length + " settled boxes matched");
