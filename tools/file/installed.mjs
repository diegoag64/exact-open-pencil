// Text in fonts macOS installs, and in scripts Inter lacks, drawn by Core with
// a loader over the system's font folders. Written for the Mac host's check.
import assert from "node:assert/strict";
import { open, readdir, stat } from "node:fs/promises";
import { limitAsync } from "es-toolkit/promise";
import { SceneGraph } from "@open-pencil/scene-graph";
import { figFormat } from "@open-pencil/core/io";
import { renderNodesToPixels, withHeadlessExport } from "@open-pencil/core/io/formats/raster";
import { fontManager, headReader, loadInstalledFace, prepareGraphFonts, readInstalledFaces } from "@open-pencil/core/text";

const path = process.env.PAINT;
fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });
fontManager.setFallbackUserAgent("Mac");
const graph = new SceneGraph(), page = graph.getPages()[0].id, white = { r: 1, g: 1, b: 1, a: 1 };
const ink = color => [{ type: "SOLID", color, opacity: 1, visible: true }];
const board = graph.createNode("FRAME", page, { name: "Installed", width: 850, height: 340, fills: ink(white) });
// Text loaded earlier can bring in a fallback, so these two get their own file.
const alone = { undrawable: ["Undrawable", "PingFang SC", 400, false, "Hi 你好世界"],
  missing: ["Missing", "Nope Sans", 400, false, "Hi 안녕하세요"] }[process.env.CASE];
for (const [i, [name, fontFamily, fontWeight, italic, text]] of (alone ? [alone] : [
  ["Georgia", "Georgia", 400, false, "Quick Georgia"], ["Bold italic", "Georgia", 700, true, "Quick Bold Italic"],
  ["Collection", "Helvetica Neue", 700, false, "Quick Helvetica"], ["Chinese", "Inter", 400, false, "Hi 你好世界"],
  ["Japanese", "Inter", 400, false, "Hi こんにちは"], ["Korean", "Inter", 400, false, "Hi 안녕하세요"],
  ["Arabic", "Inter", 400, false, "Hi مرحبا"]]).entries())
  graph.createNode("TEXT", board.id, { name, text, x: 10, y: 48 * i, width: 600, height: 48, fontFamily, fontWeight, italic,
    fontSize: 36, fills: ink({ r: 0, g: 0, b: 0, a: 1 }) });
const file = (await figFormat.writeDocument(graph)).data;

async function draw() {
  const { graph } = await figFormat.readDocument({ name: "installed.fig", data: file });
  const page = graph.getPages()[0].id, ids = [graph.getChildren(page)[0].id];
  return withHeadlessExport(async (renderer, ck) => {
    // OpenPencil's desktop app asks for fallbacks this way.
    await prepareGraphFonts(graph, ids, { treatUnknownCoverageAsMissing: true });
    await renderer.prepareForExport(graph, page, ids);
    const { width, height, data } = renderNodesToPixels(ck, renderer, graph, page, ids, { scale: 1, trimTransparent: false });
    if (width !== 850 || height !== 340) throw Error("Unexpected size of the installed fonts reference");
    return data;
  });
}

const plain = await draw();
const faces = [];
for (const folder of ["/System/Library/Fonts", "/System/Library/Fonts/Supplemental", "/Library/Fonts"])
  for (const name of await readdir(folder)) {
    if (!/\.(ttf|ttc|otf)$/i.test(name)) continue;
    const file = folder + "/" + name, handle = await open(file), { size } = await stat(file);
    faces.push(...await readInstalledFaces(headReader({ size, async read(from, length) {
      if (from + length > size) return null;
      const bytes = new Uint8Array(length);
      await handle.read(bytes, 0, length, from);
      return bytes;
    } }), face => ({ file, face })));
    await handle.close();
  }

async function readFace({ file, face }) {
  return { data: new Uint8Array(await Bun.file(file).arrayBuffer()), index: face.index };
}

// Core prepares scripts concurrently and appends to one CJK list as faces
// arrive. Serve its requests in order so disk timing cannot pick the glyphs.
const requested = new Set();
const loadFace = limitAsync((family, style = "Regular") => loadInstalledFace(faces, family, style, readFace), 1);
fontManager.setHostFontLoader((family, style) => {
  requested.add(family);
  return loadFace(family, style);
});
const drawn = await draw();
const fallbacks = fontManager.getCJKFallbackFamilies();
assert.deepEqual(fallbacks, [...requested].filter(family => fallbacks.includes(family)),
  "Installed CJK fallbacks arrived out of request order");
await Bun.write(path + "-installed.rgba", drawn);
await Bun.write(path + "-installed.fig", file);
await Bun.write(path + "-installed-plain.rgba", plain);
