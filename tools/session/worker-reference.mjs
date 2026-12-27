import assert from "node:assert/strict";
import { join } from "node:path";
import { createEditor } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { renderNodesToImage, withHeadlessExport } from "@open-pencil/core/io/formats/raster";
import { layoutAuthoredNodes } from "@open-pencil/core/layout";
import { prepareGraphFonts } from "@open-pencil/core/text";
import { withTextMeasurer } from "./packages/core/src/layout/text/measurement.ts";
import { SceneGraph } from "@open-pencil/scene-graph";
import { sharedStylePatch } from "@open-pencil/scene-graph/shared-styles";

const [, work] = process.argv;
const seed = new SceneGraph();
const [page] = seed.getPages();
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const seedFrame = seed.createNode("FRAME", page.id, {
  name: "Labels", width: 198, height: 108, layoutMode: "VERTICAL",
  primaryAxisSizing: "HUG", paddingLeft: 10, paddingTop: 8, paddingBottom: 8,
  itemSpacing: 8, fills: fill(0.94, 0.96, 1),
});
const text = { textAutoResize: "WIDTH_AND_HEIGHT", fontFamily: "Inter", fontSize: 16, fills: fill(0.1, 0.16, 0.28) };
const variableLabel = seed.createNode("TEXT", seedFrame.id, { ...text, name: "Variable label", text: "Hi" });
seed.createNode("TEXT", seedFrame.id, { ...text, name: "Style label", text: "Hello" });
seed.addCollection({ id: "900:1", name: "Copy", defaultModeId: "900:2",
  modes: [{ modeId: "900:2", name: "Default" }], variableIds: [] });
seed.addVariable({ id: "900:3", collectionId: "900:1", name: "Greeting", type: "STRING",
  valuesByMode: { "900:2": "Hi" }, description: "", hiddenFromPublishing: false });
seed.bindVariable(variableLabel.id, "text", "900:3");
const seedApi = new FigmaAPI(seed);
const style = seedApi.createTextStyle();
style.name = "Display";
await seedApi.loadFontAsync({ family: "Inter", style: "Italic" });
style.fontName = { family: "Inter", style: "Italic" };
style.fontSize = 32;

await withHeadlessExport(async (renderer, ck) => {
  const measured = run => withTextMeasurer((node, width) => renderer.measureTextNode(node, width), run);
  await prepareGraphFonts(seed, [seedFrame.id]);
  renderer.syncFontGeneration();
  measured(() => layoutAuthoredNodes(seed, [seedFrame.id]));
  const { data } = await figFormat.writeDocument(seed);
  await Bun.write(join(work, "labels.fig"), data);
  const { graph } = await figFormat.readDocument({ name: "Labels.fig", data });
  const [page] = graph.getPages();
  const [frame] = graph.getChildren(page.id);
  const [, styled] = graph.getChildren(frame.id);
  const [variable] = [...graph.variables.values()];
  const styleNode = [...graph.getAllNodes()].find(node => node.sharedStyleType === "TEXT");
  const styleId = styleNode.source.id;
  const editor = createEditor({ graph });
  const intents = [
    { kind: "variableValue", id: variable.id, modeId: Object.keys(variable.valuesByMode)[0], value: "Hello, world!\nWelcome." },
    { kind: "styleApply", id: styled.id, styleKind: "text", styleId },
    { kind: "undo" }, { kind: "undo" }, { kind: "redo" }, { kind: "redo" },
  ];
  const labels = ["Open", "Variable", "Style", "Undo style", "Undo variable", "Redo variable", "Redo style"];
  const trace = [];
  async function capture(index) {
    await renderer.prepareForExport(graph, page.id, [frame.id]);
    const boxes = [frame.id, ...frame.childIds].map(id => {
      const { name, x, y, width, height } = graph.getNode(id);
      return { name, x, y, width, height };
    });
    renderer.invalidateAllPictures();
    const png = renderNodesToImage(ck, renderer, graph, page.id, [frame.id], {
      scale: 1, format: "PNG", trimTransparent: false,
    });
    assert.ok(png, "Core frame raster");
    await Bun.write(join(work, `core-${index}.png`), png);
    trace.push(boxes);
  }
  await capture(0);
  await prepareGraphFonts(graph, [styleNode.id]);
  renderer.syncFontGeneration();
  assert.equal(styleNode.italic, true);
  measured(() => editor.updateVariableValue(variable.id, intents[0].modeId, intents[0].value));
  await capture(1);
  measured(() => editor.updateNodeWithUndo(styled.id,
    sharedStylePatch(graph, "text", styled, styleId, styleNode), "Apply text style"));
  await capture(2);
  for (const [i, { kind }] of intents.slice(2).entries()) {
    measured(() => editor.undo[kind]());
    await capture(i + 3);
  }
  assert.ok(trace[1][1].width > trace[0][1].width, "variable must widen text");
  assert.ok(trace[2][2].height > trace[1][2].height, "style must grow text");
  await Bun.write(join(work, "expected.json"), JSON.stringify({ intents, labels, trace }));
});
