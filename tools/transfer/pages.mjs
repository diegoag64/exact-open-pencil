// Run with Bun in pinned OpenPencil. Both packaged hosts use the same input and reader.
import assert from "node:assert/strict";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const [input, saved, cameras] = process.argv.slice(1);
const solid = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
if (!saved) {
  const graph = new SceneGraph();
  const [source] = graph.getPages();
  graph.createNode("RECTANGLE", source.id, {
    name: "Blue", x: 12, y: 30, width: 120, height: 100, fills: solid(0.12, 0.32, 0.82),
  });
  graph.createNode("RECTANGLE", source.id, {
    name: "Orange", x: 152, y: 50, width: 60, height: 80, fills: solid(1, 0.48, 0.12),
  });
  for (const [name, x, y] of [["Near", 12, 30], ["Far", 6000, 4000]]) {
    const frame = graph.createNode("FRAME", graph.addPage(name).id, {
      name: "Board", x, y, width: 400, height: 300, fills: solid(0.91, 0.95, 1),
    });
    graph.createNode("RECTANGLE", frame.id, {
      name: "Footer", x: 20, y: 264, width: 360, height: 16, fills: solid(0.2, 0.25, 0.4),
    });
  }
  await Bun.write(input, (await figFormat.writeDocument(graph)).data);
}

async function read(path) {
  return (await figFormat.readDocument({ name: "pages.fig", data: await Bun.file(path).arrayBuffer() })).graph;
}

const graph = await read(input);
const views = cameras && await Bun.file(cameras).json();
let size = { width: 800, height: 600 };
const editor = createEditor({ graph, getViewportSize: () => size });
const [source, near, far] = graph.getPages();
editor.select(source.childIds);
const { snapshot } = await editor.prepareCopy();
assert.ok(snapshot);
for (const page of [near, far]) {
  await editor.switchPage(page.id);
  const [board] = graph.getChildren(page.id);
  const { width, height, zoom, panX, panY } = views?.[page.name] ?? {
    width: 800, height: 600, zoom: 1, panX: 200 - board.x, panY: 150 - board.y,
  };
  size = { width, height };
  Object.assign(editor.state, { zoom, panX, panY });
  await editor.pasteSnapshot(snapshot);
  const ids = [...editor.state.selectedIds];
  const positions = () => graph.getChildren(page.id).slice(1).map(({ x, y }) => [x, y]);
  const cx = (width / 2 - panX) / zoom, cy = (height / 2 - panY) / zoom;
  const expected = page === near ? [[12, 30], [152, 50]] : [[cx - 100, cy - 50], [cx + 40, cy - 30]];
  assert.deepEqual(positions(), expected);
  assert.deepEqual(page.childIds, [board.id, ...ids]);
  editor.undo.undo();
  assert.deepEqual(page.childIds, [board.id]);
  assert.equal(editor.state.selectedIds.size, 0);
  editor.undo.redo();
  assert.deepEqual(page.childIds, [board.id, ...ids]);
  assert.deepEqual([...editor.state.selectedIds], ids);
  assert.deepEqual(positions(), expected);
  console.log("Core Paste, Undo, Redo", page.name, positions());
}

if (saved) {
  const actual = await read(saved);
  const reader = createEditor({ graph: actual });
  for (const page of actual.getPages()) await reader.switchPage(page.id);
  reader.dispose();
  function pages(scene) {
    const tree = node => {
      const { type, name, x, y, width, height } = node;
      return { type, name, x, y, width, height, children: scene.getChildren(node.id).map(tree) };
    };
    return scene.getPages().map(page => [page.id, tree(page)]);
  }
  assert.deepEqual(pages(actual), pages(graph));
  console.log("Core reopened all three pages with matching order, names and geometry");
}
editor.dispose();
