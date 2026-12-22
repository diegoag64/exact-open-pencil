// Execute from the built OpenPencil snapshot with bun -e "$(cat .../reference.mjs)".
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {BUILTIN_IO_FORMATS, figFormat} from "@open-pencil/core/io";
import {figWriteSchema} from "@open-pencil/fig";
import {setIdSession} from "@open-pencil/scene-graph";

const name = "gold-preview.fig";
const data = await Bun.file("tests/fixtures/" + name).arrayBuffer();
const sha256 = createHash("sha256").update(new Uint8Array(data)).digest("hex");
assert.equal(sha256, "8e54efe5f1e11a1bf3cce669a4de8e3fa42047f4325472da2d8cd3b152c2da33");
setIdSession(4242);
const {graph} = await figFormat.readDocument({name, data});
const [page] = graph.getPages();
const before = {page: page.id, children: [...page.childIds], nodes: graph.nodes.size};
const layer = graph.createNode("RECTANGLE", page.id, {
  name: "Port witness", x: 16, y: 20, width: 80, height: 60
});
graph.updateNode(layer.id, {x: 48, y: 12});
const project = ({id, type, parentId, name, x, y, width, height}) =>
  ({id, type, parentId, name, x, y, width, height});
const expected = project(graph.getNode(layer.id));
const saved = await figFormat.writeDocument(graph);
const {graph: reopened} = await figFormat.readDocument({name, data: saved.data});
const actual = project(reopened.getNode(layer.id));
assert.deepEqual(actual, expected);
assert.deepEqual(reopened.getNode(page.id).childIds, [...before.children, layer.id]);
// Isolate the source test's page rename from the rectangle trace.
const {graph: renamed} = await figFormat.readDocument({
  name, data: await Bun.file("tests/fixtures/" + name).arrayBuffer()
});
const original = renamed.figSchemaDeflated;
const title = renamed.getPages()[0].name + " (edited)";
renamed.updateNode(page.id, {name: title});
const {graph: result} = await figFormat.readDocument({
  name, data: (await figFormat.writeDocument(renamed)).data
});
const written = result.figSchemaDeflated;
assert.equal(result.getPages()[0].name, title);
assert.deepEqual(written, figWriteSchema(original).deflated);
assert.equal(figWriteSchema(written).deflated, written);
const schema = {beforeBytes: original.length, editedBytes: written.length};
const formats = Object.fromEntries(BUILTIN_IO_FORMATS.map(({id, support}) =>
  [id, Object.keys(support).filter(k => support[k]).sort()]));
console.log(JSON.stringify({sha256, before, actual, reopenedNodes: reopened.nodes.size, schema, formats}, null, 2));
