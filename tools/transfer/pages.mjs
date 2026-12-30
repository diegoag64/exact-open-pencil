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
  for (const [name, x, y] of [
    ["Near", 12, 30], ["Far", 6000, 4000],
    ["Center", 6000, 4000], ["Offset", -28, 4000], ["Inset", 7000, 2000],
  ]) {
    const frame = graph.createNode("FRAME", graph.addPage(name).id, {
      name: "Board", x, y, width: 400, height: 300, fills: solid(0.91, 0.95, 1),
    });
    graph.createNode("RECTANGLE", frame.id, {
      name: "Footer", x: 20, y: 264, width: 360, height: 16, fills: solid(0.2, 0.25, 0.4),
    });
  }
  const repeat = graph.addPage("Repeat");
  for (const [name, x, y] of [["Left", 0, 0], ["Right", 460, 20]]) {
    const frame = graph.createNode("FRAME", repeat.id, {
      name, x, y, width: 400, height: 300, fills: solid(0.91, 0.95, 1),
    });
    const left = name === "Left";
    graph.createNode("RECTANGLE", frame.id, {
      name: left ? "Tile" : "Backing", x: 40, y: 100, width: left ? 120 : 180, height: 100,
      fills: left ? solid(0.12, 0.32, 0.82) : solid(1, 0.48, 0.12),
    });
  }
  for (const name of ["Source Present", "Source Deleted"]) {
    const page = graph.addPage(name);
    graph.createNode("RECTANGLE", page.id, {
      name: "Backdrop", x: 0, y: 0, width: 480, height: 360, fills: solid(0.91, 0.95, 1),
    });
    const frame = graph.createNode("FRAME", page.id, {
      name: "Source Frame", x: 120, y: 80, width: 280, height: 220, fills: solid(1, 1, 1),
    });
    graph.createNode("RECTANGLE", frame.id, {
      name: "Stamp", x: 45, y: 65, width: 100, height: 70, fills: solid(0.12, 0.32, 0.82),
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
const [source, ...destinations] = graph.getPages();
const returning = destinations.splice(-2);
const repeat = destinations.pop();
editor.select(source.childIds);
let { snapshot } = await editor.prepareCopy();
for (const page of destinations) {
  assert.ok(snapshot);
  await editor.switchPage(page.id);
  const [board] = graph.getChildren(page.id);
  const inFrame = !["Near", "Far"].includes(page.name);
  const parent = inFrame ? board : page;
  const original = [...parent.childIds];
  if (inFrame) editor.select([board.id]);
  const selection = [...editor.state.selectedIds];
  const { width, height, zoom, panX, panY } = views?.[page.name] ?? {
    width: 800, height: 600, zoom: 1, panX: 200 - board.x, panY: 150 - board.y,
  };
  size = { width, height };
  Object.assign(editor.state, { zoom, panX, panY });
  await editor.pasteSnapshot(snapshot);
  const ids = [...editor.state.selectedIds];
  const positions = () => graph.getChildren(parent.id).slice(1).map(({ x, y }) => [x, y]);
  const cx = (width / 2 - panX) / zoom, cy = (height / 2 - panY) / zoom;
  const expected = {
    Near: [[12, 30], [152, 50]],
    Far: [[cx - 100, cy - 50], [cx + 40, cy - 30]],
    Center: [[100, 100], [240, 120]],
    Offset: [[40, 100], [180, 120]],
    Inset: [[40, 100], [180, 120]],
  };
  function checkPaste() {
    assert.deepEqual(parent.childIds, [...original, ...ids]);
    if (inFrame) assert.deepEqual(page.childIds, [board.id]);
    assert.deepEqual([...editor.state.selectedIds], ids);
    assert.deepEqual(positions(), expected[page.name]);
  }
  checkPaste();
  editor.undo.undo();
  assert.deepEqual(parent.childIds, original);
  assert.deepEqual([...editor.state.selectedIds], selection);
  editor.undo.redo();
  checkPaste();
  console.log("Core Paste, Undo, Redo", page.name, positions());
  if (page.name === "Far") {
    for (const { name, x, y, width, height } of graph.getChildren(source.id))
      graph.createNode("RECTANGLE", page.id, { name, x, y, width, height });
  }
  // Inset receives the same two layers copied out of Offset's Board.
  if (page.name === "Offset") snapshot = (await editor.prepareCopy()).snapshot;
}

await editor.switchPage(repeat.id);
size = { width: 1000, height: 500 };
Object.assign(editor.state, { zoom: 1, panX: 0, panY: 0 });
const [left, right] = graph.getChildren(repeat.id);
const [tile] = left.childIds, [backing] = right.childIds;
editor.select([tile]);
const copy = await editor.prepareCopy();
editor.select([right.id]);
function checkRepeat(...ids) {
  assert.deepEqual(repeat.childIds, [left.id, right.id]);
  assert.deepEqual(left.childIds, [tile]);
  assert.deepEqual(right.childIds, [backing, ...ids]);
  assert.deepEqual([...editor.state.selectedIds], [ids.at(-1) ?? right.id]);
  for (const id of ids) {
    const { parentId, name, x, y } = graph.getNode(id);
    assert.deepEqual([parentId, name, x, y], [right.id, "Tile", 40, 100]);
  }
}
await editor.pasteSnapshot(copy.snapshot);
const [first] = editor.state.selectedIds;
checkRepeat(first);
await editor.pasteSnapshot(copy.snapshot);
const [second] = editor.state.selectedIds;
assert.notEqual(first, second);
checkRepeat(first, second);
editor.undo.undo();
checkRepeat(first);
editor.undo.undo();
checkRepeat();
editor.undo.redo();
checkRepeat(first);
editor.undo.redo();
checkRepeat(first, second);
console.log("Core Repeat: two Tiles at (40, 100) in Right, two Undos and two Redos");

for (const page of returning) {
  await editor.switchPage(page.id);
  const [backdrop, frame] = graph.getChildren(page.id);
  const [stamp] = frame.childIds;
  const deleted = page.name === "Source Deleted";
  const parent = deleted ? page : frame;
  editor.select([stamp]);
  const { snapshot } = await editor.prepareCopy();
  assert.ok(snapshot);
  editor.select([]);
  if (deleted) {
    editor.select([frame.id]);
    editor.deleteSelected();
  }
  assert.deepEqual([...editor.state.selectedIds], []);
  const original = [...parent.childIds];
  await editor.pasteSnapshot(snapshot);
  const [id] = editor.state.selectedIds;
  function checkCopy() {
    assert.deepEqual(page.childIds, deleted ? [backdrop.id, id] : [backdrop.id, frame.id]);
    assert.deepEqual(parent.childIds, [...original, id]);
    assert.deepEqual([...editor.state.selectedIds], [id]);
    const { parentId, name, x, y } = graph.getNode(id);
    assert.deepEqual([parentId, name, x, y], [parent.id, "Stamp", ...(deleted ? [165, 145] : [45, 65])]);
  }
  checkCopy();
  editor.undo.undo();
  assert.deepEqual([...editor.state.selectedIds], []);
  assert.deepEqual(parent.childIds, original);
  assert.equal(graph.getNode(id), undefined);
  editor.undo.redo();
  checkCopy();
  console.log(`Core ${page.name}: Stamp at (165, 145) on canvas, Undo and Redo`);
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
  console.log(`Core reopened all ${graph.getPages().length} pages with matching order, names and geometry`);
}
editor.dispose();
