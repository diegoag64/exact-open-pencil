import assert from "node:assert/strict";
import { basename } from "node:path";
import { figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";

const [, copy, oracle] = process.argv;
const [, expected] = await Bun.file(oracle).json();
const { graph } = await figFormat.readDocument({ name: basename(copy), data: await Bun.file(copy).bytes() });
computeAllLayouts(graph);
const [page] = graph.getPages();
const root = graph.getChildren(page.id).find(node => node.id === expected[0].id);
assert.ok(root, "Downloaded FIG in Core: missing Column");
assert.equal(root.itemSpacing, 18, "Downloaded FIG in Core: itemSpacing");
const box = ({ id, name, width, height }, x, y) => ({ id, name, x, y, width, height });
const boxes = [box(root, root.x, root.y), ...graph.getChildren(root.id).map(child =>
  box(child, root.x + child.x, root.y + child.y))];
assert.deepEqual(boxes, expected, "Downloaded FIG in Core: settled boxes");
console.log("Downloaded FIG in Core: gap 18 and 3 settled boxes matched");
