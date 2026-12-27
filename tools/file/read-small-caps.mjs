import assert from "node:assert/strict";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";

const edit = process.env.SMALL_CAPS_EDIT === "1";
const range = process.env.SMALL_CAPS_RANGE === "1";
for (const [path, saved] of [[process.env.ORIGINAL_FIG, false], [process.env.SAVED_FIG, true]]) {
  const graph = await parseFigFile(await Bun.file(path).arrayBuffer());
  const rows = graph.getChildren(graph.getPages()[0].id);
  const labels = rows.filter(node => node.type === "TEXT");
  assert.deepEqual(labels.map(node => [node.text, node.textCase]), [
    ["abc", "ORIGINAL"], [saved && edit ? "abcabc" : "abc", "SMALL_CAPS"],
    ["ABC", "SMALL_CAPS"], ["ABC", "SMALL_CAPS_FORCED"], ["abc", "ORIGINAL"],
  ]);
  assert.deepEqual(labels.flatMap((node, i) => node.styleRuns.map(run =>
    [i, run.start, run.length, run.style.textCase])),
    [...(saved && range ? [[0, 1, 1, "SMALL_CAPS"]] : []), [4, 0, 1, "SMALL_CAPS"]]);
  for (const label of labels) {
    const features = [...label.fontFeatures, ...label.styleRuns.flatMap(run => run.style.fontFeatures ?? [])];
    assert(!features.some(feature => /^(smcp|c2sc)$/i.test(feature.tag)));
  }
  assert.deepEqual(rows.filter(node => node.type !== "TEXT").map(node =>
    [node.type, node.name, node.x, node.y, node.width, node.height]),
    saved && !edit && !range ? [["RECTANGLE", "Small caps save check", 20, 400, 80, 60]] : []);
  console.log(saved ? "saved FIG: small caps styles and edit preserved" : "original FIG: small caps styles verified");
}
