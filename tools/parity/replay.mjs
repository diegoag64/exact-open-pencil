// Evaluated inside the isolated OpenPencil build so imports resolve to its packages.
import assert from "node:assert/strict";
import {figFormat, pngFormat} from "@open-pencil/core/io";
import {getCanvasKit} from "@open-pencil/core/canvaskit";
import {setIdSession} from "@open-pencil/scene-graph";
import {figWriteSchema} from "@open-pencil/fig";

const trace = JSON.parse(process.env.TRACE);
const out = process.env.CAPTURE;
setIdSession(trace.session);
const snapshots = {};
let graph, pageId, layerId, viewport, filename;

async function open(data) {
  ({graph} = await figFormat.readDocument({name: filename, data}));
}

async function raster() {
  const target = {scope: "node", nodeId: layerId};
  const png = await pngFormat.exportContent({graph, target}, {scale: viewport.scale});
  const ck = await getCanvasKit();
  const image = ck.MakeImageFromEncoded(png.data);
  try {
    const {width, height} = viewport;
    assert.deepEqual([image.width(), image.height()], [width, height]);
    const rgba = image.readPixels(0, 0, {
      width, height, alphaType: ck.AlphaType.Unpremul,
      colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB
    });
    assert(rgba && rgba.some((v, i) => i % 4 === 3 && v > 0), "empty raster");
    await Bun.write(out + "/layer.rgba", rgba);
  } finally {
    image.delete();
  }
}

for (const step of trace.steps) {
  switch (step.op) {
    case "open":
      filename = step.file.split("/").at(-1);
      await open(await Bun.file(step.file).arrayBuffer());
      pageId = graph.getPages()[0].id;
      break;
    case "action": {
      const {kind, name, x, y, width, height, dx, dy} = step;
      if (kind === "rectangle") {
        const [r,g,b,a] = step.rgba;
        layerId = graph.createNode("RECTANGLE", pageId, {name, x, y, width, height,
          fills: [{type:"SOLID", color:{r,g,b,a}, opacity:1, visible:true}]
        }).id;
      } else if (kind === "move") {
        const layer = graph.getNode(layerId);
        graph.updateNode(layerId, {x: layer.x + dx, y: layer.y + dy});
      } else if (kind === "rename") {
        graph.updateNode(pageId, {name});
      } else throw Error("Unknown action " + kind);
      break;
    }
    case "viewport":
      viewport = step;
      break;
    case "snapshot": {
      const page = graph.getNode(pageId);
      const state = {page: pageId, name: page.name, children: [...page.childIds],
        nodes: graph.nodes.size, schemaBytes: graph.figSchemaDeflated.length};
      if (layerId) {
        const {id, parentId, type, name, x, y, width, height} = graph.getNode(layerId);
        state.layer = {id, parentId, type, name, x, y, width, height};
      }
      assert(!Object.hasOwn(snapshots, step.name));
      snapshots[step.name] = state;
      break;
    }
    case "export":
      if (step.format === "rgba") await raster();
      else if (step.format === "fig") {
        const original = graph.figSchemaDeflated;
        const saved = await figFormat.writeDocument(graph);
        await Bun.write(out + "/copy.fig", saved.data);
        await open(await Bun.file(out + "/copy.fig").arrayBuffer());
        assert.deepEqual(graph.figSchemaDeflated, figWriteSchema(original).deflated);
      } else throw Error("Unknown export " + step.format);
      break;
    default: throw Error("Unknown operation " + step.op);
  }
}
await Bun.write(out + "/graph.json", JSON.stringify(snapshots, null, 2));
