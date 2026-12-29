import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const large = new SceneGraph();
large.createNode("FRAME", large.getPages()[0].id, { width: 7680, height: 4320 });
await Bun.write(process.argv[1] + "/large.fig", (await figFormat.writeDocument(large)).data);
