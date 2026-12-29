import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const large = new SceneGraph();
large.createNode("FRAME", large.getPages()[0].id, { width: 7680, height: 4320 });
await Bun.write(process.argv[1] + "/large.fig", (await figFormat.writeDocument(large)).data);

const masked = new SceneGraph();
const [page] = masked.getPages();
const fills = [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }];
masked.createNode("RECTANGLE", page.id, { width: 30, height: 80, fills, isMask: true, maskType: "ALPHA" });
masked.createNode("RECTANGLE", page.id, { width: 600, height: 300, fills });
await Bun.write(process.argv[1] + "/masked.fig", (await figFormat.writeDocument(masked)).data);
