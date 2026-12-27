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
const photo = {
  name: "Raster artwork", x: 40, y: 50, width: 192, height: 144, rotation: 20, flipX: true,
  fills: [{ type: "IMAGE", imageHash, imageScaleMode: "FILL", visible: true, opacity: 1,
    color: { r: 0, g: 0, b: 0, a: 1 } }],
};
graph.createNode("RECTANGLE", page.id, photo);
const next = graph.addPage("Another page");
graph.createNode("RECTANGLE", next.id, { name: "Other artwork", x: 40, y: 50, width: 192, height: 144 });
const nested = graph.addPage("Nested artwork");
graph.createNode("RECTANGLE", nested.id, { name: "Leading layer", width: 24, height: 24 });
const frame = graph.createNode("FRAME", nested.id, { name: "Plain frame", x: 40, y: 40, width: 320, height: 256 });
graph.createNode("RECTANGLE", frame.id, photo);
graph.createNode("RECTANGLE", frame.id, { name: "Existing sibling", x: 262, y: 52, width: 30, height: 36 });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
