import { createHash } from "node:crypto";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const ck = await getCanvasKit();
const surface = ck.MakeSurface(96, 72);
surface.getCanvas().clear(ck.Color(215, 35, 45));
const raster = surface.makeImageSnapshot();
const png = raster.encodeToBytes();
raster.delete();
surface.delete();

const graph = new SceneGraph();
const [page] = graph.getPages();
const imageHash = createHash("sha1").update(png).digest("hex");
graph.images.set(imageHash, png);
graph.createNode("RECTANGLE", page.id, {
  name: "Raster artwork", x: 40, y: 50, width: 192, height: 144, rotation: 20, flipX: true,
  fills: [{ type: "IMAGE", imageHash, imageScaleMode: "FILL", visible: true, opacity: 1,
    color: { r: 0, g: 0, b: 0, a: 1 } }],
});
const next = graph.addPage("Another page");
graph.createNode("RECTANGLE", next.id, { name: "Other artwork", x: 40, y: 50, width: 192, height: 144 });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
