// Run with the pinned reader in a fresh Bun process, outside the web worker.
import assert from "node:assert/strict";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import { shaderOfPaint } from "@open-pencil/scene-graph/shaders";

for (const engine of ["chromium", "webkit"]) {
  const path = process.env.CAPTURE + "/" + engine + "-shared";
  const expected = await Bun.file(path + ".json").json();
  const data = await Bun.file(path + ".fig").arrayBuffer();
  const graph = await parseFigFile(data);
  const pages = graph.getPages();
  assert.equal(pages.length, 3);
  const sizes = [];
  for (const [index, page] of pages.entries()) {
    const rows = graph.getChildren(page.id);
    assert.equal(rows.length, index === 0 ? 2 : 1);
    const card = rows.find(node => node.fills[0]?.type === "IMAGE");
    const fill = card.fills[0];
    const shader = shaderOfPaint(card, fill);
    if (index === 1) assert.equal(shader, null);
    else assert.deepEqual(shader.preset, { components: [{ type: "Aurora" }] });
    const bytes = graph.images.get(fill.imageHash);
    assert.ok(bytes?.length);
    sizes.push(bytes.length);
    assert.deepEqual([...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))], expected[index]);
  }
  console.log(engine, "shared FIG read", sizes);
}

// An attached optical size can render identically after its stored axis has
// been lost. Compare the recorded axes, attachment flags and ranges too.
async function textStyles(name) {
  const data = await Bun.file(process.env.CAPTURE + "/overlap-" + name + ".fig").arrayBuffer();
  const graph = await parseFigFile(data);
  const [frame] = graph.getChildren(graph.getPages()[0].id);
  return graph.getChildren(frame.id).map(({ fontVariations, opticalSizeFromFontSize, fontFeatures, styleRuns }) =>
    ({ fontVariations, opticalSizeFromFontSize, fontFeatures, styleRuns }));
}
const reference = await textStyles("axes");
assert.equal(reference.length, 7);
assert.deepEqual(reference[1].fontVariations, [{ axis: "opsz", value: 14 }]);
for (const engine of ["chromium", "webkit"]) {
  assert.deepEqual(await textStyles(engine + "-axes-saved"), reference, engine + " saved font axes");
}

const features = await textStyles("features");
assert.equal(features.length, 7);
// Whole layers include the default ligature flags. Ranges only set the override.
for (const [line, tag, enabled] of [[1, "CALT", false], [2, "TNUM", true], [3, "ZERO", true], [4, "FRAC", true]])
  assert.equal(features[line].fontFeatures.find(feature => feature.tag === tag)?.enabled, enabled);
assert.deepEqual(features[5].styleRuns[0].style.fontFeatures, [{ tag: "CALT", enabled: false }]);
assert.deepEqual(features[6].styleRuns[0].style.fontFeatures, [{ tag: "TNUM", enabled: true }]);
for (const engine of ["chromium", "webkit"]) {
  assert.deepEqual(await textStyles(engine + "-features-saved"), features, engine + " saved OpenType features");
}
