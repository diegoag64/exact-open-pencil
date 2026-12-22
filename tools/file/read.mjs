// Evaluated by a fresh Bun process in the prepared OpenPencil tree.
import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";
const expected = await Bun.file(process.env.REFERENCE).json();
const data = await Bun.file(process.env.COPY).arrayBuffer();
const { graph } = await figFormat.readDocument({ name: "copy.fig", data });
const [page] = graph.getPages();
assert.equal(page.id, expected.before.page);
assert.deepEqual(page.childIds, [...expected.before.children, expected.actual.id]);
assert.equal(graph.nodes.size, expected.reopenedNodes);
const layer = graph.getNode(expected.actual.id);
const actual = Object.fromEntries(Object.keys(expected.actual).map((k) => [k, layer[k]]));
assert.deepEqual(actual, expected.actual);
console.log(
  "Independent read",
  JSON.stringify({ page: page.id, children: page.childIds, nodes: graph.nodes.size, actual }),
);
