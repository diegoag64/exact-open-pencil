// Known losses in e76454c. Reassess both expectations on the next source pin.
import assert from "node:assert/strict";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { figFormat } from "@open-pencil/core/io";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import { fontManager, getStyleAt } from "@open-pencil/core/text";
import { parseFigBuffer } from "@open-pencil/fig";
import { SceneGraph } from "@open-pencil/scene-graph";

const { openArchive } = await import(process.env.ADAPTER);
const { bindDocument } = await import(new URL("./session.mjs", import.meta.resolve(process.env.ADAPTER)).href);
const ck = await getCanvasKit();
fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });
const width = 280, height = 88;
const inter = await Bun.file("packages/core/assets/InterVariable.ttf").arrayBuffer();
for (const style of ["Regular", "Bold"]) await fontManager.markLoaded("Inter", style, inter);

async function render(graph, name) {
  const surface = ck.MakeSurface(width, height);
  const renderer = new SkiaRenderer(ck, surface);
  try {
    await renderer.loadFonts();
    renderer.pageId = graph.getPages()[0].id;
    const canvas = surface.getCanvas();
    canvas.clear(ck.WHITE);
    renderer.renderSceneToCanvas(canvas, graph, renderer.pageId);
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      if (process.env.RANGE_PNG && name) {
        await Bun.write(process.env.RANGE_PNG + name + ".png", image.encodeToBytes());
      }
      const pixels = image.readPixels(0, 0, {
        width, height, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      });
      assert.ok(pixels.some(value => value < 128));
      return new Uint32Array(pixels.slice().buffer);
    } finally {
      image.delete();
    }
  } finally {
    renderer.destroy();
  }
}

const weight = { axis: "wght", value: 550 };
const optical = { axis: "opsz", value: 18 };
const red = { r: 1, g: 0, b: 0, a: 1 };
const black = { r: 0, g: 0, b: 0, a: 1 };

async function replay(name, variations, range, losesOverride) {
  const decoration = name === "decoration";
  const field = decoration ? "textDecorationFills" : "fontVariations";
  const source = new SceneGraph();
  const { id } = source.createNode("TEXT", source.getPages()[0].id, {
    text: "AB test", textAutoResize: "NONE", fontFamily: "Inter", fontSize: 64,
    width, height, fontVariations: variations, opticalSizeFromFontSize: false,
    fills: [{ type: "SOLID", color: black, opacity: 1, visible: true, blendMode: "NORMAL" }],
    textDecoration: decoration ? "STRIKETHROUGH" : "NONE",
  });
  const opened = await openArchive((await figFormat.writeDocument(source)).data);
  const doc = bindDocument(name, opened.graph);
  try {
    const view = doc.attach("writer");
    const format = (toggle, input, layer) => {
      const request = view.request({ kind: "formatText", toggle, input, id, layer,
        start: layer ? 0 : 1, end: layer ? 0 : 2 });
      assert.equal(view.apply(request).reason, undefined);
    };
    if (decoration) {
      format("decorationColor", red, true);
      format("decorationColor", null);
    } else {
      format("face", "BOLD");
    }
    function checkStyle(graph, expected) {
      const node = graph.getNode(id);
      assert.equal(node.text, "AB test");
      assert.deepEqual(node.fontVariations, variations);
      if (decoration) assert.deepEqual(node.textDecorationFills[0].color, red);
      const style = getStyleAt(node.styleRuns, 1);
      if (!decoration) assert.equal(style.fontWeight, 700);
      assert.deepEqual(style[field], expected);
    }
    checkStyle(opened.graph, range);
    const before = await render(opened.graph, name + "-live");
    // Exercise Core's full writer independently of the port's imported archive.
    const { styleRuns, textDecorationFills } = opened.graph.getNode(id);
    source.updateNode(id, structuredClone({ styleRuns, textDecorationFills }));
    const baseline = await render(source);
    assert.ok(before.every((pixel, i) => pixel === baseline[i]), "live input differs from Core");
    const direct = await figFormat.writeDocument(source);
    let corePixels;
    for (const [writer, result] of [["core", direct], ["port", await opened.save()]]) {
      const { nodeChanges } = parseFigBuffer(result.data.slice().buffer);
      const { textData } = nodeChanges.find(record => record.type === "TEXT");
      const override = textData.styleOverrideTable.find(entry => entry.styleID === textData.characterStyleIDs[1]);
      assert.ok(override);
      const saved = losesOverride ? undefined : range;
      if (decoration) assert.equal(override.textDecorationFillPaints, undefined);
      else assert.deepEqual(override.fontVariations?.map(({ axisName, value }) => ({ axis: axisName, value })), saved);
      const restored = await openArchive(result.data);
      try {
        const reference = await parseFigFile(result.data.slice().buffer);
        checkStyle(reference, saved);
        checkStyle(restored.graph, saved);
        const after = await render(restored.graph, name + "-" + writer);
        const expected = await render(reference);
        assert.ok(after.every((pixel, i) => pixel === expected[i]), "port and Core readers disagree");
        if (writer === "core") corePixels = after;
        else assert.ok(after.every((pixel, i) => pixel === corePixels[i]), "port and Core writers disagree");
        const changed = after.filter((pixel, i) => pixel !== before[i]).length;
        assert.equal(changed > 0, losesOverride);
        if (losesOverride) {
          // Isolate the cause of the pixel change without altering the archive.
          const runs = restored.graph.getNode(id).styleRuns;
          assert.deepEqual(runs.map(run => [run.start, run.length]), [[1, 1]]);
          const run = runs[0];
          restored.graph.updateNode(id, { styleRuns: [{ ...run, style: { ...run.style, [field]: [] } }] });
          const repaired = await render(restored.graph);
          assert.ok(repaired.every((pixel, i) => pixel === before[i]), "restoring the list must recover live pixels");
        }
        console.log(name, writer, field, JSON.stringify(range), "->", JSON.stringify(saved), "changed pixels", changed);
      } finally {
        restored.close();
      }
    }
  } finally {
    doc.close();
    opened.close();
  }
}

await replay("weight", [weight], [], true);
await replay("decoration", [], [], true);
await replay("optical", [optical, weight], [optical], false);
await replay("plain", [], undefined, false);
