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
  const lines = graph.getChildren(frame.id);
  if (name === "decorations" || name.endsWith("-decorations-saved")) {
    assert.deepEqual(lines[6].styleRuns.map(({ start, length, style }) => [start, length, style.hyperlink]), [
      [0, 5, { type: "URL", value: "https://example.invalid/guide?q=1#links" }],
      [6, 6, { type: "NODE", value: frame.id }],
    ], name + " link destinations");
  }
  return lines.map(node => {
    const { text, fontVariations, opticalSizeFromFontSize, fontFeatures, styleRuns,
      leadingTrim, textAlignVertical, lineHeight, paragraphSpacing, textAutoResize,
      textDecoration, textDecorationStyle, textDecorationThickness, textDecorationSkipInk, textUnderlineOffset, textParagraphs, listSpacing } = node;
    return { text, fontVariations, opticalSizeFromFontSize, fontFeatures, styleRuns,
      leadingTrim, textAlignVertical, lineHeight, paragraphSpacing, textAutoResize,
      textDecoration, textDecorationStyle, textDecorationThickness, textDecorationSkipInk, textUnderlineOffset, textParagraphs, listSpacing };
  });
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

const leading = await textStyles("leading");
assert.deepEqual(leading.map(row => row.leadingTrim), ["NONE", "CAP_HEIGHT", "CAP_HEIGHT",
  "CAP_HEIGHT", "CAP_HEIGHT", "CAP_HEIGHT", "NONE"]);
assert.equal(leading[2].textAlignVertical, "CENTER");
assert.equal(leading[3].textAlignVertical, "BOTTOM");
assert.equal(leading[4].lineHeight.unit, "PIXELS");
assert(Math.abs(leading[4].lineHeight.value - 25.3) < 0.01);
assert.equal(leading[5].paragraphSpacing, 8);
assert.equal(leading[6].lineHeight.unit, "PERCENT");
for (const engine of ["chromium", "webkit"])
  assert.deepEqual(await textStyles(engine + "-leading-saved"), leading, engine + " saved line placement");

const decorations = await textStyles("decorations");
assert.equal(decorations[1].textDecoration, "UNDERLINE");
assert.equal(decorations[2].textDecoration, "STRIKETHROUGH");
assert.equal(decorations[3].textDecorationStyle, "DOTTED");
assert.equal(decorations[4].textDecorationStyle, "WAVY");
assert.equal(decorations[5].textDecorationSkipInk, false);
assert.equal(decorations[5].textUnderlineOffset, 5);
assert.deepEqual(decorations[6].styleRuns.map(run => run.style.textDecoration), ["UNDERLINE", "STRIKETHROUGH"]);
for (const engine of ["chromium", "webkit"])
  assert.deepEqual(await textStyles(engine + "-decorations-saved"), decorations, engine + " saved text decorations");

const lists = await textStyles("lists");
const unordered = { listType: "UNORDERED", indentation: 1 };
const ordered = { listType: "ORDERED", indentation: 1 };
assert.deepEqual(lists.map(line => line.textParagraphs), [[], [unordered, unordered], [ordered, ordered],
  [unordered, { ...unordered, indentation: 2 }], [ordered, { ...ordered, indentation: 2 }],
  [unordered, unordered], [ordered, unordered]]);
assert.equal(lists[5].listSpacing, 6);
for (const engine of ["chromium", "webkit"])
  assert.deepEqual(await textStyles(engine + "-lists-saved"), lists, engine + " saved lists");

// The page-level label moved and was undone before saving. Confirm it
// stayed editable text at its original position, independent of the pixels.
for (const engine of ["chromium", "webkit"]) {
  const file = process.env.CAPTURE + "/overlap-" + engine + "-loose-saved.fig";
  const graph = await parseFigFile(await Bun.file(file).arrayBuffer());
  const [backdrop, ...labels] = graph.getChildren(graph.getPages()[0].id);
  assert.equal(backdrop.type, "RECTANGLE");
  assert.equal(labels.length, lists.length);
  for (const [i, label] of labels.entries()) {
    assert.deepEqual([label.type, label.name, label.text, label.x, label.y, label.width, label.height],
      ["TEXT", "loose " + i, lists[i].text, 10, 48 * i, 600, 48]);
    assert.deepEqual(label.textParagraphs, lists[i].textParagraphs);
    assert.equal(label.listSpacing, lists[i].listSpacing);
  }
}

for (const engine of ["chromium", "webkit"]) {
  const file = process.env.CAPTURE + "/overlap-" + engine + "-replacement.fig";
  const graph = await parseFigFile(await Bun.file(file).arrayBuffer());
  const [paper, ...labels] = graph.getChildren(graph.getPages()[0].id);
  assert.equal(paper.type, "RECTANGLE");
  assert.equal(labels.length, lists.length);
  for (const [i, label] of labels.entries()) {
    assert.equal(label.text, i === 1 ? "Updated glyphs\nHappy again" : lists[i].text);
    assert.deepEqual(label.textParagraphs, lists[i].textParagraphs);
    assert.deepEqual([label.type, label.name, label.textAutoResize, label.x, label.y, label.width, label.height],
      ["TEXT", "loose " + i, "NONE", 10, 48 * i, 600, 48]);
  }
  assert.equal(labels[1].derivedTextGlyphs.length, 27);
}

// Link targets have no reliable visual difference. Read the actual range
// across the plain and italic runs in each browser's saved document.
for (const engine of ["chromium", "webkit"]) {
  const data = await Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-linked.fig").arrayBuffer();
  const graph = await parseFigFile(data);
  const label = graph.getChildren(graph.getPages()[0].id).find(n => n.name === "Runs");
  assert.equal(label.text, "AB test");
  for (let i = 0; i < label.text.length; i++) {
    const style = label.styleRuns.find(r => i >= r.start && i < r.start + r.length)?.style;
    assert.deepEqual(style?.hyperlink ?? null, i >= 1 && i < 5 ? { type: "URL", value: "https://example.invalid/test" } : null);
    assert.equal(!!style?.italic, i >= 3);
    assert.equal(style?.fontWeight === 700, i === 0);
  }
  console.log(engine, "saved link across styles");
}
