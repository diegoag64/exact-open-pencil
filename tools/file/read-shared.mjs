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

// Inspect the records Figma sees as well as the graph restored by Core.
import { linearVariableExpression } from "./packages/fig/src/node-change/variable/expression.ts";
import { parseFigBuffer } from "@open-pencil/fig";
import { initCodec } from "@open-pencil/kiwi/fig/codec";
import { OPEN_PENCIL_PLUGIN_ID } from "@open-pencil/scene-graph/plugin-data";
import { shaderOfEffect } from "@open-pencil/scene-graph/shaders";

await initCodec();
for (const kind of ["plain", "glass", "bound", "scaled", "mixed", "fade"]) {
  let original;
  for (const name of ["standin-" + kind, ...["chromium", "webkit"].flatMap(engine =>
    [1, 2].map(pass => engine + "-standin-" + kind + "-" + pass))]) {
    const data = await Bun.file(process.env.CAPTURE + "/overlap-" + name + ".fig").arrayBuffer();
    const { nodeChanges } = parseFigBuffer(data);
    const cards = nodeChanges.filter(row => row.name === "Card");
    assert.equal(cards.length, 2, name);
    const layer = cards.find(row => !row.locked), frame = cards.find(row => row.locked);
    const below = nodeChanges.find(row => row.name === "Below");
    const glass = kind === "glass" ? ["GLASS"] : [];
    assert.equal(layer.opacity, 0, name);
    assert.deepEqual(layer.effects.map(e => e.type), kind === "mixed"
      ? ["CUSTOM", "INNER_SHADOW", "FOREGROUND_BLUR"] : ["DROP_SHADOW", "INNER_SHADOW", ...glass], name);
    assert.equal(frame.type, "RECTANGLE");
    assert.equal(frame.stackPositioning, "ABSOLUTE");
    assert.deepEqual(frame.size, layer.size);
    assert.deepEqual(frame.transform, layer.transform);
    assert.deepEqual(frame.parentIndex.guid, layer.parentIndex.guid);
    assert.deepEqual(below.parentIndex.guid, layer.parentIndex.guid);
    assert.ok(layer.parentIndex.position < frame.parentIndex.position && frame.parentIndex.position < below.parentIndex.position);
    assert.deepEqual(frame.fillPaints.map(p => p.type), ["IMAGE"]);
    assert.deepEqual((frame.effects ?? []).map(e => e.type), kind === "mixed" ? ["FOREGROUND_BLUR"] : ["DROP_SHADOW", ...glass]);
    assert.ok(frame.pluginData.some(entry => entry.pluginID === OPEN_PENCIL_PLUGIN_ID));
    const graph = await parseFigFile(data);
    const restored = [...graph.getAllNodes()].filter(node => node.name === "Card");
    assert.equal(restored.length, 1, name);
    const [card] = restored;
    assert.deepEqual(card.effects.map(e => e.type), kind === "mixed"
      ? ["SHADER", "SHADER", "INNER_SHADOW", "FOREGROUND_BLUR"] : ["DROP_SHADOW", "SHADER", "INNER_SHADOW", ...glass]);
    if (kind === "mixed") {
      const asset = { key: "abc", version: "v1" };
      assert.deepEqual(layer.effects[0].customEffectId?.assetRef, asset, name);
      assert.deepEqual(card.effects[0].customEffectAssetRef, asset, name);
      assert.equal(card.effects[0].shader, undefined, name);
      assert.equal(card.boundVariables["effects/0/radius"], undefined, name);
      assert.equal(card.effects[3].radius, 7, name);
      assert.equal(card.boundVariables["effects/3/radius"], undefined, name);
    }
    const shader = shaderOfEffect(card, card.effects[1]);
    assert.deepEqual(shader.preset, { components: [{ type: "WaveDistortion" }] });
    const bytes = graph.images.get(shader.image);
    assert.ok(bytes?.length);
    original ??= bytes;
    assert.deepEqual(bytes, original, name);
    if (["bound", "scaled", "mixed", "fade"].includes(kind)) {
      const opacityEntry = row => [...(row.variableConsumptionMap?.entries ?? []),
        ...(row.parameterConsumptionMap?.entries ?? [])].find(entry => entry.variableField === "OPACITY");
      assert.ok(opacityEntry(frame) && !opacityEntry(layer), name);
      assert.ok(layer.variableModeBySetMap?.entries.length);
      assert.deepEqual(frame.variableModeBySetMap, layer.variableModeBySetMap, name);
      const binding = field => graph.variables.get(card.boundVariables[field])?.name;
      if (kind === "scaled") {
        assert.equal(linearVariableExpression(layer.effects[1].radiusVar)?.multiplier, 2, name);
        assert.equal(layer.effects[1].radius, 8, name);
      }
      assert.equal(binding("opacity"), "Fade", name);
      if (kind === "fade") {
        assert.equal(linearVariableExpression(opacityEntry(frame).variableData)?.multiplier, 0.5, name);
        // Pinned Core drops the multiplier on import. The web worker
        // checks the restored opacity separately.
        assert.equal(frame.opacity, 0.25, name);
      } else {
        assert.equal(card.opacity, 0.5, name);
        const multiplier = kind === "scaled" ? 1 : 100;
        assert.equal(linearVariableExpression(opacityEntry(frame).variableData)?.multiplier, multiplier, name);
        assert.equal(frame.opacity, kind === "scaled" ? 0.5 : 1, name);
      }
      assert.equal(binding("effects/2/radius"), "Blur", name);
      assert.equal(card.boundVariables["effects/1/radius"], undefined, name);
    } else {
      assert.ok(Math.abs(frame.opacity - 0.8) < 1e-6 && Math.abs(card.opacity - 0.8) < 1e-6, name);
    }
    console.log(name, "shader frame and restored layer", bytes.length);
  }
}

// The generated sticky keeps its editable content beneath the image.
for (const name of ["standin-sticky", "chromium-standin-sticky-1", "chromium-standin-sticky-2",
  "webkit-standin-sticky-1", "webkit-standin-sticky-2"]) {
  const data = await Bun.file(process.env.CAPTURE + "/overlap-" + name + ".fig").arrayBuffer();
  const { nodeChanges } = parseFigBuffer(data);
  const cards = nodeChanges.filter(n => n.name === "Sticky");
  assert.equal(cards.length, 2, name);
  const layer = cards.find(n => n.type === "STICKY"), frame = cards.find(n => n.locked);
  assert.equal(layer.opacity, 0, name);
  assert.equal(frame.type, "RECTANGLE", name);
  assert.equal(frame.opacity, 1, name);
  assert.deepEqual(frame.fillPaints.map(p => p.type), ["IMAGE"], name);
  assert.deepEqual(frame.parentIndex.guid, layer.parentIndex.guid, name);
  assert.ok(layer.parentIndex.position < frame.parentIndex.position, name);
  const graph = await parseFigFile(data);
  const restored = graph.getChildren(graph.getPages()[0].id).filter(node => node.name === "Sticky");
  assert.equal(restored.length, 1, name);
  const [sticky] = restored;
  assert.equal(sticky.type, "STICKY", name);
  assert.equal(sticky.opacity, 1, name);
  assert.equal(graph.getChildren(sticky.id).find(n => n.name === "Text")?.text, "Note", name);
  const shader = shaderOfEffect(sticky, sticky.effects.at(-1));
  assert.deepEqual(shader.preset, { components: [{ type: "WaveDistortion" }] }, name);
  assert.ok(graph.images.get(shader.image)?.length, name);
  console.log(name, "transparent sticky and restored note");
}

// Core must resolve both photo references to the original PNG.
const photoBytes = new Uint8Array(await Bun.file(process.env.CAPTURE + "/overlap-photos.png").arrayBuffer());
const photoHash = new Bun.CryptoHasher("sha1").update(photoBytes).digest("hex");
for (const name of ["chromium-photos-1", "chromium-photos-2", "webkit-photos-1", "webkit-photos-2"]) {
  const graph = await parseFigFile(await Bun.file(process.env.CAPTURE + "/overlap-" + name + ".fig").arrayBuffer());
  const photos = graph.getChildren(graph.getPages()[0].id).filter(node => node.name.startsWith("Photo "));
  assert.deepEqual(photos.map(n => [n.name, n.fills[0]?.imageHash]), [["Photo 0", photoHash], ["Photo 1", photoHash]], name);
  assert.deepEqual([...graph.images.keys()], [photoHash], name);
  assert.deepEqual(graph.images.get(photoHash), photoBytes, name);
  console.log(name, "shared photo", photoHash);
}

// Plain opacity values in the raw file include the expression. The
// unmodified Core reader retains the scale but displays a plain percentage.
for (const name of ["opacity-scale", "chromium-opacity-scale-1", "chromium-opacity-scale-2",
  "webkit-opacity-scale-1", "webkit-opacity-scale-2"]) {
  const data = await Bun.file(process.env.CAPTURE + "/overlap-" + name + ".fig").arrayBuffer();
  const { nodeChanges } = parseFigBuffer(data);
  const graph = await parseFigFile(data);
  for (const [label, multiplier, opacity] of [
    ["Percent", 1, 0.5], ["Half", 0.5, 0.25], ["Default", 0.5, 0.4], ["High", 100, 1], ["Low", -1, 0],
  ]) {
    const card = nodeChanges.find(n => n.name === label);
    const entry = [...(card.variableConsumptionMap?.entries ?? []), ...(card.parameterConsumptionMap?.entries ?? [])]
      .find(binding => binding.variableField === "OPACITY");
    assert.equal(linearVariableExpression(entry.variableData)?.multiplier, multiplier, name + " " + label);
    assert.equal(card.opacity, Math.fround(opacity), name + " " + label);
    const restored = graph.getChildren(graph.getPages()[0].id).find(n => n.name === label);
    assert.equal(graph.variables.get(restored.boundVariables.opacity)?.name, "Fade", name);
  }
  console.log(name, "five opacity expressions");
}

// The extra shaping features belong only to the ink measurement.
for (const name of ["small-caps", "chromium-small-caps", "webkit-small-caps",
  "chromium-edited-small-caps", "webkit-edited-small-caps"]) {
  const edited = name.includes("-edited-");
  const graph = await parseFigFile(await Bun.file(process.env.CAPTURE + "/overlap-" + name + ".fig").arrayBuffer());
  const labels = graph.getChildren(graph.getPages()[0].id).filter(n => n.type === "TEXT");
  assert.deepEqual(labels.map(n => [n.text, n.textCase]), [
    ["abc", "ORIGINAL"], [edited ? "abcabc" : "abc", "SMALL_CAPS"], ["ABC", "SMALL_CAPS"], ["ABC", "SMALL_CAPS_FORCED"], ["abc", "ORIGINAL"],
  ]);
  assert.deepEqual(labels.flatMap(n => n.styleRuns.map(r => [n.y, r.start, r.length, r.style.textCase])), [[480, 0, 1, "SMALL_CAPS"]]);
  for (const label of labels) {
    const features = [...label.fontFeatures, ...label.styleRuns.flatMap(r => r.style.fontFeatures ?? [])];
    assert(!features.some(f => /^(smcp|c2sc)$/i.test(f.tag)));
  }
  console.log(name, "small caps styles preserved");
}

for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-case-field.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[4];
  assert.deepEqual([label.text, label.textCase, label.styleRuns], ["abc", "SMALL_CAPS_FORCED", []]);
  console.log(engine, "saved case replaced range");
}

for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-case-range.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[1];
  assert.deepEqual([label.text, label.textCase], ["AB test", "UPPER"]);
  assert.deepEqual(label.styleRuns.map(({ start, length, style }) =>
    [start, length, style.fontStyle, style.textCase]), [
    [0, 1, "Bold", undefined], [1, 2, "Regular", "LOWER"],
    [3, 1, "Italic", "LOWER"], [4, 3, "Italic", undefined],
  ]);
  console.log(engine, "saved case range crossed a face change");
}

for (const engine of ["chromium", "webkit"]) {
  for (const name of ["strike", "underline"]) {
    const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-" + name + ".fig");
    const graph = await parseFigFile(await file.arrayBuffer());
    const label = graph.getChildren(graph.getPages()[0].id)[1];
    const strike = name === "strike";
    assert.deepEqual([label.text, label.textDecoration], ["AB test", strike ? "STRIKETHROUGH" : "NONE"]);
    const expected = [[0, 1, "Bold", undefined], [3, 4, "Italic", undefined]];
    if (!strike) expected.splice(1, 0, [1, 2, "Regular", "UNDERLINE"]);
    assert.deepEqual(label.styleRuns.map(({ start, length, style }) =>
      [start, length, style.fontStyle, style.textDecoration]), expected);
    console.log(engine, "saved decoration", name);
  }
}

for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-underline-settings.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[1];
  assert.deepEqual([label.text, label.textDecoration, label.textDecorationStyle, label.textDecorationSkipInk],
    ["AB test", "UNDERLINE", "WAVY", false]);
  assert.deepEqual(label.styleRuns.map(({ start, length, style }) =>
    [start, length, style.fontStyle, style.textDecorationStyle, style.textDecorationSkipInk]), [
    [0, 1, "Bold", undefined, undefined], [1, 1, "Regular", "DOTTED", true], [3, 4, "Italic", undefined, undefined],
  ]);
  console.log(engine, "saved underline settings");
}

for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-underline-lengths.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[1];
  assert.deepEqual([label.text, label.textDecoration, label.textDecorationThickness, label.textUnderlineOffset],
    ["AB test", "UNDERLINE", Math.fround(2.19), Math.fround(6.53)]);
  assert.deepEqual(label.styleRuns.map(({ start, length, style }) =>
    [start, length, style.fontStyle, style.textDecorationThickness, style.textUnderlineOffset]), [
    [0, 1, "Bold", undefined, undefined], [1, 1, "Regular", null, undefined], [3, 4, "Italic", undefined, undefined],
  ]);
  console.log(engine, "saved fixed lengths and range Auto");
}

for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-decoration-color.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[1];
  const paint = label.textDecorationFills[0];
  assert.deepEqual([label.textDecoration, paint.type, paint.visible, paint.opacity, paint.color],
    ["STRIKETHROUGH", "SOLID", true, 1, { r: 0, g: 0, b: 0, a: 1 }]);
  // #74: pinned FIG omits the explicit [] on B. The live worker
  // assertion checks the override before serialization.
  assert.deepEqual(label.styleRuns.map(({ start, length, style }) =>
    [start, length, style.fontStyle, style.textDecorationFills]), [
    [0, 1, "Bold", undefined], [1, 1, "Regular", undefined], [3, 4, "Italic", undefined],
  ]);
  console.log(engine, "saved decoration color, pinned FIG dropped empty override (#74)");
}

// The saved hex edit must preserve both the base paint and the range override.
for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-decoration-hex.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[1];
  const paint = label.textDecorationFills[0];
  assert.deepEqual([label.textDecoration, paint.type, paint.visible, paint.opacity, paint.color],
    ["UNDERLINE", "SOLID", true, 1, { r: 1, g: 0, b: 0, a: 1 }]);
  assert.deepEqual(label.styleRuns.map(({ start, length, style }) =>
    [start, length, style.fontStyle, style.textDecorationFills?.map(p => [p.type, p.opacity, p.color])]), [
    [0, 1, "Bold", undefined], [1, 1, "Regular", [["SOLID", 1, { r: 0, g: 0, b: 1, a: 1 }]]],
    [3, 4, "Italic", undefined],
  ]);
  console.log(engine, "saved red underline and blue B");
}

// Consecutive range channel edits preserve the previously committed RGB.
for (const engine of ["chromium", "webkit"]) {
  const file = Bun.file(process.env.CAPTURE + "/overlap-" + engine + "-picker.fig");
  const graph = await parseFigFile(await file.arrayBuffer());
  const label = graph.getChildren(graph.getPages()[0].id)[1];
  const layer = label.textDecorationFills[0];
  const range = label.styleRuns.find(run => run.start === 1 && run.length === 1).style.textDecorationFills[0];
  assert.deepEqual([layer.opacity, layer.color, range.opacity, range.color],
    [0.5, { r: 1, g: 0, b: 0, a: 1 }, 0.25, { r: 1, g: 0, b: 1, a: 1 }]);
  console.log(engine, "saved half-opacity red and quarter-opacity magenta");
}
