import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";

async function read(path) {
  const data = await Bun.file(path).arrayBuffer();
  const { graph } = await figFormat.readDocument({ name: "gold-preview.fig", data });
  return graph;
}

const original = await read("tests/fixtures/gold-preview.fig");
const [page] = original.getPages();
for (const engine of ["chromium", "webkit"]) {
  const masked = await read(process.argv[1] + "/" + engine + "-masked.fig");
  const [canvas] = masked.getPages();
  const layers = masked.getChildren(canvas.id);
  const rectangle = layers.find(node => node.width === 160);
  assert.equal(masked.hitTest(rectangle.x + 80, rectangle.y + 60, canvas.id)?.id, rectangle.id);
  assert.deepEqual(layers.map(node => node.width), [160, 30, 600]);
  assert.equal(layers[1].isMask, true);
  console.log("PASS", engine, "unmasked rectangle hit after export");
  let first;
  for (const [key, count] of [[1, 1], [2, 2], ["export", 1]]) {
    const graph = await read(process.argv[1] + "/" + engine + "-" + key + ".fig");
    const children = graph.getNode(page.id).childIds;
    assert.deepEqual(children.slice(0, page.childIds.length), page.childIds);
    assert.equal(children.length, page.childIds.length + count);
    assert.equal(graph.nodes.size, original.nodes.size + count);
    const added = children.slice(page.childIds.length).map(id => graph.getNode(id));
    for (const node of added) {
      assert.deepEqual([node.type, node.name, node.width, node.height], ["RECTANGLE", "Rectangle", 160, 120]);
    }
    const { id, x, y } = added[0];
    assert.deepEqual([x, y], [555, 320]);
    first ??= { id, x, y };
    assert.deepEqual({ id, x, y }, first);
    if (count === 2) assert.deepEqual([added[1].x - x, added[1].y - y], [48, 48]);
    console.log("PASS", engine, "reference reopen", key, graph.nodes.size, first);
  }
}
